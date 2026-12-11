// Outlines of OpenType fonts with PostScript shapes: the CFF table.
import ks_font;

// The table at `at`: where its lists are goes into the face. False if it
// can't be read.
fn cff_parse(es: Es&, face: i64, at: i64) -> bool {
    if fu8(es, at) != 1 { return false; }
    let names = at + fu8(es, at + 2);
    let tops = cff_after(es, names);
    let strings = cff_after(es, tops);
    let global = cff_after(es, strings);
    let top, end = cff_item(es, tops, 0);
    if top < 0 { return false; }
    let chars = cff_dict(es, top, end, 17, 0);
    if chars <= 0 { return false; }
    es.faces[face].cff = at;
    es.faces[face].cff_chars = at + (chars as! i64);
    es.faces[face].cff_global = global;
    let fds = cff_dict(es, top, end, 1236, 0);
    if fds > 0 {
        es.faces[face].cff_fds = at + (fds as! i64);
        es.faces[face].cff_pick = at + (cff_dict(es, top, end, 1237, 0) as! i64);
    } else { let own = cff_subrs(es, at, top, end); es.faces[face].cff_own = own; }
    return true;
}
// The subroutines of the private part a dictionary tells of, or -1.
fn cff_subrs(es: const Es&, at: i64, lo: i64, hi: i64) -> i64 {
    let size = cff_dict(es, lo, hi, 18, 0) as! i64;
    let off = cff_dict(es, lo, hi, 18, 1) as! i64;
    if size <= 0 || off <= 0 { return -1; }
    let rel = cff_dict(es, at + off, at + off + size, 19, 0) as! i64;
    if rel <= 0 { return -1; }
    return at + off + rel;
}
// A list's i-th item: where it starts and ends, or -1.
fn cff_item(es: const Es&, at: i64, i: i64) -> i64, i64 {
    let n = fu16(es, at);
    if i < 0 || i >= n { return -1, -1; }
    let size = fu8(es, at + 2);
    let base = at + 2 + (n + 1) * size;
    return base + cff_off(es, at + 3 + i * size, size), base + cff_off(es, at + 3 + (i + 1) * size, size);
}
fn cff_off(es: const Es&, at: i64, size: i64) -> i64 { var v: i64 = 0; for k in size { v = v * 256 + fu8(es, at + k); } return v; }
fn cff_after(es: const Es&, at: i64) -> i64 {
    let n = fu16(es, at);
    if n == 0 { return at + 2; }
    let _a, z = cff_item(es, at, n - 1);
    return z;
}
// The k-th of the numbers given for an entry of a dictionary (12 is followed
// by another number: 1200 more), or 0.
fn cff_dict(es: const Es&, lo: i64, hi: i64, op: i64, k: i64) -> f64 {
    var nums: f64[8] = [0.0; 8];
    var n: i64 = 0;
    var p = lo;
    while p < hi {
        let c = fu8(es, p);
        p += 1;
        if c <= 21 {
            var o = c;
            if c == 12 { o = 1200 + fu8(es, p); p += 1; }
            if o == op { if k < n { return nums[k]; } return 0.0; }
            n = 0;
            continue;
        }
        var v = 0.0;
        if c == 28 { v = fi16(es, p) as f64; p += 2; }
        else if c == 29 { v = (fi16(es, p) * 65536 + fu16(es, p + 2)) as f64; p += 4; }
        else if c == 30 { while p < hi && (fu8(es, p) & 15) != 15 && (fu8(es, p) >> 4) != 15 { p += 1; } p += 1; }
        else if c >= 32 && c <= 246 { v = (c - 139) as f64; }
        else if c >= 247 && c <= 250 { v = ((c - 247) * 256 + fu8(es, p) + 108) as f64; p += 1; }
        else if c >= 251 && c <= 254 { v = (-(c - 251) * 256 - fu8(es, p) - 108) as f64; p += 1; }
        if n < 8 { nums[n] = v; n += 1; }
    }
    return 0.0;
}
struct CffPen { a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, x: f64 = 0.0, y: f64 = 0.0, sx: f64 = 0.0, sy: f64 = 0.0, on: bool = false }
fn cff_seg(es: Es&, p: const CffPen&, x0: f64, y0: f64, x1: f64, y1: f64) {
    es.segs.push(p.a * x0 + p.c * y0 + p.e); es.segs.push(p.b * x0 + p.d * y0 + p.f);
    es.segs.push(p.a * x1 + p.c * y1 + p.e); es.segs.push(p.b * x1 + p.d * y1 + p.f);
}
fn cff_close(es: Es&, p: CffPen&) {
    if p.on && (p.x != p.sx || p.y != p.sy) { cff_seg(es, p, p.x, p.y, p.sx, p.sy); }
    p.on = false;
}
fn cff_move(es: Es&, p: CffPen&, dx: f64, dy: f64) {
    cff_close(es, p);
    p.x += dx; p.y += dy;
    p.sx = p.x; p.sy = p.y;
    p.on = true;
}
fn cff_line(es: Es&, p: CffPen&, dx: f64, dy: f64) {
    cff_seg(es, p, p.x, p.y, p.x + dx, p.y + dy);
    p.x += dx; p.y += dy;
}
fn cff_curve(es: Es&, p: CffPen&, d1x: f64, d1y: f64, d2x: f64, d2y: f64, d3x: f64, d3y: f64) {
    let x0 = p.x; let y0 = p.y;
    let x1 = x0 + d1x; let y1 = y0 + d1y;
    let x2 = x1 + d2x; let y2 = y1 + d2y;
    let x3 = x2 + d3x; let y3 = y2 + d3y;
    var px = x0; var py = y0;
    for i in 1..9 {
        let t = (i as f64) / 8.0;
        let u = 1.0 - t;
        let qx = u * u * u * x0 + 3.0 * u * u * t * x1 + 3.0 * u * t * t * x2 + t * t * t * x3;
        let qy = u * u * u * y0 + 3.0 * u * u * t * y1 + 3.0 * u * t * t * y2 + t * t * t * y3;
        cff_seg(es, p, px, py, qx, qy);
        px = qx; py = qy;
    }
    p.x = x3; p.y = y3;
}
fn cff_bias(n: i64) -> i64 { if n < 1240 { return 107; } if n < 33900 { return 1131; } return 32768; }
// Which set of subroutines a glyph goes by.
fn cff_set(es: const Es&, face: i64, g: i64) -> i64 {
    let f = es.faces[face];
    if f.cff_fds <= 0 { return f.cff_own; }
    var k: i64 = 0;
    let at = f.cff_pick;
    if fu8(es, at) == 0 { k = fu8(es, at + 1 + g); }
    else {
        let n = fu16(es, at + 1);
        for i in n { if g >= fu16(es, at + 3 + i * 3) && g < fu16(es, at + 6 + i * 3) { k = fu8(es, at + 5 + i * 3); break; } }
    }
    let lo, hi = cff_item(es, f.cff_fds, k);
    if lo < 0 { return -1; }
    return cff_subrs(es, f.cff, lo, hi);
}
// A glyph's outline, through a transform, on es.segs.
fn cff_outline(es: Es&, face: i64, g: i64, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64) {
    let own = cff_set(es, face, g);
    let global = es.faces[face].cff_global;
    let chars = es.faces[face].cff_chars;
    var p, end = cff_item(es, chars, g);
    if p < 0 { return; }
    var pen = CffPen { a: a, b: b, c: c, d: d, e: e, f: f };
    var s: f64[64] = [0.0; 64];
    var n: i64 = 0;
    var stems: i64 = 0;
    var first = true;   // what may come with the glyph's width
    var back: i64[24] = [0; 24];
    var deep: i64 = 0;
    var left: i64 = 200000;
    while left > 0 {
        left -= 1;
        if p >= end {
            if deep == 0 { break; }
            deep -= 2; p = back[deep]; end = back[deep + 1];
            continue;
        }
        let op = fu8(es, p);
        p += 1;
        if op == 28 || op >= 32 {
            var v = 0.0;
            if op == 28 { v = fi16(es, p) as f64; p += 2; }
            else if op <= 246 { v = (op - 139) as f64; }
            else if op <= 250 { v = ((op - 247) * 256 + fu8(es, p) + 108) as f64; p += 1; }
            else if op <= 254 { v = (-(op - 251) * 256 - fu8(es, p) - 108) as f64; p += 1; }
            else { v = (fi16(es, p) as f64) + (fu16(es, p + 2) as f64) / 65536.0; p += 4; }
            if n < 64 { s[n] = v; n += 1; }
            continue;
        }
        if op == 10 || op == 29 {
            if n == 0 { break; }
            n -= 1;
            let set = if op == 10 { own } else { global };
            if set < 0 { break; }
            let lo, hi = cff_item(es, set, (s[n] as! i64) + cff_bias(fu16(es, set)));
            if lo < 0 || deep >= 24 { break; }
            back[deep] = p; back[deep + 1] = end;
            deep += 2;
            p = lo; end = hi;
            continue;
        }
        if op == 11 {
            if deep == 0 { break; }
            deep -= 2; p = back[deep]; end = back[deep + 1];
            continue;
        }
        // a width goes before all else
        if first {
            let odd = (op == 1 || op == 3 || op == 18 || op == 23 || op == 19 || op == 20) && n % 2 == 1 || op == 21 && n > 2 || (op == 22 || op == 4) && n > 1 || op == 14 && (n == 1 || n == 5);
            if odd { for i in 1..n { s[i - 1] = s[i]; } n -= 1; }
            first = false;
        }
        if op == 1 || op == 3 || op == 18 || op == 23 { stems += n / 2; n = 0; }
        else if op == 19 || op == 20 { stems += n / 2; n = 0; p += (stems + 7) / 8; }
        else if op == 21 { if n >= 2 { cff_move(es, pen, s[n - 2], s[n - 1]); } n = 0; }
        else if op == 22 { if n >= 1 { cff_move(es, pen, s[n - 1], 0.0); } n = 0; }
        else if op == 4 { if n >= 1 { cff_move(es, pen, 0.0, s[n - 1]); } n = 0; }
        else if op == 5 { var i: i64 = 0; while i + 1 < n { cff_line(es, pen, s[i], s[i + 1]); i += 2; } n = 0; }
        else if op == 6 || op == 7 {
            var across = op == 6;
            for i in n { if across { cff_line(es, pen, s[i], 0.0); } else { cff_line(es, pen, 0.0, s[i]); } across = !across; }
            n = 0;
        }
        else if op == 8 || op == 24 {
            var i: i64 = 0;
            while i + 5 < n { cff_curve(es, pen, s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]); i += 6; }
            if op == 24 && i + 1 < n { cff_line(es, pen, s[i], s[i + 1]); }
            n = 0;
        }
        else if op == 25 {
            var i: i64 = 0;
            while i + 7 < n { cff_line(es, pen, s[i], s[i + 1]); i += 2; }
            if i + 5 < n { cff_curve(es, pen, s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]); }
            n = 0;
        }
        else if op == 26 || op == 27 {
            var i: i64 = 0;
            var extra = 0.0;
            if n % 4 == 1 { extra = s[0]; i = 1; }
            while i + 3 < n {
                if op == 26 { cff_curve(es, pen, extra, s[i], s[i + 1], s[i + 2], 0.0, s[i + 3]); }
                else { cff_curve(es, pen, s[i], extra, s[i + 1], s[i + 2], s[i + 3], 0.0); }
                extra = 0.0;
                i += 4;
            }
            n = 0;
        }
        else if op == 30 || op == 31 {
            var across = op == 31;
            var i: i64 = 0;
            while i + 3 < n {
                var last = 0.0;
                if n - i == 5 { last = s[i + 4]; }
                if across { cff_curve(es, pen, s[i], 0.0, s[i + 1], s[i + 2], last, s[i + 3]); }
                else { cff_curve(es, pen, 0.0, s[i], s[i + 1], s[i + 2], s[i + 3], last); }
                across = !across;
                i += 4;
            }
            n = 0;
        }
        else if op == 12 {
            let o = fu8(es, p);
            p += 1;
            if o == 35 && n >= 12 { cff_curve(es, pen, s[0], s[1], s[2], s[3], s[4], s[5]); cff_curve(es, pen, s[6], s[7], s[8], s[9], s[10], s[11]); }
            else if o == 34 && n >= 7 { cff_curve(es, pen, s[0], 0.0, s[1], s[2], s[3], 0.0); cff_curve(es, pen, s[4], 0.0, s[5], -s[2], s[6], 0.0); }
            else if o == 36 && n >= 9 { cff_curve(es, pen, s[0], s[1], s[2], s[3], s[4], 0.0); cff_curve(es, pen, s[5], 0.0, s[6], s[7], s[8], -(s[1] + s[3] + s[7])); }
            else if o == 37 && n >= 11 {
                let x = s[0] + s[2] + s[4] + s[6] + s[8];
                let y = s[1] + s[3] + s[5] + s[7] + s[9];
                cff_curve(es, pen, s[0], s[1], s[2], s[3], s[4], s[5]);
                if abs_f(x) > abs_f(y) { cff_curve(es, pen, s[6], s[7], s[8], s[9], s[10], -y); } else { cff_curve(es, pen, s[6], s[7], s[8], s[9], -x, s[10]); }
            }
            n = 0;
        }
        else if op == 14 { break; }
        else { n = 0; }
    }
    cff_close(es, pen);
}
