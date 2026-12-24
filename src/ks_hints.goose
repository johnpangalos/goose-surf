// What an element's attributes say about its looks, as CSS.
import ks_css;

// Which elements have any, and how they're read.
const HINT_TAGS = "form:91 textarea:92 img:1 iframe:2 embed:2 object:2 video:2 input:3 table:10 td:11 th:11 tr:12 tbody:13 thead:13 tfoot:13 col:14 colgroup:14 body:20 hr:21 font:22 p:23 div:23 h1:23 h2:23 h3:23 h4:23 h5:23 h6:23 caption:24 br:25 pre:26 legend:30 marquee:27 select:28 frameset:20 canvas:29";

var hint_kind_ready: bool = false;
var hint_kind_arr: u8[512] = [0; 512];

fn hint_kind(es: Es&, nm: i64) -> i64 {
    if !hint_kind_ready {
        hint_kind_ready = true;
        let t = HINT_TAGS;
        var i: i64 = 0;
        while i < t.len {
            let e = css_word_end(t, i);
            var c = i;
            while t[c] != ':' { c += 1; }
            var k: i64 = 0;
            for j in c + 1..e { k = k * 10 + (t[j] as i64) - '0'; }
            let a = atom(es, t[i..c]);
            es.hint_tags.insert(a, k);
            if a >= 0 && a < 512 { hint_kind_arr[a] = k as! u8; }
            i = e + 1;
        }
    }
    if nm >= 0 && nm < 512 { return hint_kind_arr[nm] as i64; }
    return dict_or(es.hint_tags, nm, 0);
}
fn at(es: Es&, n: i64, name: const u8[:]) -> i64 { return attr_get(es, n, atom(es, name)); }
fn says(es: Es&, a: i64, word: const u8[:]) -> bool {
    if a < 0 { return false; }
    let s = es.strs[a];
    var lo = s.start;
    var hi = s.start + s.len;
    while lo < hi && is_css_space(es.units[lo] as i64) { lo += 1; }
    while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
    if hi - lo != word.len { return false; }
    for i in word.len { if ascii_lower(es.units[lo + i] as i64) != word[i] as i64 { return false; } }
    return true;
}
fn image_type_supported(es: Es&, mime: i64) -> bool {
    return says(es, mime, "image/png") || says(es, mime, "image/jpeg") ||
        says(es, mime, "image/gif") || says(es, mime, "image/webp") || says(es, mime, "image/svg+xml");
}
fn say(es: Es&, t: const u8[:]) { for c in t { es.hbuf.push(c as u16); } }
fn say_num(es: Es&, x: f64) { let lo = es.units.len; units_num(es, x); for i in lo..es.units.len { let u = es.units[i]; es.hbuf.push(u); } es.units.resize(lo); }
// An attribute that is a length or a percentage, as a property.
fn hint_size(es: Es&, n: i64, name: const u8[:], prop: const u8[:], some: bool) {
    let a = at(es, n, name);
    if a < 0 { return; }
    let x, pc, ok = hint_number(es, a);
    if !ok || (some && x == 0.0) { return; }
    say(es, prop); say(es, ":");
    say_num(es, x);
    if pc { say(es, "%;"); } else { say(es, "px;"); }
}
// HTML's dimension values: digits, maybe a fraction, maybe a %.
fn hint_number(es: Es&, a: i64) -> f64, bool, bool {
    let s = es.strs[a];
    let end = s.start + s.len;
    var i = s.start;
    while i < end && is_css_space(es.units[i] as i64) { i += 1; }
    var x = 0.0;
    var any = false;
    while i < end && es.units[i] as i64 >= '0' && es.units[i] as i64 <= '9' { x = x * 10.0 + ((es.units[i] as i64 - '0') as f64); any = true; i += 1; }
    if !any { return 0.0, false, false; }
    if i < end && es.units[i] as i64 == '.' {
        i += 1;
        var k = 0.1;
        while i < end && es.units[i] as i64 >= '0' && es.units[i] as i64 <= '9' { x += k * ((es.units[i] as i64 - '0') as f64); k *= 0.1; i += 1; }
    }
    return x, i < end && es.units[i] as i64 == '%', true;
}
fn hex_of(c: i64) -> i64 {
    if c >= '0' && c <= '9' { return c - '0'; }
    let l = ascii_lower(c);
    if l >= 'a' && l <= 'f' { return l - 'a' + 10; }
    return -1;
}
// HTML's colours of old, as 0xRRGGBB; -1 for none.
fn hint_color(es: Es&, a: i64) -> i64 {
    let s = es.strs[a];
    var lo = s.start;
    var hi = s.start + s.len;
    while lo < hi && is_css_space(es.units[lo] as i64) { lo += 1; }
    while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
    if hi == lo || says(es, a, "transparent") { return -1; }
    let mark = es.vt.len;
    css_tokens(es, lo, hi);
    var named: i64 = -1;
    if es.vt.len == mark + 1 && es.vt[mark].t == VT_IDENT { named = css_color(es, es.vt[mark]); }
    es.vt.resize(mark);
    if named >= 0 { return named >> 8; }
    if hi - lo == 4 && es.units[lo] as i64 == '#' {
        let r = hex_of(es.units[lo + 1] as i64); let g = hex_of(es.units[lo + 2] as i64); let b = hex_of(es.units[lo + 3] as i64);
        if r >= 0 && g >= 0 && b >= 0 { return ((r * 17) << 16) | ((g * 17) << 8) | (b * 17); }
    }
    var d: i64[132] = [0; 132];
    var n: i64 = 0;
    var i = lo;
    if es.units[i] as i64 == '#' { i += 1; }
    var left: i64 = 128;
    while i < hi && left > 0 {
        let c = es.units[i] as i64;
        // a character beyond the first plane counts as two zeroes: as do its units
        let h = hex_of(c);
        if h >= 0 { d[n] = h; }
        n += 1;
        left -= 1;
        i += 1;
    }
    while n == 0 || n % 3 != 0 { n += 1; }
    var len = n / 3;
    var skip: i64 = 0;
    if len > 8 { skip = len - 8; }
    var part = len - skip;
    while part > 2 && d[skip] == 0 && d[len + skip] == 0 && d[2 * len + skip] == 0 { skip += 1; part -= 1; }
    if part > 2 { part = 2; }
    var r: i64[3] = [0; 3];
    for k in 3 { var v: i64 = 0; for j in part { v = v * 16 + d[k * len + skip + j]; } r[k] = v; }
    return (r[0] << 16) | (r[1] << 8) | r[2];
}
fn hint_paint(es: Es&, n: i64, name: const u8[:], prop: const u8[:]) {
    let a = at(es, n, name);
    if a < 0 { return; }
    let c = hint_color(es, a);
    if c < 0 { return; }
    say(es, prop); say(es, ":rgb(");
    say_num(es, ((c >> 16) & 255) as f64); say(es, ","); say_num(es, ((c >> 8) & 255) as f64); say(es, ","); say_num(es, (c & 255) as f64);
    say(es, ");");
}
fn hint_back(es: Es&, n: i64) {
    let a = at(es, n, "background");
    if a < 0 || es.strs[a].len == 0 { return; }
    say(es, "background-image:url(\"");
    let s = es.strs[a];
    for i in s.len { let u = es.units[s.start + i]; if u as i64 == '"' || u as i64 == '\\' { es.hbuf.push('\\' as u16); } es.hbuf.push(u); }
    say(es, "\");");
}
fn hint_text_align(es: Es&, n: i64) {
    let a = attr_get(es, n, A_ALIGN);
    if a < 0 { return; }
    if says(es, a, "center") || says(es, a, "middle") { say(es, "text-align:center;"); }
    else if says(es, a, "left") { say(es, "text-align:left;"); }
    else if says(es, a, "right") { say(es, "text-align:right;"); }
    else if says(es, a, "justify") { say(es, "text-align:justify;"); }
}
fn hint_valign(es: Es&, n: i64) {
    let a = attr_get(es, n, A_VALIGN);
    if a < 0 { return; }
    if says(es, a, "top") { say(es, "vertical-align:top;"); }
    else if says(es, a, "middle") { say(es, "vertical-align:middle;"); }
    else if says(es, a, "bottom") { say(es, "vertical-align:bottom;"); }
    else if says(es, a, "baseline") { say(es, "vertical-align:baseline;"); }
}
fn hint_table_of(es: Es&, n: i64) -> i64 {
    var t = es.nodes[n].parent;
    while t >= 0 && es.nodes[t].kind == NK_ELEMENT {
        if es.nodes[t].name == A_TABLE && es.nodes[t].ns == 0 { return t; }
        t = es.nodes[t].parent;
    }
    return -1;
}
fn hint_border(es: Es&, t: i64) -> f64 {
    let a = attr_get(es, t, A_BORDER);
    if a < 0 { return 0.0; }
    let x, _pc, ok = hint_number(es, a);
    if !ok { return 1.0; }
    return x;
}
// The frame and rules of a table: which sides have a border.
fn hint_sides(es: Es&, t: bool, r: bool, b: bool, l: bool, style: const u8[:]) {
    if t { say(es, "border-top-style:"); } else { say(es, "border-top-style:hidden;"); }
    if t { say(es, style); say(es, ";"); }
    if r { say(es, "border-right-style:"); say(es, style); say(es, ";"); } else { say(es, "border-right-style:hidden;"); }
    if b { say(es, "border-bottom-style:"); say(es, style); say(es, ";"); } else { say(es, "border-bottom-style:hidden;"); }
    if l { say(es, "border-left-style:"); say(es, style); say(es, ";"); } else { say(es, "border-left-style:hidden;"); }
}
// Says the size of an img's picture source, and returns the element whose
// width and height give the img its ratio.
fn hint_img_picture_size(es: Es&, n: i64) -> i64 {
    let p = es.nodes[n].parent;
    if p >= 0 && es.nodes[p].kind == NK_ELEMENT && es.nodes[p].ns == 0 && str_eq_ascii(es, es.nodes[p].name, "picture") {
        // HTML presentational hints: <picture><source width/height> applies to <img> when active.
        var c = es.nodes[p].first;
        while c >= 0 && c != n {
            if es.nodes[c].kind == NK_ELEMENT && es.nodes[c].ns == 0 && str_eq_ascii(es, es.nodes[c].name, "source") {
                let candidates = at(es, c, "srcset");
                let media = at(es, c, "media");
                let mime = at(es, c, "type");
                let supported = mime < 0 || says(es, mime, "") || image_type_supported(es, mime);
                if candidates >= 0 && !says(es, candidates, "") && supported &&
                    (media < 0 || says(es, media, "") || css_media(es, media)) {
                    if at(es, c, "width") >= 0 { hint_size(es, c, "width", "width", false); }
                    if at(es, c, "height") >= 0 { hint_size(es, c, "height", "height", false); }
                    // a source with either one replaces both of the img's
                    if at(es, c, "width") >= 0 || at(es, c, "height") >= 0 { return c; }
                    return n;
                }
            }
            c = es.nodes[c].next;
        }
    }
    return n;
}
// The width and height attributes as a preferred ratio, which the content's
// own ratio and author CSS override.
fn hint_ratio(es: Es&, n: i64) {
    let w = at(es, n, "width"); let h = at(es, n, "height");
    if w < 0 || h < 0 { return; }
    let width, wp, wok = hint_number(es, w);
    let height, hp, hok = hint_number(es, h);
    if wok && hok && !wp && !hp && width > 0.0 && height > 0.0 {
        say(es, "aspect-ratio:auto "); say_num(es, width);
        say(es, " / "); say_num(es, height); say(es, ";");
    }
}
fn hint_replaced(es: Es&, n: i64) {
    hint_size(es, n, "width", "width", false);
    hint_size(es, n, "height", "height", false);
    if es.nodes[n].name == A_IMG { hint_ratio(es, hint_img_picture_size(es, n)); }
    else if str_eq_ascii(es, es.nodes[n].name, "video") || str_eq_ascii(es, es.nodes[n].name, "input") { hint_ratio(es, n); }
    hint_size(es, n, "hspace", "margin-inline", false);
    hint_size(es, n, "vspace", "margin-block", false);
    let a = at(es, n, "align");
    if a < 0 { return; }
    if says(es, a, "left") { say(es, "float:left;"); }
    else if says(es, a, "right") { say(es, "float:right;"); }
    else if says(es, a, "top") { say(es, "vertical-align:top;"); }
    else if says(es, a, "texttop") { say(es, "vertical-align:text-top;"); }
    else if says(es, a, "middle") || says(es, a, "absmiddle") || says(es, a, "abscenter") { say(es, "vertical-align:middle;"); }
    else if says(es, a, "bottom") || says(es, a, "baseline") { say(es, "vertical-align:baseline;"); }
    else if says(es, a, "absbottom") { say(es, "vertical-align:bottom;"); }
}
fn hint_img_border(es: Es&, n: i64) {
    let a = attr_get(es, n, A_BORDER);
    if a < 0 { return; }
    let x, _pc, ok = hint_number(es, a);
    if ok && x > 0.0 { say(es, "border-style:solid;border-width:"); say_num(es, x); say(es, "px;"); }
}
fn hints_of(es: Es&, n: i64) {
    let k = hint_kind(es, es.nodes[n].name);
    if k == 0 { return; }
    let a0 = es.nodes[n].attr;
    var no_hint_attr = a0 < 0;
    if !no_hint_attr && es.attrs[a0].next < 0 && es.attrs[a0].ns == 0 {
        let an = es.attrs[a0].name;
        if an == A_CLASS || an == A_ID || an == A_STYLE { no_hint_attr = true; }
    }
    if no_hint_attr && !es.doc_quirks && (k < 11 || k > 14) && k != 1 { return; }
    es.hbuf.clear();
    if k == 1 { hint_replaced(es, n); hint_img_border(es, n); }
    else if k == 29 {
        // Canvas dimensions describe the bitmap. They also supply a
        // preferred ratio, which author CSS can override with auto.
        hint_ratio(es, n);
    }
    else if k == 2 {
        hint_replaced(es, n);
        if at(es, n, "frameborder") >= 0 && (says(es, at(es, n, "frameborder"), "0") || says(es, at(es, n, "frameborder"), "no")) { say(es, "border-width:0;"); }
    }
    else if k == 91 { if es.doc_quirks { say(es, "margin-block-end:1em;"); } }
    else if k == 92 { if es.doc_quirks { say(es, "box-sizing:border-box;"); } }
    else if k == 3 { if es.doc_quirks { say(es, "box-sizing:border-box;"); } if says(es, at(es, n, "type"), "image") { hint_replaced(es, n); hint_img_border(es, n); } }
    else if k == 10 {
        if es.doc_quirks { say(es, "white-space:initial;line-height:initial;font-size:initial;font-weight:initial;font-style:initial;font-variant:initial;text-align:start;"); }
        hint_size(es, n, "width", "width", true);
        hint_size(es, n, "height", "height", false);
        hint_size(es, n, "cellspacing", "border-spacing", false);
        hint_size(es, n, "hspace", "margin-inline", false);
        hint_size(es, n, "vspace", "margin-block", false);
        hint_paint(es, n, "bgcolor", "background-color");
        hint_back(es, n);
        let a = at(es, n, "align");
        if says(es, a, "left") { say(es, "float:left;"); }
        else if says(es, a, "right") { say(es, "float:right;"); }
        else if says(es, a, "center") { say(es, "margin-inline:auto;"); }
        let w = hint_border(es, n);
        if w > 0.0 { say(es, "border:outset "); say_num(es, w); say(es, "px;"); }
        let rules = at(es, n, "rules");
        if says(es, rules, "none") || says(es, rules, "groups") || says(es, rules, "rows") || says(es, rules, "cols") || says(es, rules, "all") {
            say(es, "border-collapse:collapse;");
            if w == 0.0 { say(es, "border-style:hidden;"); }
        }
        let f = at(es, n, "frame");
        if says(es, f, "void") { hint_sides(es, false, false, false, false, "outset"); }
        else if says(es, f, "above") { hint_sides(es, true, false, false, false, "outset"); }
        else if says(es, f, "below") { hint_sides(es, false, false, true, false, "outset"); }
        else if says(es, f, "hsides") { hint_sides(es, true, false, true, false, "outset"); }
        else if says(es, f, "vsides") { hint_sides(es, false, true, false, true, "outset"); }
        else if says(es, f, "lhs") { hint_sides(es, false, false, false, true, "outset"); }
        else if says(es, f, "rhs") { hint_sides(es, false, true, false, false, "outset"); }
        else if says(es, f, "box") || says(es, f, "border") { hint_sides(es, true, true, true, true, "outset"); }
        if hint_border(es, n) > 0.0 && at(es, n, "bordercolor") >= 0 { say(es, "border-style:solid;"); }
        hint_paint(es, n, "bordercolor", "border-color");
    }
    else if k == 11 {
        hint_size(es, n, "width", "width", true);
        hint_size(es, n, "height", "height", true);
        hint_paint(es, n, "bgcolor", "background-color");
        hint_back(es, n);
        if at(es, n, "nowrap") >= 0 { say(es, "white-space:nowrap;"); }
        hint_text_align(es, n);
        hint_valign(es, n);
        let t = hint_table_of(es, n);
        if t >= 0 && es.nodes[t].attr >= 0 {
            hint_size(es, t, "cellpadding", "padding", false);
            let rules = at(es, t, "rules");
            if says(es, rules, "all") { say(es, "border:1px solid;"); }
            else if says(es, rules, "cols") { say(es, "border-inline:1px solid;"); }
            else if hint_border(es, t) > 0.0 && rules < 0 { say(es, "border:1px inset;border-color:inherit;"); }
            if hint_border(es, t) > 0.0 && rules < 0 && at(es, t, "bordercolor") >= 0 { say(es, "border:1px solid;border-color:inherit;"); }
        }
    }
    else if k == 12 || k == 13 {
        hint_size(es, n, "height", "height", false);
        hint_paint(es, n, "bgcolor", "background-color");
        hint_back(es, n);
        hint_text_align(es, n);
        hint_valign(es, n);
        let t = hint_table_of(es, n);
        if t >= 0 {
            let rules = at(es, t, "rules");
            if k == 12 && (says(es, rules, "rows") || says(es, rules, "all")) { say(es, "border-block:1px solid;"); }
            if k == 13 && says(es, rules, "groups") { say(es, "border-block:1px solid;"); }
        }
    }
    else if k == 14 {
        hint_size(es, n, "width", "width", false);
        let t = hint_table_of(es, n);
        if t >= 0 && says(es, at(es, t, "rules"), "groups") && es.nodes[n].name == atom(es, "colgroup") { say(es, "border-inline:1px solid;"); }
    }
    else if k == 20 {
        hint_paint(es, n, "bgcolor", "background-color");
        hint_paint(es, n, "text", "color");
        hint_back(es, n);
        hint_size(es, n, "marginheight", "margin-block", false);
        hint_size(es, n, "topmargin", "margin-top", false);
        hint_size(es, n, "bottommargin", "margin-bottom", false);
        hint_size(es, n, "marginwidth", "margin-inline", false);
        hint_size(es, n, "leftmargin", "margin-left", false);
        hint_size(es, n, "rightmargin", "margin-right", false);
    }
    else if k == 21 {
        let a = at(es, n, "align");
        if says(es, a, "left") { say(es, "margin-left:0;margin-right:auto;"); }
        else if says(es, a, "right") { say(es, "margin-left:auto;margin-right:0;"); }
        else if says(es, a, "center") { say(es, "margin-inline:auto;"); }
        hint_paint(es, n, "color", "color");
        let flat = at(es, n, "color") >= 0 || at(es, n, "noshade") >= 0;
        if flat { say(es, "border-style:solid;"); }
        let s = at(es, n, "size");
        if s >= 0 {
            let x, _pc, ok = hint_number(es, s);
            if ok && x >= 1.0 {
                if flat { say(es, "border-width:"); say_num(es, x / 2.0); say(es, "px;"); }
                else if x == 1.0 { say(es, "border-bottom-width:0;"); }
                else { say(es, "height:"); say_num(es, x - 2.0); say(es, "px;"); }
            }
        }
        hint_size(es, n, "width", "width", false);
    }
    else if k == 22 {
        hint_paint(es, n, "color", "color");
        let f = at(es, n, "face");
        if f >= 0 { say(es, "font-family:"); let s = es.strs[f]; for i in s.len { let u = es.units[s.start + i]; if u as i64 != ';' && u as i64 != '}' { es.hbuf.push(u); } } say(es, ";"); }
        let z = at(es, n, "size");
        if z >= 0 {
            let s = es.strs[z];
            var i = css_skip(es, s.start, s.start + s.len);
            let end = s.start + s.len;
            var sign: i64 = 0;
            if i < end && es.units[i] as i64 == '+' { sign = 1; i += 1; }
            else if i < end && es.units[i] as i64 == '-' { sign = -1; i += 1; }
            var v: i64 = 0;
            var any = false;
            while i < end && es.units[i] as i64 >= '0' && es.units[i] as i64 <= '9' && v < 100 { v = v * 10 + es.units[i] as i64 - '0'; any = true; i += 1; }
            if any {
                if sign != 0 { v = 3 + sign * v; }
                v = max(1, min(7, v));
                if v == 1 { say(es, "font-size:x-small;"); }
                if v == 2 { say(es, "font-size:small;"); }
                if v == 3 { say(es, "font-size:medium;"); }
                if v == 4 { say(es, "font-size:large;"); }
                if v == 5 { say(es, "font-size:x-large;"); }
                if v == 6 { say(es, "font-size:xx-large;"); }
                if v == 7 { say(es, "font-size:xxx-large;"); }
            }
        }
    }
    else if k == 23 { hint_text_align(es, n); }
    else if k == 30 {
        let a = attr_get(es, n, A_ALIGN);
        if a >= 0 {
            let v = es.strs[a];
            if units_eq_ci(es, v.start, v.start + v.len, "left") { say(es, "justify-self:left;"); }
            if units_eq_ci(es, v.start, v.start + v.len, "right") { say(es, "justify-self:right;"); }
            if units_eq_ci(es, v.start, v.start + v.len, "center") { say(es, "justify-self:center;"); }
        }
    }
    else if k == 24 {
        let a = at(es, n, "align");
        if says(es, a, "bottom") { say(es, "caption-side:bottom;"); } else { hint_text_align(es, n); }
    }
    else if k == 25 {
        let a = at(es, n, "clear");
        if says(es, a, "left") { say(es, "clear:left;"); }
        else if says(es, a, "right") { say(es, "clear:right;"); }
        else if says(es, a, "all") || says(es, a, "both") { say(es, "clear:both;"); }
        else if says(es, a, "inline-start") { say(es, "clear:inline-start;"); }
        else if says(es, a, "inline-end") { say(es, "clear:inline-end;"); }
    }
    else if k == 28 {
        let rows = list_rows(es, n);
        // A multiple select with size=1 keeps the single-row defaults.
        if rows > 1 {
            say(es, "display:inline-block;vertical-align:text-bottom;background-color:field;border-radius:2px;white-space:nowrap;");
        }
    }
    else if k == 26 { if at(es, n, "wrap") >= 0 { say(es, "white-space:pre-wrap;"); } }
    else if k == 27 {
        hint_size(es, n, "width", "width", false);
        hint_size(es, n, "height", "height", false);
        hint_size(es, n, "hspace", "margin-inline", false);
        hint_size(es, n, "vspace", "margin-block", false);
        hint_paint(es, n, "bgcolor", "background-color");
    }
    if es.hbuf.len == 0 { return; }
    // what it comes to, worked out once
    let key = atom_units(es, es.hbuf[..]);
    var i = dict_or(es.hint_known, key, -1);
    if i < 0 {
        i = es.hint_pool.len;
        es.hint_known.insert(key, i);
        es.hint_pool.push(CssHint { prop: 0, v: CVal {} });
        let t = es.strs[key];
        let m = es.decls.len;
        css_decl_list(es, t.start, t.start + t.len);
        for j in m..es.decls.len { let d = es.decls[j]; if d.prop >= 0 { es.hint_pool.push(CssHint { prop: d.prop, v: d.v }); } }
        es.decls.resize(m);
        es.hint_pool[i].prop = es.hint_pool.len - i - 1;
    }
    for j in es.hint_pool[i].prop { let h = es.hint_pool[i + 1 + j]; es.hints.push(h); }
}
