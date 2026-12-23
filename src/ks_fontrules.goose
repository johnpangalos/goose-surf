// The names a page gives to a font's glyph variants and palettes, with
// @font-feature-values and @font-palette-values.
import ks_sel;
import dictionary;

// The letter that stands for a kind of variant, as in `styleset`; 0 for none.
fn font_value_kind(es: const Es&, lo: i64, hi: i64) -> i64 {
    for w in ["stylistic", "yleset", "character-variant", "wash", "ornaments", "annotation"] {
        // `styleset` and `swash` are told by what comes after their s
        let skip: i64 = if w[0] == 'y' { 2 } else if w[0] == 'w' { 1 } else { 0 };
        if hi - lo != w.len + skip { continue; }
        var same = true;
        for c, k in w { if ((es.units[lo + skip + k] as i64) | 32) != ((c as i64) | 32) { same = false; break; } }
        if same { return w[0] as i64; }
    }
    return 0;
}
// Where es.font_values has what a font has by a name.
fn font_value_key(es: Es&, family: i64, kind: i64, name: i64) -> i64 {
    let from = es.units.len;
    es.units.push(kind as! u16);
    if family >= 0 { let s = es.strs[family]; for i in s.len { let u = es.units[s.start + i]; es.units.push(u); } }
    es.units.push(10);
    let s = es.strs[name];
    for i in s.len { let u = es.units[s.start + i]; es.units.push(u); }
    let text = str_from_tail(es, from);
    return intern(es, text);
}
// Each family of a list, unquoted and in small letters, as atoms.
fn font_families(es: Es&, text: i64, out: i64[>..]&) {
    let s = es.strs[text];
    var i: i64 = 0;
    while i < s.len {
        while i < s.len && (is_css_space(es.units[s.start + i] as i64) || es.units[s.start + i] == ',' as u16) { i += 1; }
        if i >= s.len { break; }
        var quote: i64 = es.units[s.start + i] as i64;
        if quote == '"' || quote == '\'' { i += 1; } else { quote = 0; }
        var name: u16[>..] = [];
        while i < s.len {
            var c = es.units[s.start + i] as i64;
            if c == (if quote != 0 { quote } else { ',' as i64 }) { break; }
            if c >= 'A' && c <= 'Z' { c += 32; }
            if quote != 0 || !is_css_space(c) || name.len > 0 && name[name.len - 1] != 32 { name.push((if is_css_space(c) { 32 } else { c }) as! u16); }
            i += 1;
        }
        while quote == 0 && name.len > 0 && name[name.len - 1] == 32 { name.pop(); }
        while i < s.len && es.units[s.start + i] != ',' as u16 { i += 1; }
        out.push(atom_units(es, name[..]));
    }
}
// Is a name said in a layer that comes before the one it was last said in?
fn font_value_hidden(es: Es&, key: i64, layer: i64) -> bool {
    let at = -0x30000000000 - key;
    if layer < dict_or(es.named_at, at, 0) { return true; }
    es.named_at.insert(at, layer);
    return false;
}
// Takes in a @font-feature-values rule. Each value is its numbers, one more
// than they are, as a text.
fn font_values_read(es: Es&, family: i64, body: i64, layer: i64) {
    var families: i64[>..] = [];
    font_families(es, family, families);
    let s = es.strs[body];
    let end = s.start + s.len;
    var i = s.start;
    while i < end {
        while i < end && es.units[i] != '@' as u16 { i += 1; }
        let lo = i + 1;
        i = lo;
        while i < end && es.units[i] != '{' as u16 { i += 1; }
        if i >= end { return; }
        var hi = i;
        while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
        let kind = font_value_kind(es, lo, hi);
        i += 1;
        while i < end && es.units[i] != '}' as u16 {
            while i < end && (is_css_space(es.units[i] as i64) || es.units[i] == ';' as u16) { i += 1; }
            let from = i;
            while i < end && es.units[i] != ':' as u16 && es.units[i] != ';' as u16 && es.units[i] != '}' as u16 { i += 1; }
            if i >= end || es.units[i] != ':' as u16 { continue; }
            var to = i;
            while to > from && is_css_space(es.units[to - 1] as i64) { to -= 1; }
            i += 1;
            var numbers: u16[>..] = [];
            var ok = kind != 0 && to > from;
            while i < end && es.units[i] != ';' as u16 && es.units[i] != '}' as u16 {
                let c = es.units[i] as i64;
                if is_css_space(c) { i += 1; continue; }
                if c < '0' || c > '9' { ok = false; i += 1; continue; }
                var n: i64 = 0;
                while i < end && es.units[i] >= '0' as u16 && es.units[i] <= '9' as u16 { n = min(n * 10 + (es.units[i] as i64) - '0', 1000); i += 1; }
                numbers.push((n + 1) as! u16);
            }
            if !ok || numbers.len == 0 || kind != 'y' && numbers.len > (if kind == 'c' { 2 } else { 1 }) { continue; }
            let name = atom_units(es, es.units[from..to]);
            let value = atom_units(es, numbers[..]);
            for f in families {
                let key = font_value_key(es, f, kind, name);
                if !font_value_hidden(es, key, layer) { es.font_values.insert(key, value); }
            }
        }
        i += 1;
    }
}
// Takes in a @font-palette-values rule.
fn font_palette_read(es: Es&, name: i64, body: i64, layer: i64) {
    var families: i64[>..] = [];
    var p = FontPalette {};
    let s = es.strs[body];
    let end = s.start + s.len;
    var i = s.start;
    while i < end {
        while i < end && (is_css_space(es.units[i] as i64) || es.units[i] == ';' as u16) { i += 1; }
        let from = i;
        while i < end && es.units[i] != ':' as u16 && es.units[i] != ';' as u16 { i += 1; }
        if i >= end || es.units[i] != ':' as u16 { continue; }
        var to = i;
        while to > from && is_css_space(es.units[to - 1] as i64) { to -= 1; }
        i += 1;
        while i < end && is_css_space(es.units[i] as i64) { i += 1; }
        let lo = i;
        var quote: i64 = 0;
        while i < end {
            let c = es.units[i] as i64;
            if quote != 0 { if c == quote { quote = 0; } }
            else if c == '"' || c == '\'' { quote = c; }
            else if c == ';' { break; }
            i += 1;
        }
        var hi = i;
        while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
        let prop = atom_units(es, es.units[from..to]);
        let v = atom_units(es, es.units[lo..hi]);
        if str_eq_ascii(es, prop, "font-family") { families.clear(); font_families(es, v, families); }
        else if str_eq_ascii(es, prop, "override-colors") { p.over = v; }
        else if str_eq_ascii(es, prop, "base-palette") {
            if str_eq_ascii(es, v, "light") { p.base = -2; }
            else if str_eq_ascii(es, v, "dark") { p.base = -3; }
            else {
                var n: i64 = 0;
                var ok = hi > lo;
                for k in lo..hi { let c = es.units[k] as i64; if c < '0' || c > '9' { ok = false; break; } n = min(n * 10 + c - '0', 65535); }
                if ok { p.base = n; }
            }
        }
    }
    let id = palette_id(es, p);
    for f in families {
        let key = font_value_key(es, f, 'p', name);
        if !font_value_hidden(es, key, layer) { es.font_values.insert(key, id); }
    }
}
// A palette's place on es.font_palettes, which stays the same.
fn palette_id(es: Es&, p: FontPalette) -> i64 {
    for q, i in es.font_palettes { if q.base == p.base && q.over == p.over { return i; } }
    es.font_palettes.push(p);
    return es.font_palettes.len - 1;
}
