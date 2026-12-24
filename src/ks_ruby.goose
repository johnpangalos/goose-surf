// Ruby: text written small above, or under, what it tells the reading of.
import ks_columns;

// Emphasis inherits independently of the text color and direction. Keep
// its glyph outside the shaped text so it never changes caret offsets.
fn emphasis_value(es: Es&, st: i64, long: const u8[:], alias: const u8[:]) -> i64 {
    let v, _owner = style_kept(es, es.cvars[..], es.styles[..], st,
        [atom(es, long), atom(es, alias), atom(es, "text-emphasis"), atom(es, "-webkit-text-emphasis")], true, false);
    return if v < 0 { -1 } else { es.cvars[v].val };
}
fn emphasis_mark(es: Es&, value: i64, vertical: bool) {
    let s = es.strs[value];
    let start = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var open = false;
    var filled = false;
    var shape: i64 = -1;
    for j in start..es.vt.len {
        let t = es.vt[j];
        if t.t == VT_STR {
            let text = es.strs[t.s];
            if text.len > 0 {
                let n = char_span(es.units[text.start..text.start + text.len], 0);
                for i in n { es.ltext.push(es.units[text.start + i]); }
            }
            es.vt.resize(start);
            return;
        }
        if t.t != VT_IDENT { continue; }
        if str_eq_ascii(es, t.s, "open") { open = true; }
        else if str_eq_ascii(es, t.s, "filled") { filled = true; }
        else if str_eq_ascii(es, t.s, "dot") { shape = 0; }
        else if str_eq_ascii(es, t.s, "circle") { shape = 1; }
        else if str_eq_ascii(es, t.s, "double-circle") { shape = 2; }
        else if str_eq_ascii(es, t.s, "triangle") { shape = 3; }
        else if str_eq_ascii(es, t.s, "sesame") { shape = 4; }
    }
    es.vt.resize(start);
    if shape < 0 {
        if !open && !filled { return; }
        shape = if vertical { 4 } else { 1 };
    }
    let full: i64[5] = [0x2022, 0x25CF, 0x25C9, 0x25B2, 0xFE45];
    let hollow: i64[5] = [0x25E6, 0x25CB, 0x25CE, 0x25B3, 0xFE46];
    es.ltext.push((if open { hollow[shape] } else { full[shape] }) as u16);
}
// Measure only styles that produce a mark. A color-only shorthand and
// an empty custom string have no ink and need no additional leading.
fn has_emphasis_mark(es: Es&, st: i64, vertical: bool) -> bool {
    let emp = emphasis_value(es, st, "text-emphasis-style", "-webkit-text-emphasis-style");
    if emp < 0 || str_eq_ascii(es, emp, "none") { return false; }
    let mark = es.ltext.len;
    emphasis_mark(es, emp, vertical);
    let active = es.ltext.len > mark;
    es.ltext.resize(mark);
    return active;
}
// CSS Text Decoration excludes punctuation except for symbols such
// as percent and ampersand, including their compatibility forms.
var emphasis_punctuation: i64[>..] = [];
var emphasis_format: i64[>..] = [];
var emphasis_unassigned: i64[>..] = [];
var emphasis_separators: i64[>..] = [];
// CSS Text Decoration §3.1 marks a space carrying combining characters.
// A joiner alone can extend the cluster but is not a combining mark.
fn emphasis_combining(tail: const u16[:]) -> bool {
    var i = 0;
    while i < tail.len {
        let cp, count = char_at(tail, i);
        if !wrap_mark(cp) { break; }
        if unicode_member(wrap_marks, "Mark", cp) { return true; }
        i += count;
    }
    return false;
}
fn emphasis_eligible(c: i64) -> bool {
    if c <= 32 || (c >= 0x7F && c <= 0xA0) || is_unseen(c) { return false; }
    if unicode_member(emphasis_punctuation, "Punctuation", c) {
        return c == '#' || c == '%' || c == '&' || c == '@' ||
            c == 0xA7 || c == 0xB6 || c == 0x609 || c == 0x60A || c == 0x66A ||
            c == 0x2030 || c == 0x2031 || c == 0x204A || c == 0x204B || c == 0x2053 ||
            c == 0x303D || c == 0xFE5F || c == 0xFE60 || c == 0xFE6A || c == 0xFE6B ||
            c == 0xFF03 || c == 0xFF05 || c == 0xFF06 || c == 0xFF20;
    }
    return !unicode_member(emphasis_format, "Format", c) && !unicode_member(emphasis_separators, "Separator", c) &&
        !unicode_member(emphasis_unassigned, "Unassigned", c);
}
fn emphasis_under(es: Es&, st: i64, pos: i64) -> bool {
    if pos >= 0 && !str_eq_ascii(es, pos, "auto") { return has_word(es, pos, "under"); }
    let lang = element_lang(es, es.styles[st].node);
    return lang >= 0 && lang_matches(es, lang, atom(es, "zh"));
}

// True on the physical bottom or left of the base. Vertical-lr
// reverses the mapping to logical before/after during layout.
fn emphasis_below_or_left(es: Es&, st: i64, vertical: bool) -> bool {
    let pos, _kind = kept_of(es, st, "text-emphasis-position", "-webkit-text-emphasis-position", "text-emphasis-position", true);
    return if vertical { pos >= 0 && has_word(es, pos, "left") } else { emphasis_under(es, st, pos) };
}

// Is a box what ruby is in?
fn ruby_in(es: const Es&, b: i64) -> bool {
    if b < 0 || es.boxes[b].anon || es.boxes[b].st < 0 || es.boxes[b].kind == BX_TEXT { return false; }
    let d = s_kw(es, es.boxes[b].st, X_DISPLAY);
    return d == W_RUBY || d == W_BLOCK_RUBY;
}
// Inlinification continues through inline descendants of a ruby base
// or annotation and stops at an independent formatting context.
fn inside_ruby_flow(es: const Es&, parent: i64) -> bool {
    if parent < 0 { return false; }
    let st = es.boxes[parent].st;
    return st >= 0 && es.styles[st].ruby_flow;
}
fn ruby_rtc(es: const Es&, b: i64) -> bool { return b >= 0 && !es.boxes[b].anon && es.boxes[b].kind != BX_TEXT && es.boxes[b].st >= 0 && s_kw(es, es.boxes[b].st, X_DISPLAY) == W_RUBY_TEXT_CONTAINER; }
fn ruby_text(es: const Es&, c: i64) -> bool {
    if es.boxes[c].anon || es.boxes[c].kind == BX_TEXT || es.boxes[c].out != 0 { return false; }
    let d = s_kw(es, es.boxes[c].st, X_DISPLAY);
    return d == W_RUBY_TEXT || d == W_RUBY_TEXT_CONTAINER;
}
// A tab in a ruby base uses the outer line's stops. Independent
// formatting contexts (including annotations) start their own stops.
fn ruby_tabbed(es: const Es&, base: i64) -> bool {
    let ex = es.boxes[base].ext;
    return ex >= 0 && es.b_ext[ex].ruby_tabs;
}
recursive fn ruby_has_tab(es: const Es&, b: i64) -> bool {
    var c = es.boxes[b].first;
    while c >= 0 {
        let x = es.boxes[c];
        if x.out == 0 {
            if x.kind == BX_TEXT {
                let ws = s_kw(es, x.st, X_WHITE_SPACE);
                if ws == W_PRE || ws == W_PRE_WRAP || ws == W_BREAK_SPACES {
                    let z = box_span(es, c);
                    for i in z.len { if es.units[z.start + i] == 9 { return true; } }
                }
            } else if x.kind == BX_INLINE {
                if ruby_has_tab(es, c) { return true; }
            } else if x.ruby == 1 && ruby_tabbed(es, x.first) { return true; }
        }
        c = x.next;
    }
    return false;
}
fn ruby_tab_origin(es: const Es&, b: i64) -> f64 {
    if es.boxes[b].ruby != 2 || !ruby_tabbed(es, b) { return 0.0; }
    return es.b_ext[es.boxes[b].ext].tab_origin as f64;
}
fn ruby_move_tab_origin(es: Es&, col: i64, pos: f64) -> bool {
    let base = es.boxes[col].first;
    let ex = es.boxes[base].ext;
    if es.b_ext[ex].tab_origin == pos as f32 { return false; }
    es.b_ext[ex].tab_origin = pos as f32;
    // Both the preferred width and the advances inside an unchanged
    // column width depend on where the base starts.
    for b in [base as i64, col] {
        bx_set_imin(es, b, -1.0);
        bx_set_lw(es, b, -1.0);
        bx_set_line_fit(es, b, -1.0);
    }
    return true;
}
// Share one cursor across nested inline elements so that a row with many
// ruby columns only measures each preceding run once. Start lazily because
// most lines have no tabs inside ruby.
struct RubyCursor { line: i64, start: i64 = -1, x: f64 = 0.0, hard: f64 = 0.0 }
fn ruby_tab_position(es: Es&, cursor: RubyCursor&, mark: i64, cw: f64) -> f64 {
    if cursor.start < 0 {
        let indent, hard, _soft = line_indents(es, cursor.line, max(cw, 0.0));
        cursor.x = ruby_tab_origin(es, cursor.line) + indent;
        cursor.hard = hard;
        cursor.start = mark;
    }
    for j in cursor.start..es.items.len {
        let part = es.items[j];
        if part.k == IT_BR { cursor.x = cursor.hard; }
        else if part.k == IT_RUBY_CONT { cursor.x = part.w; }
        else if part.tab > 0.0 { cursor.x += tab_advance(es, part.box, cursor.x, part.tab); }
        else { cursor.x += part.w; }
    }
    cursor.start = es.items.len;
    return cursor.x;
}
fn ruby_base_part(es: const Es&, c: i64) -> bool {
    let x = es.boxes[c];
    if x.anon || x.kind != BX_INLINE || x.st < 0 || x.out != 0 { return false; }
    let d = s_kw(es, x.st, X_DISPLAY);
    return d == W_RUBY_BASE || d == W_RUBY_BASE_CONTAINER;
}
// Keep an explicit base together, including nested inline spans. The
// wrapping policy between sibling bases belongs to their common parent.
fn ruby_in_base(es: const Es&, b: i64) -> bool {
    var c = b;
    while c >= 0 && es.boxes[c].kind == BX_INLINE {
        if ruby_base_part(es, c) { return s_kw(es, es.boxes[c].st, X_DISPLAY) == W_RUBY_BASE; }
        if es.boxes[c].ruby != 0 { break; }
        c = es.boxes[c].parent;
    }
    return false;
}
// A plain-text annotation repeating its base is automatically collapsed.
// Compare box spans so edits are reflected without changing the DOM.
fn ruby_repeat(es: const Es&, base: i64, t: i64, trim: bool) -> bool {
    var a = es.boxes[base].first;
    while a >= 0 && blank_text(es, a) { a = es.boxes[a].next; }
    if a < 0 || es.boxes[a].next >= 0 { return false; }
    if ruby_base_part(es, a) { a = es.boxes[a].first; }
    let z = es.boxes[t].first;
    if a < 0 || z < 0 || es.boxes[a].next >= 0 || es.boxes[z].next >= 0 ||
        es.boxes[a].kind != BX_TEXT || es.boxes[z].kind != BX_TEXT { return false; }
    let x = box_span(es, a);
    let y = box_span(es, z);
    var end = x.len;
    if trim { while end > 0 && is_text_space(es.units[x.start + end - 1] as i64) { end -= 1; } }
    if end != y.len { return false; }
    for i in y.len { if es.units[x.start + i] != es.units[y.start + i] { return false; } }
    return true;
}
// A base ends inside the outer paragraph. Let its line breaker decide
// whether the last collapsible space advances or sits at the wrap.
recursive fn ruby_tail_space(es: Es&, col: i64, wraps: bool) {
    let base = es.boxes[col].first;
    let c = es.boxes[base].last;
    if c < 0 || es.boxes[c].kind != BX_TEXT || es.boxes[base].next < 0 { return; }
    let st = es.boxes[c].st;
    if !ws_collapses(es, st) || is_rtl(es, col) || es.axis_box >= 0 || ruby_tabbed(es, base) { return; }
    let s = box_span(es, c);
    var end = s.len;
    while end > 0 && is_text_space(es.units[s.start + end - 1] as i64) { end -= 1; }
    if end == 0 || end == s.len { return; }
    // A wider annotation already reserves the space in the column.
    let _lo, width = intrinsic(es, base);
    if width + 0.02 < es.items[es.items.len - 1].w { return; }
    let w = metric_advance(es, style_face(es, st), 32, font_size(s_fs(es, st))) +
        s_len(es, st, X_LETTER_SPACING, 0.0) + s_len(es, st, X_WORD_SPACING, 0.0);
    let at = es.ltext.len;
    es.ltext.push(32);
    es.items.push(LItem { k: IT_SPACE, box: col, s: at, n: 1, d0: bx_t0(es, c) + end, dn: s.len - end, w: w, wrap: wraps });
}
// The outer space is only a break opportunity. Transfer its final
// advance to the base fragment so selections keep their DOM offsets.
// Keep a zero-width fragment at the wrap. Invalidate the affected
// layout widths since a later paragraph layout may break elsewhere.
fn ruby_commit_space(es: Es&, j: i64) {
    let it = es.items[j];
    let col = it.box;
    let base = es.boxes[col].first;
    var t = es.boxes[base].next;
    let at = es.boxes[base].f0 + es.boxes[base].fn_ - 1;
    if at >= es.boxes[base].f0 && es.frags[at].box == es.boxes[base].last && es.frags[at].d0 == it.d0 {
        es.frags[at].w = it.w;
    }
    es.items[j-1].w += it.w;
    es.items[j].w = 0.0;
    es.boxes[col].w += it.w;
    es.boxes[base].w += it.w;
    bx_set_lw(es, col, -1.0);
    bx_set_lw(es, base, -1.0);
    while t >= 0 {
        bx_set_lw(es, t, -1.0);
        if it.w == 0.0 && !ruby_rtc(es, t) && ruby_repeat(es, base, t, true) {
            es.boxes[t].fn_ = 0;
            es.boxes[t].h = 0.0;
            bx_set_b0(es, t, -1.0);
            bx_set_b1(es, t, -1.0);
        } else {
            es.boxes[t].w += it.w;
            if ruby_centres(es, t) {
                for k in es.boxes[t].f0..es.boxes[t].f0+es.boxes[t].fn_ { es.frags[k].x += it.w / 2.0; }
            }
        }
        t = es.boxes[t].next;
    }
}
fn ruby_column(es: Es&, b: i64, first: i32, stop: i32) -> i64 {
    let st = es.boxes[b].st;
    let col = box_new(es, b, -1, st, BX_BLOCK);
    es.boxes[col].anon = true;
    es.boxes[col].inl = true;
    es.boxes[col].ruby = 1;
    let base = box_new(es, col, -1, st, BX_BLOCK);
    es.boxes[base].anon = true;
    es.boxes[base].ifc = true;
    es.boxes[base].ruby = 2;
    var c = first;
    while c != stop { let n = es.boxes[c].next; box_append(es, base, c); c = n; }
    if ruby_has_tab(es, base) {
        let ext = bx_ext_at(es, base);
        es.b_ext[ext].ruby_tabs = true;
    }
    return col;
}
fn ruby_annotate(es: Es&, col: i64, t: i64) {
    let base = es.boxes[col].first;
    if es.boxes[t].kind == BX_INLINE {
        es.boxes[t].kind = BX_BLOCK as u8;
        es.boxes[t].ifc = true;
    }
    if !ruby_rtc(es, t) && (s_kw(es, es.boxes[t].st, X_VISIBILITY) == W_COLLAPSE || ruby_repeat(es, base, t, false)) {
        es.boxes[t].first = -1;
        es.boxes[t].last = -1;
    }
    es.boxes[t].inl = false;
    es.boxes[t].ruby = 3;
    box_append(es, col, t);
}
// A collapsible gap separates pairs, but never consumes the next
// base or annotation. A gap on just one level gets an empty partner.
fn ruby_skip_gap(es: const Es&, start: i32) -> i32 {
    var c = start;
    while c >= 0 && blank_text(es, c) { c = es.boxes[c].next; }
    return c;
}
fn ruby_gap(es: Es&, b: i64, base: i32, end: i32, text: i32, stop: i32) {
    let col = ruby_column(es, b, base, end);
    if text == stop { return; }
    let level = box_new(es, col, -1, es.boxes[text].st, BX_BLOCK);
    es.boxes[level].anon = true;
    es.boxes[level].ifc = true;
    es.boxes[level].ruby = 3;
    var c = text;
    while c != stop { let nx = es.boxes[c].next; box_append(es, level, c); c = nx; }
}
// A whitespace-only level between two pairs still has one advance.
// The ordinary single-line intrinsic measurement trims both ends.
fn ruby_gap_text(es: const Es&, b: i64) -> i32 {
    var c = es.boxes[b].first;
    while c >= 0 && es.boxes[c].next < 0 && es.boxes[c].kind == BX_INLINE { c = es.boxes[c].first; }
    if c < 0 || !blank_text(es, c) || ruby_skip_gap(es, c) >= 0 { return -1; }
    return c;
}
fn ruby_gap_width(es: Es&, b: i64) -> f64 {
    let c = ruby_gap_text(es, b);
    if c < 0 { return 0.0; }
    let st = es.boxes[c].st;
    return metric_advance(es, style_face(es, st), 32, font_size(s_fs(es, st))) +
        s_len(es, st, X_LETTER_SPACING, 0.0) + s_len(es, st, X_WORD_SPACING, 0.0);
}
fn ruby_single_text(es: const Es&, t: i32) -> bool {
    return t >= 0 && ruby_text(es, t) && !ruby_rtc(es, t);
}
// An explicit base occupies one cell. A run of ordinary inline content
// occupies another cell, including whitespace up to the next base.
// Keep both successor links before reparenting a pair.
fn ruby_pair_bases(es: Es&, b: i64, start: i32, end: i32, text: i32, stop: i32) -> i32 {
    var c = start;
    var t = text;
    while c != end && t != stop {
        var nx = es.boxes[c].next;
        if !ruby_base_part(es, c) {
            while nx != end && !ruby_base_part(es, nx) { nx = es.boxes[nx].next; }
        }
        let after = es.boxes[t].next;
        ruby_annotate(es, ruby_column(es, b, c, nx), t);
        c = nx;
        t = after;
        if c != end && t != stop {
            let nb = ruby_skip_gap(es, c);
            if nb != end && ruby_base_part(es, nb) { c = nb; }
            t = ruby_skip_gap(es, t);
            if nx != c || after != t { ruby_gap(es, b, nx, c, after, t); }
        }
    }
    ruby_move(es, b, c, end);
    return t;
}
// A container starts a new level even when the previous sibling was
// the same kind of container. Bare bases and texts share a level.
fn ruby_rbc(es: const Es&, c: i64) -> bool {
    return ruby_base_part(es, c) && s_kw(es, es.boxes[c].st, X_DISPLAY) == W_RUBY_BASE_CONTAINER;
}
fn ruby_move(es: Es&, parent: i64, first: i32, stop: i32) {
    var c = first;
    while c != stop { let n = es.boxes[c].next; box_append(es, parent, c); c = n; }
}
// Split a level into box fragments, retaining the container for
// painting, positioning and client rects on every participating cell.
fn ruby_piece(es: Es&, prev: i64, item: i32) -> i32 {
    let box = es.boxes[prev];
    let piece = box_new(es, -1, box.node, box.st, box.kind);
    es.boxes[piece].inl = true;
    es.boxes[piece].ifc = box.ifc;
    bx_set_part(es, prev, piece);
    box_append(es, piece, item);
    return piece as i32;
}
fn ruby_pair_levels(es: Es&, b: i64, base: i32, level: i32) -> bool {
    var c = es.boxes[base].first;
    var t = es.boxes[level].first;
    if c < 0 || es.boxes[c].next < 0 || t < 0 { return false; }
    var i = c;
    while i >= 0 {
        if !ruby_base_part(es, i) || ruby_rbc(es, i) { return false; }
        i = es.boxes[i].next;
    }
    i = t;
    while i >= 0 {
        if !ruby_single_text(es, i) { return false; }
        i = es.boxes[i].next;
    }
    var a = base;
    var z = level;
    var first = true;
    while c >= 0 && t >= 0 {
        let nx = es.boxes[c].next;
        let nt = es.boxes[t].next;
        if first {
            first = false;
            es.boxes[a].last = c;
            es.boxes[z].last = t;
            es.boxes[c].next = -1;
            es.boxes[t].next = -1;
        } else {
            a = ruby_piece(es, a, c);
            z = ruby_piece(es, z, t);
        }
        es.boxes[a].next = -1;
        ruby_annotate(es, ruby_column(es, b, a, -1), z);
        c = nx;
        t = nt;
    }
    if c >= 0 {
        let nx = es.boxes[c].next;
        a = ruby_piece(es, a, c);
        ruby_move(es, a, nx, -1);
        box_append(es, b, a);
    }
    if t >= 0 {
        let nt = es.boxes[t].next;
        z = ruby_piece(es, z, t);
        ruby_move(es, z, nt, -1);
        ruby_annotate(es, ruby_column(es, b, -1, -1), z);
    }
    return true;
}
// A base level followed by one or more annotation levels. Keep a
// single text container for each run of bare annotations between RTCs.
recursive fn ruby_segment(es: Es&, b: i64, start: i32, end: i32, text: i32, stop: i32) {
    if text == stop { ruby_move(es, b, start, end); return; }
    if start != end && ruby_rbc(es, start) && ruby_rtc(es, text) && es.boxes[text].next == stop &&
        ruby_pair_levels(es, b, start, text) { return; }
    var t = text;
    var multi = false;
    while t != stop {
        if ruby_rtc(es, t) { multi = true; break; }
        t = es.boxes[t].next;
    }
    // Inline content directly inside RTC spans its whole base level.
    // Only explicit ruby-text children participate in cell pairing.
    let child = es.boxes[text].first;
    let one_cell = multi && es.boxes[text].next == stop && ruby_single_text(es, child) && es.boxes[child].next < 0;
    if start != end && (!multi || (one_cell && !ruby_rbc(es, start))) {
        var c = start;
        while c != end && !ruby_base_part(es, c) { c = es.boxes[c].next; }
        if c != end {
            let rest = ruby_pair_bases(es, b, start, end, text, stop);
            if rest != stop {
                let extra = ruby_skip_gap(es, rest);
                ruby_segment(es, b, extra, extra, extra, stop);
            }
            return;
        }
    }
    let col = ruby_column(es, b, start, end);
    t = text;
    while t != stop {
        let nx = es.boxes[t].next;
        if ruby_rtc(es, t) || (!multi && nx == stop) {
            ruby_annotate(es, col, t);
            t = nx;
        } else {
            let level = box_new(es, col, -1, es.boxes[b].st, BX_BLOCK);
            es.boxes[level].anon = true;
            es.boxes[level].ifc = true;
            es.boxes[level].ruby = 3;
            while t != stop && ruby_single_text(es, t) {
                let after = es.boxes[t].next;
                es.boxes[t].inl = true;
                if es.boxes[t].kind == BX_INLINE { es.boxes[t].kind = BX_BLOCK as u8; es.boxes[t].ifc = true; }
                box_append(es, level, t);
                t = after;
                if t != stop { t = ruby_skip_gap(es, t); }
            }
        }
        if t != stop { t = ruby_skip_gap(es, t); }
    }
}
recursive fn ruby_fixup(es: Es&, b: i64, implicit: bool) {
    var c = es.boxes[b].first;
    while c >= 0 && !ruby_text(es, c) { c = es.boxes[c].next; }
    if c < 0 { return; }
    c = es.boxes[b].first;
    es.boxes[b].first = -1;
    es.boxes[b].last = -1;
    if !implicit { c = ruby_skip_gap(es, c); }
    while c >= 0 {
        let first = c;
        if implicit {
            if !ruby_base_part(es, c) && !ruby_text(es, c) {
                c = es.boxes[c].next;
                box_append(es, b, first);
                continue;
            }
            // Only whitespace between internal ruby boxes belongs to
            // the anonymous ruby. Leave surrounding spaces on the line.
            var stop = c;
            while c >= 0 && (ruby_base_part(es, c) || ruby_text(es, c)) {
                stop = es.boxes[c].next;
                c = ruby_skip_gap(es, stop);
            }
            let run = box_new(es, b, -1, es.boxes[b].st, BX_INLINE);
            es.boxes[run].anon = true;
            es.boxes[run].inl = true;
            es.boxes[run].ruby = 4;
            ruby_move(es, run, first, stop);
            ruby_fixup(es, run, false);
            c = stop;
            continue;
        }
        var end = c;
        if ruby_rbc(es, c) {
            end = es.boxes[c].next;
            c = ruby_skip_gap(es, end);
        } else {
            while c >= 0 && !ruby_text(es, c) && !ruby_rbc(es, c) {
                end = es.boxes[c].next;
                c = ruby_skip_gap(es, end);
            }
        }
        let text = c;
        var stop = text;
        while c >= 0 && ruby_text(es, c) {
            stop = es.boxes[c].next;
            c = ruby_skip_gap(es, stop);
        }
        let gap = if text == stop { end } else { stop };
        ruby_segment(es, b, first, end, text, stop);
        if gap != c && c >= 0 {
            if ruby_base_part(es, c) { ruby_move(es, b, gap, c); }
            else { c = gap; }
        }
    }
}
// A single explicit base can override the alignment of the column.
fn ruby_alignment(es: Es&, b: i64) -> i64 {
    let c = es.boxes[b].first;
    var st = es.boxes[b].st;
    if es.boxes[b].ruby == 2 && c >= 0 && es.boxes[c].next < 0 && ruby_base_part(es, c) {
        st = es.boxes[c].st;
    }
    return kept_of(es, st, "ruby-align", "", "", true);
}
fn ruby_centres(es: Es&, b: i64) -> bool {
    if es.boxes[b].ruby != 3 { return false; }
    let a = ruby_alignment(es, b);
    return a < 0 || !str_eq_ascii(es, a, "start");
}
// A ruby base can take several lines. Preserve each line's extent and
// fragment range so the enclosing inline can resume on the last line.
// No DOM nodes are cloned and the ranges still use the base's text boxes.
fn ruby_record_line(es: Es&, b: i64, p: i64, e: i64, f0: i64, base: f64, a: f64, d: f64, w: f64, hang: f64, wrapped: bool) {
    let ex = es.boxes[b].ext;
    if !wrapped && (ex < 0 || es.b_ext[ex].ruby_count == 0) { return; }
    let at = bx_ext_at(es, b);
    if es.b_ext[at].ruby_count == 0 { es.b_ext[at].ruby_start = es.ruby_lines.len as i32; }
    es.b_ext[at].ruby_count += 1;
    let atoms = es.ruby_atoms.len;
    for j in p..e { if es.items[j].k == IT_ATOM { es.ruby_atoms.push(es.items[j].box as i32); } }
    es.ruby_lines.push(RubyLine { f0: f0 as i32, end: es.frags.len as i32, base: base, a: a, d: d, w: w, hang: hang,
        atom0: atoms as i32, atom_end: es.ruby_atoms.len as i32 });
}
// A hanging separator remains selectable on the previous line. The
// extra room it leaves inside the column is shared around the base.
fn ruby_place_line(es: Es&, it: LItem, x: f64, y: f64) {
    let col = es.boxes[it.box];
    let b = col.first;
    let line = es.ruby_lines[it.rline];
    var dx = x - col.x - es.boxes[b].x;
    let dy = y - col.y - line.base;
    if line.hang > 0.0 && ruby_centres(es, col.last) { dx += line.hang / 2.0; }
    for i in line.f0..line.end {
        es.frags[i].x += dx;
        es.frags[i].y += dy;
        es.frags[i].base += dy;
    }
    for i in line.atom0..line.atom_end {
        let c = es.ruby_atoms[i];
        es.boxes[c].x += dx;
        es.boxes[c].y += dy;
    }
    if line.rt_end > line.rt_start {
        let t = col.last;
        let n = it.rline - es.b_ext[es.boxes[b].ext].ruby_start;
        let slice = lb_sl(es, es.boxes[t]) + n;
        let rx = x - col.x;
        let ry = y - col.y - bx_b0(es, col.first);
        es.slices[slice].x = rx;
        es.slices[slice].y = ry;
        for i in line.rt_start..line.rt_end {
            es.frags[i].x += rx;
            es.frags[i].y += ry;
            es.frags[i].base += ry;
        }
    }
}
// Distribute annotation units in proportion to the base on each
// line. Preserve the DOM offsets and keep grapheme clusters together.
// The slices are positioned when the parent accepts each line.
recursive fn ruby_annotation_lines(es: Es&, t: i64, first: i64, count: i64, ch: f64) -> bool {
    let c = es.boxes[t].first;
    if c < 0 || hedge(es, t) + vedge(es, t) != 0.0 { return false; }
    let plain = es.boxes[c].kind == BX_TEXT;
    var chars: i64 = 0;
    var at: i64 = 0;
    var child = c;
    let last = es.boxes[t].last;
    if plain {
        if es.boxes[c].next >= 0 || bx_t0(es, c) != 0 || bx_t1(es, c) >= 0 { return false; }
        let text = box_span(es, c);
        while at < text.len {
            at += char_span(es.units[text.start..text.start + text.len], at);
            chars += 1;
        }
    } else {
        // Treat each nowrap span as one indivisible annotation unit.
        var span = c;
        while span >= 0 {
            let x = es.boxes[span];
            if x.kind != BX_INLINE || inl_wraps(es, span) || x.first < 0 || x.first != x.last ||
                es.boxes[x.first].kind != BX_TEXT || s_fs(es, x.st) != s_fs(es, es.boxes[c].st) { return false; }
            chars += 1;
            span = x.next;
        }
    }
    if chars < count { return false; }
    var total = 0.0;
    for j in first..first + count { total += es.ruby_lines[j].w; }
    if total <= 0.0 { return false; }
    let f0 = es.frags.len;
    let sl = es.slices.len;
    var upto = 0.0;
    var done: i64 = 0;
    at = 0;
    var top = 0.0;
    var height = 0.0;
    for j in 0..count {
        let line = es.ruby_lines[first + j];
        upto += line.w;
        let stop = min(chars - count + j + 1, max(done + 1, floor(upto / total * (chars as f64) + 0.5) as i64));
        var tail = child;
        if plain {
            let text = box_span(es, c);
            bx_set_t0(es, c, at);
            while done < stop {
                at += char_span(es.units[text.start..text.start + text.len], at);
                done += 1;
            }
            bx_set_t1(es, c, at);
        } else {
            es.boxes[t].first = child;
            while done < stop {
                tail = child;
                child = es.boxes[child].next;
                done += 1;
            }
            es.boxes[t].last = tail;
            es.boxes[tail].next = -1;
        }
        let width = line.w + line.hang;
        bx_set_lw(es, t, -1.0);
        es.ruby_lines[first+j].rt_start = es.frags.len as i32;
        lay(es, t, width, -1.0, ch);
        if plain {
            bx_set_t0(es, c, 0);
            bx_set_t1(es, c, -1);
        } else {
            es.boxes[tail].next = child;
            es.boxes[t].first = c;
            es.boxes[t].last = last;
        }
        es.ruby_lines[first+j].rt_end = es.frags.len as i32;
        if j == 0 { top = bx_b0(es, t); height = es.boxes[t].h; }
        es.slices.push(Slice { x: 0.0, y: 0.0, w: width, h: es.boxes[t].h, off: 0.0, all: es.boxes[t].h });
    }
    bx_set_lw(es, t, -1.0);
    bx_set_b0(es, t, top);
    bx_set_b1(es, t, top);
    es.boxes[t].f0 = f0 as i32;
    es.boxes[t].fn_ = (es.frags.len - f0) as i32;
    es.boxes[t].w = es.slices[sl].w;
    es.boxes[t].h = height;
    bx_set_sl(es, t, sl);
    bx_set_sl_n(es, t, count);
    return true;
}
// A closing mark or the rest of the same word cannot start a line
// on its own. Account for that text when deciding whether to split
// inside the base. The following run still belongs to the parent.
fn ruby_attached_width(es: Es&, col: i64) -> f64 {
    let parent = es.boxes[col].parent;
    if es.boxes[col].next >= 0 { return 0.0; }
    var next = es.boxes[parent].next;
    while next >= 0 && es.boxes[next].kind == BX_INLINE { next = es.boxes[next].first; }
    if next < 0 || es.boxes[next].kind != BX_TEXT { return 0.0; }
    let text = box_span(es, next);
    if text.len == 0 { return 0.0; }
    let st = es.boxes[next].st;
    let q = es.units[text.start] as i64;
    let p = box_edge(es, col, true);
    let same_word = (is_alpha_unit(p) || is_digit_unit(p)) && (is_alpha_unit(q) || is_digit_unit(q));
    if same_word {
        if s_kw(es, st, X_WORD_BREAK) == W_BREAK_ALL || s_kw(es, st, X_LINE_BREAK) == W_ANYWHERE { return 0.0; }
    } else if !in_list(q, LB_CLOSE[..]) || may_break(es, parent, es.boxes[col].st, p, q) { return 0.0; }
    let lo = es.ltext.len;
    for i in text.len {
        let c = es.units[text.start + i];
        if i > 0 && (!same_word || !is_alpha_unit(c) && !is_digit_unit(c)) { break; }
        es.ltext.push(c);
    }
    let w = text_width(es, style_face(es, st), s_fs(es, st), s_len(es, st, X_LETTER_SPACING, 0.0), lo, es.ltext.len - lo);
    es.ltext.resize(lo);
    return w;
}
// Try the space left after the preceding run. If the first segment
// doesn't fit there, the normal line breaker can move the whole column
// to the next line, where tabs must be measured from the new origin.
recursive fn ruby_split(es: Es&, col: i64, cw: f64, ch: f64, pos: f64) -> bool {
    let base = es.boxes[col].first;
    let t = es.boxes[base].next;
    if t < 0 || es.boxes[t].next >= 0 || cw <= 0.0 || es.axis_box >= 0 || is_rtl(es, col) { return false; }
    let low, high = intrinsic(es, base);
    if !inl_wraps(es, base) { return false; }
    // Only the last line shares space with the suffix. When the base
    // must wrap anyway the first line can still use the full remainder.
    let fits = high <= cw - pos + 0.02;
    let attached = if fits || ruby_tabbed(es, base) { ruby_attached_width(es, col) } else { 0.0 };
    let available = if fits { cw - pos - attached } else { cw - pos };
    if high <= available + 0.02 { return false; }
    let _min, annotation = intrinsic(es, t);
    if annotation > high + 0.02 { return false; }
    // Prefer a regular opportunity before the ruby over an emergency
    // break inside it, even when anywhere lowers its min-content width.
    let st = es.boxes[base].st;
    let ow = s_kw(es, st, X_OVERFLOW_WRAP);
    let emergency = ow == W_ANYWHERE || ow == W_BREAK_WORD || s_kw(es, st, X_WORD_BREAK) == W_BREAK_WORD;
    if emergency && high <= cw + 0.02 { return false; }
    var start = false;
    if available > 0.0 && low <= available + 0.02 {
        lay(es, col, available, -1.0, ch);
        let ex = es.boxes[base].ext;
        if ex >= 0 && es.b_ext[ex].ruby_count > 1 {
            let first = es.ruby_lines[es.b_ext[ex].ruby_start];
            start = first.w + first.hang <= available + 0.02;
        }
    }
    if !start {
        if high <= cw + 0.02 && !ruby_tabbed(es, base) { return false; }
        // Preserve the minimum width of a tab and its following glyph.
        // Ordinary break-word text can wrap below its intrinsic minimum.
        var width = cw;
        if ruby_tabbed(es, base) {
            let _move = ruby_move_tab_origin(es, col, 0.0);
            let _lo, hi = intrinsic(es, base);
            let room = if hi <= cw + 0.02 { max(0.0, cw - attached) } else { cw };
            width = fit_width(es, col, cw, room);
        }
        lay(es, col, width, -1.0, ch);
    }
    let ex = es.boxes[base].ext;
    if ex < 0 || es.b_ext[ex].ruby_count < 2 { return false; }
    let first = es.b_ext[ex].ruby_start;
    let count = es.b_ext[ex].ruby_count;
    let head = es.ruby_lines[first];
    let w = head.w + head.hang;
    if w <= 0.0 { return false; }
    let split_text = (emergency || annotation > w + 0.02 || s_kw(es, st, X_WORD_BREAK) == W_BREAK_ALL) &&
        ruby_annotation_lines(es, t, first, count, ch);
    if !split_text && annotation > w + 0.02 { return false; }
    // The column anchors to the first baseline. Later lines participate
    // in the parent as continuations rather than increasing its descent.
    es.boxes[col].h = head.a + head.d;
    es.boxes[col].w = w;
    bx_set_b1(es, col, head.base);
    if !split_text { lay(es, t, w, -1.0, ch); }
    for j in 0..count {
        let line = es.ruby_lines[first + j];
        es.items.push(LItem { k: if j == 0 { IT_ATOM } else { IT_RUBY_CONT }, box: col,
            w: line.w + 2.0 * line.hang, rline: first + j });
    }
    // The physical fragments are positioned by the parent. A subsequent
    // layout must collect fresh lines before moving them again.
    bx_set_lw(es, col, -1.0);
    bx_set_lw(es, base, -1.0);
    return true;
}
// A single empty inline-block uses box edges rather than glyph metrics.
fn ruby_empty_atom(es: const Es&, b: i64) -> i64 {
    var hit: i64 = -1;
    var c = es.boxes[b].first;
    while c >= 0 {
        if blank_text(es, c) { c = es.boxes[c].next; continue; }
        if hit >= 0 { return -1; }
        hit = c;
        c = es.boxes[c].next;
    }
    if hit < 0 { return -1; }
    let st = es.boxes[hit].st;
    if es.boxes[hit].first >= 0 || es.boxes[hit].anon || es.boxes[hit].out != 0 || !es.boxes[hit].inl || st < 0 { return -1; }
    return if s_kw(es, st, X_DISPLAY) == W_INLINE_BLOCK { hit } else { -1 };
}
fn ruby_side(es: Es&, host: i64, t: i64, idx: i64, prev_under: bool) -> bool {
    // ruby-position applies to ruby annotation containers (<rtc>), or <ruby> for bare <rt>.
    let host_st = if ruby_rtc(es, t) { es.boxes[t].st } else { host };
    let p = kept_of(es, host_st, "ruby-position", "-webkit-ruby-position", "", true);
    let has_over = css_has_keyword(es, p, "over") || css_has_keyword(es, p, "before");
    let has_under = css_has_keyword(es, p, "under") || css_has_keyword(es, p, "after");
    let alt = p < 0 || css_has_keyword(es, p, "alternate") || (!has_over && !has_under);
    if alt {
        if idx > 0 { return !prev_under; }
        return has_under;
    }
    return has_under;
}
// Paint and overhang use the same annotation stack, including
// alternating rows. The base box is followed by its annotation rows.
fn ruby_mark_offset(es: Es&, base: i64, under: bool) -> f64 {
    let host = es.boxes[es.boxes[base].parent].st;
    var t = es.boxes[base].next;
    var offset = 0.0;
    var idx: i64 = 0;
    var prev = false;
    while t >= 0 {
        prev = ruby_side(es, host, t, idx, prev);
        if prev == under { offset += s_fs(es, ruby_text_style(es, t)); }
        idx += 1;
        t = es.boxes[t].next;
    }
    return offset;
}
// The measured central baseline already runs from the block start,
// including in vertical-lr. Do not reverse it again at placement.
fn half_em(es: const Es&, size: f64) -> f64 {
    let half = floor(size / 2.0);
    return if under_first(es) { half } else { size - half };
}
// Lines keep the middle of a font on a whole pixel, but the room that an
// annotation takes is measured from where it really is.
fn middle_rest(es: Es&, st: i64) -> f64 {
    let face = style_face(es, st);
    let tall = face_asc(es, face, s_fs(es, st)) + face_desc(es, face, s_fs(es, st));
    return tall / 2.0 - floor(tall / 2.0);
}
fn ruby_central(es: Es&, b: i64) -> bool {
    return es.boxes[b].ruby == 1 && es.axis_box >= 0 && !es.axis_sideways && text_orientation(es, es.boxes[b].st) >= 0;
}
// Lays out a base and its text, w wide.
recursive fn lay_ruby(es: Es&, b: i64, w: f64) -> f64 {
    let base = es.boxes[b].first;
    let lo, hi = intrinsic(es, base);
    let al = ruby_alignment(es, base);
    let bw = if al >= 0 && (str_eq_ascii(es, al, "space-between") || str_eq_ascii(es, al, "space-around")) { w } else { min(w, hi) };
    lay(es, base, bw, -1.0, -1.0);
    var at = 0.0;
    if al < 0 || !str_eq_ascii(es, al, "start") { at = (w - bw) / 2.0; }
    else if is_rtl(es, b) { at = w - bw; }
    es.boxes[base].x = at;
    es.boxes[base].y = 0.0;
    var t = es.boxes[base].next;
    while t >= 0 {
        box_edges(es, t, w);
        lay(es, t, max(0.0, w - bx_ml(es, t) - bx_mr(es, t)), -1.0, -1.0);
        t = es.boxes[t].next;
    }
    var first = bx_b0(es, base);
    var last = bx_b1(es, base);
    if first < 0.0 {
        let st = es.boxes[b].st;
        first = face_asc(es, style_face(es, st), s_fs(es, st));
        last = first;
    }
    bx_set_b0(es, b, first);
    bx_set_b1(es, b, last);
    let _l = lo;
    return es.boxes[base].h;
}
// Consecutive columns on the same line share the extent of the base
// level. A larger <rb> pushes the annotations above its neighbours up
// as well. Stop at a line break or another ruby formatting context.
fn ruby_level(es: Es&, i: i64, end: i64, b: i64, central: bool) -> i64, f64, f64 {
    let st = es.boxes[b].st;
    let fs = s_fs(es, st);
    let f = style_face(es, st);
    var up = if central { half_em(es, fs) } else { fs * es.faces[f].em };
    var down = fs - up;
    var j = i;
    while j < end {
        let it = es.items[j];
        if (it.k != IT_ATOM && it.k != IT_RUBY_CONT) || es.boxes[it.box].ruby != 1 || es.boxes[it.box].parent != es.boxes[b].parent { break; }
        let base = es.boxes[it.box].first;
        // A nested ruby has already expanded the base on the side
        // occupied by its annotation. Stack the next level outside it.
        let ex = es.boxes[base].ext;
        if ex >= 0 {
            if es.b_ext[ex].ruby_rise > 0.0 { up = max(up, bx_b0(es, base)); }
            if es.b_ext[ex].ruby_under { down = max(down, es.boxes[base].h - bx_b1(es, base)); }
        }
        let part = es.boxes[base].first;
        if part >= 0 && ruby_base_part(es, part) {
            let bst = es.boxes[part].st;
            let size = s_fs(es, bst);
            let bf = style_face(es, bst);
            let above = if central { half_em(es, size) } else { size * es.faces[bf].em };
            up = max(up, above);
            down = max(down, size - above);
        }
        j += 1;
    }
    return j, up, down;
}
// Distances outside the annotation's content on its two block edges.
// These use the logical coordinates in effect during line layout.
fn ruby_before(es: const Es&, t: const LBox&) -> f64 {
    return lb_mt(es, t) + lb_bt(es, t) + lb_pt(es, t);
}
fn ruby_after(es: const Es&, t: const LBox&) -> f64 {
    return lb_mb(es, t) + lb_bb(es, t) + lb_pb(es, t);
}
// A single ruby text supplies the font metrics for its row.
fn ruby_text_style(es: const Es&, t: i64) -> i32 {
    let c = es.boxes[t].first;
    if (ruby_rtc(es, t) || es.boxes[t].anon) && c >= 0 && es.boxes[c].next < 0 && ruby_single_text(es, c) { return es.boxes[c].st; }
    return es.boxes[t].st;
}
// Position the annotations after line breaking, once the level is known.
fn ruby_position(es: Es&, b: i64, host: i64, central: bool, up: f64, down: f64) {
    let base = es.boxes[b].first;
    let first = bx_b0(es, b);
    let last = bx_b1(es, b);
    let ba = ruby_empty_atom(es, base);
    var over_top = first - (if central { up } else { ceil(up) });
    var under_bot = last + down;
    var prev_under = false;
    var idx: i64 = 0;
    var t = es.boxes[base].next;
    while t >= 0 {
        let under = ruby_side(es, host, t, idx, prev_under);
        prev_under = under;
        let tst = ruby_text_style(es, t);
        let tface = style_face(es, tst);
        let tf = s_fs(es, tst);
        let tup = if central { half_em(es, tf) } else { tf * es.faces[tface].em };
        let rest = if central { middle_rest(es, tst) } else { 0.0 };
        let after = under != (central && es.axis_lr);
        var t0 = bx_b0(es, t);
        var t1 = bx_b1(es, t);
        if t0 < 0.0 { t0 = face_asc(es, tface, tf); t1 = t0; }
        es.boxes[t].x = bx_ml(es, t);
        let ta = ruby_empty_atom(es, t);
        let before = ruby_before(es, es.boxes[t]);
        let beyond = ruby_after(es, es.boxes[t]);
        if ba >= 0 && ta >= 0 && idx == 0 {
            let q = es.boxes[ba];
            let r = es.boxes[ta];
            es.boxes[t].y = if after { q.y + q.h + lb_mb(es, q) - r.y } else { q.y - (r.y + r.h + lb_mb(es, r)) };
        } else if ta >= 0 && !central {
            // A lone inline-block has its own margin box. Align that
            // box to the base em, without adding an rt font descender.
            let r = es.boxes[ta];
            if after {
                es.boxes[t].y = floor(under_bot + 0.5) + before + lb_mt(es, r) - r.y;
                under_bot = es.boxes[t].y + r.y + r.h + lb_mb(es, r) + beyond;
            } else {
                es.boxes[t].y = over_top - beyond - r.y - r.h - lb_mb(es, r);
                over_top = es.boxes[t].y + r.y - lb_mt(es, r) - before;
            }
        } else if central {
            if after {
                es.boxes[t].y = under_bot - t0 + tup + before;
                under_bot = es.boxes[t].y + t1 + rest + tup + beyond;
            } else {
                es.boxes[t].y = over_top - t1 - tup - beyond;
                over_top = es.boxes[t].y + t0 - rest - tup - before;
            }
        } else if under {
            es.boxes[t].y = floor(under_bot - t0 + tup + 0.45) + before;
            under_bot = es.boxes[t].y + max(es.boxes[t].h, t1 + face_desc(es, tface, tf) + bx_pb(es, t) + bx_bb(es, t)) + bx_mb(es, t);
        } else {
            es.boxes[t].y = floor(over_top - t1 - face_desc(es, tface, tf) + 0.5) - beyond;
            over_top = es.boxes[t].y - bx_mt(es, t);
        }
        idx += 1;
        t = es.boxes[t].next;
    }
}
// Ruby glyphs live in the base and annotation fragment lists. Give
// only the segments on the first formatted line its inherited color.
fn ruby_line_color(es: Es&, it: LItem, line: i64) {
    var c = es.boxes[it.box].first;
    while c >= 0 {
        let q = es.boxes[c];
        var lo = q.f0;
        var hi = lo + q.fn_;
        if it.rline >= 0 {
            let r = es.ruby_lines[it.rline];
            if q.ruby == 2 { lo = r.f0; hi = r.end; }
            else if r.rt_end > r.rt_start { lo = r.rt_start; hi = r.rt_end; }
        }
        for j in lo..hi { if es.frags[j].k == 1 { es.frags[j].st = line as i32; } }
        c = q.next;
    }
}
// A space can be used in full. At the outer edge a wide punctuation
// mark has a half-em blank bearing, or a quarter-em for a middle dot.
fn ruby_space_edge(es: const Es&, it: LItem, before: bool) -> f64, bool {
    if it.k == IT_OPEN || it.k == IT_CLOSE { return 0.0, it.w == 0.0; }
    if it.k == IT_SPACE { return it.w, true; }
    if it.k != IT_WORD || it.n <= 0 { return 0.0, false; }
    let cp = es.ltext[if before { it.s + it.n - 1 } else { it.s }] as i64;
    if it.n == 1 && (cp == 32 || space_ba(cp) || space_gl(cp)) { return it.w, true; }
    let em = s_fs(es, es.boxes[it.box].st);
    if wide_kind(cp) == (if before { 2 } else { 1 }) {
        // Half-width punctuation has already lost that side bearing.
        if it.n == 1 && es.axis_box >= 0 { return max(0.0, min(em, it.w) - em / 2.0), false; }
        return em / 2.0, false;
    }
    if cp == 0x30FB || cp == 0xB7 { return em / 4.0, false; }
    return 0.0, false;
}
// Compute the room on both sides in logical order. Two annotations
// bordering a single space must not both claim the entire advance.
fn ruby_space_before(es: Es&, start: i64, i: i64, origin: f64, used: f64) -> f64, f64 {
    var x = origin;
    var limit = origin + used;
    var left = 0.0;
    for j in start..i {
        var it = es.items[j];
        if it.k == IT_BR { x = 0.0; limit = 0.0; left = 0.0; continue; }
        if it.tab > 0.0 { it.w = tab_advance(es, it.box, x, it.tab); }
        let w, blank = ruby_space_edge(es, it, true);
        left = if blank { left + w } else { w };
        x += it.w;
    }
    return x, max(0.0, min(left, x - limit));
}
fn ruby_space_after(es: Es&, start: i64, origin: f64, cap: f64) -> f64 {
    var right = 0.0;
    for j in start..es.items.len {
        if right >= cap { break; }
        // Resolve preserved tabs at the base edge. Expanding the column
        // to fit the annotation must not move that stop a second time.
        let it = es.items[j];
        if it.tab > 0.0 {
            let advance = tab_advance(es, it.box, origin + right, it.tab);
            es.items[j].w = advance;
            es.items[j].tab = 0.0;
        }
        let w, blank = ruby_space_edge(es, es.items[j], false);
        right += w;
        if !blank { break; }
    }
    return min(cap, right);
}
// Intrinsic sizing and placement must agree on how far a wider
// annotation can extend into the whitespace surrounding its base.
recursive fn ruby_hangs(es: Es&, mark: i64, measure: bool) {
    var start = mark;
    var prev_x = 0.0;
    var used = 0.0;
    for i in mark..es.items.len {
        let it = es.items[i];
        if it.k != IT_ATOM || es.boxes[it.box].ruby != 1 || bx_ml(es, it.box) != 0.0 || bx_mr(es, it.box) != 0.0 { continue; }
        let b = it.box;
        let st = es.boxes[b].st;
        let o = kept_of(es, st, "ruby-overhang", "", "", true);
        let spaces = o >= 0 && str_eq_ascii(es, o, "spaces");
        if !spaces && (measure && !es.has_emphasis || o >= 0 && str_eq_ascii(es, o, "none")) { continue; }
        let t = es.boxes[b].last;
        let _l0, bw = intrinsic(es, es.boxes[b].first);
        let _l1, tw = intrinsic(es, t);
        // A missing base reserves up to one space of the advance.
        // Only the excess can overhang the surrounding text.
        var reserved = bw;
        if bw == 0.0 && !spaces {
            reserved = metric_advance(es, style_face(es, st), 0xA0, font_size(s_fs(es, st)));
        }
        if tw <= reserved { continue; }
        var left = 0.0;
        var right = 0.0;
        if spaces {
            let x, before = ruby_space_before(es, start, i, prev_x, used);
            let align = kept_of(es, st, "ruby-align", "", "", true);
            let excess = tw - bw;
            let share = if align >= 0 && str_eq_ascii(es, align, "start") { 0.0 } else { excess / 2.0 };
            left = min(share, before);
            let cap = excess - share;
            right = ruby_space_after(es, i + 1, x + it.w - left - cap, cap);
            prev_x = x + it.w - left - right;
            start = i + 1;
            used = right;
            if is_rtl(es, b) { let tmp = left; left = right; right = tmp; }
        } else {
            let hang = min((tw - reserved) / 2.0, s_fs(es, es.boxes[t].st) / 2.0);
            left = min(hang, ruby_slack(es, mark, i, -1, measure) / 2.0);
            right = min(hang, ruby_slack(es, mark, i, 1, measure) / 2.0);
        }
        es.items[i].w -= left + right;
        if measure { es.items[i].m = max(0.0, it.m - left - right); }
        else {
            if left > 0.0 { bx_set_ml(es, b, -left); }
            if right > 0.0 { bx_set_mr(es, b, -right); }
        }
    }
}
// How much text there is next to item i for what's in it to hang over.
fn ruby_slack(es: Es&, mark: i64, i: i64, by: i64, measure: bool) -> f64 {
    var w = 0.0;
    var of: i64 = -1;
    var text = false;
    var j = i + by;
    while j >= mark && j < es.items.len {
        let it = es.items[j];
        j += by;
        if it.k == IT_OPEN || it.k == IT_CLOSE { if of >= 0 { break; } continue; }
        if it.k != IT_WORD && it.k != IT_SPACE { break; }
        if of < 0 {
            let b = es.items[i].box;
            let host = es.boxes[b].st;
            let st = es.boxes[it.box].st;
            if s_fs(es, st) > s_fs(es, host) { return 0.0; }
            // A mark on a neighboring word occupies the same space as
            // an overhanging annotation on that side. When the mark is
            // opposite, include the available slack in intrinsic sizing.
            let vertical = es.axis_box >= 0;
            if es.has_emphasis && it.k == IT_WORD && has_emphasis_mark(es, st, vertical) {
                let under = emphasis_below_or_left(es, st, vertical);
                if ruby_mark_offset(es, es.boxes[b].first, under) > 0.0 { return 0.0; }
            } else if measure { return 0.0; }
        }
        if of >= 0 && it.box != of { break; }
        if it.k == IT_WORD { text = true; }
        of = it.box;
        w += it.w;
    }
    // a space with nothing after it goes
    if !text && by > 0 && j >= es.items.len { return 0.0; }
    return max(w, 0.0);
}
// How far from a line's top, its baseline `a` from there, what is over it
// and under it reaches: 1e9 and -1 without any, plus content/emphasis bounds.
fn ruby_room(es: Es&, container: i64, p: i64, e: i64, a: f64, d: f64, xh: f64, asc: f64, desc: f64, room: f64, line: i64, swapped: bool) -> f64, f64, f64, f64 {
    var over = 1.0e9;
    var under = -1.0;
    var top_b = 1.0e9;
    var bot_b = -1.0e9;
    var sstack: f64[32] = [0.0; 32];
    var sd: i64 = 0;
    var shift = 0.0;
    var level_end = p;
    var above = 0.0;
    var below = 0.0;
    for i in p..e {
        let it = es.items[i];
        if it.k == IT_OPEN {
            let s2 = shift + inl_shift(es, it.box);
            if sd < 32 { sstack[sd] = shift; }
            sd += 1;
            shift = s2;
            continue;
        }
        if it.k == IT_CLOSE {
            if sd > 0 { sd -= 1; shift = if sd < 32 { sstack[sd] } else { 0.0 }; }
            continue;
        }
        if it.k == IT_WORD {
            let wst = es.boxes[it.box].st;
            let wf = style_face(es, wst);
            let wfs = s_fs(es, wst);
            let wup = wfs * es.faces[wf].em;
            var tt = a + shift - wup;
            var tb = a + shift + wfs - wup;
            let vertical = es.axis_box >= 0;
            if es.has_emphasis && has_emphasis_mark(es, wst, vertical) {
                let side = emphasis_below_or_left(es, wst, vertical);
                let after = if vertical { es.axis_lr != side } else { side };
                // Marks on a ruby base sit outside the annotations.
                // Leave the baseline of the base itself unchanged.
                if es.boxes[container].ruby == 2 {
                    let ext = bx_ext_at(es, container);
                    if after { es.b_ext[ext].mark_after = max(es.b_ext[ext].mark_after as f64, 0.5 * wfs) as f32; }
                    else { es.b_ext[ext].mark_before = max(es.b_ext[ext].mark_before as f64, 0.5 * wfs) as f32; }
                } else if after { tb += 0.5 * wfs; under = max(under, tb); }
                else { tt -= 0.5 * wfs; over = min(over, tt + room); }
            }
            top_b = min(top_b, tt);
            bot_b = max(bot_b, tb);
            continue;
        }
        let continuation = it.k == IT_RUBY_CONT;
        if continuation && es.ruby_lines[it.rline].rt_start == es.ruby_lines[it.rline].rt_end { continue; }
        if !continuation && it.k != IT_ATOM { continue; }
        let up, dn, full, edge = atom_extent(es, it.box, xh, asc, desc);
        if es.boxes[it.box].ruby != 1 {
            let x = es.boxes[it.box];
            var ty = a + shift - up;
            if edge {
                ty = if s_kw(es, x.st, X_VERTICAL_ALIGN) == W_BOTTOM { a + d - full } else { 0.0 };
                top_b = min(top_b, ty);
                bot_b = max(bot_b, ty + full);
            } else {
                top_b = min(top_b, ty);
                bot_b = max(bot_b, a + shift + dn);
            }
            continue;
        }
        let x = es.boxes[it.box];
        let ty = a + shift - up;
        let central = ruby_central(es, it.box);
        if i >= level_end {
            let next, rise, fall = ruby_level(es, i, e, it.box, central);
            level_end = next;
            above = rise;
            below = fall;
        }
        // A whitespace column carries an advance, not annotation ink.
        // In particular, never count a lone base as its own annotation.
        if x.first == x.last || (es.boxes[x.first].next == x.last && es.boxes[x.first].h == 0.0 && es.boxes[x.last].h == 0.0) { continue; }
        var host = x.st;
        if line >= 0 {
            let parent = es.boxes[x.parent];
            if parent.kind == BX_INLINE && parent.ext >= 0 && es.b_ext[parent.ext].fl_st >= 0 {
                host = if swapped { parent.st } else { es.b_ext[parent.ext].fl_st };
            }
            if es.styles[line].own_color { ruby_line_color(es, it, line); }
        }
        if !continuation { ruby_position(es, it.box, host, central, above, below); }
        // A partially paired segment has a separate annotation row
        // above its explicit bases. Keep the whole row in the line.
        // Paired columns share first-line space regardless of whether
        // their base boxes came from markup or anonymous box fixup.
        let tail = es.boxes[x.parent].last;
        let partial = tail >= 0 && es.boxes[tail].ruby != 1 &&
            (ruby_in(es, x.parent) || es.boxes[x.parent].ruby == 4) && ruby_gap_text(es, tail) < 0;
        let allow = if partial { 0.0 } else { room };
        // Include the inner annotation even if the outer one is
        // placed on the other side of the base.
        let ex = es.boxes[x.first].ext;
        if ex >= 0 && es.b_ext[ex].ruby_rise > 0.0 { over = min(over, ty + allow); }
        // Alternating annotations can extend both edges. The final
        // row alone doesn't describe the occupied space on the line.
        var row = es.boxes[x.first].next;
        var idx: i64 = 0;
        var prev_under = false;
        let before = if ex < 0 { 0.0 } else { es.b_ext[ex].mark_before as f64 };
        let after = if ex < 0 { 0.0 } else { es.b_ext[ex].mark_after as f64 };
        while row >= 0 {
            let t = es.boxes[row];
            let ta = ruby_empty_atom(es, row);
            let side = if ta >= 0 || t.next >= 0 { ruby_side(es, host, row, idx, prev_under) } else { false };
            prev_under = side;
            idx += 1;
            if ta >= 0 && (!central || ruby_empty_atom(es, x.first) >= 0) {
                let r = es.boxes[ta];
                let y = ty + t.y + r.y;
                if side != (central && es.axis_lr) { under = max(under, y + r.h + lb_mb(es, r) + ruby_after(es, t)); }
                else { over = min(over, y - lb_mt(es, r) - ruby_before(es, t) + allow); }
            } else {
                let ts = ruby_text_style(es, row);
                let face = style_face(es, ts);
                let fs = s_fs(es, ts);
                let rup = if central { half_em(es, fs) } else { fs * es.faces[face].em };
                let rest = if central { middle_rest(es, ts) } else { 0.0 };
                if t.y < lb_b0(es, x) {
                    over = min(over, ty + t.y + max(lb_b0(es, t), 0.0) - rest - rup - ruby_before(es, t) + allow - before);
                    if after > 0.0 { under = max(under, ty + lb_b1(es, x) + below + after); }
                } else {
                    under = max(under, ty + t.y + max(lb_b1(es, t), 0.0) + rest + fs - rup + ruby_after(es, t) + after);
                    if before > 0.0 { over = min(over, ty + lb_b0(es, x) - above + allow - before); }
                }
            }
            row = t.next;
        }
        // Match the rounded em ascent in ruby_position. Its remaining
        // descent occupies the rest of the same em, including at the
        // boundary between inline formatting contexts.
        top_b = min(top_b, ty + lb_b0(es, x) - (if central { above } else { ceil(above) }));
        bot_b = max(bot_b, ty + lb_b1(es, x) + (if central { below } else { floor(below) }));
    }
    return over, under, top_b, bot_b;
}
// The character at an end of a box's text, or 0.
recursive fn box_edge(es: const Es&, b: i64, last: bool) -> i64 {
    let x = es.boxes[b];
    if x.kind == BX_TEXT {
        let z = box_span(es, b);
        if z.len == 0 { return 0; }
        return es.units[if last { z.start + z.len - 1 } else { z.start }] as i64;
    }
    if x.ruby == 1 { return box_edge(es, x.first, last); }
    if !(x.anon || x.kind == BX_INLINE) { return 0; }
    if last { if x.last < 0 { return 0; } return box_edge(es, x.last, true); }
    if x.first < 0 { return 0; }
    return box_edge(es, x.first, false);
}
fn item_edge(es: const Es&, it: LItem, last: bool) -> i64 {
    if it.k == IT_WORD && it.n > 0 { return es.ltext[if last { it.s + it.n - 1 } else { it.s }] as i64; }
    if it.k == IT_ATOM && es.boxes[it.box].ruby == 1 { return box_edge(es, it.box, last); }
    return 0;
}
// A preserved whitespace run may continue into the base. If the word
// itself already overflowed, the run hangs together: the boundary in
// its middle is not an opportunity to break off the ruby.
fn ruby_continues_space(es: const Es&, p: i64, i: i64, extra: f64) -> bool {
    let col = es.items[i].box;
    if s_kw(es, es.boxes[col].st, X_WHITE_SPACE) != W_PRE_WRAP { return false; }
    let ch = box_edge(es, col, false);
    if ch != 32 && ch != 9 { return false; }
    var left = extra;
    var j = i;
    while j > p {
        j -= 1;
        let it = es.items[j];
        if (it.k == IT_OPEN || it.k == IT_CLOSE) && it.w == 0.0 { continue; }
        if it.k != IT_WORD || it.n != 1 || es.ltext[it.s] != 32 ||
                s_kw(es, es.boxes[it.box].st, X_WHITE_SPACE) != W_PRE_WRAP { break; }
        left -= it.w;
        if left <= 0.02 { return false; }
    }
    return left < extra;
}
// Tells where a line may break between texts of different elements.
fn join_items(es: Es&, b: i64, mark: i64, measure: bool) -> bool {
    if es.items.len - mark <= 1 { return mark < es.items.len && es.items[mark].emergency; }
    var emergency = false;
    var was: i64 = -1;
    var prev_attached = false;
    for j in mark..es.items.len {
        let it = es.items[j];
        if it.emergency { emergency = true; }
        if it.k == IT_OPEN || it.k == IT_CLOSE || it.k == IT_ABS { continue; }
        if it.k != IT_WORD && it.k != IT_ATOM { was = -1; prev_attached = false; continue; }
        let a = was;
        let had_prev = prev_attached;
        was = j;
        prev_attached = a >= 0;
        if a < 0 { continue; }
        let pr = es.items[a];
        if pr.hyphen && pr.dn > 0 { join_hyphen_edges(es, mark, a, j); }
        if pr.box == it.box { continue; }
        let p = item_edge(es, pr, true);
        let q = item_edge(es, it, false);
        if p == 0 || q == 0 {
            // Lines break beside an atomic box, but not where a joiner
            // or a nonbreaking character other than U+00A0 holds it.
            let c = p + q;
            if c == 0x2007 || c == 0x202F || break_class(c) == LBC_GLUE {
                if pr.k == IT_WORD { es.items[a].brk = false; } else { es.items[a].stuck |= 2; }
                if it.k == IT_ATOM { es.items[j].stuck |= 1; }
            }
            continue;
        }
        var may = pr.brk || (p == '-' || p == 0x2010 || p == 0x2013 || p == 0x2014) && (pr.n > 1 || had_prev) && !is_digit_unit(q) && may_break(es, b, es.boxes[b].st, p, q);
        if is_cjk(p) || is_cjk(q) || space_ba(p) || (pr.brk && (space_ba(q) || space_gl(q))) {
            may = may_break(es, b, es.boxes[pr.box].st, p, q);
        }
        if pr.k == IT_WORD && it.k == IT_WORD && !pr.hyphen {
            let ps = es.boxes[pr.box].st;
            let qs = es.boxes[it.box].st;
            let all = s_kw(es, ps, X_WORD_BREAK) == W_BREAK_ALL || s_kw(es, qs, X_WORD_BREAK) == W_BREAK_ALL;
            let po = s_kw(es, ps, X_OVERFLOW_WRAP);
            let qo = s_kw(es, qs, X_OVERFLOW_WRAP);
            let overflow = po == W_ANYWHERE || qo == W_ANYWHERE ||
                !measure && (po == W_BREAK_WORD || qo == W_BREAK_WORD);
            if all || overflow || may && !pr.wrap {
                // At a boundary, white-space comes from the nearest
                // common ancestor, including when a span preserves text.
                var parent = es.boxes[pr.box].parent;
                while parent >= 0 && !anchor_box_in(es, it.box, parent) { parent = es.boxes[parent].parent; }
                if parent >= 0 {
                    es.items[a].wrap = inl_wraps(es, parent);
                    if all { may = break_all_pair(es, parent, es.boxes[parent].st, p, q); }
                    // A normal space or other legal break wins over
                    // overflow-wrap, even when it is earlier on the line.
                    if !may && overflow {
                        may = true;
                        es.items[a].fallback_break = !measure;
                    }
                }
            }
        }
        if !may && pr.k == IT_ATOM && it.k == IT_ATOM && es.boxes[b].ruby == 2 &&
            es.boxes[pr.box].ruby == 1 && es.boxes[it.box].ruby == 1 {
            let bst = es.boxes[b].st;
            let ow = s_kw(es, bst, X_OVERFLOW_WRAP);
            may = ow == W_ANYWHERE || ow == W_BREAK_WORD || s_kw(es, bst, X_WORD_BREAK) == W_BREAK_WORD;
        }
        if pr.k == IT_WORD { es.items[a].brk = may; } else if !may { es.items[a].stuck |= 2; }
        if it.k == IT_ATOM && !may { es.items[j].stuck |= 1; }
    }
    return emergency;
}
