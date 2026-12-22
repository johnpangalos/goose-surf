// Regular expressions: parser, backtracking matcher over UTF-16 units, and RegExp built-ins.
import es_vm;
import es_unicode_props;
import es_unicode_regexp;

// The pinned grammar rejects buffer assertions in Unicode mode.
// Opt in for the newer grammar before compiling any page scripts.
var re_buffer_boundaries: bool = false;

const RE_GLOBAL: i64 = 1;
const RE_ICASE: i64 = 2;
const RE_MULTI: i64 = 4;
const RE_DOTALL: i64 = 8;
const RE_UNICODE: i64 = 16;
const RE_STICKY: i64 = 32;
const RE_INDICES: i64 = 64;
const RE_VSETS: i64 = 128;

const RN_CHAR: i64 = 1;
const RN_ANY: i64 = 2;
const RN_CLASS: i64 = 3;
const RN_SEQ: i64 = 4;
const RN_ALT: i64 = 5;
const RN_GROUP: i64 = 6;
const RN_REPEAT: i64 = 7;
const RN_BOL: i64 = 8;
const RN_EOL: i64 = 9;
const RN_WORDB: i64 = 10;
const RN_NWORDB: i64 = 11;
const RN_BACKREF: i64 = 12;
const RN_LOOK: i64 = 13;
const RN_EMPTY: i64 = 14;
const RN_NAMED_BACKREF: i64 = 15;
const RN_WORDS: i64 = 16;

const RK_SEQ: i64 = 1;
const RK_GROUP_END: i64 = 2;
const RK_REPEAT: i64 = 3;
const RK_TRUE: i64 = 4;

const RE_STEP_LIMIT: i64 = 30000000;
const RE_DEPTH_LIMIT: i64 = 12000;

// Program record layout in es.re_progs (stride 8):
// root, ncap, flags, names_start, first_char, has_names, lit_start, lit_len (>0 unanchored literal, <-1 ^-anchored literal)
const RP_STRIDE: i64 = 8;

root struct RParse {
    lst: i64[>..] = [],
    vs: i64[>..] = [],   // the ranges of classes being read
    // String members of Unicode sets, separate from the single-code-point ranges.
    words: i64[>..] = [], // offsets into data, each prefixed by its code point count
    data: i64[>..] = [],
    pat: u16[>..] = [],
    pos: i64 = 0,
    ncap: i64 = 1,
    total_caps: i64 = 0,
    flags: i64 = 0,
    err: bool = false,
    msg: u8[>..] = [],
    names: i64[>..] = [],
    has_names: bool = false,
    back: bool = false,
    may_strings: bool = false, // static semantics of the last set operand
    visible: i64[>..] = [], // named captures that may participate in this alternative
}

fn rp_err(rp: RParse&, msg: const u8[:]) {
    if !rp.err { rp.err = true; rp.msg.clear(); rp.msg.append(msg); }
}
fn rp_peek(rp: const RParse&) -> i64 { if rp.pos < rp.pat.len { return rp.pat[rp.pos] as i64; } return -1; }
fn rp_at(rp: const RParse&, i: i64) -> i64 { if i < rp.pat.len { return rp.pat[i] as i64; } return -1; }
fn rp_unicode(rp: const RParse&) -> bool { return (rp.flags & (RE_UNICODE | RE_VSETS)) != 0; }

fn re_node(es: Es&, kind: i64, a: i64, b: i64, c: i64, d: i64) -> i64 {
    let id = es.re_code.len;
    es.re_code.push(kind as i32);
    es.re_code.push(a as i32);
    es.re_code.push(b as i32);
    es.re_code.push(c as i32);
    // What matches one place keeps the i, m and s flags it was read under.
    let leaf = kind == RN_CHAR || kind == RN_ANY || kind == RN_CLASS || kind == RN_BOL || kind == RN_EOL || kind == RN_WORDB || kind == RN_NWORDB || kind == RN_BACKREF || kind == RN_NAMED_BACKREF;
    if leaf { es.re_code.push(es.re_mods as i32); } else { es.re_code.push(d as i32); }
    es.re_code.push(-1);
    es.re_code.push(-1);
    return id;
}
fn re_list(es: Es&, items: const i64[:]) -> i64 {
    let st = es.re_code.len;
    for x in items { es.re_code.push(x as i32); }
    return st;
}

// Count capturing groups up-front (for backreference disambiguation).
fn rp_count_groups(rp: RParse&) {
    var i: i64 = 0;
    var in_class = false;
    var n: i64 = 0;
    while i < rp.pat.len {
        let c = rp.pat[i] as i64;
        if c == 92 { i += 2; continue; }
        if in_class { if c == 93 { in_class = false; } i += 1; continue; }
        if c == 91 { in_class = true; i += 1; continue; }
        if c == 40 {
            if rp_at(rp, i + 1) != 63 { n += 1; }
            else if rp_at(rp, i + 2) == 60 && rp_at(rp, i + 3) != 61 && rp_at(rp, i + 3) != 33 { n += 1; rp.has_names = true; }
        }
        i += 1;
    }
    rp.total_caps = n;
}

recursive fn rp_disjunction(es: Es&, rp: RParse&) -> i64 {
    let mark = rp.lst.len;
    let names = rp.visible.len;
    let first_cap = rp.ncap;
    let first = rp_alternative(es, rp);
    rp.lst.push(first);
    while rp_peek(rp) == 124 {
        rp.pos += 1;
        rp.visible.resize(names);
        let a = rp_alternative(es, rp);
        rp.lst.push(a);
    }
    let n = rp.lst.len - mark;
    if n == 1 { rp.lst.resize(mark); return first; }
    // A name can be reused between alternatives, but not after the group.
    rp.visible.resize(names);
    for i in first_cap..rp.names.len { if rp.names[i] >= 0 { rp.visible.push(rp.names[i]); } }
    let l = es.re_code.len;
    for i in n { es.re_code.push(rp.lst[mark + i] as i32); }
    rp.lst.resize(mark);
    return re_node(es, RN_ALT, l, n, 0, 0);
}

recursive fn rp_alternative(es: Es&, rp: RParse&) -> i64 {
    let mark = rp.lst.len;
    loop {
        let c = rp_peek(rp);
        if c < 0 || c == 124 || c == 41 || rp.err { break; }
        let t = rp_term(es, rp);
        if t >= 0 { rp.lst.push(t); }
    }
    let n = rp.lst.len - mark;
    if n == 0 { return re_node(es, RN_EMPTY, 0, 0, 0, 0); }
    if n == 1 { let x = rp.lst[mark]; rp.lst.resize(mark); return x; }
    let l = es.re_code.len;
    for i in n { es.re_code.push(rp.lst[mark + i] as i32); }
    rp.lst.resize(mark);
    return re_node(es, RN_SEQ, l, n, 0, 0);
}

fn rp_digits(rp: RParse&) -> i64 {
    var v: i64 = -1;
    while rp.pos < rp.pat.len {
        let c = rp.pat[rp.pos] as i64;
        if c < 48 || c > 57 { break; }
        if v < 0 { v = 0; }
        if v < 100000000 { v = v * 10 + (c - 48); }
        rp.pos += 1;
    }
    return v;
}

recursive fn rp_term(es: Es&, rp: RParse&) -> i64 {
    let c = rp_peek(rp);
    let cap_before = rp.ncap;
    var atom: i64 = -1;
    var quantifiable = true;
    if c == 94 { rp.pos += 1; return re_node(es, RN_BOL, 0, 0, 0, 0); }
    if c == 36 { rp.pos += 1; return re_node(es, RN_EOL, 0, 0, 0, 0); }
    // Unicode buffer assertions are independent of multiline mode.
    // Outside Unicode mode these remain identity escapes.
    if c == 92 && re_buffer_boundaries && rp_unicode(rp) {
        let d = rp_at(rp, rp.pos + 1);
        if d == 'A' || d == 'z' || d == 'Z' {
            rp.pos += 2;
            let nd = re_node(es, if d == 'A' { RN_BOL } else { RN_EOL }, d, 0, 0, 0);
            es.re_code[nd + 4] = (es.re_mods & ~RE_MULTI) as i32;
            return nd;
        }
    }
    if c == 92 && (rp_at(rp, rp.pos + 1) == 98 || rp_at(rp, rp.pos + 1) == 66) {
        let b = rp_at(rp, rp.pos + 1) == 98;
        rp.pos += 2;
        if b { return re_node(es, RN_WORDB, 0, 0, 0, 0); }
        return re_node(es, RN_NWORDB, 0, 0, 0, 0);
    }
    if c == 40 {
        rp.pos += 1;
        if rp_peek(rp) == 63 {
            let d = rp_at(rp, rp.pos + 1);
            if d == 58 {
                rp.pos += 2;
                let inner = rp_disjunction(es, rp);
                if rp_peek(rp) != 41 { rp_err(rp, "Unterminated group"); return -1; }
                rp.pos += 1;
                atom = re_node(es, RN_GROUP, -1, inner, 0, 0);
            } else if d == 61 || d == 33 || (d == 60 && (rp_at(rp, rp.pos + 2) == 61 || rp_at(rp, rp.pos + 2) == 33)) {
                var behind: i64 = 0;
                var neg: i64 = 0;
                if d == 60 { behind = 1; if rp_at(rp, rp.pos + 2) == 33 { neg = 1; } rp.pos += 3; }
                else { if d == 33 { neg = 1; } rp.pos += 2; }
                let back = rp.back;
                rp.back = behind != 0;
                let inner = rp_disjunction(es, rp);
                rp.back = back;
                if rp_peek(rp) != 41 { rp_err(rp, "Unterminated group"); return -1; }
                rp.pos += 1;
                atom = re_node(es, RN_LOOK, behind, neg, inner, 0);
                quantifiable = behind == 0 && !rp_unicode(rp);
            } else if d == 60 {
                rp.pos += 2;
                let nm = rp_group_name(es, rp);
                if nm < 0 { rp_err(rp, "Invalid capture group name"); return -1; }
                let idx = rp.ncap;
                rp.ncap += 1;
                while rp.names.len <= idx { rp.names.push(-1); }
                if rp.visible.contains(nm) { rp_err(rp, "Duplicate capture group name"); return -1; }
                rp.visible.push(nm);
                rp.names[idx] = nm;
                let inner = rp_disjunction(es, rp);
                if rp_peek(rp) != 41 { rp_err(rp, "Unterminated group"); return -1; }
                rp.pos += 1;
                atom = re_node(es, RN_GROUP, idx, inner, 0, 0);
            } else {
                rp.pos += 1;
                var on: i64 = 0;
                var off: i64 = 0;
                var dash = false;
                loop {
                    let f = rp_peek(rp);
                    if f == 58 { break; }
                    var bit: i64 = 0;
                    if f == 105 { bit = RE_ICASE; }
                    if f == 109 { bit = RE_MULTI; }
                    if f == 115 { bit = RE_DOTALL; }
                    let again = ((on | off) & bit) != 0;
                    if (f == 45 && dash) || (f != 45 && bit == 0) || again { rp_err(rp, "Invalid group"); return -1; }
                    if f == 45 { dash = true; } else if dash { off = off | bit; } else { on = on | bit; }
                    rp.pos += 1;
                }
                if dash && on == 0 && off == 0 { rp_err(rp, "Invalid group"); return -1; }
                rp.pos += 1;
                let mods = es.re_mods;
                es.re_mods = (mods | on) - ((mods | on) & off);
                let flags = rp.flags;
                rp.flags = (flags | on) - ((flags | on) & off);
                let inner = rp_disjunction(es, rp);
                rp.flags = flags;
                es.re_mods = mods;
                if rp_peek(rp) != 41 { rp_err(rp, "Invalid group"); return -1; }
                rp.pos += 1;
                atom = re_node(es, RN_GROUP, -1, inner, 0, 0);
            }
        } else {
            let idx = rp.ncap;
            rp.ncap += 1;
            while rp.names.len <= idx { rp.names.push(-1); }
            let inner = rp_disjunction(es, rp);
            if rp_peek(rp) != 41 { rp_err(rp, "Unterminated group"); return -1; }
            rp.pos += 1;
            atom = re_node(es, RN_GROUP, idx, inner, 0, 0);
        }
    } else if c == 46 {
        rp.pos += 1;
        atom = re_node(es, RN_ANY, 0, 0, 0, 0);
    } else if c == 91 {
        atom = rp_class(es, rp);
    } else if c == 92 {
        atom = rp_atom_escape(es, rp);
    } else if c == 42 || c == 43 || c == 63 {
        rp_err(rp, "Nothing to repeat");
        return -1;
    } else if (c == 123 || c == 125 || c == 93) && rp_unicode(rp) {
        rp_err(rp, "Lone quantifier brackets");
        return -1;
    } else if c == 41 {
        rp_err(rp, "Unmatched ')'");
        return -1;
    } else {
        if c == 123 {
            // Annex B permits a literal brace only when it cannot start a quantifier.
            let save = rp.pos;
            rp.pos += 1;
            let lo = rp_digits(rp);
            if rp_peek(rp) == ',' { rp.pos += 1; let _hi = rp_digits(rp); }
            if lo >= 0 && rp_peek(rp) == '}' { rp_err(rp, "Nothing to repeat"); return -1; }
            rp.pos = save;
        }
        var cp = c;
        rp.pos += 1;
        if rp_unicode(rp) && cp >= 0xD800 && cp < 0xDC00 && rp_peek(rp) >= 0xDC00 && rp_peek(rp) < 0xE000 {
            cp = ((cp - 0xD800) << 10) + (rp_peek(rp) - 0xDC00) + 0x10000;
            rp.pos += 1;
        }
        atom = re_node(es, RN_CHAR, cp, 0, 0, 0);
    }
    if atom < 0 { return -1; }
    // quantifier
    let q = rp_peek(rp);
    var min: i64 = -1;
    var max: i64 = -1;
    if q == 42 { min = 0; max = -1; rp.pos += 1; }
    else if q == 43 { min = 1; max = -1; rp.pos += 1; }
    else if q == 63 { min = 0; max = 1; rp.pos += 1; }
    else if q == 123 {
        let save = rp.pos;
        rp.pos += 1;
        let lo = rp_digits(rp);
        var ok = lo >= 0;
        var hi = lo;
        if ok && rp_peek(rp) == 44 {
            rp.pos += 1;
            hi = rp_digits(rp);
            if hi < 0 { hi = -1; }
        }
        if ok && rp_peek(rp) == 125 {
            rp.pos += 1;
            min = lo;
            max = hi;
            if max >= 0 && max < min { rp_err(rp, "numbers out of order in {} quantifier"); return -1; }
        } else {
            rp.pos = save;
            if rp_unicode(rp) { rp_err(rp, "Incomplete quantifier"); return -1; }
        }
    }
    if min < 0 { return atom; }
    if !quantifiable { rp_err(rp, "Invalid quantifier"); return -1; }
    var greedy: i64 = 1;
    if rp_peek(rp) == 63 { greedy = 0; rp.pos += 1; }
    let r = re_node(es, RN_REPEAT, min, max, greedy, atom);
    es.re_code[r + 5] = cap_before as i32;
    es.re_code[r + 6] = rp.ncap as i32;
    return r;
}

fn unicode_member(ranges: i64[>..]&, key: const u8[:], c: i64) -> bool {
    if ranges.len == 0 { let _ok = add_property_ranges(key, ranges); }
    var lo: i64 = 0;
    var hi = ranges.len / 2;
    while lo < hi {
        let mid = (lo + hi) / 2;
        if ranges[mid * 2 + 1] < c { lo = mid + 1; }
        else { hi = mid; }
    }
    return lo * 2 < ranges.len && ranges[lo * 2] <= c;
}
fn rp_group_name(es: Es&, rp: RParse&) -> i64 {
    var name: u16[>..] = [];
    var start: i64[>..] = [];
    var part: i64[>..] = [];
    while rp.pos < rp.pat.len && rp_peek(rp) != '>' {
        var c = rp_peek(rp);
        rp.pos += 1;
        if c == 92 {
            if rp_peek(rp) != 'u' { return -1; }
            // Group identifiers use Unicode escapes even in a legacy pattern.
            let flags = rp.flags;
            rp.flags |= RE_UNICODE;
            c = rp_char_escape(rp, false);
            rp.flags = flags;
            if rp.err { return -1; }
        } else if c >= 0xd800 && c < 0xdc00 && rp_peek(rp) >= 0xdc00 && rp_peek(rp) < 0xe000 {
            c = ((c - 0xd800) << 10) + rp_peek(rp) - 0xdc00 + 0x10000;
            rp.pos += 1;
        }
        if c < 128 {
            if c == 92 || (!id_start(c) && (name.len == 0 || !id_part(c))) { return -1; }
        } else if name.len == 0 {
            if !unicode_member(start, "ID_Start", c) { return -1; }
        } else if c != 0x200c && c != 0x200d && !unicode_member(part, "ID_Continue", c) { return -1; }
        push_cp(name, c);
    }
    if rp.pos >= rp.pat.len || name.len == 0 { return -1; }
    rp.pos += 1;
    return atom_units(es, name[..]);
}

fn rp_hex(rp: RParse&, n: i64) -> i64 {
    var v: i64 = 0;
    for i in n {
        let c = rp_at(rp, rp.pos + i);
        let d = digit_val(c);
        if c < 0 || d < 0 || d > 15 { return -1; }
        v = v * 16 + d;
    }
    rp.pos += n;
    return v;
}

// Parse the escape after a backslash that denotes a single character; returns code point or -1.
fn rp_char_escape(rp: RParse&, in_class: bool) -> i64 {
    let c = rp_peek(rp);
    rp.pos += 1;
    if c == 110 { return 10; }
    if c == 114 { return 13; }
    if c == 116 { return 9; }
    if c == 118 { return 11; }
    if c == 102 { return 12; }
    if c == 48 && !(rp_peek(rp) >= 48 && rp_peek(rp) <= 57) { return 0; }
    if c == 98 && in_class { return 8; }
    if c == 99 {
        let d = rp_peek(rp);
        if (d >= 65 && d <= 90) || (d >= 97 && d <= 122) { rp.pos += 1; return d % 32; }
        if in_class && ((d >= 48 && d <= 57) || d == 95) && !rp_unicode(rp) { rp.pos += 1; return d % 32; }
        if rp_unicode(rp) { rp_err(rp, "Invalid control escape"); }
        rp.pos -= 1;
        return 92;
    }
    if c == 120 {
        let v = rp_hex(rp, 2);
        if v >= 0 { return v; }
        if rp_unicode(rp) { rp_err(rp, "Invalid escape"); }
        return 120;
    }
    if c == 117 {
        if rp_peek(rp) == 123 && rp_unicode(rp) {
            rp.pos += 1;
            var v: i64 = 0;
            var n: i64 = 0;
            while rp_peek(rp) >= 0 && rp_peek(rp) != 125 {
                let d = digit_val(rp_peek(rp));
                if d < 0 || d > 15 { rp_err(rp, "Invalid Unicode escape"); return 0; }
                v = v * 16 + d;
                if v > 0x10ffff { rp_err(rp, "Invalid Unicode escape"); return 0; }
                n += 1;
                rp.pos += 1;
            }
            if rp_peek(rp) != 125 || n == 0 || v > 0x10FFFF { rp_err(rp, "Invalid Unicode escape"); return 0; }
            rp.pos += 1;
            return v;
        }
        let v = rp_hex(rp, 4);
        if v >= 0 {
            if rp_unicode(rp) && v >= 0xD800 && v < 0xDC00 && rp_peek(rp) == 92 && rp_at(rp, rp.pos + 1) == 117 {
                let save = rp.pos;
                rp.pos += 2;
                let w = rp_hex(rp, 4);
                if w >= 0xDC00 && w < 0xE000 { return ((v - 0xD800) << 10) + (w - 0xDC00) + 0x10000; }
                rp.pos = save;
            }
            return v;
        }
        if rp_unicode(rp) { rp_err(rp, "Invalid Unicode escape"); }
        return 117;
    }
    if c >= 48 && c <= 55 && !rp_unicode(rp) {
        // legacy octal
        var v = c - 48;
        if rp_peek(rp) >= 48 && rp_peek(rp) <= 55 { v = v * 8 + rp_peek(rp) - 48; rp.pos += 1;
            if v < 32 && rp_peek(rp) >= 48 && rp_peek(rp) <= 55 { v = v * 8 + rp_peek(rp) - 48; rp.pos += 1; } }
        return v;
    }
    if rp_unicode(rp) {
        let syntax = c == 94 || c == 36 || c == 92 || c == 46 || c == 42 || c == 43 || c == 63 || c == 40 || c == 41 || c == 91 || c == 93 || c == 123 || c == 125 || c == 124 || c == 47 || (in_class && c == 45);
        if !syntax { rp_err(rp, "Invalid escape"); }
    }
    if c < 0 { rp_err(rp, "\\ at end of pattern"); return 92; }
    if c >= 0xD800 && c < 0xDC00 && rp_unicode(rp) && rp_peek(rp) >= 0xDC00 && rp_peek(rp) < 0xE000 {
        let d = rp_peek(rp);
        rp.pos += 1;
        return ((c - 0xD800) << 10) + (d - 0xDC00) + 0x10000;
    }
    return c;
}

// Append predefined class ranges.
fn add_ranges_d(r: i64[>..]&) { r.push(48); r.push(57); }
fn add_ranges_w(r: i64[>..]&) { r.push(48); r.push(57); r.push(65); r.push(90); r.push(95); r.push(95); r.push(97); r.push(122); }
fn add_ranges_s(r: i64[>..]&) {
    r.push(9); r.push(13); r.push(32); r.push(32); r.push(0xA0); r.push(0xA0); r.push(0x1680); r.push(0x1680);
    r.push(0x2000); r.push(0x200A); r.push(0x2028); r.push(0x2029); r.push(0x202F); r.push(0x202F);
    r.push(0x205F); r.push(0x205F); r.push(0x3000); r.push(0x3000); r.push(0xFEFF); r.push(0xFEFF);
}
fn sort_ranges(r: i64[>..]&) {
    // insertion sort on pairs
    let n = r.len / 2;
    var i: i64 = 1;
    while i < n {
        let lo = r[i * 2];
        let hi = r[i * 2 + 1];
        var j = i - 1;
        while j >= 0 && r[j * 2] > lo { r[j * 2 + 2] = r[j * 2]; r[j * 2 + 3] = r[j * 2 + 1]; j -= 1; }
        r[j * 2 + 2] = lo;
        r[j * 2 + 3] = hi;
        i += 1;
    }
}
fn negate_ranges(src: const i64[:], out: i64[>..]&) {
    var tmp: i64[>..] = [];
    for x in src { tmp.push(x); }
    sort_ranges(tmp);
    var next: i64 = 0;
    var i: i64 = 0;
    while i < tmp.len {
        let lo = tmp[i];
        let hi = tmp[i + 1];
        if lo > next { out.push(next); out.push(lo - 1); }
        if hi + 1 > next { next = hi + 1; }
        i += 2;
    }
    if next <= 0x10FFFF { out.push(next); out.push(0x10FFFF); }
}
fn prop_digit(c: u8) -> i64 {
    if c >= 'A' && c <= 'Z' { return (c - 'A') as i64; }
    if c >= 'a' && c <= 'z' { return (c - 'a') as i64 + 26; }
    if c >= '0' && c <= '9' { return (c - '0') as i64 + 52; }
    if c == '-' { return 62; }
    return 63;
}
// Adds the code points of a Unicode property; `name` is as in es_unicode_props.
fn add_property_ranges(name: const u8[:], r: i64[>..]&) -> bool {
    let t = UNICODE_PROPS[..];
    var i: i64 = 0;
    while i < t.len {
        var found = false;
        loop {
            let st = i;
            while t[i] != ',' && t[i] != ':' { i += 1; }
            if t[st..i] == name { found = true; }
            i += 1;
            if t[i - 1] == ':' { break; }
        }
        if !found { while t[i] != ';' { i += 1; } i += 1; continue; }
        var at: i64 = 0;
        var first = true;
        while t[i] != ';' {
            var n: i64 = 0;
            var sh: i64 = 1;
            loop {
                let d = prop_digit(t[i]);
                i += 1;
                n += (d & 31) * sh;
                sh = sh * 32;
                if d < 32 { break; }
            }
            at += n;
            r.push(at);
            if !first { at += 1; }
            first = !first;
        }
        return true;
    }
    return false;
}

// \p{Name} or \P{Name}; pos is after 'p'/'P'. Appends ranges (possibly negated).
fn emoji_num(data: const u8[:], start: i64) -> i64, i64 {
    var n: i64 = 0;
    var shift: i64 = 0;
    var i = start;
    loop {
        let d = prop_digit(data[i]);
        i += 1;
        n |= (d & 31) << shift;
        if d < 32 { return n, i; }
        shift += 5;
    }
}
// The generated tables store code point ranges followed by prefix-compressed
// strings. Decode only the properties used by the pattern.
fn emoji_set(rp: RParse&, r: i64[>..]&, data: const u8[:]) {
    let count, first = emoji_num(data, 0);
    var pos = first;
    for _i in count {
        let cp, next = emoji_num(data, pos);
        let delta, end = emoji_num(data, next);
        r.push(cp); r.push(cp + delta);
        pos = end;
    }
    var prev: i64 = 0;
    while pos < data.len {
        let shared, next = emoji_num(data, pos);
        let added, end = emoji_num(data, next);
        pos = end;
        let at = rp.data.len;
        rp.words.push(at);
        rp.data.push(shared + added);
        for i in shared { rp.data.push(rp.data[prev + 1 + i]); }
        for _i in added {
            let cp, after = emoji_num(data, pos);
            rp.data.push(cp);
            pos = after;
        }
        prev = at;
    }
}
fn rp_property(rp: RParse&, neg: bool, r: i64[>..]&) {
    if rp_peek(rp) != 123 { rp_err(rp, "Invalid property name"); return; }
    rp.pos += 1;
    var name: u8[>..] = [];
    while rp_peek(rp) >= 0 && rp_peek(rp) != 125 {
        if rp_peek(rp) > 127 { rp_err(rp, "Invalid property name"); return; }
        name.push(rp_peek(rp) as! u8);
        rp.pos += 1;
    }
    if rp_peek(rp) != 125 { rp_err(rp, "Invalid property name"); return; }
    rp.pos += 1;
    if !neg && (rp.flags & RE_VSETS) != 0 {
        let all = name[..] == "RGI_Emoji";
        let mark = rp.words.len;
        if all || name[..] == "Basic_Emoji" { emoji_set(rp, r, DATA_Basic_Emoji[..]); }
        if all || name[..] == "Emoji_Keycap_Sequence" { emoji_set(rp, r, DATA_Emoji_Keycap_Sequence[..]); }
        if all || name[..] == "RGI_Emoji_Modifier_Sequence" { emoji_set(rp, r, DATA_RGI_Emoji_Modifier_Sequence[..]); }
        if all || name[..] == "RGI_Emoji_Flag_Sequence" { emoji_set(rp, r, DATA_RGI_Emoji_Flag_Sequence[..]); }
        if all || name[..] == "RGI_Emoji_Tag_Sequence" { emoji_set(rp, r, DATA_RGI_Emoji_Tag_Sequence[..]); }
        if all || name[..] == "RGI_Emoji_ZWJ_Sequence" { emoji_set(rp, r, DATA_RGI_Emoji_ZWJ_Sequence[..]); }
        if rp.words.len != mark { return; }
    }
    var st: i64 = 0;
    for c, i in name { if c == '=' { st = i; } }
    var tmp: i64[>..] = [];
    var key: u8[>..] = [];
    if st == 0 { key.append(name[..]); }
    else if name[..st] == "General_Category" || name[..st] == "gc" { key.append(name[st + 1..]); }
    else if name[..st] == "Script" || name[..st] == "sc" { key.append("sc"); key.append(name[st..]); }
    else if name[..st] == "Script_Extensions" || name[..st] == "scx" { key.append("scx"); key.append(name[st..]); }
    if (st == 0 && name.contains('=')) || !add_property_ranges(key[..], tmp) { rp_err(rp, "Invalid property name"); return; }
    if neg && (rp.flags & (RE_VSETS | RE_ICASE)) == (RE_VSETS | RE_ICASE) { vs_fold(tmp); }
    if neg { negate_ranges(tmp[..], r); } else { for x in tmp { r.push(x); } }
}

// Class escape inside or outside []: \d \D \w \W \s \S \p \P. Returns true if handled.
fn rp_class_escape(rp: RParse&, c: i64, r: i64[>..]&) -> bool {
    if c == 100 || c == 68 || c == 119 || c == 87 || c == 115 || c == 83 {
        var tmp: i64[>..] = [];
        if c == 100 || c == 68 { add_ranges_d(tmp); }
        if c == 119 || c == 87 {
            add_ranges_w(tmp);
            // Long s and Kelvin sign fold to ASCII under Unicode ignoreCase.
            if rp_unicode(rp) && (rp.flags & RE_ICASE) != 0 {
                tmp.push(0x17f); tmp.push(0x17f);
                tmp.push(0x212a); tmp.push(0x212a);
            }
        }
        if c == 115 || c == 83 { add_ranges_s(tmp); }
        if c == 68 || c == 87 || c == 83 { negate_ranges(tmp[..], r); } else { for x in tmp { r.push(x); } }
        rp.pos += 1;
        return true;
    }
    if (c == 112 || c == 80) && rp_unicode(rp) {
        rp.pos += 1;
        rp_property(rp, c == 80, r);
        return true;
    }
    return false;
}

// Sets of characters, for classes with the v flag: ranges in order, apart.
fn vs_tidy(r: i64[>..]&) {
    var i: i64 = 2;
    while i < r.len {
        let lo = r[i];
        let hi = r[i + 1];
        var j = i - 2;
        while j >= 0 && r[j] > lo { r[j + 2] = r[j]; r[j + 3] = r[j + 1]; j -= 2; }
        r[j + 2] = lo; r[j + 3] = hi;
        i += 2;
    }
    var n: i64 = 0;
    i = 0;
    while i < r.len {
        if n > 0 && r[i] <= r[n - 1] + 1 { if r[i + 1] > r[n - 1] { r[n - 1] = r[i + 1]; } }
        else { r[n] = r[i]; r[n + 1] = r[i + 1]; n += 2; }
        i += 2;
    }
    r.resize(n, 0);
}
fn vs_not(a: i64[>..]&, r: i64[>..]&) {
    vs_tidy(a);
    var at: i64 = 0;
    var i: i64 = 0;
    while i < a.len {
        if a[i] > at { r.push(at); r.push(a[i] - 1); }
        at = a[i + 1] + 1;
        i += 2;
    }
    if at <= 0x10FFFF { r.push(at); r.push(0x10FFFF); }
}
fn vs_and(a: i64[>..]&, b: i64[>..]&) {
    vs_tidy(a); vs_tidy(b);
    var r: i64[>..] = [];
    var i: i64 = 0;
    var j: i64 = 0;
    while i < a.len && j < b.len {
        let lo = max(a[i], b[j]);
        let hi = min(a[i + 1], b[j + 1]);
        if lo <= hi { r.push(lo); r.push(hi); }
        if a[i + 1] < b[j + 1] { i += 2; } else { j += 2; }
    }
    a.clear();
    for x in r { a.push(x); }
}
// Is c one that stands for nothing by itself in such a class?
fn vs_syntax(c: i64) -> bool { return c == '(' || c == ')' || c == '[' || c == ']' || c == '{' || c == '}' || c == '/' || c == '-' || c == '|'; }
fn vs_double(c: i64) -> bool { return c == '&' || c == '!' || c == '#' || c == '$' || c == '%' || c == '*' || c == '+' || c == ',' || c == '.' || c == ':' || c == ';' || c == '<' || c == '=' || c == '>' || c == '?' || c == '@' || c == '^' || c == '`' || c == '~'; }
fn vs_char(rp: RParse&) -> i64 {
    let c = rp_peek(rp);
    if c == 92 {
        rp.pos += 1;
        let d = rp_peek(rp);
        if d == 45 || (vs_double(d) && d != '$' && d != '^') { rp.pos += 1; return d; }
        return rp_char_escape(rp, true);
    }
    if vs_syntax(c) || (vs_double(c) && rp_at(rp, rp.pos + 1) == c) { rp_err(rp, "Invalid character in character class"); return -1; }
    rp.pos += 1;
    if c >= 0xD800 && c < 0xDC00 && rp_peek(rp) >= 0xDC00 && rp_peek(rp) < 0xE000 {
        let lo = rp_peek(rp);
        rp.pos += 1;
        return ((c - 0xD800) << 10) + (lo - 0xDC00) + 0x10000;
    }
    return c;
}
// A v-mode set operation must see entire simple-fold classes before
// taking a complement, intersection or difference. Ordinary unions can
// still fold at match time. Walk the sorted fold table instead of every
// scalar in large Unicode property ranges.
fn vs_fold(r: i64[>..]&) {
    vs_tidy(r);
    let end = r.len;
    if end == 0 { return; }
    if end == 2 && r[0] == r[1] {
        let c = r[0];
        var other = fold_next(c);
        while other != c { r.push(other); r.push(other); other = fold_next(other); }
        return;
    }
    let table = FOLD_NEXT[..];
    var range = 0;
    for i in table.len / 6 {
        let c = case_number(table, i * 6);
        while range < end && r[range + 1] < c { range += 2; }
        if range == end { break; }
        if c < r[range] { continue; }
        var other = case_number(table, i * 6 + 3);
        while other != c {
            if other < r[range] || other > r[range + 1] {
                r.push(other); r.push(other);
            }
            other = fold_next(other);
        }
    }
}
// The set from mark on, without or only with what is in the one from m2 on.
fn vs_combine(rp: RParse&, mark: i64, m2: i64, without: bool) {
    var a: i64[>..] = [];
    var b: i64[>..] = [];
    for i in mark..m2 { a.push(rp.vs[i]); }
    for i in m2..rp.vs.len { b.push(rp.vs[i]); }
    if (rp.flags & RE_ICASE) != 0 { vs_fold(a); vs_fold(b); }
    if without { var nb: i64[>..] = []; vs_not(b, nb); vs_and(a, nb); } else { vs_and(a, b); }
    rp.vs.resize(mark, 0);
    for x in a { rp.vs.push(x); }
}
fn vs_flip(rp: RParse&, mark: i64) {
    var a: i64[>..] = [];
    var r: i64[>..] = [];
    for i in mark..rp.vs.len { a.push(rp.vs[i]); }
    if (rp.flags & RE_ICASE) != 0 { vs_fold(a); }
    vs_not(a, r);
    rp.vs.resize(mark, 0);
    for x in r { rp.vs.push(x); }
}
fn vs_escape(rp: RParse&, d: i64) -> bool {
    var r: i64[>..] = [];
    if !rp_class_escape(rp, d, r) { return false; }
    for x in r { rp.vs.push(x); }
    return true;
}
// One thing in a class: whether it was a single character.
recursive fn vs_operand(rp: RParse&) -> bool {
    rp.may_strings = false;
    let c = rp_peek(rp);
    if c == '[' { rp.pos += 1; vs_set(rp); return false; }
    if c == 92 {
        let d = rp_at(rp, rp.pos + 1);
        if d == 'q' && rp_at(rp, rp.pos + 2) == '{' {
            rp.pos += 3;
            loop {
                let at = rp.data.len;
                rp.data.push(0);
                while rp_peek(rp) != '|' && rp_peek(rp) != '}' {
                    if rp_peek(rp) < 0 { rp_err(rp, "Invalid escape"); return false; }
                    let cp = vs_char(rp);
                    if rp.err { return false; }
                    rp.data.push(cp);
                }
                let n = rp.data.len - at - 1;
                if n == 1 {
                    let x = rp.data[at + 1];
                    rp.vs.push(x); rp.vs.push(x);
                    rp.data.resize(at);
                } else {
                    rp.may_strings = true;
                    rp.data[at] = n;
                    rp.words.push(at);
                }
                let last = rp_peek(rp) == '}';
                rp.pos += 1;
                if last { break; }
            }
            return false;
        }
        rp.pos += 1;
        let before = rp.words.len;
        if vs_escape(rp, d) { rp.may_strings = rp.words.len != before; return false; }
        rp.pos -= 1;
    }
    let x = vs_char(rp);
    rp.vs.push(x); rp.vs.push(x);
    return true;
}
fn vs_same(rp: const RParse&, a: i64, b: i64) -> bool {
    if rp.data[a] != rp.data[b] { return false; }
    for i in rp.data[a] {
        let x = rp.data[a + 1 + i];
        let y = rp.data[b + 1 + i];
        if x != y && ((rp.flags & RE_ICASE) == 0 || !re_equiv(x, y, true)) { return false; }
    }
    return true;
}
fn vs_words(rp: RParse&, start: i64, right: i64, without: bool) {
    var end = start;
    for i in start..right {
        var found = false;
        for j in right..rp.words.len {
            if vs_same(rp, rp.words[i], rp.words[j]) { found = true; break; }
        }
        if found != without { rp.words[end] = rp.words[i]; end += 1; }
    }
    rp.words.resize(end);
}
// Keep each string prefix once. Edges in re_code are indexed by (parent,
// scalar), with a linked list for collisions. Zero denotes the trie root.
fn vs_key(c: i64, flags: i64) -> i64 {
    if (flags & RE_ICASE) == 0 { return c; }
    var key = c;
    var x = fold_next(c);
    while x != c { if x < key { key = x; } x = fold_next(x); }
    return key;
}
fn vs_bucket(base: i64, count: i64, parent: i64, cp: i64) -> i64 {
    return base + (parent * 65537 + cp) % count;
}
fn vs_edge(es: const Es&, bucket: i64, parent: i64, cp: i64) -> i64 {
    var p = es.re_code[bucket] as i64;
    while p > 0 {
        if es.re_code[p] == parent && es.re_code[p + 1] == cp { return p; }
        p = es.re_code[p + 2];
    }
    return 0;
}
fn vs_node(es: Es&, rp: const RParse&, ranges: const i64[:]) -> i64 {
    if rp.words.len == 0 {
        let st = re_list(es, ranges);
        return re_node(es, RN_CLASS, st, ranges.len / 2, 0, 0);
    }
    var choices: i64[>..] = [];
    var count: i64 = 0;
    var empty = false;
    for at in rp.words { count += rp.data[at]; }
    let base = es.re_code.len;
    for _i in count { es.re_code.push(0); }
    for at in rp.words {
        let n = rp.data[at];
        if n == 0 { empty = true; continue; }
        var parent: i64 = 0;
        for i in n {
            let index = if rp.back { at + n - i } else { at + 1 + i };
            let cp = vs_key(rp.data[index], rp.flags);
            let slot = vs_bucket(base, count, parent, cp);
            var p = vs_edge(es, slot, parent, cp);
            if p == 0 {
                p = es.re_code.len;
                es.re_code.push(parent as i32);
                es.re_code.push(cp as i32);
                es.re_code.push(es.re_code[slot]);
                es.re_code.push(0);
                es.re_code[slot] = p as i32;
            }
            parent = p;
        }
        es.re_code[parent + 3] = 1;
    }
    if count > 0 { choices.push(re_node(es, RN_WORDS, base, count, rp.flags, 0)); }
    if ranges.len > 0 {
        let st = re_list(es, ranges);
        choices.push(re_node(es, RN_CLASS, st, ranges.len / 2, 0, 0));
    }
    if empty { choices.push(re_node(es, RN_EMPTY, 0, 0, 0, 0)); }
    if choices.len == 1 { return choices[0]; }
    let st = re_list(es, choices[..]);
    return re_node(es, RN_ALT, st, choices.len, 0, 0);
}
// A class, after its opening bracket: its ranges go on rp.vs.
recursive fn vs_set(rp: RParse&) {
    var neg = false;
    if rp_peek(rp) == 94 { neg = true; rp.pos += 1; }
    let mark = rp.vs.len;
    let words = rp.words.len;
    var may = false;
    var first = true;
    var op: i64 = 0;   // '&' or '-' once one was seen; 1 for a union
    while !rp.err {
        let c = rp_peek(rp);
        if c < 0 { rp_err(rp, "Unterminated character class"); return; }
        if c == 93 { rp.pos += 1; break; }
        if !first && (c == '&' || c == '-') && rp_at(rp, rp.pos + 1) == c {
            if op != 0 && op != c { rp_err(rp, "Invalid set operation in character class"); return; }
            op = c;
            rp.pos += 2;
            if rp_peek(rp) == '&' { rp_err(rp, "Invalid character in character class"); return; }
            let m2 = rp.vs.len;
            let right = rp.words.len;
            let _one = vs_operand(rp);
            // Subtraction inherits the left operand, intersection requires both.
            if c == '&' { may = may && rp.may_strings; }
            vs_words(rp, words, right, c == '-');
            vs_combine(rp, mark, m2, c == '-');
            continue;
        }
        if op == '&' || op == '-' { rp_err(rp, "Invalid set operation in character class"); return; }
        if !first { op = 1; }
        let one = vs_operand(rp);
        may = may || rp.may_strings;
        if one && rp_peek(rp) == '-' && rp_at(rp, rp.pos + 1) != '-' {
            rp.pos += 1;
            let hi = vs_char(rp);
            let at = rp.vs.len - 1;
            if hi < rp.vs[at] { rp_err(rp, "Range out of order in character class"); return; }
            rp.vs[at] = hi;
            op = 1;
        }
        first = false;
    }
    rp.may_strings = may;
    if neg {
        if may { rp_err(rp, "Negated class may contain strings"); return; }
        vs_flip(rp, mark);
    }
}

fn rp_class(es: Es&, rp: RParse&) -> i64 {
    rp.pos += 1;
    if (rp.flags & RE_VSETS) != 0 {
        rp.vs.clear(); rp.words.clear(); rp.data.clear();
        vs_set(rp);
        // Membership uses binary search, including for simple unions.
        vs_tidy(rp.vs);
        return vs_node(es, rp, rp.vs[..]);
    }
    var neg: i64 = 0;
    if rp_peek(rp) == 94 { neg = 1; rp.pos += 1; }
    var r: i64[>..] = [];
    loop {
        let c = rp_peek(rp);
        if c < 0 { rp_err(rp, "Unterminated character class"); return -1; }
        if c == 93 { rp.pos += 1; break; }
        // nested class (v flag) — treat [ literally otherwise
        var lo: i64 = -1;
        if c == 92 {
            rp.pos += 1;
            let d = rp_peek(rp);
            if rp_class_escape(rp, d, r) {
                if rp_unicode(rp) && rp_peek(rp) == '-' && rp_at(rp, rp.pos + 1) != ']' { rp_err(rp, "Invalid class range"); return -1; }
                continue;
            }
            if d == 45 { rp.pos += 1; lo = 45; }
            else { lo = rp_char_escape(rp, true); }
        } else {
            rp.pos += 1;
            lo = c;
            if rp_unicode(rp) && c >= 0xD800 && c < 0xDC00 && rp_peek(rp) >= 0xDC00 && rp_peek(rp) < 0xE000 {
                lo = ((c - 0xD800) << 10) + (rp_peek(rp) - 0xDC00) + 0x10000;
                rp.pos += 1;
            }
        }
        if rp_peek(rp) == 45 && rp_at(rp, rp.pos + 1) != 93 && rp_at(rp, rp.pos + 1) >= 0 {
            let save = rp.pos;
            rp.pos += 1;
            var hi: i64 = -1;
            let e = rp_peek(rp);
            if e == 92 {
                rp.pos += 1;
                let d = rp_peek(rp);
                var tmp: i64[>..] = [];
                if rp_class_escape(rp, d, tmp) {
                    if rp_unicode(rp) { rp_err(rp, "Invalid class range"); return -1; }
                    // [a-\d]: literal '-' in annex B
                    r.push(lo); r.push(lo); r.push(45); r.push(45);
                    for x in tmp { r.push(x); }
                    continue;
                }
                hi = rp_char_escape(rp, true);
            } else {
                rp.pos += 1;
                hi = e;
                if rp_unicode(rp) && e >= 0xD800 && e < 0xDC00 && rp_peek(rp) >= 0xDC00 && rp_peek(rp) < 0xE000 {
                    hi = ((e - 0xD800) << 10) + (rp_peek(rp) - 0xDC00) + 0x10000;
                    rp.pos += 1;
                }
            }
            if hi < lo { rp_err(rp, "Range out of order in character class"); return -1; }
            let _s = save;
            r.push(lo); r.push(hi);
            continue;
        }
        r.push(lo); r.push(lo);
    }
    vs_tidy(r);
    let st = re_list(es, r[..]);
    return re_node(es, RN_CLASS, st, r.len / 2, neg, 0);
}

fn rp_atom_escape(es: Es&, rp: RParse&) -> i64 {
    rp.pos += 1;
    let c = rp_peek(rp);
    var r: i64[>..] = [];
    rp.words.clear(); rp.data.clear();
    if rp_class_escape(rp, c, r) {
        vs_tidy(r);
        if rp.words.len > 0 { return vs_node(es, rp, r[..]); }
        let st = re_list(es, r[..]);
        return re_node(es, RN_CLASS, st, r.len / 2, 0, 0);
    }
    if c >= 49 && c <= 57 {
        let save = rp.pos;
        let n = rp_digits(rp);
        if n <= rp.total_caps || rp_unicode(rp) {
            if n > rp.total_caps { rp_err(rp, "Invalid escape"); return -1; }
            return re_node(es, RN_BACKREF, n, 0, 0, 0);
        }
        rp.pos = save;
        if c >= 56 { rp.pos += 1; return re_node(es, RN_CHAR, c, 0, 0, 0); }
    }
    if c == 107 && (rp.has_names || rp_unicode(rp)) {
        rp.pos += 1;
        if rp_peek(rp) != 60 { rp_err(rp, "Invalid named reference"); return -1; }
        rp.pos += 1;
        let name = rp_group_name(es, rp);
        if name < 0 { rp_err(rp, "Invalid named reference"); return -1; }
        return re_node(es, RN_NAMED_BACKREF, name, 0, 0, 0);
    }
    let cp = rp_char_escape(rp, false);
    return re_node(es, RN_CHAR, cp, 0, 0, 0);
}

// Compile pattern; returns program index (into re_progs / RP_STRIDE) or -1 with error message in es.buf.
fn re_compile(es: Es&, src: i64, flags: i64) -> i64 {
    let key = (src as u64) * 1024 + (flags as u64);
    let cached = es.re_prog_cache.get(key);
    if cached { return cached; }
    var rp = RParse {};
    for u in str_units(es, src) { rp.pat.push(u); }
    rp.flags = flags;
    rp.names.push(-1);
    rp_count_groups(rp);
    let code_mark = es.re_code.len;
    es.re_mods = flags;
    let root = rp_disjunction(es, rp);
    if !rp.err && rp.pos < rp.pat.len { rp_err(rp, "Unmatched ')'"); }
    if rp.err {
        let flag_text = re_flags_string(es, flags);
        es.buf.clear();
        es.buf.append("Invalid regular expression: /");
        str_utf8(es, src, es.buf);
        es.buf.push('/');
        str_utf8(es, flag_text, es.buf);
        es.buf.append(": ");
        es.buf.append(rp.msg[..]);
        es.re_code.resize(code_mark);
        return -1;
    }
    while rp.names.len < rp.ncap { rp.names.push(-1); }
    // resolve named backrefs: walk nodes created in this compile
    re_fix_named(es, root, rp.names[..]);
    let names_start = re_list(es, rp.names[..]);
    var first = re_first_char(es, root);
    if first < 0 { first = re_start_hint(es, root); }
    if (flags & (RE_UNICODE | RE_VSETS)) != 0 && first >= 0xDC00 && first < 0xE000 { first = -1; }
    var lit_start: i64 = 0;
    var lit_len: i64 = 0;
    if rp.ncap == 1 && (flags & (RE_UNICODE | RE_VSETS | RE_ICASE)) == 0 && es.re_code[root] == RN_SEQ {
        let sl = es.re_code[root + 1];
        let sn = es.re_code[root + 2];
        var si: i64 = 0;
        var anchored = false;
        if sn >= 2 && es.re_code[es.re_code[sl]] == RN_BOL && (flags & RE_MULTI) == 0 {
            anchored = true;
            si = 1;
        }
        var ok_lit = sn - si >= 2;
        if ok_lit {
            for k in si..sn {
                if es.re_code[es.re_code[sl + k]] != RN_CHAR { ok_lit = false; break; }
            }
        }
        if ok_lit {
            lit_start = es.re_code.len;
            for k in si..sn { es.re_code.push(es.re_code[es.re_code[sl + k] + 1]); }
            lit_len = if anchored { -(sn - si) } else { sn - si };
        }
    }
    let id = es.re_progs.len / RP_STRIDE;
    es.re_progs.push(root as i32);
    es.re_progs.push(rp.ncap as i32);
    es.re_progs.push(flags as i32);
    es.re_progs.push(names_start as i32);
    es.re_progs.push(first as i32);
    var hn: i32 = 0;
    if rp.has_names { hn = 1; }
    es.re_progs.push(hn);
    es.re_progs.push(lit_start as i32);
    es.re_progs.push(lit_len as i32);
    if es.re_prog_cache.count < 4096 { es.re_prog_cache.insert(key, id); }
    return id;
}
recursive fn re_fix_named(es: Es&, n: i64, names: const i64[:]) {
    let k = es.re_code[n];
    if k == RN_NAMED_BACKREF {
        let nm = es.re_code[n + 1];
        var indices: i64[>..] = [];
        for x, i in names { if x == nm { indices.push(i); } }
        es.re_code[n] = RN_BACKREF as i32;
        es.re_code[n + 1] = 0;
        if indices.len == 1 { es.re_code[n + 1] = indices[0] as i32; }
        if indices.len > 1 {
            let start = re_list(es, indices[..]);
            es.re_code[n + 2] = start as i32;
            es.re_code[n + 3] = indices.len as i32;
        }
        return;
    }
    if k == RN_SEQ || k == RN_ALT {
        let l = es.re_code[n + 1];
        for i in es.re_code[n + 2] { re_fix_named(es, es.re_code[l + i], names); }
        return;
    }
    if k == RN_GROUP { re_fix_named(es, es.re_code[n + 2], names); return; }
    if k == RN_REPEAT { re_fix_named(es, es.re_code[n + 4], names); return; }
    if k == RN_LOOK { re_fix_named(es, es.re_code[n + 3], names); return; }
}
// A mandatory first character is cheap to search for. For alternatives
// and optional prefixes, record the union of possible ASCII starts. The
// matcher still handles every non-ASCII candidate, including surrogate pairs.
const RE_AT_START: i64 = -2;
struct RHead {
    bits: i64[4] = [0; 4],
    any: bool = false,
    anchored: bool = false,
    consumes: bool = false,
    left: i64 = 32,
}

// Return whether this prefix could match without consuming a character.
// Bail out for lookaround, backreferences and large expression trees.
recursive fn re_head(es: const Es&, nd: i64, h: RHead&) -> bool {
    if h.any || h.left <= 0 { h.any = true; return false; }
    h.left -= 1;
    let kind = es.re_code[nd];
    if kind == RN_EMPTY || kind == RN_WORDB || kind == RN_NWORDB { return true; }
    if kind == RN_BOL && (es.re_code[nd + 4] & RE_MULTI) == 0 { h.anchored = true; return false; }
    if kind == RN_GROUP { return re_head(es, es.re_code[nd + 2], h); }
    if kind == RN_REPEAT {
        let empty = re_head(es, es.re_code[nd + 4], h);
        return empty || es.re_code[nd + 1] == 0;
    }
    if kind == RN_SEQ || kind == RN_ALT {
        let l = es.re_code[nd + 1];
        var empty = false;
        for i in es.re_code[nd + 2] {
            let zero = re_head(es, es.re_code[l + i], h);
            if h.any || (kind == RN_SEQ && !zero) { return false; }
            if zero { empty = true; }
        }
        return empty || kind == RN_SEQ;
    }
    if kind == RN_CHAR {
        let x = es.re_code[nd + 1];
        h.consumes = true;
        if x < 128 { h.bits[x >> 5] |= 1 << (x & 31); }
        if (es.re_code[nd + 4] & RE_ICASE) != 0 {
            let unicode = (es.re_code[nd + 4] & (RE_UNICODE | RE_VSETS)) != 0;
            let c = if unicode && x == 0x17f { 115 } else if unicode && x == 0x212a { 107 } else { lower_unit(x) };
            if c >= 97 && c <= 122 {
                h.bits[c >> 5] |= 1 << (c & 31);
                h.bits[(c - 32) >> 5] |= 1 << (c & 31);
            }
        }
        return false;
    }
    if kind == RN_CLASS {
        h.consumes = true;
        for c in 128 {
            if re_class_match(es, nd, c) { h.bits[c >> 5] |= 1 << (c & 31); }
        }
        return false;
    }
    h.any = true;
    return false;
}

fn re_start_hint(es: Es&, root: i64) -> i64 {
    var head = RHead {};
    if re_head(es, root, head) || head.any { return -1; }
    if head.anchored { return if head.consumes { -1 } else { RE_AT_START }; }
    if !head.consumes { return -1; }
    let at = es.re_code.len;
    for bits in head.bits { es.re_code.push(bits as! i32); }
    return -3 - at;
}

recursive fn re_first_char(es: Es&, n: i64) -> i64 {
    let k = es.re_code[n];
    if k == RN_CHAR && (es.re_code[n + 4] & RE_ICASE) != 0 { return -1; }
    if k == RN_CHAR { let c = es.re_code[n + 1]; if c < 0x10000 { return c; } return -1; }
    if k == RN_SEQ { return re_first_char(es, es.re_code[es.re_code[n + 1]]); }
    if k == RN_GROUP { return re_first_char(es, es.re_code[n + 2]); }
    if k == RN_REPEAT && es.re_code[n + 1] > 0 { return re_first_char(es, es.re_code[n + 4]); }
    return -1;
}

// ---------------------------------------------------------------------------
// Matcher

fn re_unit(es: const Es&, pos: i64) -> i64 { return es.units[es.re_s_start + pos] as i64; }
fn re_read(es: const Es&, pos: i64) -> i64, i64 {
    let c = re_unit(es, pos);
    if (es.re_flags & (RE_UNICODE | RE_VSETS)) != 0 && c >= 0xD800 && c < 0xDC00 && pos + 1 < es.re_s_len {
        let d = re_unit(es, pos + 1);
        if d >= 0xDC00 && d < 0xE000 { return ((c - 0xD800) << 10) + (d - 0xDC00) + 0x10000, 2; }
    }
    return c, 1;
}
// Unicode ignoreCase uses simple folds (never a multi-character expansion).
fn fold_next(c: i64) -> i64 {
    let t = FOLD_NEXT[..];
    var lo: i64 = 0;
    var hi = t.len / 6;
    while lo < hi {
        let mid = (lo + hi) / 2;
        let key = case_number(t, mid * 6);
        if c < key { hi = mid; }
        else if c > key { lo = mid + 1; }
        else { return case_number(t, mid * 6 + 3); }
    }
    return c;
}
fn re_equiv(a: i64, b: i64, unicode: bool) -> bool {
    if !unicode || (a < 128 && b < 128) { return lower_unit(a) == lower_unit(b); }
    var cp = a;
    loop {
        if cp == b { return true; }
        cp = fold_next(cp);
        if cp == a { return false; }
    }
}
fn re_is_word(c: i64, folded: bool) -> bool { return (folded && (c == 0x17f || c == 0x212a)) || (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c == 95; }
fn re_is_lt(c: i64) -> bool { return c == 10 || c == 13 || c == 0x2028 || c == 0x2029; }

fn re_in_ranges(es: const Es&, st: i64, n: i64, c: i64) -> bool {
    var lo: i64 = 0;
    var hi = n;
    while lo < hi {
        let mid = (lo + hi) / 2;
        if c > es.re_code[st + mid * 2 + 1] { lo = mid + 1; }
        else if c < es.re_code[st + mid * 2] { hi = mid; }
        else { return true; }
    }
    return false;
}
fn re_class_match(es: const Es&, nd: i64, c: i64) -> bool {
    let st = es.re_code[nd + 1];
    let n = es.re_code[nd + 2];
    var hit = re_in_ranges(es, st, n, c);
    if !hit && (es.re_code[nd + 4] & RE_ICASE) != 0 {
        let unicode = (es.re_code[nd + 4] & (RE_UNICODE | RE_VSETS)) != 0;
        if unicode && (c >= 128 || c == 'k' || c == 'K' || c == 's' || c == 'S') {
            var cp = fold_next(c);
            while cp != c {
                if re_in_ranges(es, st, n, cp) { hit = true; break; }
                cp = fold_next(cp);
            }
        } else {
            let l = lower_unit(c);
            let u = upper_unit(c);
            hit = (l != c && re_in_ranges(es, st, n, l)) || (u != c && re_in_ranges(es, st, n, u));
        }
    }
    if es.re_code[nd + 3] != 0 { return !hit; }
    return hit;
}
// Single-character node test at pos. Returns width or -1.
// Is this atom always exactly one character, with no captures?
recursive fn re_is_single(es: const Es&, nd: i64) -> bool {
    let k = es.re_code[nd];
    if k == RN_CHAR || k == RN_ANY || k == RN_CLASS { return true; }
    if k == RN_GROUP { return es.re_code[nd + 1] < 0 && re_is_single(es, es.re_code[nd + 2]); }
    if k == RN_SEQ { return es.re_code[nd + 2] == 1 && re_is_single(es, es.re_code[es.re_code[nd + 1]]); }
    if k == RN_ALT {
        for i in es.re_code[nd + 2] { if !re_is_single(es, es.re_code[es.re_code[nd + 1] + i]) { return false; } }
        return true;
    }
    return false;
}
fn re_next_point(es: const Es&, pos: i64) -> i64, i64 {
    var at = pos;
    if es.re_back {
        if at == 0 { return -1, 0; }
        at -= 1;
        if at > 0 && (es.re_flags & (RE_UNICODE | RE_VSETS)) != 0 {
            let lo = re_unit(es, at);
            let hi = re_unit(es, at - 1);
            if lo >= 0xdc00 && lo < 0xe000 && hi >= 0xd800 && hi < 0xdc00 { at -= 1; }
        }
    }
    if at >= es.re_s_len { return -1, 0; }
    return re_read(es, at);
}
recursive fn re_single(es: const Es&, nd: i64, pos: i64) -> i64 {
    let kd = es.re_code[nd];
    if kd == RN_GROUP { return re_single(es, es.re_code[nd + 2], pos); }
    if kd == RN_SEQ { return re_single(es, es.re_code[es.re_code[nd + 1]], pos); }
    if kd == RN_ALT {
        for i in es.re_code[nd + 2] {
            let w = re_single(es, es.re_code[es.re_code[nd + 1] + i], pos);
            if w >= 0 { return w; }
        }
        return -1;
    }
    let c, w = re_next_point(es, pos);
    if w == 0 { return -1; }
    let k = es.re_code[nd];
    if k == RN_CHAR {
        let want = es.re_code[nd + 1];
        if c == want { return w; }
        if (es.re_code[nd + 4] & RE_ICASE) != 0 && re_equiv(c, want, (es.re_flags & (RE_UNICODE | RE_VSETS)) != 0) { return w; }
        return -1;
    }
    if k == RN_ANY {
        if (es.re_code[nd + 4] & RE_DOTALL) == 0 && re_is_lt(c) { return -1; }
        return w;
    }
    if re_class_match(es, nd, c) { return w; }
    return -1;
}

fn re_push_k(es: Es&, kind: i64, a: i64, b: i64, c: i64, next: i64) -> i64 {
    let k = es.re_stack.len;
    es.re_stack.push(kind);
    es.re_stack.push(a);
    es.re_stack.push(b);
    es.re_stack.push(c);
    es.re_stack.push(next);
    return k;
}

// Match node `nd` at `pos`, then continuation `k`. Nesting is bounded so a
// pathological pattern fails to match instead of exhausting the call stack.
recursive fn re_m(es: Es&, nd: i64, pos: i64, k: i64) -> bool {
    if es.re_depth > RE_DEPTH_LIMIT { es.re_steps = RE_STEP_LIMIT + 1; return false; }
    es.re_depth += 1;
    let r = re_m_node(es, nd, pos, k);
    es.re_depth -= 1;
    return r;
}
recursive fn re_m_node(es: Es&, nd: i64, pos: i64, k: i64) -> bool {
    es.re_steps += 1;
    if es.re_steps > RE_STEP_LIMIT { return false; }
    let kind = es.re_code[nd];
    if kind == RN_CHAR || kind == RN_ANY || kind == RN_CLASS {
        let w = re_single(es, nd, pos);
        if w < 0 { return false; }
        return re_k(es, k, if es.re_back { pos - w } else { pos + w });
    }
    if kind == RN_WORDS {
        let base = es.re_code[nd + 1];
        let count = es.re_code[nd + 2];
        let flags = es.re_code[nd + 3];
        let mark = es.re_ends.len;
        var parent: i64 = 0;
        var at = pos;
        loop {
            let c, w = re_next_point(es, at);
            if w == 0 { break; }
            let cp = vs_key(c, flags);
            parent = vs_edge(es, vs_bucket(base, count, parent, cp), parent, cp);
            if parent == 0 { break; }
            if es.re_back { at -= w; } else { at += w; }
            if es.re_code[parent + 3] != 0 { es.re_ends.push(at); }
        }
        // Try the longest matching prefix first, then shorter alternatives.
        while es.re_ends.len > mark && es.re_steps <= RE_STEP_LIMIT {
            let end = es.re_ends[es.re_ends.len - 1];
            es.re_ends.resize(es.re_ends.len - 1);
            if re_k(es, k, end) { es.re_ends.resize(mark); return true; }
        }
        es.re_ends.resize(mark);
        return false;
    }
    if kind == RN_SEQ {
        let l = es.re_code[nd + 1];
        let n = es.re_code[nd + 2];
        if !es.re_back {
            var idx: i64 = 0;
            var cur = pos;
            while idx < n {
                let child = es.re_code[l + idx];
                let ck = es.re_code[child];
                if ck == RN_CHAR || ck == RN_ANY || ck == RN_CLASS {
                    let w = re_single(es, child, cur);
                    if w < 0 { return false; }
                    cur += w;
                    idx += 1;
                } else if ck == RN_BOL {
                    if !(cur == 0 || ((es.re_code[child + 4] & RE_MULTI) != 0 && re_is_lt(re_unit(es, cur - 1)))) { return false; }
                    idx += 1;
                } else if ck == RN_EOL {
                    if cur != es.re_s_len && !((es.re_code[child + 4] & RE_MULTI) != 0 && re_is_lt(re_unit(es, cur))) {
                        if es.re_code[child + 1] != 'Z' { return false; }
                        let left = es.re_s_len - cur;
                        if !((left == 1 && re_is_lt(re_unit(es, cur))) || (left == 2 && re_unit(es, cur) == 13 && re_unit(es, cur + 1) == 10)) { return false; }
                    }
                    idx += 1;
                } else {
                    break;
                }
            }
            es.re_steps += idx;
            if idx >= n { return re_k(es, k, cur); }
            if idx == n - 1 { return re_m(es, es.re_code[l + idx], cur, k); }
            let mark = es.re_stack.len;
            let nk = re_push_k(es, RK_SEQ, nd, idx + 1, 0, k);
            let r = re_m(es, es.re_code[l + idx], cur, nk);
            es.re_stack.resize(mark);
            return r;
        }
        let mark = es.re_stack.len;
        let nk = re_push_k(es, RK_SEQ, nd, 1, 0, k);
        let first = l + n - 1;
        let r = re_m(es, es.re_code[first], pos, nk);
        es.re_stack.resize(mark);
        return r;
    }
    if kind == RN_ALT {
        let l = es.re_code[nd + 1];
        let n = es.re_code[nd + 2];
        for i in n {
            if re_m(es, es.re_code[l + i], pos, k) { return true; }
            if es.re_steps > RE_STEP_LIMIT { return false; }
        }
        return false;
    }
    if kind == RN_GROUP {
        let cap = es.re_code[nd + 1];
        if cap < 0 { return re_m(es, es.re_code[nd + 2], pos, k); }
        let mark = es.re_stack.len;
        let nk = re_push_k(es, RK_GROUP_END, cap, pos, 0, k);
        let r = re_m(es, es.re_code[nd + 2], pos, nk);
        es.re_stack.resize(mark);
        return r;
    }
    if kind == RN_REPEAT { return re_rep(es, nd, 0, pos, k); }
    if kind == RN_BOL {
        if pos == 0 { return re_k(es, k, pos); }
        if (es.re_code[nd + 4] & RE_MULTI) != 0 && re_is_lt(re_unit(es, pos - 1)) { return re_k(es, k, pos); }
        return false;
    }
    if kind == RN_EOL {
        if pos == es.re_s_len { return re_k(es, k, pos); }
        if es.re_code[nd + 1] == 'Z' {
            // The final sequence may be CRLF. Matching immediately
            // before its LF also leaves one final line terminator.
            let left = es.re_s_len - pos;
            if (left == 1 && re_is_lt(re_unit(es, pos))) ||
               (left == 2 && re_unit(es, pos) == 13 && re_unit(es, pos + 1) == 10) {
                return re_k(es, k, pos);
            }
        }
        if (es.re_code[nd + 4] & RE_MULTI) != 0 && re_is_lt(re_unit(es, pos)) { return re_k(es, k, pos); }
        return false;
    }
    if kind == RN_WORDB || kind == RN_NWORDB {
        let folded = (es.re_flags & (RE_UNICODE | RE_VSETS)) != 0 && (es.re_code[nd + 4] & RE_ICASE) != 0;
        let a = pos > 0 && re_is_word(re_unit(es, pos - 1), folded);
        let b = pos < es.re_s_len && re_is_word(re_unit(es, pos), folded);
        let at = a != b;
        if (kind == RN_WORDB) == at { return re_k(es, k, pos); }
        return false;
    }
    if kind == RN_BACKREF {
        var n = es.re_code[nd + 1];
        // Alternatives may use the same name. Only one capture can be live.
        if es.re_code[nd + 3] > 0 {
            let start = es.re_code[nd + 2];
            for i in es.re_code[nd + 3] {
                let idx = es.re_code[start + i];
                if es.re_caps[idx * 2] >= 0 { n = idx; break; }
            }
        }
        let s = es.re_caps[n * 2];
        let e = es.re_caps[n * 2 + 1];
        if s < 0 || e < 0 { return re_k(es, k, pos); }
        let len = e - s;
        let start = if es.re_back { pos - len } else { pos };
        if start < 0 || start + len > es.re_s_len { return false; }
        for i in len {
            let a = re_unit(es, s + i);
            let b = re_unit(es, start + i);
            if a != b {
                if (es.re_code[nd + 4] & RE_ICASE) == 0 || !re_equiv(a, b, (es.re_flags & (RE_UNICODE | RE_VSETS)) != 0) { return false; }
            }
        }
        return re_k(es, k, if es.re_back { start } else { pos + len });
    }
    if kind == RN_LOOK {
        let behind = es.re_code[nd + 1] != 0;
        let neg = es.re_code[nd + 2] != 0;
        let child = es.re_code[nd + 3];
        let mark = es.re_stack.len;
        let sv = es.re_saved.len;
        let nc = es.re_caps.len;
        for i in nc { es.re_saved.push(es.re_caps[i]); }
        // A lookaround selects its own matching direction, including when
        // nested in the opposite kind of assertion. Alternatives stay ordered.
        let old_direction = es.re_back;
        es.re_back = behind;
        let nk = re_push_k(es, RK_TRUE, 0, 0, 0, -1);
        let hit = re_m(es, child, pos, nk);
        es.re_back = old_direction;
        es.re_stack.resize(mark);
        if neg {
            for i in nc { es.re_caps[i] = es.re_saved[sv + i]; }
            es.re_saved.resize(sv);
            if hit { return false; }
            return re_k(es, k, pos);
        }
        if !hit { for i in nc { es.re_caps[i] = es.re_saved[sv + i]; } es.re_saved.resize(sv); return false; }
        if re_k(es, k, pos) { es.re_saved.resize(sv); return true; }
        for i in nc { es.re_caps[i] = es.re_saved[sv + i]; }
        es.re_saved.resize(sv);
        return false;
    }
    return re_k(es, k, pos);
}

recursive fn re_k(es: Es&, k: i64, pos: i64) -> bool {
    if k < 0 { es.re_end = pos; return true; }
    let kind = es.re_stack[k];
    let a = es.re_stack[k + 1];
    let b = es.re_stack[k + 2];
    let c = es.re_stack[k + 3];
    let next = es.re_stack[k + 4];
    if kind == RK_SEQ {
        let l = es.re_code[a + 1];
        let n = es.re_code[a + 2];
        if !es.re_back {
            var idx = b;
            var cur = pos;
            while idx < n {
                let child = es.re_code[l + idx];
                let ck = es.re_code[child];
                if ck == RN_CHAR || ck == RN_ANY || ck == RN_CLASS {
                    let w = re_single(es, child, cur);
                    if w < 0 { return false; }
                    cur += w;
                    idx += 1;
                } else if ck == RN_BOL {
                    if !(cur == 0 || ((es.re_code[child + 4] & RE_MULTI) != 0 && re_is_lt(re_unit(es, cur - 1)))) { return false; }
                    idx += 1;
                } else if ck == RN_EOL {
                    if cur != es.re_s_len && !((es.re_code[child + 4] & RE_MULTI) != 0 && re_is_lt(re_unit(es, cur))) {
                        if es.re_code[child + 1] != 'Z' { return false; }
                        let left = es.re_s_len - cur;
                        if !((left == 1 && re_is_lt(re_unit(es, cur))) || (left == 2 && re_unit(es, cur) == 13 && re_unit(es, cur + 1) == 10)) { return false; }
                    }
                    idx += 1;
                } else {
                    break;
                }
            }
            es.re_steps += idx - b;
            if idx >= n { return re_k(es, next, cur); }
            if idx == n - 1 { return re_m(es, es.re_code[l + idx], cur, next); }
            let mark = es.re_stack.len;
            let nk = re_push_k(es, RK_SEQ, a, idx + 1, 0, next);
            let r = re_m(es, es.re_code[l + idx], cur, nk);
            es.re_stack.resize(mark);
            return r;
        }
        let index = n - 1 - b;
        let child = es.re_code[l + index];
        if b == n - 1 { return re_m(es, child, pos, next); }
        let mark = es.re_stack.len;
        let nk = re_push_k(es, RK_SEQ, a, b + 1, 0, next);
        let r = re_m(es, child, pos, nk);
        es.re_stack.resize(mark);
        return r;
    }
    if kind == RK_GROUP_END {
        let os = es.re_caps[a * 2];
        let oe = es.re_caps[a * 2 + 1];
        es.re_caps[a * 2] = if es.re_back { pos } else { b };
        es.re_caps[a * 2 + 1] = if es.re_back { b } else { pos };
        if re_k(es, next, pos) { return true; }
        es.re_caps[a * 2] = os;
        es.re_caps[a * 2 + 1] = oe;
        return false;
    }
    if kind == RK_REPEAT {
        let min = es.re_code[a + 1];
        if pos == c && b > min { return false; }
        return re_rep(es, a, b, pos, next);
    }
    if kind == RK_TRUE { return true; }
    return false;
}

recursive fn re_rep(es: Es&, nd: i64, count: i64, pos: i64, k: i64) -> bool {
    let min = es.re_code[nd + 1];
    let max = es.re_code[nd + 2];
    let greedy = es.re_code[nd + 3] != 0;
    let child = es.re_code[nd + 4];
    if count == 0 && re_is_single(es, child) {
        if !es.re_back && (es.re_flags & (RE_UNICODE | RE_VSETS)) == 0 {
            // Fixed-width UTF-16 fast path: avoid pushing every position onto es.re_ends.
            var p = pos;
            var n: i64 = 0;
            while max < 0 || n < max {
                let w = re_single(es, child, p);
                if w < 0 { break; }
                p += 1;
                n += 1;
            }
            if n < min { return false; }
            if greedy {
                if k < 0 { es.re_end = p; return true; }
                var i = n;
                while i >= min {
                    if re_k(es, k, pos + i) { return true; }
                    if es.re_steps > RE_STEP_LIMIT { return false; }
                    es.re_steps += 1;
                    i -= 1;
                }
                return false;
            }
            var i = min;
            while i <= n {
                if re_k(es, k, pos + i) { return true; }
                if es.re_steps > RE_STEP_LIMIT { return false; }
                es.re_steps += 1;
                i += 1;
            }
            return false;
        }
        // iterative fast path: record end positions on es.re_ends
        let eb = es.re_ends.len;
        es.re_ends.push(pos);
        var p = pos;
        while max < 0 || es.re_ends.len - eb - 1 < max {
            let w = re_single(es, child, p);
            if w < 0 { break; }
            if es.re_back { p -= w; } else { p += w; }
            es.re_ends.push(p);
        }
        let n = es.re_ends.len - eb - 1;
        if n < min { es.re_ends.resize(eb); return false; }
        if greedy {
            var i = n;
            while i >= min {
                if re_k(es, k, es.re_ends[eb + i]) { es.re_ends.resize(eb); return true; }
                if es.re_steps > RE_STEP_LIMIT { es.re_ends.resize(eb); return false; }
                es.re_steps += 1;
                i -= 1;
            }
            es.re_ends.resize(eb);
            return false;
        }
        var i = min;
        while i <= n {
            if re_k(es, k, es.re_ends[eb + i]) { es.re_ends.resize(eb); return true; }
            if es.re_steps > RE_STEP_LIMIT { es.re_ends.resize(eb); return false; }
            es.re_steps += 1;
            i += 1;
        }
        es.re_ends.resize(eb);
        return false;
    }
    // captures inside the quantified atom reset for each iteration
    let cs = es.re_code[nd + 5];
    let ce = es.re_code[nd + 6];
    let sv = es.re_saved.len;
    if ce > cs {
        for i in cs..ce { es.re_saved.push(es.re_caps[i * 2]); es.re_saved.push(es.re_caps[i * 2 + 1]); }
    }
    let nsv = es.re_saved.len - sv;
    let can_more = max < 0 || count < max;
    if count < min {
        let mark = es.re_stack.len;
        let nk = re_push_k(es, RK_REPEAT, nd, count + 1, pos, k);
        for i in cs..ce { es.re_caps[i * 2] = -1; es.re_caps[i * 2 + 1] = -1; }
        let r = re_m(es, child, pos, nk);
        es.re_stack.resize(mark);
        if !r { for i in nsv { es.re_caps[cs * 2 + i] = es.re_saved[sv + i]; } }
        es.re_saved.resize(sv);
        return r;
    }
    if greedy {
        if can_more {
            let mark = es.re_stack.len;
            let nk = re_push_k(es, RK_REPEAT, nd, count + 1, pos, k);
            for i in cs..ce { es.re_caps[i * 2] = -1; es.re_caps[i * 2 + 1] = -1; }
            let r = re_m(es, child, pos, nk);
            es.re_stack.resize(mark);
            if r { es.re_saved.resize(sv); return true; }
            for i in nsv { es.re_caps[cs * 2 + i] = es.re_saved[sv + i]; }
        }
        es.re_saved.resize(sv);
        return re_k(es, k, pos);
    }
    es.re_saved.resize(sv);
    if re_k(es, k, pos) { return true; }
    if !can_more { return false; }
    let sv2 = es.re_saved.len;
    for i in cs..ce { es.re_saved.push(es.re_caps[i * 2]); es.re_saved.push(es.re_caps[i * 2 + 1]); }
    let mark = es.re_stack.len;
    let nk = re_push_k(es, RK_REPEAT, nd, count + 1, pos, k);
    for i in cs..ce { es.re_caps[i * 2] = -1; es.re_caps[i * 2 + 1] = -1; }
    let r = re_m(es, child, pos, nk);
    es.re_stack.resize(mark);
    if !r { for i in nsv { es.re_caps[cs * 2 + i] = es.re_saved[sv2 + i]; } }
    es.re_saved.resize(sv2);
    return r;
}

// Run program on string s from index `from`. Returns match start or -1; captures in es.re_caps.
fn re_exec_at(es: Es&, prog: i64, s: i64, from: i64, sticky: bool) -> i64 {
    let base = prog * RP_STRIDE;
    let root = es.re_progs[base];
    let ncap = es.re_progs[base + 1];
    let first = es.re_progs[base + 4];
    es.re_flags = es.re_progs[base + 2];
    es.re_s_start = es.strs[s].start;
    es.re_s_len = es.strs[s].len;
    es.re_ncap = ncap;
    es.re_steps = 0;
    es.re_depth = 0;
    es.re_stack.clear();
    var st = from;
    if (es.re_flags & (RE_UNICODE | RE_VSETS)) != 0 && st > 0 && st < es.re_s_len {
        let c = re_unit(es, st);
        if c >= 0xDC00 && c < 0xE000 {
            let prev = re_unit(es, st - 1);
            if prev >= 0xD800 && prev < 0xDC00 { st -= 1; }
        }
    }
    if first == RE_AT_START && st != 0 { return -1; }
    es.re_caps.resize(ncap * 2, -1);
    let lit_len = es.re_progs[base + 7] as i64;
    if lit_len != 0 {
        let lit_start = es.re_progs[base + 6] as i64;
        if lit_len < 0 {
            let ln = -lit_len;
            if st != 0 || ln > es.re_s_len { return -1; }
            let u0 = es.re_s_start;
            for k in ln {
                if (es.units[u0 + k] as i64) != (es.re_code[lit_start + k] as i64) { return -1; }
            }
            es.re_caps[0] = 0;
            es.re_caps[1] = ln;
            return 0;
        }
        let lim = es.re_s_len - lit_len;
        if st > lim { return -1; }
        let u0 = es.re_s_start;
        let c0 = es.re_code[lit_start] as i64;
        if sticky {
            for k in lit_len {
                if (es.units[u0 + st + k] as i64) != (es.re_code[lit_start + k] as i64) { return -1; }
            }
            es.re_caps[0] = st;
            es.re_caps[1] = st + lit_len;
            return st;
        }
        while st <= lim {
            while st <= lim && (es.units[u0 + st] as i64) != c0 { st += 1; }
            if st > lim { return -1; }
            var matched = true;
            for k in 1..lit_len {
                if (es.units[u0 + st + k] as i64) != (es.re_code[lit_start + k] as i64) { matched = false; break; }
            }
            if matched {
                es.re_caps[0] = st;
                es.re_caps[1] = st + lit_len;
                return st;
            }
            st += 1;
        }
        return -1;
    }
    if ncap == 1 && (es.re_flags & (RE_UNICODE | RE_VSETS)) == 0 {
        let rk = es.re_code[root];
        if rk == RN_CHAR || rk == RN_CLASS {
            if rk == RN_CHAR && (es.re_flags & RE_ICASE) == 0 && first >= 0 && !sticky {
                let u0 = es.re_s_start;
                while st < es.re_s_len && (es.units[u0 + st] as i64) != first { st += 1; }
                if st >= es.re_s_len { return -1; }
                es.re_caps[0] = st;
                es.re_caps[1] = st + 1;
                return st;
            }
            while st < es.re_s_len {
                if first < RE_AT_START && !sticky {
                    let mask = -3 - first;
                    while st < es.re_s_len {
                        let c = re_unit(es, st);
                        if c >= 128 || (es.re_code[mask + (c >> 5)] & (1 << (c & 31))) != 0 { break; }
                        st += 1;
                    }
                    if st >= es.re_s_len { return -1; }
                } else if first >= 0 && !sticky {
                    while st < es.re_s_len && re_unit(es, st) != first { st += 1; }
                    if st >= es.re_s_len { return -1; }
                }
                if re_single(es, root, st) >= 0 {
                    es.re_caps[0] = st;
                    es.re_caps[1] = st + 1;
                    return st;
                }
                if sticky { return -1; }
                st += 1;
            }
            return -1;
        }
        if rk == RN_REPEAT {
            let rmin = es.re_code[root + 1];
            let rmax = es.re_code[root + 2];
            let rgreedy = es.re_code[root + 3] != 0;
            let rchild = es.re_code[root + 4];
            if rmin >= 1 && rgreedy && re_is_single(es, rchild) {
                while st < es.re_s_len {
                    if first < RE_AT_START && !sticky {
                        let mask = -3 - first;
                        while st < es.re_s_len {
                            let c = re_unit(es, st);
                            if c >= 128 || (es.re_code[mask + (c >> 5)] & (1 << (c & 31))) != 0 { break; }
                            st += 1;
                        }
                        if st >= es.re_s_len { return -1; }
                    } else if first >= 0 && !sticky {
                        while st < es.re_s_len && re_unit(es, st) != first { st += 1; }
                        if st >= es.re_s_len { return -1; }
                    }
                    var p = st;
                    var n: i64 = 0;
                    while p < es.re_s_len && (rmax < 0 || n < rmax) && re_single(es, rchild, p) >= 0 {
                        p += 1;
                        n += 1;
                    }
                    if n >= rmin {
                        es.re_caps[0] = st;
                        es.re_caps[1] = p;
                        return st;
                    }
                    if sticky { return -1; }
                    st = if n > 0 { p } else { st + 1 };
                }
                return -1;
            }
        }
    }
    var caps_dirty = true;
    while st <= es.re_s_len {
        if first < RE_AT_START && !sticky {
            let mask = -3 - first;
            while st < es.re_s_len {
                let c = re_unit(es, st);
                if c >= 128 || (es.re_code[mask + (c >> 5)] & (1 << (c & 31))) != 0 { break; }
                st += 1;
            }
            if st >= es.re_s_len { return -1; }
        }
        if first >= 0 && !sticky {
            while st < es.re_s_len && re_unit(es, st) != first { st += 1; }
            if st >= es.re_s_len { return -1; }
        }
        if caps_dirty {
            for i in ncap * 2 { es.re_caps[i] = -1; }
        }
        es.re_end = -1;
        if re_m(es, root, st, -1) {
            es.re_caps[0] = st;
            es.re_caps[1] = es.re_end;
            return st;
        }
        caps_dirty = ncap > 1;
        if sticky || first == RE_AT_START || es.re_steps > RE_STEP_LIMIT { return -1; }
        // advance (by code point in unicode mode)
        if (es.re_flags & (RE_UNICODE | RE_VSETS)) != 0 && st < es.re_s_len {
            let c, w = re_read(es, st);
            st += w;
        } else {
            st += 1;
        }
    }
    return -1;
}

// ---------------------------------------------------------------------------
// RegExp objects

fn re_flag_bits(es: const Es&, f: i64) -> i64 {
    var bits: i64 = 0;
    for i in es.strs[f].len {
        let c = unit_at(es, f, i);
        var b: i64 = 0;
        if c == 103 { b = RE_GLOBAL; }
        else if c == 105 { b = RE_ICASE; }
        else if c == 109 { b = RE_MULTI; }
        else if c == 115 { b = RE_DOTALL; }
        else if c == 117 { b = RE_UNICODE; }
        else if c == 121 { b = RE_STICKY; }
        else if c == 100 { b = RE_INDICES; }
        else if c == 118 { b = RE_VSETS; }
        if b == 0 || (bits & b) != 0 { return -1; }
        bits = bits | b;
    }
    if (bits & RE_UNICODE) != 0 && (bits & RE_VSETS) != 0 { return -1; }
    return bits;
}
fn re_flags_string(es: Es&, bits: i64) -> i64 {
    var b: u8[>..] = [];
    if (bits & RE_INDICES) != 0 { b.push('d'); }
    if (bits & RE_GLOBAL) != 0 { b.push('g'); }
    if (bits & RE_ICASE) != 0 { b.push('i'); }
    if (bits & RE_MULTI) != 0 { b.push('m'); }
    if (bits & RE_DOTALL) != 0 { b.push('s'); }
    if (bits & RE_UNICODE) != 0 { b.push('u'); }
    if (bits & RE_VSETS) != 0 { b.push('v'); }
    if (bits & RE_STICKY) != 0 { b.push('y'); }
    return atom(es, b[..]);
}

// Create a RegExp object. src and flags are string ids.
fn regexp_create(es: Es&, src: i64, flags: i64) -> i64, bool {
    let bits = re_flag_bits(es, flags);
    if bits < 0 {
        es.buf.clear();
        es.buf.append("Invalid flags supplied to RegExp constructor '");
        str_utf8(es, flags, es.buf);
        es.buf.append("'");
        es.exc = make_error(es, P_SYNTAX_ERROR, es.buf[..]);
        return -1, false;
    }
    let sa = intern(es, src);
    let prog = re_compile(es, sa, bits);
    if prog < 0 {
        es.exc = make_error(es, P_SYNTAX_ERROR, es.buf[..]);
        return -1, false;
    }
    let o = obj_new(es, js_intrinsic(es, P_REGEXP), OC_REGEXP);
    es.objs[o].a = sa;
    es.objs[o].b = bits;
    es.objs[o].c = prog;
    add_prop(es, o, A_LAST_INDEX, v_int(0), PF_WRITE);
    return o, true;
}

fn init_regexp(es: Es&) {
    let c = def_ctor(es, "RegExp", 950, 2, P_REGEXP);
    C_REGEXP = c;
    def_fn(es, P_REGEXP, "exec", 951, 1);
    def_fn(es, P_REGEXP, "test", 952, 1);
    def_fn(es, P_REGEXP, "toString", 953, 0);
    def_getter(es, P_REGEXP, "source", 954);
    def_getter(es, P_REGEXP, "flags", 955);
    def_getter(es, P_REGEXP, "global", 956);
    def_getter(es, P_REGEXP, "ignoreCase", 957);
    def_getter(es, P_REGEXP, "multiline", 958);
    def_getter(es, P_REGEXP, "sticky", 959);
    def_getter(es, P_REGEXP, "unicode", 960);
    def_getter(es, P_REGEXP, "dotAll", 961);
    def_getter(es, P_REGEXP, "hasIndices", 962);
    def_getter(es, P_REGEXP, "unicodeSets", 970);
    def_sym_fn(es, P_REGEXP, SYM_MATCH, "[Symbol.match]", 963, 1);
    def_sym_fn(es, P_REGEXP, SYM_REPLACE, "[Symbol.replace]", 964, 2);
    def_sym_fn(es, P_REGEXP, SYM_SEARCH, "[Symbol.search]", 965, 1);
    def_sym_fn(es, P_REGEXP, SYM_SPLIT, "[Symbol.split]", 966, 2);
    def_sym_fn(es, P_REGEXP, SYM_MATCH_ALL, "[Symbol.matchAll]", 967, 1);
    def_fn(es, P_REGEXP, "compile", 968, 2);
    def_fn(es, c, "escape", 969, 1);
    let sg = make_native(es, 870, "get [Symbol.species]", 0);
    put_accessor(es, c, key_sym(SYM_SPECIES), sg, -1, PF_CONF);
    put_prop(es, P_REGEXP_ITER, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "RegExp String Iterator")), PF_CONF);
}

recursive fn re_get_last_index(es: Es&, re: i64) -> i64, bool {
    let f = es.objs[re].first as i64;
    if f >= 0 && es.props[f].key == A_LAST_INDEX && (es.props[f].flags & PF_ACCESSOR) == 0 {
        let v = val_unpack(es.props[f].v);
        if v.k == VK_NUM {
            let x = to_integer_f(v.n);
            if x <= 0.0 { return 0, true; }
            if x > 9007199254740991.0 { return 9007199254740991, true; }
            return x as! i64, true;
        }
    }
    let v, read = get_from(es, re, A_LAST_INDEX, v_obj(re));
    if !read { return 0, false; }
    let n, ok = to_number(es, v);
    if !ok { return 0, false; }
    let x = to_integer_f(n);
    if x <= 0.0 { return 0, true; }
    if x > 9007199254740991.0 { return 9007199254740991, true; }
    return x as! i64, true;
}
recursive fn re_write_index(es: Es&, re: i64, n: i64) -> bool {
    let f = es.objs[re].first as i64;
    if f >= 0 && es.props[f].key == A_LAST_INDEX && (es.props[f].flags & (PF_ACCESSOR | PF_WRITE)) == PF_WRITE {
        es.props[f].v = val_pack_num(n as f64);
        return true;
    }
    return re_assign_index(es, re, v_int(n));
}
recursive fn re_assign_index(es: Es&, re: i64, v: Val) -> bool {
    es.set_failed = false;
    if !set(es, v_obj(re), A_LAST_INDEX, v) { return false; }
    if es.set_failed {
        es.set_failed = false;
        return throw_type(es, "Cannot assign to RegExp lastIndex");
    }
    return true;
}
fn re_set_last_index(es: Es&, re: i64, v: i64) {
    let p = own_prop(es, re, A_LAST_INDEX);
    if p >= 0 { es.props[p].v = val_pack_num(v as f64); } else { add_prop(es, re, A_LAST_INDEX, v_int(v), PF_WRITE); }
}

fn re_prog(es: Es&, re: i64) -> i64 {
    let c = es.objs[re].c;
    if c >= 0 { return c; }
    let id = re_compile(es, es.objs[re].a, es.objs[re].b);
    es.objs[re].c = id;
    return id;
}

// Give groups and indices.groups the same property order. An unmatched
// alternative must not overwrite an earlier participating capture.
fn re_groups(es: Es&, array: i64, names: i64, count: i64) -> Val {
    let g = obj_new(es, -1, OC_PLAIN);
    for i in 1..count {
        let key = es.re_code[names + i];
        if key < 0 { continue; }
        let value = el_get(es, array, i);
        let p = own_prop(es, g, key);
        if p < 0 { add_prop(es, g, key, value, PF_DEFAULT); }
        else if value.k != VK_UNDEF { es.props[p].v = val_pack(value); }
    }
    return v_obj(g);
}

// Build the match result array from es.re_caps.
fn re_build_result(es: Es&, re: i64, prog: i64, s: i64) -> Val {
    let base = prog * RP_STRIDE;
    let ncap = es.re_progs[base + 1];
    let names_start = es.re_progs[base + 3];
    let has_names = es.re_progs[base + 5] != 0;
    let arr = array_new(es);
    for i in ncap {
        let cs = es.re_caps[i * 2];
        let ce = es.re_caps[i * 2 + 1];
        if cs < 0 || ce < 0 { el_push(es, arr, v_undef()); }
        else { el_push(es, arr, v_str(str_slice(es, s, cs, ce))); }
    }
    add_prop(es, arr, A_INDEX, v_int(es.re_caps[0]), PF_DEFAULT);
    add_prop(es, arr, A_INPUT, v_str(s), PF_DEFAULT);
    var groups = v_undef();
    if has_names { groups = re_groups(es, arr, names_start, ncap); }
    add_prop(es, arr, A_GROUPS, groups, PF_DEFAULT);
    if (es.objs[re].b & RE_INDICES) != 0 {
        let ind = array_new(es);
        for i in ncap {
            let cs = es.re_caps[i * 2];
            let ce = es.re_caps[i * 2 + 1];
            if cs < 0 { el_push(es, ind, v_undef()); continue; }
            let pair = array_new(es);
            el_push(es, pair, v_int(cs));
            el_push(es, pair, v_int(ce));
            el_push(es, ind, v_obj(pair));
        }
        var spans = v_undef();
        if has_names { spans = re_groups(es, ind, names_start, ncap); }
        add_prop(es, ind, A_GROUPS, spans, PF_DEFAULT);
        add_prop(es, arr, atom(es, "indices"), v_obj(ind), PF_DEFAULT);
    }
    return v_obj(arr);
}

// Fast boolean test for unmodified RegExp instances: skips allocating the match array and capture slices.
recursive fn regexp_builtin_test(es: Es&, re: i64, s: i64) -> Val, bool {
    let bits = es.objs[re].b;
    let gy = (bits & (RE_GLOBAL | RE_STICKY)) != 0;
    let index, read = re_get_last_index(es, re);
    if !read { return v_undef(), false; }
    let li = if gy { index } else { 0 };
    if li > es.strs[s].len {
        if gy && !re_write_index(es, re, 0) { return v_undef(), false; }
        return v_bool(false), true;
    }
    let m = re_exec_at(es, re_prog(es, re), s, li, (bits & RE_STICKY) != 0);
    if m < 0 {
        if gy && !re_write_index(es, re, 0) { return v_undef(), false; }
        return v_bool(false), true;
    }
    if gy && !re_write_index(es, re, es.re_caps[1]) { return v_undef(), false; }
    return v_bool(true), true;
}

// RegExpBuiltinExec: returns match array or null.
recursive fn regexp_builtin_exec(es: Es&, re: i64, s: i64) -> Val, bool {
    let bits = es.objs[re].b;
    let gy = (bits & (RE_GLOBAL | RE_STICKY)) != 0;
    let index, read = re_get_last_index(es, re);
    if !read { return v_undef(), false; }
    let li = if gy { index } else { 0 };
    let len = es.strs[s].len;
    if li > len {
        if gy && !re_write_index(es, re, 0) { return v_undef(), false; }
        return v_null(), true;
    }
    let prog = re_prog(es, re);
    let m = re_exec_at(es, prog, s, li, (bits & RE_STICKY) != 0);
    if m < 0 {
        if gy && !re_write_index(es, re, 0) { return v_undef(), false; }
        return v_null(), true;
    }
    if gy && !re_write_index(es, re, es.re_caps[1]) { return v_undef(), false; }
    return re_build_result(es, re, prog, s), true;
}

// RegExpExec honoring a user-defined exec method.
recursive fn regexp_exec(es: Es&, re: i64, s: i64) -> Val, bool {
    let ex, ok = get_from(es, re, atom(es, "exec"), v_obj(re));
    if !ok { return v_undef(), false; }
    if ex.k == VK_OBJ && es.objs[ex.r].cls == OC_NATIVE && es.objs[ex.r].a == 951 && es.objs[re].cls == OC_REGEXP &&
       !child_builtin(es.objs[ex.r]) && builtin_world(es) == 0 {
        return regexp_builtin_exec(es, re, s);
    }
    if is_callable(es, ex) {
        let r, ok2 = call1(es, ex, v_obj(re), v_str(s));
        if !ok2 { return v_undef(), false; }
        if r.k != VK_OBJ && r.k != VK_NULL { throw_type(es, "exec result must be an object or null"); return v_undef(), false; }
        return r, true;
    }
    if es.objs[re].cls != OC_REGEXP { throw_type(es, "RegExp exec method called on incompatible receiver"); return v_undef(), false; }
    return regexp_builtin_exec(es, re, s);
}

fn advance_index(es: const Es&, s: i64, i: i64, unicode: bool) -> i64 {
    if !unicode || i + 1 >= es.strs[s].len { return i + 1; }
    let c = unit_at(es, s, i);
    if c >= 0xD800 && c < 0xDC00 {
        let d = unit_at(es, s, i + 1);
        if d >= 0xDC00 && d < 0xE000 { return i + 2; }
    }
    return i + 1;
}

// Ordinary, unmodified RegExps already carry the bits. Read and
// coerce the public flags property for overrides and borrowed methods.
recursive fn regexp_public_flags(es: Es&, re: i64, required: bool) -> i64, bool {
    if regexp_intrinsics_intact(es, re) { return es.objs[re].b, true; }
    let f, ok = get(es, v_obj(re), A_FLAGS);
    if !ok { return 0, false; }
    if required && is_nullish(f) { return 0, throw_type(es, "RegExp flags are null or undefined"); }
    let fs, coerced = to_string(es, f);
    if !coerced { return 0, false; }
    var bits: i64 = 0;
    for c in str_units(es, fs) {
        if c == 103 { bits = bits | RE_GLOBAL; }
        if c == 117 || c == 118 { bits = bits | RE_UNICODE; }
    }
    return bits, true;
}

recursive fn require_global_regexp(es: Es&, v: Val) -> bool {
    let re, checked = is_regexp(es, v);
    if !checked || !re { return checked; }
    let bits, ok = regexp_public_flags(es, v.r, true);
    if !ok { return false; }
    if (bits & RE_GLOBAL) == 0 { return throw_type(es, "Expected a global regular expression"); }
    return true;
}

recursive fn regexp_match(es: Es&, re: i64, s: i64) -> Val, bool {
    let bits, read = regexp_public_flags(es, re, false);
    if !read { return v_undef(), false; }
    if (bits & RE_GLOBAL) == 0 { return regexp_exec(es, re, s); }
    if !re_write_index(es, re, 0) { return v_undef(), false; }
    let out = array_new(es);
    let uni = (bits & (RE_UNICODE | RE_VSETS)) != 0;
    if regexp_intrinsics_intact(es, re) && builtin_world(es) == 0 {
        let prog = re_prog(es, re);
        let slen = es.strs[s].len;
        let sticky = (bits & RE_STICKY) != 0;
        var pos: i64 = 0;
        while pos <= slen {
            let m = re_exec_at(es, prog, s, pos, sticky);
            if m < 0 { break; }
            let e = es.re_caps[1];
            el_push(es, out, v_str(str_slice(es, s, m, e)));
            if e == m { pos = advance_index(es, s, e, uni); } else { pos = e; }
        }
        if !re_write_index(es, re, 0) { return v_undef(), false; }
        if es.objs[out].el_len == 0 { return v_null(), true; }
        return v_obj(out), true;
    }
    loop {
        let r, ok = regexp_exec(es, re, s);
        if !ok { return v_undef(), false; }
        if r.k == VK_NULL { break; }
        let m, ok2 = get_index(es, r, 0.0);
        if !ok2 { return v_undef(), false; }
        let ms, ok3 = to_string(es, m);
        if !ok3 { return v_undef(), false; }
        el_push(es, out, v_str(ms));
        if es.strs[ms].len == 0 {
            let li, ok4 = re_get_last_index(es, re);
            if !ok4 || !re_write_index(es, re, advance_index(es, s, li, uni)) { return v_undef(), false; }
        }
    }
    if es.objs[out].el_len == 0 { return v_null(), true; }
    return v_obj(out), true;
}

recursive fn regexp_search(es: Es&, re: i64, s: i64) -> Val, bool {
    let prev, okp = get(es, v_obj(re), A_LAST_INDEX);
    if !okp { return v_undef(), false; }
    if !same_value(es, prev, v_int(0)) && !re_write_index(es, re, 0) { return v_undef(), false; }
    let r, ok = regexp_exec(es, re, s);
    if !ok { return v_undef(), false; }
    let current, read = get(es, v_obj(re), A_LAST_INDEX);
    if !read { return v_undef(), false; }
    if !same_value(es, current, prev) && !re_assign_index(es, re, prev) { return v_undef(), false; }
    if r.k == VK_NULL { return v_int(-1), true; }
    return get(es, r, A_INDEX);
}

const RE_CUSTOM_MATCHER: i64 = 256;

// Symbol.split and Symbol.matchAll create a fresh matcher. Species, flags,
// construction and lastIndex are all separately observable operations.
recursive fn regexp_matcher(es: Es&, re: i64, split: bool) -> i64, i64, bool {
    let rx = v_obj(re);
    let ctor, got = get(es, rx, A_CONSTRUCTOR);
    if !got { return -1, 0, false; }
    var c = v_obj(js_intrinsic(es, C_REGEXP));
    if ctor.k != VK_UNDEF {
        if ctor.k != VK_OBJ { return -1, 0, throw_type(es, "RegExp constructor must be an object"); }
        let species, ok = get(es, ctor, key_sym(SYM_SPECIES));
        if !ok { return -1, 0, false; }
        if !is_nullish(species) {
            if !is_ctor(es, species) { return -1, 0, throw_type(es, "RegExp species must be a constructor"); }
            c = species;
        }
    }
    let fv, read = get(es, rx, atom(es, "flags"));
    if !read { return -1, 0, false; }
    let fs, coerced = to_string(es, fv);
    if !coerced { return -1, 0, false; }
    var bits: i64 = 0;
    for ch in str_units(es, fs) {
        if ch == 103 { bits = bits | RE_GLOBAL; }
        if ch == 117 || ch == 118 { bits = bits | RE_UNICODE; }
        if ch == 121 { bits = bits | RE_STICKY; }
    }
    var flags = fs;
    if split && (bits & RE_STICKY) == 0 { flags = str_concat(es, fs, atom(es, "y")); }
    let base = es.sp;
    push(es, c); push(es, v_undef()); push(es, rx); push(es, v_str(flags));
    let matcher, made = construct_at(es, base + 2, 2, c);
    if !made { return -1, 0, false; }
    // Only the built-in constructor is guaranteed to return a fresh,
    // unobservable matcher. A custom species can retain its lastIndex.
    if split && c.r != js_intrinsic(es, C_REGEXP) { bits = bits | RE_CUSTOM_MATCHER; }
    return matcher.r, bits, true;
}

recursive fn regexp_match_all(es: Es&, re: i64, s: i64) -> Val, bool {
    let clone, bits, ok = regexp_matcher(es, re, false);
    if !ok { return v_undef(), false; }
    let li, ok2 = re_get_last_index(es, re);
    if !ok2 || !re_write_index(es, clone, li) { return v_undef(), false; }
    let it = obj_new(es, js_intrinsic(es, P_REGEXP_ITER), OC_ITER);
    es.objs[it].a = ITK_REGEXP;
    es.objs[it].b = clone;
    es.objs[it].c = s;
    es.objs[it].d = bits;
    return v_obj(it), true;
}

recursive fn regexp_iter_step(es: Es&, it: i64) -> Val, bool, bool {
    let bits = es.objs[it].d;
    if bits < 0 { return v_undef(), true, true; }
    let re = es.objs[it].b;
    let s = es.objs[it].c;
    let r, ok = regexp_exec(es, re, s);
    if !ok { return v_undef(), true, false; }
    if r.k == VK_NULL { es.objs[it].d = -1; return v_undef(), true, true; }
    if (bits & RE_GLOBAL) == 0 { es.objs[it].d = -1; return r, false, true; }
    let m, ok2 = get_index(es, r, 0.0);
    if !ok2 { return v_undef(), true, false; }
    let ms, ok3 = to_string(es, m);
    if !ok3 { return v_undef(), true, false; }
    if es.strs[ms].len == 0 {
        let li, ok4 = re_get_last_index(es, re);
        if !ok4 || !re_write_index(es, re, advance_index(es, s, li, (bits & RE_UNICODE) != 0)) { return v_undef(), true, false; }
    }
    return r, false, true;
}

fn re_replace_plain(es: Es&, prog: i64, s: i64, rs: i64, m0: i64, global: bool, sticky: bool, uni: bool) -> i64, i64 {
    let slen = es.strs[s].len;
    let rlen = es.strs[rs].len;
    let s_start = es.strs[s].start;
    let rs_start = es.strs[rs].start;
    var out_u: u16[>..] = [];
    var next_pos: i64 = 0;
    var m = m0;
    var end_e: i64 = 0;
    loop {
        let e = es.re_caps[1];
        end_e = e;
        if m > next_pos { out_u.append(es.units[s_start + next_pos..s_start + m]); }
        if rlen > 0 { out_u.append(es.units[rs_start..rs_start + rlen]); }
        next_pos = e;
        if !global { break; }
        let npos = if e == m { advance_index(es, s, e, uni) } else { e };
        if npos > slen { break; }
        m = re_exec_at(es, prog, s, npos, sticky);
        if m < 0 { break; }
    }
    if next_pos < slen { out_u.append(es.units[s_start + next_pos..s_start + slen]); }
    let u0 = es.units.len;
    es.units.append(out_u[..]);
    return str_from_tail(es, u0), end_e;
}

recursive fn regexp_replace(es: Es&, re: i64, s: i64, rep: Val) -> Val, bool {
    let fnrep = is_callable(es, rep);
    var rs = A_EMPTY;
    if !fnrep { let x, ok = to_string(es, rep); if !ok { return v_undef(), false; } rs = x; }
    let bits, read = regexp_public_flags(es, re, false);
    if !read { return v_undef(), false; }
    let global = (bits & RE_GLOBAL) != 0;
    let uni = (bits & (RE_UNICODE | RE_VSETS)) != 0;
    if !fnrep && regexp_intrinsics_intact(es, re) && builtin_world(es) == 0 {
        let prog = re_prog(es, re);
        let pbase = prog * RP_STRIDE;
        let ncap = es.re_progs[pbase + 1];
        let has_names = es.re_progs[pbase + 5] != 0;
        var has_dollar = false;
        let rlen = es.strs[rs].len;
        for i in rlen { if unit_at(es, rs, i) == 36 { has_dollar = true; break; } }
        if !has_dollar || !has_names {
            let slen = es.strs[s].len;
            let sticky = (bits & RE_STICKY) != 0;
            var pos: i64 = 0;
            if global {
                if !re_write_index(es, re, 0) { return v_undef(), false; }
            } else {
                let idx, ok_li = re_get_last_index(es, re);
                if !ok_li { return v_undef(), false; }
                if sticky { pos = idx; }
            }
            if pos > slen {
                if sticky && !re_write_index(es, re, 0) { return v_undef(), false; }
                return v_str(s), true;
            }
            let m0 = re_exec_at(es, prog, s, pos, sticky);
            if m0 < 0 {
                if (global || sticky) && !re_write_index(es, re, 0) { return v_undef(), false; }
                return v_str(s), true;
            }
            if !has_dollar {
                let res_id, end_e = re_replace_plain(es, prog, s, rs, m0, global, sticky, uni);
                if global {
                    if !re_write_index(es, re, 0) { return v_undef(), false; }
                } else if sticky {
                    if !re_write_index(es, re, end_e) { return v_undef(), false; }
                }
                return v_str(res_id), true;
            }
            let mark = es.ktmp.len;
            var next_pos: i64 = 0;
            var m = m0;
            loop {
                let e = es.re_caps[1];
                if m > next_pos { es.ktmp.push(str_slice(es, s, next_pos, m)); }
                if !has_dollar {
                    if rlen > 0 { es.ktmp.push(rs); }
                } else {
                    var ri: i64 = 0;
                    var seg = 0;
                    while ri < rlen {
                        if unit_at(es, rs, ri) == 36 && ri + 1 < rlen {
                            let d = unit_at(es, rs, ri + 1);
                            if d == 36 {
                                if ri > seg { es.ktmp.push(str_slice(es, rs, seg, ri)); }
                                es.ktmp.push(str_slice(es, rs, ri, ri + 1));
                                ri += 2; seg = ri; continue;
                            }
                            if d == 38 {
                                if ri > seg { es.ktmp.push(str_slice(es, rs, seg, ri)); }
                                if e > m { es.ktmp.push(str_slice(es, s, m, e)); }
                                ri += 2; seg = ri; continue;
                            }
                            if d == 96 {
                                if ri > seg { es.ktmp.push(str_slice(es, rs, seg, ri)); }
                                if m > 0 { es.ktmp.push(str_slice(es, s, 0, m)); }
                                ri += 2; seg = ri; continue;
                            }
                            if d == 39 {
                                if ri > seg { es.ktmp.push(str_slice(es, rs, seg, ri)); }
                                if e < slen { es.ktmp.push(str_slice(es, s, e, slen)); }
                                ri += 2; seg = ri; continue;
                            }
                            if d >= 48 && d <= 57 {
                                var num = d - 48;
                                var used: i64 = 2;
                                if ri + 2 < rlen {
                                    let d2 = unit_at(es, rs, ri + 2);
                                    if d2 >= 48 && d2 <= 57 && num * 10 + (d2 - 48) < ncap && num * 10 + (d2 - 48) >= 1 {
                                        num = num * 10 + (d2 - 48);
                                        used = 3;
                                    }
                                }
                                if num >= 1 && num < ncap {
                                    if ri > seg { es.ktmp.push(str_slice(es, rs, seg, ri)); }
                                    let cs = es.re_caps[num * 2];
                                    let ce = es.re_caps[num * 2 + 1];
                                    if cs >= 0 && ce > cs { es.ktmp.push(str_slice(es, s, cs, ce)); }
                                    ri += used; seg = ri; continue;
                                }
                            }
                        }
                        ri += 1;
                    }
                    if seg < rlen { es.ktmp.push(if seg == 0 { rs } else { str_slice(es, rs, seg, rlen) }); }
                }
                next_pos = e;
                if !global {
                    if sticky && !re_write_index(es, re, e) { es.ktmp.resize(mark); return v_undef(), false; }
                    break;
                }
                let npos = if e == m { advance_index(es, s, e, uni) } else { e };
                if npos > slen { break; }
                m = re_exec_at(es, prog, s, npos, sticky);
                if m < 0 { break; }
            }
            if global && !re_write_index(es, re, 0) { es.ktmp.resize(mark); return v_undef(), false; }
            if next_pos < slen { es.ktmp.push(str_slice(es, s, next_pos, slen)); }
            return v_str(concat_ktmp(es, mark)), true;
        }
    }
    if global && !re_write_index(es, re, 0) { return v_undef(), false; }
    // collect match results on the value stack
    let rb = es.sp;
    loop {
        let r, ok = regexp_exec(es, re, s);
        if !ok { es.sp = rb; return v_undef(), false; }
        if r.k == VK_NULL { break; }
        push(es, r);
        if !global { break; }
        let m, ok2 = get_index(es, r, 0.0);
        if !ok2 { es.sp = rb; return v_undef(), false; }
        let ms, ok3 = to_string(es, m);
        if !ok3 { es.sp = rb; return v_undef(), false; }
        if es.strs[ms].len == 0 {
            let li, ok4 = re_get_last_index(es, re);
            if !ok4 || !re_write_index(es, re, advance_index(es, s, li, uni)) { es.sp = rb; return v_undef(), false; }
        }
    }
    let nres = es.sp - rb;
    let slen = es.strs[s].len;
    let mark = es.ktmp.len;
    var next_pos: i64 = 0;
    for ri in nres {
        let r = es.stack[rb + ri];
        let nc, okn = len_of(es, r);
        if !okn { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
        let mv, ok1 = get_index(es, r, 0.0);
        if !ok1 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
        let matched, ok2 = to_string(es, mv);
        if !ok2 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
        let mlen = es.strs[matched].len;
        let pv, ok3 = get(es, r, A_INDEX);
        if !ok3 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
        let pn, ok4 = to_number(es, pv);
        if !ok4 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
        let pos = rel_index_pos(pn, slen);
        // captures on the stack: [rep, undefined, matched, caps..., pos, s, groups?]
        let cb0 = es.sp;
        push(es, rep);
        push(es, v_undef());
        push(es, v_str(matched));
        let cb = es.sp;
        for i in 1..max(nc, 1) {
            let cv, ok5 = get_index(es, r, i as f64);
            if !ok5 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
            if cv.k != VK_UNDEF {
                let x, ok6 = to_string(es, cv);
                if !ok6 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
                push(es, v_str(x));
            } else { push(es, v_undef()); }
        }
        let ncaps = es.sp - cb;
        let gv, ok7 = get(es, r, A_GROUPS);
        if !ok7 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
        var replacement = A_EMPTY;
        if fnrep {
            push(es, v_int(pos));
            push(es, v_str(s));
            var n = 3 + ncaps;
            if gv.k != VK_UNDEF { push(es, gv); n += 1; }
            let x, ok8 = call_at(es, cb0 + 2, n);
            if !ok8 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
            let xs, ok9 = to_string(es, x);
            if !ok9 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
            replacement = xs;
        } else {
            var groups = gv;
            if gv.k != VK_UNDEF && gv.k != VK_OBJ {
                let obj, boxed = to_object(es, gv);
                if !boxed { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
                groups = v_obj(obj);
            }
            let expanded, ok8 = expand_replacement_vals(es, rs, s, pos, matched, cb, ncaps, groups);
            if !ok8 { es.sp = rb; es.ktmp.resize(mark); return v_undef(), false; }
            replacement = expanded;
        }
        es.sp = cb0;
        if pos >= next_pos {
            es.ktmp.push(str_slice(es, s, next_pos, pos));
            es.ktmp.push(replacement);
            next_pos = pos + mlen;
        }
    }
    es.sp = rb;
    if next_pos < slen { es.ktmp.push(str_slice(es, s, next_pos, slen)); }
    return v_str(concat_ktmp(es, mark)), true;
}

// Replacement template expansion with capture values (strings or undefined).
// Captures are es.stack[cb..cb+m] (strings or undefined).
recursive fn expand_replacement_vals(es: Es&, repl: i64, s: i64, pos: i64, matched: i64, cb: i64, m: i64, groups: Val) -> i64, bool {
    // Named capture getters and coercion can append arbitrary strings to
    // the engine's string store. Keep partial output private until done.
    let mlen = es.strs[matched].len;
    let mark = es.ktmp.len;
    let rl = es.strs[repl].len;
    let slen = es.strs[s].len;
    var i: i64 = 0;
    while i < rl && unit_at(es, repl, i) != 36 { i += 1; }
    if i == rl { return repl, true; }
    for k in i { es.ktmp.push(es.units[es.strs[repl].start + k]); }
    while i < rl {
        let c = unit_at(es, repl, i);
        if c == 36 && i + 1 < rl {
            let d = unit_at(es, repl, i + 1);
            if d == 36 { es.ktmp.push(36); i += 2; continue; }
            if d == 38 { for k in mlen { es.ktmp.push(es.units[es.strs[matched].start + k]); } i += 2; continue; }
            if d == 96 { for k in pos { es.ktmp.push(es.units[es.strs[s].start + k]); } i += 2; continue; }
            if d == 39 { var k = pos + mlen; while k < slen { es.ktmp.push(es.units[es.strs[s].start + k]); k += 1; } i += 2; continue; }
            if d >= 48 && d <= 57 {
                var num = d - 48;
                var used: i64 = 2;
                if i + 2 < rl {
                    let e = unit_at(es, repl, i + 2);
                    if e >= 48 && e <= 57 && num * 10 + (e - 48) <= m && num * 10 + (e - 48) >= 1 { num = num * 10 + (e - 48); used = 3; }
                }
                if num >= 1 && num <= m {
                    let cv = es.stack[cb + num - 1];
                    if cv.k == VK_STR { let g = es.strs[cv.r]; for k in g.len { es.ktmp.push(es.units[g.start + k]); } }
                    i += used;
                    continue;
                }
            }
            if d == 60 && groups.k != VK_UNDEF {
                var j = i + 2;
                while j < rl && unit_at(es, repl, j) != 62 { j += 1; }
                if j < rl {
                    let name = str_slice(es, repl, i + 2, j);
                    let key = intern(es, name);
                    let gv, ok = get(es, groups, key);
                    if !ok { es.ktmp.resize(mark); return -1, false; }
                    if gv.k != VK_UNDEF {
                        let gs, ok2 = to_string(es, gv);
                        if !ok2 { es.ktmp.resize(mark); return -1, false; }
                        let g = es.strs[gs];
                        for k in g.len { es.ktmp.push(es.units[g.start + k]); }
                    }
                    i = j + 1;
                    continue;
                }
            }
        }
        es.ktmp.push(c as! u16);
        i += 1;
    }
    let start = es.units.len;
    for k in mark..es.ktmp.len { es.units.push(es.ktmp[k] as! u16); }
    es.ktmp.resize(mark);
    return js_tail(es, start), true;
}

fn regexp_getter(es: Es&, obj: i64, key: i64, id: i64) -> bool {
    let p = own(es, obj, key);
    if p < 0 || (es.props[p].flags & PF_ACCESSOR) == 0 { return false; }
    let g = es.accessors[prop_access(es.props[p])].getter;
    return g >= 0 && es.objs[g].cls == OC_NATIVE && es.objs[g].a == id;
}

// The prototype version covers property additions,
// removals, descriptor changes and GC. Assignment to writable data
// properties can keep the same slots, so always read their values.
fn regexp_intrinsics_intact(es: Es&, rx: i64) -> bool {
    if es.objs[rx].cls != OC_REGEXP || es.objs[rx].count != 1 || es.objs[rx].seed_idx >= 0 { return false; }
    let proto = js_intrinsic(es, P_REGEXP);
    if es.objs[rx].proto != proto { return false; }
    let ctor = js_intrinsic(es, C_REGEXP);
    if es.regexp_proto != proto || es.regexp_proto_ver != es.proto_ver {
        let cp = own(es, proto, A_CONSTRUCTOR);
        let ep = own(es, proto, atom(es, "exec"));
        let mp = own(es, proto, key_sym(SYM_MATCH));
        if cp < 0 || ep < 0 || mp < 0 || ((es.props[cp].flags | es.props[ep].flags | es.props[mp].flags) & PF_ACCESSOR) != 0 { return false; }
        if !regexp_getter(es, ctor, key_sym(SYM_SPECIES), 870) ||
           !regexp_getter(es, proto, A_FLAGS, 955) || !regexp_getter(es, proto, A_GLOBAL, 956) ||
           !regexp_getter(es, proto, atom(es, "ignoreCase"), 957) || !regexp_getter(es, proto, atom(es, "multiline"), 958) ||
           !regexp_getter(es, proto, atom(es, "sticky"), 959) || !regexp_getter(es, proto, atom(es, "unicode"), 960) ||
           !regexp_getter(es, proto, atom(es, "dotAll"), 961) || !regexp_getter(es, proto, atom(es, "hasIndices"), 962) ||
           !regexp_getter(es, proto, atom(es, "unicodeSets"), 970) { return false; }
        mark_proto(es, proto);
        mark_proto(es, ctor);
        es.regexp_proto = proto;
        es.regexp_proto_ver = es.proto_ver;
        es.regexp_ctor_slot = cp;
        es.regexp_exec_slot = ep;
    }
    let exec = val_unpack(es.props[es.regexp_exec_slot].v);
    return es.props[es.regexp_ctor_slot].v == val_pack(v_obj(ctor)) &&
        exec.k == VK_OBJ && es.objs[exec.r].cls == OC_NATIVE && es.objs[exec.r].a == 951;
}

recursive fn regexp_split(es: Es&, rx: i64, s: i64, limv: Val) -> Val, bool {
    // An object limit can run code between creating and using the splitter.
    if (limv.k == VK_UNDEF || limv.k == VK_NUM) && regexp_intrinsics_intact(es, rx) {
        let limit = if limv.k == VK_UNDEF { 4294967295 } else { to_uint32(limv.n) };
        let result = array_new(es);
        if limit == 0 { return v_obj(result), true; }
        return regexp_split_native(es, rx, s, limit, result);
    }
    let re, flags, ok = regexp_matcher(es, rx, true);
    if !ok { return v_undef(), false; }
    var lim: i64 = 4294967295;
    if limv.k != VK_UNDEF {
        let n, converted = to_number(es, limv);
        if !converted { return v_undef(), false; }
        lim = to_uint32(n);
    }
    let out = array_new(es);
    if lim == 0 { return v_obj(out), true; }
    let proto = js_intrinsic(es, P_REGEXP);
    // Retain bulk scanning only for a native sticky matcher with no
    // observable overrides. A species constructor can return any object.
    if (flags & RE_CUSTOM_MATCHER) == 0 && es.objs[re].cls == OC_REGEXP &&
       es.objs[re].proto == proto && es.objs[re].count == 1 &&
       (es.objs[re].b & RE_STICKY) != 0 && (es.objs[re].b & (RE_UNICODE | RE_VSETS) != 0) == ((flags & RE_UNICODE) != 0) {
        let p = own(es, proto, atom(es, "exec"));
        if p >= 0 && (es.props[p].flags & PF_ACCESSOR) == 0 {
            let v = val_unpack(es.props[p].v);
            let last = own_prop(es, re, A_LAST_INDEX);
            if v.k == VK_OBJ && es.objs[v.r].cls == OC_NATIVE && es.objs[v.r].a == 951 &&
               last >= 0 && (es.props[last].flags & PF_WRITE) != 0 {
                return regexp_split_native(es, re, s, lim, out);
            }
        }
    }
    let size = es.strs[s].len;
    let uni = (flags & RE_UNICODE) != 0;
    if size == 0 {
        let match_value, read = regexp_exec(es, re, s);
        if !read { return v_undef(), false; }
        if match_value.k == VK_NULL { el_push(es, out, v_str(s)); }
        return v_obj(out), true;
    }
    var p: i64 = 0;
    var q: i64 = 0;
    while q < size {
        if !re_write_index(es, re, q) { return v_undef(), false; }
        let result, done = regexp_exec(es, re, s);
        if !done { return v_undef(), false; }
        if result.k == VK_NULL { q = advance_index(es, s, q, uni); continue; }
        let index, read = re_get_last_index(es, re);
        if !read { return v_undef(), false; }
        let end = min(index, size);
        if end == p { q = advance_index(es, s, q, uni); continue; }
        el_push(es, out, v_str(str_slice(es, s, p, q)));
        if es.objs[out].el_len >= lim { return v_obj(out), true; }
        p = end;
        let len, sized = len_of(es, result);
        if !sized { return v_undef(), false; }
        for i in 1..len {
            let cap, got = get_index(es, result, i as f64);
            if !got { return v_undef(), false; }
            el_push(es, out, cap);
            if es.objs[out].el_len >= lim { return v_obj(out), true; }
        }
        q = p;
    }
    el_push(es, out, v_str(str_slice(es, s, p, size)));
    return v_obj(out), true;
}

recursive fn regexp_split_native(es: Es&, re: i64, s: i64, lim: i64, out: i64) -> Val, bool {
    let prog = re_prog(es, re);
    let size = es.strs[s].len;
    let uni = (es.objs[re].b & (RE_UNICODE | RE_VSETS)) != 0;
    if size == 0 {
        let m = re_exec_at(es, prog, s, 0, true);
        if m < 0 { el_push(es, out, v_str(s)); }
        return v_obj(out), true;
    }
    var p: i64 = 0;
    var q: i64 = 0;
    while q < size {
        let ms = re_exec_at(es, prog, s, q, false);
        if ms < 0 || ms >= size { break; }
        var e = es.re_caps[1];
        if e > size { e = size; }
        if e == p { q = advance_index(es, s, ms, uni); continue; }
        el_push(es, out, v_str(str_slice(es, s, p, ms)));
        if es.objs[out].el_len >= lim { return v_obj(out), true; }
        let ncap = es.re_caps.len / 2;
        for i in 1..ncap {
            if es.re_caps[i * 2] < 0 { el_push(es, out, v_undef()); }
            else { el_push(es, out, v_str(str_slice(es, s, es.re_caps[i * 2], es.re_caps[i * 2 + 1]))); }
            if es.objs[out].el_len >= lim { return v_obj(out), true; }
        }
        p = e;
        q = p;
        if e == ms { q = advance_index(es, s, ms, uni); }
    }
    el_push(es, out, v_str(str_slice(es, s, p, size)));
    return v_obj(out), true;
}

fn regexp_source_escaped(es: Es&, src: i64) -> i64 {
    let n = es.strs[src].len;
    if n == 0 { return atom(es, "(?:)"); }
    var need = false;
    for i in n { let c = unit_at(es, src, i); if c == 47 || c == 10 || c == 13 { need = true; } }
    if !need { return src; }
    var out: u16[>..] = [];
    var in_class = false;
    var i: i64 = 0;
    while i < n {
        let c = unit_at(es, src, i);
        if c == 92 && i + 1 < n { out.push(92); out.push(es.units[es.strs[src].start + i + 1]); i += 2; continue; }
        if c == 91 { in_class = true; }
        if c == 93 { in_class = false; }
        if c == 47 && !in_class { out.push(92); out.push(47); }
        else if c == 10 { push_ascii(out, "\\n"); }
        else if c == 13 { push_ascii(out, "\\r"); }
        else { out.push(c as! u16); }
        i += 1;
    }
    return str_new_units(es, out[..]);
}

recursive fn this_regexp(es: Es&, this: Val, name: const u8[:]) -> i64, bool {
    if this.k == VK_OBJ && es.objs[this.r].cls == OC_REGEXP { return this.r, true; }
    var b: u8[>..] = [];
    b.append("RegExp.prototype.");
    b.append(name);
    b.append(" requires that 'this' be a RegExp object");
    throw_type(es, b[..]);
    return -1, false;
}

recursive fn is_regexp(es: Es&, v: Val) -> bool, bool {
    if v.k != VK_OBJ { return false, true; }
    let matcher, ok = get(es, v, key_sym(SYM_MATCH));
    if !ok { return false, false; }
    if matcher.k != VK_UNDEF { return truthy(es, matcher), true; }
    return es.objs[v.r].cls == OC_REGEXP, true;
}

fn regexp_escape(es: Es&, s: i64) -> i64 {
    let hex = "0123456789abcdef";
    let start = es.units.len;
    let len = es.strs[s].len;
    var i: i64 = 0;
    while i < len {
        let c = unit_at(es, s, i);
        let first = i == 0 && ((c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'));
        let syntax = c == '^' || c == '$' || c == 92 || c == '.' || c == '*' || c == '+' || c == '?' ||
                     c == '(' || c == ')' || c == '[' || c == ']' || c == '{' || c == '}' || c == '|' || c == '/';
        let punct = c == ',' || c == '-' || c == '=' || c == '<' || c == '>' || c == '#' || c == '&' ||
                    c == '!' || c == '%' || c == ':' || c == ';' || c == '@' || c == '~' || c == 39 || c == 96 || c == 34;
        if c >= 0xD800 && c < 0xDC00 && i + 1 < len {
            let lo = unit_at(es, s, i + 1);
            if lo >= 0xDC00 && lo < 0xE000 {
                es.units.push(c as! u16); es.units.push(lo as! u16); i += 2; continue;
            }
        }
        if syntax { es.units.push(92); es.units.push(c as! u16); }
        else if c >= 9 && c <= 13 {
            es.units.push(92); es.units.push("tnvfr"[c - 9] as u16);
        } else if first || punct || is_space_unit(c) || (c >= 0xD800 && c < 0xE000) {
            es.units.push(92);
            if c > 255 {
                es.units.push('u');
                es.units.push(hex[c >> 12] as u16);
                es.units.push(hex[(c >> 8) & 15] as u16);
            } else { es.units.push('x'); }
            es.units.push(hex[(c >> 4) & 15] as u16);
            es.units.push(hex[c & 15] as u16);
        } else { es.units.push(c as! u16); }
        i += 1;
    }
    return js_tail(es, start);
}

recursive fn native_regexp(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    if id == 950 {
        let native = a0.k == VK_OBJ && es.objs[a0.r].cls == OC_REGEXP;
        let is_re, checked = is_regexp(es, a0);
        if !checked { return v_undef(), false; }
        if !construct && is_re && a1.k == VK_UNDEF {
            let cv, ok = get(es, a0, A_CONSTRUCTOR);
            if !ok { return v_undef(), false; }
            if cv.k == VK_OBJ && cv.r == f { return a0, true; }
        }
        var pattern = a0;
        var options = a1;
        if native {
            pattern = v_str(es.objs[a0.r].a);
            if a1.k == VK_UNDEF { options = v_str(re_flags_string(es, es.objs[a0.r].b)); }
        } else if is_re {
            let source, ok = get(es, a0, A_SOURCE);
            if !ok { return v_undef(), false; }
            pattern = source;
            if a1.k == VK_UNDEF {
                let flags, got = get(es, a0, A_FLAGS);
                if !got { return v_undef(), false; }
                options = flags;
            }
        }
        var proto = js_intrinsic(es, P_REGEXP);
        if construct && nt.k == VK_OBJ && nt.r != f {
            let p, ok = constructor_proto(es, nt, P_REGEXP);
            if !ok { return v_undef(), false; }
            proto = p;
        }
        var src = A_EMPTY;
        var flags = A_EMPTY;
        if pattern.k != VK_UNDEF { let s, ok = to_string(es, pattern); if !ok { return v_undef(), false; } src = s; }
        if options.k != VK_UNDEF { let s, ok = to_string(es, options); if !ok { return v_undef(), false; } flags = s; }
        let r, ok = regexp_create(es, src, flags);
        if !ok { return v_undef(), false; }
        es.objs[r].proto = proto as i32;
        return v_obj(r), true;
    }
    if id == 969 {
        if a0.k != VK_STR { return v_undef(), throw_type(es, "RegExp.escape requires a string"); }
        return v_str(regexp_escape(es, a0.r)), true;
    }
    if id == 955 {
        if this.k != VK_OBJ { throw_type(es, "RegExp.prototype.flags getter called on non-object"); return v_undef(), false; }
        let names: i64[8] = [atom(es, "hasIndices"), atom(es, "global"), atom(es, "ignoreCase"), atom(es, "multiline"),
                             atom(es, "dotAll"), atom(es, "unicode"), atom(es, "unicodeSets"), atom(es, "sticky")];
        let flags: i64[8] = [RE_INDICES, RE_GLOBAL, RE_ICASE, RE_MULTI, RE_DOTALL, RE_UNICODE, RE_VSETS, RE_STICKY];
        var bits: i64 = 0;
        for key, i in names {
            let v, read = get(es, this, key);
            if !read { return v_undef(), false; }
            if truthy(es, v) { bits = bits | flags[i]; }
        }
        return v_str(re_flags_string(es, bits)), true;
    }
    if id >= 954 && id <= 962 || id == 970 {
        if this.k == VK_OBJ && this.r == js_intrinsic(es, P_REGEXP) {
            if id == 954 { return v_str(atom(es, "(?:)")), true; }
            return v_undef(), true;
        }
        let re, ok = this_regexp(es, this, "getter");
        if !ok { return v_undef(), false; }
        let bits = es.objs[re].b;
        match id {
            954 => { return v_str(regexp_source_escaped(es, es.objs[re].a)), true; },
            956 => { return v_bool((bits & RE_GLOBAL) != 0), true; },
            957 => { return v_bool((bits & RE_ICASE) != 0), true; },
            958 => { return v_bool((bits & RE_MULTI) != 0), true; },
            959 => { return v_bool((bits & RE_STICKY) != 0), true; },
            960 => { return v_bool((bits & RE_UNICODE) != 0), true; },
            961 => { return v_bool((bits & RE_DOTALL) != 0), true; },
            962 => { return v_bool((bits & RE_INDICES) != 0), true; },
            970 => { return v_bool((bits & RE_VSETS) != 0), true; },
            _ => { return v_undef(), true; },
        }
    }
    if id == 953 {
        if this.k != VK_OBJ { throw_type(es, "RegExp.prototype.toString called on non-object"); return v_undef(), false; }
        let sv, ok = get(es, this, A_SOURCE);
        if !ok { return v_undef(), false; }
        let ss, ok2 = to_string(es, sv);
        if !ok2 { return v_undef(), false; }
        let fv, ok3 = get(es, this, A_FLAGS);
        if !ok3 { return v_undef(), false; }
        let fs, ok4 = to_string(es, fv);
        if !ok4 { return v_undef(), false; }
        var parts: i64[>..] = [];
        parts.push(atom(es, "/")); parts.push(ss); parts.push(atom(es, "/")); parts.push(fs);
        let mark = es.ktmp.len;
        for x in parts { es.ktmp.push(x); }
        return v_str(concat_ktmp(es, mark)), true;
    }
    if this.k != VK_OBJ { throw_type(es, "RegExp method called on non-object"); return v_undef(), false; }
    let s, ok = to_string(es, a0);
    if !ok { return v_undef(), false; }
    match id {
        951 => {
            let re, ok2 = this_regexp(es, this, "exec");
            if !ok2 { return v_undef(), false; }
            return regexp_builtin_exec(es, re, s);
        },
        952 => {
            if regexp_intrinsics_intact(es, this.r) && !child_builtin(es.objs[f]) && builtin_world(es) == 0 {
                return regexp_builtin_test(es, this.r, s);
            }
            let r, ok2 = regexp_exec(es, this.r, s);
            if !ok2 { return v_undef(), false; }
            return v_bool(r.k != VK_NULL), true;
        },
        963 => { return regexp_match(es, this.r, s); },
        964 => { return regexp_replace(es, this.r, s, a1); },
        965 => { return regexp_search(es, this.r, s); },
        966 => { return regexp_split(es, this.r, s, a1); },
        967 => { return regexp_match_all(es, this.r, s); },
        968 => {
            let re, ok2 = this_regexp(es, this, "compile");
            if !ok2 { return v_undef(), false; }
            var fl = A_EMPTY;
            if a1.k != VK_UNDEF { let x, ok3 = to_string(es, a1); fl = x; }
            let r2, ok4 = regexp_create(es, s, fl);
            if !ok4 { return v_undef(), false; }
            es.objs[re].a = es.objs[r2].a;
            es.objs[re].b = es.objs[r2].b;
            es.objs[re].c = es.objs[r2].c;
            re_set_last_index(es, re, 0);
            return this, true;
        },
        _ => { return v_undef(), true; },
    }
}
