import os;

struct Node {
    kind: i64, // 0 root, 1 element, 2 HTML text, 3 literal text
    parent: i64,
    first: i64,
    last: i64,
    next: i64,
    start: i64,
    end: i64,
    style_start: i64,
    style_end: i64,
    class_start: i64,
    class_end: i64,
    id_start: i64,
    id_end: i64,
    href_start: i64,
    href_end: i64,
    type_start: i64,
    type_end: i64,
    value_start: i64,
    value_end: i64,
    name_start: i64,
    name_end: i64,
    action_start: i64,
    action_end: i64,
    method_start: i64,
    method_end: i64,
    form_complex: bool,
    form_associated: bool,
    src_start: i64,
    src_end: i64,
    unsupported_script_attrs: bool,
    disabled: bool,
    readonly: bool,
    hidden: bool,
    tag_end: i64, // Closing bracket of a source start tag; -1 for synthetic nodes.
    previous_element: i64 = -1,
    last_element: i64 = -1,
}

struct Rectangle {
    x: i64,
    y: i64,
    width: i64,
    height: i64,
}
struct LayoutBox {
    node: i64,
    found: bool,
    content: Rectangle,
    padding: Rectangle,
    border: Rectangle,
    margin: Rectangle,
    line_first: i64 = -1,
}
fn box_for(node: i64) -> LayoutBox {
    let empty = Rectangle{0,0,0,0};
    return LayoutBox{node,false,empty,empty,empty,empty};
}
struct Paint {
    x: i64,
    y: i64,
    pending_space: i64,
    line_height: i64,
    right: i64,
    left: i64,
    line_first: i64 = -1,
    line_lift: i64 = 0,
    can_wrap: bool = false,
    space_wrap: bool = false,
    align: i64 = 0, // left/start, center, right/end in the offline LTR renderer.
}

struct Style {
    size: i64,
    color: i64,
    bold: bool,
    align: i64 = 0,
    nowrap: bool = false,
    invisible: bool = false,
}

fn whitespace(c: u8) -> bool { return c == 32 || c == 10 || c == 13 || c == 9 || c == 12; }
fn lower(c: u8) -> u8 { if c >= 65 && c <= 90 { return c + 32; } return c; }
fn is_name(c: u8) -> bool {
    let a = lower(c);
    return (a >= 97 && a <= 122) || (a >= 48 && a <= 57) || a == 45 || a == 58 || a == 95;
}
fn eq(a: const u8[:], b: const u8[:]) -> bool {
    if a.len != b.len { return false; }
    for i in a.len { if lower(a[i]) != lower(b[i]) { return false; } }
    return true;
}
fn at(s: const u8[:], i: i64, v: const u8[:]) -> bool {
    if i + v.len > s.len { return false; }
    return eq(s[i..i+v.len], v);
}
fn blank(s: const u8[:], i: i64, end: i64) -> i64 {
    var p = i;
    while p < end && whitespace(s[p]) { p += 1; }
    return p;
}
fn rblank(s: const u8[:], start: i64, end: i64) -> i64 {
    var p = end;
    while p > start && whitespace(s[p-1]) { p -= 1; }
    return p;
}
fn skip_tag(s: const u8[:], start: i64) -> i64 {
    var p = start;
    var quote: u8 = 0;
    while p < s.len {
        let c = s[p];
        if quote != 0 { if c == quote { quote = 0; } }
        else if c == 34 || c == 39 { quote = c; }
        else if c == 62 { return p; }
        p += 1;
    }
    return p;
}
fn void_tag(n: const u8[:]) -> bool {
    return eq(n,"br") || eq(n,"img") || eq(n,"input") || eq(n,"meta") || eq(n,"link")
        || eq(n,"hr") || eq(n,"area") || eq(n,"base") || eq(n,"embed") || eq(n,"source")
        || eq(n,"param") || eq(n,"track") || eq(n,"col") || eq(n,"wbr");
}
fn raw_tag(n: const u8[:]) -> bool {
    return eq(n,"script") || eq(n,"style") || eq(n,"title") || eq(n,"textarea");
}
fn make_node(kind: i64, p: i64, start: i64, end: i64) -> Node {
    return Node{kind, p, -1, -1, -1, start, end, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, false, false, -1, -1, false, false, false, false, -1};
}
fn append_node(tree: Node[>..]&, n: Node) -> i64 {
    if tree.len >= 8192 { abort("document exceeds node limit"); }
    let id = tree.len;
    let sibling = tree[n.parent].last;
    tree.push(n);
    if sibling < 0 { tree[n.parent].first = id; }
    else { tree[sibling].next = id; }
    tree[n.parent].last = id;
    if n.kind == 1 {
        tree[id].previous_element = tree[n.parent].last_element;
        tree[n.parent].last_element = id;
    }
    return id;
}
fn parse(s: const u8[:], tree: Node[>..]&) {
    tree.push(make_node(0,-1,0,0));
    var p = 0;
    var parent = 0;
    var depth = 0;
    while p < s.len {
        if at(s,p,"<!--") {
            p += 4;
            while p < s.len && !at(s,p,"-->") { p += 1; }
            if p < s.len { p += 3; }
        } else if at(s,p,"<!") || at(s,p,"<?") {
            p = skip_tag(s,p+2);
            if p < s.len { p += 1; }
        } else if s[p] == 60 {
            let close = p+1 < s.len && s[p+1] == 47;
            var ns = p+1;
            if close { ns += 1; }
            var ne = ns;
            while ne < s.len && is_name(s[ne]) { ne += 1; }
            if ne == ns {
                append_node(tree,make_node(2,parent,p,p+1));
                p += 1;
                continue;
            }
            let end = skip_tag(s,ne);
            if end == s.len { append_node(tree,make_node(2,parent,p,end)); break; }
            p = end+1;
            let name = s[ns..ne];
            if close {
                var a = parent;
                var d = depth;
                while a > 0 {
                    let t = tree[a];
                    if eq(name,s[t.start..t.end]) { parent = t.parent; depth = d-1; break; }
                    a = t.parent;
                    d -= 1;
                }
                continue;
            }
            var n = make_node(1,parent,ns,ne);
            n.tag_end = end;
            var q = ne;
            while q < end {
                q = blank(s,q,end);
                let key = q;
                while q < end && is_name(s[q]) { q += 1; }
                if q == key { q += 1; continue; }
                let keyend = q;
                let attr = s[key..keyend];
                if eq(attr,"disabled") { n.disabled = true; }
                if eq(attr,"readonly") { n.readonly = true; }
                if eq(attr,"hidden") { n.hidden = true; }
                let record_src = n.src_start < 0 && eq(attr,"src");
                if record_src { n.src_start = q; n.src_end = q; }
                if eq(name,"script") && (eq(attr,"async") || eq(attr,"defer") ||
                    eq(attr,"nomodule") || eq(attr,"integrity")) { n.unsupported_script_attrs = true; }
                if eq(attr,"form") { n.form_associated = true; }
                if eq(attr,"form") || eq(attr,"formaction") || eq(attr,"formmethod") ||
                    eq(attr,"formenctype") || eq(attr,"formtarget") || eq(attr,"formnovalidate") ||
                    eq(attr,"enctype") || eq(attr,"target") || eq(attr,"onsubmit") || eq(attr,"onclick") ||
                    eq(attr,"required") || eq(attr,"pattern") || eq(attr,"maxlength") || eq(attr,"minlength") {
                    n.form_complex = true;
                }
                // Bare attributes are empty and preserve first-attribute precedence.
                var record_type = false;
                var record_value = false;
                if n.type_start < 0 && eq(attr,"type") { n.type_start = q; n.type_end = q; record_type = true; }
                if n.value_start < 0 && eq(attr,"value") { n.value_start = q; n.value_end = q; record_value = true; }
                let record_name = n.name_start < 0 && eq(attr,"name");
                if record_name { n.name_start = q; n.name_end = q; }
                let record_action = n.action_start < 0 && eq(attr,"action");
                if record_action { n.action_start = q; n.action_end = q; }
                let record_method = n.method_start < 0 && eq(attr,"method");
                if record_method { n.method_start = q; n.method_end = q; }
                q = blank(s,q,end);
                if q == end || s[q] != 61 { continue; }
                q = blank(s,q+1,end);
                if q == end { break; }
                let delimiter = s[q];
                var value = q;
                if delimiter == 34 || delimiter == 39 {
                    q += 1;
                    value = q;
                    while q < end && s[q] != delimiter { q += 1; }
                } else {
                    while q < end && !whitespace(s[q]) { q += 1; }
                }
                if record_src { n.src_start = value; n.src_end = q; }
                if record_name { n.name_start = value; n.name_end = q; }
                if record_action { n.action_start = value; n.action_end = q; }
                if record_method { n.method_start = value; n.method_end = q; }
                if record_type { n.type_start = value; n.type_end = q; }
                if record_value { n.value_start = value; n.value_end = q; }
                if n.style_start < 0 && eq(attr,"style") {
                    n.style_start = value; n.style_end = q;
                } else if n.class_start < 0 && eq(s[key..keyend],"class") {
                    n.class_start = value; n.class_end = q;
                } else if n.id_start < 0 && eq(s[key..keyend],"id") {
                    n.id_start = value; n.id_end = q;
                } else if n.href_start < 0 && eq(s[key..keyend],"href") {
                    n.href_start = value; n.href_end = q;
                }
                if q < end && (delimiter == 34 || delimiter == 39) { q += 1; }
            }
            let added = append_node(tree,n);
            if raw_tag(name) {
                let content = p;
                while p < s.len {
                    if at(s,p,"</") && at(s,p+2,name) {
                        let after = p+2+name.len;
                        if after == s.len || s[after] == 62 || whitespace(s[after]) { break; }
                    }
                    p += 1;
                }
                if p > content { append_node(tree,make_node(2,added,content,p)); }
                if p < s.len {
                    p = skip_tag(s,p+2);
                    if p < s.len { p += 1; }
                }
            } else if !void_tag(name) {
                var tail = rblank(s,ne,end);
                if tail == ne || s[tail-1] != 47 {
                    depth += 1;
                    if depth > 64 { abort("document exceeds nesting limit"); }
                    parent = added;
                }
            }
        } else {
            let start = p;
            while p < s.len && s[p] != 60 { p += 1; }
            append_node(tree,make_node(2,parent,start,p));
        }
    }
}
fn hex(c: u8) -> i64 {
    if c >= 48 && c <= 57 { return (c-48) as i64; }
    let d = lower(c);
    if d >= 97 && d <= 102 { return (d-97) as i64+10; }
    return -1;
}
fn color(s: const u8[:]) -> i64 {
    if (s.len == 4 || s.len == 7) && s[0] == 35 {
        var x = 0;
        for i in s.len-1 {
            let v = hex(s[i+1]);
            if v < 0 { return -1; }
            if s.len == 4 { x = x*256 + 17*v; }
            else { x = x*16+v; }
        }
        return x;
    }
    if eq(s,"red") { return 16711680; }
    if eq(s,"black") { return 0; }
    if eq(s,"white") { return 16777215; }
    if eq(s,"blue") { return 255; }
    return -1;
}
struct Rule {
    selector_start: i64,
    selector_end: i64,
    body_start: i64,
    body_end: i64,
}
struct PaddingSide {
    value: i64,
    rank: i64,
}
struct Padding {
    top: PaddingSide,
    right: PaddingSide,
    bottom: PaddingSide,
    left: PaddingSide,
}
fn default_padding() -> Padding {
    let edge = PaddingSide{0,-1};
    return Padding{edge,edge,edge,edge};
}
struct DimensionBounds {
    min_width: PaddingSide,
    max_width: PaddingSide,
    min_height: PaddingSide,
    max_height: PaddingSide,
}
struct Cascade {
    st: Style,
    size_rank: i64,
    color_rank: i64,
    bold_rank: i64,
    display_rank: i64,
    display: i64, // -1 default, 0 none, 1 inline, 2 block
    background_rank: i64,
    background: i64, // -1 transparent
    width_rank: i64,
    width: i64, // -1 auto
    height_rank: i64,
    height: i64, // -1 auto
    padding: Padding,
    margin_left: PaddingSide,
    margin_right: PaddingSide,
    border_width: i64,
    border_color: i64,
    border_rank: i64,
    border_box: bool,
    box_sizing_rank: i64,
    bounds: DimensionBounds,
    align_rank: i64 = -1,
    inherited_align: i64 = 0,
    nowrap_rank: i64 = -1,
    inherited_nowrap: bool = false,
    visibility_rank: i64 = -1,
    visibility: i64 = -1, // inherit/unset, visible, hidden.
}
fn comment_end(s: const u8[:], start: i64, end: i64) -> i64 {
    var p = start+2;
    while p+1 < end {
        if s[p] == 42 && s[p+1] == 47 { return p+2; }
        p += 1;
    }
    return end;
}
fn css_blank(s: const u8[:], start: i64, end: i64) -> i64 {
    var p = blank(s,start,end);
    while p+1 < end && s[p] == 47 && s[p+1] == 42 {
        p = blank(s,comment_end(s,p,end),end);
    }
    return p;
}
// Locate the next unquoted delimiter. CSS declarations do not execute or load resources.
fn css_until(s: const u8[:], start: i64, end: i64, a: u8, b: u8) -> i64 {
    var p = start;
    var quote: u8 = 0;
    while p < end {
        let c = s[p];
        if quote != 0 {
            if c == 92 && p+1 < end { p += 2; continue; }
            if c == quote { quote = 0; }
        } else if c == 34 || c == 39 { quote = c; }
        else if c == 47 && p+1 < end && s[p+1] == 42 {
            p = comment_end(s,p,end); continue;
        } else if c == a || c == b { return p; }
        p += 1;
    }
    return end;
}
fn style_rules(s: const u8[:], start: i64, end: i64, rules: Rule[>..]&) {
    var p = css_blank(s,start,end);
    while p < end {
        let open = css_until(s,p,end,123,59);
        if open == end { break; }
        if s[open] == 59 { p = css_blank(s,open+1,end); continue; }
        var close = open+1;
        var depth = 1;
        var nested = false;
        while depth > 0 {
            close = css_until(s,close,end,123,125);
            if close == end { return; }
            if s[close] == 123 { depth += 1; nested = true; }
            else { depth -= 1; }
            if depth > 0 { close += 1; }
        }
        if s[p] != 64 && !nested && open-p <= 256 {
            if rules.len >= 256 { abort("document exceeds stylesheet rule limit"); }
            rules.push(Rule{p,open,open+1,close});
        }
        p = css_blank(s,close+1,end);
    }
}
fn exact(a: const u8[:], b: const u8[:]) -> bool {
    if a.len != b.len { return false; }
    for i in a.len { if a[i] != b[i] { return false; } }
    return true;
}
fn has_class(classes: const u8[:], target: const u8[:]) -> bool {
    var p = blank(classes,0,classes.len);
    while p < classes.len {
        let start = p;
        while p < classes.len && !whitespace(classes[p]) { p += 1; }
        if exact(classes[start..p],target) { return true; }
        p = blank(classes,p,classes.len);
    }
    return false;
}
fn ident_byte(c: u8) -> bool { return is_name(c) && c != 58; }
struct SelectorAttribute {
    next: i64,
    name_start: i64,
    name_end: i64,
    value_start: i64,
    value_end: i64,
    case_mode: i64, // 0 HTML default, 1 ASCII insensitive, 2 sensitive.
    op: u8, // 0 presence, ASCII first byte of the operator otherwise.
}
fn selector_identifier_start(s: const u8[:], start: i64, end: i64) -> bool {
    if start >= end { return false; }
    var p = start;
    if s[p] == 45 {
        p += 1;
        if p == end { return false; }
        if s[p] == 45 { return true; }
    }
    let c = lower(s[p]);
    return (c >= 97 && c <= 122) || c == 95;
}
fn parse_selector_attribute(s: const u8[:], start: i64, end: i64) -> SelectorAttribute {
    let bad = SelectorAttribute{-1,0,0,-1,-1,0,0};
    var p = blank(s,start+1,end);
    let name = p;
    if !selector_identifier_start(s,p,end) { return bad; }
    while p < end && ident_byte(s[p]) { p += 1; }
    let name_end = p;
    p = blank(s,p,end);
    if p == end { return bad; }
    if s[p] == 93 { return SelectorAttribute{p+1,name,name_end,-1,-1,0,0}; }
    let op = s[p];
    if op != 61 {
        if op != 126 && op != 124 && op != 94 && op != 36 && op != 42 { return bad; }
        p += 1;
        if p == end || s[p] != 61 { return bad; }
    }
    p = blank(s,p+1,end);
    if p == end { return bad; }
    let quote = s[p];
    var value = p;
    var right = p;
    if quote == 34 || quote == 39 {
        p += 1;
        value = p;
        while p < end && s[p] != quote {
            if s[p] == 92 || s[p] < 32 { return bad; }
            p += 1;
        }
        if p == end { return bad; }
        right = p;
        p += 1;
    } else {
        if !selector_identifier_start(s,p,end) { return bad; }
        while p < end && ident_byte(s[p]) { p += 1; }
        right = p;
    }
    let boundary = p;
    p = blank(s,p,end);
    var mode = 0;
    if p < end && p > boundary && (lower(s[p]) == 105 || lower(s[p]) == 115) {
        mode = 1;
        if lower(s[p]) == 115 { mode = 2; }
        p = blank(s,p+1,end);
    }
    if p == end || s[p] != 93 { return bad; }
    return SelectorAttribute{p+1,name,name_end,value,right,mode,op};
}
// A source-only attribute token. Keep selector matching and inspection on
// the same token boundaries; neither interprets projected text as markup.
struct AttributeToken {
    start: i64,
    end: i64,
    value_start: i64,
    value_end: i64,
}
fn next_source_attribute(html: const u8[:], end: i64, p: i64&) -> AttributeToken {
    p = blank(html,p,end);
    let start = p;
    while p < end && !whitespace(html[p]) && html[p] != 61 && html[p] != 47 { p += 1; }
    let right = p;
    if right == start {
        if p < end { p += 1; }
        return AttributeToken{start,right,start,right};
    }
    p = blank(html,p,end);
    var val = p;
    var last = p;
    if p < end && html[p] == 61 {
        p = blank(html,p+1,end);
        if p < end {
            let delimit = html[p];
            if delimit == 34 || delimit == 39 {
                p += 1;
                val = p;
                while p < end && html[p] != delimit { p += 1; }
                last = p;
                if p < end { p += 1; }
            } else {
                val = p;
                while p < end && !whitespace(html[p]) { p += 1; }
                last = p;
            }
        }
    }
    return AttributeToken{start,right,val,last};
}
fn selector_value_equal(a: const u8[:], b: const u8[:], fold: bool) -> bool {
    if fold { return eq(a,b); }
    return exact(a,b);
}
fn selector_attribute_value(raw: const u8[:], value: const u8[:], op: u8, fold: bool) -> bool {
    if op == 61 { return selector_value_equal(raw,value,fold); }
    if op == 124 {
        if raw.len < value.len { return false; }
        if raw.len > value.len && raw[value.len] != 45 { return false; }
        return selector_value_equal(raw[..value.len],value,fold);
    }
    if value.len == 0 || raw.len < value.len { return false; }
    if op == 94 { return selector_value_equal(raw[..value.len],value,fold); }
    if op == 36 { return selector_value_equal(raw[raw.len-value.len..],value,fold); }
    if op == 42 {
        // The source tag and selector compound bounds cap both sides of this scan.
        for i in raw.len-value.len+1 {
            if selector_value_equal(raw[i..i+value.len],value,fold) { return true; }
        }
        return false;
    }
    // ~= matches an entire CSS-whitespace-delimited word.
    var p = blank(raw,0,raw.len);
    while p < raw.len {
        let start = p;
        while p < raw.len && !whitespace(raw[p]) { p += 1; }
        if selector_value_equal(raw[start..p],value,fold) { return true; }
        p = blank(raw,p,raw.len);
    }
    return false;
}
fn selector_attribute_matches(html: const u8[:], n: Node, name: const u8[:], value: const u8[:], op: u8, mode: i64) -> bool {
    if n.tag_end < 0 { return false; }
    // Like the DOM parser, the first attribute wins.
    let end = n.tag_end;
    if end-n.end > 4096 { return false; }
    var p = n.end;
    while p < end {
        let attr = next_source_attribute(html,end,p);
        let matches = attr.end > attr.start && eq(html[attr.start..attr.end],name);
        if matches {
            if op == 0 { return true; }
            let raw = html[attr.value_start..attr.value_end];
            var decoded: u8[>..] = [];
            var i = 0;
            while i < raw.len {
                i += decode_text_byte(raw,i,decoded);
                if op == 61 && decoded.len > value.len { return false; }
            }
            let fold = mode == 1 || (mode == 0 && (eq(name,"type") || eq(name,"method")));
            return selector_attribute_value(decoded[0..],value,op,fold);
        }
    }
    return false;
}
// These structural pseudo-classes depend only on element siblings.
fn child_pseudo(s: const u8[:]) -> i64 {
    if eq(s,"first-child") { return 1; }
    if eq(s,"last-child") { return 2; }
    if eq(s,"only-child") { return 3; }
    return 0;
}
// Same-element CSS compounds: tag, *, .class, #id, attributes, and combinations.
fn match_selector(html: const u8[:], s: const u8[:], start: i64, end: i64, tree: const Node[:], id: i64) -> i64 {
    let n = tree[id];
    if n.kind != 1 { return -1; }
    let edge = rblank(s,start,end);
    var p = css_blank(s,start,edge);
    if p == edge || edge-p > 128 { return -1; }
    var score = 0;
    if s[p] == 42 { p += 1; }
    else if ident_byte(s[p]) {
        let a = p;
        while p < edge && ident_byte(s[p]) { p += 1; }
        if !eq(s[a..p],html[n.start..n.end]) { return -1; }
        score += 1;
    } else if s[p] != 46 && s[p] != 35 && s[p] != 91 && s[p] != 58 { return -1; }
    while p < edge {
        let sigil = s[p];
        if sigil == 91 {
            let attr = parse_selector_attribute(s,p,edge);
            if attr.next < 0 { return -1; }
            var value_start = 0;
            var value_end = 0;
            if attr.value_start >= 0 { value_start = attr.value_start; value_end = attr.value_end; }
            if !selector_attribute_matches(html,n,s[attr.name_start..attr.name_end],s[value_start..value_end],attr.op,attr.case_mode) { return -1; }
            score += 256;
            p = attr.next;
            continue;
        }
        if sigil != 46 && sigil != 35 && sigil != 58 { return -1; }
        p += 1;
        let a = p;
        while p < edge && ident_byte(s[p]) { p += 1; }
        if a == p { return -1; }
        if sigil == 58 {
            let pseudo = child_pseudo(s[a..p]);
            if pseudo == 0 { return -1; }
            if pseudo != 2 && n.previous_element >= 0 { return -1; }
            if pseudo != 1 && tree[n.parent].last_element != id { return -1; }
            score += 256;
        } else if sigil == 46 {
            if n.class_start < 0 || !has_class(html[n.class_start..n.class_end],s[a..p]) { return -1; }
            score += 256;
        } else {
            if n.id_start < 0 || !exact(html[n.id_start..n.id_end],s[a..p]) { return -1; }
            score += 65536;
        }
    }
    return score;
}
struct SelectorPart { start: i64, end: i64, relation: u8, }
fn selector_blank(s: const u8[:], start: i64, end: i64, comments: bool) -> i64 {
    if comments { return css_blank(s,start,end); }
    return blank(s,start,end);
}
// Parse one chain. Style lists are split by the caller; DOM queries accept
// one chain only. The language is a deliberately bounded CSS subset.
fn selector_chain(s: const u8[:], start: i64, end: i64, comments: bool, parts: SelectorPart[>..]&) -> bool {
    var p = selector_blank(s,start,end,comments);
    var relation: u8 = 0;
    while p < end {
        let first = p;
        if s[p] == 42 { p += 1; }
        else { while p < end && ident_byte(s[p]) { p += 1; } }
        while p < end && (s[p] == 35 || s[p] == 46 || s[p] == 91 || s[p] == 58) {
            if s[p] == 91 {
                let attr = parse_selector_attribute(s,p,end);
                if attr.next < 0 { return false; }
                p = attr.next;
                continue;
            }
            let sigil = s[p];
            p += 1;
            let name = p;
            while p < end && ident_byte(s[p]) { p += 1; }
            if p == name || (sigil == 58 && child_pseudo(s[name..p]) == 0) { return false; }
        }
        if p == first || parts.len == 8 || p-first > 128 { return false; }
        parts.push(SelectorPart{first,p,relation});
        var spaced = false;
        while p < end {
            if whitespace(s[p]) { spaced = true; p += 1; }
            else if comments && p+1 < end && s[p] == 47 && s[p+1] == 42 { p = comment_end(s,p,end); }
            else { break; }
        }
        if p == end { break; }
        relation = 0;
        if s[p] == 62 || s[p] == 43 || s[p] == 126 {
            relation = s[p];
            p = selector_blank(s,p+1,end,comments);
            if p == end { return false; }
        } else if !spaced { return false; }
    }
    return parts.len > 0;
}
// Compute each viable right-to-left frontier once per compound. For a
// transitive relation, reaching a previously visited node means its entire
// remaining chain has already been tested at this level.
fn selector_sibling_score(html: const u8[:], s: const u8[:], tree: const Node[:], id: i64, parts: const SelectorPart[:], last_score: i64) -> i64 {
    var frontier: i64[>..] = [id];
    var seen: i64[>..] = [];
    for i in id+1 { seen.push(0); }
    var score = last_score;
    var level = parts.len-1;
    while level > 0 {
        let relation = parts[level].relation;
        let part = parts[level-1];
        let sibling = relation == 43 || relation == 126;
        let transitive = relation == 0 || relation == 126;
        var next: i64[>..] = [];
        var part_score = -1;
        for i in frontier.len {
            let from = frontier[i];
            var node = tree[from].parent;
            if sibling { node = tree[from].previous_element; }
            while node > 0 && seen[node] != level {
                seen[node] = level;
                let one = match_selector(html,s,part.start,part.end,tree,node);
                if one >= 0 { next.push(node); part_score = one; }
                if !transitive { break; }
                if sibling { node = tree[node].previous_element; }
                else { node = tree[node].parent; }
            }
        }
        if part_score < 0 { return -1; }
        score += part_score;
        while frontier.len > 0 { frontier.pop(); }
        for i in next.len { frontier.push(next[i]); }
        level -= 1;
    }
    return score;
}
fn selector_score(html: const u8[:], s: const u8[:], tree: const Node[:], id: i64, parts: const SelectorPart[:]) -> i64 {
    if tree[id].kind != 1 { return -1; }
    let right = parts[parts.len-1];
    let last_score = match_selector(html,s,right.start,right.end,tree,id);
    if parts.len == 1 || last_score < 0 { return last_score; }
    for i in parts.len {
        if parts[i].relation == 43 || parts[i].relation == 126 {
            return selector_sibling_score(html,s,tree,id,parts,last_score);
        }
    }
    var ancestors: i64[>..] = [];
    var node = tree[id].parent;
    while node > 0 { ancestors.push(node); node = tree[node].parent; }
    if ancestors.len < parts.len-1 { return -1; }
    // Track viable prefixes at the last ancestor and at any earlier ancestor.
    // This avoids either exponential backtracking or greedy false negatives.
    var prior: i64[>..] = [];
    var earlier: i64[>..] = [];
    for i in parts.len-1 { prior.push(-1); earlier.push(-1); }
    var level = ancestors.len-1;
    while level >= 0 {
        var i = parts.len-2;
        while i >= 0 {
            let part = parts[i];
            var left = 0;
            if i > 0 {
                if part.relation == 62 { left = prior[i-1]; }
                else { left = earlier[i-1]; }
            }
            var score = -1;
            if left >= 0 {
                let one = match_selector(html,s,part.start,part.end,tree,ancestors[level]);
                if one >= 0 { score = left+one; }
            }
            prior[i] = score;
            if score >= 0 { earlier[i] = score; }
            i -= 1;
        }
        level -= 1;
    }
    var prefix = earlier[parts.len-2];
    if right.relation == 62 { prefix = prior[parts.len-2]; }
    if prefix < 0 { return -1; }
    return prefix+last_score;
}
fn best_selector(s: const u8[:], r: Rule, tree: const Node[:], id: i64) -> i64 {
    var p = r.selector_start;
    var best = -1;
    while p < r.selector_end {
        let end = css_until(s,p,r.selector_end,44,44);
        var parts: SelectorPart[>..] = [];
        if selector_chain(s,p,end,true,parts) {
            let score = selector_score(s,s,tree,id,parts[0..]);
            if score > best { best = score; }
        }
        p = end+1;
    }
    return best;
}
// Bounded nonnegative integer pixel lengths and unitless zero.
fn box_length(v: const u8[:]) -> i64 {
    if eq(v,"0") { return 0; }
    if v.len < 3 || v.len > 6 || !at(v,v.len-2,"px") { return -1; }
    var n = 0;
    for i in v.len-2 {
        if v[i] < 48 || v[i] > 57 { return -1; }
        n = n*10+(v[i]-48) as i64;
    }
    if n > 4096 { return -1; }
    return n;
}
fn padding_side(side: PaddingSide&, v: i64, rank: i64) {
    if v >= 0 && rank >= side.rank { side.value = v; side.rank = rank; }
}
fn margin_length(v: const u8[:]) -> i64 {
    if eq(v,"auto") { return -2; }
    return box_length(v);
}
fn margin_side(side: PaddingSide&, v: i64, rank: i64) {
    if v != -1 && rank >= side.rank { side.value = v; side.rank = rank; }
}
// Negative values and vertical spacing/collapse are outside this subset.
fn apply_spacing(c: Cascade&, v: const u8[:], rank: i64, margin: bool) {
    var values: i64[>..] = [];
    var p = 0;
    while p < v.len {
        let start = p;
        while p < v.len && !whitespace(v[p]) { p += 1; }
        var value = box_length(v[start..p]);
        if margin { value = margin_length(v[start..p]); }
        if value == -1 || values.len == 4 { return; }
        values.push(value);
        p = css_blank(v,p,v.len);
    }
    if values.len == 0 { return; }
    var right = values[0];
    var bottom = values[0];
    if values.len > 1 { right = values[1]; }
    if values.len > 2 { bottom = values[2]; }
    var left = right;
    if values.len > 3 { left = values[3]; }
    if margin {
        if values[0] > 0 || bottom > 0 { return; }
        margin_side(c.margin_left,left,rank);
        margin_side(c.margin_right,right,rank);
    } else {
        padding_side(c.padding.top,values[0],rank);
        padding_side(c.padding.right,right,rank);
        padding_side(c.padding.bottom,bottom,rank);
        padding_side(c.padding.left,left,rank);
    }
}
// Uniform block border: an explicit bounded pixel width, solid style,
// and optionally a color. Invalid shorthands do not replace the cascade.
fn apply_border(c: Cascade&, v: const u8[:], rank: i64) {
    if rank < c.border_rank { return; }
    if eq(v,"none") {
        c.border_width = 0;
        c.border_color = -1;
        c.border_rank = rank;
        return;
    }
    var p = 0;
    var width = -1;
    var ink = -1;
    var has_color = false;
    var solid = false;
    while p < v.len {
        let start = p;
        while p < v.len && !whitespace(v[p]) { p += 1; }
        let token = v[start..p];
        let length = box_length(token);
        let shade = color(token);
        if length >= 0 && width < 0 { width = length; }
        else if eq(token,"solid") && !solid { solid = true; }
        else if !has_color && (shade >= 0 || eq(token,"currentColor") || eq(token,"transparent")) {
            has_color = true;
            ink = shade;
            if eq(token,"transparent") { ink = -2; }
        } else { return; }
        p = css_blank(v,p,v.len);
    }
    if width < 0 || !solid { return; }
    c.border_width = width;
    c.border_color = ink;
    c.border_rank = rank;
}
fn unbounded_dimensions() -> DimensionBounds {
    let edge = PaddingSide{-1,-1};
    return DimensionBounds{edge,edge,edge,edge};
}
fn dimension_bound(side: PaddingSide&, v: const u8[:], rank: i64, unset: const u8[:]) {
    if rank < side.rank { return; }
    let limit = box_length(v);
    if limit >= 0 || eq(v,unset) { side.value = limit; side.rank = rank; }
}
fn content_dimension(length: i64, inset: i64) -> i64 {
    if length <= inset { return 0; }
    return length-inset;
}
fn clamp_content_dimension(size: i64, minimum: i64, maximum: i64, inset: i64) -> i64 {
    var result = size;
    if maximum >= 0 {
        let limit = content_dimension(maximum,inset);
        if result > limit { result = limit; }
    }
    if minimum >= 0 {
        let limit = content_dimension(minimum,inset);
        if result < limit { result = limit; }
    }
    return result;
}
fn apply_css(s: const u8[:], c: Cascade&, specificity: i64) {
    var start = css_blank(s,0,s.len);
    while start < s.len {
        let end = css_until(s,start,s.len,59,59);
        let sep = css_until(s,start,end,58,58);
        if sep < end {
            let k1 = rblank(s,start,sep);
            let v0 = css_blank(s,sep+1,end);
            var v1 = rblank(s,v0,end);
            var rank = specificity;
            let bang = css_until(s,v0,v1,33,33);
            if bang < v1 {
                let keyword = css_blank(s,bang+1,v1);
                if eq(s[keyword..v1],"important") {
                    v1 = rblank(s,v0,bang);
                    rank += 67108864;
                }
            }
            let key = s[start..k1];
            let v = s[v0..v1];
            if eq(key,"color") && rank >= c.color_rank {
                let value = color(v);
                if value >= 0 { c.st.color = value; c.color_rank = rank; }
            } else if eq(key,"background-color") && rank >= c.background_rank {
                let value = color(v);
                if value >= 0 || eq(v,"transparent") { c.background = value; c.background_rank = rank; }
            } else if eq(key,"text-align") && rank >= c.align_rank {
                var value = -1;
                if eq(v,"left") || eq(v,"start") || eq(v,"initial") { value = 0; }
                else if eq(v,"center") { value = 1; }
                else if eq(v,"right") || eq(v,"end") { value = 2; }
                else if eq(v,"inherit") || eq(v,"unset") { value = c.inherited_align; }
                if value >= 0 { c.st.align = value; c.align_rank = rank; }
            } else if eq(key,"white-space") && rank >= c.nowrap_rank {
                if eq(v,"nowrap") {
                    c.st.nowrap = true;
                    c.nowrap_rank = rank;
                } else if eq(v,"normal") || eq(v,"initial") {
                    c.st.nowrap = false;
                    c.nowrap_rank = rank;
                } else if eq(v,"inherit") || eq(v,"unset") {
                    c.st.nowrap = c.inherited_nowrap;
                    c.nowrap_rank = rank;
                }
            } else if eq(key,"visibility") && rank >= c.visibility_rank {
                var value = -2;
                if eq(v,"hidden") { value = 1; }
                else if eq(v,"visible") || eq(v,"initial") { value = 0; }
                else if eq(v,"inherit") || eq(v,"unset") { value = -1; }
                if value != -2 { c.visibility = value; c.visibility_rank = rank; }
            } else if eq(key,"font-weight") && rank >= c.bold_rank {
                if eq(v,"bold") || eq(v,"700") { c.st.bold = true; c.bold_rank = rank; }
                else if eq(v,"normal") || eq(v,"400") { c.st.bold = false; c.bold_rank = rank; }
            } else if eq(key,"font-size") && rank >= c.size_rank && v.len >= 3 && v.len <= 5 && at(v,v.len-2,"px") {
                var size = 0;
                for i in v.len-2 {
                    if v[i] < 48 || v[i] > 57 { size = 0; break; }
                    size = size*10 + (v[i]-48) as i64;
                }
                if size >= 8 && size <= 72 { c.st.size = size; c.size_rank = rank; }
            } else if eq(key,"box-sizing") && rank >= c.box_sizing_rank {
                if eq(v,"border-box") || eq(v,"content-box") {
                    c.border_box = eq(v,"border-box");
                    c.box_sizing_rank = rank;
                }
            } else if eq(key,"border") {
                apply_border(c,v,rank);
            } else if eq(key,"padding") {
                apply_spacing(c,v,rank,false);
            } else if eq(key,"margin") {
                apply_spacing(c,v,rank,true);
            } else if eq(key,"margin-left") {
                margin_side(c.margin_left,margin_length(v),rank);
            } else if eq(key,"margin-right") {
                margin_side(c.margin_right,margin_length(v),rank);
            } else if eq(key,"padding-top") {
                padding_side(c.padding.top,box_length(v),rank);
            } else if eq(key,"padding-right") {
                padding_side(c.padding.right,box_length(v),rank);
            } else if eq(key,"padding-bottom") {
                padding_side(c.padding.bottom,box_length(v),rank);
            } else if eq(key,"padding-left") {
                padding_side(c.padding.left,box_length(v),rank);
            } else if eq(key,"min-width") {
                dimension_bound(c.bounds.min_width,v,rank,"auto");
            } else if eq(key,"max-width") {
                dimension_bound(c.bounds.max_width,v,rank,"none");
            } else if eq(key,"min-height") {
                dimension_bound(c.bounds.min_height,v,rank,"auto");
            } else if eq(key,"max-height") {
                dimension_bound(c.bounds.max_height,v,rank,"none");
            } else if eq(key,"width") && rank >= c.width_rank {
                let value = box_length(v);
                if value >= 0 || eq(v,"auto") { c.width = value; c.width_rank = rank; }
            } else if eq(key,"height") && rank >= c.height_rank {
                let value = box_length(v);
                if value >= 0 || eq(v,"auto") { c.height = value; c.height_rank = rank; }
            } else if eq(key,"display") && rank >= c.display_rank {
                if eq(v,"none") { c.display = 0; c.display_rank = rank; }
                else if eq(v,"inline") { c.display = 1; c.display_rank = rank; }
                else if eq(v,"block") { c.display = 2; c.display_rank = rank; }
            }
        }
        if end == s.len { break; }
        start = css_blank(s,end+1,s.len);
    }
}

fn number(out: u8[>..]&, x: i64) {
    var p = 1;
    while x/p >= 10 { p *= 10; }
    while p > 0 { out.push((48+x/p%10) as u8); p /= 10; }
}
fn rgb(out: u8[>..]&, c: i64) {
    out.push(35);
    var n = 1048576;
    while n > 0 {
        let d = c/n%16;
        out.push("0123456789abcdef"[d]);
        n /= 16;
    }
}
// Position the completed line once, after wrapping, before the next block paints.
fn align_line(p: Paint&, paint: PaintOp[>..]&, box: LayoutBox&) {
    if p.line_first < 0 { return; }
    let spare = p.right-p.x;
    var dx = 0;
    if spare > 0 && p.align == 1 { dx = spare/2; }
    if spare > 0 && p.align == 2 { dx = spare; }
    if dx != 0 {
        for i in paint.len-p.line_first { paint[p.line_first+i].x += dx; }
    }
    if box.found && box.line_first == p.line_first {
        box.content.x += dx;
        box.padding.x += dx;
        box.border.x += dx;
        box.margin.x += dx;
        box.line_first = -1;
    }
}
fn new_line(p: Paint&, fallback: i64, paint: PaintOp[>..]&, box: LayoutBox&) {
    align_line(p,paint,box);
    var height = p.line_height;
    if height == 0 { height = fallback; }
    p.x = p.left;
    p.y += height+8;
    p.pending_space = 0;
    p.space_wrap = false;
    p.line_height = 0;
    p.line_first = -1;
    p.line_lift = 0;
    p.can_wrap = false;
}
fn entity_length(s: const u8[:], i: i64) -> i64 {
    if at(s,i,"&lt;") || at(s,i,"&gt;") { return 4; }
    if at(s,i,"&amp;") { return 5; }
    if at(s,i,"&quot;") || at(s,i,"&nbsp;") { return 6; }
    return 0;
}
struct Fragment {
    start: i64,
    end: i64,
    width: i64,
    style: Style,
    literal: bool,
    control: i64,
}
fn draw_fragment(out: u8[>..]&, s: const u8[:], p: Paint&, st: Style, literal: bool) {
    out.append("<text x=\""); number(out,p.x); out.append("\" y=\""); number(out,p.y);
    out.append("\" font-size=\""); number(out,st.size); out.append("\" fill=\""); rgb(out,st.color);
    if st.bold { out.append("\" font-weight=\"bold"); }
    if literal { out.append("\" xml:space=\"preserve"); }
    out.append("\">");
    var j = 0;
    while j < s.len {
        let c = s[j];
        if c == 38 && !literal {
            if at(s,j,"&amp;") { out.append("&amp;"); j += 5; continue; }
            if at(s,j,"&lt;") { out.append("&lt;"); j += 4; continue; }
            if at(s,j,"&gt;") { out.append("&gt;"); j += 4; continue; }
            if at(s,j,"&quot;") { out.push(34); j += 6; continue; }
            if at(s,j,"&nbsp;") { out.append("&#160;"); j += 6; continue; }
            out.append("&amp;");
        } else if c == 38 { out.append("&amp;"); }
        else if c == 60 { out.append("&lt;"); }
        else if c == 62 { out.append("&gt;"); }
        else if c >= 32 { out.push(c); }
        j += 1;
    }
    out.append("</text>\n");
}

struct PaintOp {
    start: i64,
    end: i64,
    x: i64,
    y: i64,
    style: Style,
    height: i64, // Rectangle height when start < 0.
    width: i64,
    literal: bool, // Text offset in the control value arena.
    control: i64, // Original fixture node, or -1 for non-controls.
    raster_width: i64 = 0,
    raster_height: i64 = 0,
}
fn flush_word(paint: PaintOp[>..]&, p: Paint&, word: Fragment[>..]&, box: LayoutBox&) {
    if word.len == 0 { return; }
    var width = 0;
    for f in word { width += f.width; }
    if p.x > p.left && (p.space_wrap || (p.can_wrap && !word[0].style.nowrap)) && p.x+p.pending_space+width > p.right { new_line(p,word[0].style.size,paint,box); }
    p.x += p.pending_space;
    p.pending_space = 0;
    p.space_wrap = false;
    p.can_wrap = false;
    if p.line_first < 0 { p.line_first = paint.len; }
    for f in word {
        if f.style.size > p.line_height { p.line_height = f.style.size; }
        paint.push(PaintOp{f.start,f.end,p.x,p.y+p.line_lift,f.style,f.style.size,f.width,f.literal,f.control});
        p.x += f.width;
    }
    word.clear();
}

fn collect_text(paint: PaintOp[>..]&, source: const u8[:], offset: i64, end: i64, p: Paint&, st: Style, word: Fragment[>..]&, box: LayoutBox&, literal: bool, control: i64) {
    let s = source[offset..end];
    var i = 0;
    while i < s.len {
        if whitespace(s[i]) {
            flush_word(paint,p,word,box);
            if p.x > p.left && p.pending_space == 0 {
                p.pending_space = st.size/2;
                p.space_wrap = !st.nowrap;
            }
            i = blank(s,i,s.len);
            continue;
        }
        let start = i;
        var glyphs = 0;
        while i < s.len && !whitespace(s[i]) {
            var entity = 0;
            if !literal && s[i] == 38 { entity = entity_length(s,i); }
            if entity > 0 { glyphs += 1; i += entity; }
            else {
                if s[i] >= 32 && (s[i] < 128 || s[i] >= 192) { glyphs += 1; }
                i += 1;
            }
        }
        if glyphs == 0 { continue; }
        word.push(Fragment{offset+start,offset+i,glyphs*(st.size/2),st,literal,control});
    }
}
fn skip_rendered_element(name: const u8[:]) -> bool {
    return eq(name,"head") || eq(name,"title") || eq(name,"style") || eq(name,"script") || eq(name,"template") || eq(name,"svg");
}
fn heading_tag(name: const u8[:]) -> bool {
    return name.len == 2 && lower(name[0]) == 104 && name[1] >= 49 && name[1] <= 54;
}
fn block_tag(name: const u8[:], display: i64) -> bool {
    return display == 2 || (display < 0 && (heading_tag(name) || eq(name,"p") || eq(name,"div") || eq(name,"section") || eq(name,"li")));
}
fn compute_cascade(s: const u8[:], rules: const Rule[:], tree: const Node[:], id: i64, st: Style) -> Cascade {
    let n = tree[id];
    var c = Cascade{st,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,default_padding(),PaddingSide{0,-1},PaddingSide{0,-1},0,-1,-1,false,-1,unbounded_dimensions()};
    c.inherited_align = st.align;
    c.inherited_nowrap = st.nowrap;
    for r in rules {
        let score = best_selector(s,r,tree,id);
        if score >= 0 { apply_css(s[r.body_start..r.body_end],c,score); }
    }
    if n.style_start >= 0 { apply_css(s[n.style_start..n.style_end],c,16777216); }
    if c.visibility >= 0 { c.st.invisible = c.visibility == 1; }
    return c;
}
fn paint_input(s: const u8[:], tree: const Node[:], id: i64, st: Style, p: Paint&, paint: PaintOp[>..]&, box: LayoutBox&, literals: u8[>..]&, edits: const FieldEdit[:], field_bytes: const u8[:]) {
    if p.x > p.left && !st.nowrap && p.x+p.pending_space+176 > p.right { new_line(p,16,paint,box); }
    p.x += p.pending_space;
    p.pending_space = 0;
    p.space_wrap = false;
    p.can_wrap = false;
    if p.line_first < 0 { p.line_first = paint.len; }
    let top = p.y+p.line_lift-16;
    paint.push(PaintOp{-1,-1,p.x,top,Style{0,7566195,false,0,false,st.invisible},24,176,false,id});
    var background = 16777215;
    if field_readonly(s,tree,id) { background = 15790320; }
    paint.push(PaintOp{-1,-1,p.x+1,top+1,Style{0,background,false,0,false,st.invisible},22,174,false,id});
    let start = literals.len;
    append_field_value(s,tree[id],edits,field_bytes,field_slot(edits,id),literals);
    // Keep at most 20 glyph cells, without cutting in the middle of UTF-8.
    var cursor = start;
    var cells = 0;
    while cursor < literals.len && cells < 20 {
        let c = literals[cursor];
        cursor += 1;
        if c >= 192 {
            while cursor < literals.len && literals[cursor] >= 128 && literals[cursor] < 192 { cursor += 1; }
        }
        cells += 1;
    }
    while literals.len > cursor { literals.pop(); }
    if cursor > start { paint.push(PaintOp{start,cursor,p.x+8,p.y+p.line_lift,Style{16,1513239,false,0,false,st.invisible},16,(cells*8),true,id}); }
    if p.line_height < 24 { p.line_height = 24; }
    p.x += 176;
}
// A validated, byte-backed image in a trusted browse bundle. Offsets
// address stdin, never a file, and the payload has exactly width*height*3 bytes.
struct RasterRef {
    path_start: i64,
    path_end: i64,
    rgb_start: i64,
    width: i64,
    height: i64,
}

fn raster_path(path: const u8[:]) -> bool {
    if path.len < 5 || path.len > 192 || !exact(path[path.len-4..],".ppm") { return false; }
    var start = 0;
    if path[0] == 47 { start = 1; }
    for i in path.len {
        if i < start { continue; }
        if !path_byte(path[i]) { return false; }
        if path[i] == 47 {
            if i == start || exact(path[start..i],".") || exact(path[start..i],"..") { return false; }
            start = i+1;
        }
    }
    return true;
}

fn raster_id(bundle: const u8[:], images: const RasterRef[:], base: const u8[:], path: const u8[:]) -> i64 {
    if !raster_path(path) { return -1; }
    var prefix = 0;
    if path[0] != 47 {
        prefix = base.len;
        while prefix > 0 && base[prefix-1] != 47 { prefix -= 1; }
    }
    for i in images.len {
        let r = images[i];
        let key = bundle[r.path_start..r.path_end];
        if key.len != prefix+path.len { continue; }
        if exact(key[0..prefix],base[0..prefix]) && exact(key[prefix..],path) { return i; }
    }
    return -1;
}

fn paint_bundled_image(bundle: const u8[:], image: RasterRef, box: Rectangle, st: Style, paint: PaintOp[>..]&, literals: u8[>..]&) {
    let count = image.width*image.height;
    let offset = literals.len;
    literals.append(bundle[image.rgb_start..image.rgb_start+3*count]);
    // start == -2 marks a raster payload; end is its RGB arena offset.
    paint.push(PaintOp{-2,offset,box.x,box.y,st,box.height,box.width,true,-1,image.width,image.height});
}

fn lift_inline_line(p: Paint&, paint: PaintOp[>..]&, box: LayoutBox&, lift: i64) {
    if lift <= p.line_lift { return; }
    let delta = lift-p.line_lift;
    for i in paint.len-p.line_first { paint[p.line_first+i].y += delta; }
    if box.found && box.line_first == p.line_first {
        box.content.y += delta;
        box.padding.y += delta;
        box.border.y += delta;
        box.margin.y += delta;
    }
    p.line_lift = lift;
}

fn inline_fill(paint: PaintOp[>..]&, frame: Rectangle, color: i64) {
    if frame.width > 0 && frame.height > 0 {
        paint.push(PaintOp{-1,-1,frame.x,frame.y,Style{0,color,false},frame.height,frame.width,false,-1});
    }
}

fn layout_inline_raster(bundle: const u8[:], image: RasterRef, p: Paint&, st: Style, paint: PaintOp[>..]&, word: Fragment[>..]&, literals: u8[>..]&, box: LayoutBox&, id: i64, w: i64, h: i64, spacing: Padding, border_width: i64, border_color: i64, background: i64, ml: i64, mr: i64) {
    let l = if ml > 0 { ml } else { 0 };
    let r = if mr > 0 { mr } else { 0 };
    let b = border_width;
    let pw = w+spacing.left.value+spacing.right.value;
    let ph = h+spacing.top.value+spacing.bottom.value;
    let ow = pw+2*b;
    let oh = ph+2*b;
    flush_word(paint,p,word,box);
    if p.x > p.left && !st.nowrap && p.x+p.pending_space+l+ow+r > p.right { new_line(p,st.size,paint,box); }
    p.x += p.pending_space;
    p.pending_space = 0;
    p.space_wrap = false;
    if p.line_first < 0 { p.line_first = paint.len; }
    // A taller replaced element moves the shared baseline down. Rebase
    // earlier paint and any requested geometry from this line, not other lines.
    lift_inline_line(p,paint,box,oh-st.size);
    let border = Rectangle{p.x+l,p.y+p.line_lift-oh,ow,oh};
    let padding = Rectangle{border.x+b,border.y+b,pw,ph};
    let content = Rectangle{padding.x+spacing.left.value,padding.y+spacing.top.value,w,h};
    if !st.invisible && background >= 0 { inline_fill(paint,border,background); }
    if !st.invisible && b > 0 && border_color != -2 {
        let c = if border_color >= 0 { border_color } else { st.color };
        inline_fill(paint,Rectangle{border.x,border.y,ow,b},c);
        inline_fill(paint,Rectangle{border.x,border.y+oh-b,ow,b},c);
        inline_fill(paint,Rectangle{border.x,border.y+b,b,ph},c);
        inline_fill(paint,Rectangle{border.x+ow-b,border.y+b,b,ph},c);
    }
    if w > 0 && h > 0 { paint_bundled_image(bundle,image,content,st,paint,literals); }
    if box.node == id {
        box.border = border;
        box.padding = padding;
        box.content = content;
        box.margin = Rectangle{p.x,border.y,ow+l+r,oh};
        box.found = true;
        box.line_first = p.line_first;
    }
    if oh > p.line_height { p.line_height = oh; }
    if st.size > p.line_height { p.line_height = st.size; }
    p.x += l+ow+r;
    p.can_wrap = !st.nowrap;
}

recursive fn layout(s: const u8[:], tree: const Node[:], rules: const Rule[:], id: i64, parent_button: i64, p: Paint&, inherited: Style, paint: PaintOp[>..]&, word: Fragment[>..]&, literals: u8[>..]&, edits: const FieldEdit[:], field_bytes: const u8[:], text_edits: const FieldEdit[:], text_bytes: const u8[:], box: LayoutBox&, bundle: const u8[:], images: const RasterRef[:], base: const u8[:], image_pixels: i64&) {
    let n = tree[id];
    if n.kind == 2 { collect_text(paint,s,n.start,n.end,p,inherited,word,box,false,parent_button); return; }
    if n.kind == 3 {
        let start = literals.len;
        literals.append(s[n.start..n.end]);
        collect_text(paint,literals[0..],start,literals.len,p,inherited,word,box,true,parent_button);
        return;
    }
    let name = s[n.start..n.end];
    if n.hidden || skip_rendered_element(name) { return; }
    var st = inherited;
    let heading = heading_tag(name);
    if heading { st.size = 38 - ((name[1]-49) as i64)*4; st.bold = true; }
    if eq(name,"strong") || eq(name,"b") { st.bold = true; }
    if eq(name,"a") { st.color = 2171312; }
    var display = -1;
    var background = -1;
    var width = -1;
    var height = -1;
    var spacing = default_padding();
    var margin_left = 0;
    var margin_right = 0;
    var border_width = 0;
    var border_color = -1;
    var border_box = false;
    var bounds = unbounded_dimensions();
    if n.kind == 1 {
        let c = compute_cascade(s,rules,tree,id,st);
        if c.display == 0 { return; }
        display = c.display;
        background = c.background;
        width = c.width;
        height = c.height;
        spacing = c.padding;
        margin_left = c.margin_left.value;
        margin_right = c.margin_right.value;
        border_width = c.border_width;
        border_color = c.border_color;
        border_box = c.border_box;
        bounds = c.bounds;
        st = c.st;
    }
    var asset = -1;
    var raster_width = 0;
    var raster_height = 0;
    if eq(name,"img") {
        if n.src_start < 0 || images.len == 0 { return; }
        asset = raster_id(bundle,images,base,s[n.src_start..n.src_end]);
        if asset < 0 { return; }
        let image = images[asset];
        let h_inset = if border_box { spacing.left.value+spacing.right.value+2*border_width } else { 0 };
        let v_inset = if border_box { spacing.top.value+spacing.bottom.value+2*border_width } else { 0 };
        raster_width = if width >= 0 { content_dimension(width,h_inset) } else { image.width };
        raster_height = if height >= 0 { content_dimension(height,v_inset) } else { image.height };
        // One explicit axis preserves the intrinsic ratio, rounded to whole pixels.
        // When the explicit axis is constrained, derive from the constrained size.
        if width < 0 && height >= 0 {
            raster_height = clamp_content_dimension(raster_height,bounds.min_height.value,bounds.max_height.value,v_inset);
            raster_width = (raster_height*image.width+image.height/2)/image.height;
        }
        raster_width = clamp_content_dimension(raster_width,bounds.min_width.value,bounds.max_width.value,h_inset);
        if height < 0 { raster_height = (raster_width*image.height+image.width/2)/image.width; }
        raster_height = clamp_content_dimension(raster_height,bounds.min_height.value,bounds.max_height.value,v_inset);
        if raster_width > 0 && raster_height > 0 {
            // Charge the larger footprint, bounding both copying and scaled paint work.
            var count = image.width*image.height;
            if raster_width*raster_height > count { count = raster_width*raster_height; }
            if image_pixels+count > 65536 { return; }
            image_pixels += count;
        }
        if display == 1 {
            layout_inline_raster(bundle,image,p,st,paint,word,literals,box,id,raster_width,raster_height,spacing,border_width,border_color,background,margin_left,margin_right);
            return;
        }
        width = raster_width+h_inset;
        height = raster_height+v_inset;
    }
    let is_block = asset >= 0 || block_tag(name,display);
    if eq(name,"br") { flush_word(paint,p,word,box); new_line(p,st.size,paint,box); return; }
    let parent_left = p.left;
    let parent_right = p.right;
    let parent_align = p.align;
    var box_width = parent_right-parent_left;
    var block_start = p.y;
    var block_left = parent_left;
    if is_block {
        flush_word(paint,p,word,box);
        if p.x != p.left || p.can_wrap { new_line(p,st.size,paint,box); }
        block_start = p.y;
        p.align = st.align;
        let horizontal_inset = spacing.left.value+spacing.right.value+2*border_width;
        let auto_left = margin_left == -2;
        let auto_right = margin_right == -2;
        if auto_left { margin_left = 0; }
        if auto_right { margin_right = 0; }
        let available = box_width-margin_left-margin_right-horizontal_inset;
        var inset = 0;
        if border_box { inset = horizontal_inset; }
        var content_width = content_dimension(available,0);
        if width >= 0 { content_width = content_dimension(width,inset); }
        let unclamped_width = content_width;
        content_width = clamp_content_dimension(content_width,bounds.min_width.value,bounds.max_width.value,inset);
        if width >= 0 || content_width != unclamped_width {
            let spare = available-content_width;
            if spare > 0 {
                if auto_left && auto_right { margin_left = spare/2; margin_right = spare-margin_left; }
                else if auto_left { margin_left = spare; }
                else if auto_right { margin_right = spare; }
            } else if auto_right {
                margin_right = spare;
            }
        }
        box_width = content_width+horizontal_inset;
        block_left = parent_left+margin_left;
        p.left = block_left+border_width+spacing.left.value;
        p.x = p.left;
        p.right = p.left+content_width;
        p.y += border_width+spacing.top.value;
    }
    var background_index = -1;
    var top = block_start-st.size;
    if top < 0 { top = 0; }
    if is_block && !st.invisible && background >= 0 {
        // Reserve the paint position before laying out descendants.
        background_index = paint.len;
        paint.push(PaintOp{-1,-1,block_left,top,Style{0,background,false},0,box_width,false,-1});
    }
    var border_index = -1;
    if is_block && !st.invisible && border_width > 0 && border_color != -2 {
        border_index = paint.len;
        var ink = border_color;
        if ink < 0 { ink = st.color; }
        for i in 4 {
            paint.push(PaintOp{-1,-1,block_left,top,Style{0,ink,false},0,box_width,false,-1});
        }
    }
    if plain_input(s,n) {
        flush_word(paint,p,word,box);
        let frame = paint.len;
        paint_input(s,tree,id,st,p,paint,box,literals,edits,field_bytes);
        if box.node == id && !is_block {
            let outer = paint[frame];
            let inner = paint[frame+1];
            box.border = Rectangle{outer.x,outer.y,outer.width,outer.height};
            box.padding = Rectangle{inner.x,inner.y,inner.width,inner.height};
            box.content = box.padding;
            box.margin = box.border;
            box.found = true;
            box.line_first = p.line_first;
        }
    }
    var button = parent_button;
    if eq(name,"button") { button = if st.invisible { -1 } else { id }; }
    let text_slot = field_slot(text_edits,id);
    if asset >= 0 {
        if raster_width > 0 && raster_height > 0 {
            let frame = Rectangle{p.left,p.y-st.size,raster_width,raster_height};
            paint_bundled_image(bundle,images[asset],frame,st,paint,literals);
        }
    } else if text_slot >= 0 {
        let start = literals.len;
        let offset = 192*text_slot;
        literals.append(text_bytes[offset..offset+text_edits[text_slot].len]);
        collect_text(paint,literals[0..],start,literals.len,p,st,word,box,true,button);
    } else {
        var child = n.first;
        while child >= 0 {
            layout(s,tree,rules,child,button,p,st,paint,word,literals,edits,field_bytes,text_edits,text_bytes,box,bundle,images,base,image_pixels);
            child = tree[child].next;
        }
    }
    if is_block {
        flush_word(paint,p,word,box);
        if p.x != p.left || p.can_wrap { new_line(p,st.size,paint,box); }
        // An explicit content height advances sibling flow without clipping descendants.
        let content_top = block_start+border_width+spacing.top.value;
        var inset = 0;
        if border_box { inset = spacing.top.value+spacing.bottom.value+2*border_width; }
        var content_height = p.y-content_top;
        if height >= 0 { content_height = content_dimension(height,inset); }
        content_height = clamp_content_dimension(content_height,bounds.min_height.value,bounds.max_height.value,inset);
        p.y = content_top+content_height;
        p.y += spacing.bottom.value+border_width;
        let box_top = block_start-st.size;
        let box_height = p.y-block_start;
        if border_index >= 0 {
            let b = border_width;
            paint[border_index].y = box_top;
            paint[border_index].height = b;
            paint[border_index+1].y = box_top+box_height-b;
            paint[border_index+1].height = b;
            paint[border_index+2].y = box_top+b;
            paint[border_index+2].height = box_height-2*b;
            paint[border_index+2].width = b;
            paint[border_index+3].x = block_left+box_width-b;
            paint[border_index+3].y = box_top+b;
            paint[border_index+3].height = box_height-2*b;
            paint[border_index+3].width = b;
        }
        if box.node == id {
            box.border = Rectangle{block_left,box_top,box_width,box_height};
            box.margin = Rectangle{block_left-margin_left,box_top,box_width+margin_left+margin_right,box_height};
            box.padding = Rectangle{block_left+border_width,box_top+border_width,box_width-2*border_width,box_height-2*border_width};
            box.content = Rectangle{p.left,box_top+border_width+spacing.top.value,p.right-p.left,content_height};
            box.found = true;
        }
        p.left = parent_left;
        p.x = p.left;
        p.right = parent_right;
        p.align = parent_align;
    }
    if background_index >= 0 && p.y > block_start {
        paint[background_index].height = p.y-st.size-top;
    }
}
fn stylesheet_active(s: const u8[:], tree: const Node[:], owner: i64) -> bool {
    var p = owner;
    while p > 0 {
        let n = tree[p];
        let name = s[n.start..n.end];
        if eq(name,"template") || eq(name,"svg") || eq(name,"math") { return false; }
        p = n.parent;
    }
    return true;
}
// Kitesurf Bitmap: rasterized from DejaVu Sans Mono; see FONT-LICENSE.
fn bitmap_rows() -> const u8[:] {
    return "00000000000000000000000000000000101010101010001010000000000028282800000000000000000000000014147e2c28fe4850000000000010387450301c16543c101000000060909066184c12120c00000000003860602070dace4c7e000000000010101000000000000000000000081810103030301010180800000020101018181818181010200000000010543838541000000000000000000000101010fe1010100000000000000000000000001810300000000000000000003800000000000000000000000000000010100000000000040c081810102020604000000000386c44465646446c38000000000078181818181818187e0000000000384c0404081830607c0000000000384c040c380c04447800000000000c1c3c2c6c4cfe0c0c00000000007c4040780c04044c78000000000038644078644444643800000000007c040c080818103020000000000038644464386446643c0000000000386c44446e3c044c380000000000000000101000001010000000000000000010100000181030000000000000061c60601c0600000000000000000000fe00fe000000000000000000c0700e0e78c0000000000000384c040810100010100000000000003c66c29eb2b29e40603c000000183828286c647c46c20000000000784444447c4446467c00000000003c644040404040643c0000000000784c44464646444c7800000000007c4040407c4040407e00000000007e6060607c6060606000000000003c6440404e4646663c0000000000464646467e4646464600000000007c101010101010107c00000000003c0c0c0c0c0c0c48780000000000464c587070584c4446000000000060606060606060607e0000000000c6e6eeeeded6c6c6c6000000000066666656565e4e4e460000000000386c44464646446c3800000000007c4646467c404040400000000000386c44464646446c380c04000000784c444c784c444642000000000038644060380406443c0000000000fe101010101010101000000000004444444444444464380000000000c64644646c2828381800000000008282d2da7e6e6c6c6400000000004664283818382c44c60000000000c6442c38181010101000000000007e040c08183020607e0000000018101010101010101010180000000040602020101018080c04000000381818181818181818183800000000182c4400000000000000000000000000000000000000000000fe0020100000000000000000000000000000007804043c444c7c0000000040404078644646466478000000000000003c20604060203c000000000404043c6c4444446c3c000000000000003864467e40643c000000001c10107c101010101010000000000000003c6c4444446c3c044c38004040407c644444444444000000001000007010101010107e00000000180000381818181818181818700060606064687078686466000000007010101010101010101c000000000000007c565252525252000000000000007c64444444444400000000000000386444464464380000000000000078644446446478404040000000003c6c4444446c3c040404000000003e3020202020200000000000000038646038044438000000000030307c30303030101c0000000000000044444444446c3c000000000000004644642c283818000000000000008282d25e6c6c6c00000000000000442c3818386c46000000000000004644642c283818103060000000007c0c081030607c000000000c1810101070101010180c000000101010101010101010101010000070101010180c18101010700000000000000000721c00000000000000000000000004fe040000000000103844fafaf2f6eeee7c28100000";
}
fn hex_digit(c: u8) -> i64 {
    if c < 58 { return (c-48) as i64; }
    return (c-87) as i64;
}
fn glyph(pixels: u8[>..]&, x: i64, base: i64, st: Style, id: i64) {
    let rows = bitmap_rows();
    let w = st.size/2;
    let h = st.size;
    let y = base - h*11/14;
    if x >= 800 || y >= 600 || y+h <= 0 { return; }
    for dy in h {
        let py = y+dy;
        if py < 0 || py >= 600 { continue; }
        let row = id*28 + (dy*14/h)*2;
        let mask = hex_digit(rows[row])*16 + hex_digit(rows[row+1]);
        for dx in w {
            let px = x+dx;
            if px < 0 || px >= 800 { continue; }
            let bit = 128 >> (dx*8/w);
            var active = (mask & bit) != 0;
            if st.bold && dx > 0 {
                active = active || (mask & (128 >> ((dx-1)*8/w))) != 0;
            }
            if active {
                let i = (py*800+px)*3;
                pixels[i] = (st.color/65536) as u8;
                pixels[i+1] = (st.color/256%256) as u8;
                pixels[i+2] = (st.color%256) as u8;
            }
        }
    }
}
fn be32(out: u8[>..]&, v: i64) {
    for shift in [24,16,8,0] { out.push(((v >> shift) & 255) as u8); }
}
fn png_crc_byte(crc: i64, data: u8) -> i64 {
    var v = crc ^ (data as i64);
    for i in 8 {
        if (v & 1) != 0 { v = (v >> 1) ^ 3988292384; }
        else { v >>= 1; }
    }
    return v;
}
fn png_chunk(out: u8[>..]&, tag: const u8[:], bytes: const u8[:]) {
    be32(out,bytes.len);
    out.append(tag);
    out.append(bytes);
    var crc = 4294967295;
    for c in tag { crc = png_crc_byte(crc,c); }
    for c in bytes { crc = png_crc_byte(crc,c); }
    be32(out,crc ^ 4294967295);
}
fn response_header(tag: const u8[:], len: i64) {
    var header: u8[>..] = [];
    header.append(tag);
    header.push(32);
    number(header,len);
    header.push(10);
    write_stdout(header[0..]);
}
fn write_png(pixels: const u8[:], format: i64) {
    var idat: u8[>..] = [];
    idat.push(120); idat.push(1);
    // Stored DEFLATE blocks; use 24 RGB rows per block (< 65536 bytes).
    var a = 1;
    var b = 0;
    for group in 25 {
        let n = 57624;
        var last: u8 = 0;
        if group == 24 { last = 1; }
        idat.push(last);
        idat.push((n % 256) as u8); idat.push((n / 256) as u8);
        let inv = 65535 - n;
        idat.push((inv % 256) as u8); idat.push((inv / 256) as u8);
        for row in 24 {
            idat.push(0); // PNG filter None
            b = (b+a) % 65521;
            let start = (group*24+row)*2400;
            let line = pixels[start..start+2400];
            idat.append(line);
            for c in line {
                a = (a+(c as i64)) % 65521;
                b = (b+a) % 65521;
            }
        }
    }
    be32(idat,b*65536+a);
    var out: u8[>..] = [];
    for c in [137,80,78,71,13,10,26,10] { out.push(c as u8); }
    var ihdr: u8[>..] = [];
    be32(ihdr,800); be32(ihdr,600);
    for c in [8,2,0,0,0] { ihdr.push(c as u8); }
    png_chunk(out,"IHDR",ihdr[0..]);
    png_chunk(out,"IDAT",idat[0..]);
    png_chunk(out,"IEND","");
    if format == 4 { cdp_base64(out[0..]); }
    else {
        if format == 3 { response_header("png",out.len); }
        write_stdout(out[0..]);
    }
}

// A single trusted fixture viewport, painted by the native bitmap backend.
fn pdf_object(out: u8[>..]&, offsets: i64[>..]&, body: const u8[:]) {
    offsets.push(out.len);
    number(out,offsets.len);
    out.append(" 0 obj\n");
    out.append(body);
}
fn encode_fixture_pdf(pixels: const u8[:], out: u8[>..]&, letter: bool) {
    var offsets: i64[>..] = [];
    out.append("%PDF-1.4\n%");
    for c in [226,227,207,211,10] { out.push(c as u8); }
    pdf_object(out,offsets,"<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    pdf_object(out,offsets,"<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n");
    pdf_object(out,offsets,"<< /Type /Page /Parent 2 0 R /MediaBox ");
    if letter { out.append("[0 0 612 792]"); }
    else { out.append("[0 0 600 450]"); }
    out.append(" /Resources << /XObject << /Frame 4 0 R >> >> /Contents 5 0 R >>\nendobj\n");
    pdf_object(out,offsets,"<< /Type /XObject /Subtype /Image /Width 800 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate false /Length ");
    number(out,pixels.len);
    out.append(" >>\nstream\n");
    out.append(pixels);
    out.append("\nendstream\nendobj\n");
    var draw = "q\n600 0 0 450 0 0 cm\n/Frame Do\nQ\n";
    if letter { draw = "q\n600 0 0 450 0 342 cm\n/Frame Do\nQ\n"; }
    pdf_object(out,offsets,"<< /Length ");
    number(out,draw.len);
    out.append(" >>\nstream\n");
    out.append(draw);
    out.append("endstream\nendobj\n");
    let xref = out.len;
    out.append("xref\n0 6\n0000000000 65535 f \n");
    for offset in offsets {
        var divisor = 1000000000;
        while divisor > 0 {
            out.push((48 + offset/divisor%10) as u8);
            divisor /= 10;
        }
        out.append(" 00000 n \n");
    }
    out.append("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n");
    number(out,xref);
    out.append("\n%%EOF\n");
}

fn paint_glyphs(pixels: u8[>..]&, s: const u8[:], run: PaintOp) {
    var i = 0;
    var x = run.x;
    while i < s.len && x < 800 {
        let c = s[i];
        var id = 96;
        var step = 1;
        if c == 38 && !run.literal {
            let e = entity_length(s,i);
            id = 6;
            if e > 0 {
                step = e;
                if at(s,i,"&lt;") { id = 28; }
                else if at(s,i,"&gt;") { id = 30; }
                else if at(s,i,"&quot;") { id = 2; }
                else if at(s,i,"&nbsp;") { id = 0; }
            }
        } else if run.literal && i+1 < s.len && c == 194 && s[i+1] == 160 { id = 0; step = 2; }
        else if c >= 32 && c <= 126 { id = (c-32) as i64; }
        else if c < 32 || (c >= 128 && c < 192) { i += 1; continue; }
        else if i+2 < s.len && c == 226 && s[i+1] == 134 && s[i+2] == 146 { id = 95; step = 3; }
        glyph(pixels,x,run.y,run.style,id);
        x += run.style.size/2;
        i += step;
    }
}
fn paint_bitmap(source: const u8[:], literals: const u8[:], paint: const PaintOp[:], pixels: u8[>..]&) {
    for i in 1440000 { pixels.push(255); }
    for run in paint {
        if run.style.invisible { continue; }
        if run.start == -2 {
            for dy in run.height {
                let y = run.y+dy;
                if y < 0 || y >= 600 { continue; }
                for dx in run.width {
                    let x = run.x+dx;
                    if x < 0 || x >= 800 { continue; }
                    // Sample the source pixel nearest the destination pixel's center.
                    let sx = (2*dx+1)*run.raster_width/(2*run.width);
                    let sy = (2*dy+1)*run.raster_height/(2*run.height);
                    let source_offset = run.end+(sy*run.raster_width+sx)*3;
                    let dest = (y*800+x)*3;
                    pixels[dest] = literals[source_offset];
                    pixels[dest+1] = literals[source_offset+1];
                    pixels[dest+2] = literals[source_offset+2];
                }
            }
            continue;
        }
        if run.start < 0 {
            var end = run.y+run.height;
            if end > 600 { end = 600; }
            var top = run.y;
            if top < 0 { top = 0; }
            if end <= top { continue; }
            let r = (run.style.color/65536) as u8;
            let g = (run.style.color/256%256) as u8;
            let b = (run.style.color%256) as u8;
            var right = run.x+run.width;
            if right > 800 { right = 800; }
            var left = run.x;
            if left < 0 { left = 0; }
            if right <= left { continue; }
            for dy in end-top {
                var i = ((top+dy)*800+left)*3;
                for dx in right-left {
                    pixels[i] = r;
                    pixels[i+1] = g;
                    pixels[i+2] = b;
                    i += 3;
                }
            }
            continue;
        }
        if run.x >= 800 || run.y-run.style.size >= 600 { continue; }
        if run.literal { paint_glyphs(pixels,literals[run.start..run.end],run); }
        else { paint_glyphs(pixels,source[run.start..run.end],run); }
    }
}
fn render_bitmap(source: const u8[:], literals: const u8[:], paint: const PaintOp[:], format: i64) {
    var pixels: u8[>..] = [];
    paint_bitmap(source,literals,paint,pixels);
    if format == 5 {
        var pdf: u8[>..] = [];
        encode_fixture_pdf(pixels[0..],pdf,false);
        cdp_base64(pdf[0..]);
        return;
    }
    if format >= 2 { write_png(pixels[0..],format); return; }
    write_stdout("P6\n800 600\n255\n");
    write_stdout(pixels[0..]);
}
fn document_styles(html: const u8[:], tree: const Node[:], rules: Rule[>..]&) {
    for n in tree {
        if n.kind == 1 && n.first >= 0 && eq(html[n.start..n.end],"style") {
            if stylesheet_active(html,tree,n.parent) {
                let raw = tree[n.first];
                style_rules(html,raw.start,raw.end,rules);
            }
        }
    }
}
fn render_page(html: const u8[:], format: i64) {
    var edits: FieldEdit[>..] = [];
    var rows: DynamicRow[>..] = [];
    render_with_edits(html,format,edits[0..],"",edits[0..],"",rows[0..],"");
}
fn render_with_edits(source: const u8[:], format: i64, edits: const FieldEdit[:], field_bytes: const u8[:], text_edits: const FieldEdit[:], text_bytes: const u8[:], rows: const DynamicRow[:], row_bytes: const u8[:]) {
    var tree: Node[>..] = [];
    var combined: u8[>..] = [];
    parse(source,tree);
    if rows.len > 0 {
        attach_rows(source,tree,rows,row_bytes,combined);
        render_dom(combined[0..],tree[0..],format,edits,field_bytes,text_edits,text_bytes);
        return;
    }
    render_dom(source,tree[0..],format,edits,field_bytes,text_edits,text_bytes);
}
fn layout_dom(html: const u8[:], tree: const Node[:], edits: const FieldEdit[:], field_bytes: const u8[:], text_edits: const FieldEdit[:], text_bytes: const u8[:], paint: PaintOp[>..]&, literals: u8[>..]&) -> i64 {
    var box = box_for(-1);
    return layout_dom_box(html,tree,edits,field_bytes,text_edits,text_bytes,paint,literals,box);
}
fn layout_dom_box(html: const u8[:], tree: const Node[:], edits: const FieldEdit[:], field_bytes: const u8[:], text_edits: const FieldEdit[:], text_bytes: const u8[:], paint: PaintOp[>..]&, literals: u8[>..]&, box: LayoutBox&) -> i64 {
    var images: RasterRef[>..] = [];
    return layout_dom_assets(html,tree,edits,field_bytes,text_edits,text_bytes,paint,literals,box,"",images[0..],"");
}
fn layout_dom_assets(html: const u8[:], tree: const Node[:], edits: const FieldEdit[:], field_bytes: const u8[:], text_edits: const FieldEdit[:], text_bytes: const u8[:], paint: PaintOp[>..]&, literals: u8[>..]&, box: LayoutBox&, bundle: const u8[:], images: const RasterRef[:], base: const u8[:]) -> i64 {
    var p = Paint{24,48,0,0,770,24};
    var rules: Rule[>..] = [];
    document_styles(html,tree,rules);
    var word: Fragment[>..] = [];
    var image_pixels = 0;
    layout(html,tree,rules[0..],0,-1,p,Style{16,1513239,false},paint,word,literals,edits,field_bytes,text_edits,text_bytes,box,bundle,images,base,image_pixels);
    flush_word(paint,p,word,box);
    align_line(p,paint,box);
    return p.y;
}
fn render_dom(html: const u8[:], tree: const Node[:], format: i64, edits: const FieldEdit[:], field_bytes: const u8[:], text_edits: const FieldEdit[:], text_bytes: const u8[:]) {
    var paint: PaintOp[>..] = [];
    var literals: u8[>..] = [];
    let last_y = layout_dom(html,tree,edits,field_bytes,text_edits,text_bytes,paint,literals);
    if format != 0 { render_bitmap(html,literals[0..],paint[0..],format); return; }
    var svg: u8[>..] = [];
    for run in paint {
        if run.style.invisible { continue; }
        if run.start < 0 {
            if run.height > 0 {
                svg.append("<rect x=\"");
                number(svg,run.x);
                svg.append("\" y=\"");
                number(svg,run.y);
                svg.append("\" width=\"");
                number(svg,run.width);
                svg.append("\" height=\"");
                number(svg,run.height);
                svg.append("\" fill=\"");
                rgb(svg,run.style.color);
                svg.append("\"/>\n");
            }
            continue;
        }
        var pos = Paint{run.x,run.y,0,0,770,24};
        if run.literal { draw_fragment(svg,literals[run.start..run.end],pos,run.style,true); }
        else { draw_fragment(svg,html[run.start..run.end],pos,run.style,false); }
    }
    var header: u8[>..] = [];
    header.append("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"800\" height=\"");
    number(header,last_y+32);
    header.append("\" font-family=\"sans-serif\">\n<rect width=\"100%\" height=\"100%\" fill=\"white\"/>\n");
    write_stdout(header[0..]);
    write_stdout(svg[0..]);
    write_stdout("</svg>\n");
}
struct Page {
    path_start: i64,
    path_end: i64,
    start: i64,
    end: i64,
}
fn line_end(s: const u8[:], start: i64) -> i64 {
    var p = start;
    while p < s.len && s[p] != 10 { p += 1; }
    if p == s.len || p-start > 256 { abort("invalid session line"); }
    return p;
}
fn path_byte(c: u8) -> bool {
    let a = lower(c);
    return a >= 97 && a <= 122 || c >= 48 && c <= 57 || c == 95 || c == 45 || c == 46 || c == 47;
}
fn resolve_path(base: const u8[:], target: const u8[:], out: u8[>..]&) {
    if target.len == 0 || target.len > 192 { abort("invalid bundled path"); }
    for c in target { if !path_byte(c) { abort("only bundled local paths are allowed"); } }
    out.push(47);
    var i = 0;
    if target[0] == 47 { i = 1; }
    else {
        var end = base.len;
        while end > 1 && base[end-1] != 47 { end -= 1; }
        if end > 1 { out.append(base[1..end-1]); }
    }
    while i < target.len {
        let start = i;
        while i < target.len && target[i] != 47 { i += 1; }
        let piece = target[start..i];
        if piece.len == 0 { abort("empty bundled path segment"); }
        if exact(piece,"..") {
            if out.len == 1 { abort("path escapes bundle root"); }
            while out.len > 1 && out[out.len-1] != 47 { out.pop(); }
            if out.len > 1 { out.pop(); }
        } else if !exact(piece,".") {
            if out.len > 1 { out.push(47); }
            out.append(piece);
        }
        if i < target.len { i += 1; if i == target.len { abort("path must identify a page"); } }
    }
    if out.len <= 1 || out.len > 192 { abort("invalid resolved page path"); }
}
fn page_id(s: const u8[:], pages: const Page[:], path: const u8[:]) -> i64 {
    for i in pages.len {
        let p = pages[i];
        if exact(s[p.path_start..p.path_end],path) { return i; }
    }
    return -1;
}
fn follow_link(html: const u8[:], id: const u8[:], base: const u8[:], out: u8[>..]&, allow_root: bool) {
    var tree: Node[>..] = [];
    parse(html,tree);
    var selected = -1;
    for i in tree.len {
        let n = tree[i];
        if n.kind != 1 || n.id_start < 0 || n.href_start < 0 { continue; }
        if !eq(html[n.start..n.end],"a") || !exact(html[n.id_start..n.id_end],id) { continue; }
        if !stylesheet_active(html,tree[0..],n.parent) { continue; }
        if selected >= 0 { abort("ambiguous link ID"); }
        selected = i;
    }
    if selected < 0 { abort("link ID not found"); }
    let n = tree[selected];
    let path = html[n.href_start..n.href_end];
    if allow_root && exact(path,"/") { out.push(47); }
    else { resolve_path(base,path,out); }
}
fn ppm_dimension(bytes: const u8[:], cursor: i64&, delimiter: u8) -> i64 {
    let first = cursor;
    var value = 0;
    while cursor < bytes.len && bytes[cursor] >= 48 && bytes[cursor] <= 57 {
        if cursor-first >= 3 { abort("invalid PPM dimension"); }
        value = value*10 + (bytes[cursor]-48) as i64;
        cursor += 1;
    }
    if value < 1 || value > 128 || bytes[first] == 48 || cursor >= bytes.len || bytes[cursor] != delimiter {
        abort("invalid PPM dimension");
    }
    cursor += 1;
    return value;
}

fn bundled_ppm(s: const u8[:], path_start: i64, path_end: i64, start: i64, stop: i64) -> RasterRef {
    let bytes = s[start..stop];
    // Deliberately canonical subset: P6 newline, W space H newline, 255 newline, exact RGB.
    if bytes.len < 14 || !exact(bytes[0..3],"P6\n") { abort("invalid bundled PPM header"); }
    var cursor = 3;
    let width = ppm_dimension(bytes,cursor,32);
    let height = ppm_dimension(bytes,cursor,10);
    if cursor+4 > bytes.len || !exact(bytes[cursor..cursor+4],"255\n") { abort("invalid PPM maxval"); }
    cursor += 4;
    if bytes.len-cursor != width*height*3 { abort("invalid PPM payload length"); }
    return RasterRef{path_start,path_end,start+cursor,width,height};
}
fn parse_bundle(s: const u8[:], pages: Page[>..]&, scripts: Page[>..]&, allow_scripts: bool, images: RasterRef[>..]&, allow_images: bool) -> i64 {
    if s.len < 12 || !exact(s[0..11],"KITESURF/1\n") { abort("invalid session header"); }
    var cursor = 11;
    while true {
        let end = line_end(s,cursor);
        if exact(s[cursor..end],"run") { return end+1; }
        let script = end-cursor >= 11 && exact(s[cursor..cursor+7],"script ");
        let image = end-cursor >= 11 && exact(s[cursor..cursor+6],"image ");
        if script {
            if !allow_scripts || scripts.len >= 16 { abort("invalid script resource frame"); }
        } else if image {
            if !allow_images || images.len >= 16 { abort("invalid image resource frame"); }
        } else if end-cursor < 8 || !exact(s[cursor..cursor+5],"page ") || pages.len >= 32 {
            abort("invalid page frame");
        }
        var start = cursor+5;
        if script { start = cursor+7; }
        if image { start = cursor+6; }
        var sep = start;
        while sep < end && s[sep] != 32 { sep += 1; }
        if sep == end || sep+1 == end { abort("missing page length"); }
        let path = s[start..sep];
        if image && (path.len == 0 || path[0] != 47 || !raster_path(path)) { abort("invalid raster resource path"); }
        var norm: u8[>..] = [];
        if allow_scripts && !script && !image && exact(path,"/") { norm.push(47); }
        else { resolve_path("/",path,norm); }
        if !exact(path,norm[0..]) || page_id(s,pages[0..],path) >= 0 ||
            page_id(s,scripts[0..],path) >= 0 ||
            raster_id(s,images[0..],"",path) >= 0 { abort("duplicate or noncanonical bundle path"); }
        var size = 0;
        var k = sep+1;
        while k < end {
            if s[k] < 48 || s[k] > 57 { abort("invalid page length"); }
            size = size*10 + (s[k]-48) as i64;
            if script && size > 8192 { abort("script resource exceeds 8 KiB"); }
            if image && size > 49200 { abort("image resource exceeds byte limit"); }
            if size > 262144 { abort("page exceeds 256 KiB"); }
            k += 1;
        }
        let stop = end+1+size;
        if stop >= s.len || s[stop] != 10 { abort("truncated page frame"); }
        if script { scripts.push(Page{start,sep,end+1,stop}); }
        else if image { images.push(bundled_ppm(s,start,sep,end+1,stop)); }
        else { pages.push(Page{start,sep,end+1,stop}); }
        cursor = stop+1;
    }
    return cursor;
}
fn navigate(s: const u8[:], pages: const Page[:], cmd: const u8[:], history: i64[>..]&, current: i64, allow_root: bool) -> i64 {
    if exact(cmd,"back") { if current > 0 { return current-1; } return current; }
    if exact(cmd,"forward") { if current+1 < history.len { return current+1; } return current; }
    var target: u8[>..] = [];
    if cmd.len > 5 && exact(cmd[0..5],"open ") {
        let path = cmd[5..];
        if path[0] != 47 { abort("open requires an absolute bundled path"); }
        if allow_root && exact(path,"/") { target.push(47); }
        else { resolve_path("/",path,target); }
    } else if cmd.len > 7 && exact(cmd[0..7],"follow ") {
        if current < 0 { abort("follow requires a current page"); }
        let p = pages[history[current]];
        follow_link(s[p.start..p.end],cmd[7..],s[p.path_start..p.path_end],target,allow_root);
    } else { abort("unknown session command"); }
    let id = page_id(s,pages,target[0..]);
    if id < 0 { abort("bundled page not found"); }
    while history.len > current+1 { history.pop(); }
    history.push(id);
    return current+1;
}
fn browse(s: const u8[:], format: i64) {
    var pages: Page[>..] = [];
    var scripts: Page[>..] = [];
    var images: RasterRef[>..] = [];
    var cursor = parse_bundle(s,pages,scripts,false,images,true);
    var history: i64[>..] = [];
    var current = -1;
    var count = 0;
    while cursor < s.len {
        count += 1;
        if count > 128 { abort("session exceeds 128 commands"); }
        let end = line_end(s,cursor);
        current = navigate(s,pages[0..],s[cursor..end],history,current,false);
        cursor = end+1;
    }
    if current < 0 { abort("session has no current page"); }
    let p = pages[history[current]];
    let html = s[p.start..p.end];
    var tree: Node[>..] = [];
    parse(html,tree);
    var edits: FieldEdit[>..] = [];
    var paint: PaintOp[>..] = [];
    var literals: u8[>..] = [];
    var box = box_for(-1);
    layout_dom_assets(html,tree[0..],edits[0..],"",edits[0..],"",paint,literals,box,s,images[0..],s[p.path_start..p.path_end]);
    render_bitmap(html,literals[0..],paint[0..],format);
}

fn pipe_line(line: u8[>..]&) {
    var single: u8[>..] = [];
    while line.len <= 256 {
        single.clear();
        if !read_stdin(single,1) || single.len != 1 { abort("truncated session command"); }
        if single[0] == 10 { return; }
        line.push(single[0]);
    }
    abort("session command exceeds 256 bytes");
}
fn decode_text_byte(raw: const u8[:], i: i64, value: u8[>..]&) -> i64 {
    if at(raw,i,"&lt;") { value.push(60); return 4; }
    else if at(raw,i,"&gt;") { value.push(62); return 4; }
    else if at(raw,i,"&amp;") { value.push(38); return 5; }
    else if at(raw,i,"&quot;") { value.push(34); return 6; }
    else if at(raw,i,"&nbsp;") { value.push(194); value.push(160); return 6; }
    else { value.push(raw[i]); return 1; }
}
fn append_normalized(raw: const u8[:], value: u8[>..]&, space: bool&, literal: bool) {
    var i = 0;
    while i < raw.len {
        if whitespace(raw[i]) {
            space = value.len > 0;
            i += 1;
            continue;
        }
        if space { value.push(32); space = false; }
        if literal { value.push(raw[i]); i += 1; }
        else { i += decode_text_byte(raw,i,value); }
    }
}
fn title_response(html: const u8[:]) {
    var tree: Node[>..] = [];
    parse(html,tree);
    var value: u8[>..] = [];
    for n in tree {
        if n.kind != 1 || !eq(html[n.start..n.end],"title") || !stylesheet_active(html,tree[0..],n.parent) { continue; }
        if n.first < 0 { break; }
        let raw_node = tree[n.first];
        let raw = html[raw_node.start..raw_node.end];
        var space = false;
        append_normalized(raw,value,space,false);
        break;
    }
    response_header("title",value.len);
    write_stdout(value[0..]);
}
// Text lookup uses the same display cascade and inert subtree checks as paint.
recursive fn find_rendered(s: const u8[:], tree: const Node[:], rules: const Rule[:], id: i64, selector: const u8[:], invisible: bool = false) -> i64 {
    let n = tree[id];
    if n.kind >= 2 { return -1; }
    var hidden = invisible;
    if n.kind == 1 {
        let name = s[n.start..n.end];
        if n.hidden || skip_rendered_element(name) { return -1; }
        let c = compute_cascade(s,rules,tree,id,Style{16,1513239,false,0,false,invisible});
        if c.display == 0 { return -1; }
        hidden = c.st.invisible;
        if !hidden && match_selector(s,selector,0,selector.len,tree,id) >= 0 { return id; }
    }
    var child = n.first;
    while child >= 0 {
        let found = find_rendered(s,tree,rules,child,selector,hidden);
        if found >= 0 { return found; }
        child = tree[child].next;
    }
    return -1;
}
recursive fn rendered_text(s: const u8[:], tree: const Node[:], rules: const Rule[:], id: i64, out: u8[>..]&, space: bool&, edits: const FieldEdit[:], bytes: const u8[:], invisible: bool = false) {
    let n = tree[id];
    if n.kind >= 2 {
        if !invisible { append_normalized(s[n.start..n.end],out,space,n.kind == 3); }
        return;
    }
    let name = s[n.start..n.end];
    if n.hidden || skip_rendered_element(name) { return; }
    let c = compute_cascade(s,rules,tree,id,Style{16,1513239,false,0,false,invisible});
    if c.display == 0 { return; }
    if eq(name,"br") { space = out.len > 0; return; }
    let is_block = block_tag(name,c.display);
    if is_block { space = out.len > 0; }
    let slot = field_slot(edits,id);
    if slot >= 0 {
        let offset = 192*slot;
        if !c.st.invisible { append_normalized(bytes[offset..offset+edits[slot].len],out,space,true); }
    } else {
        var child = n.first;
        while child >= 0 {
            rendered_text(s,tree,rules,child,out,space,edits,bytes,c.st.invisible);
            child = tree[child].next;
        }
    }
    if is_block { space = out.len > 0; }
}
fn text_response(source: const u8[:], selector: const u8[:], edits: const FieldEdit[:], bytes: const u8[:], rows: const DynamicRow[:], row_bytes: const u8[:]) {
    var tree: Node[>..] = [];
    var combined: u8[>..] = [];
    parse(source,tree);
    if rows.len > 0 {
        attach_rows(source,tree,rows,row_bytes,combined);
        text_dom(combined[0..],tree[0..],selector,edits,bytes);
        return;
    }
    text_dom(source,tree[0..],selector,edits,bytes);
}
fn text_dom(html: const u8[:], tree: const Node[:], selector: const u8[:], edits: const FieldEdit[:], bytes: const u8[:]) {
    var rules: Rule[>..] = [];
    document_styles(html,tree[0..],rules);
    let id = find_rendered(html,tree[0..],rules[0..],0,selector);
    if id < 0 { write_stdout("missing\n"); return; }
    var output: u8[>..] = [];
    var space = false;
    rendered_text(html,tree[0..],rules[0..],id,output,space,edits,bytes);
    response_header("text",output.len);
    write_stdout(output[0..]);
}
struct FieldEdit {
    node: i64,
    len: i64,
}
fn plain_input(html: const u8[:], n: Node) -> bool {
    return n.kind == 1 && eq(html[n.start..n.end],"input") &&
        (n.type_start < 0 || n.type_end == n.type_start || eq(html[n.type_start..n.type_end],"text"));
}
fn field_disabled(html: const u8[:], tree: const Node[:], id: i64) -> bool {
    let n = tree[id];
    if n.disabled { return true; }
    var ancestor = n.parent;
    while ancestor > 0 {
        let item = tree[ancestor];
        if item.disabled && eq(html[item.start..item.end],"fieldset") { return true; }
        ancestor = item.parent;
    }
    return false;
}
fn field_readonly(html: const u8[:], tree: const Node[:], id: i64) -> bool {
    return tree[id].readonly || field_disabled(html,tree,id);
}
fn field_slot(edits: const FieldEdit[:], id: i64) -> i64 {
    for i in edits.len { if edits[i].node == id { return i; } }
    return -1;
}
fn append_field_value(html: const u8[:], n: Node, edits: const FieldEdit[:], bytes: const u8[:], slot: i64, value: u8[>..]&) {
    if slot >= 0 {
        let start = 192*slot;
        value.append(bytes[start..start+edits[slot].len]);
    } else if n.value_start >= 0 {
        let raw = html[n.value_start..n.value_end];
        var i = 0;
        while i < raw.len {
            if raw[i] == 10 || raw[i] == 13 { i += 1; }
            else { i += decode_text_byte(raw,i,value); }
        }
    }
}
fn field_command(html: const u8[:], cmd: const u8[:], filling: bool, edits: FieldEdit[>..]&, bytes: u8[>..]&) {
    var selector_end = cmd.len;
    if filling {
        selector_end = 0;
        while selector_end < cmd.len && cmd[selector_end] != 32 { selector_end += 1; }
        if selector_end == 0 || selector_end == cmd.len { write_stdout("invalid\n"); return; }
    }
    var tree: Node[>..] = [];
    var rules: Rule[>..] = [];
    parse(html,tree);
    document_styles(html,tree[0..],rules);
    let id = find_rendered(html,tree[0..],rules[0..],0,cmd[0..selector_end]);
    if id < 0 { write_stdout("missing\n"); return; }
    let n = tree[id];
    if !plain_input(html,n) { write_stdout("unsupported\n"); return; }
    var slot = field_slot(edits[0..],id);
    if filling {
        if field_readonly(html,tree[0..],id) { write_stdout("readonly\n"); return; }
        let raw = cmd[selector_end+1..];
        if raw.len > 192 { write_stdout("limit\n"); return; }
        for c in raw {
            if c < 32 || c == 127 { write_stdout("invalid\n"); return; }
        }
        if slot < 0 {
            if edits.len >= 32 { write_stdout("limit\n"); return; }
            slot = edits.len;
            edits.push(FieldEdit{id,0});
            for i in 192 { bytes.push(0); }
        }
        edits[slot].len = raw.len;
        for i in raw.len { bytes[192*slot+i] = raw[i]; }
        write_stdout("ok\n");
        return;
    }
    var value: u8[>..] = [];
    append_field_value(html,n,edits[0..],bytes[0..],slot,value);
    response_header("value",value.len);
    write_stdout(value[0..]);
}
// This protocol reports a local form intent; it never sends a request.
fn local_action(path: const u8[:]) -> bool {
    if path.len < 2 || path.len > 192 || path[0] != 47 { return false; }
    var start = 1;
    for i in path.len {
        if i == 0 { continue; }
        if !path_byte(path[i]) { return false; }
        if path[i] == 47 {
            if i == start || exact(path[start..i],".") || exact(path[start..i],"..") { return false; }
            start = i+1;
        }
    }
    return start < path.len && !exact(path[start..],".") && !exact(path[start..],"..");
}
fn containing_form(html: const u8[:], tree: const Node[:], id: i64) -> i64 {
    var p = tree[id].parent;
    while p > 0 {
        if eq(html[tree[p].start..tree[p].end],"form") { return p; }
        p = tree[p].parent;
    }
    return -1;
}
fn submit_button(html: const u8[:], b: Node) -> bool {
    return b.kind == 1 && eq(html[b.start..b.end],"button") && !b.form_complex &&
        (b.type_start < 0 || eq(html[b.type_start..b.type_end],"submit"));
}
fn fixture_submit_owner(html: const u8[:], tree: const Node[:], id: i64) -> i64 {
    if !submit_button(html,tree[id]) || field_readonly(html,tree,id) { return -1; }
    let f = containing_form(html,tree,id);
    if f < 0 || tree[f].form_complex || containing_form(html,tree,f) >= 0 { return -1; }
    // Never approximate submission for a form that needs features outside
    // this fixture model (constraints, controls requiring other value types,
    // re-associated owners, or nested forms).
    for i in tree.len {
        let n = tree[i];
        if n.kind != 1 { continue; }
        if n.form_associated { return -1; }
        if containing_form(html,tree,i) != f { continue; }
        let name = html[n.start..n.end];
        if n.form_complex || eq(name,"textarea") || eq(name,"select") ||
           eq(name,"object") || eq(name,"form") ||
           (eq(name,"input") && !plain_input(html,n)) { return -1; }
    }
    return f;
}
fn click_response(html: const u8[:], selector: const u8[:], edits: const FieldEdit[:], bytes: const u8[:]) {
    var tree: Node[>..] = [];
    var rules: Rule[>..] = [];
    parse(html,tree);
    document_styles(html,tree[0..],rules);
    let id = find_rendered(html,tree[0..],rules[0..],0,selector);
    if id < 0 { write_stdout("missing\n"); return; }
    let b = tree[id];
    if !submit_button(html,b) || b.name_start >= 0 {
        write_stdout("unsupported\n"); return;
    }
    if field_readonly(html,tree[0..],id) { write_stdout("readonly\n"); return; }
    let f = containing_form(html,tree[0..],id);
    if f < 0 { write_stdout("unsupported\n"); return; }
    let form = tree[f];
    if form.form_complex || containing_form(html,tree[0..],f) >= 0 ||
        form.method_start < 0 || !eq(html[form.method_start..form.method_end],"post") ||
        form.action_start < 0 || !local_action(html[form.action_start..form.action_end]) {
        write_stdout("unsupported\n"); return;
    }
    var field = -1;
    for i in tree.len {
        let n = tree[i];
        if n.kind != 1 || i == id { continue; }
        if n.form_associated { write_stdout("unsupported\n"); return; }
        if containing_form(html,tree[0..],i) != f { continue; }
        let tag = html[n.start..n.end];
        if n.form_complex || eq(tag,"select") || eq(tag,"textarea") || eq(tag,"object") ||
            eq(tag,"form") || eq(tag,"button") {
            write_stdout("unsupported\n"); return;
        }
        if !eq(tag,"input") { continue; }
        if !plain_input(html,n) || field >= 0 || n.name_start < 0 || n.name_end == n.name_start ||
            field_readonly(html,tree[0..],i) {
            write_stdout("unsupported\n"); return;
        }
        field = i;
    }
    if field < 0 { write_stdout("unsupported\n"); return; }
    let n = tree[field];
    let name = html[n.name_start..n.name_end];
    if name.len > 64 { write_stdout("limit\n"); return; }
    for c in name {
        if !is_name(c) || c == 58 { write_stdout("unsupported\n"); return; }
    }
    // Require the one field to be rendered, even if never filled.
    if !fixture_visible_with_rules(html,tree[0..],rules[0..],field) {
        write_stdout("unsupported\n"); return;
    }
    var value: u8[>..] = [];
    append_field_value(html,n,edits,bytes,field_slot(edits,field),value);
    if value.len > 192 { write_stdout("limit\n"); return; }
    for c in value { if c < 32 || c == 127 { write_stdout("invalid\n"); return; } }
    let action = html[form.action_start..form.action_end];
    var header: u8[>..] = [];
    header.append("post ");
    number(header,action.len); header.push(32);
    number(header,name.len); header.push(32);
    number(header,value.len); header.push(10);
    write_stdout(header[0..]);
    write_stdout(action); write_stdout(name); write_stdout(value[0..]);
}
fn editable_text_node(html: const u8[:], tree: const Node[:], id: i64) -> bool {
    let n = tree[id];
    let name = html[n.start..n.end];
    if !eq(name,"p") && !eq(name,"span") && !eq(name,"div") &&
       !eq(name,"li") && !heading_tag(name) {
        return false;
    }
    var child = n.first;
    while child >= 0 {
        if tree[child].kind != 2 { return false; }
        child = tree[child].next;
    }
    return true;
}
fn apply_leaf_text(id: i64, value: const u8[:], edits: FieldEdit[>..]&, bytes: u8[>..]&) -> bool {
    var slot = field_slot(edits[0..],id);
    if slot < 0 {
        if edits.len >= 32 { return false; }
        slot = edits.len;
        edits.push(FieldEdit{id,0});
        for i in 192 { bytes.push(0); }
    }
    edits[slot].len = value.len;
    for i in value.len { bytes[192*slot+i] = value[i]; }
    return true;
}
fn set_text(html: const u8[:], cmd: const u8[:], edits: FieldEdit[>..]&, bytes: u8[>..]&) {
    var end = 0;
    while end < cmd.len && cmd[end] != 32 { end += 1; }
    if end == 0 || end == cmd.len { write_stdout("invalid\n"); return; }
    let value = cmd[end+1..];
    if value.len > 192 { write_stdout("limit\n"); return; }
    if !printable_utf8(value) { write_stdout("invalid\n"); return; }
    var tree: Node[>..] = [];
    var rules: Rule[>..] = [];
    parse(html,tree);
    document_styles(html,tree[0..],rules);
    let id = find_rendered(html,tree[0..],rules[0..],0,cmd[0..end]);
    if id < 0 { write_stdout("missing\n"); return; }
    if !editable_text_node(html,tree[0..],id) { write_stdout("unsupported\n"); return; }
    if !apply_leaf_text(id,value,edits,bytes) { write_stdout("limit\n"); return; }
    write_stdout("ok\n");
}

// Fixed, opt-in grammar for trusted local script fixtures. Parsing builds a
// bounded program of DOM operations; there is no general JavaScript VM here.
struct ScriptEdit {
    trigger: i64, // -1 load; nonnegative click; -2 minus form ID for submit.
    target: i64,
    start: i64,
    end: i64,
    kind: i64, // 0 leaf, 1 append li, 2 value, 3 prevent default, 4 fetch.
    read_kind: i64, // 0 literal, 1 input value, 2 child count.
    from: i64,
}
// A single in-flight synthetic request. Ticket IDs survive navigation.
struct LocalRequest {
    next_id: i64,
    ticket: i64,
    callback: i64,
    post: bool,
    sent: bool,
}
struct DynamicRow {
    parent: i64,
    start: i64,
    end: i64,
}
fn attach_rows(html: const u8[:], tree: Node[>..]&, rows: const DynamicRow[:], bytes: const u8[:], source: u8[>..]&) {
    // Append ranges, not markup. Retain all original node indices and CSS
    // offsets, and never feed dynamic text back to the HTML tokenizer.
    source.append(html);
    let tag = source.len;
    source.append("li");
    let payload = source.len;
    source.append(bytes);
    for row in rows {
        let child = append_node(tree,make_node(1,row.parent,tag,tag+2));
        if row.end > row.start {
            append_node(tree,make_node(3,child,payload+row.start,payload+row.end));
        }
    }
}
fn js_space(source: const u8[:], p: i64&) {
    while p < source.len && whitespace(source[p]) { p += 1; }
}
fn js_match(source: const u8[:], p: i64&, token: const u8[:]) -> bool {
    js_space(source,p);
    if p+token.len > source.len || !exact(source[p..p+token.len],token) { return false; }
    p += token.len;
    return true;
}
fn js_expect(source: const u8[:], p: i64&, token: const u8[:]) {
    if !js_match(source,p,token) { abort("unsupported fixture script syntax"); }
}
fn js_string(source: const u8[:], p: i64&, out: u8[>..]&) {
    js_space(source,p);
    if p == source.len || (source[p] != 34 && source[p] != 39) { abort("expected fixture script string"); }
    let quote = source[p];
    p += 1;
    let start = out.len;
    while p < source.len {
        var c = source[p];
        p += 1;
        if c == quote {
            if !printable_utf8(out[start..]) { abort("invalid fixture script text"); }
            return;
        }
        if c == 92 {
            if p == source.len { abort("unterminated fixture script escape"); }
            c = source[p];
            p += 1;
            if c != 34 && c != 39 && c != 92 { abort("unsupported fixture script escape"); }
        }
        if out.len >= 192 { abort("fixture script text budget exceeded"); }
        out.push(c);
    }
    abort("unterminated fixture script string");
}
fn js_element(html: const u8[:], tree: const Node[:], source: const u8[:], p: i64&) -> i64 {
    js_expect(source,p,"document");
    js_expect(source,p,".");
    js_expect(source,p,"getElementById");
    js_expect(source,p,"(");
    var id: u8[>..] = [];
    js_string(source,p,id);
    js_expect(source,p,")");
    if id.len > 0 {
        for i in tree.len {
            let item = tree[i];
            if item.kind == 1 && item.id_start >= 0 &&
               exact(html[item.id_start..item.id_end],id[0..]) &&
               stylesheet_active(html,tree,item.parent) { return i; }
        }
    }
    abort("fixture script element not found");
    return -1;
}
fn js_value(html: const u8[:], tree: const Node[:], source: const u8[:], p: i64&, target: i64, trigger: i64, kind: i64, program: ScriptEdit[>..]&, storage: u8[>..]&) {
    if program.len >= 32 { abort("fixture script exceeds 32 operations"); }
    if kind == 1 { js_expect(source,p,":"); }
    else { js_expect(source,p,"="); }
    var text: u8[>..] = [];
    var from = -1;
    var read_kind = 0;
    js_space(source,p);
    if p < source.len && (source[p] == 34 || source[p] == 39) {
        js_string(source,p,text);
    } else if trigger >= 100000 && js_match(source,p,"item") {
        js_expect(source,p,".");
        js_expect(source,p,"title");
        read_kind = 3;
    } else {
        from = js_element(html,tree,source,p);
        js_expect(source,p,".");
        if js_match(source,p,"value") {
            if !plain_input(html,tree[from]) { abort("fixture script value requires a plain text input"); }
            read_kind = 1;
        } else {
            js_expect(source,p,"children");
            js_expect(source,p,".");
            js_expect(source,p,"length");
            read_kind = 2;
        }
    }
    while js_match(source,p,"+") { js_string(source,p,text); }
    if kind == 1 {
        js_expect(source,p,"}");
        js_expect(source,p,")");
        js_expect(source,p,")");
    }
    js_expect(source,p,";");
    let start = storage.len;
    storage.append(text[0..]);
    program.push(ScriptEdit{trigger,target,start,storage.len,kind,read_kind,from});
}
fn js_property(html: const u8[:], tree: const Node[:], source: const u8[:], p: i64&, target: i64, trigger: i64, program: ScriptEdit[>..]&, storage: u8[>..]&) {
    if js_match(source,p,"textContent") {
        if !editable_text_node(html,tree,target) { abort("fixture script target is not a text leaf"); }
        js_value(html,tree,source,p,target,trigger,0,program,storage);
    } else if js_match(source,p,"append") {
        let n = tree[target];
        if !eq(html[n.start..n.end],"ul") && !eq(html[n.start..n.end],"ol") {
            abort("fixture script append requires ul or ol");
        }
        js_expect(source,p,"(");
        js_expect(source,p,"Object");
        js_expect(source,p,".");
        js_expect(source,p,"assign");
        js_expect(source,p,"(");
        js_expect(source,p,"document");
        js_expect(source,p,".");
        js_expect(source,p,"createElement");
        js_expect(source,p,"(");
        var tag: u8[>..] = [];
        js_string(source,p,tag);
        if !eq(tag[0..],"li") { abort("fixture script can only create li"); }
        js_expect(source,p,")");
        js_expect(source,p,",");
        js_expect(source,p,"{");
        js_expect(source,p,"textContent");
        js_value(html,tree,source,p,target,trigger,1,program,storage);
    } else {
        js_expect(source,p,"value");
        if !plain_input(html,tree[target]) || field_readonly(html,tree,target) {
            abort("fixture script value target is not editable");
        }
        js_value(html,tree,source,p,target,trigger,2,program,storage);
    }
}
fn js_promise(source: const u8[:], p: i64&, name: const u8[:]) {
    js_expect(source,p,".");
    js_expect(source,p,"then");
    js_expect(source,p,"(");
    js_expect(source,p,"(");
    js_expect(source,p,name);
    js_expect(source,p,")");
    js_expect(source,p,"=>");
}
fn js_request_args(html: const u8[:], tree: const Node[:], source: const u8[:], p: i64&, post: bool, bindings: const LexBinding[:]) -> i64 {
    js_expect(source,p,"(");
    var path: u8[>..] = [];
    js_string(source,p,path);
    if !exact(path[0..],"/api/todos") { abort("unsupported local fetch route"); }
    var from = -1;
    if post {
        js_expect(source,p,",");
        js_expect(source,p,"{");
        js_expect(source,p,"method");
        js_expect(source,p,":");
        var method: u8[>..] = [];
        js_string(source,p,method);
        if !exact(method[0..],"POST") { abort("unsupported local fetch method"); }
        js_expect(source,p,",");
        js_expect(source,p,"headers");
        js_expect(source,p,":");
        js_expect(source,p,"{");
        var header: u8[>..] = [];
        js_string(source,p,header);
        js_expect(source,p,":");
        var mime: u8[>..] = [];
        js_string(source,p,mime);
        if !exact(header[0..],"content-type") || !exact(mime[0..],"application/json") {
            abort("unsupported local fetch content type");
        }
        js_expect(source,p,"}");
        js_expect(source,p,",");
        js_expect(source,p,"body");
        js_expect(source,p,":");
        js_expect(source,p,"JSON");
        js_expect(source,p,".");
        js_expect(source,p,"stringify");
        js_expect(source,p,"(");
        js_expect(source,p,"{");
        js_expect(source,p,"title");
        js_expect(source,p,":");
        from = lex_node(html,tree,source,p,bindings);
        if !plain_input(html,tree[from]) { abort("fixture fetch requires a plain text input"); }
        js_expect(source,p,".");
        js_expect(source,p,"value");
        js_expect(source,p,"}");
        js_expect(source,p,")");
        js_match(source,p,",");
        js_expect(source,p,"}");
    }
    js_expect(source,p,")");
    return from;
}
fn js_fetch(html: const u8[:], tree: const Node[:], source: const u8[:], p: i64&, trigger: i64, program: ScriptEdit[>..]&, storage: u8[>..]&) {
    if program.len >= 32 { abort("fixture script exceeds 32 operations"); }
    let post = trigger < -1;
    var empty: LexBinding[>..] = [];
    let from = js_request_args(html,tree,source,p,post,empty[0..]);
    js_promise(source,p,"response");
    js_expect(source,p,"response");
    js_expect(source,p,".");
    js_expect(source,p,"json");
    js_expect(source,p,"(");
    js_expect(source,p,")");
    js_expect(source,p,")");
    let callback = 100000+program.len;
    program.push(ScriptEdit{trigger,callback,0,0,4,0,from});
    if post {
        js_promise(source,p,"item");
    } else {
        js_promise(source,p,"items");
        js_expect(source,p,"{");
        js_expect(source,p,"items");
        js_expect(source,p,".");
        js_expect(source,p,"forEach");
        js_expect(source,p,"(");
        js_expect(source,p,"(");
        js_expect(source,p,"item");
        js_expect(source,p,")");
        js_expect(source,p,"=>");
    }
    js_expect(source,p,"{");
    let first = program.len;
    while !js_match(source,p,"}") {
        let target = js_element(html,tree,source,p);
        js_expect(source,p,".");
        js_property(html,tree,source,p,target,callback,program,storage);
    }
    if program.len == first { abort("empty fixture fetch callback"); }
    js_expect(source,p,")");
    js_expect(source,p,";");
    if !post {
        js_expect(source,p,"}");
        js_expect(source,p,")");
        js_expect(source,p,";");
    }
}
// Restricted lexical compiler for trusted local scripts. Bindings are
// resolved at compile time. Pure unary DOM callbacks are inlined into the
// existing bounded operation stream, not interpreted as arbitrary functions.
struct LexName { start: i64, end: i64, }
struct LexBinding { name: LexName, node: i64, }
struct LexFunction { name: LexName, start: i64, end: i64, }
fn lex_name_byte(c: u8, first: bool) -> bool {
    let a = lower(c);
    return (a >= 97 && a <= 122) || c == 95 || c == 36 || (!first && c >= 48 && c <= 57);
}
fn lex_name(source: const u8[:], p: i64&) -> LexName {
    js_space(source,p);
    let start = p;
    if p == source.len || !lex_name_byte(source[p],true) { abort("expected fixture binding name"); }
    p += 1;
    while p < source.len && lex_name_byte(source[p],false) { p += 1; }
    if p-start > 48 { abort("fixture binding name too long"); }
    return LexName{start,p};
}
fn lex_is(source: const u8[:], a: LexName, b: LexName) -> bool {
    return exact(source[a.start..a.end],source[b.start..b.end]);
}
fn lex_keyword(source: const u8[:], p: i64&, token: const u8[:]) -> bool {
    js_space(source,p);
    if p+token.len < source.len && lex_name_byte(source[p+token.len],false) { return false; }
    return js_match(source,p,token);
}
fn lex_word(source: const u8[:], p: i64&, token: const u8[:]) {
    if !lex_keyword(source,p,token) { abort("unsupported lexical fixture syntax"); }
}
fn lex_same(source: const u8[:], p: i64&, name: LexName) {
    if !lex_is(source,lex_name(source,p),name) { abort("unexpected fixture binding"); }
}
fn lex_lookup(source: const u8[:], name: LexName, bindings: const LexBinding[:]) -> i64 {
    for entry in bindings { if lex_is(source,entry.name,name) { return entry.node; } }
    return -1;
}
fn lex_bind(source: const u8[:], name: LexName, node: i64, bindings: LexBinding[>..]&) {
    if bindings.len >= 16 || lex_lookup(source,name,bindings[0..]) >= 0 ||
       exact(source[name.start..name.end],"document") || exact(source[name.start..name.end],"fetch") ||
       exact(source[name.start..name.end],"JSON") {
        abort("unsupported or duplicate fixture binding");
    }
    bindings.push(LexBinding{name,node});
}
fn lex_node(html: const u8[:], tree: const Node[:], source: const u8[:], p: i64&, bindings: const LexBinding[:]) -> i64 {
    js_space(source,p);
    let start = p;
    let name = lex_name(source,p);
    if exact(source[name.start..name.end],"document") {
        p = start;
        return js_element(html,tree,source,p);
    }
    let node = lex_lookup(source,name,bindings);
    if node < 0 { abort("unknown fixture element binding"); }
    return node;
}
fn lex_push(op: ScriptEdit, program: ScriptEdit[>..]&) {
    if program.len >= 32 { abort("fixture script exceeds 32 operations"); }
    program.push(op);
}
fn lex_value(source: const u8[:], p: i64&, bindings: const LexBinding[:], item: LexName, has_item: bool, storage: u8[>..]&, target: i64, kind: i64) -> ScriptEdit {
    var text: u8[>..] = [];
    var from = -1;
    var read_kind = 0;
    js_space(source,p);
    if p < source.len && (source[p] == 34 || source[p] == 39) { js_string(source,p,text); }
    else {
        let name = lex_name(source,p);
        js_expect(source,p,".");
        if has_item && lex_is(source,name,item) {
            lex_word(source,p,"title");
            read_kind = 3;
        } else {
            from = lex_lookup(source,name,bindings);
            if from < 0 { abort("unknown fixture expression binding"); }
            lex_word(source,p,"children");
            js_expect(source,p,".");
            lex_word(source,p,"length");
            read_kind = 2;
        }
    }
    while js_match(source,p,"+") { js_string(source,p,text); }
    js_expect(source,p,";");
    let start = storage.len;
    if start+text.len > 8192 { abort("fixture literal storage budget exceeded"); }
    storage.append(text[0..]);
    return ScriptEdit{0,target,start,storage.len,kind,read_kind,from};
}
fn lex_function(html: const u8[:], tree: const Node[:], source: const u8[:], p: i64&, bindings: const LexBinding[:], ops: ScriptEdit[>..]&, storage: u8[>..]&) {
    js_expect(source,p,"(");
    let item = lex_name(source,p);
    if lex_lookup(source,item,bindings) >= 0 { abort("fixture callback parameter shadows element binding"); }
    js_expect(source,p,")");
    js_expect(source,p,"=>");
    js_expect(source,p,"{");
    // Up to one detached LI with one required text assignment, then one
    // append. It is lowered to a single literal node insertion operation.
    var detached = LexName{0,0};
    var value = ScriptEdit{0,0,0,0,0,0,0};
    var state = 0;
    let first = ops.len;
    while !js_match(source,p,"}") {
        if lex_keyword(source,p,"const") {
            if state != 0 { abort("fixture callback has multiple detached nodes"); }
            detached = lex_name(source,p);
            if lex_is(source,detached,item) || lex_lookup(source,detached,bindings) >= 0 {
                abort("fixture detached node shadows a binding");
            }
            js_expect(source,p,"=");
            lex_word(source,p,"document");
            js_expect(source,p,".");
            lex_word(source,p,"createElement");
            js_expect(source,p,"(");
            var tag: u8[>..] = [];
            js_string(source,p,tag);
            if !eq(tag[0..],"li") { abort("fixture script can only create li"); }
            js_expect(source,p,")");
            js_expect(source,p,";");
            state = 1;
        } else {
            let name = lex_name(source,p);
            js_expect(source,p,".");
            if state > 0 && lex_is(source,name,detached) {
                if state != 1 { abort("unsupported detached node assignment"); }
                lex_word(source,p,"textContent");
                js_expect(source,p,"=");
                value = lex_value(source,p,bindings,item,true,storage,0,1);
                // Detached values are snapshots at assignment. Restrict
                // them to immutable item/literal expressions before append.
                if value.read_kind == 2 { abort("detached fixture text must be item text or literal"); }
                state = 2;
            } else {
                let target = lex_lookup(source,name,bindings);
                if target < 0 { abort("unknown fixture callback target"); }
                if lex_keyword(source,p,"append") {
                    let n = tree[target];
                    if state != 2 || (!eq(html[n.start..n.end],"ul") && !eq(html[n.start..n.end],"ol")) {
                        abort("unsupported fixture callback append");
                    }
                    js_expect(source,p,"(");
                    lex_same(source,p,detached);
                    js_expect(source,p,")");
                    js_expect(source,p,";");
                    value.target = target;
                    lex_push(value,ops);
                    state = 3;
                } else {
                    lex_word(source,p,"textContent");
                    if !editable_text_node(html,tree,target) { abort("fixture script target is not a text leaf"); }
                    js_expect(source,p,"=");
                    lex_push(lex_value(source,p,bindings,item,true,storage,target,0),ops);
                }
            }
        }
    }
    if (state > 0 && state != 3) || ops.len == first { abort("incomplete fixture callback"); }
}
fn lex_function_id(source: const u8[:], name: LexName, funcs: const LexFunction[:]) -> i64 {
    for i in funcs.len { if lex_is(source,name,funcs[i].name) { return i; } }
    return -1;
}
fn lex_apply(source: const u8[:], name: LexName, funcs: const LexFunction[:], ops: const ScriptEdit[:], trigger: i64, program: ScriptEdit[>..]&) {
    let id = lex_function_id(source,name,funcs);
    if id < 0 { abort("unknown fixture callback"); }
    let f = funcs[id];
    for op in ops[f.start..f.end] {
        var n = op;
        n.trigger = trigger;
        lex_push(n,program);
    }
}
fn lex_arrow(source: const u8[:], p: i64&) -> LexName {
    js_expect(source,p,"(");
    let name = lex_name(source,p);
    js_expect(source,p,")");
    js_expect(source,p,"=>");
    return name;
}
fn lex_dot_then(source: const u8[:], p: i64&) -> LexName {
    js_expect(source,p,".");
    lex_word(source,p,"then");
    js_expect(source,p,"(");
    return lex_arrow(source,p);
}
fn lex_json_call(source: const u8[:], p: i64&, response: LexName) {
    lex_same(source,p,response);
    js_expect(source,p,".");
    lex_word(source,p,"json");
    js_expect(source,p,"(");
    js_expect(source,p,")");
}
fn lex_submit(html: const u8[:], tree: const Node[:], source: const u8[:], p: i64&, form: i64, globals: const LexBinding[:], funcs: const LexFunction[:], ops: const ScriptEdit[:], program: ScriptEdit[>..]&, storage: u8[>..]&) {
    let owner = tree[form];
    if !eq(html[owner.start..owner.end],"form") { abort("fixture script submit requires a form"); }
    let event_trigger = -2-form;
    js_expect(source,p,".");
    lex_word(source,p,"addEventListener");
    js_expect(source,p,"(");
    var event_type: u8[>..] = [];
    js_string(source,p,event_type);
    if !exact(event_type[0..],"submit") { abort("lexical fixture handler requires submit"); }
    js_expect(source,p,",");
    lex_word(source,p,"async");
    let event = lex_arrow(source,p);
    if lex_lookup(source,event,globals) >= 0 { abort("fixture event shadows a binding"); }
    js_expect(source,p,"{");
    lex_same(source,p,event);
    js_expect(source,p,".");
    lex_word(source,p,"preventDefault");
    js_expect(source,p,"(");
    js_expect(source,p,")");
    js_expect(source,p,";");
    lex_push(ScriptEdit{event_trigger,form,0,0,3,0,-1},program);
    var locals: LexBinding[>..] = [];
    locals.append(globals);
    var response = LexName{0,0};
    while true {
        lex_word(source,p,"const");
        let name = lex_name(source,p);
        if lex_is(source,name,event) || lex_lookup(source,name,locals[0..]) >= 0 {
            abort("duplicate fixture submit binding");
        }
        js_expect(source,p,"=");
        if lex_keyword(source,p,"await") { response = name; break; }
        let input = js_element(html,tree,source,p);
        js_expect(source,p,";");
        lex_bind(source,name,input,locals);
    }
    lex_word(source,p,"fetch");
    let from = js_request_args(html,tree,source,p,true,locals[0..]);
    js_expect(source,p,";");
    let trigger = 100000+program.len;
    lex_push(ScriptEdit{event_trigger,trigger,0,0,4,0,from},program);
    let callback = lex_name(source,p);
    js_expect(source,p,"(");
    lex_word(source,p,"await");
    lex_json_call(source,p,response);
    js_expect(source,p,")");
    js_expect(source,p,";");
    lex_apply(source,callback,funcs,ops,trigger,program);
    while !js_match(source,p,"}") {
        let target = lex_node(html,tree,source,p,locals[0..]);
        js_expect(source,p,".");
        lex_word(source,p,"value");
        if !plain_input(html,tree[target]) || field_readonly(html,tree,target) {
            abort("fixture script value target is not editable");
        }
        js_expect(source,p,"=");
        lex_push(lex_value(source,p,locals[0..],response,false,storage,target,2),program);
        program[program.len-1].trigger = trigger;
    }
    js_expect(source,p,")");
    js_expect(source,p,";");
}
fn lex_compile(html: const u8[:], tree: const Node[:], source: const u8[:], program: ScriptEdit[>..]&, storage: u8[>..]&) {
    var bindings: LexBinding[>..] = [];
    var funcs: LexFunction[>..] = [];
    var ops: ScriptEdit[>..] = [];
    var p = 0;
    while true {
        js_space(source,p);
        if p == source.len { return; }
        if lex_keyword(source,p,"const") {
            let name = lex_name(source,p);
            if lex_lookup(source,name,bindings[0..]) >= 0 || lex_function_id(source,name,funcs[0..]) >= 0 {
                abort("duplicate fixture script declaration");
            }
            js_expect(source,p,"=");
            js_space(source,p);
            if p < source.len && source[p] == 40 {
                if funcs.len >= 8 { abort("fixture callback count exceeds limit"); }
                let start = ops.len;
                lex_function(html,tree,source,p,bindings[0..],ops,storage);
                funcs.push(LexFunction{name,start,ops.len});
            } else {
                let node = js_element(html,tree,source,p);
                lex_bind(source,name,node,bindings);
            }
            js_expect(source,p,";");
        } else if lex_keyword(source,p,"fetch") {
            js_request_args(html,tree,source,p,false,bindings[0..]);
            let response = lex_dot_then(source,p);
            lex_json_call(source,p,response);
            js_expect(source,p,")");
            let array = lex_dot_then(source,p);
            lex_same(source,p,array);
            js_expect(source,p,".");
            lex_word(source,p,"forEach");
            js_expect(source,p,"(");
            let name = lex_name(source,p);
            js_expect(source,p,")");
            js_expect(source,p,")");
            js_expect(source,p,";");
            let trigger = 100000+program.len;
            lex_push(ScriptEdit{-1,trigger,0,0,4,0,-1},program);
            lex_apply(source,name,funcs[0..],ops[0..],trigger,program);
        } else {
            let target = lex_node(html,tree,source,p,bindings[0..]);
            lex_submit(html,tree,source,p,target,bindings[0..],funcs[0..],ops[0..],program,storage);
        }
    }
}

fn js_compile(html: const u8[:], tree: const Node[:], source: const u8[:], program: ScriptEdit[>..]&, storage: u8[>..]&, fetching: bool) {
    var p = 0;
    if fetching && lex_keyword(source,p,"const") {
        lex_compile(html,tree,source,program,storage);
        return;
    }
    p = 0;
    while true {
        js_space(source,p);
        if p == source.len { return; }
        if fetching && js_match(source,p,"fetch") {
            js_fetch(html,tree,source,p,-1,program,storage);
            continue;
        }
        let target = js_element(html,tree,source,p);
        js_expect(source,p,".");
        if !js_match(source,p,"addEventListener") {
            js_property(html,tree,source,p,target,-1,program,storage);
        } else {
            js_expect(source,p,"(");
            var event: u8[>..] = [];
            js_string(source,p,event);
            let name = event[0..];
            let submit = exact(name,"submit");
            var trigger = target;
            let owner = tree[target];
            if submit {
                if !eq(html[owner.start..owner.end],"form") { abort("fixture script submit requires a form"); }
                trigger = -2-target;
            } else if exact(name,"click") {
                if !eq(html[owner.start..owner.end],"button") || owner.type_start < 0 ||
                   !eq(html[owner.type_start..owner.type_end],"button") {
                    abort("fixture script click requires type=button");
                }
            } else {
                abort("unsupported fixture script event");
            }
            js_expect(source,p,",");
            js_expect(source,p,"(");
            if submit { js_expect(source,p,"event"); }
            js_expect(source,p,")");
            js_expect(source,p,"=>");
            js_expect(source,p,"{");
            let first = program.len;
            var canceled = false;
            while !js_match(source,p,"}") {
                if submit && js_match(source,p,"event") {
                    js_expect(source,p,".");
                    js_expect(source,p,"preventDefault");
                    js_expect(source,p,"(");
                    js_expect(source,p,")");
                    js_expect(source,p,";");
                    if program.len >= 32 { abort("fixture script exceeds 32 operations"); }
                    program.push(ScriptEdit{trigger,target,0,0,3,0,-1});
                    canceled = true;
                } else if fetching && submit && canceled && js_match(source,p,"fetch") {
                    js_fetch(html,tree,source,p,trigger,program,storage);
                } else {
                    let item = js_element(html,tree,source,p);
                    js_expect(source,p,".");
                    js_property(html,tree,source,p,item,trigger,program,storage);
                }
            }
            if program.len == first { abort("empty fixture script handler"); }
            js_expect(source,p,")");
            js_expect(source,p,";");
        }
    }
}
fn js_dispatch(html: const u8[:], tree: const Node[:], trigger: i64, program: const ScriptEdit[:], storage: const u8[:], edits: FieldEdit[>..]&, bytes: u8[>..]&, fields: FieldEdit[>..]&, field_bytes: u8[>..]&, rows: DynamicRow[>..]&, row_bytes: u8[>..]&, request: LocalRequest&, wire: u8[>..]&, item_title: const u8[:]) -> i64 {
    var result = 0;
    for op in program {
        if op.trigger != trigger { continue; }
        if result == 0 { result = 1; }
        if op.kind == 3 { result = 2; continue; }
        if op.kind == 4 {
            if request.ticket != 0 { abort("fixture fetch already pending"); }
            request.next_id += 1;
            request.ticket = request.next_id;
            request.callback = op.target;
            request.post = op.from >= 0;
            request.sent = false;
            wire.clear();
            if !request.post { wire.append("get /api/todos\n"); }
            else {
                var value: u8[>..] = [];
                append_field_value(html,tree[op.from],fields[0..],field_bytes[0..],field_slot(fields[0..],op.from),value);
                if value.len > 192 || !printable_utf8(value[0..]) { abort("invalid fixture fetch title"); }
                var body: u8[>..] = [];
                body.append("{\"title\":");
                fixture_quote(body,value[0..]);
                body.push(125);
                wire.append("postjson 10 ");
                number(wire,body.len);
                wire.append("\n/api/todos");
                wire.append(body[0..]);
            }
            continue;
        }
        var value: u8[>..] = [];
        if op.read_kind == 1 {
            append_field_value(html,tree[op.from],fields[0..],field_bytes[0..],field_slot(fields[0..],op.from),value);
        } else if op.read_kind == 2 {
            var count = 0;
            var child = tree[op.from].first;
            while child >= 0 {
                if tree[child].kind == 1 { count += 1; }
                child = tree[child].next;
            }
            for row in rows { if row.parent == op.from { count += 1; } }
            number(value,count);
        } else if op.read_kind == 3 { value.append(item_title); }
        if value.len+op.end-op.start > 192 { abort("fixture script text budget exceeded"); }
        value.append(storage[op.start..op.end]);
        if !printable_utf8(value[0..]) { abort("invalid fixture script text"); }
        if op.kind == 1 {
            if rows.len >= 32 || tree.len+2*(rows.len+1) > 8192 { abort("fixture script node budget exceeded"); }
            let start = row_bytes.len;
            row_bytes.append(value[0..]);
            rows.push(DynamicRow{op.target,start,row_bytes.len});
        } else if op.kind == 2 {
            if !apply_leaf_text(op.target,value[0..],fields,field_bytes) { abort("fixture script edit budget exceeded"); }
        } else {
            if !apply_leaf_text(op.target,value[0..],edits,bytes) { abort("fixture script edit budget exceeded"); }
        }
    }
    return result;
}
fn js_document(bundle: const u8[:], page: Page, resources: const Page[:], program: ScriptEdit[>..]&, storage: u8[>..]&, edits: FieldEdit[>..]&, bytes: u8[>..]&, fields: FieldEdit[>..]&, field_bytes: u8[>..]&, rows: DynamicRow[>..]&, row_bytes: u8[>..]&, request: LocalRequest&, wire: u8[>..]&, fetching: bool) {
    let html = bundle[page.start..page.end];
    var tree: Node[>..] = [];
    parse(html,tree);
    var total = 0;
    var scripts = 0;
    for n in tree {
        if n.kind != 1 || !eq(html[n.start..n.end],"script") ||
           !stylesheet_active(html,tree[0..],n.parent) { continue; }
        if n.type_start >= 0 && n.type_end > n.type_start &&
           !eq(html[n.type_start..n.type_end],"text/javascript") { continue; }
        if n.src_start >= 0 {
            if !fetching { continue; }
            if n.unsupported_script_attrs { abort("unsupported bundled script attributes"); }
            var path: u8[>..] = [];
            resolve_path(bundle[page.path_start..page.path_end],html[n.src_start..n.src_end],path);
            let id = page_id(bundle,resources,path[0..]);
            if id < 0 { abort("bundled script resource not found"); }
            let resource = resources[id];
            total += resource.end-resource.start;
            scripts += 1;
            if total > 8192 || scripts > 8 { abort("fixture script source budget exceeded"); }
            js_compile(html,tree[0..],bundle[resource.start..resource.end],program,storage,fetching);
        } else if n.first >= 0 {
            let body = tree[n.first];
            total += body.end-body.start;
            scripts += 1;
            if total > 8192 || scripts > 8 { abort("fixture script source budget exceeded"); }
            js_compile(html,tree[0..],html[body.start..body.end],program,storage,fetching);
        }
    }
    // Parse all blocks before running any load operation.
    js_dispatch(html,tree[0..],-1,program[0..],storage[0..],edits,bytes,fields,field_bytes,rows,row_bytes,request,wire,"");
}
fn js_activate(html: const u8[:], tree: const Node[:], id: i64, program: const ScriptEdit[:], storage: const u8[:], edits: FieldEdit[>..]&, bytes: u8[>..]&, fields: FieldEdit[>..]&, field_bytes: u8[>..]&, rows: DynamicRow[>..]&, row_bytes: u8[>..]&, request: LocalRequest&, wire: u8[>..]&) -> bool {
    if id < 0 || field_readonly(html,tree,id) { return false; }
    if js_dispatch(html,tree,id,program,storage,edits,bytes,fields,field_bytes,rows,row_bytes,request,wire,"") == 0 {
        let form = fixture_submit_owner(html,tree,id);
        if form < 0 { return false; }
        let event = js_dispatch(html,tree,-2-form,program,storage,edits,bytes,fields,field_bytes,rows,row_bytes,request,wire,"");
        if event != 2 { return false; }
    }
    return true;
}
fn js_click(html: const u8[:], selector: const u8[:], program: const ScriptEdit[:], storage: const u8[:], edits: FieldEdit[>..]&, bytes: u8[>..]&, fields: FieldEdit[>..]&, field_bytes: u8[>..]&, rows: DynamicRow[>..]&, row_bytes: u8[>..]&, request: LocalRequest&, wire: u8[>..]&) -> bool {
    if program.len == 0 { return false; }
    var tree: Node[>..] = [];
    var rules: Rule[>..] = [];
    parse(html,tree);
    document_styles(html,tree[0..],rules);
    let id = find_rendered(html,tree[0..],rules[0..],0,selector);
    if !js_activate(html,tree[0..],id,program,storage,edits,bytes,fields,field_bytes,rows,row_bytes,request,wire) { return false; }
    write_stdout("ok\n");
    return true;
}

fn live_session(scripted: bool, fetching: bool) {
    var line: u8[>..] = [];
    pipe_line(line);
    if line.len <= 7 || !exact(line[0..7],"bundle ") { abort("expected bundle header"); }
    var size = 0;
    for c in line[7..] {
        if c < 48 || c > 57 { abort("invalid bundle size"); }
        size = size*10 + (c-48) as i64;
        if size > 2097152 { abort("bundle exceeds 2 MiB"); }
    }
    var source: u8[>..] = [];
    if size == 0 || !read_stdin(source,size) || source.len != size { abort("truncated bundle payload"); }
    let s = source[0..];
    var pages: Page[>..] = [];
    var resources: Page[>..] = [];
    var unused_images: RasterRef[>..] = [];
    if parse_bundle(s,pages,resources,fetching,unused_images,false) != size { abort("bundle must end at run marker"); }
    var history: i64[>..] = [];
    var current = -1;
    var snapshots = 0;
    var edits: FieldEdit[>..] = [];
    var field_bytes: u8[>..] = [];
    var text_edits: FieldEdit[>..] = [];
    var text_bytes: u8[>..] = [];
    var program: ScriptEdit[>..] = [];
    var script_bytes: u8[>..] = [];
    var rows: DynamicRow[>..] = [];
    var row_bytes: u8[>..] = [];
    var request = LocalRequest{0,0,0,false,false};
    var wire: u8[>..] = [];
    write_stdout("ready\n");
    flush_stdout();
    for count in 128 {
        line.clear();
        pipe_line(line);
        let cmd = line[0..];
        if exact(cmd,"quit") {
            write_stdout("bye\n");
            flush_stdout();
            return;
        }
        if fetching && exact(cmd,"request") {
            if request.ticket == 0 || request.sent { write_stdout("missing\n"); }
            else {
                var header: u8[>..] = [];
                header.append("fetch ");
                number(header,request.ticket);
                header.push(32);
                number(header,wire.len);
                header.push(10);
                write_stdout(header[0..]);
                write_stdout(wire[0..]);
                request.sent = true;
            }
            flush_stdout();
            continue;
        }
        if fetching && cmd.len >= 8 && exact(cmd[0..8],"resolve ") {
            var at = 8;
            let ticket = fixture_size(cmd,at,128);
            if at == cmd.len { abort("missing fetch status"); }
            at += 1;
            let status = fixture_size(cmd,at,599);
            if at == cmd.len { abort("missing fetch response size"); }
            at += 1;
            let size = fixture_size(cmd,at,4096);
            if at != cmd.len { abort("invalid fetch response header"); }
            var body: u8[>..] = [];
            if !read_stdin(body,size) || body.len != size { abort("truncated fetch response"); }
            if current < 0 || ticket == 0 || ticket != request.ticket || !request.sent {
                write_stdout("stale\n");
            } else {
                let p = pages[history[current]];
                let callback = request.callback;
                let post = request.post;
                request.ticket = 0;
                wire.clear();
                var titles: ApiTitle[>..] = [];
                var title_bytes: u8[>..] = [];
                if (post && status != 201) || (!post && status != 200) ||
                    !api_results(body[0..],post,titles,title_bytes) {
                    write_stdout("invalid\n");
                } else {
                    let html = s[p.start..p.end];
                    var tree: Node[>..] = [];
                    parse(html,tree);
                    for title in titles {
                        js_dispatch(html,tree[0..],callback,program[0..],script_bytes[0..],text_edits,text_bytes,edits,field_bytes,rows,row_bytes,request,wire,title_bytes[title.start..title.end]);
                    }
                    write_stdout("ok\n");
                }
            }
            flush_stdout();
            continue;
        }
        let text_query = cmd.len > 5 && exact(cmd[0..5],"text ");
        let filling = cmd.len >= 5 && exact(cmd[0..5],"fill ");
        let reading = cmd.len > 6 && exact(cmd[0..6],"value ");
        let clicking = cmd.len > 6 && exact(cmd[0..6],"click ");
        let setting = cmd.len >= 8 && exact(cmd[0..8],"settext ");
        if exact(cmd,"title") || exact(cmd,"snapshot") || text_query || filling || reading || clicking || setting {
            if current < 0 { abort("no current page"); }
            let p = pages[history[current]];
            if filling { field_command(s[p.start..p.end],cmd[5..],true,edits,field_bytes); }
            else if reading { field_command(s[p.start..p.end],cmd[6..],false,edits,field_bytes); }
            else if clicking {
                if request.ticket != 0 { write_stdout("busy\n"); }
                else if !scripted || !js_click(s[p.start..p.end],cmd[6..],program[0..],script_bytes[0..],text_edits,text_bytes,edits,field_bytes,rows,row_bytes,request,wire) {
                    click_response(s[p.start..p.end],cmd[6..],edits[0..],field_bytes[0..]);
                }
            }
            else if setting {
                if scripted { write_stdout("unsupported\n"); }
                else { set_text(s[p.start..p.end],cmd[8..],text_edits,text_bytes); }
            }
            else if text_query { text_response(s[p.start..p.end],cmd[5..],text_edits[0..],text_bytes[0..],rows[0..],row_bytes[0..]); }
            else if exact(cmd,"title") { title_response(s[p.start..p.end]); }
            else {
                snapshots += 1;
                if snapshots > 16 { abort("session exceeds 16 snapshots"); }
                render_with_edits(s[p.start..p.end],3,edits[0..],field_bytes[0..],text_edits[0..],text_bytes[0..],rows[0..],row_bytes[0..]);
            }
        } else {
            let previous = current;
            current = navigate(s,pages[0..],cmd,history,current,fetching);
            if previous != current {
                edits.clear();
                field_bytes.clear();
                text_edits.clear();
                text_bytes.clear();
                program.clear();
                script_bytes.clear();
                rows.clear();
                row_bytes.clear();
                request.ticket = 0;
                wire.clear();
                if scripted {
                    let p = pages[history[current]];
                    js_document(s,p,resources[0..],program,script_bytes,text_edits,text_bytes,edits,field_bytes,rows,row_bytes,request,wire,fetching);
                }
            }
            write_stdout("ok\n");
        }
        flush_stdout();
    }
    abort("session exceeds 128 commands");
}

struct FixtureTask {
    start: i64,
    end: i64,
}
fn fixture_size(line: const u8[:], index: i64&, max: i64) -> i64 {
    let start = index;
    var n = 0;
    while index < line.len && line[index] != 32 {
        let c = line[index];
        if c < 48 || c > 57 { abort("invalid fixture length"); }
        n = n*10 + (c-48) as i64;
        if n > max { abort("fixture length exceeds budget"); }
        index += 1;
    }
    if index == start || (index-start > 1 && line[start] == 48) { abort("invalid fixture length"); }
    return n;
}
fn utf8_text(value: const u8[:], controls: bool) -> bool {
    var p = 0;
    while p < value.len {
        let c = value[p];
        if !controls && (c < 32 || c == 127) { return false; }
        if c < 128 { p += 1; continue; }
        var width = 0;
        if c >= 194 && c <= 223 { width = 2; }
        else if c >= 224 && c <= 239 { width = 3; }
        else if c >= 240 && c <= 244 { width = 4; }
        if width == 0 || p+width > value.len { return false; }
        let next = value[p+1];
        if (c == 224 && next < 160) || (c == 237 && next > 159) ||
           (c == 240 && next < 144) || (c == 244 && next > 143) { return false; }
        for i in width-1 {
            let tail = value[p+i+1];
            if tail < 128 || tail > 191 { return false; }
        }
        p += width;
    }
    return true;
}
fn printable_utf8(value: const u8[:]) -> bool { return utf8_text(value,false); }
fn fixture_add(tasks: FixtureTask[>..]&, storage: u8[>..]&, value: const u8[:]) {
    let start = storage.len;
    storage.append(value);
    tasks.push(FixtureTask{start,storage.len});
}
fn fixture_quote(json: u8[>..]&, value: const u8[:]) {
    json.push(34);
    for c in value {
        if c == 34 || c == 92 { json.push(92); }
        json.push(c);
    }
    json.push(34);
}
fn fixture_json(tasks: const FixtureTask[:], storage: const u8[:], status: const u8[:]) {
    var json: u8[>..] = [];
    json.push(91);
    for i in tasks.len {
        if i > 0 { json.push(44); }
        let t = tasks[i];
        fixture_quote(json,storage[t.start..t.end]);
    }
    json.push(93);
    response_header(status,json.len);
    write_stdout(json[0..]);
}
// Test-only, one synthetic origin over local pipes. No address, HTTP, files,
// redirects, request headers, or ambient authority exist in this transport.
fn todo_fixture() {
    var line: u8[>..] = [];
    var payload: u8[>..] = [];
    var tasks: FixtureTask[>..] = [];
    var storage: u8[>..] = [];
    fixture_add(tasks,storage,"Buy milk");
    fixture_add(tasks,storage,"Walk the dog");
    write_stdout("fixture-ready\n");
    flush_stdout();
    for count in 32 {
        line.clear();
        pipe_line(line);
        let l = line[0..];
        if exact(l,"quit") {
            write_stdout("bye\n");
            flush_stdout();
            return;
        }
        if exact(l,"get /api/todos") {
            fixture_json(tasks[0..],storage[0..],"json 200");
        } else if l.len > 5 && exact(l[0..5],"post ") {
            var p = 5;
            let path_len = fixture_size(l,p,192);
            if p == l.len { abort("missing fixture name length"); }
            p += 1;
            let name_len = fixture_size(l,p,64);
            if p == l.len { abort("missing fixture value length"); }
            p += 1;
            let value_len = fixture_size(l,p,192);
            if p != l.len || path_len == 0 || name_len == 0 { abort("invalid fixture frame"); }
            let size = path_len+name_len+value_len;
            payload.clear();
            if !read_stdin(payload,size) || payload.len != size { abort("truncated fixture frame"); }
            let path = payload[0..path_len];
            let name = payload[path_len..path_len+name_len];
            let value = payload[path_len+name_len..];
            if !exact(path,"/api/todos") || !exact(name,"task") || value.len == 0 || !printable_utf8(value) {
                write_stdout("denied\n");
            } else if tasks.len >= 16 {
                write_stdout("limit\n");
            } else {
                fixture_add(tasks,storage,value);
                fixture_json(tasks[0..],storage[0..],"json 201");
            }
        } else {
            write_stdout("denied\n");
        }
        flush_stdout();
    }
    abort("fixture exceeds 32 commands");
}

fn json_blank(source: const u8[:], p: i64&) {
    while p < source.len {
        let c = source[p];
        if c != 32 && c != 9 && c != 10 && c != 13 { return; }
        p += 1;
    }
}
fn json_char(source: const u8[:], p: i64&, c: u8) -> bool {
    json_blank(source,p);
    if p == source.len || source[p] != c { return false; }
    p += 1;
    return true;
}
fn json_hex4(source: const u8[:], p: i64&) -> i64 {
    if source.len-p < 4 { return -1; }
    var n = 0;
    for i in 4 {
        let ch = lower(source[p+i]);
        if ch >= 48 && ch <= 57 { n = n*16+(ch-48) as i64; }
        else if ch >= 97 && ch <= 102 { n = n*16+(ch-87) as i64; }
        else { return -1; }
    }
    p += 4;
    return n;
}
fn json_scalar(out: u8[>..]&, n: i64) {
    if n < 128 { out.push(n as u8); }
    else if n < 2048 {
        out.push((192+n/64) as u8);
        out.push((128+n%64) as u8);
    } else if n < 65536 {
        out.push((224+n/4096) as u8);
        out.push((128+n/64%64) as u8);
        out.push((128+n%64) as u8);
    } else {
        out.push((240+n/262144) as u8);
        out.push((128+n/4096%64) as u8);
        out.push((128+n/64%64) as u8);
        out.push((128+n%64) as u8);
    }
}
fn api_json_string(source: const u8[:], p: i64&, out: u8[>..]&, max: i64) -> bool {
    if !json_char(source,p,34) { return false; }
    while p < source.len {
        let ch = source[p];
        p += 1;
        if ch == 34 { return printable_utf8(out[0..]); }
        if ch < 32 { return false; }
        if ch != 92 {
            out.push(ch);
        } else {
            if p == source.len { return false; }
            let esc = source[p];
            p += 1;
            if esc == 34 || esc == 47 || esc == 92 { out.push(esc); }
            else if esc == 117 {
                var n = json_hex4(source,p);
                if n < 0 { return false; }
                if n >= 55296 && n <= 56319 {
                    if p+2 > source.len || source[p] != 92 || source[p+1] != 117 { return false; }
                    p += 2;
                    let low = json_hex4(source,p);
                    if low < 56320 || low > 57343 { return false; }
                    n = 65536+(n-55296)*1024+low-56320;
                } else if n >= 56320 && n <= 57343 { return false; }
                json_scalar(out,n);
            } else {
                // Short control escapes such as newline are valid JSON,
                // but unsupported in this single-line DOM fixture.
                return false;
            }
        }
        if out.len > max { return false; }
    }
    return false;
}
fn api_title(source: const u8[:], title: u8[>..]&) -> bool {
    var p = 0;
    var name: u8[>..] = [];
    if !json_char(source,p,123) || !api_json_string(source,p,name,16) ||
       !exact(name[0..],"title") || !json_char(source,p,58) ||
       !api_json_string(source,p,title,192) || !json_char(source,p,125) { return false; }
    json_blank(source,p);
    return p == source.len;
}
struct ApiTitle {
    start: i64,
    end: i64,
}
fn api_id(source: const u8[:], p: i64&) -> bool {
    json_blank(source,p);
    let start = p;
    while p < source.len && source[p] >= 48 && source[p] <= 57 { p += 1; }
    return p > start && p-start <= 16 && (p-start == 1 || source[start] != 48);
}
fn api_record(source: const u8[:], p: i64&, title: u8[>..]&) -> bool {
    if !json_char(source,p,123) { return false; }
    var seen_id = false;
    var seen_title = false;
    var key: u8[>..] = [];
    for i in 2 {
        if i != 0 && !json_char(source,p,44) { return false; }
        key.clear();
        if !api_json_string(source,p,key,16) || !json_char(source,p,58) { return false; }
        if exact(key[0..],"id") && !seen_id {
            if !api_id(source,p) { return false; }
            seen_id = true;
        } else if exact(key[0..],"title") && !seen_title {
            if !api_json_string(source,p,title,192) { return false; }
            seen_title = true;
        } else { return false; }
    }
    return seen_id && seen_title && json_char(source,p,125);
}
fn api_results(body: const u8[:], post: bool, titles: ApiTitle[>..]&, bytes: u8[>..]&) -> bool {
    var p = 0;
    var title: u8[>..] = [];
    if !post && !json_char(body,p,91) { return false; }
    if post || !json_char(body,p,93) {
        while true {
            title.clear();
            if titles.len >= 16 || !api_record(body,p,title) { return false; }
            let start = bytes.len;
            bytes.append(title[0..]);
            titles.push(ApiTitle{start,bytes.len});
            if post || json_char(body,p,93) { break; }
            if !json_char(body,p,44) { return false; }
        }
    }
    json_blank(body,p);
    return p == body.len;
}
fn api_object(out: u8[>..]&, id: i64, title: const u8[:]) {
    out.append("{\"id\":");
    number(out,id);
    out.append(",\"title\":");
    fixture_quote(out,title);
    out.push(125);
}
fn api_seed(out: u8[>..]&) {
    out.push(91);
    api_object(out,1,"Buy milk");
    out.push(44);
    api_object(out,2,"Walk the dog");
    out.push(93);
}
fn api_emit(status: const u8[:], content: const u8[:]) {
    response_header(status,content.len);
    write_stdout(content);
}
// Upstream-shaped, stateless GET and single-object POST on one synthetic
// route. The pipe command encodes method/content type; no HTTP is listened on.
fn todo_api() {
    var line: u8[>..] = [];
    var payload: u8[>..] = [];
    var content: u8[>..] = [];
    var title: u8[>..] = [];
    var next_id = 3;
    write_stdout("api-ready\n");
    flush_stdout();
    for count in 32 {
        line.clear();
        pipe_line(line);
        let l = line[0..];
        if exact(l,"quit") {
            write_stdout("bye\n");
            flush_stdout();
            return;
        }
        if exact(l,"get /api/todos") {
            content.clear();
            api_seed(content);
            api_emit("json 200",content[0..]);
        } else if l.len >= 9 && exact(l[0..9],"postjson ") {
            var p = 9;
            let path_len = fixture_size(l,p,192);
            if p == l.len { abort("missing API body length"); }
            p += 1;
            let body_len = fixture_size(l,p,1280);
            if p != l.len || path_len == 0 { abort("invalid API fixture frame"); }
            let size = path_len+body_len;
            payload.clear();
            if !read_stdin(payload,size) || payload.len != size { abort("truncated API fixture frame"); }
            if !exact(payload[0..path_len],"/api/todos") {
                api_emit("json 404","{\"error\":\"not found\"}");
            } else {
                title.clear();
                if !api_title(payload[path_len..],title) {
                    api_emit("json 400","{\"error\":\"invalid title\"}");
                } else {
                    content.clear();
                    api_object(content,next_id,title[0..]);
                    next_id += 1;
                    api_emit("json 201",content[0..]);
                }
            }
        } else {
            api_emit("json 404","{\"error\":\"not found\"}");
        }
        flush_stdout();
    }
    abort("API fixture exceeds 32 commands");
}

// Bounded offline CDP messages. There is deliberately no listener or socket.
struct CdpField {
    key_start: i64,
    key_end: i64,
    start: i64,
    end: i64,
}
recursive fn cdp_skip_json(s: const u8[:], p: i64&, depth: i64) -> bool {
    if depth > 12 { return false; }
    json_blank(s,p);
    if p == s.len { return false; }
    let ch = s[p];
    if ch == 34 {
        // Chromium sends the canonical JSON carriage-return string for Enter.
        // Leave it raw here; no fixture string decoder accepts it as text.
        if p+4 <= s.len && exact(s[p..p+4], "\"\\r\"") { p += 4; return true; }
        var str: u8[>..] = [];
        return api_json_string(s,p,str,4096);
    }
    if ch == 123 || ch == 91 {
        p += 1;
        var end: u8 = 93;
        if ch == 123 { end = 125; }
        if json_char(s,p,end) { return true; }
        while true {
            if ch == 123 {
                var key: u8[>..] = [];
                if !api_json_string(s,p,key,128) || !json_char(s,p,58) { return false; }
            }
            if !cdp_skip_json(s,p,depth+1) { return false; }
            if json_char(s,p,end) { return true; }
            if !json_char(s,p,44) { return false; }
        }
    }
    if ch == 116 && p+4 <= s.len && exact(s[p..p+4],"true") { p += 4; return true; }
    if ch == 102 && p+5 <= s.len && exact(s[p..p+5],"false") { p += 5; return true; }
    if ch == 110 && p+4 <= s.len && exact(s[p..p+4],"null") { p += 4; return true; }
    if ch == 45 { p += 1; }
    let start = p;
    while p < s.len && s[p] >= 48 && s[p] <= 57 { p += 1; }
    if p == start || (p-start > 1 && s[start] == 48) { return false; }
    if p < s.len && s[p] == 46 {
        p += 1;
        let frac = p;
        while p < s.len && s[p] >= 48 && s[p] <= 57 { p += 1; }
        if p == frac { return false; }
    }
    if p < s.len && lower(s[p]) == 101 {
        p += 1;
        if p < s.len && (s[p] == 43 || s[p] == 45) { p += 1; }
        let exp = p;
        while p < s.len && s[p] >= 48 && s[p] <= 57 { p += 1; }
        if p == exp { return false; }
    }
    return true;
}
fn cdp_field(fields: const CdpField[:], names: const u8[:], key: const u8[:]) -> CdpField {
    for f in fields { if exact(names[f.key_start..f.key_end],key) { return f; } }
    return CdpField{0,0,-1,-1};
}
fn cdp_object(s: const u8[:], fields: CdpField[>..]&, names: u8[>..]&) -> bool {
    var p = 0;
    var key: u8[>..] = [];
    if !json_char(s,p,123) { return false; }
    if !json_char(s,p,125) {
        while true {
            key.clear();
            if fields.len >= 24 || !api_json_string(s,p,key,96) || !json_char(s,p,58) ||
               cdp_field(fields[0..],names[0..],key[0..]).start >= 0 { return false; }
            json_blank(s,p);
            let start = p;
            if !cdp_skip_json(s,p,0) { return false; }
            let name = names.len;
            names.append(key[0..]);
            fields.push(CdpField{name,names.len,start,p});
            if json_char(s,p,125) { break; }
            if !json_char(s,p,44) { return false; }
        }
    }
    json_blank(s,p);
    return p == s.len;
}
fn cdp_string(s: const u8[:], f: CdpField, output: u8[>..]&) -> bool {
    if f.start < 0 { return false; }
    var p = f.start;
    return api_json_string(s,p,output,256) && p == f.end;
}
fn cdp_equal(s: const u8[:], f: CdpField, expected: const u8[:]) -> bool {
    var actual: u8[>..] = [];
    return cdp_string(s,f,actual) && exact(actual[0..],expected);
}
fn cdp_id_value(s: const u8[:], f: CdpField) -> i64 {
    if f.start < 0 || f.end-f.start > 9 { return -1; }
    var n = 0;
    for c in s[f.start..f.end] {
        if c < 48 || c > 57 { return -1; }
        n = n*10+(c-48) as i64;
    }
    return n;
}
fn cdp_envelope(id: i64, session: const u8[:]) {
    var out: u8[>..] = [];
    out.append("{\"id\":");
    if id < 0 { out.append("null"); }
    else { number(out,id); }
    if session.len > 0 {
        out.append(",\"sessionId\":");
        fixture_quote(out,session);
    }
    write_stdout(out[0..]);
}
fn cdp_ok(id: i64, session: const u8[:], data: const u8[:]) {
    cdp_envelope(id,session);
    write_stdout(",\"result\":");
    write_stdout(data);
    write_stdout("}\n");
}
fn cdp_error(id: i64, session: const u8[:], code: i64, message: const u8[:]) {
    cdp_envelope(id,session);
    var out: u8[>..] = [];
    out.append(",\"error\":{\"code\":-");
    number(out,code);
    out.append(",\"message\":");
    fixture_quote(out,message);
    out.append("}}\n");
    write_stdout(out[0..]);
}
fn cdp_target_info(target_id: const u8[:], loaded: bool, attached: bool, tabs: bool, out: u8[>..]&) {
    out.append("{\"targetId\":");
    fixture_quote(out,target_id);
    out.append(",\"type\":\"page\",\"title\":\"\",\"url\":");
    if loaded { out.append("\"http://fixture.test/\""); }
    else { out.append("\"about:blank\""); }
    out.append(",\"attached\":");
    if attached { out.append("true"); } else { out.append("false"); }
    out.append(",\"canAccessOpener\":false");
    if tabs { out.append(",\"browserContextId\":\"fixture-default\""); }
    out.push(125);
}
fn cdp_target_result(id: i64, session: const u8[:], target_id: const u8[:], loaded: bool, attached: bool, tabs: bool) {
    var result: u8[>..] = [];
    result.append("{\"targetInfo\":");
    cdp_target_info(target_id,loaded,attached,tabs,result);
    result.push(125);
    cdp_ok(id,session,result[0..]);
}
fn cdp_target_event(event: const u8[:], target_id: const u8[:], loaded: bool, attached: bool, session: const u8[:], waiting: bool, tabs: bool) {
    var out: u8[>..] = [];
    out.append("{\"method\":");
    fixture_quote(out,event);
    out.append(",\"params\":{");
    if session.len > 0 {
        out.append("\"sessionId\":");
        fixture_quote(out,session);
        if waiting { out.append(",\"waitingForDebugger\":true,"); }
        else { out.append(",\"waitingForDebugger\":false,"); }
    }
    out.append("\"targetInfo\":");
    cdp_target_info(target_id,loaded,attached,tabs,out);
    out.append("}}\n");
    write_stdout(out[0..]);
}
fn cdp_base64(bytes: const u8[:]) {
    let alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var out: u8[>..] = [];
    var p = 0;
    while p < bytes.len {
        let n = bytes.len-p;
        let a = bytes[p] as i64;
        var b = 0;
        var c = 0;
        if n > 1 { b = bytes[p+1] as i64; }
        if n > 2 { c = bytes[p+2] as i64; }
        out.push(alphabet[a/4]);
        out.push(alphabet[(a%4)*16+b/16]);
        if n > 1 { out.push(alphabet[(b%16)*4+c/64]); }
        else { out.push(61); }
        if n > 2 { out.push(alphabet[c%64]); }
        else { out.push(61); }
        p += 3;
    }
    write_stdout(out[0..]);
}
fn cdp_read(line: u8[>..]&) -> bool {
    var byte: u8[>..] = [];
    while line.len <= 4096 {
        byte.clear();
        if !read_stdin(byte,1) || byte.len != 1 {
            if line.len != 0 { abort("truncated CDP fixture command"); }
            return false;
        }
        if byte[0] == 10 { return true; }
        line.push(byte[0]);
    }
    abort("CDP fixture command exceeds 4 KiB");
    return false;
}
// Read-only inspection of the renderer's bounded tree; never evaluates script.
fn cdp_dom_string(out: u8[>..]&, value: const u8[:]) {
    out.push(34);
    for c in value {
        if c == 34 || c == 92 { out.push(92); }
        if c < 32 {
            let hex = "0123456789abcdef";
            out.append("\\u00");
            out.push(hex[(c/16) as i64]);
            out.push(hex[(c%16) as i64]);
        } else { out.push(c); }
    }
    out.push(34);
}
fn cdp_dom_decoded(html: const u8[:], start: i64, end: i64, decode: bool, out: u8[>..]&) {
    let raw = html[start..end];
    if !decode { cdp_dom_string(out,raw); return; }
    var buf: u8[>..] = [];
    var p = 0;
    while p < raw.len { p += decode_text_byte(raw,p,buf); }
    cdp_dom_string(out,buf[0..]);
}
fn cdp_dom_attr(html: const u8[:], key: const u8[:], start: i64, end: i64, first: bool&, out: u8[>..]&) {
    if start < 0 { return; }
    if !first { out.push(44); }
    first = false;
    fixture_quote(out,key);
    out.push(44);
    cdp_dom_decoded(html,start,end,true,out);
}
fn cdp_dom_attributes(id: i64, sess: const u8[:], html: const u8[:], n: Node) {
    if n.tag_end >= n.end && n.tag_end-n.end > 4096 {
        cdp_error(id,sess,32000,"Fixture attribute source exceeds 4 KiB"); return;
    }
    var out: u8[>..] = [];
    var names: AttributeToken[>..] = [];
    var name: u8[>..] = [];
    var p = n.end;
    out.append("{\"attributes\":[");
    while p < n.tag_end {
        let attr = next_source_attribute(html,n.tag_end,p);
        if attr.start == attr.end { continue; }
        let raw = html[attr.start..attr.end];
        var seen = false;
        for prior in names {
            if eq(html[prior.start..prior.end],raw) { seen = true; break; }
        }
        if seen { continue; }
        if names.len >= 64 {
            cdp_error(id,sess,32000,"Fixture attribute count exceeds 64"); return;
        }
        if names.len > 0 { out.push(44); }
        names.push(attr);
        name.clear();
        for c in raw { name.push(lower(c)); }
        cdp_dom_string(out,name[0..]);
        out.push(44);
        cdp_dom_decoded(html,attr.value_start,attr.value_end,true,out);
    }
    out.append("]}");
    cdp_ok(id,sess,out[0..]);
}
recursive fn cdp_dom_node(html: const u8[:], tree: const Node[:], ix: i64, base: i64, depth: i64, out: u8[>..]&) {
    let n = tree[ix];
    let id = base+ix+1;
    out.append("{\"nodeId\":"); number(out,id);
    out.append(",\"backendNodeId\":"); number(out,id);
    if n.kind == 0 { out.append(",\"nodeType\":9,\"nodeName\":\"#document\",\"localName\":\"\",\"nodeValue\":\"\",\"documentURL\":\"http://fixture.test/\",\"baseURL\":\"http://fixture.test/\""); }
    else if n.kind >= 2 {
        out.append(",\"nodeType\":3,\"nodeName\":\"#text\",\"localName\":\"\",\"nodeValue\":");
        let parent = tree[n.parent];
        let raw = parent.kind == 1 && (eq(html[parent.start..parent.end],"script") || eq(html[parent.start..parent.end],"style"));
        cdp_dom_decoded(html,n.start,n.end,!raw && n.kind != 3,out);
    } else {
        out.append(",\"nodeType\":1,\"nodeName\":\"");
        for c in html[n.start..n.end] {
            var upper = c;
            if c >= 97 && c <= 122 { upper = c-32; }
            out.push(upper);
        }
        out.append("\",\"localName\":\"");
        for c in html[n.start..n.end] { out.push(lower(c)); }
        out.append("\",\"nodeValue\":\"\",\"attributes\":[");
        var first = true;
        cdp_dom_attr(html,"id",n.id_start,n.id_end,first,out);
        cdp_dom_attr(html,"class",n.class_start,n.class_end,first,out);
        cdp_dom_attr(html,"style",n.style_start,n.style_end,first,out);
        cdp_dom_attr(html,"href",n.href_start,n.href_end,first,out);
        cdp_dom_attr(html,"src",n.src_start,n.src_end,first,out);
        cdp_dom_attr(html,"name",n.name_start,n.name_end,first,out);
        cdp_dom_attr(html,"type",n.type_start,n.type_end,first,out);
        cdp_dom_attr(html,"value",n.value_start,n.value_end,first,out);
        cdp_dom_attr(html,"action",n.action_start,n.action_end,first,out);
        cdp_dom_attr(html,"method",n.method_start,n.method_end,first,out);
        out.push(93);
    }
    if n.kind < 2 {
        var count = 0;
        var child = n.first;
        while child >= 0 { count += 1; child = tree[child].next; }
        out.append(",\"childNodeCount\":"); number(out,count);
        if depth > 0 && count > 0 {
            out.append(",\"children\":[");
            child = n.first;
            while child >= 0 {
                if child != n.first { out.push(44); }
                cdp_dom_node(html,tree,child,base,depth-1,out);
                child = tree[child].next;
            }
            out.push(93);
        }
    }
    out.push(125);
}
fn cdp_dom_selector(s: const u8[:], parts: SelectorPart[>..]&) -> bool {
    return s.len <= 128 && selector_chain(s,0,s.len,false,parts);
}
fn cdp_dom_next(tree: const Node[:], scope: i64, i: i64) -> i64 {
    if tree[i].first >= 0 { return tree[i].first; }
    var a = i;
    while a != scope && tree[a].next < 0 { a = tree[a].parent; }
    if a != scope { return tree[a].next; }
    return -1;
}
fn cdp_dom_query(html: const u8[:], tree: const Node[:], scope: i64, base: i64, s: const u8[:], parts: const SelectorPart[:], all: bool, out: u8[>..]&) {
    if all { out.append("{\"nodeIds\":["); }
    else { out.append("{\"nodeId\":"); }
    var count = 0;
    var i = tree[scope].first;
    while i >= 0 {
        let seen = i;
        i = cdp_dom_next(tree,scope,i);
        if selector_score(html,s,tree,seen,parts) < 0 { continue; }
        if count > 0 { out.push(44); }
        number(out,base+seen+1);
        count += 1;
        if !all { break; }
    }
    if all { out.push(93); }
    else if count == 0 { out.push(48); }
    out.push(125);
}
fn cdp_dom_updated(session: const u8[:]) {
    var event: u8[>..] = [];
    event.append("{\"method\":\"DOM.documentUpdated\",\"sessionId\":");
    fixture_quote(event,session);
    event.append(",\"params\":{}}\n");
    write_stdout(event[0..]);
}
fn cdp_project(html: const u8[:], tree: Node[>..]&, source: u8[>..]&, rows: const DynamicRow[:], row_bytes: const u8[:], edits: const FieldEdit[:], bytes: const u8[:]) {
    tree.clear();
    source.clear();
    parse(html,tree);
    attach_rows(html,tree,rows,row_bytes,source);
    for i in edits.len {
        let id = edits[i].node;
        var child = tree[id].first;
        while child >= 0 {
            tree[child].kind = -1;
            child = tree[child].next;
        }
        tree[id].first = -1;
        tree[id].last = -1;
        tree[id].last_element = -1;
        if edits[i].len > 0 {
            let start = source.len;
            source.append(bytes[192*i..192*i+edits[i].len]);
            append_node(tree,make_node(3,id,start,source.len));
        }
    }
}
fn fixture_visible_with_rules(html: const u8[:], tree: const Node[:], rules: const Rule[:], id: i64) -> bool {
    var p = id;
    var visibility = -1;
    while p > 0 {
        let item = tree[p];
        if item.kind != 1 || item.hidden || skip_rendered_element(html[item.start..item.end]) { return false; }
        let c = compute_cascade(html,rules,tree,p,Style{16,1513239,false});
        if c.display == 0 { return false; }
        if visibility < 0 && c.visibility >= 0 { visibility = c.visibility; }
        p = item.parent;
    }
    return visibility != 1;
}
fn cdp_fixture_visible(html: const u8[:], tree: const Node[:], id: i64) -> bool {
    var rules: Rule[>..] = [];
    document_styles(html,tree,rules);
    return fixture_visible_with_rules(html,tree,rules[0..],id);
}
fn cdp_fixture_click_allowed(html: const u8[:], tree: const Node[:], id: i64, program: const ScriptEdit[:]) -> bool {
    let n = tree[id];
    if !eq(html[n.start..n.end],"button") || field_readonly(html,tree,id) { return false; }
    for op in program { if op.trigger == id { return true; } }
    let form = fixture_submit_owner(html,tree,id);
    if form < 0 { return false; }
    for op in program { if op.trigger == -2-form && op.kind == 3 { return true; } }
    return false;
}
fn cdp_flag(s: const u8[:], field: CdpField) -> i64 {
    if field.start >= 0 {
        if exact(s[field.start..field.end],"true") { return 1; }
        if exact(s[field.start..field.end],"false") { return 0; }
    }
    return -1;
}
fn cdp_frame_info(frame: const u8[:], loaded: bool, loader: const u8[:], out: u8[>..]&) {
    out.append("{\"id\":"); fixture_quote(out,frame); out.append(",\"mimeType\":\"text/html\",\"loaderId\":");
    fixture_quote(out,loader);
    if loaded { out.append(",\"url\":\"http://fixture.test/\",\"securityOrigin\":\"http://fixture.test\"}"); }
    else { out.append(",\"url\":\"about:blank\",\"securityOrigin\":\"://\"}"); }
}
fn cdp_page_event(method: const u8[:], session: const u8[:], frame: const u8[:], loader: const u8[:], name: const u8[:], tick: i64) {
    var out: u8[>..] = [];
    out.append("{\"method\":");
    fixture_quote(out,method);
    out.append(",\"sessionId\":");
    fixture_quote(out,session);
    out.append(",\"params\":{");
    if exact(method,"Page.frameNavigated") {
        out.append("\"frame\":");
        cdp_frame_info(frame,true,loader,out);
        out.append(",\"type\":\"Navigation\"");
    } else {
        if name.len > 0 {
            out.append("\"frameId\":"); fixture_quote(out,frame); out.append(",\"loaderId\":");
            fixture_quote(out,loader);
            out.append(",\"name\":");
            fixture_quote(out,name);
            out.push(44);
        }
        out.append("\"timestamp\":");
        number(out,tick);
    }
    out.append("}}\n");
    write_stdout(out[0..]);
}

struct CdpTarget {
    serial: i64,
    attached: bool,
    loaded: bool,
    waiting: bool,
    page_enabled: bool,
    lifecycle: bool,
    dom_enabled: bool,
    navigation: i64,
    runtime_enabled: bool,
    blank_preload: bool,
}
struct CdpNodeHandle {
    serial: i64,
    generation: i64,
    owner: i64,
    node: i64,
}
root struct CdpTab {
    tree: Node[>..],
    source: u8[>..],
    original: Node[>..],
    program: ScriptEdit[>..],
    script_bytes: u8[>..],
    edits: FieldEdit[>..],
    field_bytes: u8[>..],
    text_edits: FieldEdit[>..],
    text_bytes: u8[>..],
    rows: DynamicRow[>..],
    row_bytes: u8[>..],
    wire: u8[>..],
    request: LocalRequest,
    dom_base: i64,
    focused: i64,
    pressed: i64, // Node ID + 1; zero means no supported control pressed.
    pdf_bytes: u8[>..],
    pdf_cursor: i64,
    pdf_serial: i64,
    handles: CdpNodeHandle[>..],
    handle_serial: i64,
    scroll_y: i64 = 0,
}
fn cdp_clear_tab(tab: CdpTab&) {
    tab.tree.clear();
    tab.source.clear();
    tab.original.clear();
    tab.program.clear();
    tab.script_bytes.clear();
    tab.edits.clear();
    tab.field_bytes.clear();
    tab.text_edits.clear();
    tab.text_bytes.clear();
    tab.rows.clear();
    tab.row_bytes.clear();
    tab.wire.clear();
    tab.request = LocalRequest{0,0,0,false,false};
    tab.dom_base = 0;
    tab.focused = -1;
    tab.pressed = 0;
    tab.scroll_y = 0;
    tab.handles.clear();
    cdp_clear_pdf(tab);
}
fn cdp_target(serial: i64) -> CdpTarget {
    return CdpTarget{serial,false,false,false,false,false,false,0,false,false};
}
fn cdp_identifier(out: u8[>..]&, prefix: const u8[:], serial: i64) {
    out.append(prefix);
    number(out,serial);
}
fn cdp_loader(target: CdpTarget, out: u8[>..]&) {
    if target.navigation == 0 { cdp_identifier(out,"blank-",target.serial); }
    else { cdp_identifier(out,"fixture-loader-",target.navigation); }
}
fn cdp_tab_for(value: const u8[:], targets: const CdpTarget[:], session: bool) -> i64 {
    for i in targets.len {
        let target = targets[i];
        if target.serial == 0 || (session && !target.attached) { continue; }
        var name: u8[>..] = [];
        if session { cdp_identifier(name,"session-",target.serial); }
        else { cdp_identifier(name,"page-",target.serial); }
        if exact(name[0..],value) { return i; }
    }
    return -1;
}
fn cdp_notify_target(target: CdpTarget, event: const u8[:], tabs: bool) {
    var name: u8[>..] = [];
    var session: u8[>..] = [];
    cdp_identifier(name,"page-",target.serial);
    if exact(event,"Target.attachedToTarget") { cdp_identifier(session,"session-",target.serial); }
    cdp_target_event(event,name[0..],target.loaded,target.attached,session[0..],target.waiting,tabs);
}
fn cdp_close_target(target: CdpTarget, discover: bool) {
    var event: u8[>..] = [];
    var name: u8[>..] = [];
    var session: u8[>..] = [];
    cdp_identifier(name,"page-",target.serial);
    cdp_identifier(session,"session-",target.serial);
    if target.attached {
        event.append("{\"method\":\"Target.detachedFromTarget\",\"params\":{\"sessionId\":");
        fixture_quote(event,session[0..]);
        event.append(",\"targetId\":");
        fixture_quote(event,name[0..]);
        event.append("}}\n");
        write_stdout(event[0..]);
        event.clear();
    }
    if discover {
        event.append("{\"method\":\"Target.targetDestroyed\",\"params\":{\"targetId\":");
        fixture_quote(event,name[0..]);
        event.append("}}\n");
        write_stdout(event[0..]);
    }
}
// These notices identify the committed fixture document to a CDP client.
// The bounded read-only evaluator never creates remote objects.
fn cdp_runtime_notice(session: const u8[:], frame: const u8[:], target: CdpTarget, clear: bool) {
    var event: u8[>..] = [];
    if clear { event.append("{\"method\":\"Runtime.executionContextsCleared\",\"params\":{},\"sessionId\":"); }
    else {
        event.append("{\"method\":\"Runtime.executionContextCreated\",\"params\":{\"context\":{\"id\":");
        number(event,target.serial*256+target.navigation+1);
        event.append(",\"origin\":");
        if target.loaded { fixture_quote(event,"http://fixture.test"); } else { fixture_quote(event,"://"); }
        event.append(",\"name\":\"\",\"auxData\":{\"isDefault\":true,\"type\":\"default\",\"frameId\":");
        fixture_quote(event,frame);
        event.append("}}},\"sessionId\":");
    }
    fixture_quote(event,session);
    event.append("}\n");
    write_stdout(event[0..]);
}
// A fixture connection can have one browser observer and one read-only
// observer per target. Observer IDs are never reused on this connection.
fn cdp_inspector_id(out: u8[>..]&, serial: i64) {
    cdp_identifier(out,"inspect-",serial);
}
fn cdp_session_result(id: i64, scope: const u8[:], child: const u8[:]) {
    var result: u8[>..] = [];
    result.append("{\"sessionId\":");
    fixture_quote(result,child);
    result.push(125);
    cdp_ok(id,scope,result[0..]);
}
fn cdp_inspector_detached(serial: i64) {
    var event: u8[>..] = [];
    var child: u8[>..] = [];
    cdp_inspector_id(child,serial);
    event.append("{\"method\":\"Target.detachedFromTarget\",\"sessionId\":\"inspect-browser\",\"params\":{\"sessionId\":");
    fixture_quote(event,child[0..]);
    event.append("}}\n");
    write_stdout(event[0..]);
}
fn cdp_empty_world(params: const u8[:], pf: const CdpField[:], pn: const u8[:]) -> bool {
    if pf.len != 2 || !cdp_equal(params,cdp_field(pf,pn,"source"),"") { return false; }
    var world: u8[>..] = [];
    let prefix = "__playwright_utility_world_page@";
    if !cdp_string(params,cdp_field(pf,pn,"worldName"),world) || world.len != prefix.len+32 ||
        !exact(world[0..prefix.len],prefix) { return false; }
    for i in 32 {
        let c = world[prefix.len+i];
        if !((c >= 48 && c <= 57) || (c >= 97 && c <= 102)) { return false; }
    }
    return true;
}
// These are fixture controls, not a generic browser focus model.
fn cdp_fixture_tab(html: const u8[:], tree: const Node[:], after: i64, reverse: bool) -> i64 {
    var rules: Rule[>..] = [];
    document_styles(html,tree,rules);
    var id = after+1;
    var step = 1;
    if reverse {
        id = if after < 0 { tree.len-1 } else { after-1 };
        step = -1;
    }
    while id >= 0 && id < tree.len {
        let n = tree[id];
        if n.kind == 1 && (plain_input(html,n) || eq(html[n.start..n.end],"button")) &&
            !field_disabled(html,tree,id) && fixture_visible_with_rules(html,tree,rules[0..],id) { return id; }
        id += step;
    }
    return -1;
}
fn cdp_fixture_key(params: const u8[:], pf: const CdpField[:], pn: const u8[:]) -> i64 {
    let key = cdp_field(pf,pn,"key");
    var name = "";
    var vk = 0;
    if cdp_equal(params,key,"Tab") { name = "Tab"; vk = 9; }
    else if cdp_equal(params,key,"Enter") { name = "Enter"; vk = 13; }
    else if cdp_equal(params,key,"Shift") { name = "Shift"; vk = 16; }
    else if cdp_equal(params,key,"PageUp") { name = "PageUp"; vk = 33; }
    else if cdp_equal(params,key,"PageDown") { name = "PageDown"; vk = 34; }
    else if cdp_equal(params,key,"End") { name = "End"; vk = 35; }
    else if cdp_equal(params,key,"Home") { name = "Home"; vk = 36; }
    else { return -1; }
    let phase = cdp_field(pf,pn,"type");
    let up = cdp_equal(params,phase,"keyUp");
    if !up && !cdp_equal(params,phase,"rawKeyDown") &&
        !(vk == 13 && cdp_equal(params,phase,"keyDown")) { return -1; }
    var reverse = false;
    for f in pf {
        let k = pn[f.key_start..f.key_end];
        if exact(k,"key") || exact(k,"type") { continue; }
        if exact(k,"code") && cdp_equal(params,f,name) { continue; }
        if exact(k,"windowsVirtualKeyCode") && cdp_id_value(params,f) == vk { continue; }
        if vk == 16 && exact(k,"code") &&
            (cdp_equal(params,f,"ShiftLeft") || cdp_equal(params,f,"ShiftRight")) { continue; }
        if exact(k,"modifiers") {
            let mods = cdp_id_value(params,f);
            if mods == 0 { continue; }
            if mods == 8 && (vk == 9 || vk == 16) { reverse = vk == 9; continue; }
        }
        if exact(k,"location") && (cdp_id_value(params,f) == 0 ||
            (vk == 16 && (cdp_id_value(params,f) == 1 || cdp_id_value(params,f) == 2))) { continue; }
        if (exact(k,"autoRepeat") || exact(k,"isKeypad")) && cdp_flag(params,f) == 0 { continue; }
        if exact(k,"commands") && exact(params[f.start..f.end],"[]") { continue; }
        if !up && (exact(k,"text") || exact(k,"unmodifiedText")) &&
            (cdp_equal(params,f,"") || (vk == 13 && exact(params[f.start..f.end],"\"\\r\""))) { continue; }
        return -1;
    }
    if up || vk == 16 { return 0; }
    if reverse { return 109; } // Shift+Tab, never a virtual key it can accept.
    return vk;
}
fn cdp_activate_button(html: const u8[:], node: i64, tab: CdpTab&, dom_next: i64&) -> bool {
    if tab.request.ticket != 0 || !cdp_fixture_click_allowed(html,tab.original[0..],node,tab.program[0..]) ||
       !js_activate(html,tab.original[0..],node,tab.program[0..],tab.script_bytes[0..],tab.text_edits,tab.text_bytes,tab.edits,tab.field_bytes,tab.rows,tab.row_bytes,tab.request,tab.wire) { return false; }
    cdp_project(html,tab.tree,tab.source,tab.rows[0..],tab.row_bytes[0..],tab.text_edits[0..],tab.text_bytes[0..]);
    dom_next += 8192;
    tab.dom_base = dom_next;
    return true;
}
// Only primary clicks on painted input rectangles or button text cells.
// Render and hit-test the same projected tree and the same native layout.
fn cdp_layout(tab: CdpTab&, bundle: const u8[:], images: const RasterRef[:], base: const u8[:], paint: PaintOp[>..]&, literals: u8[>..]&, box: LayoutBox&) -> i64 {
    var no_text_edits: FieldEdit[>..] = [];
    return layout_dom_assets(tab.source[0..],tab.tree[0..],tab.edits[0..],tab.field_bytes[0..],
        no_text_edits[0..],"",paint,literals,box,bundle,images,base);
}
// Keep layout in document coordinates. Convert at the viewport boundary
// and bound the offset to the rendered root's measured vertical extent.
fn cdp_content_height(flow: i64, paint: const PaintOp[:]) -> i64 {
    var bottom = flow-16;
    if bottom < 600 { bottom = 600; }
    for run in paint {
        var end = run.y+run.height;
        if run.start >= 0 && run.raster_width == 0 { end = run.y+run.style.size/4; }
        if end > bottom { bottom = end; }
    }
    return bottom;
}
fn cdp_viewport_height(tab: CdpTab&, bundle: const u8[:], images: const RasterRef[:], base: const u8[:]) -> i64 {
    var paint: PaintOp[>..] = [];
    var literals: u8[>..] = [];
    var box = box_for(-1);
    let flow = cdp_layout(tab,bundle,images,base,paint,literals,box);
    let height = cdp_content_height(flow,paint[0..]);
    if tab.scroll_y > height-600 { tab.scroll_y = height-600; }
    return height;
}
fn cdp_scroll_by(tab: CdpTab&, delta: i64, maximum: i64) {
    tab.scroll_y += delta;
    if tab.scroll_y < 0 { tab.scroll_y = 0; }
    if tab.scroll_y > maximum { tab.scroll_y = maximum; }
    tab.pressed = 0;
}
fn cdp_control_top(run: PaintOp) -> i64 {
    if run.start >= 0 { return run.y-run.height*11/14; }
    return run.y;
}
fn cdp_reveal_focus(tab: CdpTab&, bundle: const u8[:], images: const RasterRef[:], base: const u8[:]) {
    if tab.focused <= 0 { return; }
    var paint: PaintOp[>..] = [];
    var literals: u8[>..] = [];
    var box = box_for(tab.focused);
    let flow = cdp_layout(tab,bundle,images,base,paint,literals,box);
    let maximum = cdp_content_height(flow,paint[0..])-600;
    var top = 0;
    var bottom = 0;
    var found = false;
    if box.found && box.border.height > 0 {
        top = box.border.y;
        bottom = top+box.border.height;
        found = true;
    } else {
        // Inline button geometry in the fixture consists of painted text.
        for run in paint {
            if run.control != tab.focused || run.style.invisible || run.height <= 0 { continue; }
            let start = cdp_control_top(run);
            let end = start+run.height;
            if !found || start < top { top = start; }
            if !found || end > bottom { bottom = end; }
            found = true;
        }
    }
    var offset = tab.scroll_y;
    if offset > maximum { offset = maximum; }
    if found {
        let edge = offset+600;
        if bottom <= offset || top >= edge { offset = top+(bottom-top)/2-300; }
        else if top < offset && bottom <= edge { offset = top; }
        else if bottom > edge && top >= offset { offset = bottom-600; }
    }
    if offset != tab.scroll_y { cdp_scroll_by(tab,offset-tab.scroll_y,maximum); }
}
fn cdp_scrolled_quad(out: u8[>..]&, rect: Rectangle, y: i64) {
    var viewport = rect;
    viewport.y -= y;
    cdp_quad(out,viewport);
}
fn cdp_layout_metrics(id: i64, sess: const u8[:], scroll: i64, height: i64) {
    var out: u8[>..] = [];
    out.push(123);
    for legacy in 2 {
        if legacy == 0 { out.append("\"cssLayoutViewport\":"); }
        else { out.append(",\"layoutViewport\":"); }
        out.append("{\"pageX\":0,\"pageY\":"); number(out,scroll);
        out.append(",\"clientWidth\":800,\"clientHeight\":600}");
        if legacy == 0 { out.append(",\"cssVisualViewport\":"); }
        else { out.append(",\"visualViewport\":"); }
        out.append("{\"offsetX\":0,\"offsetY\":0,\"pageX\":0,\"pageY\":"); number(out,scroll);
        out.append(",\"clientWidth\":800,\"clientHeight\":600,\"scale\":1}");
        if legacy == 0 { out.append(",\"cssContentSize\":"); }
        else { out.append(",\"contentSize\":"); }
        out.append("{\"x\":0,\"y\":0,\"width\":800,\"height\":"); number(out,height); out.push(125);
    }
    out.push(125);
    cdp_ok(id,sess,out[0..]);
}
fn cdp_fixture_hit(tab: CdpTab&, x: i64, y: i64, bundle: const u8[:], images: const RasterRef[:], base: const u8[:]) -> i64 {
    var paint: PaintOp[>..] = [];
    var literals: u8[>..] = [];
    var box = box_for(-1);
    let flow = cdp_layout(tab,bundle,images,base,paint,literals,box);
    let maximum = cdp_content_height(flow,paint[0..])-600;
    if tab.scroll_y > maximum { tab.scroll_y = maximum; }
    let document_y = y+tab.scroll_y;
    var i = paint.len;
    while i > 0 {
        i -= 1;
        let run = paint[i];
        if run.style.invisible || (run.start == -1 && run.control < 0) { continue; }
        let top = cdp_control_top(run);
        if x >= run.x && x < run.x+run.width && document_y >= top && document_y < top+run.height {
            if run.control > 0 && run.control < tab.original.len { return run.control; }
            return -1;
        }
    }
    return -1;
}
fn cdp_wheel_delta(s: const u8[:], f: CdpField) -> i64 {
    if f.start < 0 { return 1000001; }
    var start = f.start;
    let negative = s[start] == 45;
    if negative { start += 1; }
    if start == f.end || f.end-start > 7 { return 1000001; }
    let amount = cdp_id_value(s,CdpField{0,0,start,f.end});
    if amount < 0 || amount > 1000000 { return 1000001; }
    if negative { return -amount; }
    return amount;
}
fn cdp_fixture_wheel(params: const u8[:], pf: const CdpField[:], pn: const u8[:]) -> bool {
    if cdp_wheel_delta(params,cdp_field(pf,pn,"deltaX")) != 0 ||
       cdp_wheel_delta(params,cdp_field(pf,pn,"deltaY")) == 1000001 { return false; }
    for f in pf {
        let k = pn[f.key_start..f.key_end];
        if exact(k,"type") || exact(k,"x") || exact(k,"y") || exact(k,"deltaX") || exact(k,"deltaY") { continue; }
        if (exact(k,"modifiers") || exact(k,"buttons")) && cdp_id_value(params,f) == 0 { continue; }
        if exact(k,"button") && cdp_equal(params,f,"none") { continue; }
        if exact(k,"pointerType") && cdp_equal(params,f,"mouse") { continue; }
        return false;
    }
    return true;
}
fn cdp_fixture_mouse(params: const u8[:], pf: const CdpField[:], pn: const u8[:]) -> i64 {
    let kind = cdp_field(pf,pn,"type");
    var phase = 0;
    var button = "none";
    var buttons = 0;
    if cdp_equal(params,kind,"mousePressed") { phase = 1; button = "left"; buttons = 1; }
    else if cdp_equal(params,kind,"mouseReleased") { phase = 2; button = "left"; }
    else if !cdp_equal(params,kind,"mouseMoved") { return -1; }
    if !cdp_equal(params,cdp_field(pf,pn,"button"),button) ||
       cdp_id_value(params,cdp_field(pf,pn,"buttons")) != buttons { return -1; }
    if phase > 0 && cdp_id_value(params,cdp_field(pf,pn,"clickCount")) != 1 { return -1; }
    for f in pf {
        let k = pn[f.key_start..f.key_end];
        if exact(k,"x") || exact(k,"y") || exact(k,"type") || exact(k,"button") || exact(k,"buttons") { continue; }
        if phase > 0 && exact(k,"clickCount") { continue; }
        if exact(k,"modifiers") && cdp_id_value(params,f) == 0 { continue; }
        if exact(k,"force") && ((phase == 1 && exact(params[f.start..f.end],"0.5")) ||
           (phase != 1 && cdp_id_value(params,f) == 0)) { continue; }
        return -1;
    }
    return phase;
}
// Parse the tiny trusted expression grammar without executing arbitrary JS.
// Result statuses: 1 scalar, 0 outside grammar, -1 too large/invalid value.
fn cdp_eval_token(source: const u8[:], p: i64&, token: const u8[:]) -> bool {
    let q = blank(source,p,source.len);
    if q+token.len > source.len || !exact(source[q..q+token.len],token) { return false; }
    p = q+token.len;
    return true;
}
fn cdp_eval_selector(source: const u8[:], p: i64&, selector: u8[>..]&) -> bool {
    p = blank(source,p,source.len);
    if p == source.len || (source[p] != 34 && source[p] != 39) { return false; }
    let quote = source[p];
    p += 1;
    while p < source.len {
        let c = source[p];
        p += 1;
        if c == quote { return true; }
        // The CSS subset contains no string tokens or escapes.
        if c == 92 || c < 32 || selector.len == 128 { return false; }
        selector.push(c);
    }
    return false;
}
fn cdp_eval_text(html: const u8[:], tree: const Node[:], scope: i64, result: u8[>..]&) -> bool {
    var i = tree[scope].first;
    while i >= 0 {
        let n = tree[i];
        if n.kind == 2 || n.kind == 3 {
            let parent = tree[n.parent];
            let literal = n.kind == 3 || (parent.kind == 1 &&
                (eq(html[parent.start..parent.end],"script") || eq(html[parent.start..parent.end],"style")));
            let raw = html[n.start..n.end];
            if literal {
                if result.len+raw.len > 4096 { return false; }
                result.append(raw);
            } else {
                var j = 0;
                while j < raw.len {
                    j += decode_text_byte(raw,j,result);
                    if result.len > 4096 { return false; }
                }
            }
        }
        i = cdp_dom_next(tree,scope,i);
    }
    return true;
}
fn cdp_eval_readonly(expression: const u8[:], tab: CdpTab&, by_value: bool, result: u8[>..]&, node: i64&) -> i64 {
    var p = 0;
    if !cdp_eval_token(expression,p,"document") || !cdp_eval_token(expression,p,".") { return 0; }
    let all = cdp_eval_token(expression,p,"querySelectorAll");
    if !all && !cdp_eval_token(expression,p,"querySelector") { return 0; }
    var selector: u8[>..] = [];
    if !cdp_eval_token(expression,p,"(") || !cdp_eval_selector(expression,p,selector) ||
       !cdp_eval_token(expression,p,")") { return 0; }
    let raw = !all && !by_value && blank(expression,p,expression.len) == expression.len;
    let optional = !raw && !all && cdp_eval_token(expression,p,"?.");
    if !raw && !optional && !cdp_eval_token(expression,p,".") { return 0; }
    var value = false;
    if all {
        if !cdp_eval_token(expression,p,"length") { return 0; }
    } else if !raw {
        value = cdp_eval_token(expression,p,"value");
        if !value && !cdp_eval_token(expression,p,"textContent") { return 0; }
    }
    if blank(expression,p,expression.len) != expression.len { return 0; }
    var parts: SelectorPart[>..] = [];
    if !cdp_dom_selector(selector[0..],parts) { return 0; }
    var i = tab.tree[0].first;
    var count = 0;
    var matched = -1;
    while i >= 0 {
        if selector_score(tab.source[0..],selector[0..],tab.tree[0..],i,parts[0..]) >= 0 {
            if !all { matched = i; break; }
            count += 1;
        }
        i = cdp_dom_next(tab.tree[0..],0,i);
    }
    if raw {
        if matched >= 0 { node = matched; return 2; }
        result.append("{\"result\":{\"type\":\"object\",\"subtype\":\"null\",\"value\":null}}");
    } else if all {
        result.append("{\"result\":{\"type\":\"number\",\"value\":");
        number(result,count);
        result.append("}}");
    } else if matched < 0 {
        if !optional { return -1; }
        result.append("{\"result\":{\"type\":\"undefined\"}}");
    } else {
        var str: u8[>..] = [];
        if value {
            let n = tab.tree[matched];
            if !plain_input(tab.source[0..],n) { return -1; }
            append_field_value(tab.source[0..],n,tab.edits[0..],tab.field_bytes[0..],field_slot(tab.edits[0..],matched),str);
            if str.len > 4096 { return -1; }
        } else if !cdp_eval_text(tab.source[0..],tab.tree[0..],matched,str) { return -1; }
        result.append("{\"result\":{\"type\":\"string\",\"value\":");
        cdp_dom_string(result,str[0..]);
        result.append("}}");
    }
    return 1;
}
fn cdp_clear_pdf(tab: CdpTab&) {
    tab.pdf_bytes.clear();
    tab.pdf_cursor = 0;
    tab.pdf_serial = 0;
}
// Accept either the viewport-only stream or a standard client request for
// zero-margin Letter, screen colors and backgrounds, and one untagged page.
fn cdp_pdf_stream_kind(params: const u8[:], pf: const CdpField[:], pn: const u8[:]) -> i64 {
    if !cdp_equal(params,cdp_field(pf,pn,"transferMode"),"ReturnAsStream") { return -1; }
    if pf.len == 1 { return 0; }
    if pf.len != 17 { return -1; }
    for f in pf {
        let k = pn[f.key_start..f.key_end];
        if exact(k,"transferMode") { continue; }
        if (exact(k,"landscape") || exact(k,"displayHeaderFooter") || exact(k,"preferCSSPageSize") ||
            exact(k,"generateTaggedPDF") || exact(k,"generateDocumentOutline")) && cdp_flag(params,f) == 0 { continue; }
        if (exact(k,"headerTemplate") || exact(k,"footerTemplate") || exact(k,"pageRanges")) && cdp_equal(params,f,"") { continue; }
        if exact(k,"printBackground") && cdp_flag(params,f) == 1 { continue; }
        if exact(k,"scale") && cdp_id_value(params,f) == 1 { continue; }
        if exact(k,"paperWidth") && exact(params[f.start..f.end],"8.5") { continue; }
        if exact(k,"paperHeight") && cdp_id_value(params,f) == 11 { continue; }
        if (exact(k,"marginTop") || exact(k,"marginBottom") ||
            exact(k,"marginLeft") || exact(k,"marginRight")) && cdp_id_value(params,f) == 0 { continue; }
        return -1;
    }
    return 1;
}
fn cdp_pdf_stream(id: i64, m: const u8[:], sess: const u8[:], params: const u8[:], pf: const CdpField[:], pn: const u8[:], tab: CdpTab&) {
    let read = exact(m,"IO.read");
    var size = 262144;
    let size_field = cdp_field(pf,pn,"size");
    if read && size_field.start >= 0 { size = cdp_id_value(params,size_field); }
    let handle = cdp_field(pf,pn,"handle");
    if handle.start < 0 || size <= 0 || size > 262144 ||
       !(pf.len == 1 || (read && pf.len == 2 && size_field.start >= 0)) {
        cdp_error(id,sess,32602,"Only bounded sequential PDF reads are supported"); return;
    }
    var name: u8[>..] = [];
    cdp_identifier(name,"pdf-",tab.pdf_serial);
    if tab.pdf_serial == 0 || !cdp_equal(params,handle,name[0..]) {
        cdp_error(id,sess,32000,"Unknown fixture PDF stream"); return;
    }
    if !read {
        cdp_clear_pdf(tab);
        cdp_ok(id,sess,"{}");
        return;
    }
    let start = tab.pdf_cursor;
    var end = start+size;
    if end > tab.pdf_bytes.len { end = tab.pdf_bytes.len; }
    tab.pdf_cursor = end;
    cdp_envelope(id,sess);
    write_stdout(",\"result\":{\"base64Encoded\":true,\"data\":\"");
    cdp_base64(tab.pdf_bytes[start..end]);
    if end == tab.pdf_bytes.len { write_stdout("\",\"eof\":true}}\n"); }
    else { write_stdout("\",\"eof\":false}}\n"); }
}
fn cdp_handle_name(handle: CdpNodeHandle, out: u8[>..]&) {
    cdp_identifier(out,"node-",handle.generation);
    out.push(45);
    number(out,handle.serial);
}
fn cdp_handle_slot(tab: CdpTab&, owner: i64, params: const u8[:], field: CdpField) -> i64 {
    var name: u8[>..] = [];
    if !cdp_string(params,field,name) || name.len > 64 { return -1; }
    var expected: u8[>..] = [];
    for i in tab.handles.len {
        let handle = tab.handles[i];
        if handle.owner != owner || handle.generation != tab.dom_base { continue; }
        expected.clear();
        cdp_handle_name(handle,expected);
        if exact(name[0..],expected[0..]) { return i; }
    }
    return -1;
}
fn cdp_drop_handles(tab: CdpTab&, owner: i64) {
    for i in tab.handles.len {
        if tab.handles[i].owner == owner { tab.handles[i].owner = 0; }
    }
}
fn cdp_resolve_node(id: i64, sess: const u8[:], tab: CdpTab&, owner: i64, node: i64, evaluation: bool) {
    var mine = 0;
    var free = -1;
    for i in tab.handles.len {
        let handle = tab.handles[i];
        if handle.owner == 0 || handle.generation != tab.dom_base { free = i; }
        else if handle.owner == owner { mine += 1; }
    }
    if mine >= 8 { cdp_error(id,sess,32000,"Fixture node handle limit"); return; }
    tab.handle_serial += 1;
    let handle = CdpNodeHandle{tab.handle_serial,tab.dom_base,owner,node};
    if free < 0 { tab.handles.push(handle); }
    else { tab.handles[free] = handle; }
    var name: u8[>..] = [];
    cdp_handle_name(handle,name);
    var out: u8[>..] = [];
    if evaluation { out.append("{\"result\":"); }
    else { out.append("{\"object\":"); }
    out.append("{\"type\":\"object\",\"subtype\":\"node\",\"objectId\":");
    fixture_quote(out,name[0..]);
    out.append("}}");
    cdp_ok(id,sess,out[0..]);
}
fn cdp_quad(out: u8[>..]&, rect: Rectangle) {
    let x = rect.x;
    let y = rect.y;
    let right = x+rect.width;
    let bottom = y+rect.height;
    out.push(91);
    var first = true;
    for coordinate in [x,y,right,y,right,bottom,x,bottom] {
        if !first { out.push(44); }
        first = false;
        if coordinate < 0 { out.push(45); number(out,-coordinate); }
        else { number(out,coordinate); }
    }
    out.push(93);
}
fn cdp_box_model(id: i64, sess: const u8[:], tab: CdpTab&, node: i64, bundle: const u8[:], images: const RasterRef[:], base: const u8[:]) {
    var box = box_for(node);
    var paint: PaintOp[>..] = [];
    var literals: u8[>..] = [];
    let flow = cdp_layout(tab,bundle,images,base,paint,literals,box);
    let maximum = cdp_content_height(flow,paint[0..])-600;
    if tab.scroll_y > maximum { tab.scroll_y = maximum; }
    if !box.found { cdp_error(id,sess,32000,"No rendered fixture box"); return; }
    var out: u8[>..] = [];
    out.append("{\"model\":{\"content\":");
    cdp_scrolled_quad(out,box.content,tab.scroll_y);
    out.append(",\"padding\":");
    cdp_scrolled_quad(out,box.padding,tab.scroll_y);
    out.append(",\"border\":");
    cdp_scrolled_quad(out,box.border,tab.scroll_y);
    out.append(",\"margin\":");
    cdp_scrolled_quad(out,box.margin,tab.scroll_y);
    out.append(",\"width\":");
    number(out,box.border.width);
    out.append(",\"height\":");
    number(out,box.border.height);
    out.append("}}");
    cdp_ok(id,sess,out[0..]);
}
fn cdp_page_command(id: i64, m: const u8[:], sess: const u8[:], params: const u8[:], pf: const CdpField[:], pn: const u8[:],
    tab: CdpTab&, target: CdpTarget&, bundle: const u8[:], page: Page, resources: const Page[:], images: const RasterRef[:],
    scripted: bool, tabs: bool, tick: i64&, dom_next: i64&, snapshots: i64&, observer: bool, owner: i64) {
    if observer {
        if exact(m,"Runtime.runIfWaitingForDebugger") && pf.len == 0 {
            // Detaching a Playwright observer must not resume the control session.
            cdp_ok(id,sess,"{}");
            return;
        }
        if !(exact(m,"DOM.getDocument") || exact(m,"DOM.describeNode") || exact(m,"DOM.getAttributes") ||
             exact(m,"DOM.querySelector") || exact(m,"DOM.querySelectorAll") || exact(m,"DOM.getBoxModel") ||
             exact(m,"DOM.resolveNode") || exact(m,"DOM.requestNode") || exact(m,"Runtime.releaseObject") ||
             exact(m,"Page.captureScreenshot") || exact(m,"Page.printToPDF") || exact(m,"Page.getFrameTree") ||
             (tabs && exact(m,"Page.getLayoutMetrics")) ||
             (tabs && exact(m,"Runtime.evaluate"))) {
            cdp_error(id,sess,32601,"Unsupported read-only fixture method"); return;
        }
    }
    let html = bundle[page.start..page.end];
    let base = bundle[page.path_start..page.path_end];
    var target_id: u8[>..] = [];
    cdp_identifier(target_id,"page-",target.serial);
    var loader_id: u8[>..] = [];
    cdp_loader(target,loader_id);
    var frame: u8[>..] = [];
    if tabs { cdp_identifier(frame,"page-",target.serial); }
    else { frame.append("fixture-frame"); }
    if exact(m,"Target.getTargetInfo") && pf.len == 0 {
        cdp_target_result(id,sess,target_id[0..],target.loaded,target.attached,tabs);
    } else if exact(m,"Page.enable") && pf.len == 0 {
        target.page_enabled = true;
        cdp_ok(id,sess,"{}");
    } else if exact(m,"Page.getFrameTree") && pf.len == 0 {
        var result: u8[>..] = [];
        result.append("{\"frameTree\":{\"frame\":");
        cdp_frame_info(frame[0..],target.loaded,loader_id[0..],result);
        result.append("}}");
        cdp_ok(id,sess,result[0..]);
    } else if exact(m,"Page.setLifecycleEventsEnabled") {
        let enabled = cdp_flag(params,cdp_field(pf,pn,"enabled"));
        if pf.len != 1 || enabled < 0 { cdp_error(id,sess,32602,"Expected enabled boolean"); return; }
        let replay = !target.lifecycle && enabled == 1;
        target.lifecycle = enabled == 1;
        cdp_ok(id,sess,"{}");
        if replay {
            cdp_page_event("Page.lifecycleEvent",sess,frame[0..],loader_id[0..],"commit",target.navigation);
            cdp_page_event("Page.lifecycleEvent",sess,frame[0..],loader_id[0..],"DOMContentLoaded",target.navigation);
            cdp_page_event("Page.lifecycleEvent",sess,frame[0..],loader_id[0..],"load",target.navigation);
        }
    } else if tabs && pf.len == 0 && (exact(m,"Log.enable") || exact(m,"Network.enable") || exact(m,"Inspector.enable")) {
        // This fixture has no inspector diagnostics, external I/O, or console
        // events. Subscribing to these empty streams creates no capability.
        cdp_ok(id,sess,"{}");
    } else if tabs && exact(m,"Runtime.evaluate") {
        var expression: u8[>..] = [];
        if !cdp_string(params,cdp_field(pf,pn,"expression"),expression) {
            cdp_error(id,sess,32602,"Invalid fixture expression"); return;
        }
        var by_value = false;
        for f in pf {
            let k = pn[f.key_start..f.key_end];
            if exact(k,"expression") { continue; }
            if exact(k,"returnByValue") && cdp_flag(params,f) >= 0 {
                by_value = cdp_flag(params,f) == 1;
                continue;
            }
            if exact(k,"contextId") && cdp_id_value(params,f) == target.serial*256+target.navigation+1 { continue; }
            cdp_error(id,sess,32602,"Unsupported fixture evaluation parameter"); return;
        }
        if !target.loaded || target.waiting { cdp_error(id,sess,32000,"No available fixture document"); return; }
        var result: u8[>..] = [];
        var node = -1;
        let status = cdp_eval_readonly(expression[0..],tab,by_value,result,node);
        if status == 2 { cdp_resolve_node(id,sess,tab,owner,node,true); return; }
        if status == 0 { cdp_error(id,sess,32601,"Unsupported read-only fixture expression"); return; }
        if status < 0 { cdp_error(id,sess,32000,"Unavailable or oversized fixture value"); return; }
        cdp_ok(id,sess,result[0..]);
    } else if tabs && pf.len == 0 && exact(m,"Runtime.enable") {
        let notice = !target.runtime_enabled;
        target.runtime_enabled = true;
        cdp_ok(id,sess,"{}");
        if notice { cdp_runtime_notice(sess,frame[0..],target,false); }
    } else if tabs && exact(m,"Target.setAutoAttach") && pf.len == 3 &&
        cdp_flag(params,cdp_field(pf,pn,"autoAttach")) == 1 &&
        cdp_flag(params,cdp_field(pf,pn,"waitForDebuggerOnStart")) == 1 &&
        cdp_flag(params,cdp_field(pf,pn,"flatten")) == 1 {
        // Tabs have no child frames, workers, or other subordinate targets.
        cdp_ok(id,sess,"{}");
    } else if tabs && exact(m,"Page.addScriptToEvaluateOnNewDocument") && !target.blank_preload &&
        cdp_empty_world(params,pf,pn) {
        // An empty source has nothing to execute; expose only its registration.
        target.blank_preload = true;
        cdp_ok(id,sess,"{\"identifier\":\"empty-fixture-preload\"}");
    } else if exact(m,"Runtime.runIfWaitingForDebugger") && pf.len == 0 {
        target.waiting = false;
        cdp_ok(id,sess,"{}");
    } else if exact(m,"Page.navigate") && (pf.len == 1 ||
        (tabs && pf.len == 3 && cdp_equal(params,cdp_field(pf,pn,"frameId"),frame[0..]) &&
         cdp_equal(params,cdp_field(pf,pn,"referrerPolicy"),"unsafeUrl"))) &&
        cdp_equal(params,cdp_field(pf,pn,"url"),"http://fixture.test/") {
        if target.waiting { cdp_error(id,sess,32000,"Resume the fixture target before navigation"); return; }
        tick += 1;
        target.navigation = tick;
        loader_id.clear();
        cdp_loader(target,loader_id);
        target.loaded = true;
        cdp_clear_pdf(tab);
        tab.focused = -1;
        tab.pressed = 0;
        tab.scroll_y = 0;
        dom_next += 8192; tab.dom_base = dom_next;
        tab.original.clear();
        parse(html,tab.original);
        tab.edits.clear(); tab.field_bytes.clear(); tab.text_edits.clear(); tab.text_bytes.clear();
        tab.rows.clear(); tab.row_bytes.clear(); tab.program.clear(); tab.script_bytes.clear();
        tab.request.ticket = 0; tab.wire.clear();
        if scripted {
            js_document(bundle,page,resources,tab.program,tab.script_bytes,tab.text_edits,tab.text_bytes,tab.edits,tab.field_bytes,tab.rows,tab.row_bytes,tab.request,tab.wire,true);
        }
        cdp_project(html,tab.tree,tab.source,tab.rows[0..],tab.row_bytes[0..],tab.text_edits[0..],tab.text_bytes[0..]);
        var result: u8[>..] = [];
        result.append("{\"frameId\":"); fixture_quote(result,frame[0..]); result.append(",\"loaderId\":");
        fixture_quote(result,loader_id[0..]);
        result.push(125);
        cdp_ok(id,sess,result[0..]);
        if target.runtime_enabled { cdp_runtime_notice(sess,frame[0..],target,true); }
        if target.lifecycle {
            cdp_page_event("Page.lifecycleEvent",sess,frame[0..],loader_id[0..],"init",tick);
            cdp_page_event("Page.frameNavigated",sess,frame[0..],loader_id[0..],"",tick);
        }
        if target.runtime_enabled { cdp_runtime_notice(sess,frame[0..],target,false); }
        if target.lifecycle {
            cdp_page_event("Page.lifecycleEvent",sess,frame[0..],loader_id[0..],"DOMContentLoaded",target.navigation);
            if target.page_enabled { cdp_page_event("Page.domContentEventFired",sess,frame[0..],loader_id[0..],"",tick); }
            cdp_page_event("Page.lifecycleEvent",sess,frame[0..],loader_id[0..],"load",target.navigation);
        }
        if target.page_enabled { cdp_page_event("Page.loadEventFired",sess,frame[0..],loader_id[0..],"",tick); }
        if target.dom_enabled { cdp_dom_updated(sess); }
    } else if tabs && exact(m,"Page.getLayoutMetrics") && pf.len == 0 {
        if !target.loaded { cdp_error(id,sess,32000,"No loaded fixture"); return; }
        let height = cdp_viewport_height(tab,bundle,images,base);
        cdp_layout_metrics(id,sess,tab.scroll_y,height);
    } else if tabs && exact(m,"Input.dispatchMouseEvent") {
        if !target.loaded || target.waiting { cdp_error(id,sess,32000,"No available fixture document"); return; }
        let phase = cdp_fixture_mouse(params,pf,pn);
        let x = cdp_id_value(params,cdp_field(pf,pn,"x"));
        let y = cdp_id_value(params,cdp_field(pf,pn,"y"));
        if x >= 0 && x < 800 && y >= 0 && y < 600 &&
           cdp_equal(params,cdp_field(pf,pn,"type"),"mouseWheel") && cdp_fixture_wheel(params,pf,pn) {
            let maximum = cdp_viewport_height(tab,bundle,images,base)-600;
            let delta = cdp_wheel_delta(params,cdp_field(pf,pn,"deltaY"));
            cdp_scroll_by(tab,delta,maximum);
            cdp_ok(id,sess,"{}");
            return;
        }
        if phase < 0 || x < 0 || x >= 800 || y < 0 || y >= 600 {
            tab.pressed = 0;
            cdp_error(id,sess,32602,"Unsupported fixture mouse event"); return;
        }
        if phase == 0 { cdp_ok(id,sess,"{}"); return; }
        let node = cdp_fixture_hit(tab,x,y,bundle,images,base);
        if phase == 1 {
            tab.pressed = 0;
            if node > 0 && !field_disabled(html,tab.original[0..],node) { tab.pressed = node+1; }
        } else {
            let pressed = tab.pressed;
            tab.pressed = 0;
            if node > 0 && pressed == node+1 && !field_disabled(html,tab.original[0..],node) {
                let n = tab.original[node];
                if eq(html[n.start..n.end],"button") {
                    if !cdp_activate_button(html,node,tab,dom_next) {
                        cdp_error(id,sess,32000,"No available fixture mouse action"); return;
                    }
                    tab.focused = node;
                    cdp_ok(id,sess,"{}");
                    if target.dom_enabled { cdp_dom_updated(sess); }
                    return;
                }
                tab.focused = node;
            } else if pressed == 0 && node < 0 { tab.focused = -1; }
        }
        cdp_ok(id,sess,"{}");
    } else if tabs && (exact(m,"Input.dispatchKeyEvent") || exact(m,"Input.insertText")) {
        if !target.loaded || target.waiting { cdp_error(id,sess,32000,"No available fixture document"); return; }
        if exact(m,"Input.dispatchKeyEvent") {
            let key = cdp_fixture_key(params,pf,pn);
            if key < 0 { cdp_error(id,sess,32602,"Unsupported fixture keyboard event"); return; }
            if key >= 33 && key <= 36 {
                if key >= 35 && tab.focused > 0 && plain_input(html,tab.original[tab.focused]) {
                    cdp_error(id,sess,32601,"Fixture text caret movement is not supported"); return;
                }
                let maximum = cdp_viewport_height(tab,bundle,images,base)-600;
                // Page keys move seven eighths of this adapter's 600px viewport.
                var delta = 525;
                if key == 33 { delta = -525; }
                else if key == 35 { delta = maximum-tab.scroll_y; }
                else if key == 36 { delta = -tab.scroll_y; }
                cdp_scroll_by(tab,delta,maximum);
            }
            if key == 9 || key == 109 {
                tab.focused = cdp_fixture_tab(html,tab.original[0..],tab.focused,key == 109);
                cdp_reveal_focus(tab,bundle,images,base);
            }
            if key == 13 && tab.focused > 0 {
                let n = tab.original[tab.focused];
                if eq(html[n.start..n.end],"button") {
                    if !cdp_activate_button(html,tab.focused,tab,dom_next) {
                        cdp_error(id,sess,32000,"No available fixture keyboard action"); return;
                    }
                    cdp_ok(id,sess,"{}");
                    if target.dom_enabled { cdp_dom_updated(sess); }
                    return;
                }
                cdp_error(id,sess,32601,"Implicit fixture submission is not supported"); return;
            }
            cdp_ok(id,sess,"{}");
        } else {
            var addition: u8[>..] = [];
            if pf.len != 1 || !cdp_string(params,cdp_field(pf,pn,"text"),addition) ||
                !printable_utf8(addition[0..]) || addition.len > 192 {
                cdp_error(id,sess,32602,"Invalid fixture text"); return;
            }
            let node = tab.focused;
            if node <= 0 || !plain_input(html,tab.original[node]) || field_readonly(html,tab.original[0..],node) {
                cdp_error(id,sess,32000,"No focused editable fixture input"); return;
            }
            var value: u8[>..] = [];
            append_field_value(html,tab.original[node],tab.edits[0..],tab.field_bytes[0..],field_slot(tab.edits[0..],node),value);
            if value.len+addition.len > 192 { cdp_error(id,sess,32602,"Fixture text exceeds byte limit"); return; }
            value.append(addition[0..]);
            if !apply_leaf_text(node,value[0..],tab.edits,tab.field_bytes) {
                cdp_error(id,sess,32000,"Fixture edit limit reached"); return;
            }
            cdp_ok(id,sess,"{}");
        }
    } else if exact(m,"DOM.enable") && pf.len == 0 {
        target.dom_enabled = true;
        cdp_ok(id,sess,"{}");
    } else if exact(m,"DOM.disable") && pf.len == 0 {
        target.dom_enabled = false;
        cdp_ok(id,sess,"{}");
    } else if exact(m,"DOM.getDocument") || exact(m,"DOM.describeNode") {
        if !target.loaded { cdp_error(id,sess,32000,"No loaded fixture"); return; }
        let root = exact(m,"DOM.getDocument");
        var node = 0;
        if !root {
            node = cdp_id_value(params,cdp_field(pf,pn,"nodeId"))-tab.dom_base-1;
            if node < 0 || node >= tab.tree.len || tab.tree[node].kind < 0 { cdp_error(id,sess,32000,"Unknown fixture node"); return; }
        }
        let raw_depth = cdp_field(pf,pn,"depth");
        var depth = 1;
        if !root { depth = 0; }
        var expected = 0;
        if !root { expected = 1; }
        if raw_depth.start >= 0 {
            depth = cdp_id_value(params,raw_depth);
            expected += 1;
        }
        if depth < 0 || depth > 2 || pf.len != expected {
            cdp_error(id,sess,32602,"Only fixture depths 0 through 2 are supported"); return;
        }
        var result: u8[>..] = [];
        if root { if !observer { target.dom_enabled = true; } result.append("{\"root\":"); }
        else { result.append("{\"node\":"); }
        cdp_dom_node(tab.source[0..],tab.tree[0..],node,tab.dom_base,depth,result);
        result.push(125);
        cdp_ok(id,sess,result[0..]);
    } else if exact(m,"DOM.getAttributes") {
        if !target.loaded { cdp_error(id,sess,32000,"No loaded fixture"); return; }
        let field = cdp_field(pf,pn,"nodeId");
        let raw = cdp_id_value(params,field);
        if pf.len != 1 || raw <= 0 {
            cdp_error(id,sess,32602,"Only a fixture nodeId is supported"); return;
        }
        let node = raw-tab.dom_base-1;
        if node <= 0 || node >= tab.tree.len || tab.tree[node].kind != 1 {
            cdp_error(id,sess,32000,"Unknown fixture element"); return;
        }
        cdp_dom_attributes(id,sess,tab.source[0..],tab.tree[node]);
    } else if exact(m,"DOM.resolveNode") || exact(m,"DOM.getBoxModel") {
        if !target.loaded { cdp_error(id,sess,32000,"No loaded fixture"); return; }
        let raw_node = cdp_id_value(params,cdp_field(pf,pn,"nodeId"));
        let object = cdp_field(pf,pn,"objectId");
        var node = raw_node-tab.dom_base-1;
        if pf.len != 1 || (raw_node <= 0 && (exact(m,"DOM.resolveNode") || object.start < 0)) {
            cdp_error(id,sess,32602,"Unsupported fixture node parameters"); return;
        }
        if object.start >= 0 {
            let at = cdp_handle_slot(tab,owner,params,object);
            if at < 0 { cdp_error(id,sess,32000,"Unknown fixture node handle"); return; }
            node = tab.handles[at].node;
        }
        if node <= 0 || node >= tab.tree.len || tab.tree[node].kind != 1 {
            cdp_error(id,sess,32000,"Unknown fixture node"); return;
        }
        if exact(m,"DOM.resolveNode") { cdp_resolve_node(id,sess,tab,owner,node,false); }
        else { cdp_box_model(id,sess,tab,node,bundle,images,base); }
    } else if exact(m,"DOM.requestNode") || exact(m,"Runtime.releaseObject") {
        let object = cdp_field(pf,pn,"objectId");
        if pf.len != 1 || object.start < 0 { cdp_error(id,sess,32602,"Only a fixture objectId is supported"); return; }
        let at = cdp_handle_slot(tab,owner,params,object);
        if at < 0 { cdp_error(id,sess,32000,"Unknown fixture node handle"); return; }
        if exact(m,"Runtime.releaseObject") {
            tab.handles[at].owner = 0;
            cdp_ok(id,sess,"{}");
        } else {
            var out: u8[>..] = [];
            out.append("{\"nodeId\":");
            number(out,tab.dom_base+tab.handles[at].node+1);
            out.push(125);
            cdp_ok(id,sess,out[0..]);
        }
    } else if exact(m,"DOM.querySelector") || exact(m,"DOM.querySelectorAll") {
        if !target.loaded { cdp_error(id,sess,32000,"No loaded fixture"); return; }
        let node = cdp_id_value(params,cdp_field(pf,pn,"nodeId"))-tab.dom_base-1;
        if node < 0 || node >= tab.tree.len || (tab.tree[node].kind < 0 || tab.tree[node].kind >= 2) {
            cdp_error(id,sess,32000,"Unknown fixture query root"); return;
        }
        var selector: u8[>..] = [];
        var parts: SelectorPart[>..] = [];
        if pf.len != 2 || !cdp_string(params,cdp_field(pf,pn,"selector"),selector) ||
           !cdp_dom_selector(selector[0..],parts) {
            cdp_error(id,sess,32602,"Unsupported fixture selector"); return;
        }
        var result: u8[>..] = [];
        cdp_dom_query(tab.source[0..],tab.tree[0..],node,tab.dom_base,selector[0..],parts[0..],exact(m,"DOM.querySelectorAll"),result);
        cdp_ok(id,sess,result[0..]);
    } else if scripted && target.loaded && (exact(m,"Fixture.fill") || exact(m,"Fixture.click") || exact(m,"Fixture.value")) {
        let fill = exact(m,"Fixture.fill");
        let click = exact(m,"Fixture.click");
        let node = cdp_id_value(params,cdp_field(pf,pn,"nodeId"))-tab.dom_base-1;
        var expected = 1;
        if fill { expected = 2; }
        if pf.len != expected { cdp_error(id,sess,32602,"Unexpected fixture input parameters"); return; }
        if node <= 0 || node >= tab.original.len || tab.tree[node].kind != 1 ||
           !cdp_fixture_visible(html,tab.original[0..],node) {
            cdp_error(id,sess,32000,"No visible fixture control"); return;
        }
        if click {
            if !cdp_activate_button(html,node,tab,dom_next) {
                cdp_error(id,sess,32000,"No available fixture click handler"); return;
            }
            cdp_ok(id,sess,"{}");
            if target.dom_enabled { cdp_dom_updated(sess); }
        } else if !plain_input(html,tab.original[node]) {
            cdp_error(id,sess,32000,"Not a fixture text input");
        } else if fill {
            var value: u8[>..] = [];
            if field_readonly(html,tab.original[0..],node) ||
               !cdp_string(params,cdp_field(pf,pn,"value"),value) ||
               value.len > 192 || !apply_leaf_text(node,value[0..],tab.edits,tab.field_bytes) {
                cdp_error(id,sess,32602,"Invalid fixture value"); return;
            }
            cdp_ok(id,sess,"{}");
        } else {
            var value: u8[>..] = [];
            append_field_value(html,tab.original[node],tab.edits[0..],tab.field_bytes[0..],field_slot(tab.edits[0..],node),value);
            var result: u8[>..] = [];
            result.append("{\"value\":");
            cdp_dom_string(result,value[0..]);
            result.push(125);
            cdp_ok(id,sess,result[0..]);
        }
    } else if scripted && target.loaded && exact(m,"Fixture.takeRequest") && pf.len == 0 {
        if tab.request.ticket == 0 || tab.request.sent { cdp_ok(id,sess,"{}"); return; }
        tab.request.sent = true;
        var result: u8[>..] = [];
        result.append("{\"ticket\":"); number(result,tab.request.ticket);
        result.append(",\"wire\":"); cdp_dom_string(result,tab.wire[0..]);
        result.push(125);
        cdp_ok(id,sess,result[0..]);
    } else if scripted && target.loaded && exact(m,"Fixture.resolve") && pf.len == 3 {
        let ticket = cdp_id_value(params,cdp_field(pf,pn,"ticket"));
        let status = cdp_id_value(params,cdp_field(pf,pn,"status"));
        let raw = cdp_field(pf,pn,"body");
        if raw.start < 0 || ticket <= 0 || ticket != tab.request.ticket || !tab.request.sent {
            cdp_error(id,sess,32000,"No matching fixture request"); return;
        }
        let callback = tab.request.callback;
        let post = tab.request.post;
        tab.request.ticket = 0;
        tab.wire.clear();
        var titles: ApiTitle[>..] = [];
        var title_bytes: u8[>..] = [];
        if (post && status != 201) || (!post && status != 200) ||
            !api_results(params[raw.start..raw.end],post,titles,title_bytes) {
            cdp_error(id,sess,32602,"Invalid fixture broker response"); return;
        }
        for title in titles {
            js_dispatch(html,tab.original[0..],callback,tab.program[0..],tab.script_bytes[0..],tab.text_edits,tab.text_bytes,tab.edits,tab.field_bytes,tab.rows,tab.row_bytes,tab.request,tab.wire,title_bytes[title.start..title.end]);
        }
        cdp_project(html,tab.tree,tab.source,tab.rows[0..],tab.row_bytes[0..],tab.text_edits[0..],tab.text_bytes[0..]);
        dom_next += 8192; tab.dom_base = dom_next;
        cdp_ok(id,sess,"{}");
        if target.dom_enabled { cdp_dom_updated(sess); }
    } else if exact(m,"IO.read") || exact(m,"IO.close") {
        cdp_pdf_stream(id,m,sess,params,pf,pn,tab);
    } else if exact(m,"Page.printToPDF") || exact(m,"Page.captureScreenshot") {
        let pdf = exact(m,"Page.printToPDF");
        var stream = -1;
        if pdf && pf.len != 0 && !(pf.len == 1 && cdp_equal(params,cdp_field(pf,pn,"transferMode"),"ReturnAsBase64")) {
            if !observer { stream = cdp_pdf_stream_kind(params,pf,pn); }
            if stream < 0 { cdp_error(id,sess,32602,"Unsupported fixture PDF options or observer stream"); return; }
            if tab.pdf_serial != 0 { cdp_error(id,sess,32000,"Close the previous fixture PDF stream first"); return; }
        }
        if !pdf && pf.len != 0 && !(pf.len == 1 && cdp_equal(params,cdp_field(pf,pn,"format"),"png")) {
            cdp_error(id,sess,32601,"Unsupported page fixture method or parameters"); return;
        }
        if !target.loaded || snapshots >= 8 { cdp_error(id,sess,32000,"No loaded fixture or capture budget exhausted"); return; }
        snapshots += 1;
        var paint: PaintOp[>..] = [];
        var literals: u8[>..] = [];
        var box = box_for(-1);
        let flow = cdp_layout(tab,bundle,images,base,paint,literals,box);
        let maximum = cdp_content_height(flow,paint[0..])-600;
        if tab.scroll_y > maximum { tab.scroll_y = maximum; }
        if tab.scroll_y > 0 {
            for i in paint.len { paint[i].y -= tab.scroll_y; }
        }
        if stream >= 0 {
            var pixels: u8[>..] = [];
            paint_bitmap(tab.source[0..],literals[0..],paint[0..],pixels);
            encode_fixture_pdf(pixels[0..],tab.pdf_bytes,stream == 1);
            tab.pdf_serial = snapshots;
            var name: u8[>..] = [];
            cdp_identifier(name,"pdf-",tab.pdf_serial);
            var result: u8[>..] = [];
            result.append("{\"stream\":");
            fixture_quote(result,name[0..]);
            result.push(125);
            cdp_ok(id,sess,result[0..]);
            return;
        }
        cdp_envelope(id,sess);
        write_stdout(",\"result\":{\"data\":\"");
        var fmt = 4;
        if pdf { fmt = 5; }
        render_bitmap(tab.source[0..],literals[0..],paint[0..],fmt);
        write_stdout("\"}}\n");
    } else { cdp_error(id,sess,32601,"Unsupported page fixture method or parameters"); }
}
fn cdp_fixture(scripted: bool, tabs: bool) {
    var header: u8[>..] = [];
    pipe_line(header);
    let h = header[0..];
    var at = 9;
    if scripted {
        if h.len < 8 || !exact(h[0..7],"bundle ") { abort("expected CDP fixture bundle header"); }
        at = 7;
    } else if h.len < 10 || !exact(h[0..9],"document ") { abort("expected CDP fixture document header"); }
    let size = fixture_size(h,at,262144);
    if at != h.len { abort("invalid CDP fixture header"); }
    var payload: u8[>..] = [];
    if !read_stdin(payload,size) || payload.len != size { abort("truncated CDP fixture document"); }
    let bundle = payload[0..];
    var page = Page{0,0,0,bundle.len};
    var resources: Page[>..] = [];
    var images: RasterRef[>..] = [];
    if scripted {
        var pages: Page[>..] = [];
        if parse_bundle(bundle,pages,resources,true,images,true) != size ||
            pages.len != 1 || !exact(bundle[pages[0].path_start..pages[0].path_end],"/") {
            abort("expected one CDP fixture root document");
        }
        page = pages[0];
        for resource in resources {
            if !utf8_text(bundle[resource.start..resource.end],true) { abort("invalid UTF-8 CDP fixture script"); }
        }
    }
    // Binary PPM payloads are validated separately; text remains subject to UTF-8.
    if !utf8_text(bundle[page.start..page.end],true) { abort("invalid UTF-8 CDP fixture document"); }

    var first = CdpTab{[],[],[],[],[],[],[],[],[],[],[],[],LocalRequest{0,0,0,false,false},0,-1,0,[],0,0,[],0};
    var second = CdpTab{[],[],[],[],[],[],[],[],[],[],[],[],LocalRequest{0,0,0,false,false},0,-1,0,[],0,0,[],0};
    var targets: CdpTarget[>..] = [];
    var next = 0;
    targets.push(cdp_target(0));
    if tabs {
        next = 1;
        targets[0] = cdp_target(next);
        targets.push(cdp_target(0));
    }
    var next_ticket = 0;
    var dom_next = 0;
    var tick = 0;
    var snapshots = 0;
    var auto_attach = false;
    var wait_for_start = false;
    var discover = false;
    var inspect_browser = false;
    var inspect_next = 0;
    var inspectors: i64[>..] = [0,0];
    var line: u8[>..] = [];
    for count in 128 {
        flush_stdout();
        line.clear();
        if !cdp_read(line) { return; }
        let s = line[0..];
        var fields: CdpField[>..] = [];
        var names: u8[>..] = [];
        if !cdp_object(s,fields,names) { cdp_error(-1,"",32700,"Invalid fixture JSON"); continue; }
        let id = cdp_id_value(s,cdp_field(fields[0..],names[0..],"id"));
        var method: u8[>..] = [];
        if id < 0 || !cdp_string(s,cdp_field(fields[0..],names[0..],"method"),method) {
            cdp_error(id,"",32600,"Invalid fixture request"); continue;
        }
        var session: u8[>..] = [];
        let f = cdp_field(fields[0..],names[0..],"sessionId");
        var slot = -1;
        var observer = false;
        var browser_observer = false;
        if f.start >= 0 {
            if !cdp_string(s,f,session) {
                cdp_error(id,"",32600,"Invalid fixture session"); continue;
            }
            slot = cdp_tab_for(session[0..],targets[0..],true);
            if slot < 0 && inspect_browser {
                browser_observer = exact(session[0..],"inspect-browser");
                if !browser_observer {
                    var child: u8[>..] = [];
                    for i in targets.len {
                        if inspectors[i] <= 0 { continue; }
                        child.clear();
                        cdp_inspector_id(child,inspectors[i]);
                        if exact(child[0..],session[0..]) { slot = i; observer = true; break; }
                    }
                }
            }
            if slot < 0 && !browser_observer {
                cdp_error(id,"",32001,"Unknown fixture session"); continue;
            }
        }
        let sess = session[0..];
        let raw = cdp_field(fields[0..],names[0..],"params");
        var parameter_bytes: u8[>..] = [];
        if raw.start >= 0 { parameter_bytes.append(s[raw.start..raw.end]); }
        else { parameter_bytes.append("{}"); }
        let params = parameter_bytes[0..];
        var pf: CdpField[>..] = [];
        var pn: u8[>..] = [];
        if !cdp_object(params,pf,pn) { cdp_error(id,sess,32602,"Invalid fixture parameters"); continue; }
        let m = method[0..];

        if slot >= 0 {
            var owner = targets[slot].serial+1;
            if observer { owner = -inspectors[slot]; }
            if slot == 0 {
                first.request.next_id = next_ticket;
                cdp_page_command(id,m,sess,params,pf[0..],pn[0..],first,targets[0],bundle,page,resources[0..],images[0..],scripted,tabs,tick,dom_next,snapshots,observer,owner);
                next_ticket = first.request.next_id;
            } else {
                second.request.next_id = next_ticket;
                cdp_page_command(id,m,sess,params,pf[0..],pn[0..],second,targets[1],bundle,page,resources[0..],images[0..],scripted,tabs,tick,dom_next,snapshots,observer,owner);
                next_ticket = second.request.next_id;
            }
            continue;
        }
        let target_field = cdp_field(pf[0..],pn[0..],"targetId");
        var name: u8[>..] = [];
        var selected = -1;
        if target_field.start >= 0 && cdp_string(params,target_field,name) {
            selected = cdp_tab_for(name[0..],targets[0..],false);
        }
        if browser_observer {
            var child: u8[>..] = [];
            if exact(m,"Target.attachToTarget") && selected >= 0 && pf.len == 2 &&
               cdp_flag(params,cdp_field(pf[0..],pn[0..],"flatten")) == 1 {
                if inspectors[selected] > 0 { cdp_error(id,sess,32000,"Fixture observer already attached"); continue; }
                inspect_next += 1;
                inspectors[selected] = inspect_next;
                cdp_inspector_id(child,inspect_next);
                cdp_session_result(id,sess,child[0..]);
            } else if exact(m,"Target.detachFromTarget") && pf.len == 1 {
                var found = -1;
                for i in targets.len {
                    if inspectors[i] <= 0 { continue; }
                    child.clear();
                    cdp_inspector_id(child,inspectors[i]);
                    if cdp_equal(params,cdp_field(pf[0..],pn[0..],"sessionId"),child[0..]) { found = i; break; }
                }
                if found < 0 { cdp_error(id,sess,32001,"Unknown fixture observer"); continue; }
                cdp_inspector_detached(inspectors[found]);
                if found == 0 { cdp_drop_handles(first,-inspectors[found]); }
                else { cdp_drop_handles(second,-inspectors[found]); }
                inspectors[found] = 0;
                cdp_ok(id,sess,"{}");
            } else { cdp_error(id,sess,32601,"Unsupported fixture observer method"); }
            continue;
        }
        if tabs && exact(m,"Target.attachToBrowserTarget") && pf.len == 0 && !inspect_browser {
            inspect_browser = true;
            cdp_session_result(id,"","inspect-browser");
        } else if exact(m,"Browser.getVersion") && pf.len == 0 {
            cdp_ok(id,"","{\"protocolVersion\":\"1.3\",\"product\":\"Kitesurf-Goose/0.1\",\"revision\":\"offline-fixture\",\"userAgent\":\"Kitesurf-Goose/0.1\",\"jsVersion\":\"fixture-subset\"}");
        } else if exact(m,"Target.getBrowserContexts") && pf.len == 0 {
            cdp_ok(id,"","{\"browserContextIds\":[]}");
        } else if exact(m,"Target.setAutoAttach") {
            let auto = cdp_flag(params,cdp_field(pf[0..],pn[0..],"autoAttach"));
            let wait = cdp_flag(params,cdp_field(pf[0..],pn[0..],"waitForDebuggerOnStart"));
            let flat = cdp_flag(params,cdp_field(pf[0..],pn[0..],"flatten"));
            if pf.len != 3 || auto < 0 || wait < 0 || flat != 1 || (auto == 0 && wait == 1) {
                cdp_error(id,"",32602,"Only bounded flattened auto-attach is supported"); continue;
            }
            // Only the opt-in default page may exist during startup configuration.
            if (targets[0].serial > 0 && (!tabs || targets[0].serial != 1 || targets[0].attached)) ||
                (tabs && targets[1].serial > 0) {
                cdp_error(id,"",32000,"Configure auto-attach before creating a target"); continue;
            }
            auto_attach = auto == 1;
            wait_for_start = wait == 1;
            if auto_attach && tabs && targets[0].serial == 1 {
                targets[0].attached = true;
                cdp_notify_target(targets[0],"Target.attachedToTarget",tabs);
            }
            cdp_ok(id,"","{}");
        } else if exact(m,"Target.setDiscoverTargets") && pf.len == 1 {
            let enabled = cdp_flag(params,cdp_field(pf[0..],pn[0..],"discover"));
            if enabled < 0 { cdp_error(id,"",32602,"Expected discover boolean"); continue; }
            let before = discover;
            discover = enabled == 1;
            cdp_ok(id,"","{}");
            if discover && !before {
                for target in targets[0..] {
                    if target.serial > 0 { cdp_notify_target(target,"Target.targetCreated",tabs); }
                }
            }
        } else if exact(m,"Target.createTarget") && pf.len == 1 && cdp_equal(params,cdp_field(pf[0..],pn[0..],"url"),"about:blank") {
            var free = -1;
            for i in targets.len { if targets[i].serial == 0 { free = i; break; } }
            if free < 0 { cdp_error(id,"",32000,"Fixture target limit reached"); continue; }
            next += 1;
            targets[free] = cdp_target(next);
            var result: u8[>..] = [];
            cdp_identifier(name,"page-",next);
            result.append("{\"targetId\":");
            fixture_quote(result,name[0..]);
            result.push(125);
            // Clients may look up the newly attached page as soon as the reply arrives.
            let attach_before_reply = tabs && auto_attach;
            if !attach_before_reply { cdp_ok(id,"",result[0..]); }
            if discover { cdp_notify_target(targets[free],"Target.targetCreated",tabs); }
            if auto_attach {
                targets[free].attached = true;
                targets[free].waiting = wait_for_start;
                cdp_notify_target(targets[free],"Target.attachedToTarget",tabs);
            }
            if attach_before_reply { cdp_ok(id,"",result[0..]); }
        } else if exact(m,"Target.getTargets") && pf.len == 0 {
            var result: u8[>..] = [];
            result.append("{\"targetInfos\":[");
            var any = false;
            for target in targets[0..] {
                if target.serial <= 0 { continue; }
                if any { result.push(44); }
                any = true;
                name.clear();
                cdp_identifier(name,"page-",target.serial);
                cdp_target_info(name[0..],target.loaded,target.attached,tabs,result);
            }
            result.append("]}");
            cdp_ok(id,"",result[0..]);
        } else if exact(m,"Target.getTargetInfo") && pf.len <= 1 {
            if pf.len == 0 {
                for i in targets.len { if targets[i].serial > 0 { selected = i; break; } }
                if selected >= 0 { cdp_identifier(name,"page-",targets[selected].serial); }
            }
            if selected < 0 { cdp_error(id,"",32601,"Unknown fixture target"); continue; }
            let target = targets[selected];
            cdp_target_result(id,"",name[0..],target.loaded,target.attached,tabs);
        } else if exact(m,"Target.attachToTarget") && pf.len == 2 && selected >= 0 {
            if cdp_flag(params,cdp_field(pf[0..],pn[0..],"flatten")) != 1 || targets[selected].attached {
                cdp_error(id,"",32602,"A fresh flattened session is required"); continue;
            }
            targets[selected].attached = true;
            var result: u8[>..] = [];
            var session_id: u8[>..] = [];
            cdp_identifier(session_id,"session-",targets[selected].serial);
            result.append("{\"sessionId\":");
            fixture_quote(result,session_id[0..]);
            result.push(125);
            cdp_notify_target(targets[selected],"Target.attachedToTarget",tabs);
            cdp_ok(id,"",result[0..]);
        } else if exact(m,"Target.closeTarget") && pf.len == 1 && selected >= 0 {
            if inspectors[selected] > 0 {
                cdp_inspector_detached(inspectors[selected]);
                inspectors[selected] = 0;
            }
            cdp_close_target(targets[selected],discover);
            targets[selected] = cdp_target(0);
            if selected == 0 { cdp_clear_tab(first); }
            else { cdp_clear_tab(second); }
            cdp_ok(id,"","{\"success\":true}");
        } else if exact(m,"Browser.close") && pf.len == 0 {
            cdp_ok(id,"","{}"); flush_stdout(); return;
        } else { cdp_error(id,"",32601,"Unsupported browser fixture method or parameters"); }
    }
    abort("CDP fixture exceeds 128 commands");
}

fn main() {
    var format = 0;
    var session = false;
    if arg_count() > 2 { abort("usage: kitesurf [--ppm|--png|--browse|--browse-png|--session|--script-session|--script-fetch-session|--todo-fixture|--todo-api|--cdp-fixture|--cdp-script-fixture|--cdp-tabs-fixture]"); }
    if arg_count() == 2 {
        var option: u8[>..] = [];
        arg(1,option);
        let o = option[0..];
        if exact(o,"--cdp-fixture") { cdp_fixture(false,false); return; }
        if exact(o,"--cdp-tabs-fixture") { cdp_fixture(true,true); return; }
        if exact(o,"--cdp-script-fixture") { cdp_fixture(true,false); return; }
        if exact(o,"--session") { live_session(false,false); return; }
        if exact(o,"--script-session") { live_session(true,false); return; }
        if exact(o,"--script-fetch-session") { live_session(true,true); return; }
        if exact(o,"--todo-fixture") { todo_fixture(); return; }
        if exact(o,"--todo-api") { todo_api(); return; }
        session = exact(o,"--browse") || exact(o,"--browse-png");
        if exact(o,"--ppm") || exact(o,"--browse") { format = 1; }
        if exact(o,"--png") || exact(o,"--browse-png") { format = 2; }
        if format == 0 { abort("usage: kitesurf [--ppm|--png|--browse|--browse-png|--session|--script-session|--script-fetch-session|--todo-fixture|--todo-api|--cdp-fixture|--cdp-script-fixture|--cdp-tabs-fixture]"); }
    }
    var limit = 262144;
    if session { limit = 2097152; }
    var input: u8[>..] = [];
    read_stdin(input,limit+1);
    if input.len > limit { abort("input exceeds byte limit"); }
    if session { browse(input[0..],format); }
    else { render_page(input[0..],format); }
}
