// text-transform's case mappings: Unicode's full ones, with SpecialCasing's
// conditional and language rules, and words capitalized one at a time.
import es_lib2;
import es_regex;
import es_unicode_case;

let CASE_TURKIC: i64 = 1;
let CASE_LITHUANIAN: i64 = 2;
let CASE_GREEK: i64 = 3;
let CASE_DUTCH: i64 = 4;

// Which of the languages with rules of their own a node is in.
fn case_lang(es: Es&, n: i64) -> i64 {
    var cur = n;
    let a_lang = atom(es, "lang");
    let a_xml = atom(es, "xml:lang");
    while cur >= 0 {
        if es.nodes[cur].kind == NK_ELEMENT {
            var a = attr_get(es, cur, a_xml);
            if a < 0 { a = attr_get(es, cur, a_lang); }
            if a >= 0 {
                let s = es.strs[a];
                if s.len < 2 || s.len > 2 && es.units[s.start + 2] as i64 != '-' { return 0; }
                let c0 = (es.units[s.start] as i64) | 32;
                let c1 = (es.units[s.start + 1] as i64) | 32;
                if c0 == 't' && c1 == 'r' || c0 == 'a' && c1 == 'z' { return CASE_TURKIC; }
                if c0 == 'l' && c1 == 't' { return CASE_LITHUANIAN; }
                if c0 == 'e' && c1 == 'l' { return CASE_GREEK; }
                if c0 == 'n' && c1 == 'l' { return CASE_DUTCH; }
                return 0;
            }
        }
        cur = es.nodes[cur].parent;
    }
    return 0;
}
fn case_word_char(es: Es&, c: i64) -> bool {
    if c < 0 { return false; }
    if c < 128 { return is_alpha_unit(c) || is_digit_unit(c) || c == '_'; }
    return unicode_member(es.case_l, "L", c) || unicode_member(es.case_n, "N", c) || unicode_member(es.case_m, "M", c);
}
// What doesn't end or start a word, whatever is on either side.
fn case_skipped(es: Es&, c: i64) -> bool {
    if c < 128 { return false; }
    return c == 0xAD || c == 0x200C || c == 0x200D || c == 0x2060 || unicode_member(es.case_m, "M", c);
}
// The code point that ends before `end` of the text at `start`, and where it starts.
fn case_back(es: const Es&, start: i64, end: i64) -> i64, i64 {
    if end <= 0 { return -1, 0; }
    var at = end - 1;
    var c = es.units[start + at] as i64;
    if c >= 0xDC00 && c < 0xE000 && at > 0 {
        let h = es.units[start + at - 1] as i64;
        if h >= 0xD800 && h < 0xDC00 { at -= 1; c = ((h - 0xD800) << 10) + c - 0xDC00 + 0x10000; }
    }
    return c, at;
}
// The two characters that count before `end`: -1 where there's none.
fn case_before(es: Es&, start: i64, end: i64) -> i64, i64 {
    var p1: i64 = -1;
    var at = end;
    while at > 0 {
        let c, from = case_back(es, start, at);
        at = from;
        if case_skipped(es, c) { continue; }
        if p1 < 0 { p1 = c; } else { return p1, c; }
    }
    return p1, -1;
}
fn case_word_starts(es: Es&, p1: i64, p2: i64) -> bool {
    if case_word_char(es, p1) { return false; }
    // An apostrophe or a middle dot between letters or digits is inside a word.
    if p1 == '\'' || p1 == 0xB7 || p1 == 0x2019 || p1 == 0x2018 || p1 == 0xFF07 { return !case_word_char(es, p2) || unicode_member(es.case_n, "N", p2); }
    return true;
}
// A Greek letter's capital without accents (0 for any other character), and
// whether it has a dialytika, an accent or breathing, and an iota below.
fn greek_parts(c: i64) -> i64, bool, bool, bool {
    if c >= 0x391 && c <= 0x3A9 { return c, false, false, false; }
    if c >= 0x3B1 && c <= 0x3C9 { return if c == 0x3C2 { 0x3A3 } else { c - 32 }, false, false, false; }
    if c >= 0x386 && c <= 0x3CE {
        if c == 0x386 || c == 0x3AC { return 0x391, false, true, false; }
        if c == 0x388 || c == 0x3AD { return 0x395, false, true, false; }
        if c == 0x389 || c == 0x3AE { return 0x397, false, true, false; }
        if c == 0x38A || c == 0x3AF { return 0x399, false, true, false; }
        if c == 0x38C || c == 0x3CC { return 0x39F, false, true, false; }
        if c == 0x38E || c == 0x3CD { return 0x3A5, false, true, false; }
        if c == 0x38F || c == 0x3CE { return 0x3A9, false, true, false; }
        if c == 0x390 { return 0x399, true, true, false; }
        if c == 0x3B0 { return 0x3A5, true, true, false; }
        if c == 0x3AA || c == 0x3CA { return 0x399, true, false, false; }
        if c == 0x3AB || c == 0x3CB { return 0x3A5, true, false, false; }
        return 0, false, false, false;
    }
    if c < 0x1F00 || c > 0x1FFC { return 0, false, false, false; }
    let vowels: i64[7] = [0x391, 0x395, 0x397, 0x399, 0x39F, 0x3A5, 0x3A9];
    if c < 0x1F70 { return vowels[(c - 0x1F00) / 16], false, true, false; }
    if c < 0x1F7E {
        let k = (c - 0x1F70) / 2;
        return vowels[k], false, true, false;
    }
    if c >= 0x1F80 && c < 0x1FB0 {
        let group = (c - 0x1F80) / 16;
        return if group == 0 { 0x391 } else if group == 1 { 0x397 } else { 0x3A9 }, false, true, true;
    }
    let low = c & 15;
    if c < 0x1FC0 {
        if c == 0x1FBD || c == 0x1FBF { return 0, false, false, false; }
        if c == 0x1FBE { return 0x399, false, false, false; }
        return 0x391, false, c != 0x1FB3 && c != 0x1FBC, low == 2 || low == 3 || low == 4 || low == 7 || low == 12;
    }
    if c < 0x1FD0 {
        if low < 2 || low == 5 || low >= 13 { return 0, false, false, false; }
        if low == 8 || low == 9 { return 0x395, false, true, false; }
        if low == 10 || low == 11 { return 0x397, false, true, false; }
        return 0x397, false, c != 0x1FC3 && c != 0x1FCC, low != 6;
    }
    if c < 0x1FE0 {
        if low == 4 || low == 5 || low >= 12 { return 0, false, false, false; }
        return 0x399, low == 2 || low == 3 || low == 7, true, false;
    }
    if c < 0x1FF0 {
        if low >= 13 { return 0, false, false, false; }
        if low == 4 || low == 5 || low == 12 { return 0x3A1, false, false, false; }
        return 0x3A5, low == 2 || low == 3 || low == 7, true, false;
    }
    if low < 2 || low == 5 { return 0, false, false, false; }
    if low == 8 || low == 9 { return 0x39F, false, true, false; }
    if low == 10 || low == 11 { return 0x3A9, false, true, false; }
    return 0x3A9, false, c != 0x1FF3 && c != 0x1FFC, low != 6;
}
// Modern Greek capitals have no accents. False: nothing to do with Greek.
fn greek_upper(es: Es&, c: i64, start: i64, len: i64, i: i64, p1: i64) -> bool {
    let base, dialytika, accent, iota = greek_parts(c);
    if base == 0 {
        let b, _d, _a, _i = greek_parts(p1);
        if b == 0 { return false; }
        if c == 0x301 || c == 0x300 || c == 0x342 || c == 0x313 || c == 0x314 || c == 0x343 { return true; }
        if c == 0x344 { es.case_out.push(0x308); return true; }
        if c == 0x345 { es.case_out.push(0x399); return true; }
        return false;
    }
    // "or" keeps its accent, or it would read as the article.
    if (c == 0x3AE || c == 0x389) && !case_word_char(es, p1) {
        var after: i64 = -1;
        if i + 1 < len { after = es.units[start + i + 1] as i64; }
        if !case_word_char(es, after) { es.case_out.push(0x389); return true; }
    }
    var marked = dialytika;
    // Without its accent, a vowel would join the one after it.
    if !marked && !accent && (base == 0x399 || base == 0x3A5) && i > 0 {
        let b, d, a, _i = greek_parts(es.units[start + i - 1] as i64);
        marked = a && !d && b != 0 && b != 0x399;
    }
    if marked && base == 0x399 { es.case_out.push(0x3AA); }
    else if marked && base == 0x3A5 { es.case_out.push(0x3AB); }
    else { es.case_out.push(base as! u16); }
    if iota { es.case_out.push(0x399); }
    return true;
}
fn case_full_upper(es: Es&, c: i64) {
    if c < 128 { es.case_out.push(upper_unit(c) as! u16); }
    else { append_case(es.case_out, c, CASE_UPPER[..], EXTRA_UPPER[..]); }
}
fn case_title(es: Es&, c: i64) {
    var one: i64 = -1;
    if c >= 0x1C4 && c <= 0x1CC { one = 0x1C5 + (c - 0x1C4) / 3 * 3; }
    else if c >= 0x1F1 && c <= 0x1F3 { one = 0x1F2; }
    else if c >= 0x10D0 && c <= 0x10FF || c >= 0x24D0 && c <= 0x24E9 { one = c; }
    else if c >= 0x1F80 && c <= 0x1FAF { one = c | 8; }
    else if c == 0x1FB3 || c == 0x1FBC { one = 0x1FBC; }
    else if c == 0x1FC3 || c == 0x1FCC { one = 0x1FCC; }
    else if c == 0x1FF3 || c == 0x1FFC { one = 0x1FFC; }
    if one >= 0 { es.case_out.push(one as! u16); return; }
    case_full_upper(es, c);
    // Of a character that becomes several, only the first is a capital.
    if c >= 0x10000 || es.case_out.len < 2 || es.case_out[0] as i64 == 0x2BC { return; }
    for k in 1..es.case_out.len {
        let u = es.case_out[k] as i64;
        var low = lower_unit(u);
        if u == 0x399 { low = 0x345; }
        else if u == 0x546 || u == 0x535 || u == 0x53B || u == 0x53D || u == 0x552 { low = u + 48; }
        es.case_out[k] = low as! u16;
    }
}
// Is a sigma at i the last letter of a word that has others before it?
fn case_final_sigma(es: Es&, start: i64, len: i64, i: i64, p1: i64) -> bool {
    var at = i;
    var before = p1;
    while at > 0 {
        let c, from = case_back(es, start, at);
        at = from;
        if !unicode_member(es.case_ci, "Case_Ignorable", c) { before = c; break; }
    }
    if before < 0 || !unicode_member(es.case_cased, "Cased", before) { return false; }
    var k = i + 1;
    while k < len {
        var c = es.units[start + k] as i64;
        if c >= 0xD800 && c < 0xDC00 && k + 1 < len { c = ((c - 0xD800) << 10) + (es.units[start + k + 1] as i64) - 0xDC00 + 0x10000; k += 1; }
        k += 1;
        if !unicode_member(es.case_ci, "Case_Ignorable", c) { return !unicode_member(es.case_cased, "Cased", c); }
    }
    return true;
}
fn case_lower(es: Es&, c: i64, lang: i64, start: i64, len: i64, i: i64, p1: i64) {
    var next: i64 = -1;
    if i + 1 < len { next = es.units[start + i + 1] as i64; }
    if lang == CASE_TURKIC {
        if c == 'I' { es.case_out.push(if next == 0x307 { 'i' } else { 0x131 }); return; }
        if c == 0x130 { es.case_out.push('i'); return; }
        if c == 0x307 && i > 0 && es.units[start + i - 1] as i64 == 'I' { return; }
    }
    if lang == CASE_LITHUANIAN {
        let above = next >= 0x300 && next <= 0x314;
        if above && (c == 'I' || c == 'J' || c == 0x12E) { es.case_out.push(lower_unit(if c == 0x12E { 0x12E } else { c }) as! u16); if c == 0x12E { es.case_out[es.case_out.len - 1] = 0x12F; } es.case_out.push(0x307); return; }
        if c == 0xCC || c == 0xCD || c == 0x128 {
            es.case_out.push('i'); es.case_out.push(0x307); es.case_out.push(if c == 0xCC { 0x300 } else if c == 0xCD { 0x301 } else { 0x303 }); return;
        }
    }
    if c < 128 { es.case_out.push(lower_unit(c) as! u16); }
    else if c == 0x3A3 && case_final_sigma(es, start, len, i, p1) { es.case_out.push(0x3C2); }
    else { append_case(es.case_out, c, CASE_LOWER[..], EXTRA_LOWER[..]); }
}
// What text-transform makes of the character at i of the len units at start,
// left in es.case_out, and how many units of the text it is. p1 and p2 are the
// characters before it.
fn text_case(es: Es&, tt: i64, lang: i64, start: i64, len: i64, i: i64, p1: i64, p2: i64) -> i64 {
    es.case_out.clear();
    var c = es.units[start + i] as i64;
    var took: i64 = 1;
    if c >= 0xD800 && c < 0xDC00 && i + 1 < len {
        let d = es.units[start + i + 1] as i64;
        if d >= 0xDC00 && d < 0xE000 { c = ((c - 0xD800) << 10) + d - 0xDC00 + 0x10000; took = 2; }
    }
    if tt == W_UPPERCASE {
        if lang == CASE_TURKIC && c == 'i' { es.case_out.push(0x130); }
        else if lang == CASE_LITHUANIAN && c == 0x307 && (p1 == 'i' || p1 == 'j' || p1 == 0x12F) {}
        else if lang != CASE_GREEK || !greek_upper(es, c, start, len, i, p1) { case_full_upper(es, c); }
    } else if tt == W_LOWERCASE {
        case_lower(es, c, lang, start, len, i, p1);
    } else if tt == W_CAPITALIZE && (case_word_starts(es, p1, p2) || lang == CASE_DUTCH && c == 'j' && (p1 == 'i' || p1 == 'I') && case_word_starts(es, p2, -1)) {
        if lang == CASE_TURKIC && c == 'i' { es.case_out.push(0x130); }
        else { case_title(es, c); }
    } else {
        push_cp(es.case_out, c);
    }
    return took;
}
