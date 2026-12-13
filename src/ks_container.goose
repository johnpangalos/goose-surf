// Container queries, and @supports.
import ks_css;

// What of its size an element's descendants may ask: 1 its width, 2 its
// height, 3 both.
fn cq_type(es: const Es&, st: i64) -> i64 {
    let k = s_kw(es, st, X_CONTAINER_TYPE);
    if k < 0 || k == W_NORMAL { return 0; }
    if str_eq_ascii(es, k, "inline-size") { return 1; }
    if str_eq_ascii(es, k, "size") { return 3; }
    return 0;
}
// Is one of the words in a property's text `w`?
fn s_word(es: const Es&, st: i64, p: i64, w: i64) -> bool {
    let v = sv(es, st, p);
    if v.k == CV_KW { return v.s == w || str_eq(es, v.s, w); }
    return v.k == CV_STR && has_word(es, v.s, w, false);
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
    if r == 0 { return 0; }
    let d = s_kw(es, st, X_DISPLAY);
    if d == W_TABLE || d == W_INLINE_TABLE || kind == BX_ROW || kind == BX_GROUP || d == W_TABLE_CELL { return 0; }
    return r;
}
// The element whose style another inherits: what it is slotted in, the host of
// the shadow tree it's in, or its parent.
fn flat_up(es: Es&, n: i64) -> i64 {
    let p = style_parent(es, n);
    if p >= 0 && nd_shadow(es, p) >= 0 && es.nodes[n].parent == p { let s = slot_of(es, n); if s >= 0 { return s; } }
    return p;
}
// One hundredth of the container's width or height, for units such as cqw.
fn cq_unit(es: Es&, down: bool) -> f64 {
    es.node_dependent = true;
    es.cq_used = true;
    var n = es.cx_node;
    if n >= 0 { n = flat_up(es, n); }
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
// Note how large the containers are now; whether that is news.
fn cq_measure(es: Es&) -> bool {
    var now: f64[>..] = [];
    for n in es.nodes.len {
        let st = es.nodes[n].style;
        let b = es.nodes[n].box;
        if st < 0 || b < 0 || cq_type(es, st) == 0 { continue; }
        if sizeless(es, b) == 0 { continue; }
        now.push(n as f64);
        now.push(max(0.0, es.boxes[b].w - hedge(es, b)));
        now.push(max(0.0, es.boxes[b].h - vedge(es, b)));
    }
    var same = now.len == es.cq_list.len;
    if same { for x, i in now { if abs_f(x - es.cq_list[i]) > 0.001 { same = false; break; } } }
    if same { return false; }
    es.cq_list.clear();
    es.cq_at.clear();
    for x in now { es.cq_list.push(x); }
    var i: i64 = 0;
    while i < now.len { es.cq_at.insert(now[i] as! i64, i); i += 3; }
    return true;
}
// Does container condition c, and those around it, hold for element n (or a
// pseudo-element of its)?
recursive fn cq_holds(es: Es&, n: i64, c: i64, own: bool) -> bool {
    es.cq_used = true;
    let k = es.conts[c];
    if k.up >= 0 && !cq_holds(es, n, k.up, own) { return false; }
    let s = es.strs[k.text];
    var p = s.start;
    let hi = s.start + s.len;
    loop {
        let e = css_scan(es, p, hi, ',', -1, -1);
        if cq_one(es, n, p, e, own) { return true; }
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
fn cq_one(es: Es&, n: i64, lo: i64, hi: i64, own: bool) -> bool {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    let save = sp.pos;
    var name = sp_ident(es, sp, false);
    if name >= 0 && (sp_unit(es, sp, 0) == '(' || str_eq_ascii(es, name, "not")) { name = -1; sp.pos = save; }
    sp_ws(es, sp);
    var need: i64 = 0;
    let style = units_have(es, sp.pos, hi, "style(");
    if !style || units_have(es, sp.pos, hi, " and ") {
        if units_have(es, sp.pos, hi, "width") || units_have(es, sp.pos, hi, "inline-size") { need |= 1; }
        if units_have(es, sp.pos, hi, "height") || units_have(es, sp.pos, hi, "block-size") { need |= 2; }
        if units_have(es, sp.pos, hi, "aspect-ratio") || units_have(es, sp.pos, hi, "orientation") { need = 3; }
    }
    var p = n;
    if !own { p = flat_up(es, n); }
    loop {
        if p < 0 { return false; }
        let st = es.nodes[p].style;
        if st < 0 { return false; }
        if (name < 0 || s_word(es, st, X_CONTAINER_NAME, name)) && cq_type(es, st) & need == need { break; }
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
    es.mq_node = p;
    let r = css_media_cond(es, sp);
    es.mq_node = -1;
    return r == 1;
}
// What the container asked about has of a feature that is a range.
fn cq_has(es: const Es&, name: const u16[:]) -> f64, bool {
    let at = dict_or(es.cq_at, es.mq_node, -1);
    if at < 0 { return 0.0, false; }
    let t = cq_type(es, es.nodes[es.mq_node].style);
    let w = es.cq_list[at + 1];
    let h = es.cq_list[at + 2];
    if css_is(name, "width") || css_is(name, "inline-size") { return w, true; }
    if t != 3 { return 0.0, false; }
    if css_is(name, "height") || css_is(name, "block-size") { return h, true; }
    if css_is(name, "aspect-ratio") { return w / h, true; }
    return 0.0, false;
}
// The inside of style(): a condition of further parts, or a custom property.
recursive fn cq_style(es: Es&, lo: i64, hi: i64) -> i64 {
    var sp = SelP { pos: lo, end: hi };
    sp_ws(es, sp);
    let start = sp.pos;
    let w = sp_ident(es, sp, false);
    let after = sp_unit(es, sp, 0);
    sp_ws(es, sp);
    if after == '(' || w >= 0 && str_eq_ascii(es, w, "not") && sp_unit(es, sp, 0) == '(' {
        sp.pos = start;
        let was = es.mq_style;
        es.mq_style = true;
        let r = css_media_cond(es, sp);
        es.mq_style = was;
        if r < 0 { return 2; }
        return r;
    }
    if w < 0 { return 2; }
    let nm = es.strs[w];
    if nm.len < 3 || es.units[nm.start] as i64 != '-' || es.units[nm.start + 1] as i64 != '-' { return 2; }
    let st = es.nodes[es.mq_node].style;
    let have = css_var_value(es, es.styles[st].vars, intern(es, w));
    if sp.pos >= hi { return css_yes(have >= 0); }
    let op = sp_unit(es, sp, 0);
    if op != ':' && op != '=' { return 2; }
    sp.pos += 1;
    let text = css_text(es, sp.pos, hi);
    let full = css_subst(es, text, es.styles[st].vars, true);
    if full < 0 { return 0; }
    var a = str_trim(es, full, true, true);
    if str_eq_ascii(es, a, "initial") { return css_yes(have < 0); }
    if have < 0 { return 0; }
    let reg = dict_or(es.reg_at, intern(es, w), -1);
    if reg >= 0 {
        a = reg_value(es, st, a, es.regs[reg].syntax);
        if a < 0 { return 0; }
    }
    let b = str_trim(es, have, true, true);
    return css_yes(str_eq(es, a, b));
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
    let mark = es.decls.len;
    css_decl(es, a2, sp.pos + 1, e, false);
    let n = es.decls.len - mark;
    es.decls.resize(mark);
    if es.css_ids.contains(a2) || es.css_short.contains(a2) { return n > 0; }
    return es.css_known.contains(a2);
}
