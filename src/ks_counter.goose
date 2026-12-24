// CSS counters, the numbers they make and the marks before list items.
import ks_css;

// ----------------------------------------------------------------- scopes
fn cnt_find(es: const Es&, name: i64, from: i64) -> i64 {
    var i = es.cnts.len - 1;
    while i >= from { if es.cnts[i].name == name { return i; } i -= 1; }
    return -1;
}
// A counter starting among the children of the element being entered into.
fn cnt_new(es: Es&, name: i64, n: i64, rev: bool) {
    let i = cnt_find(es, name, es.cnt_mark);
    if i >= 0 { es.cnts[i] = Counter { name: name, n: n, rev: rev }; return; }
    es.cnts.push(Counter { name: name, n: n, rev: rev });
}
fn cnt_list_item(es: Es&) -> i64 { if es.cnt_item < 0 { es.cnt_item = atom(es, "list-item"); } return es.cnt_item; }
// What a counter property says of a counter: is it there, and the number.
fn cnt_said(es: Es&, st: i64, p: i64, name: i64, other: i64) -> bool, i64 {
    return cnt_said_value(es, sv(es, st, p), p, name, other);
}
// Page styles have cascaded values but no element style index.
fn cnt_said_value(es: Es&, v: CVal, p: i64, name: i64, other: i64) -> bool, i64 {
    if v.k != CV_STR { if v.k == CV_KW && v.s == name { return true, other; } return false, 0; }
    let s = es.strs[v.s];
    let m = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    var hit = false;
    var k: i64 = 0;
    for i in m..es.vt.len {
        let t = es.vt[i];
        if t.t != VT_IDENT && t.t != VT_FUNC { continue; }
        if t.t == VT_FUNC && css_is_math(es, t.s) { continue; }
        if cnt_name(es, t) != name { continue; }
        let x = cnt_int(es, i + 1, other);
        // of several increments all count; of several sets the last
        if hit && p == X_COUNTER_INCREMENT { k += x; } else { k = x; }
        hit = true;
    }
    es.vt.resize(m);
    return hit, k;
}
fn cnt_name(es: Es&, t: VTok) -> i64 {
    if t.t == VT_IDENT { return atom_units(es, es.units[t.lo..t.hi]); }
    var lo = t.lo; var hi = t.hi;
    while lo < hi && is_css_space(es.units[lo] as i64) { lo += 1; }
    while hi > lo && is_css_space(es.units[hi - 1] as i64) { hi -= 1; }
    return atom_units(es, es.units[lo..hi]);
}
fn cnt_has_int(es: Es&, i: i64) -> bool {
    if i >= es.vt.len { return false; }
    let t = es.vt[i];
    return t.t == VT_NUM || (t.t == VT_FUNC && css_is_math(es, t.s));
}
fn cnt_int(es: Es&, i: i64, other: i64) -> i64 {
    if !cnt_has_int(es, i) { return other; }
    return cnt_seed(es, es.vt[i]);
}
fn cnt_seed(es: Es&, t: VTok) -> i64 {
    return floor(css_calc_tok(es, t, 16.0, 0.0) + 0.5) as! i64;
}
fn cnt_is_item(es: const Es&, st: i64) -> bool { return list_display(s_kw(es, st, X_DISPLAY)); }
// An element, or what comes before or after one, is come to.
fn cnt_enter(es: Es&, n: i64, st: i64, pseudo: bool, can_item: bool = true) {
    let item = can_item && cnt_is_item(es, st);
    let li = cnt_list_item(es);
    let mark = es.cnt_mark;
    var v = sv(es, st, X_COUNTER_RESET);
    if v.k == CV_KW && v.s != W_NONE {
        if v.s == li && !pseudo && cnt_nested_list(es, n) { es.cnt_mark = es.cnts.len; }
        cnt_new(es, v.s, 0, false);
        es.cnt_mark = mark;
    }
    if v.k == CV_STR {
        let s = es.strs[v.s];
        let m = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        for i in m..es.vt.len {
            let t = es.vt[i];
            if t.t != VT_IDENT && t.t != VT_FUNC { continue; }
            if t.t == VT_FUNC && css_is_math(es, t.s) { continue; }
            let name = cnt_name(es, t);
            let rev = t.t == VT_FUNC;
            // An explicit calculation seeds the counter just like a literal.
            // Only an omitted seed triggers the reverse tally.
            var k: i64 = 0;
            if cnt_has_int(es, i + 1) {
                k = cnt_seed(es, es.vt[i + 1]);
            } else if rev && !pseudo {
                k = cnt_total(es, n, name);
            }
            if name == li && !pseudo && cnt_nested_list(es, n) { es.cnt_mark = es.cnts.len; }
            cnt_new(es, name, k, rev);
            es.cnt_mark = mark;
        }
        es.vt.resize(m);
    }
    v = sv(es, st, X_COUNTER_INCREMENT);
    var counted = false;
    if v.k == CV_KW && v.s != W_NONE { cnt_add(es, v.s, 1); counted = v.s == li; }
    if v.k == CV_STR {
        let s = es.strs[v.s];
        let m = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        for i in m..es.vt.len {
            let t = es.vt[i];
            if t.t != VT_IDENT { continue; }
            let name = cnt_name(es, t);
            if name == li { counted = true; }
            cnt_add(es, name, cnt_int(es, i + 1, 1));
        }
        es.vt.resize(m);
    }
    if item && !counted {
        let at = cnt_find(es, li, es.cnt_wall);
        if at >= 0 && es.cnts[at].rev { cnt_add(es, li, -1); } else { cnt_add(es, li, 1); }
    }
    v = sv(es, st, X_COUNTER_SET);
    if v.k == CV_KW && v.s != W_NONE { cnt_put(es, v.s, 0); }
    if v.k == CV_STR {
        let s = es.strs[v.s];
        let m = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        for i in m..es.vt.len {
            let t = es.vt[i];
            if t.t != VT_IDENT { continue; }
            let name = cnt_name(es, t);
            cnt_put(es, name, cnt_int(es, i + 1, 0));
        }
        es.vt.resize(m);
    }
}
// Ignore an increment outside the supported signed counter range.
fn cnt_increment_value(current: i64, step: i64) -> i64 {
    let sum = current + step;
    return if sum >= -2147483648 && sum <= 2147483647 { sum } else { current };
}
fn cnt_add(es: Es&, name: i64, k: i64) {
    let i = cnt_find(es, name, es.cnt_wall);
    if i >= 0 {
        es.cnts[i].n = cnt_increment_value(es.cnts[i].n, k);
        return;
    }
    es.cnts.push(Counter { name: name, n: k, rev: false });
}
fn cnt_put(es: Es&, name: i64, k: i64) {
    let i = cnt_find(es, name, es.cnt_wall);
    if i >= 0 { es.cnts[i].n = k; return; }
    es.cnts.push(Counter { name: name, n: k, rev: false });
}
// A list nested directly in another list owns its items, even without
// a wrapping li. Its reset does not take over the following outer items.
fn cnt_nested_list(es: const Es&, n: i64) -> bool {
    let p = es.nodes[n].parent;
    return p >= 0 && es.nodes[n].ns == 0 && es.nodes[p].ns == 0 &&
        (es.nodes[n].name == A_OL || es.nodes[n].name == A_UL) &&
        (es.nodes[p].name == A_OL || es.nodes[p].name == A_UL);
}
// Where a counter counting down to 0 starts, when element n makes it.
fn cnt_total(es: Es&, n: i64, name: i64) -> i64 {
    es.cnt_sum = 0;
    es.cnt_last = 0;
    es.cnt_done = false;
    cnt_tally(es, es.nodes[n].style, name, true, cnt_is_item(es, es.nodes[n].style));
    cnt_scan_in(es, n, name);
    if name == cnt_list_item(es) && cnt_nested_list(es, n) { return es.cnt_sum + es.cnt_last; }
    var c = es.nodes[n].next;
    while c >= 0 && !es.cnt_done {
        if cnt_scan(es, c, name) { break; }
        c = es.nodes[c].next;
    }
    return es.cnt_sum + es.cnt_last;
}
// Counts one element. Does it start the counter over?
fn cnt_tally(es: Es&, st: i64, name: i64, own: bool, item: bool) -> bool {
    if st < 0 || es.cnt_done { return false; }
    if !own { let r, _k = cnt_said(es, st, X_COUNTER_RESET, name, 0); if r { return true; } }
    var inc, k = cnt_said(es, st, X_COUNTER_INCREMENT, name, 1);
    if !inc && item && name == cnt_list_item(es) { inc = true; k = -1; }
    let put, at = cnt_said(es, st, X_COUNTER_SET, name, 0);
    if !inc && !put { return false; }
    if !inc { k = 0; }
    if k != 0 { es.cnt_last = -k; }
    if put { es.cnt_sum += at; es.cnt_done = true; return false; }
    es.cnt_sum -= k;
    return false;
}
// Counts an element and what's in it. Does it start the counter over?
recursive fn cnt_scan(es: Es&, n: i64, name: i64) -> bool {
    if es.nodes[n].kind != NK_ELEMENT || es.cnt_done { return false; }
    let st = es.nodes[n].style;
    if st < 0 { return false; }
    let d = s_kw(es, st, X_DISPLAY);
    if d == W_NONE { return false; }
    if d == W_CONTENTS { cnt_scan_in(es, n, name); return false; }
    if cnt_tally(es, st, name, false, cnt_is_item(es, st)) { return true; }
    if contained(es, st) & HOLD_STYLE != 0 { return false; }
    cnt_scan_in(es, n, name);
    return false;
}
fn cnt_pseudo_has_box(es: const Es&, st: i64) -> bool {
    if st < 0 { return false; }
    let d = s_kw(es, st, X_DISPLAY);
    // These are also the cases where build_pseudo skips cnt_enter.
    return d != W_NONE && d != W_CONTENTS;
}
recursive fn cnt_scan_in(es: Es&, n: i64, name: i64) {
    let st = es.nodes[n].style;
    if st < 0 { return; }
    let bef = st_before(es, st);
    if cnt_pseudo_has_box(es, bef) { if cnt_tally(es, bef, name, false, false) { return; } }
    var root = n;
    let sh = nd_shadow(es, n);
    if sh >= 0 { root = sh; }
    var c: i64 = es.nodes[root].first;
    while c >= 0 && !es.cnt_done {
        if cnt_scan(es, c, name) && !(name == cnt_list_item(es) && cnt_nested_list(es, c)) { return; }
        c = es.nodes[c].next;
    }
    let aft = st_after(es, st);
    if cnt_pseudo_has_box(es, aft) { cnt_tally(es, aft, name, false, false); }
}

// ---------------------------------------------------------------- numbers
// Styles of which the digits follow each other: name, system (n numeric, a
// alphabetic), first digit, how many.
const COUNTER_RANGES = "arabic-indic n 660 10;bengali n 9e6 10;cambodian n 17e0 10;khmer n 17e0 10;devanagari n 966 10;gujarati n ae6 10;gurmukhi n a66 10;kannada n ce6 10;lao n ed0 10;malayalam n d66 10;mongolian n 1810 10;myanmar n 1040 10;oriya n b66 10;persian n 6f0 10;tamil n be6 10;telugu n c66 10;thai n e50 10;tibetan n f20 10;lower-alpha a 61 26;lower-latin a 61 26;upper-alpha a 41 26;upper-latin a 41 26;";
// Those that have them all over the place.
const COUNTER_LISTS = "cjk-decimal n 3007 4e00 4e8c 4e09 56db 4e94 516d 4e03 516b 4e5d;lower-greek a 3b1 3b2 3b3 3b4 3b5 3b6 3b7 3b8 3b9 3ba 3bb 3bc 3bd 3be 3bf 3c0 3c1 3c3 3c4 3c5 3c6 3c7 3c8 3c9;hiragana a 3042 3044 3046 3048 304a 304b 304d 304f 3051 3053 3055 3057 3059 305b 305d 305f 3061 3064 3066 3068 306a 306b 306c 306d 306e 306f 3072 3075 3078 307b 307e 307f 3080 3081 3082 3084 3086 3088 3089 308a 308b 308c 308d 308f 3090 3091 3092 3093;hiragana-iroha a 3044 308d 306f 306b 307b 3078 3068 3061 308a 306c 308b 3092 308f 304b 3088 305f 308c 305d 3064 306d 306a 3089 3080 3046 3090 306e 304a 304f 3084 307e 3051 3075 3053 3048 3066 3042 3055 304d 3086 3081 307f 3057 3091 3072 3082 305b 3059;katakana a 30a2 30a4 30a6 30a8 30aa 30ab 30ad 30af 30b1 30b3 30b5 30b7 30b9 30bb 30bd 30bf 30c1 30c4 30c6 30c8 30ca 30cb 30cc 30cd 30ce 30cf 30d2 30d5 30d8 30db 30de 30df 30e0 30e1 30e2 30e4 30e6 30e8 30e9 30ea 30eb 30ec 30ed 30ef 30f0 30f1 30f2 30f3;katakana-iroha a 30a4 30ed 30cf 30cb 30db 30d8 30c8 30c1 30ea 30cc 30eb 30f2 30ef 30ab 30e8 30bf 30ec 30bd 30c4 30cd 30ca 30e9 30e0 30a6 30f0 30ce 30aa 30af 30e4 30de 30b1 30d5 30b3 30a8 30c6 30a2 30b5 30ad 30e6 30e1 30df 30b7 30f1 30d2 30e2 30bb 30b9;cjk-earthly-branch f 5b50 4e11 5bc5 536f 8fb0 5df3 5348 672a 7533 9149 620c 4ea5;cjk-heavenly-stem f 7532 4e59 4e19 4e01 620a 5df1 5e9a 8f9b 58ec 7678;";
// Those that add up: weight and letters (in hexadecimal, + between).
const COUNTER_SUMS = "lower-roman 1000 6d 900 63+6d 500 64 400 63+64 100 63 90 78+63 50 6c 40 78+6c 10 78 9 69+78 5 76 4 69+76 1 69;upper-roman 1000 4d 900 43+4d 500 44 400 43+44 100 43 90 58+43 50 4c 40 58+4c 10 58 9 49+58 5 56 4 49+56 1 49;armenian 9000 554 8000 553 7000 552 6000 551 5000 550 4000 54f 3000 54e 2000 54d 1000 54c 900 54b 800 54a 700 549 600 548 500 547 400 546 300 545 200 544 100 543 90 542 80 541 70 540 60 53f 50 53e 40 53d 30 53c 20 53b 10 53a 9 539 8 538 7 537 6 536 5 535 4 534 3 533 2 532 1 531;upper-armenian 9000 554 8000 553 7000 552 6000 551 5000 550 4000 54f 3000 54e 2000 54d 1000 54c 900 54b 800 54a 700 549 600 548 500 547 400 546 300 545 200 544 100 543 90 542 80 541 70 540 60 53f 50 53e 40 53d 30 53c 20 53b 10 53a 9 539 8 538 7 537 6 536 5 535 4 534 3 533 2 532 1 531;lower-armenian 9000 584 8000 583 7000 582 6000 581 5000 580 4000 57f 3000 57e 2000 57d 1000 57c 900 57b 800 57a 700 579 600 578 500 577 400 576 300 575 200 574 100 573 90 572 80 571 70 570 60 56f 50 56e 40 56d 30 56c 20 56b 10 56a 9 569 8 568 7 567 6 566 5 565 4 564 3 563 2 562 1 561;georgian 10000 10f5 9000 10f0 8000 10ef 7000 10f4 6000 10ee 5000 10ed 4000 10ec 3000 10eb 2000 10ea 1000 10e9 900 10e8 800 10e7 700 10e6 600 10e5 500 10e4 400 10f3 300 10e2 200 10e1 100 10e0 90 10df 80 10de 70 10dd 60 10f2 50 10dc 40 10db 30 10da 20 10d9 10 10d8 9 10d7 8 10f1 7 10d6 6 10d5 5 10d4 4 10d3 3 10d2 2 10d1 1 10d0;hebrew 400 5ea 300 5e9 200 5e8 100 5e7 90 5e6 80 5e4 70 5e2 60 5e1 50 5e0 40 5de 30 5dc 20 5db 19 5d9+5d8 18 5d9+5d7 17 5d9+5d6 16 5d8+5d6 15 5d8+5d5 10 5d9 9 5d8 8 5d7 7 5d6 6 5d5 5 5d4 4 5d3 3 5d2 2 5d1 1 5d0;";

fn hex_at(t: const u8[:], i: i64, e: i64) -> i64 { var v: i64 = 0; for k in i..e { v = v * 16 + css_hex(t[k] as i64); } return v; }
fn push_code(es: Es&, c: i64) {
    if c < 0x10000 { es.cnt_buf.push(c as! u16); return; }
    es.cnt_buf.push((0xD800 + ((c - 0x10000) >> 10)) as! u16);
    es.cnt_buf.push((0xDC00 + ((c - 0x10000) & 0x3FF)) as! u16);
}
// Where a name's entry in one of the lists is, past the name; -1 for none.
fn cnt_entry(es: const Es&, t: const u8[:], name: i64) -> i64 {
    var i: i64 = 0;
    while i < t.len {
        let e = css_word_end(t, i);
        if str_eq_ascii(es, name, t[i..e]) { return e + 1; }
        i = e;
        while i < t.len && t[i] != ';' { i += 1; }
        i += 1;
    }
    return -1;
}
// Digits es.ktmp[m..] of a number, the first the greatest.
fn cnt_digits(es: Es&, k0: i64, base: i64, letters: bool) {
    let m = es.ktmp.len;
    var k = k0;
    loop {
        if letters { k -= 1; }
        es.ktmp.push(k % base);
        k = k / base;
        if k <= 0 { break; }
    }
    var a = m; var b = es.ktmp.len - 1;
    while a < b { let x = es.ktmp[a]; let y = es.ktmp[b]; es.ktmp[a] = y; es.ktmp[b] = x; a += 1; b -= 1; }
}
fn cnt_decimal(es: Es&, k: i64, least: i64) {
    var v = k;
    if v < 0 { es.cnt_buf.push('-'); v = 0 - v; }
    let m = es.ktmp.len;
    cnt_digits(es, v, 10, false);
    for _i in es.ktmp.len - m..least { es.cnt_buf.push('0'); let _j = _i; }
    for i in m..es.ktmp.len { es.cnt_buf.push(('0' as i64 + es.ktmp[i]) as! u16); }
    es.ktmp.resize(m);
}
// Adds a counter's value to es.units, in a style (an atom, or the text of a
// symbols() function).
recursive fn cnt_write(es: Es&, k: i64, style: i64, depth: i64) {
    let u0 = es.cnt_buf.len;
    if style < 0 || depth > 4 { cnt_decimal(es, k, 0); return; }
    if style == W_NONE { return; }
    if style == W_DISC { push_code(es, 0x2022); return; }
    if style == W_CIRCLE { push_code(es, 0x25E6); return; }
    if style == W_SQUARE { push_code(es, 0x25AA); return; }
    if str_eq_ascii(es, style, "disclosure-closed") { push_code(es, 0x25B8); return; }
    if str_eq_ascii(es, style, "disclosure-open") { push_code(es, 0x25BE); return; }
    if str_eq_ascii(es, style, "decimal-leading-zero") { cnt_decimal(es, k, 2); return; }
    let own = es.cstyles.get(style);
    if own { cnt_custom(es, k, own, depth); return; }
    if has_word(es, style, "symbols(") { cnt_symbols(es, k, style, depth); return; }
    let t = COUNTER_RANGES;
    var e = cnt_entry(es, t, style);
    if e >= 0 {
        let a = css_word_end(t, e + 2);
        let b = css_word_end(t, a + 1);
        let first = hex_at(t, e + 2, a);
        var n: i64 = 0;
        for i in (a + 1)..b { n = n * 10 + (t[i] as i64) - '0'; }
        let letters = t[e] == 'a';
        if letters && k < 1 { cnt_decimal(es, k, 0); return; }
        var v = k;
        if v < 0 { es.cnt_buf.push('-'); v = 0 - v; }
        let m = es.ktmp.len;
        cnt_digits(es, v, n, letters);
        for i in m..es.ktmp.len { let d = es.ktmp[i]; push_code(es, first + d); }
        es.ktmp.resize(m);
        return;
    }
    let l = COUNTER_LISTS;
    e = cnt_entry(es, l, style);
    if e >= 0 {
        let sys = l[e];
        let m0 = es.ktmp.len;
        var i = e + 2;
        while i < l.len && l[i - 1] != ';' { let a = css_word_end(l, i); let d = hex_at(l, i, a); es.ktmp.push(d); i = a + 1; }
        let m = es.ktmp.len;
        let n = m - m0;
        if sys == 'f' { if k >= 1 && k <= n { let c = es.ktmp[m0 + k - 1]; push_code(es, c); } else { cnt_cjk(es, k); } es.ktmp.resize(m0); return; }
        if sys == 'a' && k < 1 { cnt_decimal(es, k, 0); es.ktmp.resize(m0); return; }
        var v = k;
        if v < 0 { es.cnt_buf.push('-'); v = 0 - v; }
        cnt_digits(es, v, n, sys == 'a');
        for j in m..es.ktmp.len { let c = es.ktmp[m0 + es.ktmp[j]]; push_code(es, c); }
        es.ktmp.resize(m0);
        return;
    }
    let s = COUNTER_SUMS;
    e = cnt_entry(es, s, style);
    if e < 0 { cnt_decimal(es, k, 0); return; }
    var most: i64 = 3999;
    if has_word(es, style, "menian") { most = 9999; }
    if has_word(es, style, "georg") { most = 19999; }
    if has_word(es, style, "hebrew") { most = 10999; }
    if k < 1 || k > most { es.cnt_buf.resize(u0); cnt_decimal(es, k, 0); return; }
    var v = k;
    if has_word(es, style, "hebrew") && v >= 1000 {
        cnt_write(es, v / 1000, style, depth + 1);
        push_code(es, 0x5F3);
        v = v % 1000;
        if v == 0 { return; }
    }
    var i = e;
    while i < s.len && s[i - 1] != ';' && v > 0 {
        let a = css_word_end(s, i);
        var w: i64 = 0;
        for j in i..a { w = w * 10 + (s[j] as i64) - '0'; }
        let b = css_word_end(s, a + 1);
        while v >= w {
            var q = a + 1;
            while q < b {
                var r = q;
                while r < b && s[r] != '+' { r += 1; }
                push_code(es, hex_at(s, q, r));
                q = r + 1;
            }
            v -= w;
        }
        i = b + 1;
    }
}
fn cnt_cjk(es: Es&, k: i64) {
    let t = COUNTER_LISTS;
    let e = cnt_entry(es, t, atom(es, "cjk-decimal"));
    var v = k;
    if v < 0 { es.cnt_buf.push('-'); v = 0 - v; }
    let m = es.ktmp.len;
    cnt_digits(es, v, 10, false);
    for i in m..es.ktmp.len { let at = e + 2 + es.ktmp[i] * 5; push_code(es, hex_at(t, at, at + 4)); }
    es.ktmp.resize(m);
}

// ---------------------------------------------------------- @counter-style
// The value of descriptor `name` in a rule's body es.units[lo..hi], as a
// range of es.units; lo < 0 when it isn't there.
fn cnt_descriptor(es: Es&, body: i64, name: const u8[:]) -> i64, i64 {
    let s = es.strs[body];
    var i = s.start;
    let end = s.start + s.len;
    while i < end {
        i = css_skip(es, i, end);
        var e = i;
        while e < end && es.units[e] as i64 != ':' && es.units[e] as i64 != ';' { e += 1; }
        var f = e;
        var q: i64 = 0;
        while f < end && (q != 0 || es.units[f] as i64 != ';') {
            let c = es.units[f] as i64;
            if q == 0 && (c == '"' || c == '\'') { q = c; } else if q != 0 && c == q { q = 0; }
            else if c == '\\' { f += 1; }
            f += 1;
        }
        f = min(f, end);
        var z = e;
        while z > i && is_css_space(es.units[z - 1] as i64) { z -= 1; }
        if z - i == name.len {
            var same = true;
            for c, k in name { if ascii_lower(es.units[i + k] as i64) != c as i64 { same = false; } }
            if same && e < f { return css_skip(es, e + 1, f), f; }
        }
        i = f + 1;
    }
    return -1, -1;
}
fn cnt_tokens(es: Es&, body: i64, name: const u8[:]) -> i64 {
    let m = es.vt.len;
    let lo, hi = cnt_descriptor(es, body, name);
    if lo >= 0 { css_tokens(es, lo, hi); }
    return m;
}
// Adds a symbol: a string or a name.
fn cnt_symbol(es: Es&, t: VTok) {
    if t.t == VT_STR { let s = es.strs[t.s]; for i in s.len { es.cnt_buf.push(es.units[s.start + i]); } return; }
    if t.t == VT_IDENT { for i in t.lo..t.hi { es.cnt_buf.push(es.units[i]); } }
}
fn cnt_units(es: const Es&, lo: i64, hi: i64) -> i64 {
    var k: i64 = 0;
    for i in lo..hi { let c = es.cnt_buf[i] as i64; if c < 0xDC00 || c > 0xDFFF { k += 1; } }
    return k;
}
// A value in the style a rule with this body makes.
recursive fn cnt_custom(es: Es&, k: i64, body: i64, depth: i64) {
    var sys = W_NONE;
    var first: i64 = 1;
    var base: i64 = -1;
    let m = cnt_tokens(es, body, "system");
    if es.vt.len > m && es.vt[m].t == VT_IDENT {
        sys = es.vt[m].s;
        if es.vt.len > m + 1 { let t = es.vt[m + 1]; if t.t == VT_NUM { first = t.a as! i64; } else if t.t == VT_IDENT { base = atom_units(es, es.units[t.lo..t.hi]); } }
    }
    es.vt.resize(m);
    if str_eq_ascii(es, sys, "extends") { cnt_write(es, k, base, depth + 1); return; }
    var fall: i64 = -1;
    let f0 = cnt_tokens(es, body, "fallback");
    if es.vt.len > f0 { let t = es.vt[f0]; fall = atom_units(es, es.units[t.lo..t.hi]); }
    es.vt.resize(f0);
    let cyclic = str_eq_ascii(es, sys, "cyclic"); let numeric = str_eq_ascii(es, sys, "numeric"); let alpha = str_eq_ascii(es, sys, "alphabetic");
    let adds = str_eq_ascii(es, sys, "additive"); let fixed = str_eq_ascii(es, sys, "fixed");
    let symbolic = !cyclic && !numeric && !alpha && !adds && !fixed;
    // the range
    var ok = true;
    let r0_ = cnt_tokens(es, body, "range");
    if es.vt.len > r0_ && !(es.vt[r0_].t == VT_IDENT && es.vt[r0_].s == W_AUTO) {
        ok = false;
        var i = r0_;
        while i + 1 < es.vt.len {
            let a = es.vt[i]; let b = es.vt[i + 1];
            if (a.t != VT_NUM || a.a <= k as f64) && (b.t != VT_NUM || b.a >= k as f64) { ok = true; }
            i += 3;
        }
    } else if (alpha || symbolic) && k < 1 { ok = false; }
    else if adds && k < 0 { ok = false; }
    es.vt.resize(r0_);
    let u0 = es.cnt_buf.len;
    var v = k;
    let signed = v < 0 && (numeric || alpha || symbolic || adds);
    if signed { v = 0 - v; }
    if adds {
        let s0 = cnt_tokens(es, body, "additive-symbols");
        var i = s0;
        var left = v;
        while i + 1 < es.vt.len {
            var a = es.vt[i]; var b = es.vt[i + 1];
            if a.t != VT_NUM && !(a.t == VT_FUNC && css_is_math(es, a.s)) { let x = a; a = b; b = x; }
            let w = max(0.0, css_calc_tok(es, a, 16.0, 0.0)) as! i64;
            if w == 0 { if v == 0 { cnt_symbol(es, b); } }
            else { while left >= w && es.cnt_buf.len - u0 < 120 { cnt_symbol(es, b); left -= w; } }
            i += 3;
        }
        if left != 0 || es.cnt_buf.len == u0 { ok = false; }
        es.vt.resize(s0);
    } else {
        let s0 = cnt_tokens(es, body, "symbols");
        let n = es.vt.len - s0;
        if n == 0 { ok = false; }
        else if cyclic { let j = ((k - 1) % n + n) % n; let t = es.vt[s0 + j]; cnt_symbol(es, t); }
        else if fixed { if k >= first && k < first + n { let t = es.vt[s0 + k - first]; cnt_symbol(es, t); } else { ok = false; } }
        else if symbolic { if v >= 1 { let t = es.vt[s0 + (v - 1) % n]; for _j in (v + n - 1) / n { cnt_symbol(es, t); let _z = _j; if es.cnt_buf.len - u0 > 120 { ok = false; break; } } } }
        else if v >= 1 || numeric {
            if n < 2 { ok = false; }
            else {
                let q = es.ktmp.len;
                cnt_digits(es, v, n, alpha);
                for j in q..es.ktmp.len { let t = es.vt[s0 + es.ktmp[j]]; cnt_symbol(es, t); }
                es.ktmp.resize(q);
            }
        }
        es.vt.resize(s0);
    }
    if !ok { es.cnt_buf.resize(u0); cnt_write(es, k, fall, depth + 1); return; }
    // padding and the sign go before it
    let p0 = cnt_tokens(es, body, "pad");
    let g0 = cnt_tokens(es, body, "negative");
    let u1 = es.cnt_buf.len;
    if signed { if es.vt.len > g0 { let t = es.vt[g0]; cnt_symbol(es, t); } else { es.cnt_buf.push('-'); } }
    if g0 > p0 + 1 {
        var a = es.vt[p0]; var b = es.vt[p0 + 1];
        if a.t != VT_NUM { let x = a; a = b; b = x; }
        var need = (a.a as! i64) - cnt_units(es, u0, u1);
        if signed { need -= cnt_units(es, u1, es.cnt_buf.len); }
        while need > 0 { let z = es.cnt_buf.len; cnt_symbol(es, b); let w = cnt_units(es, z, es.cnt_buf.len); if w == 0 { break; } need -= w; }
    }
    if es.cnt_buf.len > u1 {
        for i in u0..u1 { let c = es.cnt_buf[i]; es.cnt_buf.push(c); }
        let n = es.cnt_buf.len - u1;
        for i in n { let c = es.cnt_buf[u1 + i]; es.cnt_buf[u0 + i] = c; }
        es.cnt_buf.resize(u0 + n);
    }
    if signed && es.vt.len > g0 + 1 { let t = es.vt[g0 + 1]; cnt_symbol(es, t); }
    es.vt.resize(p0);
}
// symbols(system? "a" "b"...)
fn cnt_symbols(es: Es&, k: i64, text: i64, depth: i64) {
    let s = es.strs[text];
    let m = es.vt.len;
    css_tokens(es, s.start, s.start + s.len);
    if es.vt.len == m { return; }
    let f = es.vt[m];
    es.vt.resize(m);
    let hit = es.cstyles.get(text);
    if hit { return; }
    // as the body of a rule
    css_tokens(es, f.lo, f.hi);
    let u0 = es.units.len;
    units_ascii(es, "system:");
    var any = false;
    for i in m..es.vt.len { let t = es.vt[i]; if t.t == VT_IDENT { any = true; units_add(es, t.s); } }
    if !any { units_ascii(es, "symbolic"); }
    units_ascii(es, ";symbols:");
    for i in m..es.vt.len { let t = es.vt[i]; if t.t == VT_STR { es.units.push(' '); for j in t.lo..t.hi { es.units.push(es.units[j]); } } }
    es.vt.resize(m);
    let body = str_from_tail(es, u0);
    es.cstyles.insert(text, body);
    cnt_custom(es, k, body, depth);
}
// Resolve `system: extends <base>` chain to the ultimate base style atom.
fn cnt_extends_base(es: Es&, style0: i64) -> i64 {
    var cur = style0;
    for _step in 16 {
        let b = dict_or(es.cstyles, cur, -1);
        if b < 0 { return cur; }
        let m = cnt_tokens(es, b, "system");
        var next: i64 = -1;
        if es.vt.len > m + 1 && es.vt[m].t == VT_IDENT && str_eq_ascii(es, es.vt[m].s, "extends") && es.vt[m + 1].t == VT_IDENT {
            let t = es.vt[m + 1];
            next = cnt_style_name(es, t);
        }
        es.vt.resize(m);
        if next < 0 || next == cur { return cur; }
        cur = next;
    }
    return cur;
}
// The text before or after a marker's number.
fn cnt_affix(es: Es&, style0: i64, name: const u8[:]) -> bool {
    var cur = style0;
    for _step in 16 {
        let b = dict_or(es.cstyles, cur, -1);
        if b < 0 { return false; }
        let m = cnt_tokens(es, b, name);
        let any = es.vt.len > m;
        if any { let t = es.vt[m]; cnt_symbol(es, t); es.vt.resize(m); return true; }
        es.vt.resize(m);
        let sm = cnt_tokens(es, b, "system");
        var next: i64 = -1;
        if es.vt.len > sm + 1 && es.vt[sm].t == VT_IDENT && str_eq_ascii(es, es.vt[sm].s, "extends") && es.vt[sm + 1].t == VT_IDENT {
            let t = es.vt[sm + 1];
            next = cnt_style_name(es, t);
        }
        es.vt.resize(sm);
        if next < 0 || next == cur { return false; }
        cur = next;
    }
    return false;
}
// The text of a counter function's tokens.
fn cnt_text(es: Es&, t: VTok) -> i64 {
    let many = str_eq_ascii(es, t.s, "counters");
    let m = es.vt.len;
    css_tokens(es, t.lo, t.hi);
    var name: i64 = -1;
    var sep: i64 = -1;
    var style: i64 = -1;
    var part: i64 = 0;
    for i in m..es.vt.len {
        let q = es.vt[i];
        if q.t == VT_CHAR && q.s == ',' { part += 1; continue; }
        if part == 0 && q.t == VT_IDENT { name = cnt_name(es, q); }
        else if part == 1 && many { if q.t == VT_STR { sep = q.s; } }
        else if q.t == VT_IDENT { style = cnt_style_name(es, q); }
        else if q.t == VT_FUNC { style = func_text(es, q); }
    }
    es.vt.resize(m);
    es.cnt_buf.clear();
    if name < 0 { return cnt_done_text(es); }
    let at = cnt_find(es, name, 0);
    if at < 0 { cnt_write(es, 0, style, 0); return cnt_done_text(es); }
    if !many { let k = es.cnts[at].n; cnt_write(es, k, style, 0); return cnt_done_text(es); }
    var any = false;
    for i in at + 1 {
        if es.cnts[i].name != name { continue; }
        if any && sep >= 0 { let q = es.strs[sep]; for j in q.len { es.cnt_buf.push(es.units[q.start + j]); } }
        any = true;
        let k = es.cnts[i].n;
        cnt_write(es, k, style, 0);
    }
    return cnt_done_text(es);
}
fn cnt_done_text(es: Es&) -> i64 {
    let u0 = es.units.len;
    for c in es.cnt_buf { es.units.push(c); }
    return str_from_tail(es, u0);
}
// A style's name: case matters, unless it's one of the browser's.
fn cnt_style_name(es: Es&, t: VTok) -> i64 {
    let a = atom_units(es, es.units[t.lo..t.hi]);
    if a == t.s { return a; }
    let own = es.cstyles.get(a);
    if own { return a; }
    let x = COUNTER_RANGES; let y = COUNTER_LISTS; let z = COUNTER_SUMS;
    if cnt_entry(es, x, t.s) >= 0 || cnt_entry(es, y, t.s) >= 0 || cnt_entry(es, z, t.s) >= 0 { return t.s; }
    if t.s == W_DISC || t.s == W_CIRCLE || t.s == W_SQUARE || t.s == W_NONE || str_eq_ascii(es, t.s, "decimal") { return t.s; }
    return a;
}
// A function's text, name and all.
fn func_text(es: Es&, t: VTok) -> i64 {
    let u0 = es.units.len;
    let nm = es.strs[t.s];
    for i in nm.len { es.units.push(es.units[nm.start + i]); }
    es.units.push('(');
    for i in t.lo..t.hi { es.units.push(es.units[i]); }
    es.units.push(')');
    return str_from_tail(es, u0);
}
// A list item's mark as text, -1 for none. es.mark_kind: 1 a disc, 2 a circle,
// 3 a square, 0 the text.
fn cnt_marker(es: Es&, st: i64) -> i64 {
    es.mark_kind = 0;
    let v = sv(es, st, X_LIST_STYLE_TYPE);
    if v.k == CV_KW && v.s == W_NONE { return -1; }
    if v.k == CV_STR {
        let s = es.strs[v.s];
        let m = es.vt.len;
        css_tokens(es, s.start, s.start + s.len);
        if es.vt.len == m { return -1; }
        let t = es.vt[m];
        es.vt.resize(m);
        if t.t == VT_STR { return t.s; }
    }
    if v.k != CV_KW && v.k != CV_STR { return -1; }
    let own = es.cstyles.get(v.s);
    if !own {
        if v.s == W_DISC { es.mark_kind = 1; }
        if v.s == W_CIRCLE { es.mark_kind = 2; }
        if v.s == W_SQUARE { es.mark_kind = 3; }
        if v.k == CV_KW && str_eq_ascii(es, v.s, "disclosure-closed") { es.mark_kind = 4; }
        if v.k == CV_KW && str_eq_ascii(es, v.s, "disclosure-open") { es.mark_kind = 5; }
    }
    let li = cnt_list_item(es);
    let at = cnt_find(es, li, 0);
    var k: i64 = 0;
    if at >= 0 { k = es.cnts[at].n; }
    es.cnt_buf.clear();
    cnt_affix(es, v.s, "prefix");
    cnt_write(es, k, v.s, 0);
    if !cnt_affix(es, v.s, "suffix") {
        let base = cnt_extends_base(es, v.s);
        let space_base = base == W_DISC || base == W_CIRCLE || base == W_SQUARE || str_eq_ascii(es, base, "disclosure-closed") || str_eq_ascii(es, base, "disclosure-open");
        let cjk = has_word(es, base, "cjk-") || has_word(es, base, "hiragana") || has_word(es, base, "katakana") || has_word(es, base, "japanese") || has_word(es, base, "chinese");
        if es.mark_kind > 0 || space_base || has_word(es, base, "disclosure") || v.k == CV_STR { es.cnt_buf.push(' '); }
        else if cjk { push_code(es, 0x3001); }
        else { es.cnt_buf.push('.'); es.cnt_buf.push(' '); }
    }
    return cnt_done_text(es);
}
