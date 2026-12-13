// Unicode normalization, shared by standalone JS, documents and workers.
// Keep the read-only tables in the executable so pages share their memory.
import es_core;
import es_normalize_tables;

// Decomposition keys pack a scalar and the start of its UTF-16 mapping.
// The sentinel supplies the length of the last mapping.
fn norm_mapping(cp: i64, compatible: bool) -> i64 {
    if cp < 0xA0 { return -1; }
    var a: i64 = 0;
    var b = UCD_DECOMP.len - 1;
    while a < b {
        let i = (a + b) >> 1;
        let key = (UCD_DECOMP[i] as i64) >> 14;
        if key < cp { a = i + 1; }
        else if key > cp { b = i; }
        else {
            if !compatible && ((UCD_COMPAT[i >> 3] as i64) & (1 << (i & 7))) != 0 { return -1; }
            return i;
        }
    }
    return -1;
}

fn norm_class(cp: i64) -> i64 {
    if cp < 0x300 { return 0; }
    var a: i64 = 0;
    var b = UCD_CCC.len;
    while a < b {
        let i = (a + b) >> 1;
        let row = UCD_CCC[i] as i64;
        if (row >> 8) < cp { a = i + 1; }
        else if (row >> 8) > cp { b = i; }
        else { return row & 255; }
    }
    return 0;
}

// Each scratch word carries a scalar and its canonical combining class.
recursive fn norm_expand(out: u32[>..]&, cp: i64, compatible: bool) {
    if cp >= 0xAC00 && cp <= 0xD7A3 {
        let s = cp - 0xAC00;
        out.push(((0x1100 + s / 588) << 8) as u32);
        out.push(((0x1161 + (s % 588) / 28) << 8) as u32);
        if s % 28 != 0 { out.push(((0x11A7 + s % 28) << 8) as u32); }
        return;
    }
    let i = norm_mapping(cp, compatible);
    if i < 0 { out.push(((cp << 8) | norm_class(cp)) as u32); return; }
    var j = (UCD_DECOMP[i] as i64) & 16383;
    let end = (UCD_DECOMP[i + 1] as i64) & 16383;
    while j < end {
        let part, width = utf16_scalar(UCD_UNITS[..], j);
        norm_expand(out, part, compatible);
        j += width;
    }
}

// Most runs are already in order. A stable counting sort bounds the
// work even for a long sequence of out-of-order combining marks.
fn norm_order_run(out: u32[>..]&, first: i64, end: i64) {
    if end - first < 24 {
        for i in first + 1..end {
            let item = out[i];
            var j = i;
            while j > first && (out[j - 1] & 255) > (item & 255) {
                out[j] = out[j - 1];
                j -= 1;
            }
            out[j] = item;
        }
        return;
    }
    var idx: i64[256] = [0; 256];
    for i in first..end { idx[out[i] & 255] += 1; }
    var pos: i64 = 0;
    for j in 256 { let n = idx[j]; idx[j] = pos; pos += n; }
    var sorted: u32[>..] = [];
    sorted.resize(end - first, 0);
    for i in first..end {
        let cl = out[i] & 255;
        sorted[idx[cl]] = out[i];
        idx[cl] += 1;
    }
    for i in sorted.len { out[first + i] = sorted[i]; }
}

fn norm_order(out: u32[>..]&) {
    var first: i64 = 0;
    var prev: i64 = 0;
    var disorder = false;
    for i in out.len {
        let cl = (out[i] as i64) & 255;
        if cl == 0 {
            if disorder { norm_order_run(out, first, i); disorder = false; }
            first = i + 1;
        } else if cl < prev { disorder = true; }
        prev = cl;
    }
    if disorder { norm_order_run(out, first, out.len); }
}

fn norm_pair(starter: i64, next: i64) -> i64 {
    if next < 0x300 { return -1; }
    if starter >= 0x1100 && starter < 0x1113 && next >= 0x1161 && next < 0x1176 {
        return 0xAC00 + ((starter - 0x1100) * 21 + next - 0x1161) * 28;
    }
    if starter >= 0xAC00 && starter <= 0xD7A3 && (starter - 0xAC00) % 28 == 0 && next > 0x11A7 && next < 0x11C3 {
        return starter + next - 0x11A7;
    }
    // The reverse table indexes only mappings allowed in NFC, sorted
    // lexicographically by the two input scalars.
    var a: i64 = 0;
    var b = UCD_COMPOSE.len;
    while a < b {
        let i = (a + b) >> 1;
        let row = UCD_DECOMP[UCD_COMPOSE[i]] as i64;
        let start = row & 16383;
        let l, width = utf16_scalar(UCD_UNITS[..], start);
        let r, _w = utf16_scalar(UCD_UNITS[..], start + width);
        if l < starter || (l == starter && r < next) { a = i + 1; }
        else if l > starter || r > next { b = i; }
        else { return row >> 14; }
    }
    return -1;
}

fn norm_compose(out: u32[>..]&) {
    var starter: i64 = -1;
    var prev: i64 = 0;
    var size: i64 = 0;
    for i in out.len {
        let word = out[i] as i64;
        let cl = word & 255;
        if starter >= 0 && (prev == 0 || cl > prev) {
            let cp = norm_pair((out[starter] as i64) >> 8, word >> 8);
            if cp >= 0 { out[starter] = (cp << 8) as u32; continue; }
        }
        if cl == 0 { starter = size; }
        prev = cl;
        out[size] = out[i];
        size += 1;
    }
    out.resize(size);
}

fn normalized_string(es: Es&, s: i64, compatible: bool, compose: bool) -> i64 {
    let v = es.strs[s];
    let end = v.start + v.len;
    var i = v.start;
    // Every Latin-1 character is already in NFC. In the other forms
    // transformations only begin at the first no-break space or above.
    let quick = if compose && !compatible { 256 } else { 160 };
    while i < end && es.units[i] < quick { i += 1; }
    if i == end { return s; }
    // The last character of the unmodified prefix can still combine with a following mark.
    let prefix = max(v.start, i - 1);
    i = prefix;
    var out: u32[>..] = [];
    while i < end {
        let cp, width = utf16_scalar(es.units[..end], i);
        // Lone surrogates in JS strings survive normalization.
        norm_expand(out, if width == 1 { es.units[i] as i64 } else { cp }, compatible);
        i += width;
    }
    norm_order(out);
    if compose { norm_compose(out); }
    let mark = es.units.len;
    i = prefix;
    for word in out {
        let cp = (word as i64) >> 8;
        if es.units.len == mark {
            if i < end && cp == es.units[i] as i64 { i += 1; continue; }
            if cp >= 0x10000 && i < end {
                let orig, width = utf16_scalar(es.units[..end], i);
                if orig == cp { i += width; continue; }
            }
            for j in v.start..i { es.units.push(es.units[j]); }
        }
        push_cp(es.units, cp);
    }
    if es.units.len == mark { return s; }
    return js_tail(es, mark);
}
