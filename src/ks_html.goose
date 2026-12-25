// The HTML parser of the specification: tokenizer and tree construction over
// UTF-16 source text. A document parse stops at each script for the prelude to
// run it (html_run returns the script), so what it writes can come next.
import ks_dom;
import ks_tags;

const IM_INITIAL: i64 = 0;
const IM_BEFORE_HTML: i64 = 1;
const IM_BEFORE_HEAD: i64 = 2;
const IM_HEAD: i64 = 3;
const IM_AFTER_HEAD: i64 = 4;
const IM_BODY: i64 = 5;
const IM_TEXT: i64 = 6;
const IM_TABLE: i64 = 7;
const IM_CAPTION: i64 = 8;
const IM_COLGROUP: i64 = 9;
const IM_TBODY: i64 = 10;
const IM_ROW: i64 = 11;
const IM_CELL: i64 = 12;
const IM_TEMPLATE: i64 = 13;
const IM_AFTER_BODY: i64 = 14;
const IM_FRAMESET: i64 = 15;
const IM_AFTER_FRAMESET: i64 = 16;
const IM_AFTER_AFTER_BODY: i64 = 17;
const IM_AFTER_AFTER_FRAMESET: i64 = 18;

// How the tokenizer reads what follows a start tag.
const RAW_NONE: i64 = 0;
const RAW_RCDATA: i64 = 1;
const RAW_TEXT: i64 = 2;
const RAW_SCRIPT: i64 = 3;
const RAW_PLAIN: i64 = 4;

fn is_alpha_unit(c: i64) -> bool { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }
fn is_digit_unit(c: i64) -> bool { return c >= '0' && c <= '9'; }
fn is_html_ws(c: i64) -> bool { return c == 32 || c == 9 || c == 10 || c == 12 || c == 13; }
fn ascii_lower(c: i64) -> i64 { if c >= 'A' && c <= 'Z' { return c + 32; } return c; }

var tag_code_arr: u32[512] = [0; 512];

fn tags_init(es: Es&) {
    var at: i64 = 0;
    var code: i64 = 1;
    for i in TAG_NAMES.len {
        if TAG_NAMES[i] == ' ' {
            let a = atom(es, TAG_NAMES[at..i]);
            es.tag_codes.insert(a, code);
            var is_ord = i > at;
            for j in at..i {
                let ch = TAG_NAMES[j];
                if ch >= 'a' && ch <= 'z' { continue; }
                if j == at || ch < '0' || ch > '9' { is_ord = false; break; }
            }
            if a >= 0 && a < 512 { tag_code_arr[a] = (code | (if is_ord { 65536 } else { 0 })) as! u32; }
            code += 1;
            at = i + 1;
        }
    }
    es.hp_annotation = atom(es, "annotation-xml");
    es.hp_encoding = atom(es, "encoding");
    es.hp_color = atom(es, "color");
    es.hp_face = atom(es, "face");
    es.hp_is = atom(es, "is");
    es.hp_autofocus = atom(es, "autofocus");
    camel_init(es, SVG_TAGS, 0);
    camel_init(es, SVG_ATTRS, 1);
}
// Names SVG spells in mixed case, by their lower case.
fn camel_init(es: Es&, list: const u8[:], which: i64) {
    var at: i64 = 0;
    for i in list.len {
        if list[i] == ' ' {
            let start = es.units.len;
            for j in at..i { es.units.push(ascii_lower(list[j] as i64) as u16); }
            let low = intern(es, str_from_tail(es, start));
            let a = atom(es, list[at..i]);
            if which == 0 { es.svg_tags.insert(low, a); } else { es.svg_attrs.insert(low, a); }
            at = i + 1;
        }
    }
}
fn ents_init(es: Es&) {
    let t = HTML_ENTITIES;
    var at: i64 = 0;
    for i in t.len {
        if t[i] != ' ' { continue; }
        var k = at;
        while t[k] != ':' && t[k] != '*' { k += 1; }
        let a = atom(es, t[at..k]);
        var info: i64 = 0;
        if t[k] == '*' { info = 1 << 42; k += 1; }
        k += 1;
        var v: i64 = 0;
        var shift: i64 = 0;
        while k <= i {
            let c = t[k] as i64;
            if c >= '0' && c <= '9' { v = v * 10 + c - '0'; }
            else { info = info | (v << shift); shift += 21; v = 0; }
            k += 1;
        }
        es.ents.insert(a, info);
        at = i + 1;
    }
}

// What bytes 0x80..0x9F mean as numeric references (windows-1252).
const CP1252: i64[32] = [0x20AC, 0x81, 0x201A, 0x192, 0x201E, 0x2026, 0x2020, 0x2021, 0x2C6, 0x2030, 0x160, 0x2039, 0x152, 0x8D, 0x17D, 0x8F, 0x90, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x2DC, 0x2122, 0x161, 0x203A, 0x153, 0x9D, 0x17E, 0x178];

// Decode a character reference at p (which is '&'); appends to out and
// returns the position after it.
fn html_entity(es: Es&, p: i64, end: i64, in_attr: bool) -> i64 {
    var i = p + 1;
    if i < end && es.units[i] == '#' {
        i += 1;
        var v: i64 = 0;
        var any = false;
        if i < end && (es.units[i] == 'x' || es.units[i] == 'X') {
            i += 1;
            while i < end {
                let d = digit_val(es.units[i]);
                if d < 0 || d > 15 { break; }
                if v < 0x110000 { v = v * 16 + d; }
                any = true;
                i += 1;
            }
        } else {
            while i < end && is_digit_unit(es.units[i]) {
                if v < 0x110000 { v = v * 10 + (es.units[i] as i64) - '0'; }
                any = true;
                i += 1;
            }
        }
        if any {
            if i < end && es.units[i] == ';' { i += 1; }
            if v == 0 || v > 0x10FFFF || (v >= 0xD800 && v < 0xE000) { v = 0xFFFD; }
            else if v >= 0x80 && v < 0xA0 { v = CP1252[v - 0x80]; }
            push_cp(es.hp_vb, v);
            return i;
        }
        es.hp_vb.push('&');
        return p + 1;
    }
    let s = i;
    while i < end && i - s < 32 && (is_alpha_unit(es.units[i]) || is_digit_unit(es.units[i])) { i += 1; }
    if i == s { es.hp_vb.push('&'); return p + 1; }
    if !es.ents_ready { es.ents_ready = true; ents_init(es); }
    // The longest name; without a semicolon only the old ones count, and in
    // an attribute not before more of a word.
    var n = i - s;
    var semi = i < end && es.units[i] == ';';
    while n > 0 {
        es.hp_nb.clear();
        for j in n { es.hp_nb.push(es.units[s + j]); }
        let h = str_hash_units(es.hp_nb[..]);
        let a = existing_atom(es, es.hp_nb[..], h);
        if a >= 0 {
            let found = es.ents.get(a);
            if found {
                let info = found;
                if semi || (info >> 42) & 1 == 1 {
                    if !semi && in_attr && s + n < end {
                        let c = es.units[s + n] as i64;
                        if c == '=' || is_alpha_unit(c) || is_digit_unit(c) { break; }
                    }
                    push_cp(es.hp_vb, info & 0x1FFFFF);
                    if (info >> 21) & 0x1FFFFF != 0 { push_cp(es.hp_vb, (info >> 21) & 0x1FFFFF); }
                    if semi { return s + n + 1; }
                    return s + n;
                }
            }
        }
        semi = false;
        n -= 1;
    }
    es.hp_vb.push('&');
    return p + 1;
}

// ----------------------------------------------------- stack of open elements
fn tag_code(es: const Es&, name: i64) -> i64 {
    if name >= 0 && name < 512 { return (tag_code_arr[name] as i64) & 65535; }
    return dict_or(es.tag_codes, name, 0);
}
// Tag code of an HTML element, 0 for anything else.
fn node_code(es: const Es&, n: i64) -> i64 {
    if n < 0 || es.nodes[n].kind != NK_ELEMENT || es.nodes[n].ns != 0 { return 0; }
    return tag_code(es, es.nodes[n].name);
}
fn tag_has(c: i64, bit: i64) -> bool { return TAG_BITS[c] & bit != 0; }
fn h_len(es: const Es&) -> i64 { return es.hp_stack.len - es.h.base; }
fn h_top(es: const Es&) -> i64 {
    if h_len(es) <= 0 { return -1; }
    return es.hp_stack[es.hp_stack.len - 1];
}
fn h_top_code(es: const Es&) -> i64 { return node_code(es, h_top(es)); }
fn h_pop(es: Es&) { if h_len(es) > 0 { es.hp_stack.resize(es.hp_stack.len - 1); } }
// Does an element end a scope?
fn h_barrier(es: const Es&, n: i64) -> bool {
    let d = es.nodes[n];
    if d.ns == 0 { return tag_has(tag_code(es, d.name), TB_SCOPE); }
    return h_integration(es, n) || h_mathml_text(es, n) || (d.ns == 2 && d.name == es.hp_annotation);
}
// Index in the stack of tag `c` in scope, or -1. kind: 0 plain, 1 list item,
// 2 button, 3 table.
fn h_scope(es: const Es&, c: i64, kind: i64) -> i64 {
    var i = es.hp_stack.len - 1;
    while i >= es.h.base {
        let k = node_code(es, es.hp_stack[i]);
        if k == c { return i; }
        if kind == 3 { if k == HT_HTML || k == HT_TABLE || k == HT_TEMPLATE { return -1; } }
        else if h_barrier(es, es.hp_stack[i]) { return -1; }
        else if kind == 1 && (k == HT_OL || k == HT_UL) { return -1; }
        else if kind == 2 && k == HT_BUTTON { return -1; }
        i -= 1;
    }
    return -1;
}
fn h_on_stack(es: const Es&, n: i64) -> i64 {
    var i = es.hp_stack.len - 1;
    while i >= es.h.base { if es.hp_stack[i] == n { return i; } i -= 1; }
    return -1;
}
fn h_has_template(es: const Es&) -> bool {
    var i = es.hp_stack.len - 1;
    while i >= es.h.base { if node_code(es, es.hp_stack[i]) == HT_TEMPLATE { return true; } i -= 1; }
    return false;
}
// The same, counting a fragment's context.
fn h_in_template(es: const Es&) -> bool { return h_has_template(es) || (es.h.frag && es.h.ctx_ns == 0 && es.h.ctx == A_TEMPLATE); }
fn h_pop_until(es: Es&, c: i64) {
    while h_len(es) > 0 {
        let k = h_top_code(es);
        h_pop(es);
        if k == c { return; }
    }
}
// Pop back to a table, row group or row context.
fn h_clear_to(es: Es&, a: i64, b: i64, c: i64) {
    loop {
        let k = h_top_code(es);
        if h_len(es) <= 1 || k == HT_HTML || k == HT_TEMPLATE || k == a || k == b || k == c { return; }
        if a == HT_TBODY && (k == HT_TFOOT || k == HT_THEAD) { return; }
        h_pop(es);
    }
}
fn h_implied(es: Es&, but: i64) {
    loop {
        let k = h_top_code(es);
        if k == 0 || k == but || !tag_has(k, TB_IMPLIED) { return; }
        h_pop(es);
    }
}
fn h_implied_all(es: Es&) {
    loop {
        let k = h_top_code(es);
        if k == 0 || !tag_has(k, TB_THOROUGH) { return; }
        h_pop(es);
    }
}
fn h_close_p(es: Es&) {
    if !es.h.saw_p { return; }
    if h_scope(es, HT_P, 2) >= 0 { h_implied(es, HT_P); h_pop_until(es, HT_P); }
}
fn h_close_cell(es: Es&) {
    h_implied(es, 0);
    loop {
        let k = h_top_code(es);
        if h_len(es) <= 1 { break; }
        h_pop(es);
        if k == HT_TD || k == HT_TH { break; }
    }
    h_fmt_clear(es);
    es.h.mode = IM_ROW;
}

// ----------------------------------------------------------- inserting nodes
// Where a node goes when inserted at `target` (the current node, or an
// override): a parent and the child to insert before (-1 to append).
fn h_place(es: Es&, target: i64) -> i64, i64 {
    if target < 0 { return es.h.root, -1; }
    if !es.h.foster && es.nodes[target].name != A_TEMPLATE { return target, -1; }
    let k = node_code(es, target);
    if es.h.foster && tag_has(k, TB_TABLEY) {
        var i = es.hp_stack.len - 1;
        var table: i64 = -1;
        var tpl: i64 = -1;
        while i >= es.h.base {
            let c = node_code(es, es.hp_stack[i]);
            if c == HT_TABLE && table < 0 { table = i; }
            if c == HT_TEMPLATE && tpl < 0 { tpl = i; }
            i -= 1;
        }
        if tpl >= 0 && tpl > table { return template_content(es, es.hp_stack[tpl]), -1; }
        if table < 0 { return es.hp_stack[es.h.base], -1; }
        let t = es.hp_stack[table];
        let p = es.nodes[t].parent;
        if p >= 0 { return p, t; }
        return es.hp_stack[table - 1], -1;
    }
    if k == HT_TEMPLATE { return template_content(es, target), -1; }
    return target, -1;
}
// Past this many open elements new ones become siblings of the current one
// instead of children, as in Chromium, so that a page can't nest without end.
const H_MAX_OPEN: i64 = 512;
fn h_put(es: Es&, n: i64) {
    let place, b = h_place(es, h_top(es));
    var p = place;
    if es.hp_stack.len > H_MAX_OPEN && es.nodes[p].parent >= 0 && b < 0 { p = es.nodes[p].parent; }
    let f = es.h.form;
    if f >= 0 && !es.h.frag && es.nodes[n].kind == NK_ELEMENT && es.nodes[n].ns == 0 &&
       !attr_has(es, n, A_FORM) {
        let name = es.nodes[n].name;
        if (str_eq_ascii(es, name, "input") || str_eq_ascii(es, name, "select") ||
            str_eq_ascii(es, name, "textarea") || str_eq_ascii(es, name, "button") ||
            str_eq_ascii(es, name, "fieldset") || str_eq_ascii(es, name, "output") ||
            str_eq_ascii(es, name, "object")) && !node_contains(es, f, p) &&
           !h_in_template(es) && node_root(es, f) == node_root(es, p) {
            parsed_form_insert(es, n, f);
        }
    }
    // A script can leave the table directly in the document, which can't
    // take a second element.
    if es.nodes[p].kind == NK_DOCUMENT && es.nodes[n].kind == NK_ELEMENT {
        var kid = es.nodes[p].first;
        while kid >= 0 { if es.nodes[kid].kind == NK_ELEMENT { return; } kid = es.nodes[kid].next; }
    }
    node_insert(es, p, n, b);
}
// Move a node to the place for `target`.
fn h_move(es: Es&, n: i64, target: i64) {
    node_detach(es, n);
    let p, b = h_place(es, target);
    node_insert(es, p, n, b);
}
// Insert units lo..hi of the pending text.
fn h_text(es: Es&, lo: i64, hi: i64) {
    if lo >= hi { return; }
    let p, b = h_place(es, h_top(es));
    if es.nodes[p].kind == NK_DOCUMENT { return; }
    // The GC traces text nodes, JS readers and parsed stylesheet keys.
    // The script compiler stores its own byte stream.
    let code = node_code(es, p);
    let managed = code == HT_SCRIPT || code == HT_STYLE;
    let start = es.units.len;
    var prev: i64 = es.nodes[p].last;
    if b >= 0 { prev = es.nodes[b].prev; }
    if prev >= 0 && es.nodes[prev].kind == NK_TEXT {
        units_add(es, es.nodes[prev].data);
        for i in lo..hi { es.units.push(es.hp_vb[i]); }
        let joined = if managed { js_tail(es, start) } else { str_from_tail(es, start) };
        change_text(es, prev, joined);
        return;
    }
    for i in lo..hi { es.units.push(es.hp_vb[i]); }
    let t = text_new(es, if managed { js_tail(es, start) } else { str_from_tail(es, start) });
    node_insert(es, p, t, b);
}
// Insert units lo..hi directly from es.units (clean text fast path).
fn h_text_units(es: Es&, lo: i64, hi: i64) {
    if lo >= hi { return; }
    let p, b = h_place(es, h_top(es));
    if es.nodes[p].kind == NK_DOCUMENT { return; }
    let code = node_code(es, p);
    let managed = code == HT_SCRIPT || code == HT_STYLE;
    let start = es.units.len;
    var prev: i64 = es.nodes[p].last;
    if b >= 0 { prev = es.nodes[b].prev; }
    if prev >= 0 && es.nodes[prev].kind == NK_TEXT {
        units_add(es, es.nodes[prev].data);
        for i in lo..hi { let u = es.units[i]; es.units.push(u); }
        let joined = if managed { js_tail(es, start) } else { str_from_tail(es, start) };
        change_text(es, prev, joined);
        return;
    }
    for i in lo..hi { let u = es.units[i]; es.units.push(u); }
    let t = text_new(es, if managed { js_tail(es, start) } else { str_from_tail(es, start) });
    node_insert(es, p, t, b);
}
// The first MathML element brings the browser's rules for them.
fn math_seen(es: Es&) { if !es.has_math { es.has_math = true; es.sd_full = true; } }
fn h_new(es: Es&, name: i64, ns: i64) -> i64 {
    if name == A_P && ns == 0 { es.h.saw_p = true; }
    let n = node_new(es, NK_ELEMENT, name);
    es.nodes[n].ns = ns as i32;
    if ns == 2 { math_seen(es); }
    return n;
}
// The element for the start tag at hand.
fn h_create(es: Es&, name: i64) -> i64 {
    var n = es.hp_prebuilt;
    if n < 0 || es.nodes[n].name != name {
        n = h_new(es, name, 0);
        for i in es.hp_an.len { attr_set(es, n, es.hp_an[i], es.hp_av[i]); }
    } else {
        // The constructor and attribute reactions already ran on this node.
        es.hp_prebuilt = -1;
    }
    let c = tag_code(es, name);
    if c == HT_INPUT && attr_has(es, n, A_CHECKED) { es.nodes[n].state = es.nodes[n].state | (NS_CHECKED as u16); }
    if c == HT_OPTION && attr_has(es, n, A_SELECTED) { es.nodes[n].state = es.nodes[n].state | (NS_SELECTED as u16); }
    if name == A_DETAILS && attr_has(es, n, A_OPEN) { es.parser_opened.push(n); }
    if es.h.frag && c == HT_SCRIPT { es.nodes[n].state = es.nodes[n].state | (NS_SCRIPT_DONE as u16); }
    h_seen(es, n, c, name);
    return n;
}
// Elements the prelude has work to do for once they are in the document.
fn h_seen(es: Es&, n: i64, c: i64, name: i64) {
    if es.h.frag { return; }
    var dash = false;
    if c == 0 { let s = es.strs[name]; for i in s.len { if es.units[s.start + i] == '-' { dash = true; } } }
    if dash || c == HT_LINK || c == HT_IMG || c == HT_IFRAME || c == HT_FRAME || c == HT_STYLE || c == HT_META || c == HT_TEMPLATE || c == HT_OBJECT || c == HT_EMBED || c == HT_CANVAS ||
       permission_control(name) || name == A_VIDEO || str_eq_ascii(es, name, "audio") || attr_has(es, n, es.hp_is) || attr_has(es, n, es.hp_autofocus) { es.hp_seen.push(n); }
}
// The last option of a select that is marked as selected wins. At most one
// before it still is, so the walk back never goes over the same options twice.
fn h_only_selected(es: Es&, n: i64) {
    let select, _group = option_owner(es, n);
    if select < 0 || attr_has(es, select, A_MULTIPLE) { return; }
    var p = n;
    while true {
        if es.nodes[p].prev >= 0 {
            p = es.nodes[p].prev;
            while es.nodes[p].last >= 0 { p = es.nodes[p].last; }
        } else { p = es.nodes[p].parent; }
        if p < 0 || p == select { return; }
        if (es.nodes[p].state & NS_SELECTED) != 0 && is_option_of(es, p, select) {
            es.nodes[p].state = es.nodes[p].state & ~(NS_SELECTED as u16);
            return;
        }
    }
}
// Of the radio buttons of a group that are marked as checked the last one is.
fn h_radio_owner(es: const Es&, n: i64) -> i64 {
    let owner = parsed_form_get(es, n);
    if owner >= 0 { return owner; }
    var p = es.nodes[n].parent;
    while p >= 0 && !is_el(es, p, A_FORM) { p = es.nodes[p].parent; }
    return p;
}
fn h_only_checked(es: Es&, n: i64) {
    let name = attr_get(es, n, A_NAME);
    if name < 0 || str_len(es, name) == 0 || !input_type_is(es, n, "radio") || attr_has(es, n, A_FORM) { return; }
    let root = node_root(es, n);
    if es.nodes[root].kind != NK_DOCUMENT { return; }
    let owner = h_radio_owner(es, n);
    var key: i64 = root * 31 + owner;
    let s = es.strs[name];
    for i in s.len { key = (key * 31 + es.units[s.start + i] as i64) & 0xFFFFFFFFFFFF; }
    if es.parser_radios.count > 4096 { es.parser_radios.clear(); }
    let was = dict_or(es.parser_radios, key, -1);
    es.parser_radios.insert(key, n);
    if was < 0 || was == n || was >= es.nodes.len || !is_el(es, was, A_INPUT_TAG) || (es.nodes[was].state & NS_CHECKED) == 0 ||
        !input_type_is(es, was, "radio") || attr_has(es, was, A_FORM) || node_root(es, was) != root || h_radio_owner(es, was) != owner { return; }
    let other = attr_get(es, was, A_NAME);
    if other >= 0 && str_eq(es, other, name) { es.nodes[was].state = es.nodes[was].state & ~(NS_CHECKED as u16); }
}
fn h_insert(es: Es&, name: i64) -> i64 {
    let n = h_create(es, name);
    h_put(es, n);
    if name == A_OPTION && (es.nodes[n].state & NS_SELECTED) != 0 { h_only_selected(es, n); }
    if name == A_INPUT_TAG && (es.nodes[n].state & NS_CHECKED) != 0 { h_only_checked(es, n); }
    es.hp_stack.push(n);
    return n;
}
fn h_void(es: Es&, name: i64) { h_insert(es, name); h_pop(es); }
fn h_merge(es: Es&, n: i64) {
    for i in es.hp_an.len { if !attr_has(es, n, es.hp_an[i]) { attr_set(es, n, es.hp_an[i], es.hp_av[i]); } }
}
fn h_attr(es: const Es&, name: i64) -> i64 {
    for i in es.hp_an.len { if es.hp_an[i] == name { return es.hp_av[i]; } }
    return -1;
}
fn h_raw(es: Es&, name: i64, how: i64) {
    h_insert(es, name);
    es.h.raw = how;
    es.h.raw_name = name;
    es.h.omode = es.h.mode;
    es.h.mode = IM_TEXT;
}

// --------------------------------------------------- formatting elements
fn h_fmt_len(es: const Es&) -> i64 { return es.hp_fmt.len - es.h.fbase; }
fn h_fmt_clear(es: Es&) {
    while h_fmt_len(es) > 0 {
        let e = es.hp_fmt[es.hp_fmt.len - 1];
        es.hp_fmt.resize(es.hp_fmt.len - 1);
        if e < 0 { return; }
    }
}
// Formatting elements are compared and copied as their start tags were, even
// after a script changes their attributes. So keep a copy of each one that
// is still listed whenever a script may run.
fn h_fmt_keep(es: Es&) {
    for i in es.h.fbase..es.hp_fmt.len {
        let n = es.hp_fmt[i];
        if n < 0 || es.hp_fmt_tags.contains(n) { continue; }
        let copy = h_copy(es, n);
        es.hp_fmt_tags.insert(n, copy);
    }
}
fn h_fmt_token(es: const Es&, n: i64) -> i64 {
    if es.hp_fmt_tags.count == 0 { return n; }
    let copy = es.hp_fmt_tags.get(n);
    if copy { return copy; }
    return n;
}
fn same_attrs(es: const Es&, first: i64, second: i64) -> bool {
    let a = h_fmt_token(es, first);
    let b = h_fmt_token(es, second);
    var x = es.nodes[a].attr;
    var n: i64 = 0;
    while x >= 0 {
        if attr_get(es, b, es.attrs[x].name) != es.attrs[x].val {
            let v = attr_get(es, b, es.attrs[x].name);
            if v < 0 || !str_eq(es, v, es.attrs[x].val) { return false; }
        }
        n += 1;
        x = es.attrs[x].next;
    }
    var y = es.nodes[b].attr;
    while y >= 0 { n -= 1; y = es.attrs[y].next; }
    return n == 0;
}
fn h_fmt_push(es: Es&, n: i64) {
    // at most three alike since the last marker
    var i = es.hp_fmt.len - 1;
    var seen: i64 = 0;
    while i >= es.h.fbase && es.hp_fmt[i] >= 0 {
        let e = es.hp_fmt[i];
        if es.nodes[e].name == es.nodes[n].name && same_attrs(es, e, n) {
            seen += 1;
            if seen == 3 { h_fmt_remove(es, i); break; }
        }
        i -= 1;
    }
    es.hp_fmt.push(n);
}
fn h_fmt_remove(es: Es&, at: i64) {
    for i in at + 1..es.hp_fmt.len { es.hp_fmt[i - 1] = es.hp_fmt[i]; }
    es.hp_fmt.resize(es.hp_fmt.len - 1);
}
fn h_fmt_find(es: const Es&, n: i64) -> i64 {
    var i = es.hp_fmt.len - 1;
    while i >= es.h.fbase { if es.hp_fmt[i] == n { return i; } i -= 1; }
    return -1;
}
// The last formatting element with this tag since the last marker.
fn h_fmt_tag(es: const Es&, c: i64) -> i64 {
    var i = es.hp_fmt.len - 1;
    while i >= es.h.fbase && es.hp_fmt[i] >= 0 {
        if node_code(es, es.hp_fmt[i]) == c { return i; }
        i -= 1;
    }
    return -1;
}
fn h_copy(es: Es&, src: i64) -> i64 {
    let n = h_new(es, es.nodes[src].name, 0);
    var a = es.nodes[h_fmt_token(es, src)].attr;
    while a >= 0 { attr_set(es, n, es.attrs[a].name, es.attrs[a].val); a = es.attrs[a].next; }
    return n;
}
fn h_reconstruct(es: Es&) {
    if h_fmt_len(es) == 0 { return; }
    var i = es.hp_fmt.len - 1;
    let last = es.hp_fmt[i];
    if last < 0 || last == h_top(es) || h_on_stack(es, last) >= 0 { return; }
    while i > es.h.fbase {
        if es.hp_fmt[i - 1] < 0 || h_on_stack(es, es.hp_fmt[i - 1]) >= 0 { break; }
        i -= 1;
    }
    while i < es.hp_fmt.len {
        let n = h_copy(es, es.hp_fmt[i]);
        h_put(es, n);
        es.hp_stack.push(n);
        es.hp_fmt[i] = n;
        i += 1;
    }
}
fn h_unstack(es: Es&, at: i64) {
    for i in at + 1..es.hp_stack.len { es.hp_stack[i - 1] = es.hp_stack[i]; }
    es.hp_stack.resize(es.hp_stack.len - 1);
}
fn h_special(es: const Es&, n: i64) -> bool {
    let d = es.nodes[n];
    if d.ns == 0 { return tag_has(tag_code(es, d.name), TB_SPECIAL); }
    return h_integration(es, n) || h_mathml_text(es, n) || (d.ns == 2 && d.name == es.hp_annotation);
}
// The adoption agency: an end tag for a formatting element.
fn h_adoption(es: Es&, name: i64, c: i64) {
    let top = h_top(es);
    if es.hp_fmt.len > es.h.fbase && es.hp_fmt[es.hp_fmt.len - 1] == top && node_code(es, top) == c {
        h_pop(es);
        es.hp_fmt.resize(es.hp_fmt.len - 1);
        return;
    }
    if node_code(es, top) == c && h_fmt_find(es, top) < 0 { h_pop(es); return; }
    for round in 8 {
        let fi = h_fmt_tag(es, c);
        if fi < 0 { if round == 0 { h_any_end(es, name); } return; }
        let fe = es.hp_fmt[fi];
        let si = h_on_stack(es, fe);
        if si < 0 { h_fmt_remove(es, fi); return; }
        if h_scope_node(es, si) < 0 { return; }
        // the furthest block
        var fb = si + 1;
        while fb < es.hp_stack.len && !h_special(es, es.hp_stack[fb]) { fb += 1; }
        if fb >= es.hp_stack.len {
            es.hp_stack.resize(si);
            h_fmt_remove(es, fi);
            return;
        }
        let blk = es.hp_stack[fb];
        let ancestor = es.hp_stack[si - 1];
        var bookmark = fi;
        var ni = fb;
        var last = blk;
        var inner: i64 = 0;
        loop {
            inner += 1;
            ni -= 1;
            let node = es.hp_stack[ni];
            if node == fe { break; }
            var at = h_fmt_find(es, node);
            if inner > 3 && at >= 0 {
                h_fmt_remove(es, at);
                if at < bookmark { bookmark -= 1; }
                at = -1;
            }
            if at < 0 { h_unstack(es, ni); continue; }
            let copy = h_copy(es, node);
            es.hp_fmt[at] = copy;
            es.hp_stack[ni] = copy;
            if last == blk { bookmark = at + 1; }
            node_detach(es, last);
            node_append(es, copy, last);
            last = copy;
        }
        h_move(es, last, ancestor);
        let made = h_copy(es, fe);
        var kid = es.nodes[blk].first;
        while kid >= 0 {
            let nx = es.nodes[kid].next;
            node_detach(es, kid);
            node_append(es, made, kid);
            kid = nx;
        }
        node_append(es, blk, made);
        let old = h_fmt_find(es, fe);
        if old >= 0 {
            h_fmt_remove(es, old);
            if old < bookmark { bookmark -= 1; }
        }
        es.hp_fmt.push(made);
        var k = es.hp_fmt.len - 1;
        while k > bookmark { es.hp_fmt[k] = es.hp_fmt[k - 1]; k -= 1; }
        es.hp_fmt[bookmark] = made;
        let gone = h_on_stack(es, fe);
        if gone >= 0 { h_unstack(es, gone); }
        let bi = h_on_stack(es, blk);
        es.hp_stack.push(made);
        k = es.hp_stack.len - 1;
        while k > bi + 1 { es.hp_stack[k] = es.hp_stack[k - 1]; k -= 1; }
        es.hp_stack[bi + 1] = made;
    }
}
// Is stack entry `at` in scope?
fn h_scope_node(es: const Es&, at: i64) -> i64 {
    var i = es.hp_stack.len - 1;
    while i >= es.h.base {
        if i == at { return i; }
        if h_barrier(es, es.hp_stack[i]) { return -1; }
        i -= 1;
    }
    return -1;
}
// Any other end tag in body.
fn h_any_end(es: Es&, name: i64) {
    if es.hp_stack.len > es.h.base {
        let top = es.hp_stack[es.hp_stack.len - 1];
        if es.nodes[top].ns == 0 && es.nodes[top].name == name {
            es.hp_stack.resize(es.hp_stack.len - 1);
            return;
        }
    }
    var i = es.hp_stack.len - 1;
    while i >= es.h.base {
        let n = es.hp_stack[i];
        if es.nodes[n].ns == 0 && es.nodes[n].name == name {
            h_implied(es, tag_code(es, name));
            if i < es.hp_stack.len { es.hp_stack.resize(i); }
            return;
        }
        if h_special(es, n) { return; }
        i -= 1;
    }
}

// ------------------------------------------------------- foreign content
fn h_mathml_text(es: const Es&, n: i64) -> bool {
    if es.nodes[n].ns != 2 { return false; }
    let c = tag_code(es, es.nodes[n].name);
    return c == HT_MI || c == HT_MO || c == HT_MN || c == HT_MS || c == HT_MTEXT;
}
// An HTML integration point: foreign on the outside, HTML inside.
fn h_integration(es: const Es&, n: i64) -> bool {
    let d = es.nodes[n];
    let c = tag_code(es, d.name);
    if d.ns == 1 { return c == HT_FOREIGNOBJECT || c == HT_DESC || c == HT_TITLE; }
    if d.ns == 2 && d.name == es.hp_annotation {
        let e = attr_get(es, n, es.hp_encoding);
        return e >= 0 && (str_is_nocase(es, e, "text/html") || str_is_nocase(es, e, "application/xhtml+xml"));
    }
    return false;
}
fn str_is_nocase(es: const Es&, id: i64, b: const u8[:]) -> bool {
    let s = es.strs[id];
    if s.len != b.len { return false; }
    for i in s.len { if ascii_lower(es.units[s.start + i] as i64) != ascii_lower(b[i] as i64) { return false; } }
    return true;
}
fn str_starts_nocase(es: const Es&, id: i64, b: const u8[:]) -> bool {
    if id < 0 { return false; }
    let s = es.strs[id];
    if s.len < b.len { return false; }
    for i in b.len { if ascii_lower(es.units[s.start + i] as i64) != ascii_lower(b[i] as i64) { return false; } }
    return true;
}
// Is the token (0 start tag, 1 text, 2 anything else) for foreign content?
fn h_foreign(es: const Es&, kind: i64, c: i64) -> bool {
    if h_len(es) <= 0 { return false; }
    var ns: i64 = es.nodes[h_top(es)].ns;
    let ctx = es.h.frag && h_len(es) == 1;
    if ctx { ns = es.h.ctx_ns; }
    if ns == 0 { return false; }
    if ctx {
        if es.h.ctx_math && (kind == 1 || (kind == 0 && c != HT_MGLYPH && c != HT_MALIGNMARK)) { return false; }
        return !es.h.ctx_point;
    }
    let top = h_top(es);
    if kind == 2 { return true; }
    if h_mathml_text(es, top) && (kind == 1 || (c != HT_MGLYPH && c != HT_MALIGNMARK)) { return false; }
    if kind == 0 && c == HT_SVG && ns == 2 && es.nodes[top].name == es.hp_annotation { return false; }
    return !h_integration(es, top);
}
fn h_foreign_start(es: Es&, name: i64, c: i64) -> bool {
    var leave = tag_has(c, TB_BREAKOUT);
    if c == HT_FONT {
        leave = h_attr(es, es.hp_color) >= 0 || h_attr(es, es.hp_face) >= 0 || h_attr(es, A_SIZE) >= 0;
    }
    if leave {
        h_leave_foreign(es);
        return true;
    }
    var ns = es.h.ctx_ns;
    if !(es.h.frag && h_len(es) == 1) { ns = es.nodes[h_top(es)].ns; }
    h_foreign_el(es, name, ns);
    return false;
}
fn h_leave_foreign(es: Es&) {
    while h_len(es) > 1 {
        let t = h_top(es);
        if es.nodes[t].ns == 0 || h_mathml_text(es, t) || h_integration(es, t) { return; }
        h_pop(es);
    }
}
fn h_foreign_el(es: Es&, name: i64, ns: i64) {
    var nm = name;
    if ns == 1 { let hit = es.svg_tags.get(name); if hit { nm = hit; } }
    let n = h_new(es, nm, ns);
    // Foreign elements bypass h_create. Images need load events and
    // animation elements need to join their SVG time container.
    if ns == 1 && !es.h.frag && (tag_code(es, name) == HT_IMAGE ||
        str_eq_ascii(es, nm, "animate") || str_eq_ascii(es, nm, "animateMotion") || str_eq_ascii(es, nm, "animateTransform") ||
        str_eq_ascii(es, nm, "set")) { es.hp_seen.push(n); }
    for i in es.hp_an.len {
        var an = es.hp_an[i];
        if ns == 1 { let hit = es.svg_attrs.get(an); if hit { an = hit; } }
        else if ns == 2 && str_eq_ascii(es, an, "definitionurl") { an = atom(es, "definitionURL"); }
        attr_set(es, n, an, es.hp_av[i]);
        h_attr_ns(es, n, an);
    }
    h_put(es, n);
    es.hp_stack.push(n);
    if es.h.frag && tag_code(es, name) == HT_SCRIPT { es.nodes[n].state = es.nodes[n].state | (NS_SCRIPT_DONE as u16); }
    if es.h.selfclose { h_pop(es); }
}
// xlink:, xml: and xmlns attributes of foreign elements have namespaces.
fn h_attr_ns(es: Es&, n: i64, an: i64) {
    let s = es.strs[an];
    var ns: i64 = 0;
    var cut: i64 = 0;
    if str_eq_ascii(es, an, "xmlns") { ns = 6; }
    else if str_eq_ascii(es, an, "xmlns:xlink") { ns = 6; cut = 6; }
    else if str_eq_ascii(es, an, "xml:lang") || str_eq_ascii(es, an, "xml:space") { ns = 5; cut = 4; }
    else if str_eq_ascii(es, an, "xlink:href") || str_eq_ascii(es, an, "xlink:title") || str_eq_ascii(es, an, "xlink:show") || str_eq_ascii(es, an, "xlink:role") || str_eq_ascii(es, an, "xlink:type") || str_eq_ascii(es, an, "xlink:actuate") || str_eq_ascii(es, an, "xlink:arcrole") { ns = 4; cut = 6; }
    if ns == 0 { return; }
    let at = attr_find(es, n, an);
    es.attrs[at].ns = ns as i32;
    if cut > 0 {
        let local = intern(es, str_slice(es, an, cut, s.len));
        es.attrs[at].local = local as i32;
        attr_note_bloom(es, local);
    }
}
fn h_foreign_end(es: Es&, name: i64, c: i64) -> bool {
    if c == HT_BR || c == HT_P { h_leave_foreign(es); return true; }
    var i = es.hp_stack.len - 1;
    if i <= es.h.base { return false; }
    while i >= es.h.base {
        let n = es.hp_stack[i];
        if es.nodes[n].ns == 0 { return true; }
        let nm = es.nodes[n].name;
        var low = name;
        if es.nodes[n].ns == 1 { let hit = es.svg_tags.get(name); if hit { low = hit; } }
        if nm == low || nm == name {
            if es.nodes[n].ns == 1 && tag_code(es, nm) == HT_SCRIPT && i == es.hp_stack.len - 1 && !es.h.frag { es.h.script = n; }
            es.hp_stack.resize(i);
            return false;
        }
        i -= 1;
    }
    return false;
}

// ------------------------------------------------------- tree construction
fn h_doc_html(es: Es&) {
    let n = h_create(es, A_HTML);
    node_append(es, es.h.root, n);
    es.hp_stack.push(n);
    es.h.mode = IM_BEFORE_HEAD;
}
fn h_template_start(es: Es&, name: i64) {
    h_insert(es, name);
    es.hp_fmt.push(-1);
    es.h.frameset_ok = false;
    es.h.mode = IM_TEMPLATE;
    es.hp_tmodes.push(IM_TEMPLATE);
}
// The document parser can commit text and simple labels at </template>.
// Recognize a single literal name attribute on a start or point marker.
fn h_marker_name(es: const Es&, data: i64, name: i64) -> bool {
    if data < 0 { return false; }
    let s = str_units(es, data);
    if s.len < 6 || s[0] != 'n' || s[1] != 'a' || s[2] != 'm' || s[3] != 'e' { return false; }
    var i: i64 = 4;
    while i < s.len && is_html_ws(s[i]) { i += 1; }
    if i == s.len || s[i] != '=' { return false; }
    i += 1;
    while i < s.len && is_html_ws(s[i]) { i += 1; }
    var end = s.len;
    while end > i && is_html_ws(s[end - 1]) { end -= 1; }
    if end <= i { return false; }
    if s[i] == '"' || s[i] == '\'' {
        if end - i < 2 || s[end - 1] != s[i] { return false; }
        i += 1;
        end -= 1;
    }
    for j in i..end {
        if is_html_ws(s[j]) || s[j] == '&' || s[j] == '=' || s[j] == '"' || s[j] == '\'' { return false; }
    }
    return s[i..end] == str_units(es, name);
}
fn h_text_patch(es: Es&, tpl: i64) {
    // Only the active document's html > body > template stack is eligible.
    if es.h.frag || es.h.root != es.doc || h_len(es) != 3 { return; }
    let body = es.hp_stack[es.h.base + 1];
    let scope = es.hp_stack[es.h.base];
    if node_code(es, scope) != HT_HTML || es.nodes[scope].parent != es.doc ||
       node_code(es, body) != HT_BODY || es.nodes[body].parent != scope || es.nodes[tpl].parent != body { return; }
    let attr = es.nodes[tpl].attr;
    if attr < 0 || es.attrs[attr].next >= 0 || !str_eq_ascii(es, es.attrs[attr].name, "for") { return; }
    let name = es.attrs[attr].val;
    if name < 0 || str_len(es, name) == 0 { return; }
    // Validate the entire update before changing the target. Never promote
    // elements out of inert template content or reparse text as markup.
    let content = nd_content(es, tpl);
    if content < 0 { return; }
    let first = es.nodes[content].first;
    let last = es.nodes[content].last;
    // A pair must occupy the entire update. Validate both labels below.
    let pair = first >= 0 && last >= 0 && es.nodes[first].next == last &&
               es.nodes[first].kind == NK_ELEMENT && es.nodes[last].kind == NK_ELEMENT;
    var has_label = false;
    var child: i64 = first;
    while child >= 0 {
        let d = es.nodes[child];
        if d.kind == NK_ELEMENT {
            if d.ns != 0 || d.name != A_SPAN || d.attr >= 0 ||
               d.first < 0 || d.first != d.last || es.nodes[d.first].kind != NK_TEXT { return; }
            // Only a single label can have a preceding text run.
            if !pair {
                if d.next >= 0 { return; }
                if d.prev >= 0 && (es.nodes[d.prev].kind != NK_TEXT || es.nodes[d.prev].prev >= 0) { return; }
            }
            has_label = true;
        } else if d.kind != NK_TEXT && !(d.kind == 7 && (str_eq_ascii(es, d.name, "start") ||
           str_eq_ascii(es, d.name, "end") || str_eq_ascii(es, d.name, "marker"))) { return; }
        child = d.next;
    }
    // Find the first matching instruction in tree order. Support ordinary
    // text containers only, with no nested ranges or element removals.
    var start: i64 = scope;
    while start >= 0 && start != tpl {
        let d = es.nodes[start];
        if d.kind == 7 && (str_eq_ascii(es, d.name, "start") || str_eq_ascii(es, d.name, "marker")) &&
           h_marker_name(es, d.data, name) { break; }
        start = node_next(es, start, scope);
    }
    if start < 0 || start == tpl { return; }
    let parent = es.nodes[start].parent;
    let target = es.nodes[parent];
    if target.ns != 0 || (target.name != A_DIV && target.name != A_SPAN && target.name != A_P) { return; }
    if has_label && target.name != A_DIV { return; }
    let point = str_eq_ascii(es, es.nodes[start].name, "marker");
    let prev = es.nodes[start].prev;
    var after: i64 = es.nodes[start].next;
    if !point {
        while after >= 0 && es.nodes[after].kind == NK_TEXT { after = es.nodes[after].next; }
        if after >= 0 {
            if es.nodes[after].kind != 7 || !str_eq_ascii(es, es.nodes[after].name, "end") { return; }
            after = es.nodes[after].next;
        }
    }
    var old = start;
    while old != after {
        let next = es.nodes[old].next;
        node_detach(es, old);
        old = next;
    }
    child = es.nodes[content].first;
    // Text inserted before a point marker extends an immediately preceding
    // text node. A range's opening instruction separates those text runs.
    if point && prev >= 0 && es.nodes[prev].kind == NK_TEXT && child >= 0 && es.nodes[child].kind == NK_TEXT {
        let joined = concat_units(es, es.nodes[prev].data, es.nodes[child].data);
        change_text(es, prev, joined);
        child = es.nodes[child].next;
    }
    while child >= 0 {
        let d = es.nodes[child];
        if d.kind == NK_ELEMENT {
            // Materialize a fresh label from parsed character data only.
            let span = h_new(es, A_SPAN, 0);
            node_append(es, span, text_new(es, es.nodes[d.first].data));
            node_insert(es, parent, span, after);
        } else {
            let copy = node_new(es, d.kind, d.name);
            es.nodes[copy].data = d.data;
            node_insert(es, parent, copy, after);
        }
        child = d.next;
    }
    node_detach(es, tpl);
}
fn h_template_end(es: Es&) {
    if !h_has_template(es) { return; }
    if h_top_code(es) == HT_TEMPLATE { h_text_patch(es, h_top(es)); }
    h_implied_all(es);
    h_pop_until(es, HT_TEMPLATE);
    h_fmt_clear(es);
    if es.hp_tmodes.len > es.h.tbase { es.hp_tmodes.resize(es.hp_tmodes.len - 1); }
    h_reset_mode(es);
}
fn h_reset_mode(es: Es&) {
    var i = es.hp_stack.len - 1;
    while i >= es.h.base {
        var k = node_code(es, es.hp_stack[i]);
        let last = i == es.h.base;
        if last && es.h.frag { k = 0; if es.h.ctx_ns == 0 { k = tag_code(es, es.h.ctx); } }
        if (k == HT_TD || k == HT_TH) && !last { es.h.mode = IM_CELL; return; }
        if k == HT_TR { es.h.mode = IM_ROW; return; }
        if k == HT_TBODY || k == HT_THEAD || k == HT_TFOOT { es.h.mode = IM_TBODY; return; }
        if k == HT_CAPTION { es.h.mode = IM_CAPTION; return; }
        if k == HT_COLGROUP { es.h.mode = IM_COLGROUP; return; }
        if k == HT_TABLE { es.h.mode = IM_TABLE; return; }
        if k == HT_TEMPLATE { es.h.mode = IM_TEMPLATE; if es.hp_tmodes.len > es.h.tbase { es.h.mode = es.hp_tmodes[es.hp_tmodes.len - 1]; } return; }
        if k == HT_HEAD && !last { es.h.mode = IM_HEAD; return; }
        if k == HT_BODY { es.h.mode = IM_BODY; return; }
        if k == HT_FRAMESET { es.h.mode = IM_FRAMESET; return; }
        if k == HT_HTML { if es.h.head < 0 { es.h.mode = IM_BEFORE_HEAD; } else { es.h.mode = IM_AFTER_HEAD; } return; }
        if last { es.h.mode = IM_BODY; return; }
        i -= 1;
    }
}

fn h_start(es: Es&, name: i64) {
    let c = tag_code(es, name);
    if h_foreign(es, 0, c) { if !h_foreign_start(es, name, c) { return; } }
    loop { if !h_start_in(es, es.h.mode, name, c) { return; } }
}
// One start tag in insertion mode m; true to try again in the new mode.
fn h_start_in(es: Es&, m: i64, name: i64, c: i64) -> bool {
    match m {
        IM_INITIAL => { h_no_doctype(es); es.h.mode = IM_BEFORE_HTML; return true; },
        IM_BEFORE_HTML => {
            if c == HT_HTML { h_doc_html(es); return false; }
            return h_before_html(es);
        },
        IM_BEFORE_HEAD => {
            if c == HT_HTML { h_html_again(es); return false; }
            if c == HT_HEAD { let h = h_insert(es, name); es.h.head = h; es.h.mode = IM_HEAD; return false; }
            return h_keep_attrs_head(es);
        },
        IM_HEAD => {
            if c == HT_HTML { h_html_again(es); return false; }
            if c == HT_HEAD { return false; }
            if h_head_start(es, name, c) { return false; }
            h_pop(es);
            es.h.mode = IM_AFTER_HEAD;
            return true;
        },
        IM_AFTER_HEAD => {
            if c == HT_HTML { h_html_again(es); return false; }
            if c == HT_BODY { h_insert(es, name); es.h.frameset_ok = false; es.h.mode = IM_BODY; return false; }
            if c == HT_FRAMESET { h_insert(es, name); es.h.mode = IM_FRAMESET; return false; }
            if c == HT_HEAD { return false; }
            if tag_has(c, TB_HEADY) && es.h.head >= 0 {
                es.hp_stack.push(es.h.head);
                h_head_start(es, name, c);
                let at = h_on_stack(es, es.h.head);
                if at >= 0 { h_unstack(es, at); }
                return false;
            }
            return h_keep_attrs_body(es);
        },
        IM_BODY, IM_TEXT => { h_body_start(es, name, c); return false; },
        IM_TABLE => { return h_table_start(es, name, c); },
        IM_CAPTION => {
            if c == HT_CAPTION || c == HT_COL || c == HT_COLGROUP || c == HT_TBODY || c == HT_TD || c == HT_TFOOT || c == HT_TH || c == HT_THEAD || c == HT_TR { return h_end_caption(es); }
            h_body_start(es, name, c);
            return false;
        },
        IM_COLGROUP => {
            if c == HT_HTML { h_html_again(es); return false; }
            if c == HT_COL { h_void(es, name); return false; }
            if c == HT_TEMPLATE { h_head_start(es, name, c); return false; }
            return h_end_colgroup(es);
        },
        IM_TBODY => {
            if c == HT_TR { h_clear_to(es, HT_TBODY, -1, -1); h_insert(es, name); es.h.mode = IM_ROW; return false; }
            if c == HT_TH || c == HT_TD { return h_keep(es, A_TR, IM_ROW, HT_TBODY); }
            if c == HT_CAPTION || c == HT_COL || c == HT_COLGROUP || c == HT_TBODY || c == HT_TFOOT || c == HT_THEAD { return h_end_section(es); }
            return h_table_start(es, name, c);
        },
        IM_ROW => {
            if c == HT_TH || c == HT_TD {
                h_clear_to(es, HT_TR, -1, -1);
                h_insert(es, name);
                es.h.mode = IM_CELL;
                es.hp_fmt.push(-1);
                return false;
            }
            if c == HT_CAPTION || c == HT_COL || c == HT_COLGROUP || c == HT_TBODY || c == HT_TFOOT || c == HT_THEAD || c == HT_TR { return h_end_row(es); }
            return h_table_start(es, name, c);
        },
        IM_CELL => {
            if c == HT_CAPTION || c == HT_COL || c == HT_COLGROUP || c == HT_TBODY || c == HT_TD || c == HT_TFOOT || c == HT_TH || c == HT_THEAD || c == HT_TR {
                if h_scope(es, HT_TD, 3) < 0 && h_scope(es, HT_TH, 3) < 0 { return false; }
                h_close_cell(es);
                return true;
            }
            h_body_start(es, name, c);
            return false;
        },
        IM_TEMPLATE => {
            if tag_has(c, TB_HEADY) { h_head_start(es, name, c); return false; }
            var to: i64 = IM_BODY;
            if c == HT_CAPTION || c == HT_COLGROUP || c == HT_TBODY || c == HT_TFOOT || c == HT_THEAD { to = IM_TABLE; }
            else if c == HT_COL { to = IM_COLGROUP; }
            else if c == HT_TR { to = IM_TBODY; }
            else if c == HT_TD || c == HT_TH { to = IM_ROW; }
            if es.hp_tmodes.len > es.h.tbase { es.hp_tmodes.resize(es.hp_tmodes.len - 1); }
            es.hp_tmodes.push(to);
            es.h.mode = to;
            return true;
        },
        IM_AFTER_BODY, IM_AFTER_AFTER_BODY => {
            if c == HT_HTML { h_html_again(es); return false; }
            es.h.mode = IM_BODY;
            return true;
        },
        IM_FRAMESET => {
            if c == HT_HTML { h_html_again(es); }
            else if c == HT_FRAMESET { h_insert(es, name); }
            else if c == HT_FRAME { h_void(es, name); }
            else if c == HT_NOFRAMES { h_head_start(es, name, c); }
            return false;
        },
        _ => {
            if c == HT_HTML { h_html_again(es); }
            else if c == HT_NOFRAMES { h_head_start(es, name, c); }
            return false;
        },
    }
    return false;
}
// The tag at hand waits while the element it implies goes in.
fn h_keep(es: Es&, name: i64, mode: i64, ctx: i64) -> bool {
    h_clear_to(es, ctx, -1, -1);
    h_implied_el(es, name);
    es.h.mode = mode;
    return true;
}
fn h_implied_el(es: Es&, name: i64) -> i64 {
    let n = h_new(es, name, 0);
    h_put(es, n);
    es.hp_stack.push(n);
    return n;
}
fn h_before_html(es: Es&) -> bool {
    let n = h_new(es, A_HTML, 0);
    node_append(es, es.h.root, n);
    es.hp_stack.push(n);
    es.h.mode = IM_BEFORE_HEAD;
    return true;
}
fn h_keep_attrs_head(es: Es&) -> bool { let h = h_implied_el(es, A_HEAD); es.h.head = h; es.h.mode = IM_HEAD; return true; }
fn h_keep_attrs_body(es: Es&) -> bool {
    h_implied_el(es, A_BODY);
    // A template parsed in the head cannot disqualify an implied body
    // from frameset replacement. A template inside that body can.
    es.h.frameset_ok = true;
    es.h.mode = IM_BODY;
    return true;
}
fn h_html_again(es: Es&) {
    if h_has_template(es) || h_len(es) <= 0 { return; }
    h_merge(es, es.hp_stack[es.h.base]);
}
// Start tags that belong in head, wherever they are found.
fn h_head_start(es: Es&, name: i64, c: i64) -> bool {
    if c == HT_BASE || c == HT_BASEFONT || c == HT_BGSOUND || c == HT_LINK || c == HT_META { h_void(es, name); return true; }
    if c == HT_TITLE { h_raw(es, name, RAW_RCDATA); return true; }
    if c == HT_NOSCRIPT {
        if es.h.scripting { h_raw(es, name, RAW_TEXT); } else { return false; }
        return true;
    }
    if c == HT_NOFRAMES || c == HT_STYLE { h_raw(es, name, RAW_TEXT); return true; }
    if c == HT_SCRIPT { h_raw(es, name, RAW_SCRIPT); return true; }
    if c == HT_TEMPLATE { h_template_start(es, name); return true; }
    return false;
}
fn h_end_caption(es: Es&) -> bool {
    if h_scope(es, HT_CAPTION, 3) < 0 { return false; }
    h_implied(es, 0);
    h_pop_until(es, HT_CAPTION);
    h_fmt_clear(es);
    es.h.mode = IM_TABLE;
    return true;
}
fn h_end_colgroup(es: Es&) -> bool {
    if h_top_code(es) != HT_COLGROUP { return false; }
    h_pop(es);
    es.h.mode = IM_TABLE;
    return true;
}
fn h_end_section(es: Es&) -> bool {
    if h_scope(es, HT_TBODY, 3) < 0 && h_scope(es, HT_THEAD, 3) < 0 && h_scope(es, HT_TFOOT, 3) < 0 { return false; }
    h_clear_to(es, HT_TBODY, -1, -1);
    h_pop(es);
    es.h.mode = IM_TABLE;
    return true;
}
fn h_end_row(es: Es&) -> bool {
    if h_scope(es, HT_TR, 3) < 0 { return false; }
    h_clear_to(es, HT_TR, -1, -1);
    h_pop(es);
    es.h.mode = IM_TBODY;
    return true;
}
fn h_table_start(es: Es&, name: i64, c: i64) -> bool {
    if c == HT_CAPTION { h_clear_to(es, HT_TABLE, -1, -1); es.hp_fmt.push(-1); h_insert(es, name); es.h.mode = IM_CAPTION; return false; }
    if c == HT_COLGROUP { h_clear_to(es, HT_TABLE, -1, -1); h_insert(es, name); es.h.mode = IM_COLGROUP; return false; }
    if c == HT_COL { return h_keep(es, atom(es, "colgroup"), IM_COLGROUP, HT_TABLE); }
    if c == HT_TBODY || c == HT_TFOOT || c == HT_THEAD { h_clear_to(es, HT_TABLE, -1, -1); h_insert(es, name); es.h.mode = IM_TBODY; return false; }
    if c == HT_TD || c == HT_TH || c == HT_TR { return h_keep(es, A_TBODY, IM_TBODY, HT_TABLE); }
    if c == HT_TABLE {
        if h_scope(es, HT_TABLE, 3) < 0 { return false; }
        h_pop_until(es, HT_TABLE);
        h_reset_mode(es);
        return true;
    }
    if c == HT_STYLE || c == HT_SCRIPT || c == HT_TEMPLATE { h_head_start(es, name, c); return false; }
    if c == HT_INPUT {
        let t = h_attr(es, A_TYPE);
        if t >= 0 && str_is_nocase(es, t, "hidden") { h_void(es, name); return false; }
    }
    if c == HT_FORM {
        let tpl = h_in_template(es);
        if es.h.form >= 0 && !tpl { return false; }
        let f = h_insert(es, name);
        if !tpl { es.h.form = f; }
        h_pop(es);
        return false;
    }
    es.h.foster = true;
    h_body_start(es, name, c);
    es.h.foster = false;
    return false;
}
fn h_body_start(es: Es&, name: i64, c: i64) {
    if c == HT_HTML { h_html_again(es); return; }
    if tag_has(c, TB_HEADY) { h_head_start(es, name, c); return; }
    if c == HT_BODY {
        if h_len(es) < 2 || node_code(es, es.hp_stack[es.h.base + 1]) != HT_BODY || h_has_template(es) { return; }
        es.h.frameset_ok = false;
        h_merge(es, es.hp_stack[es.h.base + 1]);
        return;
    }
    if c == HT_FRAMESET {
        if h_len(es) < 2 || node_code(es, es.hp_stack[es.h.base + 1]) != HT_BODY || !es.h.frameset_ok { return; }
        node_detach(es, es.hp_stack[es.h.base + 1]);
        es.hp_stack.resize(es.h.base + 1);
        h_insert(es, name);
        es.h.mode = IM_FRAMESET;
        return;
    }
    if tag_has(c, TB_CLOSEP) { h_close_p(es); h_insert(es, name); return; }
    if tag_has(c, TB_HEADING) {
        h_close_p(es);
        if tag_has(h_top_code(es), TB_HEADING) { h_pop(es); }
        h_insert(es, name);
        return;
    }
    match c {
        HT_PRE, HT_LISTING => { h_close_p(es); h_insert(es, name); es.h.skip_nl = true; es.h.frameset_ok = false; return; },
        HT_FORM => {
            let tpl = h_in_template(es);
            if es.h.form >= 0 && !tpl { return; }
            h_close_p(es);
            let f = h_insert(es, name);
            if !tpl { es.h.form = f; }
            return;
        },
        HT_LI, HT_DD, HT_DT => {
            es.h.frameset_ok = false;
            var i = es.hp_stack.len - 1;
            while i >= es.h.base {
                let k = node_code(es, es.hp_stack[i]);
                if (c == HT_LI && k == HT_LI) || (c != HT_LI && (k == HT_DD || k == HT_DT)) {
                    h_implied(es, k);
                    h_pop_until(es, k);
                    break;
                }
                if h_special(es, es.hp_stack[i]) && k != HT_ADDRESS && k != HT_DIV && k != HT_P { break; }
                i -= 1;
            }
            h_close_p(es);
            h_insert(es, name);
            return;
        },
        HT_PLAINTEXT => { h_close_p(es); h_insert(es, name); es.h.raw = RAW_PLAIN; return; },
        HT_BUTTON => {
            if h_scope(es, HT_BUTTON, 0) >= 0 { h_implied(es, 0); h_pop_until(es, HT_BUTTON); }
            h_reconstruct(es);
            h_insert(es, name);
            es.h.frameset_ok = false;
            return;
        },
        HT_A => {
            let at = h_fmt_tag(es, HT_A);
            if at >= 0 {
                let old = es.hp_fmt[at];
                h_adoption(es, name, c);
                let f = h_fmt_find(es, old);
                if f >= 0 { h_fmt_remove(es, f); }
                let k = h_on_stack(es, old);
                if k >= 0 { h_unstack(es, k); }
            }
            h_reconstruct(es);
            let n = h_insert(es, name);
            h_fmt_push(es, n);
            return;
        },
        HT_NOBR => {
            h_reconstruct(es);
            if h_scope(es, HT_NOBR, 0) >= 0 { h_adoption(es, name, c); h_reconstruct(es); }
            let n = h_insert(es, name);
            h_fmt_push(es, n);
            return;
        },
        HT_APPLET, HT_MARQUEE, HT_OBJECT => { h_reconstruct(es); h_insert(es, name); es.hp_fmt.push(-1); es.h.frameset_ok = false; return; },
        HT_TABLE => {
            if !es.h.quirks { h_close_p(es); }
            h_insert(es, name);
            es.h.frameset_ok = false;
            es.h.mode = IM_TABLE;
            return;
        },
        HT_AREA, HT_BR, HT_EMBED, HT_IMG, HT_KEYGEN, HT_WBR => { h_reconstruct(es); h_void(es, name); es.h.frameset_ok = false; return; },
        HT_INPUT => {
            if h_scope(es, HT_SELECT, 0) >= 0 { h_pop_until(es, HT_SELECT); }
            else if es.h.frag && es.h.ctx == A_SELECT && es.h.ctx_ns == 0 { return; }
            h_reconstruct(es);
            h_void(es, name);
            let t = h_attr(es, A_TYPE);
            if t < 0 || !str_is_nocase(es, t, "hidden") { es.h.frameset_ok = false; }
            return;
        },
        HT_PARAM, HT_SOURCE, HT_TRACK => { h_void(es, name); return; },
        HT_HR => {
            h_close_p(es);
            if h_scope(es, HT_SELECT, 0) >= 0 { h_implied(es, 0); }
            h_void(es, name);
            es.h.frameset_ok = false;
            return;
        },
        HT_IMAGE => { h_body_start_img(es); return; },
        HT_TEXTAREA => {
            h_raw(es, name, RAW_RCDATA);
            es.h.skip_nl = true;
            es.h.frameset_ok = false;
            return;
        },
        HT_XMP => { h_close_p(es); h_reconstruct(es); es.h.frameset_ok = false; h_raw(es, name, RAW_TEXT); return; },
        HT_IFRAME => { es.h.frameset_ok = false; h_raw(es, name, RAW_TEXT); return; },
        HT_NOEMBED => { h_raw(es, name, RAW_TEXT); return; },
        HT_NOSCRIPT => {
            if es.h.scripting { h_raw(es, name, RAW_TEXT); return; }
            h_reconstruct(es);
            h_insert(es, name);
            return;
        },
        HT_SELECT => {
            if h_scope(es, HT_SELECT, 0) >= 0 { h_pop_until(es, HT_SELECT); return; }
            if es.h.frag && es.h.ctx == A_SELECT && es.h.ctx_ns == 0 { return; }
            h_reconstruct(es);
            h_insert(es, name);
            es.h.frameset_ok = false;
            return;
        },
        HT_OPTION => {
            if h_scope(es, HT_SELECT, 0) >= 0 { h_implied(es, HT_OPTGROUP); }
            else if h_top_code(es) == HT_OPTION { h_pop(es); }
            h_reconstruct(es);
            h_insert(es, name);
            return;
        },
        HT_OPTGROUP => {
            if h_scope(es, HT_SELECT, 0) >= 0 { h_implied(es, 0); }
            else if h_top_code(es) == HT_OPTION { h_pop(es); }
            h_reconstruct(es);
            h_insert(es, name);
            return;
        },
        HT_RB, HT_RTC => { if h_scope(es, HT_RUBY, 0) >= 0 { h_implied(es, 0); } h_insert(es, name); return; },
        HT_RP, HT_RT => { if h_scope(es, HT_RUBY, 0) >= 0 { h_implied(es, HT_RTC); } h_insert(es, name); return; },
        HT_MATH => { h_reconstruct(es); h_foreign_el(es, name, 2); return; },
        HT_SVG => { h_reconstruct(es); h_foreign_el(es, name, 1); return; },
        HT_CAPTION, HT_COL, HT_COLGROUP, HT_FRAME, HT_HEAD, HT_TBODY, HT_TD, HT_TFOOT, HT_TH, HT_THEAD, HT_TR => { return; },
        _ => {},
    }
    h_reconstruct(es);
    let n = h_insert(es, name);
    if tag_has(c, TB_FMT) { h_fmt_push(es, n); }
}
fn h_body_start_img(es: Es&) { h_reconstruct(es); h_void(es, A_IMG); es.h.frameset_ok = false; }

fn h_end(es: Es&, name: i64) {
    let c = tag_code(es, name);
    if h_foreign(es, 2, c) { if !h_foreign_end(es, name, c) { return; } }
    loop { if !h_end_in(es, es.h.mode, name, c) { return; } }
}
fn h_end_in(es: Es&, m: i64, name: i64, c: i64) -> bool {
    match m {
        IM_INITIAL => { h_no_doctype(es); es.h.mode = IM_BEFORE_HTML; return true; },
        IM_BEFORE_HTML => {
            if c == HT_HEAD || c == HT_BODY || c == HT_HTML || c == HT_BR { return h_before_html(es); }
            return false;
        },
        IM_BEFORE_HEAD => {
            if c == HT_HEAD || c == HT_BODY || c == HT_HTML || c == HT_BR { return h_keep_attrs_head(es); }
            return false;
        },
        IM_HEAD => {
            if c == HT_HEAD { h_pop(es); es.h.mode = IM_AFTER_HEAD; return false; }
            if c == HT_BODY || c == HT_HTML || c == HT_BR { h_pop(es); es.h.mode = IM_AFTER_HEAD; return true; }
            if c == HT_TEMPLATE { h_template_end(es); }
            return false;
        },
        IM_AFTER_HEAD => {
            if c == HT_TEMPLATE { h_template_end(es); return false; }
            if c == HT_BODY || c == HT_HTML || c == HT_BR { return h_keep_attrs_body(es); }
            return false;
        },
        IM_BODY => { return h_body_end(es, name, c); },
        IM_TEXT => {
            let t = h_top(es);
            h_pop(es);
            es.h.mode = es.h.omode;
            // The open parent may have been adopted by another document.
            // Still prepare connected scripts there so moving them back
            // cannot turn them into newly inserted dynamic scripts.
            if c == HT_SCRIPT && !es.h.frag && node_connected(es, t) { es.h.script = t; }
            return false;
        },
        IM_TABLE => { return h_table_end(es, name, c); },
        IM_CAPTION => {
            if c == HT_CAPTION { h_end_caption(es); return false; }
            if c == HT_TABLE { return h_end_caption(es); }
            if c == HT_BODY || c == HT_COL || c == HT_COLGROUP || c == HT_HTML || c == HT_TBODY || c == HT_TD || c == HT_TFOOT || c == HT_TH || c == HT_THEAD || c == HT_TR { return false; }
            return h_body_end(es, name, c);
        },
        IM_COLGROUP => {
            if c == HT_COLGROUP { h_end_colgroup(es); return false; }
            if c == HT_COL { return false; }
            if c == HT_TEMPLATE { h_template_end(es); return false; }
            return h_end_colgroup(es);
        },
        IM_TBODY => {
            if c == HT_TBODY || c == HT_TFOOT || c == HT_THEAD {
                if h_scope(es, c, 3) < 0 { return false; }
                h_end_section(es);
                return false;
            }
            if c == HT_TABLE { return h_end_section(es); }
            if c == HT_BODY || c == HT_CAPTION || c == HT_COL || c == HT_COLGROUP || c == HT_HTML || c == HT_TD || c == HT_TH || c == HT_TR { return false; }
            return h_table_end(es, name, c);
        },
        IM_ROW => {
            if c == HT_TR { h_end_row(es); return false; }
            if c == HT_TABLE { return h_end_row(es); }
            if c == HT_TBODY || c == HT_TFOOT || c == HT_THEAD {
                if h_scope(es, c, 3) < 0 { return false; }
                return h_end_row(es);
            }
            if c == HT_BODY || c == HT_CAPTION || c == HT_COL || c == HT_COLGROUP || c == HT_HTML || c == HT_TD || c == HT_TH { return false; }
            return h_table_end(es, name, c);
        },
        IM_CELL => {
            if c == HT_TD || c == HT_TH {
                if h_scope(es, c, 3) < 0 { return false; }
                h_implied(es, 0);
                h_pop_until(es, c);
                h_fmt_clear(es);
                es.h.mode = IM_ROW;
                return false;
            }
            if c == HT_BODY || c == HT_CAPTION || c == HT_COL || c == HT_COLGROUP || c == HT_HTML { return false; }
            if c == HT_TABLE || c == HT_TBODY || c == HT_TFOOT || c == HT_THEAD || c == HT_TR {
                if h_scope(es, c, 3) < 0 { return false; }
                h_close_cell(es);
                return true;
            }
            return h_body_end(es, name, c);
        },
        IM_TEMPLATE => { if c == HT_TEMPLATE { h_template_end(es); } return false; },
        IM_AFTER_BODY => {
            if c == HT_HTML { if !es.h.frag { es.h.mode = IM_AFTER_AFTER_BODY; } return false; }
            es.h.mode = IM_BODY;
            return true;
        },
        IM_FRAMESET => {
            if c == HT_FRAMESET && h_len(es) > 1 {
                h_pop(es);
                if !es.h.frag && h_top_code(es) != HT_FRAMESET { es.h.mode = IM_AFTER_FRAMESET; }
            }
            return false;
        },
        IM_AFTER_FRAMESET => { if c == HT_HTML { es.h.mode = IM_AFTER_AFTER_FRAMESET; } return false; },
        IM_AFTER_AFTER_BODY => { es.h.mode = IM_BODY; return true; },
        _ => { return false; },
    }
    return false;
}
fn h_table_end(es: Es&, name: i64, c: i64) -> bool {
    if c == HT_TABLE {
        if h_scope(es, HT_TABLE, 3) < 0 { return false; }
        h_pop_until(es, HT_TABLE);
        h_reset_mode(es);
        return false;
    }
    if c == HT_BODY || c == HT_CAPTION || c == HT_COL || c == HT_COLGROUP || c == HT_HTML || c == HT_TBODY || c == HT_TD || c == HT_TFOOT || c == HT_TH || c == HT_THEAD || c == HT_TR { return false; }
    if c == HT_TEMPLATE { h_template_end(es); return false; }
    es.h.foster = true;
    h_body_end(es, name, c);
    es.h.foster = false;
    return false;
}
fn h_body_end(es: Es&, name: i64, c: i64) -> bool {
    if c == HT_TEMPLATE { h_template_end(es); return false; }
    if c == HT_BODY || c == HT_HTML {
        if h_scope(es, HT_BODY, 0) < 0 { return false; }
        es.h.mode = IM_AFTER_BODY;
        return c == HT_HTML;
    }
    if tag_has(c, TB_ENDBLOCK) {
        if h_top_code(es) == c { h_pop(es); return false; }
        if h_scope(es, c, 0) < 0 { return false; }
        h_implied(es, 0);
        h_pop_until(es, c);
        return false;
    }
    if c == HT_FORM {
        if !h_in_template(es) {
            let f = es.h.form;
            es.h.form = -1;
            if f < 0 { return false; }
            let at = h_on_stack(es, f);
            if at < 0 || h_scope_node(es, at) < 0 { return false; }
            h_implied(es, 0);
            let k = h_on_stack(es, f);
            if k >= 0 { h_unstack(es, k); }
            return false;
        }
        if h_scope(es, HT_FORM, 0) < 0 { return false; }
        h_implied(es, 0);
        h_pop_until(es, HT_FORM);
        return false;
    }
    if c == HT_P {
        if h_scope(es, HT_P, 2) < 0 { h_implied_el(es, A_P); }
        h_close_p(es);
        return false;
    }
    if c == HT_LI {
        if h_scope(es, HT_LI, 1) < 0 { return false; }
        h_implied(es, HT_LI);
        h_pop_until(es, HT_LI);
        return false;
    }
    if c == HT_DD || c == HT_DT {
        if h_scope(es, c, 0) < 0 { return false; }
        h_implied(es, c);
        h_pop_until(es, c);
        return false;
    }
    if tag_has(c, TB_HEADING) {
        var found = false;
        for k in HT_H1..HT_H6 + 1 { if h_scope(es, k, 0) >= 0 { found = true; } }
        if !found { return false; }
        h_implied(es, 0);
        while h_len(es) > 1 {
            let k = h_top_code(es);
            h_pop(es);
            if tag_has(k, TB_HEADING) { break; }
        }
        return false;
    }
    if tag_has(c, TB_FMT) { h_adoption(es, name, c); return false; }
    if c == HT_APPLET || c == HT_MARQUEE || c == HT_OBJECT {
        if h_scope(es, c, 0) < 0 { return false; }
        h_implied(es, 0);
        h_pop_until(es, c);
        h_fmt_clear(es);
        return false;
    }
    if c == HT_BR { es.hp_an.clear(); es.hp_av.clear(); h_body_start(es, A_BR, HT_BR); return false; }
    h_any_end(es, name);
    return false;
}

// The pending text, es.hp_vb.
fn h_table_text(es: const Es&) -> bool {
    let m = es.h.mode;
    if m != IM_TABLE && m != IM_TBODY && m != IM_ROW { return false; }
    return tag_has(h_top_code(es), TB_TABLEY) && !h_foreign(es, 1, 0);
}
fn h_chars(es: Es&) {
    var at: i64 = 0;
    let end = es.hp_vb.len;
    if h_foreign(es, 1, 0) {
        for i in end {
            if es.hp_vb[i] == 0 { es.hp_vb[i] = 0xFFFD; }
            else if !is_html_ws(es.hp_vb[i]) { es.h.frameset_ok = false; }
        }
        h_text(es, 0, end);
        return;
    }
    while at < end {
        let m = es.h.mode;
        var w = at;
        while w < end && is_html_ws(es.hp_vb[w]) { w += 1; }
        match m {
            IM_INITIAL, IM_BEFORE_HTML, IM_BEFORE_HEAD => {
                at = w;
                if at >= end { return; }
                if m == IM_INITIAL { h_no_doctype(es); es.h.mode = IM_BEFORE_HTML; }
                else if m == IM_BEFORE_HTML { h_before_html(es); }
                else { h_keep_attrs_head(es); }
            },
            IM_HEAD => { h_text(es, at, w); at = w; if at < end { h_pop(es); es.h.mode = IM_AFTER_HEAD; } },
            IM_AFTER_HEAD => { h_text(es, at, w); at = w; if at < end { h_keep_attrs_body(es); } },
            IM_TEXT => { h_text(es, at, end); return; },
            IM_TABLE, IM_TBODY, IM_ROW => {
                let k = h_top_code(es);
                if !tag_has(k, TB_TABLEY) && k != HT_TEMPLATE { h_body_chars(es, at); return; }
                if w == end { h_text(es, at, end); return; }
                es.h.foster = true;
                h_body_chars(es, at);
                es.h.foster = false;
                return;
            },
            IM_COLGROUP => {
                h_text(es, at, w);
                at = w;
                if at < end && !h_end_colgroup(es) { return; }
            },
            IM_AFTER_BODY, IM_AFTER_AFTER_BODY => {
                if w < end { es.h.mode = IM_BODY; }
                h_body_chars(es, at);
                return;
            },
            IM_FRAMESET, IM_AFTER_FRAMESET, IM_AFTER_AFTER_FRAMESET => {
                var k: i64 = at;
                for i in at..end { if is_html_ws(es.hp_vb[i]) { es.hp_vb[k] = es.hp_vb[i]; k += 1; } }
                h_text(es, at, k);
                return;
            },
            _ => { h_body_chars(es, at); return; },
        }
    }
}
fn h_body_chars(es: Es&, from: i64) {
    var k = from;
    for i in from..es.hp_vb.len {
        let c = es.hp_vb[i] as i64;
        if c == 0 { continue; }
        if !is_html_ws(c) { es.h.frameset_ok = false; }
        es.hp_vb[k] = es.hp_vb[i];
        k += 1;
    }
    if k == from { return; }
    h_reconstruct(es);
    h_text(es, from, k);
}
fn h_eof(es: Es&) {
    loop {
        match es.h.mode {
            IM_INITIAL => { h_no_doctype(es); es.h.mode = IM_BEFORE_HTML; },
            IM_BEFORE_HTML => { h_before_html(es); },
            IM_BEFORE_HEAD => { h_keep_attrs_head(es); },
            IM_HEAD => { h_pop(es); es.h.mode = IM_AFTER_HEAD; },
            IM_AFTER_HEAD => { h_keep_attrs_body(es); },
            IM_TEXT => {
                let t = h_top(es);
                if t >= 0 && node_code(es, t) == HT_SCRIPT { es.nodes[t].state = es.nodes[t].state | (NS_SCRIPT_DONE as u16); }
                h_pop(es);
                es.h.mode = es.h.omode;
            },
            _ => {
                if es.hp_tmodes.len <= es.h.tbase || !h_has_template(es) { break; }
                h_pop_until(es, HT_TEMPLATE);
                h_fmt_clear(es);
                es.hp_tmodes.resize(es.hp_tmodes.len - 1);
                h_reset_mode(es);
            },
        }
    }
}
// Comments and processing instructions have the same insertion rules.
// Insertion itself may allocate a template contents fragment, so the
// newest node after h_put is not necessarily the token we just read.
fn h_insert_misc(es: Es&, n: i64, data: i64) {
    es.nodes[n].data = data as i32;
    let m = es.h.mode;
    if m == IM_INITIAL || m == IM_BEFORE_HTML || m == IM_AFTER_AFTER_BODY || m == IM_AFTER_AFTER_FRAMESET { node_append(es, es.h.root, n); return; }
    if m == IM_AFTER_BODY { node_append(es, es.hp_stack[es.h.base], n); return; }
    h_put(es, n);
}
fn h_comment(es: Es&, data: i64) {
    let n = node_new(es, NK_COMMENT, atom(es, "#comment"));
    h_insert_misc(es, n, data);
}
fn h_no_doctype(es: Es&) { if !es.h.frag && !es.h.srcdoc { es.h.quirks = true; if es.h.root == es.doc { es.doc_quirks = true; } } }
fn h_doctype(es: Es&, name: i64, pub: i64, sys: i64, force: bool) {
    if es.h.mode != IM_INITIAL { return; }
    let n = node_new(es, NK_DOCTYPE, name);
    es.nodes[n].data = pub as i32;
    nd_set_value(es, n, sys);
    node_append(es, es.h.root, n);
    es.h.mode = IM_BEFORE_HTML;
    if es.h.srcdoc { return; }
    var quirks = force || !str_eq_ascii(es, name, "html");
    if pub >= 0 {
        if str_is_nocase(es, pub, "-//W3O//DTD W3 HTML Strict 3.0//EN//") || str_is_nocase(es, pub, "-/W3C/DTD HTML 4.0 Transitional/EN") || str_is_nocase(es, pub, "HTML") { quirks = true; }
        var at: i64 = 0;
        for i in QUIRKY_DOCTYPES.len {
            if QUIRKY_DOCTYPES[i] == '|' {
                if str_starts_nocase(es, pub, QUIRKY_DOCTYPES[at..i]) { quirks = true; }
                at = i + 1;
            }
        }
        if sys < 0 && (str_starts_nocase(es, pub, "-//W3C//DTD HTML 4.01 Frameset//") || str_starts_nocase(es, pub, "-//W3C//DTD HTML 4.01 Transitional//")) { quirks = true; }
    }
    if sys >= 0 && str_is_nocase(es, sys, "http://www.ibm.com/data/dtd/v11/ibmxhtml1-transitional.dtd") { quirks = true; }
    es.h.quirks = quirks;
    if es.h.root == es.doc {
        es.doc_quirks = quirks;
        es.doc_limited = !quirks && pub >= 0 && (str_starts_nocase(es, pub, "-//W3C//DTD XHTML 1.0 Frameset//") || str_starts_nocase(es, pub, "-//W3C//DTD XHTML 1.0 Transitional//") || str_starts_nocase(es, pub, "-//W3C//DTD HTML 4.01 Frameset//") || str_starts_nocase(es, pub, "-//W3C//DTD HTML 4.01 Transitional//"));
    }
}
const QUIRKY_DOCTYPES: const u8[:] = "+//Silmaril//dtd html Pro v0r11 19970101//|-//AS//DTD HTML 3.0 asWedit + extensions//|-//AdvaSoft Ltd//DTD HTML 3.0 asWedit + extensions//|-//IETF//DTD HTML 2.0 Level 1//|-//IETF//DTD HTML 2.0 Level 2//|-//IETF//DTD HTML 2.0 Strict Level 1//|-//IETF//DTD HTML 2.0 Strict Level 2//|-//IETF//DTD HTML 2.0 Strict//|-//IETF//DTD HTML 2.0//|-//IETF//DTD HTML 2.1E//|-//IETF//DTD HTML 3.0//|-//IETF//DTD HTML 3.2 Final//|-//IETF//DTD HTML 3.2//|-//IETF//DTD HTML 3//|-//IETF//DTD HTML Level 0//|-//IETF//DTD HTML Level 1//|-//IETF//DTD HTML Level 2//|-//IETF//DTD HTML Level 3//|-//IETF//DTD HTML Strict Level 0//|-//IETF//DTD HTML Strict Level 1//|-//IETF//DTD HTML Strict Level 2//|-//IETF//DTD HTML Strict Level 3//|-//IETF//DTD HTML Strict//|-//IETF//DTD HTML//|-//Metrius//DTD Metrius Presentational//|-//Microsoft//DTD Internet Explorer 2.0 HTML Strict//|-//Microsoft//DTD Internet Explorer 2.0 HTML//|-//Microsoft//DTD Internet Explorer 2.0 Tables//|-//Microsoft//DTD Internet Explorer 3.0 HTML Strict//|-//Microsoft//DTD Internet Explorer 3.0 HTML//|-//Microsoft//DTD Internet Explorer 3.0 Tables//|-//Netscape Comm. Corp.//DTD HTML//|-//Netscape Comm. Corp.//DTD Strict HTML//|-//O'Reilly and Associates//DTD HTML 2.0//|-//O'Reilly and Associates//DTD HTML Extended 1.0//|-//O'Reilly and Associates//DTD HTML Extended Relaxed 1.0//|-//SQ//DTD HTML 2.0 HoTMetaL + extensions//|-//SoftQuad Software//DTD HoTMetaL PRO 6.0::19990601::extensions to HTML 4.0//|-//SoftQuad//DTD HoTMetaL PRO 4.0::19971010::extensions to HTML 4.0//|-//Spyglass//DTD HTML 2.0 Extended//|-//Sun Microsystems Corp.//DTD HotJava HTML//|-//Sun Microsystems Corp.//DTD HotJava Strict HTML//|-//W3C//DTD HTML 3 1995-03-24//|-//W3C//DTD HTML 3.2 Draft//|-//W3C//DTD HTML 3.2 Final//|-//W3C//DTD HTML 3.2//|-//W3C//DTD HTML 3.2S Draft//|-//W3C//DTD HTML 4.0 Frameset//|-//W3C//DTD HTML 4.0 Transitional//|-//W3C//DTD HTML Experimental 19960712//|-//W3C//DTD HTML Experimental 970421//|-//W3C//DTD W3 HTML//|-//W3O//DTD W3 HTML 3.0//|-//WebTechs//DTD Mozilla HTML 2.0//|-//WebTechs//DTD Mozilla HTML//|";

// --------------------------------------------------------------- tokenizer
// Reads the tag at es.h.pos (at its name) into hp_an and hp_av. Returns its
// name, or -1 when the source ends inside it.
fn h_tag(es: Es&) -> i64 {
    es.hp_an.clear();
    es.hp_av.clear();
    es.h.selfclose = false;
    let end = es.h.end;
    var p = es.h.pos;
    let n0 = p;
    var nclean = true;
    while p < end {
        let c = es.units[p] as i64;
        if is_html_ws(c) || c == '>' || c == '/' { break; }
        if c == 0 || (c >= 'A' && c <= 'Z') { nclean = false; break; }
        p += 1;
    }
    var name: i64 = 0;
    if nclean {
        name = atom_units(es, es.units[n0..p]);
    } else {
        es.hp_nb.clear();
        for k in n0..p { es.hp_nb.push(es.units[k]); }
        while p < end {
            let c = es.units[p] as i64;
            if is_html_ws(c) || c == '>' || c == '/' { break; }
            if c == 0 { es.hp_nb.push(0xFFFD); } else { es.hp_nb.push(ascii_lower(c) as u16); }
            p += 1;
        }
        name = atom_units(es, es.hp_nb[..]);
    }
    loop {
        while p < end && (is_html_ws(es.units[p]) || es.units[p] == '/') {
            es.h.selfclose = es.units[p] == '/' && p + 1 < end && es.units[p + 1] == '>';
            p += 1;
        }
        if p >= end { es.h.pos = p; return -1; }
        if es.units[p] == '>' { es.h.pos = p + 1; return name; }
        let first = p;
        var aclean = true;
        while p < end {
            let d = es.units[p] as i64;
            if is_html_ws(d) || d == '>' || d == '/' || (d == '=' && p > first) { break; }
            if d == 0 || (d >= 'A' && d <= 'Z') { aclean = false; break; }
            p += 1;
        }
        var an: i64 = 0;
        if aclean {
            an = atom_units(es, es.units[first..p]);
        } else {
            es.hp_nb.clear();
            for k in first..p { es.hp_nb.push(es.units[k]); }
            while p < end {
                let d = es.units[p] as i64;
                if is_html_ws(d) || d == '>' || d == '/' || (d == '=' && p > first) { break; }
                if d == 0 { es.hp_nb.push(0xFFFD); } else { es.hp_nb.push(ascii_lower(d) as u16); }
                p += 1;
            }
            an = atom_units(es, es.hp_nb[..]);
        }
        while p < end && is_html_ws(es.units[p]) { p += 1; }
        var direct_val = false;
        var v0: i64 = 0;
        var v1: i64 = 0;
        if p < end && es.units[p] == '=' {
            p += 1;
            while p < end && is_html_ws(es.units[p]) { p += 1; }
            if p < end && (es.units[p] == '"' || es.units[p] == '\'') {
                let q = es.units[p];
                p += 1;
                v0 = p;
                while p < end && es.units[p] != q && es.units[p] != '&' && es.units[p] != 0 { p += 1; }
                if p < end && es.units[p] == q {
                    v1 = p;
                    direct_val = true;
                    p += 1;
                } else {
                    es.hp_vb.clear();
                    for k in v0..p { es.hp_vb.push(es.units[k]); }
                    while p < end && es.units[p] != q { p = h_value_unit(es, p, end); }
                    if p < end { p += 1; } else { es.h.pos = p; return -1; }
                }
            } else {
                es.hp_vb.clear();
                while p < end && !is_html_ws(es.units[p]) && es.units[p] != '>' { p = h_value_unit(es, p, end); }
            }
        } else {
            direct_val = true;
        }
        var dup = false;
        for i in es.hp_an.len { if es.hp_an[i] == an { dup = true; } }
        if dup { continue; }
        var val: i64 = 0;
        if direct_val {
            val = if an == A_CLASS { traced_atom(es, es.units[v0..v1]) } else { atom_units(es, es.units[v0..v1]) };
        } else {
            val = if an == A_CLASS { traced_atom(es, es.hp_vb[..]) } else { atom_units(es, es.hp_vb[..]) };
        }
        es.hp_an.push(an);
        es.hp_av.push(val);
    }
    return name;
}
fn h_value_unit(es: Es&, p: i64, end: i64) -> i64 {
    let c = es.units[p];
    if c == '&' { return html_entity(es, p, end, true); }
    if c == 0 { es.hp_vb.push(0xFFFD); } else { es.hp_vb.push(c); }
    return p + 1;
}
// Is the raw element's name at p, as a whole word?
fn h_word(es: const Es&, p: i64, name: i64) -> bool {
    let s = es.strs[name];
    if p + s.len >= es.h.end { return false; }
    for j in s.len { if ascii_lower(es.units[p + j] as i64) != es.units[s.start + j] as i64 { return false; } }
    let c = es.units[p + s.len] as i64;
    return is_html_ws(c) || c == '>' || c == '/';
}
// Where a raw text element's end tag starts, or -1.
fn h_raw_end(es: const Es&) -> i64 {
    var p = es.h.pos;
    let end = es.h.end;
    if es.h.raw == RAW_PLAIN || es.h.raw_name < 0 { return -1; }
    var escaped: i64 = 0;
    while p < end {
        let c = es.units[p] as i64;
        if c == '<' {
            if escaped < 2 && p + 1 < end && es.units[p + 1] == '/' && h_word(es, p + 2, es.h.raw_name) { return p; }
            if es.h.raw == RAW_SCRIPT {
                if escaped == 0 && p + 3 < end && es.units[p + 1] == '!' && es.units[p + 2] == '-' && es.units[p + 3] == '-' {
                    escaped = 1;
                    p += 2; // the dashes may also end it
                    continue;
                }
                if escaped == 1 && h_word(es, p + 1, es.h.raw_name) { escaped = 2; }
                else if escaped == 2 && p + 1 < end && es.units[p + 1] == '/' && h_word(es, p + 2, es.h.raw_name) { escaped = 1; }
            }
        }
        if escaped > 0 && c == '-' && p + 2 < end && es.units[p + 1] == '-' {
            var q = p + 2;
            while q < end && es.units[q] == '-' { q += 1; }
            if q < end && es.units[q] == '>' { escaped = 0; p = q; }
        }
        p += 1;
    }
    return -1;
}
fn h_units_str(es: Es&, lo: i64, hi: i64) -> i64 {
    let start = es.units.len;
    for i in lo..hi { let c = es.units[i]; if c == 0 { es.units.push(0xFFFD); } else { es.units.push(c); } }
    return str_from_tail(es, start);
}
// Comments, doctypes, CDATA and bogus comments, at '<'. False when the source
// ends inside one.
fn h_markup(es: Es&) -> bool {
    let p = es.h.pos;
    let end = es.h.end;
    let d = es.units[p + 1] as i64;
    if d == '!' && p + 3 < end && es.units[p + 2] == '-' && es.units[p + 3] == '-' {
        let st = p + 4;
        var q = st;
        var after: i64 = -1;
        if st < end && es.units[st] == '>' { after = st + 1; }
        else if st + 1 < end && es.units[st] == '-' && es.units[st + 1] == '>' { after = st + 2; }
        else {
            while q < end {
                if es.units[q] == '-' && q + 1 < end && es.units[q + 1] == '-' {
                    if q + 2 < end && es.units[q + 2] == '>' { after = q + 3; break; }
                    if q + 3 < end && es.units[q + 2] == '!' && es.units[q + 3] == '>' { after = q + 4; break; }
                }
                q += 1;
            }
        }
        if after < 0 {
            if !es.h.final { return false; }
            // dashes at the end of the source are the start of "-->"
            q = end;
            if q - st >= 3 && es.units[q - 1] == '!' && es.units[q - 2] == '-' && es.units[q - 3] == '-' { q -= 3; }
            else if q - st >= 2 && es.units[q - 1] == '-' && es.units[q - 2] == '-' { q -= 2; }
            else if q - st >= 1 && es.units[q - 1] == '-' { q -= 1; }
            after = end;
        }
        let t = h_units_str(es, st, q);
        es.h.pos = after;
        h_comment(es, t);
        return true;
    }
    if d == '!' && h_ahead(es, p + 2, "doctype") { return h_doctype_tok(es); }
    if d == '!' && p + 8 < end && es.units[p + 2] == '[' && es.units[p + 3] == 'C' && es.units[p + 4] == 'D' && es.units[p + 5] == 'A' && es.units[p + 6] == 'T' && es.units[p + 7] == 'A' && es.units[p + 8] == '[' {
        var ns = es.h.ctx_ns;
        if !(es.h.frag && h_len(es) == 1) { ns = 0; if h_len(es) > 0 { ns = es.nodes[h_top(es)].ns; } }
        if ns != 0 {
            var q = p + 9;
            while q < end && !(es.units[q] == ']' && q + 2 < end && es.units[q + 1] == ']' && es.units[q + 2] == '>') { q += 1; }
            if q >= end && !es.h.final { return false; }
            es.hp_vb.clear();
            for i in p + 9..q { es.hp_vb.push(es.units[i]); }
            es.h.pos = min(q + 3, end);
            h_chars(es);
            return true;
        }
    }
    // a bogus comment
    var st = p + 2;
    if d == '?' { st = p + 1; }
    var q = st;
    while q < end && es.units[q] != '>' { q += 1; }
    if q >= end && !es.h.final { return false; }
    if d == '?' {
        // a processing instruction, if it starts like one
        if q == p + 2 && q >= end { es.h.pos = end; return true; }
        var k = p + 2;
        while k < q && (is_alpha_unit(es.units[k]) || es.units[k] == '_' || (k > p + 2 && (is_digit_unit(es.units[k]) || es.units[k] == '-'))) { k += 1; }
        let decl = k == p + 5 && h_ahead(es, p + 2, "xml") || k == p + 16 && h_ahead(es, p + 2, "xml-stylesheet");
        if !decl && k > p + 2 && (k == q || es.units[k] == '?' || is_html_ws(es.units[k])) {
            if q >= end { es.h.pos = end; return true; }
            es.hp_nb.clear();
            for i in p + 2..k { es.hp_nb.push(es.units[i]); }
            let target = atom_units(es, es.hp_nb[..]);
            var stop = q;
            if es.units[q - 1] == '?' && q - 1 >= k { stop = q - 1; }
            while k < stop && is_html_ws(es.units[k]) { k += 1; }
            let text = h_units_str(es, k, stop);
            es.h.pos = q + 1;
            let pi = node_new(es, 7, target);
            h_insert_misc(es, pi, text);
            return true;
        }
    }
    let t = h_units_str(es, st, q);
    es.h.pos = min(q + 1, end);
    h_comment(es, t);
    return true;
}
fn h_ahead(es: const Es&, p: i64, w: const u8[:]) -> bool {
    if p + w.len > es.h.end { return false; }
    for i in w.len { if ascii_lower(es.units[p + i] as i64) != w[i] as i64 { return false; } }
    return true;
}
fn h_doctype_tok(es: Es&) -> bool {
    let end = es.h.end;
    var p = es.h.pos + 9;
    var close = p;
    while close < end && es.units[close] != '>' { close += 1; }
    if close >= end && !es.h.final { return false; }
    var force = close >= end;
    es.h.pos = min(close + 1, end);
    while p < close && is_html_ws(es.units[p]) { p += 1; }
    es.hp_nb.clear();
    while p < close && !is_html_ws(es.units[p]) {
        if es.units[p] == 0 { es.hp_nb.push(0xFFFD); } else { es.hp_nb.push(ascii_lower(es.units[p] as i64) as u16); }
        p += 1;
    }
    if es.hp_nb.len == 0 { force = true; }
    let name = atom_units(es, es.hp_nb[..]);
    while p < close && is_html_ws(es.units[p]) { p += 1; }
    var pub: i64 = -1;
    var sys: i64 = -1;
    var system = h_ahead(es, p, "system");
    if h_ahead(es, p, "public") {
        p += 6;
        while p < close && is_html_ws(es.units[p]) { p += 1; }
        if p < close && (es.units[p] == '"' || es.units[p] == '\'') {
            let q = es.units[p];
            let st = p + 1;
            p = st;
            while p < close && es.units[p] != q { p += 1; }
            if p >= close { force = true; }
            pub = h_units_str(es, st, p);
            p += 1;
            system = true;
        } else { force = true; }
    } else if system { p += 6; }
    else if p < close { force = true; }
    if system {
        while p < close && is_html_ws(es.units[p]) { p += 1; }
        if p < close && (es.units[p] == '"' || es.units[p] == '\'') {
            let q = es.units[p];
            let st = p + 1;
            p = st;
            while p < close && es.units[p] != q { p += 1; }
            if p >= close { force = true; }
            sys = h_units_str(es, st, p);
        } else if pub < 0 || p < close { force = true; }
    }
    h_doctype(es, name, pub, sys, force);
    return true;
}
// A newline right after <pre> or <textarea> does not count.
fn h_drop_nl(es: Es&) {
    if !es.h.skip_nl || es.hp_vb.len == 0 { return; }
    es.h.skip_nl = false;
    if es.hp_vb[0] != 10 { return; }
    for i in 1..es.hp_vb.len { es.hp_vb[i - 1] = es.hp_vb[i]; }
    es.hp_vb.resize(es.hp_vb.len - 1);
}
// Parse es.h.pos..end. Yield scripts or custom element work. Return -1 when
// the source is used up (all but an unfinished token, unless it is final).
// Pause before a defined start tag, then again after its insertion.
// A constructor can parse other HTML, so the pending token is read from
// the source again on resume instead of keeping shared tokenizer buffers.
const HP_CONSTRUCT: i64 = -2;
const HP_INSERTED: i64 = -3;
fn h_defined(es: Es&, name: i64) -> bool {
    let c = tag_code(es, name);
    if h_foreign(es, 0, c) || es.hp_tmodes.len > es.h.tbase { return false; }
    let base = realm_now(es) << 40;
    if c == 0 && has_dash(es, name) { return es.protos.contains(name + base); }
    let is_name = h_attr(es, es.hp_is);
    if is_name < 0 || !has_dash(es, is_name) { return false; }
    let key = intern(es, is_name);
    return es.protos.contains(key + base);
}
// A <selectedcontent> shows a copy of the option that is selected. That is
// made when the option starts and when it is complete, before what follows.
fn h_option_step(es: Es&, name: i64, starts: bool) -> bool {
    var any = false;
    while es.hp_options.len > 0 {
        let o = es.hp_options[es.hp_options.len - 1];
        if h_on_stack(es, o) >= 0 { break; }
        es.hp_seen.push(o);
        es.hp_options.resize(es.hp_options.len - 1);
        any = true;
    }
    if !starts || h_len(es) == 0 { return any; }
    let t = h_top(es);
    if es.nodes[t].ns != 0 || es.nodes[t].name != name { return any; }
    if name == A_OPTION { es.hp_options.push(t); }
    else if name != A_SELECTEDCONTENT { return any; }
    es.hp_seen.push(t);
    return true;
}
// Will this end tag, of a formatting element, close the open option and take
// from it what it has? Then the copy is made first.
fn h_option_leaves(es: Es&, name: i64) -> bool {
    if es.hp_options.len == 0 { return false; }
    let o = es.hp_options[es.hp_options.len - 1];
    let at = h_on_stack(es, o);
    if at < 0 { return false; }
    let fi = h_fmt_tag(es, tag_code(es, name));
    if fi < 0 || node_code(es, es.hp_fmt[fi]) != tag_code(es, name) { return false; }
    let start = h_on_stack(es, es.hp_fmt[fi]);
    if start < 0 || start > at { return false; }
    var far = start + 1;
    while far < es.hp_stack.len && !h_special(es, es.hp_stack[far]) { far += 1; }
    if far <= at || far >= es.hp_stack.len { return false; }
    es.hp_options.resize(es.hp_options.len - 1);
    es.hp_seen.push(o);
    return true;
}
fn h_run(es: Es&) -> i64 {
    while es.h.pos < es.h.end {
        let p = es.h.pos;
        let end = es.h.end;
        if es.h.raw != RAW_NONE {
            let q = h_raw_end(es);
            if q < 0 && !es.h.final { return -1; }
            var stop = q;
            if q < 0 { stop = end; }
            es.hp_vb.clear();
            var i = p;
            while i < stop {
                let c = es.units[i];
                if c == '&' && es.h.raw == RAW_RCDATA { i = html_entity(es, i, stop, false); continue; }
                if c == 0 { es.hp_vb.push(0xFFFD); } else { es.hp_vb.push(c); }
                i += 1;
            }
            h_drop_nl(es);
            if es.hp_vb.len > 0 { if es.h.mode == IM_TEXT { h_text(es, 0, es.hp_vb.len); } else { h_chars(es); } }
            es.h.pos = stop;
            if q < 0 { break; }
            es.h.raw = RAW_NONE;
            continue;
        }
        let c = es.units[p] as i64;
        if c == '<' {
            if p + 1 >= end { if !es.h.final { return -1; } }
            else {
                let d = es.units[p + 1] as i64;
                if is_alpha_unit(d) || (d == '/' && p + 2 < end && is_alpha_unit(es.units[p + 2])) {
                    es.h.skip_nl = false;
                    es.h.pos = p + 1;
                    if d == '/' { es.h.pos = p + 2; }
                    let name = h_tag(es);
                    if name < 0 {
                        if !es.h.final { es.h.pos = p; }
                        return -1;
                    }
                    if d == '/' && es.any_content && !es.h.whole && h_option_leaves(es, name) { es.h.pos = p; return HP_INSERTED; }
                    if d == '/' { h_end(es, name); }
                    else if es.hp_prebuilt >= 0 {
                        h_start(es, name);
                        return HP_INSERTED;
                    } else if es.hp_custom && h_defined(es, name) {
                        es.hp_tag = name;
                        es.h.pos = p;
                        return HP_CONSTRUCT;
                    } else { h_start(es, name); }
                    if es.h.script >= 0 { let s = es.h.script; es.h.script = -1; return s; }
                    if es.any_content && !es.h.whole && h_option_step(es, name, d != '/') { return HP_INSERTED; }
                    continue;
                }
                if d == '!' || d == '?' || (d == '/' && p + 2 < end) {
                    es.h.skip_nl = false;
                    if d == '/' && es.units[p + 2] == '>' { es.h.pos = p + 3; continue; }
                    if !h_markup(es) { return -1; }
                    continue;
                }
                if d == '/' && !es.h.final { return -1; }
            }
        }
        // A run of text.
        if !es.h.skip_nl && es.h.mode == IM_BODY && !h_foreign(es, 1, 0) {
            var i = p;
            var has_non_ws = false;
            while i < end {
                let t = es.units[i] as i64;
                if t == '<' || t == '&' || t == 0 { break; }
                if !is_html_ws(t) { has_non_ws = true; }
                i += 1;
            }
            if i > p && (i >= end || es.units[i] == '<') {
                var term = i >= end;
                if !term && i + 1 < end {
                    let d = es.units[i + 1] as i64;
                    term = is_alpha_unit(d) || d == '!' || d == '?' || (d == '/' && (i + 2 < end || !es.h.final));
                }
                if term {
                    es.h.pos = i;
                    if has_non_ws { es.h.frameset_ok = false; }
                    if es.hp_fmt.len > es.h.fbase { h_reconstruct(es); }
                    h_text_units(es, p, i);
                    continue;
                }
            }
        }
        es.hp_vb.clear();
        var i = p;
        var whole = false;
        while i < end {
            let t = es.units[i] as i64;
            if t == '<' {
                if i + 1 >= end { if es.h.final { es.hp_vb.push('<'); i += 1; } break; }
                let d = es.units[i + 1] as i64;
                if is_alpha_unit(d) || d == '!' || d == '?' || (d == '/' && (i + 2 < end || !es.h.final)) { whole = true; break; }
            }
            if t == '&' {
                if !es.h.final {
                    // an unfinished reference waits for the rest
                    var k = i + 1;
                    while k < end && (is_alpha_unit(es.units[k]) || is_digit_unit(es.units[k]) || es.units[k] == '#') { k += 1; }
                    if k >= end { break; }
                }
                i = html_entity(es, i, end, false);
                continue;
            }
            es.hp_vb.push(t as u16);
            i += 1;
        }
        if i == p { return -1; }
        // White space in a table is foster parented only next to other text,
        // so wait for the token after it.
        if !whole && !es.h.final && h_table_text(es) { return -1; }
        es.h.pos = i;
        h_drop_nl(es);
        if es.hp_vb.len > 0 { h_chars(es); }
    }
    return -1;
}
// The source with its line ends made plain.
fn h_source(es: Es&, src: i64) -> i64 {
    let s = es.strs[src];
    var any = false;
    for i in s.len { if es.units[s.start + i] == 13 { any = true; break; } }
    if !any { return src; }
    let start = es.units.len;
    for i in s.len {
        let c = es.units[s.start + i];
        if c != 13 { es.units.push(c); continue; }
        if i + 1 >= s.len || es.units[s.start + i + 1] != 10 { es.units.push(10); }
    }
    return js_tail(es, start);
}
fn h_begin(es: Es&, root: i64) {
    es.h = Hs { base: es.hp_stack.len, fbase: es.hp_fmt.len, tbase: es.hp_tmodes.len, root: root };
    es.h.scripting = es.hp_scripting;
}
// Start parsing a document; html_feed supplies the source.
fn html_open(es: Es&, root: i64) {
    h_begin(es, root);
    es.h.frag = false;
    if root == es.doc { es.trimmed_doc = -1; }
}
// Parse more of the open document: `src`, the end of it if final.
fn html_feed(es: Es&, src: i64, final: bool) -> i64 {
    // rest() returns a slice of the input already normalized for CR/LF.
    let part = es.strs[src];
    let resumed = part.start == es.h.pos && part.start + part.len == es.h.end;
    let t = if resumed { src } else { h_source(es, src) };
    let s = es.strs[t];
    es.h.pos = s.start;
    es.h.end = s.start + s.len;
    es.h.final = final;
    let r = h_run(es);
    h_fmt_keep(es);
    es.hp_lines = 0;
    for i in s.start..es.h.pos { if es.units[i] == 10 { es.hp_lines += 1; } }
    return r;
}
fn h_close(es: Es&) {
    es.hp_stack.resize(es.h.base);
    es.hp_fmt.resize(es.h.fbase);
    es.hp_tmodes.resize(es.h.tbase);
    if es.h.base == 0 {
        es.hp_vb.clear();
        es.hp_nb.clear();
        es.hp_an.clear();
        es.hp_av.clear();
    }
}
// Parse the string `src` into `root` in one go. `ctx` is the fragment context
// element's name in namespace `ns`, or -1 to build a full document.
fn html_parse(es: Es&, src: i64, root: i64, ctx: i64, ns: i64, quirks: bool, scripts: bool) -> bool {
    let saved = es.h;
    h_begin(es, root);
    let t = h_source(es, src);
    let s = es.strs[t];
    es.h.pos = s.start;
    es.h.end = s.start + s.len;
    es.h.final = true;
    es.h.frag = true;
    es.h.whole = true; // nothing runs before it's done
    es.h.scripting = es.h.scripting && scripts;
    if ctx < 0 {
        es.h.frag = false;
        loop { if h_run(es) < 0 { break; } }
        h_eof(es);
        es.hp_seen.clear();
        let q = es.h.quirks;
        h_close(es);
        es.h = saved;
        return q;
    }
    es.h.quirks = quirks;
    es.h.ctx = ctx;
    es.h.ctx_ns = ns;
    let c = tag_code(es, ctx);
    let top = h_new(es, A_HTML, 0);
    es.hp_stack.push(top);
    if ns == 0 {
        if c == HT_TITLE || c == HT_TEXTAREA { es.h.raw = RAW_RCDATA; }
        else if c == HT_STYLE || c == HT_XMP || c == HT_IFRAME || c == HT_NOEMBED || c == HT_NOFRAMES || (c == HT_NOSCRIPT && es.h.scripting) { es.h.raw = RAW_TEXT; }
        else if c == HT_SCRIPT { es.h.raw = RAW_SCRIPT; }
        else if c == HT_PLAINTEXT { es.h.raw = RAW_PLAIN; }
        if c == HT_TEMPLATE { es.hp_tmodes.push(IM_TEMPLATE); }
        if c == HT_FORM { es.h.form = top; }
    } else if ns == 1 { es.h.ctx_point = c == HT_FOREIGNOBJECT || c == HT_DESC || c == HT_TITLE; }
    else { es.h.ctx_math = c == HT_MI || c == HT_MO || c == HT_MN || c == HT_MS || c == HT_MTEXT; }
    h_reset_mode(es);
    if es.h.raw != RAW_NONE { es.h.mode = IM_BODY; }
    h_run(es);
    h_eof(es);
    var k = es.nodes[top].first;
    while k >= 0 {
        let nx = es.nodes[k].next;
        node_detach(es, k);
        node_append(es, root, k);
        k = nx;
    }
    h_close(es);
    es.h = saved;
    return quirks;
}
