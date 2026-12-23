// Page.printToPDF: the display list as vector pages. The Liberation fonts
// share their metrics with the PDF base fonts, so none are embedded.
import ks_paint;
import ks_page_margins;

struct PdfPage { clip_sides: bool = false, clip_left: f64 = 0.0, width: f64 = 0.0, canvas: i64 = -1, x: f64, y: f64, k: f64, top: f64, bottom: f64 }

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
// The page, document canvas and boxes are separate layers. Leave
// compositing to the PDF reader and share each used opacity across pages.
fn pdf_color(es: Es&, o: u8[>..]&, c: i64, alpha: f64, stroke: bool) -> bool {
    let a = clamp8(((c & 255) as f64) * alpha);
    if a < 255 {
        es.pdf_alpha[a] = true;
        o.append("q /A"); push_int(o, a); o.append(" gs ");
    }
    for s in 3 { pdf_frac(es, o, ((c >> (24 - s * 8)) & 255) as f64 / 255.0); }
    if stroke { o.append("RG\n"); } else { o.append("rg\n"); }
    return a < 255;
}
fn pdf_frac(es: Es&, o: u8[>..]&, v: f64) { let r = floor(v * 1000.0 + 0.5) / 1000.0; var t = floor(r * 1000.0) as! i64; if t >= 1000 { o.append("1 "); return; } o.append("0."); o.push((48 + t / 100) as! u8); o.push((48 + t / 10 % 10) as! u8); o.push((48 + t % 10) as! u8); o.push(' '); let _e = es.vw; }
fn pdf_rect(es: Es&, o: u8[>..]&, g: const PdfPage&, x0: f64, y0: f64, x1: f64, y1: f64, c: i64, alpha: f64) {
    if (c & 255) == 0 || x1 <= x0 || y1 <= y0 { return; }
    let a = max(y0, g.top);
    let b = min(y1, g.bottom);
    if b <= a { return; }
    // Trim vertical page strips before rasterization, as for top/bottom
    // above. A PDF clip alone can leave a fringe outside the paper area.
    let left = if g.clip_sides { max(x0, g.clip_left) } else { x0 };
    let right = if g.clip_sides { min(x1, g.clip_left + g.width) } else { x1 };
    if right <= left { return; }
    let saved = pdf_color(es, o, c, alpha, false);
    pdf_num(es, o, g.x + left * g.k);
    pdf_num(es, o, g.y - (b - g.top) * g.k);
    pdf_num(es, o, (right - left) * g.k);
    pdf_num(es, o, (b - a) * g.k);
    o.append("re f\n");
    if saved { o.append("Q\n"); }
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
            // Close each contour explicitly. Degenerate edges and
            // duplicate endpoints can turn a straight pixel edge into
            // an antialiased seam in a PDF reader.
            var start = mark;
            var j = mark;
            while j < es.segs.len {
                let x0 = es.segs[j]; let y0 = es.segs[j + 1];
                let x1 = es.segs[j + 2]; let y1 = es.segs[j + 3];
                if j == start || x0 != es.segs[j - 2] || y0 != es.segs[j - 1] {
                    start = j;
                    pdf_num(es, o, x0); pdf_num(es, o, y0); o.append("m\n");
                }
                if x0 != x1 || y0 != y1 {
                    if x1 == es.segs[start] && y1 == es.segs[start + 1] {
                        o.append("h\n");
                        start = j + 4;
                    } else { pdf_num(es, o, x1); pdf_num(es, o, y1); o.append("l\n"); }
                }
                j += 4;
            }
            if j > mark { o.append("f\n"); es.segs.resize(mark, 0.0); }
        }
        pen += adv_px(es, shown, glyph, cp, fs) + letter_gap(es, i - used, i, lo + n, spacing);
    }
}
fn pdf_text(es: Es&, o: u8[>..]&, g: const PdfPage&, st: i64, lo: i64, n: i64, x: f64, y: f64, c: i64, alpha: f64) {
    if n == 0 || (c & 255) == 0 { return; }
    let face = style_face(es, st);
    // An oversized line may put a glyph on two sheets. Its baseline
    // alone does not determine which pages receive the outline.
    var clip = false;
    if face >= BUILTIN_FACES && g.width > 0.0 {
        let fs = s_fs(es, st);
        let top = y - face_asc(es, face, fs);
        let bottom = y + face_desc(es, face, fs);
        if bottom <= g.top || top >= g.bottom { return; }
        clip = top < g.top || bottom > g.bottom;
        if clip {
            o.append("q ");
            pdf_num(es, o, g.x); pdf_num(es, o, g.y - (g.bottom - g.top) * g.k);
            pdf_num(es, o, g.width * g.k); pdf_num(es, o, (g.bottom - g.top) * g.k);
            o.append("re W n\n");
        }
    } else if y < g.top || y >= g.bottom { return; }
    let saved = pdf_color(es, o, c, alpha, false);
    if face >= BUILTIN_FACES {
        pdf_outlines(es, o, g, st, face, lo, n, x, y);
        if saved { o.append("Q\n"); }
        if clip { o.append("Q\n"); }
        return;
    }
    // WinAnsi would drop C0 codes and reinterpret C1 as punctuation.
    // Outline just the control glyphs so surrounding text stays selectable.
    var pen = x;
    var start = lo;
    for i in lo..lo + n {
        if !visible_control(es.ltext[i] as i64) { continue; }
        let fs = s_fs(es, st);
        let spacing = s_len(es, st, X_LETTER_SPACING, 0.0);
        if i > start {
            pdf_base_text(es, o, g, st, face, start, i - start, pen, y);
            pen += text_width(es, face, fs, spacing, start, i - start);
        }
        pdf_outlines(es, o, g, st, face, i, 1, pen, y);
        pen += text_width(es, face, fs, spacing, i, 1);
        start = i + 1;
    }
    if start < lo + n { pdf_base_text(es, o, g, st, face, start, lo + n - start, pen, y); }
    if saved { o.append("Q\n"); }
}
fn pdf_base_text(es: Es&, o: u8[>..]&, g: const PdfPage&, st: i64, face: i64, lo: i64, n: i64, x: f64, y: f64) {
    o.append("BT /F");
    push_int(o, face + 1);
    o.push(' ');
    pdf_num(es, o, s_fs(es, st) * g.k);
    o.append("Tf ");
    pdf_num(es, o, s_len(es, st, X_LETTER_SPACING, 0.0) * g.k);
    o.append("Tc ");
    // Collapsed whitespace may split otherwise identical lines into
    // different runs. Anchor words to layout advances, so rounding of
    // base-font widths in a PDF reader does not accumulate across spaces.
    var pen = x;
    var start = 0;
    for i in n {
        if i == 0 || es.ltext[lo + i - 1] == ' ' && es.ltext[lo + i] != ' ' {
            if i > 0 {
                o.append(") Tj ");
                pen += text_width(es, face, s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0), lo + start, i - start);
                start = i;
            }
            o.append("1 0 0 1 ");
            pdf_num(es, o, g.x + pen * g.k);
            pdf_num(es, o, g.y - (y - g.top) * g.k);
            o.append("Tm (");
        }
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
// A zero-length dash with a round cap paints a circle. Distribute the
// intervals along the edge so the first and last dots meet the corners.
fn pdf_edge(es: Es&, o: u8[>..]&, g: const PdfPage&, x0: f64, y0: f64, x1: f64, y1: f64, c: i64, alpha: f64, dotted: bool) {
    if !dotted { pdf_rect(es, o, g, x0, y0, x1, y1, c, alpha); return; }
    let thickness = min(x1 - x0, y1 - y0);
    if thickness <= 0.0 || (c & 255) == 0 || y0 >= g.bottom || y1 <= g.top { return; }
    let length = max(x1 - x0, y1 - y0) - thickness;
    if length <= 0.0 { pdf_rect(es, o, g, x0, y0, x1, y1, c, alpha); return; }
    let count = max(1.0, floor(length / (2.0 * thickness) + 0.5));
    o.append("q ");
    let saved = pdf_color(es, o, c, alpha, true);
    pdf_num(es, o, thickness * g.k);
    o.append("w 1 J [0 ");
    pdf_num(es, o, max(0.01, length * g.k / count));
    o.append("] 0 d ");
    let r = thickness * 0.5;
    pdf_num(es, o, g.x + (x0 + r) * g.k);
    pdf_num(es, o, g.y - (y0 + r - g.top) * g.k);
    o.append("m ");
    pdf_num(es, o, g.x + (x1 - r) * g.k);
    pdf_num(es, o, g.y - (y1 - r - g.top) * g.k);
    o.append("l S Q\n");
    if saved { o.append("Q\n"); }
}
// Only the artwork is rasterized. Text, rules and simple fills remain vector
// commands. RGB and its optional soft mask are separate PDF image streams.
struct PdfImage { w: i64, h: i64, start: i64, alpha: i64, end: i64, form: bool = false }
struct PdfChild { node: i64, index: i64 }
root struct PdfImages {
    items: PdfImage[>..] = [], bytes: u8[>..] = [],
    children: PdfChild[>..] = [], offset: i64 = 0,
}

fn pdf_image_objects(o: u8[>..]&, at: i64[>..]&, images: const PdfImages&) {
    pdf_obj(o, at);
    o.append("<<");
    var id = at.len + 1;
    for i in images.items.len {
        o.append("/Im"); push_int(o, i); o.push(' '); push_int(o, id); o.append(" 0 R");
        id += if images.items[i].alpha < images.items[i].end { 2 } else { 1 };
    }
    o.append(">>\nendobj\n");
    for im in images.items {
        if im.form {
            pdf_obj(o, at);
            o.append("<</Type/XObject/Subtype/Form/BBox[0 0 ");
            push_int(o, im.w); o.push(' '); push_int(o, im.h);
            o.append("]/Resources 3 0 R/Length "); push_int(o, im.end - im.start);
            o.append(">>\nstream\n"); o.append(images.bytes[im.start..im.end]);
            o.append("\nendstream\nendobj\n");
            continue;
        }
        for plane in 2 {
            let start = if plane == 0 { im.start } else { im.alpha };
            let end = if plane == 0 { im.alpha } else { im.end };
            if start == end { continue; }
            pdf_obj(o, at);
            o.append("<</Type/XObject/Subtype/Image/Width "); push_int(o, im.w);
            o.append("/Height "); push_int(o, im.h);
            o.append("/BitsPerComponent 8/ColorSpace");
            if plane == 1 { o.append("/DeviceGray"); }
            else {
                o.append("/DeviceRGB");
                if im.alpha < im.end { o.append("/SMask "); push_int(o, at.len + 1); o.append(" 0 R"); }
            }
            o.append("/Filter/FlateDecode/Length "); push_int(o, end - start);
            o.append(">>\nstream\n"); o.append(images.bytes[start..end]); o.append("\nendstream\nendobj\n");
        }
    }
}

// Trim empty rows and columns before compressing. A small non-repeating
// background on a large sheet should occupy only its actual bounds.
fn pdf_image_tile(es: Es&, o: u8[>..]&, images: PdfImages&, g: const PdfPage&, opacity: f64) {
    var left = es.pw; var right: i64 = 0;
    var top = es.ph; var bottom: i64 = 0;
    for y in es.ph {
        let row = es.la_at + y * es.pw;
        for x in es.pw {
            if es.la[row + x] == 0 { continue; }
            left = min(left, x); right = max(right, x + 1);
            top = min(top, y); bottom = y + 1;
        }
    }
    if bottom <= top { return; }
    let w = right - left; let h = bottom - top;
    let start = images.bytes.len;
    var alpha = start;
    for plane in 2 {
        es.zin.clear();
        var opaque = true;
        for y in top..bottom {
            let pos = y * es.pw + left;
            if plane == 0 {
                let i = es.fb_at + pos * 3;
                es.zin.append(es.fb[i..i + w * 3]);
            } else {
                let i = es.la_at + pos;
                es.zin.append(es.la[i..i + w]);
                if opaque { for j in i..i + w { if es.la[j] != 255 { opaque = false; break; } } }
            }
        }
        if plane == 1 && opaque { break; }
        zlib(es);
        images.bytes.append(es.zout[..]);
        if plane == 0 { alpha = images.bytes.len; }
    }
    // Fixed artwork and repeated backgrounds often recur on consecutive
    // sheets. Limit the search cost even for a document of unique photos.
    var index = images.items.len;
    for i in max(0, images.items.len - 16)..images.items.len {
        let im = images.items[i];
        if !im.form && im.w == w && im.h == h && im.alpha - im.start == alpha - start &&
            im.end - im.start == images.bytes.len - start && images.bytes[im.start..im.end] == images.bytes[start..] {
            index = i; images.bytes.resize(start); break;
        }
    }
    if index == images.items.len {
        images.items.push(PdfImage { w: w, h: h, start: start, alpha: alpha, end: images.bytes.len });
    }
    o.append("q ");
    let a = clamp8(255.0 * opacity);
    if a < 255 { es.pdf_alpha[a] = true; o.append("/A"); push_int(o, a); o.append(" gs "); }
    // PDF readers can sample both endpoints of a scaled image. Make
    // the right and bottom edges exclusive by one output coordinate
    // unit so adjacent tiles do not gain a row or column at a seam.
    let inset = min(0.01, g.k * 0.1);
    pdf_num(es, o, (w as f64) * g.k - inset); o.append("0 0 "); pdf_num(es, o, (h as f64) * g.k - inset);
    pdf_num(es, o, g.x + (es.p_x + left as f64) * g.k);
    pdf_num(es, o, g.y - (es.p_y + bottom as f64 - g.top) * g.k + inset);
    o.append("cm /Im"); push_int(o, index + images.offset); o.append(" Do Q\n");
}

const PDF_BACKGROUND: i64 = 0;
const PDF_REPLACED: i64 = 1;
const PDF_CANVAS: i64 = 2;
const PDF_SHEET: i64 = 3;
const PDF_MARKER: i64 = 4;

// The painter uses a device-space clip and a CSS-space positioning area.
// Tile the visible part only, keeping the same origin for every tile.
fn pdf_art(es: Es&, o: u8[>..]&, images: PdfImages&, g: const PdfPage&, kind: i64, b: i64, r: Rect, areas: Rect[3], st: i64, opacity: f64) {
    let x0 = r0(max(0.0, r.x)) as! i64;
    let x1 = r0(min(g.width, r.x + r.w)) as! i64;
    let y0 = r0(max(g.top, r.y)) as! i64;
    let y1 = r0(min(g.bottom, r.y + r.h)) as! i64;
    if x0 >= x1 || y0 >= y1 || opacity <= 0.0 { return; }
    let sx = es.p_x; let sy = es.p_y; let scale = es.p_s; let zoom = es.cx_zoom;
    es.p_x = 0.0; es.p_y = 0.0; es.p_s = 1.0;
    var y = y0;
    while y < y1 {
        let h = min(512, y1 - y);
        var x = x0;
        while x < x1 {
            let w = min(512, x1 - x);
            let v = layer_open(es, x, y, w, h);
            if kind == PDF_MARKER { draw_marker_image(es, b); }
            else if kind == PDF_REPLACED {
                draw_replaced_image(es, b);
            } else if kind == PDF_BACKGROUND {
                let shape = box_shape(es, b, r.x, r.y, r.w, r.h);
                draw_backgrounds(es, b, shape, r);
            } else {
                let shape = Shape { x0: 0.0, y0: 0.0, x1: w as f64, y1: h as f64 };
                var i = list_len(es, st, X_BACKGROUND_IMAGE);
                while i > 0 {
                    i -= 1;
                    let origin = if kind == PDF_SHEET { named_box(es, st, X_BACKGROUND_ORIGIN, i) } else { 0 };
                    draw_layer(es, st, -1, false, i, shape, areas[min(2, origin)], list_mode(es, st, i));
                }
            }
            if kind == PDF_BACKGROUND || kind == PDF_REPLACED { mask_layer(es, b, w, h); }
            pdf_image_tile(es, o, images, g, opacity);
            layer_restore(es, v);
            if v.round { set_clip(es, v.clip); }
            es.clip_now = v.clip;
            es.cx0 = v.x0; es.cx1 = v.x1; es.cy0 = v.y0; es.cy1 = v.y1;
            x += w;
        }
        y += h;
    }
    es.p_x = sx; es.p_y = sy; es.p_s = scale; es.cx_zoom = zoom;
}

fn pdf_decor(es: Es&, o: u8[>..]&, images: PdfImages&, g: const PdfPage&, b: i64, x: f64, y: f64, w: f64, h: f64, bg: bool) {
    let q = es.boxes[b];
    if bg && b != es.root_box && b != g.canvas {
        if sv(es, q.st, X_BACKGROUND_IMAGE).k == CV_STR || sv(es, q.st, X_MASK_IMAGE).k == CV_STR {
            let r = Rect { x: x, y: y, w: w, h: h };
            pdf_art(es, o, images, g, PDF_BACKGROUND, b, r, [r; 3], q.st, lb_alpha(es, q));
        } else { pdf_rect(es, o, g, x, y, x + w, y + h, s_color(es, q.st, X_BACKGROUND_COLOR), lb_alpha(es, q)); }
    }
    pdf_edge(es, o, g, x, y, x + w, y + lb_bt(es, q), s_color(es, q.st, X_BORDER_TOP_COLOR), lb_alpha(es, q), s_kw(es, q.st, X_BORDER_TOP_STYLE) == W_DOTTED);
    pdf_edge(es, o, g, x, y + h - lb_bb(es, q), x + w, y + h, s_color(es, q.st, X_BORDER_BOTTOM_COLOR), lb_alpha(es, q), s_kw(es, q.st, X_BORDER_BOTTOM_STYLE) == W_DOTTED);
    pdf_edge(es, o, g, x, y, x + lb_bl(es, q), y + h, s_color(es, q.st, X_BORDER_LEFT_COLOR), lb_alpha(es, q), s_kw(es, q.st, X_BORDER_LEFT_STYLE) == W_DOTTED);
    pdf_edge(es, o, g, x + w - lb_br(es, q), y, x + w, y + h, s_color(es, q.st, X_BORDER_RIGHT_COLOR), lb_alpha(es, q), s_kw(es, q.st, X_BORDER_RIGHT_STYLE) == W_DOTTED);
}
fn pdf_item(es: Es&, o: u8[>..]&, images: PdfImages&, g: const PdfPage&, d: DItem, bg: bool) {
    if d.k >= 3 { return; }
    if d.k == 2 {
        let f = visible_fragment(es, d.f);
        if f.k == 1 && f.n == 0 { return; }
        let q = es.boxes[f.box];
        if is_hidden(es, q.st) { return; }
        if f.k == 2 { pdf_decor(es, o, images, g, f.box, q.ax + f.x, q.ay + f.y, f.w, f.h, bg); return; }
        if q.vertical_stack {
            // After transposition the baseline is an x coordinate. The
            // line advances along y, reversed for sideways-lr.
            let up = s_kw(es, q.st, X_WRITING_MODE) == W_SIDEWAYS_LR;
            let y = q.ay + f.y;
            if y + f.h <= g.top || y >= g.bottom { return; }
            if up { o.append("q 0 1 -1 0 "); }
            else { o.append("q 0 -1 1 0 "); }
            pdf_num(es, o, g.x + (q.ax + f.base) * g.k);
            pdf_num(es, o, g.y - (y - g.top + (if up { f.h } else { 0.0 })) * g.k);
            o.append("cm\n");
            let run = PdfPage { x: 0.0, y: 0.0, top: 0.0, bottom: 1.0, k: g.k };
            pdf_text(es, o, run, q.st, f.s, f.n, 0.0, 0.0, s_color_own(es, q.st), lb_alpha(es, q));
            o.append("Q\n");
            return;
        }
        pdf_text(es, o, g, q.st, f.s, f.n, text_ink_x(es, f, q.st, q.ax + f.x), q.ay + f.base, s_color_own(es, q.st), lb_alpha(es, q));
        // underlines of links
        if (sv(es, q.st, X_TEXT_DECORATION_LINE).a as! i64) % 2 == 1 { let y = q.ay + f.base + s_fs(es, q.st) * 0.11; pdf_rect(es, o, g, q.ax + f.x, y, q.ax + f.x + f.w, y + 1.0, s_color_own(es, q.st), lb_alpha(es, q)); }
        return;
    }
    let q = es.boxes[d.box];
    if lb_mkind(es, q) == MARK_IMAGE && !is_hidden(es, q.st) {
        let r, _pic, _tok = marker_image_rect(es, d.box);
        pdf_art(es, o, images, g, PDF_MARKER, d.box, r, [r; 3], q.st, lb_alpha(es, q));
        if q.ctl == CT_MARK { return; }
    }
    if q.ctl == CT_GENERATED && !is_hidden(es, q.st) {
        let r = own_rect(es, d.box);
        pdf_art(es, o, images, g, PDF_REPLACED, d.box, r, [r; 3], q.st, lb_alpha(es, q));
        return;
    }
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
            pdf_decor(es, o, images, clip, d.box, q.ax + slice.x, y - slice.off, slice.w, slice.all, bg);
        }
    } else { pdf_decor(es, o, images, g, d.box, q.ax, q.ay, q.w, q.h, bg); }
    if q.kind == BX_REPL && q.node >= 0 {
        // A screen capture may have populated node_img with a stale snapshot.
        // The form's bounding box clips the child's continuous viewport.
        let tag = es.nodes[q.node].name;
        if tag == A_IFRAME || tag == A_FRAME {
            let x = q.ax + lb_bl(es, q) + lb_pl(es, q);
            let y = q.ay + lb_bt(es, q) + lb_pt(es, q);
            let h = r0(q.h - vedge(es, d.box));
            if y >= g.bottom || y + h <= g.top { return; }
            for sub in images.children {
                if sub.node != q.node { continue; }
                o.append("q ");
                let a = clamp8(255.0 * lb_alpha(es, q));
                if a < 255 { es.pdf_alpha[a] = true; o.append("/A"); push_int(o, a); o.append(" gs "); }
                pdf_num(es, o, g.x); pdf_num(es, o, g.y - (g.bottom - g.top) * g.k);
                pdf_num(es, o, g.width * g.k); pdf_num(es, o, (g.bottom - g.top) * g.k);
                o.append("re W n ");
                pdf_num(es, o, g.k); o.append("0 0 "); pdf_num(es, o, g.k);
                pdf_num(es, o, g.x + x * g.k); pdf_num(es, o, g.y - (y + h - g.top) * g.k);
                o.append("cm /Im"); push_int(o, sub.index); o.append(" Do Q\n");
                break;
            }
            return;
        }
        if es.node_img.get(q.node) || es.node_svg.get(q.node) || es.nodes[q.node].ns == 1 || content_is_image(es, q.st) {
            let r = own_rect(es, d.box);
            pdf_art(es, o, images, g, PDF_REPLACED, d.box, r, [r; 3], q.st, lb_alpha(es, q));
        }
        var x = q.ax + lb_bl(es, q) + lb_pl(es, q);
        var s: i64 = -1;
        if q.ctl == CT_PERMISSION {
            let _icon, label = permission_offsets(es, d.box, x, q.w - hedge(es, d.box));
            x = label;
            s = permission_label(es, q.node);
        }
        if q.ctl == CT_TEXT && !input_type_is(es, q.node, "password") { s = control_value(es, q.node); }
        else if q.ctl == CT_BUTTON { s = button_label(es, q.node); }
        else if q.ctl == CT_SELECT { let op = select_shown(es, q.node); if op >= 0 { s = option_text(es, op); } }
        if s >= 0 { pdf_string(es, o, g, q.st, s, x, q.ay + lb_b0(es, q), s_color_own(es, q.st), lb_alpha(es, q)); }
    }
    if lb_marker(es, q) >= 0 && lb_mkind(es, q) != MARK_IMAGE {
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
fn pdf_fragment(es: Es&, o: u8[>..]&, images: PdfImages&, page: const PdfPage&, d: DItem, bg: bool) {
    if d.k >= 3 { return; }
    let b = if d.k == 2 { es.frags[d.f].box as i64 } else { d.box as i64 };
    if b < 0 || b >= es.page_boxes.len || es.page_boxes[b].band < 0 { pdf_item(es, o, images, page, d, bg); return; }
    let info = es.page_boxes[b];
    let band = es.page_bands[info.band];
    if band.first_top >= 0.0 { pdf_item(es, o, images, page, d, bg); return; }
    let box = es.boxes[band.box];
    if box.ay >= page.bottom || box.ay + box.h <= page.top { return; }
    if b == band.box {
        if band.clone && d.k != 2 && !is_hidden(es, box.st) {
            let top = max(box.ay, page.top);
            pdf_decor(es, o, images, page, b, box.ax, top, box.w, min(box.ay + box.h, page.bottom) - top, bg);
        } else { pdf_item(es, o, images, page, d, bg); }
        return;
    }
    let first = box.ay >= page.top;
    let last = box.ay + box.h <= page.bottom;
    var g = page;
    if band.sliced && ((info.group == band.head && first) || (info.group == band.foot && last)) {
        pdf_item(es, o, images, page, d, bg);
        return;
    }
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
    pdf_item(es, o, images, g, d, bg);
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
fn pdf_transformed(es: Es&, o: u8[>..]&, images: PdfImages&, g: const PdfPage&, d: DItem, bg: bool) {
    if d.k >= 3 { return; }
    let b = if d.k == 2 { es.frags[d.f].box as i64 } else { d.box as i64 };
    let i = bx_tf(es, b);
    if i < 0 { pdf_fragment(es, o, images, g, d, bg); return; }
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
    pdf_fragment(es, o, images, g, d, bg);
    if o.len > start { o.append("Q\n"); } else { o.resize(mark); }
}
fn pdf_obj(o: u8[>..]&, at: i64[>..]&) { at.push(o.len); push_int(o, at.len); o.append(" 0 obj\n"); }
fn pdf_font(o: u8[>..]&, i: i64) {
    let v = i % 4;
    if i < 4 { if v == 0 { o.append("Helvetica"); } else if v == 1 { o.append("Helvetica-Bold"); } else if v == 2 { o.append("Helvetica-Oblique"); } else { o.append("Helvetica-BoldOblique"); } }
    else if i < 8 { if v == 0 { o.append("Times-Roman"); } else if v == 1 { o.append("Times-Bold"); } else if v == 2 { o.append("Times-Italic"); } else { o.append("Times-BoldItalic"); } }
    else { if v == 0 { o.append("Courier"); } else if v == 1 { o.append("Courier-Bold"); } else if v == 2 { o.append("Courier-Oblique"); } else { o.append("Courier-BoldOblique"); } }
}
// The page box is in CSS px until fitting it to the output paper. Margin
// percentages depend on the winning size, even if it was declared later.
struct PdfStyle {
    width: f64, height: f64, rotate: i64 = 0,
    values: CVal[NX], priority: i64[NX],
    size_rank: i64 = 0, rotate_rank: i64 = 0, fs: f64 = 16.0,
}
struct PdfDecl { d: CssDecl, rank: i64 }
fn pdf_paper_name(es: const Es&, name: i64) -> f64, f64 {
    let mm = 96.0 / 25.4;
    if str_eq_ascii(es, name, "a5") { return 148.0 * mm, 210.0 * mm; }
    if str_eq_ascii(es, name, "a4") { return 210.0 * mm, 297.0 * mm; }
    if str_eq_ascii(es, name, "a3") { return 297.0 * mm, 420.0 * mm; }
    if str_eq_ascii(es, name, "b5") { return 176.0 * mm, 250.0 * mm; }
    if str_eq_ascii(es, name, "b4") { return 250.0 * mm, 353.0 * mm; }
    if str_eq_ascii(es, name, "jis-b5") { return 182.0 * mm, 257.0 * mm; }
    if str_eq_ascii(es, name, "jis-b4") { return 257.0 * mm, 364.0 * mm; }
    if str_eq_ascii(es, name, "letter") { return 816.0, 1056.0; }
    if str_eq_ascii(es, name, "legal") { return 816.0, 1344.0; }
    if str_eq_ascii(es, name, "ledger") { return 1056.0, 1632.0; }
    return 0.0, 0.0;
}
fn pdf_size(es: Es&, m: i64, n: i64, pw: f64, ph: f64) -> f64, f64 {
    if n < 1 || n > 2 { return 0.0, 0.0; }
    let a = es.vt[m];
    if a.t != VT_IDENT {
        let w, wok = css_media_num(es, m, 1, FK_LEN);
        let h, hok = css_media_num(es, m + n - 1, 1, FK_LEN);
        if wok && hok { return w, h; }
        return 0.0, 0.0;
    }
    if n == 1 && (a.s == W_AUTO || a.s == W_INITIAL || a.s == W_UNSET) { return pw, ph; }
    var direction: i64 = 0;
    var sheet: i64 = -1;
    for i in m..m + n {
        let t = es.vt[i];
        if t.t != VT_IDENT { return 0.0, 0.0; }
        if str_eq_ascii(es, t.s, "portrait") || str_eq_ascii(es, t.s, "landscape") {
            if direction != 0 { return 0.0, 0.0; }
            direction = if str_eq_ascii(es, t.s, "landscape") { 1 } else { -1 };
        } else {
            if sheet >= 0 { return 0.0, 0.0; }
            sheet = t.s;
        }
    }
    if sheet < 0 {
        if direction > 0 { return max(pw, ph), min(pw, ph); }
        return min(pw, ph), max(pw, ph);
    }
    let w, h = pdf_paper_name(es, sheet);
    if direction > 0 { return h, w; }
    return w, h;
}
fn pdf_descriptor(es: Es&, page: PdfStyle&, key: i64, m: i64, n: i64, rank: i64, pw: f64, ph: f64) {
    if n < 1 || n > 2 { return; }
    if str_eq_ascii(es, key, "size") {
        if rank < page.size_rank { return; }
        let w, h = pdf_size(es, m, n, pw, ph);
        if w >= 1.0 && h >= 1.0 && w <= 1000000.0 && h <= 1000000.0 {
            page.width = w; page.height = h; page.size_rank = rank;
        }
        return;
    }
    if str_eq_ascii(es, key, "page-orientation") {
        if n != 1 || es.vt[m].t != VT_IDENT || rank < page.rotate_rank { return; }
        let s = es.vt[m].s;
        if str_eq_ascii(es, s, "rotate-left") { page.rotate = 270; }
        else if str_eq_ascii(es, s, "rotate-right") { page.rotate = 90; }
        else if str_eq_ascii(es, s, "upright") { page.rotate = 0; }
        else { return; }
        page.rotate_rank = rank;
        return;
    }
}
fn pdf_decl_rank(d: CssDecl, layer: i64, specificity: i64) -> i64 {
    return (if d.imp { 10000 - layer } else { 1 + layer }) * 131072 + specificity;
}
// Use ordinary expanded CSS declarations, but keep the winners separate
// from the document root. Page styles never cascade back to its children.
fn pdf_collect(page: PdfStyle&, rules: PdfDecl[>..]&, d: CssDecl, layer: i64, specificity: i64) {
    let rank = pdf_decl_rank(d, layer, specificity);
    if d.prop == X_WRITING_MODE || d.prop == X_DIRECTION || d.prop == X_FONT_SIZE {
        if rank >= page.priority[d.prop] {
            page.values[d.prop] = d.v;
            page.priority[d.prop] = rank;
        }
    } else { rules.push(PdfDecl { d: d, rank: rank }); }
}
fn pdf_value(es: const Es&, page: const PdfStyle&, p: i64) -> CVal {
    let v = page.values[p];
    if page.priority[p] != 0 && (v.k != CV_KW || (v.s != W_INITIAL && v.s != W_INHERIT && v.s != W_UNSET)) { return v; }
    if es.root_st >= 0 && (v.s == W_INHERIT || v.s != W_INITIAL && es.css_inh[p]) { return sv(es, es.root_st, p); }
    return es.css_init[p];
}
fn pdf_ink(es: Es&, page: const PdfStyle&, p: i64, current: i64) -> i64 {
    let v = pdf_value(es, page, p);
    if v.k == CV_COLOR { return cv_rgba(v); }
    if v.k == CV_STR && es.root_st >= 0 { return col_text(es, v.s, current, es.root_st); }
    if v.k == CV_KW && v.s == W_CURRENTCOLOR { return current; }
    return 0;
}
fn pdf_length(es: Es&, page: const PdfStyle&, p: i64, basis: f64, fallback: f64) -> f64 {
    if page.priority[p] == 0 { return fallback; }
    let v = pdf_value(es, page, p);
    if v.k == CV_LEN { return v.a; }
    if v.k == CV_DIM && v.s == U_PCT { return basis * v.a / 100.0; }
    es.cx_st = -1; es.cx_node = -1; es.cx_lh = -1; es.cx_zoom = 1.0;
    if v.k == CV_CALC { return css_calc(es, v.s, page.fs, basis); }
    if v.k == CV_DIM { return css_abs_px(es, v.a, v.s, page.fs); }
    return if v.k == CV_KW && v.s == W_AUTO && p >= X_MARGIN_TOP && p <= X_MARGIN_LEFT { 0.0 } else { fallback };
}
fn pdf_line_width(es: Es&, page: const PdfStyle&, style: i64, width: i64) -> f64 {
    let kind = pdf_value(es, page, style).s;
    if kind == W_NONE || kind == W_HIDDEN || page.priority[style] == 0 { return 0.0; }
    return max(0.0, pdf_length(es, page, width, 0.0, 3.0));
}
// A page selector list uses the strongest matching selector. The three
// specificity components count page names, first/blank and left/right.
fn pdf_selector(es: Es&, selector: i64, name: i64, index: i64) -> i64 {
    if selector < 0 { return 0; }
    let text = es.strs[selector];
    var sp = SelP { pos: text.start, end: text.start + text.len };
    let left = (index % 2 == 0) == es.page_settings.first_left;
    var best = -1;
    loop {
        sp_ws(es, sp);
        let id = sp_ident(es, sp, false);
        var ok = id < 0 || id == name;
        var first = 0;
        var side = 0;
        while sp_unit(es, sp, 0) == ':' {
            sp.pos += 1;
            let pseudo = sp_ident(es, sp, true);
            if pseudo < 0 { return -1; }
            if str_eq_ascii(es, pseudo, "first") { ok = ok && index == 0; first += 1; }
            else if str_eq_ascii(es, pseudo, "blank") { ok = false; first += 1; }
            else if str_eq_ascii(es, pseudo, "left") { ok = ok && left; side += 1; }
            else if str_eq_ascii(es, pseudo, "right") { ok = ok && !left; side += 1; }
            else { return -1; }
        }
        if id < 0 && first + side == 0 { return -1; }
        if ok { best = max(best, (if id < 0 { 0 } else { 65536 }) + min(first, 255) * 256 + min(side, 255)); }
        sp_ws(es, sp);
        if sp.pos == sp.end { return best; }
        if sp_unit(es, sp, 0) != ',' { return -1; }
        sp.pos += 1;
    }
}
recursive fn pdf_paper(es: Es&, p: Val) -> PrintSettings {
    var paper_w = param_num(es, p, "paperWidth", 8.5) * 96.0;
    var paper_h = param_num(es, p, "paperHeight", 11.0) * 96.0;
    if truthy(es, param(es, p, "landscape")) { let t = paper_w; paper_w = paper_h; paper_h = t; }
    return PrintSettings { width: paper_w, height: paper_h, scale: param_num(es, p, "scale", 1.0),
        prefer: truthy(es, param(es, p, "preferCSSPageSize")),
        left: param_num(es, p, "marginLeft", 0.4) * 96.0,
        right: param_num(es, p, "marginRight", 0.4) * 96.0,
        top: param_num(es, p, "marginTop", 0.4) * 96.0,
        bottom: param_num(es, p, "marginBottom", 0.4) * 96.0 };
}

// Discover images before the synchronous PDF pass, using the same print
// media dimensions. Named sheets do not have a DOM style of their own.
recursive fn pdf_wants(es: Es&, p: Val) {
    let settings = pdf_paper(es, p);
    if settings.scale <= 0.0 || settings.width <= 0.0 || settings.height <= 0.0 { return; }
    let w, h = paper_view(settings);
    let old = es.print; let vw = es.vw; let vh = es.vh;
    es.print = true; es.vw = w; es.vh = h;
    dom_touch(es);
    style_update(es);
    if param_true(es, p, "printBackground") {
        var page = PdfStyle { width: w, height: h, values: [CVal {}; NX], priority: [0; NX] };
        var rules: PdfDecl[>..] = [];
        pdf_declarations(es, page, rules, -1, -1);
        for rule in rules {
            let d = rule.d;
            if d.prop == X_BACKGROUND_IMAGE && d.v.k == CV_STR { css_want(es, d.v.s, d.v.source); }
        }
    }
    es.print = old; es.vw = vw; es.vh = vh;
    dom_touch(es);
}

fn pdf_declarations(es: Es&, page: PdfStyle&, rules: PdfDecl[>..]&, name: i64, index: i64) {
    for i in es.named_use.len {
        let rule = es.named_rules[es.named_use[i]];
        if !rule.page || es.named_roots[i] != es.doc { continue; }
        let specificity = if index < 0 { 0 } else { pdf_selector(es, rule.name, name, index) };
        if specificity < 0 { continue; }
        let layer = css_layer_at(es, rule.layer);
        let range = css_inline(es, rule.body);
        let start = range / 65536;
        for j in start..start + range % 65536 {
            let d = es.decls[j];
            if d.prop != -3 { pdf_collect(page, rules, d, layer, specificity); continue; }
            if es.root_st < 0 { continue; }
            let old = es.sub_node;
            es.sub_node = es.styles[es.root_st].node;
            let resolved = css_subst_decl(es, d, es.styles[es.root_st].vars);
            es.sub_node = old;
            if resolved < 0 { continue; }
            let v = es.strs[resolved];
            let mark = es.decls.len;
            css_decl(es, d.name, v.start, v.start + v.len, d.imp);
            for k in mark..es.decls.len { pdf_collect(page, rules, es.decls[k], layer, specificity); }
            es.decls.resize(mark);
        }
    }
}

fn pdf_style(es: Es&, pw: f64, ph: f64, name: i64, index: i64) -> PdfStyle {
    var page = PdfStyle { width: pw, height: ph, values: [CVal {}; NX], priority: [0; NX] };
    var rules: PdfDecl[>..] = [];
    pdf_declarations(es, page, rules, name, index);
    let mode = pdf_value(es, page, X_WRITING_MODE).s;
    let rtl = pdf_value(es, page, X_DIRECTION).s == W_RTL;
    if es.root_st >= 0 { page.fs = s_fs(es, es.root_st); }
    page.fs = pdf_length(es, page, X_FONT_SIZE, page.fs, page.fs);
    for rule in rules {
        let d = rule.d;
        if d.prop == -4 && (str_eq_ascii(es, d.name, "size") || str_eq_ascii(es, d.name, "page-orientation")) {
            let v = es.strs[d.v.s];
            let m = es.vt.len;
            css_tokens(es, v.start, v.start + v.len);
            pdf_descriptor(es, page, d.name, m, es.vt.len - m, rule.rank, pw, ph);
            es.vt.resize(m);
        } else if d.prop >= 0 && d.prop < NX {
            let p = if d.flow { flow_prop_for(d.prop, mode, rtl) } else { d.prop as i64 };
            if rule.rank >= page.priority[p] {
                page.values[p] = d.v;
                page.priority[p] = rule.rank;
            }
        }
    }
    return page;
}

// With a specified page area, auto margins absorb free space. If the
// area is auto instead, each auto margin contributes zero.
fn pdf_axis(es: Es&, page: const PdfStyle&, axis: i64, area: f64, edges: f64, m: f64[4]&) -> f64 {
    let paper = if axis == 0 { page.height } else { page.width };
    if area < 0.0 { return paper; }
    let a = axis; let b = axis + 2;
    let auto_a = page.priority[X_MARGIN_TOP + a] > 0 && pdf_value(es, page, X_MARGIN_TOP + a).s == W_AUTO;
    let auto_b = page.priority[X_MARGIN_TOP + b] > 0 && pdf_value(es, page, X_MARGIN_TOP + b).s == W_AUTO;
    let used = area + edges + m[a] + m[b];
    let room = max(0.0, paper - used);
    if auto_a && auto_b { m[a] = room * 0.5; m[b] = room * 0.5; }
    else if auto_a { m[a] = room; }
    else if auto_b { m[b] = room; }
    return area + edges + m[a] + m[b];
}

const PDF_BG_PROPS: i64[5] = [X_BACKGROUND_IMAGE, X_BACKGROUND_POSITION, X_BACKGROUND_SIZE, X_BACKGROUND_REPEAT, X_BACKGROUND_ORIGIN];
fn pdf_sheet(es: Es&, name: i64, index: i64, top: f64) -> PrintSheet {
    // Beyond :first, equal names on the same side share a cascade.
    // Avoid parsing the same declarations for every sheet of a long job.
    if index >= 3 && es.page_sheets[index - 2].name == name {
        var same = es.page_sheets[index - 2];
        same.top = top;
        return same;
    }
    let settings = es.page_settings;
    var paper_w = settings.width;
    var paper_h = settings.height;
    let scale = settings.scale;
    let prefer = settings.prefer;
    var page = pdf_style(es, paper_w, paper_h, name, index);
    var frame = PrintFrame {};
    let current = pdf_ink(es, page, X_COLOR, 0x000000ff);
    frame.background = pdf_ink(es, page, X_BACKGROUND_COLOR, current);
    for i in 5 { frame.layers[i] = pdf_value(es, page, PDF_BG_PROPS[i]); }
    frame.outline = pdf_line_width(es, page, X_OUTLINE_STYLE, X_OUTLINE_WIDTH);
    frame.offset = pdf_length(es, page, X_OUTLINE_OFFSET, 0.0, 0.0);
    frame.ink = pdf_ink(es, page, X_OUTLINE_COLOR, current);
    var m = [settings.top, settings.right, settings.bottom, settings.left];
    var edge = [0.0; 4];
    for i in 4 {
        let basis = if i % 2 == 0 { page.height } else { page.width };
        m[i] = pdf_length(es, page, X_MARGIN_TOP + i, basis, m[i]);
        frame.padding[i] = max(0.0, pdf_length(es, page, X_PADDING_TOP + i, basis, 0.0));
        frame.border[i] = pdf_line_width(es, page, X_BORDER_TOP_STYLE + i, X_BORDER_TOP_WIDTH + i);
        frame.dotted[i] = pdf_value(es, page, X_BORDER_TOP_STYLE + i).s == W_DOTTED;
        frame.color[i] = pdf_ink(es, page, X_BORDER_TOP_COLOR + i, current);
        edge[i] = frame.padding[i] + frame.border[i];
    }
    let width = pdf_length(es, page, X_WIDTH, page.width, -1.0);
    let height = pdf_length(es, page, X_HEIGHT, page.height, -1.0);
    page.width = pdf_axis(es, page, 1, width, edge[1] + edge[3], m);
    page.height = pdf_axis(es, page, 0, height, edge[0] + edge[2], m);
    var left = m[3] + edge[3]; var right = m[1] + edge[1];
    var top_margin = m[0] + edge[0]; var bottom = m[2] + edge[2];
    // If CSS leaves no printable area, Chromium retries with the
    // requested paper and margins. Reject unusable API settings below.
    if page.width <= left + right || page.height <= top_margin + bottom {
        page.width = paper_w; page.height = paper_h; page.rotate = 0; frame = PrintFrame {};
        left = settings.left; right = settings.right; top_margin = settings.top; bottom = settings.bottom;
    }
    let w = (page.width - left - right) / scale;
    let h = (page.height - top_margin - bottom) / scale;
    if w < 1.0 || h < 1.0 { es.page_settings.invalid = true; }
    // With fixed output paper, preserve CSS page breaks. Centre a smaller
    // sheet or shrink an oversized one uniformly, matching print preview.
    if prefer { paper_w = page.width; paper_h = page.height; }
    else if (paper_w > paper_h) != (page.width > page.height) {
        let t = paper_w; paper_w = paper_h; paper_h = t;
    }
    let fit = min(1.0, min(paper_w / page.width, paper_h / page.height));
    let pw = paper_w * 0.75; let ph = paper_h * 0.75;
    let k = 0.75 * scale * fit;
    let ml = 0.75 * ((paper_w - page.width * fit) * 0.5 + left * fit);
    let inset = (paper_h - page.height * fit) * 0.5;
    let mt = 0.75 * (inset + top_margin * fit);
    let mb = 0.75 * (inset + bottom * fit);
    // Visibility suppresses the page decorations but keeps their geometry.
    // The document itself has an independent visibility cascade.
    let visibility = pdf_value(es, page, X_VISIBILITY).s;
    if visibility == W_HIDDEN || visibility == W_COLLAPSE {
        frame.layers[0] = CVal {}; frame.background = 0; frame.ink = 0; frame.color = [0; 4];
    }
    frame.inset_x = 0.375 * (paper_w - page.width * fit);
    frame.inset_y = 0.375 * (paper_h - page.height * fit);
    for i in 4 {
        frame.border[i] *= 0.75 * fit;
        frame.padding[i] *= 0.75 * fit;
    }
    frame.outline *= 0.75 * fit; frame.offset *= 0.75 * fit;
    let restart, step = pdf_page_counter(es, page);
    let counters = PrintCounterStyle { reset: pdf_value(es, page, X_COUNTER_RESET),
        increment: pdf_value(es, page, X_COUNTER_INCREMENT), assigned: pdf_value(es, page, X_COUNTER_SET) };
    return PrintSheet { frame: frame, counters: counters, page_restart: restart, page_step: step, name: name, top: top, w: max(1.0, w), h: max(1.0, h),
        pw: pw, ph: ph, k: k, ml: ml, mt: mt, mb: mb, rotate: page.rotate };
}

// A propagated canvas gradient spans the strip of sheets before it
// fragments. Sample axis-aligned gradients at CSS pixel centers and
// coalesce equal colors into vector rectangles. Bound the number of
// intervals on unusually large sheets.
fn pdf_canvas_gradient(es: Es&, o: u8[>..]&, g: const PdfPage&, page: const PrintSheet&, st: i64,
    strip_width: f64, strip_x: f64, left: f64, top: f64, right: f64, bottom: f64) {
    let v = sv(es, st, X_BACKGROUND_IMAGE);
    if v.k != CV_STR { return; }
    let text = es.strs[v.s];
    let mark = es.vt.len;
    css_tokens(es, text.start, text.start + text.len);
    if es.vt.len != mark + 1 { es.vt.resize(mark); return; }
    let tok = es.vt[mark];
    es.vt.resize(mark);
    if tok.t != VT_FUNC || !is_gradient(es, tok.s) || tok.hi <= tok.lo { return; }
    let vertical = es.boxes[es.root_box].vertical_stack;
    let last = es.page_sheets[es.page_sheets.len - 1];
    let width = if vertical { strip_width } else { page.w };
    let height = if vertical { page.h } else { last.top + last.h };
    let scale = es.p_s;
    es.p_s = 1.0;
    let gr = grad_parse(es, tok, width, height, st);
    es.p_s = scale;
    if gr.k != 0 || es.gstops.len == 0 { return; }
    let across = abs_f(gr.dy * height) < 0.000001;
    if !across && abs_f(gr.dx * width) >= 0.000001 { return; }
    let x = if vertical { strip_x } else { 0.0 };
    let y = if vertical { 0.0 } else { page.top };
    let n = min(1024.0, ceil_f(if across { page.w } else { page.h })) as! i64;
    var start = 0.0;
    var color = -1;
    for i in 0..n + 1 {
        let t = (i as f64 + 0.5) / (n as f64);
        let sample = if i == n { -1 } else { grad_at(es, gr, x + page.w * t, y + page.h * t) };
        if sample == color { continue; }
        let end = (i as f64) / (n as f64);
        if i > 0 {
            if across {
                pdf_rect(es, o, g, left + start * (right - left), top, left + end * (right - left), bottom, color, 1.0);
            } else {
                pdf_rect(es, o, g, left, top + start * (bottom - top), right, top + end * (bottom - top), color, 1.0);
            }
        }
        color = sample;
        start = end;
    }
}

// Paint in sheet coordinates before clipping the document to its page
// area. The page background covers the margins. The document canvas
// extends only through the padding.
fn pdf_frame(es: Es&, o: u8[>..]&, images: PdfImages&, page: const PrintSheet&, canvas: i64, bg: bool, strip_width: f64, strip_x: f64) {
    let f = page.frame;
    let g = PdfPage { x: 0.0, y: page.ph, top: 0.0, bottom: page.ph, k: 1.0 };
    if bg {
        pdf_rect(es, o, g, f.inset_x, f.inset_y, page.pw - f.inset_x, page.ph - f.inset_y, f.background, 1.0);
    }
    let left = page.ml - f.padding[3];
    let right = page.ml + page.w * page.k + f.padding[1];
    let top = page.mt - f.padding[0];
    let bottom = page.ph - page.mb + f.padding[2];
    if bg && f.layers[0].k == CV_STR {
        // The page box has no DOM node. Give it a temporary computed style
        // so the normal layer painter can resolve its size and repeat lists.
        let st = es.styles.len;
        let at = es.cvals.len;
        var style = es.styles[es.root_st]; style.values = at as i32;
        es.styles.push(style);
        for i in NX { es.cvals.push(es.css_init[i]); }
        for i in 5 { es.cvals[at + PDF_BG_PROPS[i]] = f.layers[i]; }
        es.cvals[at + X_FONT_SIZE] = sv(es, es.root_st, X_FONT_SIZE);
        let k = page.k / es.page_settings.scale;
        let sheet = PdfPage { width: page.pw / k, x: 0.0, y: page.ph, k: k, top: 0.0, bottom: page.ph / k };
        let r = Rect { x: f.inset_x / k, y: f.inset_y / k, w: (page.pw - 2.0 * f.inset_x) / k, h: (page.ph - 2.0 * f.inset_y) / k };
        let padding = Rect { x: left / k, y: top / k, w: (right - left) / k, h: (bottom - top) / k };
        let border = Rect { x: (left - f.border[3]) / k, y: (top - f.border[0]) / k,
            w: padding.w + (f.border[1] + f.border[3]) / k, h: padding.h + (f.border[0] + f.border[2]) / k };
        let content = Rect { x: page.ml / k, y: page.mt / k, w: page.w * page.k / k, h: page.h * page.k / k };
        pdf_art(es, o, images, sheet, PDF_SHEET, -1, r, [border, padding, content], st, 1.0);
        es.cvals.resize(at); es.styles.resize(st);
    }
    if canvas >= 0 {
        let color = s_color(es, es.boxes[canvas].st, X_BACKGROUND_COLOR);
        pdf_rect(es, o, g, left, top, right, bottom, color, 1.0);
        let st = es.boxes[canvas].st;
        if sv(es, st, X_BACKGROUND_IMAGE).k == CV_STR {
            let mark = o.len;
            pdf_canvas_gradient(es, o, g, page, st, strip_width, strip_x, left, top, right, bottom);
            if o.len == mark {
                let k = page.k;
                let width = (right - left) / k;
                let height = (bottom - top) / k;
                let sheet = PdfPage { width: width, x: left, y: page.ph - top, k: k, top: 0.0, bottom: height };
                let r = Rect { x: 0.0, y: 0.0, w: width, h: height };
                let last = es.page_sheets[es.page_sheets.len - 1];
                let vertical = es.boxes[es.root_box].vertical_stack;
                var area = r;
                if vertical { area.x = -strip_x; area.w = strip_width; }
                else { area.y = -page.top; area.h = last.top + last.h; }
                pdf_art(es, o, images, sheet, PDF_CANVAS, canvas, r, [area; 3], st, 1.0);
            }
        }
    }
    let x0 = left - f.border[3]; let x1 = right + f.border[1];
    let y0 = top - f.border[0]; let y1 = bottom + f.border[2];
    pdf_edge(es, o, g, x0, y0, x1, top, f.color[0], 1.0, f.dotted[0]);
    pdf_edge(es, o, g, right, y0, x1, y1, f.color[1], 1.0, f.dotted[1]);
    pdf_edge(es, o, g, x0, bottom, x1, y1, f.color[2], 1.0, f.dotted[2]);
    pdf_edge(es, o, g, x0, y0, left, y1, f.color[3], 1.0, f.dotted[3]);
    if f.outline > 0.0 {
        let d = f.offset + f.outline;
        pdf_rect(es, o, g, x0 - d, y0 - d, x1 + d, y0 - f.offset, f.ink, 1.0);
        pdf_rect(es, o, g, x0 - d, y1 + f.offset, x1 + d, y1 + d, f.ink, 1.0);
        pdf_rect(es, o, g, x0 - d, y0 - d, x0 - f.offset, y1 + d, f.ink, 1.0);
        pdf_rect(es, o, g, x1 + f.offset, y0 - d, x1 + d, y1 + d, f.ink, 1.0);
    }
}

fn pdf_contents(es: Es&, c: u8[>..]&, images: PdfImages&, page: const PrintSheet&, canvas: i64, bg: bool, strip_width: f64, strip_x: f64) {
    let w = page.w; let h = page.h; let ph = page.ph; let k = page.k;
    let ml = page.ml; let mt = page.mt; let mb = page.mb;
    let top = page.top;
    let g = PdfPage { width: w, canvas: canvas, x: ml, y: ph - mt, k: k, top: top, bottom: top + h };
    if es.root_box >= 0 { pdf_frame(es, c, images, page, canvas, bg, strip_width, strip_x); }
    if es.tforms.len > 0 { pdf_origins(es, g); }
    if es.tforms.len > 0 || es.page_bands.len > 0 && es.root_box >= 0 && es.boxes[es.root_box].vertical_stack {
        pdf_num(es, c, ml); pdf_num(es, c, mb);
        pdf_num(es, c, w * k); pdf_num(es, c, h * k);
        c.append("re W n\n");
    }
    for item in es.dl {
        if item.k >= 3 { continue; }
        let b = if item.k == 2 { es.frags[item.f].box as i64 } else { item.box as i64 };
        var clip = g;
        if b >= 0 && b < es.page_boxes.len && es.page_boxes[b].fixed {
            clip.top = 0.0;
            clip.bottom = h;
            // Fixed fills use the page area's origin on every sheet.
            // Transformed output already has a sheet-space clip above.
            clip.clip_sides = es.tforms.len == 0;
        } else if b >= 0 && b < es.page_boxes.len && es.page_boxes[b].band >= 0 {
            let band = es.page_bands[es.page_boxes[b].band];
            if band.first_top >= 0.0 {
                if top < band.first_top || top > band.last_top { continue; }
                clip.x += (if es.doc_back { strip_x + w - band.strip } else { band.strip - strip_x }) * k;
                clip.top = band.first_top;
                clip.bottom = band.first_top + h;
            }
        } else if b >= 0 && b < es.page_boxes.len && es.page_boxes[b].float_owner >= 0 {
            let owner = es.page_boxes[b].float_owner;
            let f = es.boxes[owner];
            if top >= f.ay + es.page_boxes[owner].left_exclusion_end && top < f.ay + f.h {
                // Remove only the exclusion, retaining the containing
                // block's content origin and the float's own margin.
                clip.x -= (f.x - inline_origin(es, f.parent) - lb_ml(es, f)) * k;
            }
        }
        if es.tforms.len == 0 && es.root_box >= 0 && es.boxes[es.root_box].vertical_stack {
            clip.clip_sides = true;
            clip.clip_left = (ml - clip.x) / k;
        }
        if es.tforms.len > 0 { pdf_transformed(es, c, images, clip, item, bg); }
        else { pdf_fragment(es, c, images, clip, item, bg); }
    }
}

fn pdf_layout(es: Es&, child: bool) -> i64 {
    if child {
        es.page_boxes.clear(); es.page_bands.clear(); es.page_sheets.clear();
        display_list(es);
        es.page_sheets.push(PrintSheet { name: -1, top: 0.0, w: es.vw, h: es.vh, pw: es.vw, ph: es.vh,
            ml: 0.0, mt: 0.0, mb: 0.0, k: 1.0, rotate: 0 });
        return 1;
    }
    es.paginating = true;
    // The first page name can come from an in-flow descendant. Resolve
    // the initial containing block again if that changes its dimensions.
    var first = pdf_sheet(es, -1, 0, 0.0);
    let initial_invalid = es.page_settings.invalid;
    // A changed sheet width may rewrap earlier content and move a later
    // break. Bound the number of relayouts even for oscillating documents.
    for pass in 4 {
        es.page_settings.changed = false;
        es.page_boxes.clear(); es.page_bands.clear(); es.page_sheets.clear();
        es.page_settings.invalid = false;
        es.vw = first.w; es.vh = first.h;
        dom_touch(es);
        display_list(es);
        if es.page_sheets.len == 0 {
            es.page_settings.invalid = initial_invalid;
            es.page_sheets.push(first);
            break;
        }
        first = es.page_sheets[0];
        if !es.page_settings.changed && es.vw == first.w && es.vh == first.h { break; }
    }
    es.page_constraints.clear();
    es.paginating = false;
    return page_at(es, max(es.page_min_h, es.doc_h) - 0.5) + 1;
}

fn pdf_document(es: Es&, id: i64, pages: i64, images: PdfImages&, bg: bool) {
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
    o.append(">>/ExtGState ");
    push_int(o, 4 + 2 * pages);
    o.append(" 0 R/XObject "); push_int(o, 5 + 2 * pages);
    o.append(" 0 R>>\nendobj\n");
    let canvas = if bg && es.root_box >= 0 { canvas_source(es) } else { -1 };
    var margins = PdfMargins {};
    pdf_margin_rules(es, margins);
    es.page_sheets.resize(pages);
    var strip_width = 0.0;
    for sheet in es.page_sheets { strip_width += sheet.w; }
    var strip_x = 0.0;
    for i in pages {
        let page = es.page_sheets[i];
        let pw = page.pw; let ph = page.ph;
        pdf_obj(o, at);
        o.append("<</Type/Page/Parent 2 0 R/Resources 3 0 R/MediaBox[0 0 ");
        pdf_num(es, o, pw);
        pdf_num(es, o, ph);
        o.append("]");
        if page.rotate != 0 { o.append("/Rotate "); push_int(o, page.rotate); }
        o.append("/Contents ");
        push_int(o, 5 + i * 2);
        o.append(" 0 R>>\nendobj\n");
        var c: u8[>..] = [];
        // Scope the existing document clip to its own graphics state.
        // Margin boxes belong to the sheet and never participate in breaks.
        var boxes = [PdfMarginBox {}; 16];
        pdf_margin_advance(es, margins, page, pages);
        let generated = pdf_margin_layout(es, margins, page, i, boxes);
        if generated { c.append("q\n"); }
        pdf_contents(es, c, images, page, canvas, bg, strip_width, strip_x);
        if generated {
            c.append("Q\n");
            pdf_margin_paint(es, c, page, boxes, bg);
        }
        strip_x += page.w;
        pdf_obj(o, at);
        o.append("<</Length ");
        push_int(o, c.len);
        o.append(">>\nstream\n");
        o.append(c[..]);
        o.append("\nendstream\nendobj\n");
    }
    pdf_obj(o, at);
    o.append("<<");
    for i in 256 {
        if !es.pdf_alpha[i] { continue; }
        o.append("/A"); push_int(o, i); o.append("<</ca ");
        pdf_frac(es, o, (i as f64) / 255.0);
        o.append("/CA "); pdf_frac(es, o, (i as f64) / 255.0);
        o.append(">>");
    }
    o.append(">>\nendobj\n");
    pdf_image_objects(o, at, images);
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
    reply_open(es, id);
    out(es, "{\"data\":\"");
    out_base64(es, o[..]);
    out(es, "\"}");
    reply_close(es);
}

// Only the embedding document knows the box size after pagination. Return
// frame keys, never DOM handles, across the host boundary.
recursive fn pdf_children(es: Es&, entries: Val, measure: bool, images: PdfImages&) {
    if entries.k != VK_OBJ { return; }
    for i in es.objs[entries.r].el_len {
        let v = el_get(es, entries.r, i);
        let key = if measure { v } else { param(es, v, "key") };
        if key.k != VK_NUM { continue; }
        let owner, found = hook1(es, "frameElement", key);
        let n = node_of(es, owner);
        if !found || n < 0 { continue; }
        let index = if measure { key.n } else { param_num(es, v, "index", -1.0) };
        images.children.push(PdfChild { node: n, index: index as! i64 });
    }
}

fn pdf_viewports(es: Es&, id: i64, images: const PdfImages&) {
    reply_open(es, id);
    out(es, "{\"frames\":[");
    var comma = false;
    for sub in images.children {
        let n = sub.node;
        for b in es.boxes.len {
            let q = es.boxes[b];
            if q.node != n || q.kind != BX_REPL || q.anon || is_hidden(es, q.st) { continue; }
            let w = r0(q.w - hedge(es, b)); let h = r0(q.h - vedge(es, b));
            if w > 0.0 && h > 0.0 {
                if comma { out(es, ","); }
                out(es, "{\"key\":"); out_int(es, sub.index);
                out(es, ",\"width\":"); out_num(es, w);
                out(es, ",\"height\":"); out_num(es, h); out(es, "}");
                comma = true;
            }
            break;
        }
    }
    out(es, "]}");
    reply_close(es);
}

// The last resource is the form itself. Its commands use CSS pixels and
// reference the same font and graphics-state dictionary as the outer pages.
fn pdf_export(es: Es&, id: i64, images: PdfImages&, bg: bool) {
    var c: u8[>..] = [];
    let page = es.page_sheets[0];
    let canvas = if bg && es.root_box >= 0 { canvas_source(es) } else { -1 };
    pdf_contents(es, c, images, page, canvas, bg, page.w, 0.0);
    reply_open(es, id);
    out(es, "{\"items\":[");
    for im in images.items {
        out(es, "{\"w\":"); out_int(es, im.w); out(es, ",\"h\":"); out_int(es, im.h);
        out(es, ",\"data\":\""); out_base64(es, images.bytes[im.start..im.alpha]);
        if im.alpha < im.end {
            out(es, "\",\"mask\":\""); out_base64(es, images.bytes[im.alpha..im.end]);
        }
        out(es, "\"},");
    }
    out(es, "{\"form\":true,\"w\":"); out_num(es, page.w); out(es, ",\"h\":"); out_num(es, page.h);
    out(es, ",\"data\":\""); out_base64(es, c[..]);
    out(es, "\"}],\"alpha\":[");
    var comma = false;
    for i in 256 {
        if !es.pdf_alpha[i] { continue; }
        if comma { out(es, ","); }
        out_int(es, i); comma = true;
    }
    out(es, "]}");
    reply_close(es);
}

recursive fn pdf_import(es: Es&, job: Val, images: PdfImages&) {
    images.offset = param_num(es, job, "offset", 0.0) as! i64;
    let states = param(es, job, "alpha");
    if states.k == VK_OBJ {
        for i in es.objs[states.r].el_len {
            let a = el_get(es, states.r, i);
            if a.k == VK_NUM && a.n >= 0.0 && a.n < 256.0 { es.pdf_alpha[a.n as! i64] = true; }
        }
    }
    let assets = param(es, job, "assets");
    if assets.k != VK_OBJ { return; }
    for i in es.objs[assets.r].el_len {
        let v = el_get(es, assets.r, i);
        let data = param_str(es, v, "data"); let mask = param_str(es, v, "mask");
        let start = images.bytes.len;
        es.isrc.clear();
        if data >= 0 { image_base64(es, data); }
        let alpha = start + es.isrc.len;
        if mask >= 0 { image_base64(es, mask); }
        images.bytes.append(es.isrc[..]);
        es.isrc.clear();
        images.items.push(PdfImage { w: r0(param_num(es, v, "w", 0.0)) as! i64, h: r0(param_num(es, v, "h", 0.0)) as! i64,
            start: start, alpha: alpha, end: images.bytes.len, form: param_true(es, v, "form") });
    }
}

recursive fn cdp_pdf(es: Es&, id: i64, p: Val, job: Val) {
    let settings = pdf_paper(es, p);
    if settings.scale <= 0.0 || settings.width <= 0.0 || settings.height <= 0.0 { reply_error(es, id, "invalid print dimensions"); return; }
    let view_w, view_h = paper_view(settings);
    let bg = truthy(es, param(es, p, "printBackground"));
    let vw = es.vw; let vh = es.vh; let sx = es.doc_sx; let sy = es.doc_sy; let pr = es.print;
    // Evaluate print-media rules against the requested paper before using
    // the resulting page area as the containing block for pagination.
    es.print = true; es.vw = view_w; es.vh = view_h;
    dom_touch(es);
    style_update(es);
    es.page_settings = settings;
    es.page_settings.first_left = es.root_st >= 0 && s_kw(es, es.root_st, X_DIRECTION) == W_RTL;
    es.doc_sx = 0.0; es.doc_sy = 0.0;
    es.page_min_h = 0.0;
    let child = param_true(es, job, "child");
    let keys = param(es, job, "keys");
    var images = PdfImages {};
    if job.k == VK_OBJ {
        let entries = if keys.k == VK_OBJ { keys } else { param(es, job, "placements") };
        pdf_children(es, entries, keys.k == VK_OBJ, images);
    }
    let pages = pdf_layout(es, child);
    if es.page_settings.invalid {
        reply_error(es, id, "invalid print parameters: content area is empty");
    } else if keys.k == VK_OBJ {
        pdf_viewports(es, id, images);
    } else {
        for i in 256 { es.pdf_alpha[i] = false; }
        if job.k == VK_OBJ { pdf_import(es, job, images); }
        if child { pdf_export(es, id, images, bg); }
        else { pdf_document(es, id, pages, images, bg); }
    }
    es.page_boxes.clear(); es.page_bands.clear(); es.page_sheets.clear();
    es.vw = vw; es.vh = vh; es.doc_sx = sx; es.doc_sy = sy; es.print = pr;
    dom_touch(es);
}
