// CSS selectors: parsed once per distinct string into es.sel, then matched
// against the DOM.
//   list:    [count, complex...]
//   complex: [specificity, pseudo-element atom or -1, ncompounds, (comb, simples, nsimples)...]
//            compounds run right to left; comb links a compound to the one on
//            its left (0 none, or ' ' '>' '+' '~').
//   simple:  [kind, a, b, c, d]
import ks_dom;

const SK_TAG: i64 = 1;
const SK_ID: i64 = 2;
const SK_CLASS: i64 = 3;
const SK_ATTR: i64 = 4;
const SK_UNIV: i64 = 5;
const SK_PSEUDO: i64 = 6;
const SK_NOT: i64 = 7;
const SK_IS: i64 = 8;
const SK_HAS: i64 = 9;
const SK_NTH: i64 = 10;
const SK_HOST: i64 = 11;

const PS_ROOT: i64 = 1; const PS_EMPTY: i64 = 2; const PS_CHECKED: i64 = 3; const PS_DISABLED: i64 = 4;
const PS_ENABLED: i64 = 5; const PS_FOCUS: i64 = 6; const PS_FOCUS_WITHIN: i64 = 7; const PS_HOVER: i64 = 8;
const PS_ACTIVE: i64 = 9; const PS_LINK: i64 = 10; const PS_NEVER: i64 = 11; const PS_REQUIRED: i64 = 12;
const PS_OPTIONAL: i64 = 13; const PS_READ_ONLY: i64 = 14; const PS_READ_WRITE: i64 = 15; const PS_PLACEHOLDER: i64 = 16;
const PS_SCOPE: i64 = 17; const PS_INDETERMINATE: i64 = 18; const PS_ALWAYS: i64 = 19; const PS_OPEN: i64 = 20;
const PS_VALID: i64 = 21; const PS_INVALID: i64 = 22;

struct SelP { pos: i64, end: i64, err: bool = false }

fn sp_unit(es: const Es&, sp: const SelP&, off: i64) -> i64 {
    if sp.pos + off >= sp.end { return -1; }
    return es.units[sp.pos + off];
}
fn sp_ws(es: const Es&, sp: SelP&) -> bool {
    let st = sp.pos;
    loop {
        let c = sp_unit(es, sp, 0);
        if c == '/' && sp_unit(es, sp, 1) == '*' {
            sp.pos += 2;
            while sp.pos < sp.end && !(sp_unit(es, sp, 0) == '*' && sp_unit(es, sp, 1) == '/') { sp.pos += 1; }
            sp.pos = min(sp.pos + 2, sp.end);
            continue;
        }
        if c == 32 || c == 9 || c == 10 || c == 13 || c == 12 { sp.pos += 1; continue; }
        break;
    }
    return sp.pos > st;
}
fn is_css_ident_start(c: i64) -> bool { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_' || c >= 0x80 || c == '\\'; }
fn is_css_ident(c: i64) -> bool { return is_css_ident_start(c) || (c >= '0' && c <= '9') || c == '-'; }
fn css_hex(c: i64) -> i64 {
    if c >= '0' && c <= '9' { return c - '0'; }
    if c >= 'a' && c <= 'f' { return c - 'a' + 10; }
    if c >= 'A' && c <= 'F' { return c - 'A' + 10; }
    return -1;
}
// Consume a CSS escape after the backslash; appends to out.
fn sp_escape(es: const Es&, sp: SelP&, out: u16[>..]&) {
    var v = 0;
    var n = 0;
    while n < 6 && css_hex(sp_unit(es, sp, 0)) >= 0 {
        v = v * 16 + css_hex(sp_unit(es, sp, 0));
        sp.pos += 1;
        n += 1;
    }
    if n > 0 {
        let c = sp_unit(es, sp, 0);
        if c == 32 || c == 9 || c == 10 { sp.pos += 1; }
        if v == 0 || v > 0x10FFFF { v = 0xFFFD; }
        push_cp(out, v);
        return;
    }
    let c = sp_unit(es, sp, 0);
    if c >= 0 { out.push(c as u16); sp.pos += 1; }
}
// Identifier as an atom, or -1.
fn sp_ident(es: Es&, sp: SelP&, lower: bool) -> i64 {
    var b: u16[>..] = [];
    let c0 = sp_unit(es, sp, 0);
    if c0 == '-' {
        let c1 = sp_unit(es, sp, 1);
        if !is_css_ident_start(c1) && c1 != '-' { return -1; }
    } else if !is_css_ident_start(c0) { return -1; }
    sp_ident_rest(es, sp, b, lower);
    return atom_units(es, b[..]);
}
fn sp_ident_rest(es: const Es&, sp: SelP&, b: u16[>..]&, lower: bool) {
    loop {
        let c = sp_unit(es, sp, 0);
        if c < 0 || !is_css_ident(c) { break; }
        sp.pos += 1;
        if c == '\\' { sp_escape(es, sp, b); continue; }
        if lower && c >= 'A' && c <= 'Z' { b.push((c + 32) as u16); } else { b.push(c as u16); }
    }
}
fn sp_string(es: Es&, sp: SelP&) -> i64 {
    var b: u16[>..] = [];
    let q = sp_unit(es, sp, 0);
    sp.pos += 1;
    loop {
        let c = sp_unit(es, sp, 0);
        if c < 0 { break; }
        sp.pos += 1;
        if c == q { break; }
        if c == '\\' {
            if sp_unit(es, sp, 0) == '\n' { sp.pos += 1; continue; }
            sp_escape(es, sp, b);
            continue;
        }
        b.push(c as u16);
    }
    return atom_units(es, b[..]);
}

// Push a simple selector tuple on es.ktmp.
fn sp_simple(es: Es&, kind: i64, a: i64, b: i64, c: i64, d: i64) {
    es.ktmp.push(kind); es.ktmp.push(a); es.ktmp.push(b); es.ktmp.push(c); es.ktmp.push(d);
}
fn sp_nth(es: Es&, sp: SelP&, kind: i64) {
    // an+b | odd | even
    sp_ws(es, sp);
    var a = 0;
    var b = 0;
    let c = sp_unit(es, sp, 0);
    if c == 'o' || c == 'O' { a = 2; b = 1; sp.pos += 3; }
    else if c == 'e' || c == 'E' { a = 2; b = 0; sp.pos += 4; }
    else {
        var sign = 1;
        if c == '+' { sp.pos += 1; } else if c == '-' { sign = -1; sp.pos += 1; }
        var v = 0;
        var any = false;
        while sp_unit(es, sp, 0) >= '0' && sp_unit(es, sp, 0) <= '9' { v = v * 10 + sp_unit(es, sp, 0) - '0'; any = true; sp.pos += 1; }
        let n = sp_unit(es, sp, 0);
        if n == 'n' || n == 'N' {
            sp.pos += 1;
            a = sign * v;
            if !any { a = sign; }
            sp_ws(es, sp);
            let s = sp_unit(es, sp, 0);
            if s == '+' || s == '-' {
                sp.pos += 1;
                sp_ws(es, sp);
                var w = 0;
                while sp_unit(es, sp, 0) >= '0' && sp_unit(es, sp, 0) <= '9' { w = w * 10 + sp_unit(es, sp, 0) - '0'; sp.pos += 1; }
                b = w;
                if s == '-' { b = -w; }
            }
        } else if any { b = sign * v; }
        else { sp.err = true; }
    }
    sp_ws(es, sp);
    if sp_unit(es, sp, 0) == ')' { sp.pos += 1; } else { sp.err = true; }
    sp_simple(es, SK_NTH, a, b, kind, -1);
}
// Skip to the matching ')', having consumed '('.
fn sp_skip_paren(es: const Es&, sp: SelP&) {
    var d = 1;
    while sp.pos < sp.end && d > 0 {
        let c = sp_unit(es, sp, 0);
        if c == '(' { d += 1; } else if c == ')' { d -= 1; }
        sp.pos += 1;
    }
}

fn pseudo_id(es: const Es&, n: i64) -> i64 {
    if str_eq_ascii(es, n, "root") { return PS_ROOT; }
    if str_eq_ascii(es, n, "empty") { return PS_EMPTY; }
    if str_eq_ascii(es, n, "checked") { return PS_CHECKED; }
    if str_eq_ascii(es, n, "disabled") { return PS_DISABLED; }
    if str_eq_ascii(es, n, "enabled") { return PS_ENABLED; }
    if str_eq_ascii(es, n, "focus") || str_eq_ascii(es, n, "focus-visible") { return PS_FOCUS; }
    if str_eq_ascii(es, n, "focus-within") { return PS_FOCUS_WITHIN; }
    if str_eq_ascii(es, n, "hover") { return PS_HOVER; }
    if str_eq_ascii(es, n, "active") { return PS_ACTIVE; }
    if str_eq_ascii(es, n, "link") || str_eq_ascii(es, n, "any-link") { return PS_LINK; }
    if str_eq_ascii(es, n, "required") { return PS_REQUIRED; }
    if str_eq_ascii(es, n, "optional") { return PS_OPTIONAL; }
    if str_eq_ascii(es, n, "read-only") { return PS_READ_ONLY; }
    if str_eq_ascii(es, n, "read-write") { return PS_READ_WRITE; }
    if str_eq_ascii(es, n, "placeholder-shown") { return PS_PLACEHOLDER; }
    if str_eq_ascii(es, n, "scope") { return PS_SCOPE; }
    if str_eq_ascii(es, n, "indeterminate") { return PS_INDETERMINATE; }
    if str_eq_ascii(es, n, "defined") { return PS_ALWAYS; }
    if str_eq_ascii(es, n, "open") || str_eq_ascii(es, n, "popover-open") || str_eq_ascii(es, n, "modal") { return PS_OPEN; }
    if str_eq_ascii(es, n, "valid") || str_eq_ascii(es, n, "user-valid") { return PS_VALID; }
    if str_eq_ascii(es, n, "invalid") || str_eq_ascii(es, n, "user-invalid") { return PS_INVALID; }
    if str_eq_ascii(es, n, "visited") || str_eq_ascii(es, n, "target") || str_eq_ascii(es, n, "fullscreen") || str_eq_ascii(es, n, "default")
        || str_eq_ascii(es, n, "autofill") || str_eq_ascii(es, n, "in-range") || str_eq_ascii(es, n, "out-of-range") || str_eq_ascii(es, n, "playing") || str_eq_ascii(es, n, "paused") { return PS_NEVER; }
    if str_eq_ascii(es, n, "target-within") || str_eq_ascii(es, n, "picture-in-picture") || str_eq_ascii(es, n, "state") { return PS_NEVER; }
    return -1;
}
fn is_pseudo_el(es: const Es&, n: i64) -> bool {
    return str_eq_ascii(es, n, "before") || str_eq_ascii(es, n, "after") || str_eq_ascii(es, n, "first-line") || str_eq_ascii(es, n, "first-letter");
}

// Parse a comma list into es.sel. `nested` stops at ')' and consumes it;
// `relative` allows a leading combinator (inside :has). Returns the offset.
recursive fn sel_parse_list(es: Es&, sp: SelP&, nested: bool, relative: bool) -> i64 {
    let lmark = es.ktmp.len;          // complex offsets collected here
    loop {
        let c = sel_parse_complex(es, sp, nested, relative);
        if sp.err { es.ktmp.resize(lmark); return -1; }
        es.ktmp.push(c);
        sp_ws(es, sp);
        let u = sp_unit(es, sp, 0);
        if u == ',' { sp.pos += 1; continue; }
        if nested && u == ')' { sp.pos += 1; break; }
        if !nested && u < 0 { break; }
        sp.err = true;
        es.ktmp.resize(lmark);
        return -1;
    }
    let off = es.sel.len;
    let n = es.ktmp.len - lmark;
    es.sel.push(n);
    for i in n { es.sel.push(es.ktmp[lmark + i]); }
    es.ktmp.resize(lmark);
    return off;
}

recursive fn sel_parse_complex(es: Es&, sp: SelP&, nested: bool, relative: bool) -> i64 {
    let cmark = es.ktmp.len;          // (comb-to-left, simples, nsimples) left to right
    var spec = 0;
    var pe: i64 = -1;
    sp_ws(es, sp);
    var comb: i64 = 0;
    if relative {
        comb = ' ';
        let u = sp_unit(es, sp, 0);
        if u == '>' || u == '+' || u == '~' { comb = u; sp.pos += 1; sp_ws(es, sp); }
    }
    loop {
        // one compound
        let smark = es.ktmp.len;
        loop {
            let u = sp_unit(es, sp, 0);
            if u < 0 { break; }
            if u == '*' {
                sp.pos += 1;
                if sp_unit(es, sp, 0) == '|' { sp.pos += 1; continue; }
                sp_simple(es, SK_UNIV, 0, 0, 0, 0);
            }
            else if u == '#' {
                sp.pos += 1;
                var b: u16[>..] = [];
                sp_ident_rest(es, sp, b, false);
                if b.len == 0 { sp.err = true; return -1; }
                let id = atom_units(es, b[..]);
                sp_simple(es, SK_ID, id, 0, 0, 0);
                spec += 1000000;
            }
            else if u == '.' {
                sp.pos += 1;
                let id = sp_ident(es, sp, false);
                if id < 0 { sp.err = true; return -1; }
                sp_simple(es, SK_CLASS, id, 0, 0, 0);
                spec += 1000;
            }
            else if u == '[' {
                sp.pos += 1;
                sp_ws(es, sp);
                let nm = sp_ident(es, sp, true);
                if nm < 0 { sp.err = true; return -1; }
                sp_ws(es, sp);
                var op = sp_unit(es, sp, 0);
                var val: i64 = A_EMPTY;
                var ci = 0;
                if op == ']' { sp.pos += 1; op = 0; }
                else {
                    if op != '=' {
                        if sp_unit(es, sp, 1) != '=' || !(op == '~' || op == '|' || op == '^' || op == '$' || op == '*') { sp.err = true; return -1; }
                        sp.pos += 1;
                    }
                    sp.pos += 1;
                    sp_ws(es, sp);
                    let q = sp_unit(es, sp, 0);
                    if q == '"' || q == '\'' { val = sp_string(es, sp); }
                    else {
                        val = sp_ident(es, sp, false);
                        if val < 0 { sp.err = true; return -1; }
                    }
                    sp_ws(es, sp);
                    let fl = sp_unit(es, sp, 0);
                    if fl == 'i' || fl == 'I' { ci = 1; sp.pos += 1; sp_ws(es, sp); }
                    else if fl == 's' || fl == 'S' { sp.pos += 1; sp_ws(es, sp); }
                    if sp_unit(es, sp, 0) != ']' { sp.err = true; return -1; }
                    sp.pos += 1;
                }
                sp_simple(es, SK_ATTR, nm, op, val, ci);
                spec += 1000;
            }
            else if u == ':' {
                sp.pos += 1;
                let dbl = sp_unit(es, sp, 0) == ':';
                if dbl { sp.pos += 1; }
                let nm = sp_ident(es, sp, true);
                if nm < 0 { sp.err = true; return -1; }
                let func = sp_unit(es, sp, 0) == '(';
                if func { sp.pos += 1; }
                if dbl || (!func && is_pseudo_el(es, nm)) {
                    if func { sp_skip_paren(es, sp); }
                    pe = nm;
                    spec += 1;
                }
                else if func {
                    let before = es.sel.len;
                    if str_eq_ascii(es, nm, "not") {
                        let l = sel_parse_list(es, sp, true, false);
                        if sp.err { return -1; }
                        sp_simple(es, SK_NOT, l, 0, 0, 0);
                        spec += sel_max_spec(es, l);
                    } else if str_eq_ascii(es, nm, "is") || str_eq_ascii(es, nm, "where") || str_eq_ascii(es, nm, "matches") || str_eq_ascii(es, nm, "-webkit-any") {
                        let l = sel_parse_list(es, sp, true, false);
                        if sp.err { return -1; }
                        sp_simple(es, SK_IS, l, 0, 0, 0);
                        if !str_eq_ascii(es, nm, "where") { spec += sel_max_spec(es, l); }
                    } else if str_eq_ascii(es, nm, "has") {
                        let l = sel_parse_list(es, sp, true, true);
                        if sp.err { return -1; }
                        sp_simple(es, SK_HAS, l, 0, 0, 0);
                        spec += sel_max_spec(es, l);
                    } else if str_eq_ascii(es, nm, "host") {
                        let l = sel_parse_list(es, sp, true, false);
                        if sp.err { return -1; }
                        sp_simple(es, SK_HOST, l, 0, 0, 0);
                        spec += 1000;
                    } else if str_eq_ascii(es, nm, "nth-child") { sp_nth(es, sp, 0); spec += 1000; }
                    else if str_eq_ascii(es, nm, "nth-last-child") { sp_nth(es, sp, 1); spec += 1000; }
                    else if str_eq_ascii(es, nm, "nth-of-type") { sp_nth(es, sp, 2); spec += 1000; }
                    else if str_eq_ascii(es, nm, "nth-last-of-type") { sp_nth(es, sp, 3); spec += 1000; }
                    else if str_eq_ascii(es, nm, "lang") || str_eq_ascii(es, nm, "dir") || str_eq_ascii(es, nm, "state") || str_eq_ascii(es, nm, "host-context") {
                        sp_skip_paren(es, sp);
                        sp_simple(es, SK_PSEUDO, PS_NEVER, 0, 0, 0);
                    } else { sp.err = true; return -1; }
                    let _b = before;
                    if sp.err { return -1; }
                }
                else if str_eq_ascii(es, nm, "first-child") { sp_simple(es, SK_NTH, 0, 1, 0, -1); spec += 1000; }
                else if str_eq_ascii(es, nm, "last-child") { sp_simple(es, SK_NTH, 0, 1, 1, -1); spec += 1000; }
                else if str_eq_ascii(es, nm, "only-child") { sp_simple(es, SK_NTH, 0, 1, 0, -1); sp_simple(es, SK_NTH, 0, 1, 1, -1); spec += 1000; }
                else if str_eq_ascii(es, nm, "first-of-type") { sp_simple(es, SK_NTH, 0, 1, 2, -1); spec += 1000; }
                else if str_eq_ascii(es, nm, "last-of-type") { sp_simple(es, SK_NTH, 0, 1, 3, -1); spec += 1000; }
                else if str_eq_ascii(es, nm, "only-of-type") { sp_simple(es, SK_NTH, 0, 1, 2, -1); sp_simple(es, SK_NTH, 0, 1, 3, -1); spec += 1000; }
                else if str_eq_ascii(es, nm, "host") { sp_simple(es, SK_HOST, -1, 0, 0, 0); spec += 1000; }
                else {
                    let pid = pseudo_id(es, nm);
                    if pid < 0 { sp.err = true; return -1; }
                    sp_simple(es, SK_PSEUDO, pid, 0, 0, 0);
                    spec += 1000;
                }
            }
            else if is_css_ident_start(u) || u == '-' || u == '|' {
                if u == '|' { sp.pos += 1; continue; }
                let save = sp.pos;
                let lo = sp_ident(es, sp, true);
                if lo < 0 { sp.err = true; return -1; }
                if sp_unit(es, sp, 0) == '|' && sp_unit(es, sp, 1) != '=' { sp.pos += 1; continue; }
                sp.pos = save;
                let orig = sp_ident(es, sp, false);
                sp_simple(es, SK_TAG, lo, orig, 0, 0);
                spec += 1;
            }
            else { break; }
        }
        let ns = (es.ktmp.len - smark) / 5;
        if ns == 0 && pe < 0 { sp.err = true; return -1; }
        let soff = es.sel.len;
        for i in ns * 5 { es.sel.push(es.ktmp[smark + i]); }
        es.ktmp.resize(smark);
        es.ktmp.push(comb); es.ktmp.push(soff); es.ktmp.push(ns);
        // combinator
        let ws = sp_ws(es, sp);
        let u = sp_unit(es, sp, 0);
        if u < 0 || u == ',' || (nested && u == ')') { break; }
        if u == '>' || u == '+' || u == '~' { comb = u; sp.pos += 1; sp_ws(es, sp); }
        else if ws { comb = ' '; }
        else { sp.err = true; return -1; }
        if pe >= 0 { sp.err = true; return -1; }
    }
    let n = (es.ktmp.len - cmark) / 3;
    let off = es.sel.len;
    es.sel.push(spec);
    es.sel.push(pe);
    es.sel.push(n);
    var i = n - 1;
    while i >= 0 {
        es.sel.push(es.ktmp[cmark + i * 3]);
        es.sel.push(es.ktmp[cmark + i * 3 + 1]);
        es.sel.push(es.ktmp[cmark + i * 3 + 2]);
        i -= 1;
    }
    es.ktmp.resize(cmark);
    return off;
}
fn sel_max_spec(es: const Es&, l: i64) -> i64 {
    var m = 0;
    for i in es.sel[l] { m = max(m, es.sel[es.sel[l + 1 + i]]); }
    return m;
}

// Compile the selector string; -1 when it is invalid.
fn sel_compile(es: Es&, str: i64) -> i64 {
    let key = intern(es, str);
    let hit = es.sel_cache.get(key);
    if hit { return hit; }
    let s = es.strs[key];
    var sp = SelP { pos: s.start, end: s.start + s.len };
    let mark = es.ktmp.len;
    var l = sel_parse_list(es, sp, false, false);
    es.ktmp.resize(mark);
    if sp.err { l = -1; }
    es.sel_cache.insert(key, l);
    return l;
}

// ---------------------------------------------------------------------------
// Matching

fn fold_unit(c: i64, ci: bool) -> i64 { if ci && c >= 'A' && c <= 'Z' { return c + 32; } return c; }
fn units_at(es: const Es&, a: i64, off: i64, b: i64, ci: bool) -> bool {
    let sa = es.strs[a];
    let sb = es.strs[b];
    if off < 0 || off + sb.len > sa.len { return false; }
    for j in sb.len { if fold_unit(es.units[sa.start + off + j], ci) != fold_unit(es.units[sb.start + j], ci) { return false; } }
    return true;
}
// Does the whitespace-separated list `a` contain the word `b`?
fn has_word(es: const Es&, a: i64, b: i64, ci: bool) -> bool {
    let sa = es.strs[a];
    let n = es.strs[b].len;
    if n == 0 { return false; }
    var i = 0;
    while i < sa.len {
        while i < sa.len && is_css_space(es.units[sa.start + i]) { i += 1; }
        let st = i;
        while i < sa.len && !is_css_space(es.units[sa.start + i]) { i += 1; }
        if i - st == n && units_at(es, a, st, b, ci) { return true; }
    }
    return false;
}
fn is_css_space(c: i64) -> bool { return c == 32 || c == 9 || c == 10 || c == 13 || c == 12; }

fn sel_attr(es: const Es&, n: i64, name: i64, op: i64, val: i64, ci: bool) -> bool {
    let v = attr_get(es, n, name);
    if v < 0 { return false; }
    if op == 0 { return true; }
    let vl = es.strs[v].len;
    let wl = es.strs[val].len;
    if op == '=' { return vl == wl && units_at(es, v, 0, val, ci); }
    if op == '~' { return has_word(es, v, val, ci); }
    if op == '|' { return units_at(es, v, 0, val, ci) && (vl == wl || es.units[es.strs[v].start + wl] == '-'); }
    if wl == 0 { return false; }
    if op == '^' { return units_at(es, v, 0, val, ci); }
    if op == '$' { return units_at(es, v, vl - wl, val, ci); }
    var i = 0;
    while i + wl <= vl { if units_at(es, v, i, val, ci) { return true; } i += 1; }
    return false;
}
fn same_type(es: const Es&, a: i64, b: i64) -> bool { return es.nodes[a].name == es.nodes[b].name && es.nodes[a].ns == es.nodes[b].ns; }
fn sel_nth(es: const Es&, n: i64, a: i64, b: i64, kind: i64) -> bool {
    var idx = 1;
    let back = kind == 1 || kind == 3;
    let typed = kind >= 2;
    var c = n;
    loop {
        if back { c = es.nodes[c].next; } else { c = es.nodes[c].prev; }
        if c < 0 { break; }
        if es.nodes[c].kind == NK_ELEMENT && (!typed || same_type(es, c, n)) { idx += 1; }
    }
    let d = idx - b;
    if a == 0 { return d == 0; }
    return d % a == 0 && d / a >= 0;
}
fn is_disableable(es: const Es&, n: i64) -> bool {
    let nm = es.nodes[n].name;
    return es.nodes[n].ns == 0 && (nm == A_BUTTON || nm == A_INPUT_TAG || nm == A_SELECT || nm == A_TEXTAREA || nm == A_OPTION || nm == A_OPTGROUP || nm == A_FIELDSET);
}
fn node_disabled(es: const Es&, n: i64) -> bool {
    if !is_disableable(es, n) { return false; }
    if attr_has(es, n, A_DISABLED) { return true; }
    if es.nodes[n].name == A_OPTION {
        let p = es.nodes[n].parent;
        return is_el(es, p, A_OPTGROUP) && attr_has(es, p, A_DISABLED);
    }
    var child = n;
    var p = es.nodes[n].parent;
    while p >= 0 {
        if is_el(es, p, A_FIELDSET) && attr_has(es, p, A_DISABLED) {
            // the first legend's contents stay enabled
            var f = next_el(es, es.nodes[p].first);
            while f >= 0 && !is_el(es, f, A_LEGEND) { f = next_el(es, es.nodes[f].next); }
            if f < 0 || f != child { return true; }
        }
        child = p;
        p = es.nodes[p].parent;
    }
    return false;
}
fn input_type_is(es: const Es&, n: i64, t: const u8[:]) -> bool {
    let v = attr_get(es, n, A_TYPE);
    if v < 0 { return false; }
    let u = str_units(es, v);
    if u.len != t.len { return false; }
    for j in t.len { if fold_unit(u[j], true) != (t[j] as i64) { return false; } }
    return true;
}
fn is_text_control(es: const Es&, n: i64) -> bool {
    if is_el(es, n, A_TEXTAREA) { return true; }
    if !is_el(es, n, A_INPUT_TAG) { return false; }
    return !(input_type_is(es, n, "checkbox") || input_type_is(es, n, "radio") || input_type_is(es, n, "button") || input_type_is(es, n, "submit") || input_type_is(es, n, "reset")
        || input_type_is(es, n, "hidden") || input_type_is(es, n, "file") || input_type_is(es, n, "image") || input_type_is(es, n, "range") || input_type_is(es, n, "color"));
}
// Current value of a control as a string id.
fn control_value(es: Es&, n: i64) -> i64 {
    if es.nodes[n].value >= 0 { return es.nodes[n].value; }
    if is_el(es, n, A_TEXTAREA) { return text_content(es, n); }
    let v = attr_get(es, n, A_VALUE_ATTR);
    if v < 0 { return A_EMPTY; }
    return v;
}
fn sel_pseudo(es: Es&, n: i64, id: i64, scope: i64) -> bool {
    let nm = es.nodes[n].name;
    match id {
        PS_ROOT => { return es.nodes[n].parent == es.doc; },
        PS_EMPTY => {
            var c = es.nodes[n].first;
            while c >= 0 {
                if es.nodes[c].kind == NK_ELEMENT || (es.nodes[c].kind == NK_TEXT && es.strs[es.nodes[c].data].len > 0) { return false; }
                c = es.nodes[c].next;
            }
            return true;
        },
        PS_CHECKED => {
            if nm == A_OPTION { return (es.nodes[n].state & NS_SELECTED) != 0 || (es.nodes[n].state & NS_SEL_DIRTY) == 0 && attr_has(es, n, A_SELECTED); }
            return nm == A_INPUT_TAG && (es.nodes[n].state & NS_CHECKED) != 0;
        },
        PS_DISABLED => { return node_disabled(es, n); },
        PS_ENABLED => { return is_disableable(es, n) && !node_disabled(es, n); },
        PS_FOCUS => { return es.focus == n; },
        PS_FOCUS_WITHIN => { return es.focus >= 0 && node_contains(es, n, es.focus); },
        PS_HOVER => { return es.hover >= 0 && node_contains(es, n, es.hover); },
        PS_LINK => { return nm == A_A && attr_has(es, n, A_HREF); },
        PS_REQUIRED => { return attr_has(es, n, A_REQUIRED) && (nm == A_INPUT_TAG || nm == A_SELECT || nm == A_TEXTAREA); },
        PS_OPTIONAL => { return !attr_has(es, n, A_REQUIRED) && (nm == A_INPUT_TAG || nm == A_SELECT || nm == A_TEXTAREA); },
        PS_READ_WRITE => { return is_text_control(es, n) && !attr_has(es, n, A_READONLY) && !node_disabled(es, n); },
        PS_READ_ONLY => { return !(is_text_control(es, n) && !attr_has(es, n, A_READONLY) && !node_disabled(es, n)); },
        PS_PLACEHOLDER => { return is_text_control(es, n) && attr_has(es, n, A_PLACEHOLDER) && es.strs[control_value(es, n)].len == 0; },
        PS_SCOPE => { if scope >= 0 && es.nodes[scope].kind == NK_ELEMENT { return n == scope; } return es.nodes[n].parent == es.doc; },
        PS_INDETERMINATE => { return (es.nodes[n].state & NS_INDETERMINATE) != 0; },
        PS_ALWAYS => { return true; },
        PS_OPEN => { return attr_has(es, n, A_OPEN); },
        PS_VALID => { return (nm == A_INPUT_TAG || nm == A_SELECT || nm == A_TEXTAREA) && !(attr_has(es, n, A_REQUIRED) && es.strs[control_value(es, n)].len == 0); },
        PS_INVALID => { return (nm == A_INPUT_TAG || nm == A_SELECT || nm == A_TEXTAREA) && attr_has(es, n, A_REQUIRED) && es.strs[control_value(es, n)].len == 0; },
        _ => { return false; },
    }
}
recursive fn sel_simple(es: Es&, n: i64, at: i64, scope: i64) -> bool {
    let a = es.sel[at + 1];
    match es.sel[at] {
        SK_TAG => { if es.nodes[n].ns == 0 { return es.nodes[n].name == a; } return es.nodes[n].name == es.sel[at + 2]; },
        SK_ID => { let v = attr_get(es, n, A_ID); return v >= 0 && (v == a || str_eq(es, v, a)); },
        SK_CLASS => { let v = attr_get(es, n, A_CLASS); return v >= 0 && (v == a || has_word(es, v, a, false)); },
        SK_ATTR => { return sel_attr(es, n, a, es.sel[at + 2], es.sel[at + 3], es.sel[at + 4] != 0); },
        SK_UNIV => { return true; },
        SK_PSEUDO => { return sel_pseudo(es, n, a, scope); },
        SK_NOT => { return !sel_list_match(es, n, a, scope); },
        SK_IS => { return sel_list_match(es, n, a, scope); },
        SK_NTH => { return sel_nth(es, n, a, es.sel[at + 2], es.sel[at + 3]); },
        SK_HAS => { return sel_has(es, n, a); },
        SK_HOST => { return es.nodes[n].shadow >= 0 && (a < 0 || sel_list_match(es, n, a, scope)); },
        _ => { return false; },
    }
}
recursive fn sel_has(es: Es&, n: i64, l: i64) -> bool {
    for i in es.sel[l] {
        let c = es.sel[l + 1 + i];
        // Candidates: descendants, or following siblings and their descendants.
        let ncomp = es.sel[c + 2];
        let lead = es.sel[c + 3 + (ncomp - 1) * 3];
        var d: i64 = -1;
        var root = n;
        if lead == '+' || lead == '~' { root = es.nodes[n].parent; d = es.nodes[n].next; if root < 0 { continue; } }
        else { d = es.nodes[n].first; }
        while d >= 0 {
            if es.nodes[d].kind == NK_ELEMENT && sel_complex(es, d, c, 0, n) { return true; }
            d = node_next(es, d, root);
        }
    }
    return false;
}
fn sel_relates(es: const Es&, n: i64, anchor: i64, comb: i64) -> bool {
    if comb == ' ' { return n != anchor && node_contains(es, anchor, n); }
    if comb == '>' { return es.nodes[n].parent == anchor; }
    if comb == '+' { return prev_el(es, es.nodes[n].prev) == anchor; }
    var p = es.nodes[n].prev;
    while p >= 0 { if p == anchor { return true; } p = es.nodes[p].prev; }
    return false;
}
// Does element n match complex selector c from compound i leftwards?
recursive fn sel_complex(es: Es&, n: i64, c: i64, i: i64, scope: i64) -> bool {
    let at = c + 3 + i * 3;
    let comb = es.sel[at];
    let simples = es.sel[at + 1];
    for k in es.sel[at + 2] { if !sel_simple(es, n, simples + k * 5, scope) { return false; } }
    if i + 1 >= es.sel[c + 2] {
        if comb == 0 { return true; }
        return sel_relates(es, n, scope, comb);
    }
    if comb == '>' {
        let p = es.nodes[n].parent;
        return p >= 0 && es.nodes[p].kind == NK_ELEMENT && sel_complex(es, p, c, i + 1, scope);
    }
    if comb == '+' {
        let p = prev_el(es, es.nodes[n].prev);
        return p >= 0 && sel_complex(es, p, c, i + 1, scope);
    }
    if comb == '~' {
        var p = prev_el(es, es.nodes[n].prev);
        while p >= 0 {
            if sel_complex(es, p, c, i + 1, scope) { return true; }
            p = prev_el(es, es.nodes[p].prev);
        }
        return false;
    }
    var p = es.nodes[n].parent;
    while p >= 0 && es.nodes[p].kind == NK_ELEMENT {
        if sel_complex(es, p, c, i + 1, scope) { return true; }
        p = es.nodes[p].parent;
    }
    return false;
}
recursive fn sel_list_match(es: Es&, n: i64, l: i64, scope: i64) -> bool {
    for i in es.sel[l] {
        let c = es.sel[l + 1 + i];
        if es.sel[c + 1] < 0 && sel_complex(es, n, c, 0, scope) { return true; }
    }
    return false;
}
// Append matches below root (in document order) to es.sel_out.
recursive fn sel_query(es: Es&, root: i64, l: i64, all: bool) {
    var n = node_next(es, root, root);
    while n >= 0 {
        if es.nodes[n].kind == NK_ELEMENT && sel_list_match(es, n, l, root) {
            es.sel_out.push(n);
            if !all { return; }
        }
        n = node_next(es, n, root);
    }
}
