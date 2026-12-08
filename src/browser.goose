import os;

struct Node {
    kind: i64, // 0 root, 1 element, 2 text
    parent: i64,
    first: i64,
    last: i64,
    next: i64,
    start: i64,
    end: i64,
    style_start: i64,
    style_end: i64,
}

struct Paint {
    x: i64,
    y: i64,
}

struct Style {
    size: i64,
    color: i64,
    bold: bool,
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
    return Node{kind, p, -1, -1, -1, start, end, -1, -1};
}
fn append_node(tree: Node[>..]&, n: Node) -> i64 {
    if tree.len >= 8192 { abort("document exceeds node limit"); }
    let id = tree.len;
    let sibling = tree[n.parent].last;
    tree.push(n);
    if sibling < 0 { tree[n.parent].first = id; }
    else { tree[sibling].next = id; }
    tree[n.parent].last = id;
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
            var q = ne;
            while q < end {
                q = blank(s,q,end);
                let key = q;
                while q < end && is_name(s[q]) { q += 1; }
                if q == key { q += 1; continue; }
                let keyend = q;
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
                if n.style_start < 0 && eq(s[key..keyend],"style") {
                    n.style_start = value; n.style_end = q;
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
    if s.len == 4 || s.len == 7 {
        if s[0] != 35 { return -1; }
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
fn apply_css(s: const u8[:], st: Style&) {
    var start = 0;
    while start < s.len {
        var end = start;
        var sep = -1;
        while end < s.len && s[end] != 59 {
            if s[end] == 58 && sep < 0 { sep = end; }
            end += 1;
        }
        if sep >= 0 {
            let k0 = blank(s,start,sep);
            let k1 = rblank(s,k0,sep);
            let v0 = blank(s,sep+1,end);
            let v1 = rblank(s,v0,end);
            let key = s[k0..k1];
            let v = s[v0..v1];
            if eq(key,"color") {
                let c = color(v);
                if c >= 0 { st.color = c; }
            } else if eq(key,"font-weight") {
                if eq(v,"bold") || eq(v,"700") { st.bold = true; }
                else if eq(v,"normal") || eq(v,"400") { st.bold = false; }
            } else if eq(key,"font-size") && v.len >= 3 && v.len <= 5 && at(v,v.len-2,"px") {
                var size = 0;
                for i in v.len-2 {
                    if v[i] < 48 || v[i] > 57 { size = 0; break; }
                    size = size*10 + (v[i]-48) as i64;
                }
                if size >= 8 && size <= 72 { st.size = size; }
            }
        }
        start = end+1;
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
fn emit_text(out: u8[>..]&, s: const u8[:], p: Paint&, st: Style) {
    var i = 0;
    while i < s.len {
        if whitespace(s[i]) { if p.x > 24 { p.x += st.size/2; } i = blank(s,i,s.len); continue; }
        let start = i;
        while i < s.len && !whitespace(s[i]) { i += 1; }
        let width = (i-start)*st.size/2;
        if p.x > 24 && p.x+width > 770 { p.x = 24; p.y += st.size+8; }
        out.append("<text x=\""); number(out,p.x); out.append("\" y=\""); number(out,p.y);
        out.append("\" font-size=\""); number(out,st.size); out.append("\" fill=\""); rgb(out,st.color);
        if st.bold { out.append("\" font-weight=\"bold"); }
        out.append("\">");
        var j = start;
        while j < i {
            let c = s[j];
            if c == 38 {
                if at(s,j,"&amp;") { out.append("&amp;"); j += 5; continue; }
                if at(s,j,"&lt;") { out.append("&lt;"); j += 4; continue; }
                if at(s,j,"&gt;") { out.append("&gt;"); j += 4; continue; }
                if at(s,j,"&quot;") { out.push(34); j += 6; continue; }
                if at(s,j,"&nbsp;") { out.append("&#160;"); j += 6; continue; }
                out.append("&amp;");
            } else if c == 60 { out.append("&lt;"); }
            else if c == 62 { out.append("&gt;"); }
            else if c >= 32 { out.push(c); }
            j += 1;
        }
        out.append("</text>\n");
        p.x += width;
    }
}
recursive fn layout(s: const u8[:], tree: const Node[:], id: i64, p: Paint&, inherited: Style, out: u8[>..]&) {
    let n = tree[id];
    if n.kind == 2 { emit_text(out,s[n.start..n.end],p,inherited); return; }
    let name = s[n.start..n.end];
    if eq(name,"head") || eq(name,"style") || eq(name,"script") || eq(name,"template") || eq(name,"svg") { return; }
    var st = inherited;
    let heading = name.len == 2 && lower(name[0]) == 104 && name[1] >= 49 && name[1] <= 54;
    if heading { st.size = 38 - ((name[1]-49) as i64)*4; st.bold = true; }
    if eq(name,"strong") || eq(name,"b") { st.bold = true; }
    if eq(name,"a") { st.color = 2171312; }
    if n.style_start >= 0 { apply_css(s[n.style_start..n.style_end],st); }
    let is_block = heading || eq(name,"p") || eq(name,"div") || eq(name,"section") || eq(name,"li");
    if (is_block || eq(name,"br")) && p.x != 24 { p.x = 24; p.y += st.size+8; }
    var child = n.first;
    while child >= 0 {
        layout(s,tree,child,p,st,out);
        child = tree[child].next;
    }
    if is_block && p.x != 24 { p.x = 24; p.y += st.size+8; }
}
fn main() {
    var html: u8[>..] = [];
    read_stdin(html, 262145);
    if html.len > 262144 { abort("input exceeds 256 KiB"); }
    var tree: Node[>..] = [];
    parse(html[0..],tree);
    var p = Paint{24,48};
    var svg: u8[>..] = [];
    layout(html[0..],tree[0..],0,p,Style{16,1513239,false},svg);
    var header: u8[>..] = [];
    header.append("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"800\" height=\"");
    number(header,p.y+32);
    header.append("\" font-family=\"sans-serif\">\n<rect width=\"100%\" height=\"100%\" fill=\"white\"/>\n");
    write_stdout(header[0..]);
    write_stdout(svg[0..]);
    write_stdout("</svg>\n");
}
