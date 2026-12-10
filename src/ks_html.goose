// HTML tokenizer and tree builder over UTF-16 source text.
import ks_dom;

root struct Hp {
    pos: i64 = 0,
    end: i64 = 0,
    root: i64 = -1,
    ctx: i64 = -1,        // fragment context element name, -1 for a document
    doc: bool = false,
    html: i64 = -1,
    head: i64 = -1,
    body: i64 = -1,
    phase: i64 = 0,       // 0 before head, 1 in head, 2 after head, 3 in body
    stack: i64[>..] = [],
    reopen: i64[>..] = [], // formatting elements to reopen before inline content
    nb: u16[>..] = [],
    vb: u16[>..] = [],
    an: i64[>..] = [],
    av: i64[>..] = [],
    selfclose: bool = false,
    skip_nl: bool = false,
}

const HTML_ENTITIES: const u8[:] = ";amp:38;lt:60;gt:62;quot:34;apos:39;nbsp:160;iexcl:161;cent:162;pound:163;curren:164;yen:165;brvbar:166;sect:167;uml:168;copy:169;ordf:170;laquo:171;not:172;shy:173;reg:174;macr:175;deg:176;plusmn:177;sup2:178;sup3:179;acute:180;micro:181;para:182;middot:183;cedil:184;sup1:185;ordm:186;raquo:187;frac14:188;frac12:189;frac34:190;iquest:191;Agrave:192;Aacute:193;Acirc:194;Atilde:195;Auml:196;Aring:197;AElig:198;Ccedil:199;Egrave:200;Eacute:201;Ecirc:202;Euml:203;Igrave:204;Iacute:205;Icirc:206;Iuml:207;ETH:208;Ntilde:209;Ograve:210;Oacute:211;Ocirc:212;Otilde:213;Ouml:214;times:215;Oslash:216;Ugrave:217;Uacute:218;Ucirc:219;Uuml:220;Yacute:221;THORN:222;szlig:223;agrave:224;aacute:225;acirc:226;atilde:227;auml:228;aring:229;aelig:230;ccedil:231;egrave:232;eacute:233;ecirc:234;euml:235;igrave:236;iacute:237;icirc:238;iuml:239;eth:240;ntilde:241;ograve:242;oacute:243;ocirc:244;otilde:245;ouml:246;divide:247;oslash:248;ugrave:249;uacute:250;ucirc:251;uuml:252;yacute:253;thorn:254;yuml:255;OElig:338;oelig:339;Scaron:352;scaron:353;fnof:402;circ:710;tilde:732;alpha:945;beta:946;gamma:947;delta:948;epsilon:949;lambda:955;mu:956;pi:960;sigma:963;omega:969;Delta:916;Sigma:931;Omega:937;ensp:8194;emsp:8195;thinsp:8201;zwnj:8204;zwj:8205;lrm:8206;rlm:8207;ndash:8211;mdash:8212;lsquo:8216;rsquo:8217;sbquo:8218;ldquo:8220;rdquo:8221;bdquo:8222;dagger:8224;Dagger:8225;bull:8226;hellip:8230;permil:8240;prime:8242;Prime:8243;lsaquo:8249;rsaquo:8250;euro:8364;trade:8482;larr:8592;uarr:8593;rarr:8594;darr:8595;harr:8596;rArr:8658;hArr:8660;forall:8704;part:8706;exist:8707;empty:8709;nabla:8711;isin:8712;sum:8721;minus:8722;radic:8730;infin:8734;cap:8745;cup:8746;int:8747;asymp:8776;ne:8800;equiv:8801;le:8804;ge:8805;loz:9674;spades:9824;clubs:9827;hearts:9829;diams:9830;check:10003;cross:10007;star:9734;phone:9742;";

fn is_alpha_unit(c: i64) -> bool { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }
fn is_digit_unit(c: i64) -> bool { return c >= '0' && c <= '9'; }
fn is_html_ws(c: i64) -> bool { return c == 32 || c == 9 || c == 10 || c == 12 || c == 13; }
fn ascii_lower(c: i64) -> i64 { if c >= 'A' && c <= 'Z' { return c + 32; } return c; }

// Decode a character reference at p (which is '&'); appends to out and
// returns the position after it.
fn html_entity(es: const Es&, p: i64, end: i64, out: u16[>..]&, in_attr: bool) -> i64 {
    var i = p + 1;
    if i < end && es.units[i] == '#' {
        i += 1;
        var v = 0;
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
            // Windows-1252 leftovers
            if v == 0x91 { v = 0x2018; } else if v == 0x92 { v = 0x2019; } else if v == 0x93 { v = 0x201C; } else if v == 0x94 { v = 0x201D; }
            else if v == 0x95 { v = 0x2022; } else if v == 0x96 { v = 0x2013; } else if v == 0x97 { v = 0x2014; } else if v == 0x80 { v = 0x20AC; } else if v == 0x85 { v = 0x2026; } else if v == 0x99 { v = 0x2122; }
            push_cp(out, v);
            return i;
        }
        out.push('&');
        return p + 1;
    }
    let s = i;
    while i < end && i - s < 10 && (is_alpha_unit(es.units[i]) || is_digit_unit(es.units[i])) { i += 1; }
    let semi = i < end && es.units[i] == ';';
    let n = i - s;
    // Without a semicolon only the classic names are recognized, never inside attribute words.
    if n > 0 && (semi || (n <= 5 && (!in_attr || i >= end || es.units[i] != '='))) {
        let t = HTML_ENTITIES;
        var k = 0;
        while k + n + 1 < t.len {
            if t[k] == ';' && t[k + n + 1] == ':' {
                var same = true;
                for j in n { if (t[k + 1 + j] as i64) != (es.units[s + j] as i64) { same = false; break; } }
                if same {
                    var v = 0;
                    var q = k + n + 2;
                    while t[q] != ';' { v = v * 10 + (t[q] as i64) - '0'; q += 1; }
                    if semi || v < 256 {
                        out.push(v as u16);
                        if semi { i += 1; }
                        return i;
                    }
                }
            }
            k += 1;
        }
    }
    out.push('&');
    return p + 1;
}

fn hp_top(hp: const Hp&) -> i64 { if hp.stack.len == 0 { return -1; } return hp.stack[hp.stack.len - 1]; }
// Local name of the current insertion element (the context element at the bottom of a fragment).
fn hp_top_name(hp: const Hp&, es: const Es&) -> i64 {
    let t = hp_top(hp);
    if t < 0 { return hp.ctx; }
    return es.nodes[t].name;
}
fn hp_parent(hp: const Hp&, es: Es&) -> i64 {
    let t = hp_top(hp);
    if t < 0 { return hp.root; }
    if es.nodes[t].name == A_TEMPLATE && es.nodes[t].ns == 0 { return template_content(es, t); }
    return t;
}
fn hp_name_in(es: const Es&, name: i64, list: const u8[:]) -> bool {
    // list: " a b c "
    if name < 0 { return false; }
    let u = str_units(es, name);
    var i = 0;
    while i + u.len + 1 < list.len {
        if list[i] == ' ' && list[i + u.len + 1] == ' ' {
            var same = true;
            for j in u.len { if (list[i + 1 + j] as i64) != (u[j] as i64) { same = false; break; } }
            if same { return true; }
        }
        i += 1;
    }
    return false;
}
fn is_formatting(es: const Es&, name: i64) -> bool { return hp_name_in(es, name, " a b big code em font i nobr s small strike strong tt u "); }
fn is_scope_barrier(es: const Es&, name: i64) -> bool { return hp_name_in(es, name, " html table td th caption template marquee object applet foreignObject "); }
fn is_tableish(es: const Es&, name: i64) -> bool { return hp_name_in(es, name, " table tbody thead tfoot tr "); }

// Index in the stack of `name` within scope, or -1.
fn hp_in_scope(hp: const Hp&, es: const Es&, name: i64, button: bool) -> i64 {
    var i = hp.stack.len - 1;
    while i >= 0 {
        let nm = es.nodes[hp.stack[i]].name;
        if nm == name { return i; }
        if is_scope_barrier(es, nm) { return -1; }
        if button && nm == A_BUTTON { return -1; }
        i -= 1;
    }
    return -1;
}
// Pop the stack down to length `to`; formatting elements above `keep_from` reopen later.
fn hp_pop_to(hp: Hp&, es: Es&, to: i64) {
    for i in to + 1..hp.stack.len {
        let n = hp.stack[i];
        if is_formatting(es, es.nodes[n].name) && hp.reopen.len < 12 { hp.reopen.push(n); }
    }
    if to < hp.stack.len && hp_name_in(es, es.nodes[hp.stack[to]].name, " td th caption template ") { hp.reopen.clear(); }
    hp.stack.resize(to);
}
fn hp_close_p(hp: Hp&, es: Es&) {
    let i = hp_in_scope(hp, es, A_P, true);
    if i >= 0 { hp_pop_to(hp, es, i); }
}

fn hp_insert_point(hp: Hp&, es: Es&, n: i64, tableish: bool) {
    // Foster parenting: stray content directly inside a table goes before it.
    let t = hp_top(hp);
    if !tableish && t >= 0 && es.nodes[t].ns == 0 && is_tableish(es, es.nodes[t].name) {
        var i = hp.stack.len - 1;
        while i >= 0 && es.nodes[hp.stack[i]].name != A_TABLE { i -= 1; }
        if i >= 0 && es.nodes[hp.stack[i]].parent >= 0 {
            node_insert(es, es.nodes[hp.stack[i]].parent, n, hp.stack[i]);
            return;
        }
    }
    node_append(es, hp_parent(hp, es), n);
}
fn hp_push_new(hp: Hp&, es: Es&, name: i64) -> i64 {
    let n = node_new(es, NK_ELEMENT, name);
    node_append(es, hp_parent(hp, es), n);
    hp.stack.push(n);
    return n;
}
fn hp_ensure_html(hp: Hp&, es: Es&) {
    if hp.html >= 0 { return; }
    let n = node_new(es, NK_ELEMENT, A_HTML);
    node_append(es, hp.root, n);
    hp.html = n;
    hp.stack.push(n);
}
fn hp_ensure_head(hp: Hp&, es: Es&) {
    hp_ensure_html(hp, es);
    if hp.head >= 0 { return; }
    hp.stack.resize(1);
    hp.head = hp_push_new(hp, es, A_HEAD);
    hp.phase = 1;
}
fn hp_ensure_body(hp: Hp&, es: Es&) {
    if hp.phase == 3 { return; }
    hp_ensure_head(hp, es);
    hp.stack.resize(1);
    hp.body = hp_push_new(hp, es, A_BODY);
    hp.phase = 3;
}
fn hp_reconstruct(hp: Hp&, es: Es&) {
    if hp.reopen.len == 0 { return; }
    let t = hp_top_name(hp, es);
    if is_tableish(es, t) || t == A_SELECT { return; }
    for i in hp.reopen.len {
        let src = hp.reopen[i];
        let n = hp_push_new(hp, es, es.nodes[src].name);
        var a = es.nodes[src].attr;
        while a >= 0 { attr_set(es, n, es.attrs[a].name, es.attrs[a].val); a = es.attrs[a].next; }
    }
    hp.reopen.clear();
}

// Insert hp.vb as text.
fn hp_text(hp: Hp&, es: Es&) {
    if hp.vb.len == 0 { return; }
    var ws = true;
    for c in hp.vb { if !is_html_ws(c) { ws = false; break; } }
    if hp.doc && hp.phase < 3 {
        if ws { if hp.phase == 1 && hp.stack.len >= 2 { hp_put_text(hp, es, true); } return; }
        if hp.stack.len <= 2 { hp_ensure_body(hp, es); }
    }
    if !ws { hp_reconstruct(hp, es); }
    hp_put_text(hp, es, ws);
}
fn hp_put_text(hp: Hp&, es: Es&, ws: bool) {
    let id = str_new_units(es, hp.vb[..]);
    let t = hp_top(hp);
    if ws || t < 0 || !is_tableish(es, es.nodes[t].name) {
        let par = hp_parent(hp, es);
        let last = es.nodes[par].last;
        if last >= 0 && es.nodes[last].kind == NK_TEXT {
            let joined = str_concat(es, es.nodes[last].data, id);
            es.nodes[last].data = joined;
            return;
        }
    }
    let n = text_new(es, id);
    hp_insert_point(hp, es, n, ws);
}

fn svg_name(es: Es&, name: i64) -> i64 {
    if str_eq_ascii(es, name, "foreignobject") { return atom(es, "foreignObject"); }
    if str_eq_ascii(es, name, "lineargradient") { return atom(es, "linearGradient"); }
    if str_eq_ascii(es, name, "radialgradient") { return atom(es, "radialGradient"); }
    if str_eq_ascii(es, name, "clippath") { return atom(es, "clipPath"); }
    if str_eq_ascii(es, name, "textpath") { return atom(es, "textPath"); }
    return name;
}

// Create an element for the current tag token and insert it.
fn hp_element(hp: Hp&, es: Es&, name: i64) -> i64 {
    var ns = 0;
    let t = hp_top(hp);
    var nm = name;
    if name == A_SVG { ns = 1; }
    else if str_eq_ascii(es, name, "math") { ns = 2; }
    else if t >= 0 && es.nodes[t].ns != 0 && !hp_name_in(es, es.nodes[t].name, " foreignObject desc title ") { ns = es.nodes[t].ns; }
    if ns == 1 { nm = svg_name(es, name); }
    let n = node_new(es, NK_ELEMENT, nm);
    es.nodes[n].ns = ns;
    for i in hp.an.len {
        var an = hp.an[i];
        if ns == 1 && str_eq_ascii(es, an, "viewbox") { an = atom(es, "viewBox"); }
        if !attr_has(es, n, an) { attr_set(es, n, an, hp.av[i]); }
    }
    if name == A_INPUT_TAG && attr_has(es, n, A_CHECKED) { es.nodes[n].state = es.nodes[n].state | NS_CHECKED; }
    if name == A_OPTION && attr_has(es, n, A_SELECTED) { es.nodes[n].state = es.nodes[n].state | NS_SELECTED; }
    if !hp.doc && name == A_SCRIPT { es.nodes[n].state = es.nodes[n].state | NS_SCRIPT_DONE; }
    hp_insert_point(hp, es, n, hp_name_in(es, name, " tbody thead tfoot tr td th caption colgroup col script style template form "));
    let closed = (ns == 0 && is_void_tag(es, name)) || (ns != 0 && hp.selfclose);
    if !closed { hp.stack.push(n); }
    return n;
}
fn hp_merge_attrs(hp: Hp&, es: Es&, n: i64) {
    for i in hp.an.len { if !attr_has(es, n, hp.an[i]) { attr_set(es, n, hp.an[i], hp.av[i]); } }
}

const BLOCK_TAGS: const u8[:] = " address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer header hgroup main menu nav ol p search section summary ul pre listing form table hr h1 h2 h3 h4 h5 h6 li dd dt plaintext ";

fn hp_start(hp: Hp&, es: Es&, name: i64) {
    if hp.doc {
        hp_ensure_html(hp, es);
        if name == A_HTML { hp_merge_attrs(hp, es, hp.html); return; }
        if name == A_HEAD { if hp.head < 0 { hp_ensure_head(hp, es); hp_merge_attrs(hp, es, hp.head); } return; }
        if name == A_BODY { hp_ensure_body(hp, es); hp_merge_attrs(hp, es, hp.body); return; }
        if hp.phase < 3 && hp.stack.len <= 2 {
            if hp_name_in(es, name, " title meta link style script base noscript template ") {
                hp_ensure_head(hp, es);
                if hp.stack.len < 2 { hp.stack.push(hp.head); }
                hp.phase = 1;
            } else { hp_ensure_body(hp, es); }
        }
    } else if name == A_HTML || name == A_HEAD || name == A_BODY { return; }

    let top = hp_top(hp);
    let foreign = top >= 0 && es.nodes[top].ns != 0 && !hp_name_in(es, es.nodes[top].name, " foreignObject desc title ");
    if !foreign {
        if hp_name_in(es, name, BLOCK_TAGS) { hp_close_p(hp, es); }
        if hp_name_in(es, name, " h1 h2 h3 h4 h5 h6 ") && hp_name_in(es, hp_top_name(hp, es), " h1 h2 h3 h4 h5 h6 ") && hp.stack.len > 0 { hp_pop_to(hp, es, hp.stack.len - 1); }
        if name == A_LI {
            var i = hp.stack.len - 1;
            while i >= 0 {
                let nm = es.nodes[hp.stack[i]].name;
                if nm == A_LI { hp_pop_to(hp, es, i); break; }
                if nm == A_UL || nm == A_OL || is_scope_barrier(es, nm) { break; }
                i -= 1;
            }
        }
        if hp_name_in(es, name, " dd dt ") {
            var i = hp.stack.len - 1;
            while i >= 0 {
                let nm = es.nodes[hp.stack[i]].name;
                if hp_name_in(es, nm, " dd dt ") { hp_pop_to(hp, es, i); break; }
                if hp_name_in(es, nm, " dl ") || is_scope_barrier(es, nm) { break; }
                i -= 1;
            }
        }
        if name == A_OPTION && hp_top_name(hp, es) == A_OPTION && hp.stack.len > 0 { hp.stack.resize(hp.stack.len - 1); }
        if name == A_OPTGROUP {
            if hp_top_name(hp, es) == A_OPTION && hp.stack.len > 0 { hp.stack.resize(hp.stack.len - 1); }
            if hp_top_name(hp, es) == A_OPTGROUP && hp.stack.len > 0 { hp.stack.resize(hp.stack.len - 1); }
        }
        if name == A_BUTTON {
            let i = hp_in_scope(hp, es, A_BUTTON, false);
            if i >= 0 { hp_pop_to(hp, es, i); }
        }
        if name == A_A {
            let i = hp_in_scope(hp, es, A_A, false);
            if i >= 0 { hp_pop_to(hp, es, i); }
        }
        // Table structure.
        let section = hp_name_in(es, name, " tbody thead tfoot caption colgroup ");
        let cell = name == A_TD || name == A_TH;
        if section || name == A_TR || cell {
            let has_table = hp_table_index(hp, es);
            if has_table >= 0 {
                var stop: const u8[:] = " table template ";
                if name == A_TR { stop = " table tbody thead tfoot template "; }
                if cell { stop = " table tbody thead tfoot tr template "; }
                while hp.stack.len > has_table + 1 && !hp_name_in(es, es.nodes[hp_top(hp)].name, stop) { hp.stack.resize(hp.stack.len - 1); }
                hp.reopen.clear();
            }
            if name == A_TR && hp_top_name(hp, es) == A_TABLE { hp_push_new(hp, es, A_TBODY); }
            if cell {
                if hp_top_name(hp, es) == A_TABLE { hp_push_new(hp, es, A_TBODY); }
                if hp_name_in(es, hp_top_name(hp, es), " tbody thead tfoot ") { hp_push_new(hp, es, A_TR); }
            }
        }
        if !hp_name_in(es, name, BLOCK_TAGS) && !section && !cell && name != A_TR && name != A_SCRIPT && name != A_STYLE && name != A_TEMPLATE { hp_reconstruct(hp, es); }
    }
    let n = hp_element(hp, es, name);
    if es.nodes[n].ns != 0 { return; }
    if hp_name_in(es, name, " pre textarea listing ") { hp.skip_nl = true; }
    if is_raw_tag(es, name) || name == A_TEXTAREA || name == A_TITLE { hp_raw(hp, es, name); }
}
// Stack index of the innermost open table/template, or -1.
fn hp_table_index(hp: const Hp&, es: const Es&) -> i64 {
    var i = hp.stack.len - 1;
    while i >= 0 {
        if es.nodes[hp.stack[i]].name == A_TABLE || es.nodes[hp.stack[i]].name == A_TEMPLATE { return i; }
        i -= 1;
    }
    return -1;
}

// Raw text element: consume up to its end tag and pop it.
fn hp_raw(hp: Hp&, es: Es&, name: i64) {
    hp.vb.clear();
    let decode = name == A_TEXTAREA || name == A_TITLE;
    let nl = es.strs[name].len;
    if hp.skip_nl && hp.pos < hp.end && es.units[hp.pos] == '\n' { hp.pos += 1; }
    hp.skip_nl = false;
    while hp.pos < hp.end {
        let c = es.units[hp.pos];
        if c == '<' && hp.pos + 1 + nl < hp.end && es.units[hp.pos + 1] == '/' {
            var same = true;
            for j in nl { if ascii_lower(es.units[hp.pos + 2 + j]) != (es.units[es.strs[name].start + j] as i64) { same = false; break; } }
            if same {
                let q = hp.pos + 2 + nl;
                if q >= hp.end || is_html_ws(es.units[q]) || es.units[q] == '>' || es.units[q] == '/' {
                    hp.pos = q;
                    while hp.pos < hp.end && es.units[hp.pos] != '>' { hp.pos += 1; }
                    if hp.pos < hp.end { hp.pos += 1; }
                    break;
                }
            }
        }
        if c == '&' && decode { hp.pos = html_entity(es, hp.pos, hp.end, hp.vb, false); continue; }
        hp.vb.push(c);
        hp.pos += 1;
    }
    if hp.vb.len > 0 { hp_put_text(hp, es, true); }
    hp.vb.clear();
    hp.stack.resize(hp.stack.len - 1);
}

fn hp_end(hp: Hp&, es: Es&, name: i64) {
    if name == A_HTML || name == A_BODY { return; }
    if name == A_HEAD { if hp.doc && hp.phase == 1 { hp.stack.resize(1); hp.phase = 2; } return; }
    if name == A_BR { hp.an.clear(); hp.av.clear(); hp_start(hp, es, A_BR); return; }
    if hp_name_in(es, name, " h1 h2 h3 h4 h5 h6 ") {
        var i = hp.stack.len - 1;
        while i >= 0 {
            let nm = es.nodes[hp.stack[i]].name;
            if hp_name_in(es, nm, " h1 h2 h3 h4 h5 h6 ") { hp_pop_to(hp, es, i); return; }
            if is_scope_barrier(es, nm) { return; }
            i -= 1;
        }
        return;
    }
    // A closed formatting element must not reopen.
    var w = 0;
    var dropped = false;
    for i in hp.reopen.len {
        let k = hp.reopen[hp.reopen.len - 1 - i];
        if !dropped && es.nodes[k].name == name { dropped = true; w = hp.reopen.len - 1 - i; }
    }
    if dropped {
        for i in w + 1..hp.reopen.len { hp.reopen[i - 1] = hp.reopen[i]; }
        hp.reopen.resize(hp.reopen.len - 1);
        if hp_in_scope(hp, es, name, false) < 0 { return; }
    }
    let tabley = hp_name_in(es, name, " table tbody thead tfoot tr td th caption ");
    var i = hp.stack.len - 1;
    while i >= 0 {
        let nd = es.nodes[hp.stack[i]];
        var nm = nd.name;
        if nd.ns != 0 && nm != name {
            // foreign names keep their case; compare folded
            if svg_name(es, name) == nm { hp_pop_to(hp, es, i); return; }
        }
        if nm == name { hp_pop_to(hp, es, i); return; }
        if nm == A_TEMPLATE || (!tabley && is_scope_barrier(es, nm)) { break; }
        if tabley && nm == A_TABLE && name != A_TABLE { break; }
        i -= 1;
    }
    if name == A_P {
        hp.an.clear();
        hp.av.clear();
        let n = node_new(es, NK_ELEMENT, A_P);
        hp_insert_point(hp, es, n, true);
    }
}

// Parse a tag at hp.pos ('<' consumed state: pos at the name). Fills nb/an/av.
fn hp_tag(hp: Hp&, es: Es&) -> i64 {
    hp.nb.clear();
    hp.an.clear();
    hp.av.clear();
    hp.selfclose = false;
    while hp.pos < hp.end {
        let c: i64 = es.units[hp.pos];
        if is_html_ws(c) || c == '>' || c == '/' { break; }
        hp.nb.push(ascii_lower(c) as u16);
        hp.pos += 1;
    }
    let name = atom_units(es, hp.nb[..]);
    loop {
        while hp.pos < hp.end && is_html_ws(es.units[hp.pos]) { hp.pos += 1; }
        if hp.pos >= hp.end { return name; }
        let c: i64 = es.units[hp.pos];
        if c == '>' { hp.pos += 1; return name; }
        if c == '/' { hp.pos += 1; hp.selfclose = hp.pos < hp.end && es.units[hp.pos] == '>'; continue; }
        hp.nb.clear();
        let first = hp.pos;
        while hp.pos < hp.end {
            let d: i64 = es.units[hp.pos];
            if is_html_ws(d) || d == '>' || d == '/' || (d == '=' && hp.pos > first) { break; }
            hp.nb.push(ascii_lower(d) as u16);
            hp.pos += 1;
        }
        let an = atom_units(es, hp.nb[..]);
        while hp.pos < hp.end && is_html_ws(es.units[hp.pos]) { hp.pos += 1; }
        hp.vb.clear();
        if hp.pos < hp.end && es.units[hp.pos] == '=' {
            hp.pos += 1;
            while hp.pos < hp.end && is_html_ws(es.units[hp.pos]) { hp.pos += 1; }
            if hp.pos < hp.end && (es.units[hp.pos] == '"' || es.units[hp.pos] == '\'') {
                let q = es.units[hp.pos];
                hp.pos += 1;
                while hp.pos < hp.end && es.units[hp.pos] != q {
                    if es.units[hp.pos] == '&' { hp.pos = html_entity(es, hp.pos, hp.end, hp.vb, true); continue; }
                    hp.vb.push(es.units[hp.pos]);
                    hp.pos += 1;
                }
                if hp.pos < hp.end { hp.pos += 1; }
            } else {
                while hp.pos < hp.end && !is_html_ws(es.units[hp.pos]) && es.units[hp.pos] != '>' {
                    if es.units[hp.pos] == '&' { hp.pos = html_entity(es, hp.pos, hp.end, hp.vb, true); continue; }
                    hp.vb.push(es.units[hp.pos]);
                    hp.pos += 1;
                }
            }
        }
        let val = atom_units(es, hp.vb[..]);
        hp.an.push(an);
        hp.av.push(val);
    }
    return name;
}

// Parse the string `src` into `root`. `ctx` is the fragment context element
// name, or -1 to build a full document.
fn html_parse(es: Es&, src: i64, root: i64, ctx: i64) {
    var hp = Hp {};
    let s = es.strs[src];
    hp.pos = s.start;
    hp.end = s.start + s.len;
    hp.root = root;
    hp.ctx = ctx;
    hp.doc = ctx < 0;
    while hp.pos < hp.end {
        let c: i64 = es.units[hp.pos];
        if c == '<' && hp.pos + 1 < hp.end {
            let d: i64 = es.units[hp.pos + 1];
            if is_alpha_unit(d) {
                hp.pos += 1;
                let name = hp_tag(hp, es);
                hp.vb.clear();
                hp_start(hp, es, name);
                continue;
            }
            if d == '/' && hp.pos + 2 < hp.end && is_alpha_unit(es.units[hp.pos + 2]) {
                hp.pos += 2;
                let name = hp_tag(hp, es);
                hp.vb.clear();
                hp_end(hp, es, name);
                continue;
            }
            if d == '!' || d == '?' || d == '/' {
                hp_markup_decl(hp, es);
                continue;
            }
        }
        // Text run.
        hp.vb.clear();
        if hp.skip_nl && c == '\n' { hp.pos += 1; }
        hp.skip_nl = false;
        while hp.pos < hp.end {
            let t: i64 = es.units[hp.pos];
            if t == '<' && hp.pos + 1 < hp.end {
                let d: i64 = es.units[hp.pos + 1];
                if is_alpha_unit(d) || d == '!' || d == '?' || d == '/' { break; }
            }
            if t == '&' { hp.pos = html_entity(es, hp.pos, hp.end, hp.vb, false); continue; }
            if t == '\r' { if hp.pos + 1 >= hp.end || es.units[hp.pos + 1] != '\n' { hp.vb.push('\n'); } hp.pos += 1; continue; }
            hp.vb.push(t as u16);
            hp.pos += 1;
        }
        hp_text(hp, es);
        hp.vb.clear();
    }
    if hp.doc { hp_ensure_body(hp, es); }
}
// Comments, doctypes and bogus comments at '<'.
fn hp_markup_decl(hp: Hp&, es: Es&) {
    var parent = hp.root;
    if hp.stack.len > 0 { parent = hp_parent(hp, es); }
    let p = hp.pos;
    if p + 3 < hp.end && es.units[p + 1] == '!' && es.units[p + 2] == '-' && es.units[p + 3] == '-' {
        let st = p + 4;
        var q = st;
        while q < hp.end && !(es.units[q] == '-' && q + 2 < hp.end && es.units[q + 1] == '-' && es.units[q + 2] == '>') { q += 1; }
        if st < hp.end && es.units[st] == '>' { q = st - 2; }
        var stop = q;
        if stop < st { stop = st; }
        let slice_start = es.units.len;
        for i in st..stop { es.units.push(es.units[i]); }
        let id = str_from_tail(es, slice_start);
        let n = node_new(es, NK_COMMENT, atom(es, "#comment"));
        es.nodes[n].data = id;
        node_append(es, parent, n);
        hp.pos = min(q + 3, hp.end);
        return;
    }
    var q = p + 2;
    let st = q;
    while q < hp.end && es.units[q] != '>' { q += 1; }
    if es.units[p + 1] == '!' && q - st >= 7 && ascii_lower(es.units[st]) == 'd' && ascii_lower(es.units[st + 1]) == 'o' {
        if hp.doc && hp.html < 0 {
            let n = node_new(es, NK_DOCTYPE, A_HTML);
            node_append(es, hp.root, n);
        }
    } else if q > st {
        let slice_start = es.units.len;
        for i in st..q { es.units.push(es.units[i]); }
        let id = str_from_tail(es, slice_start);
        let n = node_new(es, NK_COMMENT, atom(es, "#comment"));
        es.nodes[n].data = id;
        node_append(es, parent, n);
    }
    hp.pos = min(q + 1, hp.end);
}
