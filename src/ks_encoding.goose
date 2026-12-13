// Character encodings shared by the page VM and the native HTTP host.
// https://encoding.spec.whatwg.org/  See tools/encoding-indexes.py.
import ks_encoding_data;
import ks_inflate;
import os;

const ENC_UTF8: i64 = -2;
const ENC_LE: i64 = -3;
const ENC_BE: i64 = -4;
const ENC_USER: i64 = -5;
const ENC_REPLACE: i64 = -6;
const ENC_GBK: i64 = -7;
const ENC_GB18030: i64 = -8;
const ENC_BIG5: i64 = -9;
const ENC_KR: i64 = -10;
const ENC_SJIS: i64 = -11;
const ENC_JP: i64 = -12;
const ENC_ISO: i64 = -13;

// A single-byte encoding is identified by its offset in the table.
fn charset_kind(es: const Es&, name: i64) -> i64 {
    if str_eq_ascii(es, name, "UTF-8") { return ENC_UTF8; }
    if str_eq_ascii(es, name, "UTF-16LE") { return ENC_LE; }
    if str_eq_ascii(es, name, "UTF-16BE") { return ENC_BE; }
    if str_eq_ascii(es, name, "Shift_JIS") { return ENC_SJIS; }
    if str_eq_ascii(es, name, "ISO-2022-JP") { return ENC_ISO; }
    if str_eq_ascii(es, name, "EUC-JP") { return ENC_JP; }
    if str_eq_ascii(es, name, "EUC-KR") { return ENC_KR; }
    if str_eq_ascii(es, name, "Big5") { return ENC_BIG5; }
    if str_eq_ascii(es, name, "GBK") { return ENC_GBK; }
    if str_eq_ascii(es, name, "gb18030") { return ENC_GB18030; }
    if str_eq_ascii(es, name, "x-user-defined") { return ENC_USER; }
    if str_eq_ascii(es, name, "replacement") { return ENC_REPLACE; }
    return single_byte_index(es, name);
}

// The image and compression scratch buffers may already be in use.
root struct CharsetInput {
    isrc: u8[>..] = [], idat: u8[>..] = [],
    huf: i64[>..] = [], hlen: i64[>..] = [], hlen2: i64[>..] = [],
}
fn charset_ready(es: Es&, kind: i64) -> bool {
    if kind == -1 { return false; }
    if (kind >= ENC_REPLACE && kind < 0) || es.charset_index.len != 0 { return true; }
    var path: u8[>..] = [];
    if es.gc_host {
        for i in 1..arg_count() - 1 {
            var key: u8[>..] = [];
            arg(i, key);
            if key[..] == "--assets" { path.clear(); arg(i + 1, path); }
        }
        if path.len == 0 { path.append("out/assets"); }
    } else { arg(arg_count() - 1, path); }
    path.append("/encoding-indexes.bin");
    var data = CharsetInput {};
    if !read_file(path[..], data.isrc) { return false; }
    let n = INDEX_SIZE;
    if inflate_until(data, 0, data.isrc.len, 3 * n) != data.isrc.len || data.idat.len != 3 * n { return false; }
    var v: i64 = 0;
    for i in n {
        v = (v + data.idat[i] + 256 * (data.idat[n + i] as i64) + 65536 * (data.idat[2 * n + i] as i64)) & 0xFFFFFF;
        if v > 0x10FFFF { es.charset_index.clear(); return false; }
        es.charset_index.push(v as! u32);
    }
    return true;
}
fn charset_at(es: const Es&, off: i64) -> i64 {
    return es.charset_index[off] as i64;
}
// Search the GB18030 range starts by pointer (col 0) or code point (1).
fn gb_range(es: const Es&, value: i64, col: i64) -> i64 {
    if col == 0 {
        if (value > 39419 && value < 189000) || value > 1237575 { return 0; }
        if value == 7457 { return 0xE7C7; }
    } else if value == 0xE7C7 { return 7457; }
    var lo: i64 = 0;
    var hi = INDEX_GB18030_RANGES_LEN / 2;
    while hi - lo > 1 {
        let mid = (lo + hi) / 2;
        if charset_at(es, INDEX_GB18030_RANGES + mid * 2 + col) <= value { lo = mid; }
        else { hi = mid; }
    }
    let at = INDEX_GB18030_RANGES + lo * 2;
    return charset_at(es, at + 1 - col) + value - charset_at(es, at + col);
}

// Each decoder owns a number with up to 3 pending bytes in the low 24
// bits, the count in bits 24..25 and the ISO-2022-JP state above them.
// Read the prefix at negative positions without copying the input chunk.
struct TextInput { start: i64, len: i64, state: i64, buffer: bool = false }
fn charset_byte(es: const Es&, s: TextInput, i: i64) -> i64 {
    if i < 0 { return (s.state >> ((-i - 1) * 8)) & 255; }
    if i >= s.len { return -1; }
    if s.buffer { return es.bytes[s.start + i] as i64; }
    return (es.units[s.start + i] & 255) as i64;
}
fn charset_wait(es: const Es&, s: TextInput, i: i64, mode: i64) -> i64 {
    var state = (mode << 26) | ((s.len - i) << 24);
    for j in i..s.len { state = state | (charset_byte(es, s, j) << ((s.len - 1 - j) * 8)); }
    return state;
}

// Each step gives a code point and the number of bytes consumed. A
// value of -1 means an error, -2 an escape and lower values a Big5 pair.
// Zero bytes means the input ends with a valid prefix, to be saved or flushed as one error.
fn charset_utf8(es: const Es&, s: TextInput, i: i64, a: i64) -> i64, i64 {
    if a < 0x80 { return a, 1; }
    if a < 0xC2 || a > 0xF4 { return -1, 1; }
    var lo: i64 = 0x80;
    var hi: i64 = 0xBF;
    if a == 0xE0 { lo = 0xA0; } else if a == 0xED { hi = 0x9F; }
    else if a == 0xF0 { lo = 0x90; } else if a == 0xF4 { hi = 0x8F; }
    let count = if a < 0xE0 { 2 } else if a < 0xF0 { 3 } else { 4 };
    var cp = a & (127 >> count);
    for j in 1..count {
        let b = charset_byte(es, s, i + j);
        if b < 0 { return -1, 0; }
        if b < lo || b > hi { return -1, j; }
        lo = 0x80; hi = 0xBF;
        cp = cp * 64 + (b & 63);
    }
    return cp, count;
}
fn charset_utf16(es: const Es&, s: TextInput, i: i64, le: bool) -> i64, i64 {
    if i + 2 > s.len { return -1, 0; }
    let a = charset_byte(es, s, i);
    let b = charset_byte(es, s, i + 1);
    let u = if le { a + 256 * b } else { b + 256 * a };
    if u < 0xD800 || u > 0xDFFF { return u, 2; }
    if u >= 0xDC00 { return -1, 2; }
    if i + 4 > s.len { return -1, 0; }
    let c = charset_byte(es, s, i + 2);
    let d = charset_byte(es, s, i + 3);
    let v = if le { c + 256 * d } else { d + 256 * c };
    if v < 0xDC00 || v > 0xDFFF { return -1, 2; }
    return 0x10000 + (u - 0xD800) * 1024 + v - 0xDC00, 4;
}
fn charset_pair(es: const Es&, s: TextInput, i: i64, kind: i64, a: i64) -> i64, i64 {
    if a < 0x80 { return a, 1; }
    if kind >= 0 {
        let v = charset_at(es, kind + a - 128);
        if v == 0 { return -1, 1; }
        return v, 1;
    }
    if kind == ENC_USER { return a + 0xF700, 1; }
    let gb = kind == ENC_GBK || kind == ENC_GB18030;
    if kind == ENC_SJIS {
        if a == 0x80 { return a, 1; }
        if a >= 0xA1 && a <= 0xDF { return 0xFF61 + a - 0xA1, 1; }
        if a == 0xA0 || a > 0xFC { return -1, 1; }
    } else if kind == ENC_JP {
        if a != 0x8E && a != 0x8F && (a < 0xA1 || a > 0xFE) { return -1, 1; }
    } else {
        if gb && a == 0x80 { return 0x20AC, 1; }
        if a <= 0x80 || a == 0xFF { return -1, 1; }
    }
    let b = charset_byte(es, s, i + 1);
    if b < 0 { return -1, 0; }
    var cp: i64 = 0;
    if gb {
        if b >= 0x30 && b <= 0x39 {
            let c = charset_byte(es, s, i + 2);
            if c < 0 { return -1, 0; }
            if c < 0x81 || c > 0xFE { return -1, 1; }
            let d = charset_byte(es, s, i + 3);
            if d < 0 { return -1, 0; }
            if d < 0x30 || d > 0x39 { return -1, 1; }
            cp = gb_range(es, (((a - 0x81) * 10 + b - 0x30) * 126 + c - 0x81) * 10 + d - 0x30, 0);
            if cp == 0 { return -1, 4; }
            return cp, 4;
        }
        if b >= 0x40 && b != 0x7F && b <= 0xFE {
            let trail = b - (if b < 0x7F { 0x40 } else { 0x41 });
            cp = charset_at(es, INDEX_GB18030 + (a - 0x81) * 190 + trail);
        }
    } else if kind == ENC_KR {
        if b >= 0x41 && b <= 0xFE { cp = charset_at(es, INDEX_EUC_KR + (a - 0x81) * 190 + b - 0x41); }
    } else if kind == ENC_BIG5 {
        if (b >= 0x40 && b < 0x7F) || (b >= 0xA1 && b <= 0xFE) {
            let p = (a - 0x81) * 157 + b - (if b < 0x7F { 0x40 } else { 0x62 });
            // Four Big5 pairs expand into two code points.
            if p == 1133 || p == 1135 || p == 1164 || p == 1166 { return -p, 2; }
            cp = charset_at(es, INDEX_BIG5 + p);
        }
    } else if kind == ENC_SJIS {
        if b >= 0x40 && b != 0x7F && b <= 0xFC {
            let lead = a - (if a < 0xA0 { 0x81 } else { 0xC1 });
            let p = lead * 188 + b - (if b < 0x7F { 0x40 } else { 0x41 });
            if p >= 8836 && p <= 10715 { return 0xE000 + p - 8836, 2; }
            cp = charset_at(es, INDEX_JIS0208 + p);
        }
    } else if kind == ENC_JP && b >= 0xA1 && b <= 0xFE {
        if a == 0x8E {
            if b <= 0xDF { cp = 0xFF61 + b - 0xA1; }
        } else if a == 0x8F {
            let c = charset_byte(es, s, i + 2);
            if c < 0 { return -1, 0; }
            if c >= 0xA1 && c <= 0xFE { cp = charset_at(es, INDEX_JIS0212 + (b - 0xA1) * 94 + c - 0xA1); }
            if cp != 0 { return cp, 3; }
            return -1, if c < 0x80 { 2 } else { 3 };
        } else { cp = charset_at(es, INDEX_JIS0208 + (a - 0xA1) * 94 + b - 0xA1); }
    }
    if cp != 0 { return cp, 2; }
    // A malformed sequence cannot consume a following ASCII delimiter.
    return -1, if b < 0x80 { 1 } else { 2 };
}

// ISO-2022-JP changes alphabets with escape sequences. Bit 2 records a
// successful switch without intervening output. Two in a row are an error.
const JP_ASCII: i64 = 0;
const JP_ROMAN: i64 = 1;
const JP_KANA: i64 = 2;
const JP_JIS: i64 = 3;
fn charset_iso(es: const Es&, s: TextInput, i: i64, a: i64, state: i64, stream: bool) -> i64, i64, i64 {
    let mode = state & 3;
    if a == 0x1B {
        let b = charset_byte(es, s, i + 1);
        let c = charset_byte(es, s, i + 2);
        if stream && (b < 0 || ((b == 0x24 || b == 0x28) && c < 0)) { return -1, 0, state; }
        var next: i64 = -1;
        if b == 0x28 {
            if c == 0x42 { next = JP_ASCII; }
            if c == 0x4A { next = JP_ROMAN; }
            if c == 0x49 { next = JP_KANA; }
        } else if b == 0x24 && (c == 0x40 || c == 0x42) { next = JP_JIS; }
        if next < 0 { return -1, 1, mode; }
        return if state >= 4 { -1 } else { -2 }, 3, next | 4;
    }
    if mode == JP_KANA {
        if a >= 0x21 && a <= 0x5F { return 0xFF61 + a - 0x21, 1, mode; }
    } else if mode == JP_JIS {
        if a >= 0x21 && a < 0x7F {
            let b = charset_byte(es, s, i + 1);
            if b < 0 { return -1, 0, mode; }
            if b == 0x1B { return -1, 1, mode; }
            if b >= 0x21 && b < 0x7F {
                let cp = charset_at(es, INDEX_JIS0208 + (a - 0x21) * 94 + b - 0x21);
                if cp != 0 { return cp, 2, mode; }
            }
            return -1, 2, mode;
        }
    } else if a < 0x80 && a != 0x0E && a != 0x0F {
        if mode == JP_ROMAN && a == 0x5C { return 0xA5, 1, mode; }
        if mode == JP_ROMAN && a == 0x7E { return 0x203E, 1, mode; }
        return a, 1, mode;
    }
    return -1, 1, mode;
}
fn charset_step(es: const Es&, s: TextInput, i: i64, a: i64, kind: i64) -> i64, i64 {
    if kind == ENC_UTF8 { return charset_utf8(es, s, i, a); }
    if kind == ENC_LE || kind == ENC_BE { return charset_utf16(es, s, i, kind == ENC_LE); }
    return charset_pair(es, s, i, kind, a);
}
fn charset_decode(es: Es&, kind: i64, bytes: i64, fatal: bool, stream: bool, state: i64) -> Val {
    if !stream && state == 0 && kind != ENC_LE && kind != ENC_BE && kind != ENC_ISO && kind != ENC_REPLACE && kind != -1 {
        var ascii = true;
        for c in str_units(es, bytes) { if c >= 128 { ascii = false; break; } }
        if ascii { return v_str(bytes); }
    }
    let input = es.strs[bytes];
    let s = TextInput { start: input.start, len: input.len, state: state };
    return charset_read(es, kind, s, fatal, stream);
}
fn charset_read(es: Es&, kind: i64, s: TextInput, fatal: bool, stream: bool) -> Val {
    if !charset_ready(es, kind) { return v_null(); }
    var i = -((s.state >> 24) & 3);
    var mode = s.state >> 26;
    let at = es.units.len;
    if kind == ENC_REPLACE && s.len != 0 {
        es.units.push(0xFFFD);
        i = s.len;
    }
    while i < s.len {
        let a = charset_byte(es, s, i);
        if a < 0x80 && kind != ENC_LE && kind != ENC_BE && kind != ENC_ISO {
            es.units.push(a as! u16);
            i += 1;
            continue;
        }
        var cp: i64 = 0;
        var count: i64 = 0;
        if kind == ENC_ISO {
            let point, n, next = charset_iso(es, s, i, a, mode, stream);
            cp = point; count = n; mode = next;
        } else {
            let point, n = charset_step(es, s, i, a, kind);
            cp = point; count = n;
        }
        if count == 0 {
            if stream { break; }
            count = s.len - i;
        }
        i += count;
        if cp == -2 { continue; }
        if cp == -1 {
            if fatal { es.units.resize(at); return v_null(); }
            cp = 0xFFFD;
        } else if cp < -2 {
            push_cp(es.units, if cp == -1133 || cp == -1135 { 0xCA } else { 0xEA });
            cp = if cp == -1133 || cp == -1164 { 0x304 } else { 0x30C };
        }
        push_cp(es.units, cp);
    }
    let value = v_str(js_tail(es, at));
    if !stream { return value; }
    let pending = charset_wait(es, s, i, mode);
    let result: Val[2] = [value, v_int(pending)];
    return v_obj(array_from_vals(es, result[..]));
}

// A form or URL normally uses a single encoding. Keep one inverse map
// per VM, indexed by Unicode scalar, with zero meaning "no pointer".
fn prefer_last_big5(cp: i64) -> bool {
    return cp == 0x2550 || cp == 0x255E || cp == 0x2561 || cp == 0x256A || cp == 0x5341 || cp == 0x5345;
}
fn charset_pointer(es: Es&, kind: i64, cp: i64) -> i64 {
    if kind >= 0 {
        for p in 128 { if charset_at(es, kind + p) == cp { return p; } }
        return -1;
    }
    if es.charset_last != kind {
        var offset = INDEX_JIS0208;
        var start: i64 = 0;
        var end: i64 = 94 * 94;
        if kind == ENC_GBK || kind == ENC_GB18030 { offset = INDEX_GB18030; end = INDEX_GB18030_LEN; }
        else if kind == ENC_BIG5 { offset = INDEX_BIG5; start = 32 * 157; end = INDEX_BIG5_LEN; }
        else if kind == ENC_KR { offset = INDEX_EUC_KR; end = INDEX_EUC_KR_LEN; }
        else if kind == ENC_SJIS { end = INDEX_JIS0208_LEN; }
        es.charset_reverse.clear();
        es.charset_reverse.resize(if kind == ENC_BIG5 { 196608 } else { 65536 }, 0);
        for p in start..end {
            if kind == ENC_SJIS && p >= 8272 && p <= 8835 { continue; }
            let point = charset_at(es, offset + p);
            if point == 0 || point >= es.charset_reverse.len { continue; }
            if es.charset_reverse[point] == 0 || (kind == ENC_BIG5 && prefer_last_big5(point)) {
                es.charset_reverse[point] = (p + 1) as! u16;
            }
        }
        es.charset_last = kind;
    }
    if cp >= es.charset_reverse.len { return -1; }
    return (es.charset_reverse[cp] as i64) - 1;
}

// The GB18030-2005 private-use mappings are asymmetric.
fn gb_private(cp: i64) -> i64 {
    if cp >= 0xE78D && cp <= 0xE793 { return 0xA6D9 + cp - 0xE78D; }
    if cp == 0xE794 || cp == 0xE795 { return 0xA6EC + cp - 0xE794; }
    if cp == 0xE796 { return 0xA6F3; }
    if cp == 0xE81E || cp == 0xE826 || cp == 0xE82B || cp == 0xE82C || cp == 0xE832 || cp == 0xE843 {
        return 0xFE59 + cp - 0xE81E;
    }
    if cp == 0xE854 || cp == 0xE864 { return 0xFE90 + cp - 0xE854; }
    return -1;
}
// Packed output bytes, high byte first, or -1 for a numeric reference.
fn charset_code(es: Es&, kind: i64, cp: i64) -> i64 {
    if cp < 128 { return cp; }
    if kind == ENC_USER {
        if cp >= 0xF780 && cp <= 0xF7FF { return cp - 0xF700; }
        return -1;
    }
    if kind == ENC_SJIS || kind == ENC_JP {
        if cp == 0xA5 { return 0x5C; }
        if cp == 0x203E { return 0x7E; }
        if kind == ENC_SJIS && cp == 0x80 { return 0x80; }
        if cp >= 0xFF61 && cp <= 0xFF9F {
            return (if kind == ENC_JP { 0x8EA1 } else { 0xA1 }) + cp - 0xFF61;
        }
    }
    if kind == ENC_GBK || kind == ENC_GB18030 {
        if cp == 0xE5E5 { return -1; }
        if kind == ENC_GBK && cp == 0x20AC { return 0x80; }
        if cp >= 0xE78D && cp <= 0xE864 {
            let code = gb_private(cp);
            if code >= 0 { return code; }
        }
    }
    let p = charset_pointer(es, kind, cp);
    if p < 0 {
        if kind != ENC_GB18030 { return -1; }
        let q = gb_range(es, cp, 1);
        return (q / 12600 + 0x81) * 16777216 + ((q / 1260) % 10 + 0x30) * 65536 +
            ((q / 10) % 126 + 0x81) * 256 + q % 10 + 0x30;
    }
    if kind >= 0 { return p + 128; }
    if kind == ENC_KR { return (p / 190 + 0x81) * 256 + p % 190 + 0x41; }
    if kind == ENC_GBK || kind == ENC_GB18030 {
        return (p / 190 + 0x81) * 256 + p % 190 + (if p % 190 < 0x3F { 0x40 } else { 0x41 });
    }
    if kind == ENC_BIG5 {
        return (p / 157 + 0x81) * 256 + p % 157 + (if p % 157 < 0x3F { 0x40 } else { 0x62 });
    }
    if kind == ENC_SJIS {
        let lead = p / 188;
        return (lead + (if lead < 31 { 0x81 } else { 0xC1 })) * 256 +
            p % 188 + (if p % 188 < 63 { 0x40 } else { 0x41 });
    }
    let base = if kind == ENC_ISO { 0x21 } else { 0xA1 };
    return (p / 94 + base) * 256 + p % 94 + base;
}
fn charset_switch(es: Es&, mode: i64) {
    es.units.push(0x1B);
    if mode == JP_JIS { es.units.push(0x24); es.units.push(0x42); }
    else {
        es.units.push(0x28);
        es.units.push(if mode == JP_ROMAN { 0x4A } else { 0x42 });
    }
}
fn charset_bytes(es: Es&, code: i64) {
    if code > 0xFFFF {
        es.units.push((code >> 24) as! u16);
        es.units.push(((code >> 16) & 255) as! u16);
    }
    if code > 255 { es.units.push(((code >> 8) & 255) as! u16); }
    es.units.push((code & 255) as! u16);
}
// Group adjacent bytes in one string. A number between runs is a
// character that the URL or form encoder must escape as a reference.
fn charset_encode(es: Es&, name: Val, text: Val) -> Val {
    if name.k != VK_STR || text.k != VK_STR { return v_null(); }
    let kind = charset_kind(es, name.r);
    if !charset_ready(es, kind) { return v_null(); }
    let out = array_new(es);
    var at = es.units.len;
    if kind == ENC_UTF8 || kind == ENC_LE || kind == ENC_BE || kind == ENC_REPLACE {
        var b: u8[>..] = [];
        str_utf8(es, text.r, b);
        for c in b { es.units.push(c as u16); }
        let piece = js_tail(es, at);
        el_push(es, out, v_str(piece));
        return v_obj(out);
    }
    let len = es.strs[text.r].len;
    var mode = JP_ASCII;
    var i: i64 = 0;
    while i < len {
        let scalar, width = utf16_scalar(str_units(es, text.r), i);
        i += width;
        var cp = scalar;
        if cp == 0x2212 && (kind == ENC_JP || kind == ENC_ISO || kind == ENC_SJIS) { cp = 0xFF0D; }
        var code: i64 = -1;
        if kind == ENC_ISO {
            var next = mode;
            if cp == 0x0E || cp == 0x0F || cp == 0x1B {
                if mode == JP_JIS { next = JP_ASCII; }
                cp = 0xFFFD;
            } else if cp == 0xA5 || cp == 0x203E {
                next = JP_ROMAN;
                code = if cp == 0xA5 { 0x5C } else { 0x7E };
            } else if cp < 0x80 {
                if mode != JP_ROMAN || cp == 0x5C || cp == 0x7E { next = JP_ASCII; }
                code = cp;
            } else {
                if cp >= 0xFF61 && cp <= 0xFF9F { cp = charset_at(es, INDEX_ISO_2022_JP_KATAKANA + cp - 0xFF61); }
                code = charset_code(es, kind, cp);
                if code >= 0 { next = JP_JIS; }
                else if mode == JP_JIS { next = JP_ASCII; }
            }
            if next != mode { charset_switch(es, next); mode = next; }
        } else { code = charset_code(es, kind, cp); }
        if code >= 0 { charset_bytes(es, code); continue; }
        if es.units.len > at {
            let piece = js_tail(es, at);
            el_push(es, out, v_str(piece));
            at = es.units.len;
        }
        el_push(es, out, v_int(cp));
    }
    if mode != JP_ASCII { charset_switch(es, JP_ASCII); }
    if es.units.len > at {
        let piece = js_tail(es, at);
        el_push(es, out, v_str(piece));
    }
    return v_obj(out);
}

// TextEncoder.encodeInto leaves the next scalar untouched when only
// part of it would fit. Report UTF-16 input units and UTF-8 output bytes.
fn utf8_into(u: const u16[:], out: u8[:]) -> i64, i64 {
    var i: i64 = 0;
    var pos: i64 = 0;
    while i < u.len && pos < out.len {
        if u[i] < 128 {
            out[pos] = u[i] as! u8;
            pos += 1;
            i += 1;
            continue;
        }
        let cp, width = utf16_scalar(u, i);
        let n = if cp < 0x800 { 2 } else if cp < 0x10000 { 3 } else { 4 };
        if pos + n > out.len { break; }
        if n == 2 { out[pos] = (0xC0 | (cp >> 6)) as! u8; }
        else {
            if n == 3 { out[pos] = (0xE0 | (cp >> 12)) as! u8; }
            else {
                out[pos] = (0xF0 | (cp >> 18)) as! u8;
                out[pos + 1] = (0x80 | ((cp >> 12) & 63)) as! u8;
            }
            out[pos + n - 2] = (0x80 | ((cp >> 6) & 63)) as! u8;
        }
        out[pos + n - 1] = (0x80 | (cp & 63)) as! u8;
        i += width;
        pos += n;
    }
    return i, pos;
}
