// Images: PNG, GIF and JPEG decoding into RGBA pixels, drawing them, and the
// JPEG and WebP encoders.
import es_core;
import es_math;
import ks_webp;
import ks_inflate;

// Room for a w x h image; image number `reuse` if it has the space.
fn img_new(es: Es&, w: i64, h: i64, reuse: i64) -> i64 {
    es.paint_serial += 1;
    let need = w * h * 4;
    if reuse >= 0 && reuse < es.imgs.len && es.imgs[reuse].room >= need {
        es.imgs[reuse].serial = es.paint_serial;
        es.imgs[reuse].dirty_end = 0;
        es.imgs[reuse].orientation = 1;
        es.imgs[reuse].raw = -1;
        es.imgs[reuse].w = w;
        es.imgs[reuse].h = h;
        let at = es.imgs[reuse].at;
        for i in need { es.ipix[at + i] = 0; }
        return reuse;
    }
    let at = es.ipix.len;
    es.ipix.resize(at + need, 0);
    var id = es.imgs.len;
    let m = Img { w: w, h: h, at: at, room: need, serial: es.paint_serial };
    if es.img_free.len > 0 {
        id = es.img_free[es.img_free.len - 1];
        es.img_free.pop();
        es.imgs[id] = m;
    } else { es.imgs.push(m); }
    es.img_order.push(id);
    return id;
}
fn put_px(es: Es&, at: i64, r: i64, g: i64, b: i64, a: i64) {
    es.ipix[at] = r as! u8; es.ipix[at + 1] = g as! u8; es.ipix[at + 2] = b as! u8; es.ipix[at + 3] = a as! u8;
}
// The TIFF directory in a JPEG APP1 or PNG eXIf chunk. Only the
// primary image's inline SHORT orientation is relevant here.
fn exif_orientation(es: const Es&, base: i64, end: i64) -> i64 {
    if base + 8 > end { return 1; }
    let le = src_is(es, base, "II");
    if !le && !src_is(es, base, "MM") { return 1; }
    if (if le { le16(es, base + 2) } else { be16(es, base + 2) }) != 42 { return 1; }
    let offset = if le { le16(es, base + 4) + le16(es, base + 6) * 65536 } else { be32(es, base + 4) };
    let dir = base + offset;
    if offset < 8 || dir + 2 > end { return 1; }
    let count = if le { le16(es, dir) } else { be16(es, dir) };
    for i in min(count, (end - dir - 2) / 12) {
        let p = dir + 2 + i * 12;
        if le {
            if le16(es, p) != 274 || le16(es, p + 2) != 3 || be32(es, p + 4) != 0x01000000 { continue; }
        } else if be16(es, p) != 274 || be16(es, p + 2) != 3 || be32(es, p + 4) != 1 { continue; }
        let o = if le { le16(es, p + 8) } else { be16(es, p + 8) };
        if o >= 1 && o <= 8 { return o; }
    }
    return 1;
}
// Older PNG writers stored an EXIF application segment as a hex-encoded
// raw profile in compressed text. Bound this optional work separately
// from image decoding, and never infer orientation from arbitrary text.
fn png_profile_orientation(es: Es&, start: i64, end: i64) -> i64 {
    let z = start + 23; // keyword, NUL, compression method
    if end - z < 6 || end - z > 140000 || be16(es, z - 2) != 0 || (es.isrc[z] & 15) != 8 ||
       es.isrc[z] > 120 || be16(es, z) % 31 != 0 || (es.isrc[z + 1] & 32) != 0 { return 1; }
    es.idat.clear();
    if inflate_until(es, z + 2, end - 4, 140000) != end - 4 || adler32(es.idat[..]) != be32(es, end - 4) { return 1; }
    let n = es.idat.len;
    var i: i64 = 0;
    while i < n && is_space_unit(es.idat[i] as i64) { i += 1; }
    if i + 4 >= n || es.idat[i] != 'e' || es.idat[i+1] != 'x' || es.idat[i+2] != 'i' || es.idat[i+3] != 'f' { return 1; }
    i += 4;
    while i < n && is_space_unit(es.idat[i] as i64) { i += 1; }
    var count: i64 = 0;
    while i < n && is_digit_unit(es.idat[i] as i64) {
        count = count * 10 + (es.idat[i] as i64) - '0';
        if count > 65535 { return 1; }
        i += 1;
    }
    if count < 14 || i >= n || !is_space_unit(es.idat[i] as i64) { return 1; }
    let mark = es.isrc.len;
    var high: i64 = -1;
    for j in i..n {
        let c = es.idat[j] as i64;
        if is_space_unit(c) { continue; }
        let digit = hexv(c);
        if digit < 0 { es.isrc.resize(mark); return 1; }
        if high < 0 { high = digit; }
        else { es.isrc.push((high * 16 + digit) as! u8); high = -1; }
    }
    var o: i64 = 1;
    if high < 0 && es.isrc.len == mark + count && src_is(es, mark, "Exif") && be16(es, mark + 4) == 0 {
        o = exif_orientation(es, mark + 6, es.isrc.len);
    }
    es.isrc.resize(mark);
    return o;
}
fn oriented_pixel(o: i64, x: i64, y: i64, w: i64, h: i64) -> i64 {
    if o == 1 { return y * w + x; }
    let u = if o == 2 || o == 3 || o == 7 || o == 8 { w - 1 - x } else { x };
    let v = if o == 3 || o == 4 || o == 6 || o == 7 { h - 1 - y } else { y };
    return if o >= 5 { u * h + v } else { v * w + u };
}
// Only allocate a second raster when a style requests unrotated pixels.
// Both descriptors follow the decoded image owner's GC lifetime.
fn raw_image(es: Es&, id: i64) -> i64 {
    let m = es.imgs[id];
    let o = m.orientation;
    if o == 1 { return id; }
    if m.raw >= 0 { return m.raw; }
    let w = if o >= 5 { m.h } else { m.w };
    let h = if o >= 5 { m.w } else { m.h };
    let raw = img_new(es, w, h, -1);
    es.imgs[raw].owner = m.owner;
    es.imgs[id].raw = raw;
    let at = es.imgs[raw].at;
    for y in h { for x in w {
        let src = m.at + oriented_pixel(o, x, y, w, h) * 4;
        let dst = at + (y * w + x) * 4;
        for i in 4 { es.ipix[dst + i] = es.ipix[src + i]; }
    } }
    return raw;
}
fn png_decode(es: Es&, reuse: i64, orient: bool = false) -> i64 {
    var orientation: i64 = 1;
    var saw_exif = false;
    var saw_data = false;
    let n = es.isrc.len;
    var at: i64 = 8;
    var w: i64 = 0; var h: i64 = 0; var depth: i64 = 8; var kind: i64 = 0; var lace: i64 = 0;
    var pal: i64 = -1; var pal_n: i64 = 0; var trans: i64 = -1; var trans_n: i64 = 0;
    es.itmp.clear();
    while at + 12 <= n {
        let len = be32(es, at);
        let body = at + 8;
        if len < 0 || body + len > n { break; }
        if src_is(es, at + 4, "IHDR") && len >= 13 { w = be32(es, body); h = be32(es, body + 4); depth = es.isrc[body + 8] as i64; kind = es.isrc[body + 9] as i64; lace = es.isrc[body + 12] as i64; }
        else if orient && !saw_data && src_is(es, at + 4, "eXIf") {
            orientation = exif_orientation(es, body, body + len);
            saw_exif = true;
        }
        else if orient && !saw_exif && !saw_data && src_is(es, at + 4, "zTXt") && len >= 23 && src_is(es, body, "Raw profile type exif") {
            orientation = png_profile_orientation(es, body, body + len);
            saw_exif = true;
        }
        else if src_is(es, at + 4, "PLTE") { pal = body; pal_n = len / 3; }
        else if src_is(es, at + 4, "tRNS") { trans = body; trans_n = len; }
        else if src_is(es, at + 4, "IDAT") { saw_data = true; for i in len { es.itmp.push(es.isrc[body + i]); } }
        else if src_is(es, at + 4, "IEND") { break; }
        at = body + len + 4;
    }
    if w < 1 || h < 1 || w * h > 100000000 || es.itmp.len < 6 { return -1; }
    if depth != 1 && depth != 2 && depth != 4 && depth != 8 && depth != 16 { return -1; }
    var ch: i64 = 1;
    if kind == 2 { ch = 3; } else if kind == 4 { ch = 2; } else if kind == 6 { ch = 4; } else if kind != 0 && kind != 3 { return -1; }
    // transparent colour, read before the source gives way to the data
    var tr: i64 = -1; var tg: i64 = -1; var tb: i64 = -1;
    if trans >= 0 && kind == 0 && trans_n >= 2 { tr = be16(es, trans); }
    if trans >= 0 && kind == 2 && trans_n >= 6 { tr = be16(es, trans); tg = be16(es, trans + 2); tb = be16(es, trans + 4); }
    es.ipal.clear();
    if kind == 3 {
        for i in 256 {
            var c: i64 = 255;
            if i < pal_n { c = (es.isrc[pal + i * 3] as i64) * 16777216 + (es.isrc[pal + i * 3 + 1] as i64) * 65536 + (es.isrc[pal + i * 3 + 2] as i64) * 256 + 255; }
            if trans >= 0 && i < trans_n { c = c - 255 + (es.isrc[trans + i] as i64); }
            es.ipal.push(c);
        }
    }
    es.isrc.clear();
    for x in es.itmp { es.isrc.push(x); }
    es.idat.clear();
    let whole = inflate(es, 2, es.isrc.len);
    let id = if orientation >= 5 { img_new(es, h, w, reuse) } else { img_new(es, w, h, reuse) };
    es.imgs[id].orientation = orientation;
    let out_ = es.imgs[id].at;
    let px_bits = ch * depth;
    let bpp = max(1, px_bits / 8);
    var row: i64 = 0; // start of the next filtered row in es.idat
    let sx: i64[7] = [0, 4, 0, 2, 0, 1, 0]; let sy: i64[7] = [0, 0, 4, 0, 2, 0, 1];
    let dx: i64[7] = [8, 8, 4, 4, 2, 2, 1]; let dy: i64[7] = [8, 8, 8, 4, 4, 2, 2];
    var passes: i64 = 1;
    if lace == 1 { passes = 7; }
    for p in passes {
        var x0: i64 = 0; var y0: i64 = 0; var xs: i64 = 1; var ys: i64 = 1;
        if lace == 1 { x0 = sx[p]; y0 = sy[p]; xs = dx[p]; ys = dy[p]; }
        let pw = (w - x0 + xs - 1) / xs;
        let ph = (h - y0 + ys - 1) / ys;
        if pw < 1 || ph < 1 { continue; }
        let stride = (pw * px_bits + 7) / 8;
        var prev: i64 = -1;
        for y in ph {
            if row + 1 + stride > es.idat.len { if whole { return id; } return id; }
            let f = es.idat[row] as i64;
            let cur = row + 1;
            for i in stride {
                var a: i64 = 0; var b: i64 = 0; var c: i64 = 0;
                if i >= bpp { a = es.idat[cur + i - bpp] as i64; }
                if prev >= 0 { b = es.idat[prev + i] as i64; if i >= bpp { c = es.idat[prev + i - bpp] as i64; } }
                var v = es.idat[cur + i] as i64;
                if f == 1 { v += a; } else if f == 2 { v += b; } else if f == 3 { v += (a + b) / 2; } else if f == 4 { v += paeth(a, b, c); }
                es.idat[cur + i] = (v & 255) as! u8;
            }
            for x in pw {
                let to = out_ + oriented_pixel(orientation, x0 + x * xs, y0 + y * ys, w, h) * 4;
                if depth < 8 {
                    let bit = x * depth;
                    let v = ((es.idat[cur + bit / 8] as i64) >> (8 - depth - bit % 8)) & ((1 << depth) - 1);
                    if kind == 3 { let c = es.ipal[v]; put_px(es, to, (c >> 24) & 255, (c >> 16) & 255, (c >> 8) & 255, c & 255); }
                    else { let g = v * 255 / ((1 << depth) - 1); var al: i64 = 255; if v == tr { al = 0; } put_px(es, to, g, g, g, al); }
                    continue;
                }
                let q = cur + x * px_bits / 8;
                let step = depth / 8;
                let v0 = es.idat[q] as i64;
                if kind == 3 { let c = es.ipal[v0]; put_px(es, to, (c >> 24) & 255, (c >> 16) & 255, (c >> 8) & 255, c & 255); }
                else if kind == 0 { var al: i64 = 255; if v0 == tr && step == 1 { al = 0; } put_px(es, to, v0, v0, v0, al); }
                else if kind == 4 { let al = es.idat[q + step] as i64; put_px(es, to, v0, v0, v0, al); }
                else {
                    let g = es.idat[q + step] as i64; let b = es.idat[q + 2 * step] as i64;
                    var al: i64 = 255;
                    if kind == 6 { al = es.idat[q + 3 * step] as i64; }
                    else if step == 1 && v0 == tr && g == tg && b == tb { al = 0; }
                    put_px(es, to, v0, g, b, al);
                }
            }
            prev = cur;
            row = cur + stride;
        }
    }
    return id;
}

// --------------------------------------------------------------------- GIF
fn gif_decode(es: Es&, reuse: i64, target: i64) -> i64 {
    let n = es.isrc.len;
    if n < 14 { return -1; }
    let w = le16(es, 6); let h = le16(es, 8);
    if w < 1 || h < 1 || w * h > 100000000 { return -1; }
    let flags = es.isrc[10] as i64;
    var at: i64 = 13;
    var pal: i64 = -1;
    var pal_n: i64 = 0;
    if (flags & 128) != 0 { pal = at; pal_n = 2 << (flags & 7); at += 3 * pal_n; }
    let global_pal = pal; let global_n = pal_n;
    var clear_ix: i64 = -1;
    var disposal = 0;
    var frame = 0;
    var saved: u8[>..] = [];
    let id = img_new(es, w, h, reuse);
    let out_ = es.imgs[id].at;
    while at < n {
        let k = es.isrc[at] as i64;
        if k == 0x21 && at + 2 < n {
            if es.isrc[at + 1] == 0xF9 && at + 7 < n {
                let mode = es.isrc[at + 3] as i64;
                disposal = (mode >> 2) & 7;
                if (mode & 1) != 0 { clear_ix = es.isrc[at + 6] as i64; }
            }
            at += 2;
            while at < n && es.isrc[at] != 0 { at += (es.isrc[at] as i64) + 1; }
            at += 1;
            continue;
        }
        if k != 0x2C || at + 10 >= n { break; }
        let fx = le16(es, at + 1); let fy = le16(es, at + 3); let fw = le16(es, at + 5); let fh = le16(es, at + 7);
        let ff = es.isrc[at + 9] as i64;
        at += 10;
        pal = global_pal; pal_n = global_n;
        if (ff & 128) != 0 { pal = at; pal_n = 2 << (ff & 7); at += 3 * pal_n; }
        if at >= n { break; }
        let min_code = es.isrc[at] as i64;
        at += 1;
        es.itmp.clear();
        while at < n && es.isrc[at] != 0 {
            let l = es.isrc[at] as i64;
            for i in l { if at + 1 + i < n { es.itmp.push(es.isrc[at + 1 + i]); } }
            at += l + 1;
        }
        if min_code > 11 { break; }
        // the dictionary: each code's prefix and last byte
        let clear_code = 1 << min_code;
        es.lz_pre.clear(); es.lz_byte.clear();
        for i in 4097 { es.lz_pre.push(-1); es.lz_byte.push(0); }
        for i in clear_code { es.lz_byte[i] = i; }
        var size = min_code + 1;
        var next = clear_code + 2;
        var old: i64 = -1; var first: i64 = 0;
        var acc: i64 = 0; var bits: i64 = 0; var pos: i64 = 0;
        es.idat.clear();
        loop {
            while bits < size && pos < es.itmp.len { acc = acc | ((es.itmp[pos] as i64) << bits); pos += 1; bits += 8; }
            if bits < size || es.idat.len >= fw * fh { break; }
            let code = acc & ((1 << size) - 1);
            acc = acc >> size;
            bits -= size;
            if code == clear_code { size = min_code + 1; next = clear_code + 2; old = -1; continue; }
            if code == clear_code + 1 { break; }
            var c = code;
            if old < 0 { if code >= clear_code { break; } es.idat.push(code as! u8); first = code; old = code; continue; }
            if code > next { break; }
            es.lz_stack.clear();
            if code == next { es.lz_stack.push(first); c = old; }
            while c >= clear_code { es.lz_stack.push(es.lz_byte[c]); c = es.lz_pre[c]; if c < 0 { break; } }
            first = max(c, 0);
            es.idat.push(first as! u8);
            var i = es.lz_stack.len - 1;
            while i >= 0 { es.idat.push(es.lz_stack[i] as! u8); i -= 1; }
            if next < 4096 {
                es.lz_pre[next] = old;
                es.lz_byte[next] = first;
                next += 1;
                if next == (1 << size) && size < 12 { size += 1; }
            }
            old = code;
        }
        var i: i64 = 0;
        if frame < target && disposal == 3 {
            saved.clear();
            saved.append(es.ipix[out_..out_ + 4 * w * h]);
        }
        let starts: i64[4] = [0, 4, 2, 1]; let steps: i64[4] = [8, 8, 4, 2];
        var passes: i64 = 1;
        if (ff & 64) != 0 { passes = 4; }
        for p in passes {
            var y: i64 = 0; var step: i64 = 1;
            if passes == 4 { y = starts[p]; step = steps[p]; }
            while y < fh {
                for x in fw {
                    if i >= es.idat.len { break; }
                    let v = es.idat[i] as i64;
                    i += 1;
                    if v == clear_ix || fx + x >= w || fy + y >= h || v >= pal_n { continue; }
                    put_px(es, out_ + ((fy + y) * w + fx + x) * 4, es.isrc[pal + v * 3] as i64, es.isrc[pal + v * 3 + 1] as i64, es.isrc[pal + v * 3 + 2] as i64, 255);
                }
                y += step;
            }
        }
        if frame == target { return id; }
        // Composite only up to the requested image. Disposal applies
        // after showing this frame, before drawing the next one.
        if disposal == 2 {
            for y in max(0, min(fh, h - fy)) { for x in max(0, min(fw, w - fx)) {
                put_px(es, out_ + ((fy + y) * w + fx + x) * 4, 0, 0, 0, 0);
            } }
        } else if disposal == 3 {
            for j in saved.len { es.ipix[out_ + j] = saved[j]; }
        }
        at += 1;
        frame += 1;
        clear_ix = -1;
        disposal = 0;
    }
    return if target == 0 { id } else { -1 };
}

// -------------------------------------------------------------------- JPEG
struct JComp { id: i64 = 0, h: i64 = 1, v: i64 = 1, q: i64 = 0, bw: i64 = 0, bh: i64 = 0, at: i64 = 0, dc: i64 = 0, td: i64 = 0, ta: i64 = 0 }
const ZIGZAG: i64[64] = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
fn jb(es: const Es&, b: BitIn&) -> i64 {
    if b.n == 0 {
        var v: i64 = 0;
        if b.pos < b.end {
            v = es.isrc[b.pos] as i64;
            if v == 255 {
                if b.pos + 1 < b.end && es.isrc[b.pos + 1] == 0 { b.pos += 2; } else { v = 0; b.bad = true; }
            } else { b.pos += 1; }
        } else { b.bad = true; }
        b.acc = v;
        b.n = 8;
    }
    b.n -= 1;
    return (b.acc >> b.n) & 1;
}
fn jbits(es: const Es&, b: BitIn&, k: i64) -> i64 { var v: i64 = 0; for i in k { v = v * 2 + jb(es, b); } return v; }
fn jext(es: const Es&, b: BitIn&, k: i64) -> i64 {
    if k == 0 { return 0; }
    let v = jbits(es, b, k);
    if v < (1 << (k - 1)) { return v - (1 << k) + 1; }
    return v;
}
fn jcode(es: const Es&, b: BitIn&, t: i64) -> i64 {
    let base = t * HUF;
    var code: i64 = 0; var first: i64 = 0; var index: i64 = 0;
    for l in 1..17 {
        code = code | jb(es, b);
        var count: i64 = 0;
        if l < 16 { count = es.huf[base + l]; } else { count = es.huf[base]; }
        if code - count < first { return es.huf[base + 16 + index + (code - first)]; }
        index += count;
        first = (first + count) << 1;
        code = code << 1;
    }
    b.bad = true;
    return 0;
}
struct JScan { ss: i64, se: i64, ah: i64, al: i64, run: i64 = 0, prog: bool = false }
// One block of a scan into the coefficients at `at`.
fn jblock(es: Es&, b: BitIn&, c: JComp&, at: i64, s: JScan&) {
    if b.bad && !s.prog { return; }
    if !s.prog {
        let t = jcode(es, b, c.td);
        c.dc += jext(es, b, t);
        es.jcoef[at] = c.dc as! i32;
        var k: i64 = 1;
        while k < 64 {
            let rs = jcode(es, b, 4 + c.ta);
            let r = rs >> 4; let z = rs & 15;
            if z == 0 { if r < 15 { break; } k += 16; continue; }
            k += r;
            if k > 63 { break; }
            let v = jext(es, b, z);
            es.jcoef[at + ZIGZAG[k]] = v as! i32;
            k += 1;
        }
        return;
    }
    if s.ss == 0 {
        if s.ah == 0 {
            let t = jcode(es, b, c.td);
            c.dc += jext(es, b, t);
            es.jcoef[at] = (c.dc << s.al) as! i32;
        } else if jb(es, b) == 1 { es.jcoef[at] = es.jcoef[at] | ((1 << s.al) as! i32); }
        return;
    }
    if s.ah == 0 {
        if s.run > 0 { s.run -= 1; return; }
        var k = s.ss;
        while k <= s.se {
            let rs = jcode(es, b, 4 + c.ta);
            let r = rs >> 4; let z = rs & 15;
            if z == 0 {
                if r < 15 { s.run = (1 << r) - 1; if r > 0 { s.run += jbits(es, b, r); } break; }
                k += 16;
                continue;
            }
            k += r;
            if k > 63 { break; }
            let v = jext(es, b, z) << s.al;
            es.jcoef[at + ZIGZAG[k]] = v as! i32;
            k += 1;
        }
        return;
    }
    // refinement of coefficients already under way
    let bit = (1 << s.al) as! i32;
    var k = s.ss;
    if s.run == 0 {
        while k <= s.se {
            let rs = jcode(es, b, 4 + c.ta);
            if b.bad { return; }
            var r = rs >> 4;
            let z = rs & 15;
            var v: i32 = 0;
            if z == 0 {
                if r < 15 { s.run = 1 << r; if r > 0 { s.run += jbits(es, b, r); } break; }
            } else if jb(es, b) == 1 { v = bit; } else { v = -bit; }
            while k <= s.se {
                let q = at + ZIGZAG[k];
                k += 1;
                if es.jcoef[q] != 0 { jrefine(es, b, q, bit); }
                else { if r == 0 { if v != 0 { es.jcoef[q] = v; } break; } r -= 1; }
            }
        }
    }
    if s.run > 0 {
        while k <= s.se { let q = at + ZIGZAG[k]; k += 1; if es.jcoef[q] != 0 { jrefine(es, b, q, bit); } }
        s.run -= 1;
    }
}
fn jrefine(es: Es&, b: BitIn&, q: i64, bit: i32) {
    if jb(es, b) == 1 && (es.jcoef[q] & bit) == 0 { if es.jcoef[q] > 0 { es.jcoef[q] = es.jcoef[q] + bit; } else { es.jcoef[q] = es.jcoef[q] - bit; } }
}
fn cos_table(es: Es&) {
    if es.icos.len > 0 { return; }
    for x in 8 { for u in 8 {
        var c = 0.5;
        if u == 0 { c = 0.35355339059327379; }
        es.icos.push(c * m_cos(((2 * x + 1) * u) as f64 * 3.14159265358979 / 16.0));
    } }
}
fn jpeg_decode(es: Es&, reuse: i64, planar: bool) -> i64 {
    let n = es.isrc.len;
    huf_room(es);
    var at: i64 = 2;
    var w: i64 = 0; var h: i64 = 0; var nc: i64 = 0; var restart: i64 = 0; var adobe: i64 = -1;
    var orientation: i64 = 1;
    var prog = false;
    var comps: JComp[4] = [JComp {}; 4];
    var quant: i64[256] = [1; 256];
    var hm: i64 = 1; var vm: i64 = 1; var mw: i64 = 0; var mh: i64 = 0;
    es.jcoef.clear();
    while at + 4 <= n {
        if es.isrc[at] != 0xFF { at += 1; continue; }
        let m = es.isrc[at + 1] as i64;
        if m == 0xFF { at += 1; continue; }
        if m == 0 || m == 1 || (m >= 0xD0 && m <= 0xD8) { at += 2; continue; }
        if m == 0xD9 { break; }
        let len = be16(es, at + 2);
        var p = at + 4;
        let end = min(n, at + 2 + len);
        at = end;
        // VideoFrame preserves coded dimensions and carries the transform
        // separately. An ordinary image is oriented as it is decoded.
        if !planar && m == 0xE1 && p + 14 <= end && src_is(es, p, "Exif\0\0") {
            orientation = exif_orientation(es, p + 6, end);
        } else if m == 0xDB {
            while p < end {
                let pq = (es.isrc[p] as i64) >> 4; let tq = (es.isrc[p] as i64) & 3;
                p += 1;
                if p + 64 * (1 + min(pq, 1)) > end { break; }
                for i in 64 { if pq == 0 { quant[tq * 64 + ZIGZAG[i]] = es.isrc[p] as i64; p += 1; } else { quant[tq * 64 + ZIGZAG[i]] = be16(es, p); p += 2; } }
            }
        } else if m == 0xC4 {
            while p + 17 <= end {
                let tc = (es.isrc[p] as i64) >> 4; let th = (es.isrc[p] as i64) & 3;
                let base = (min(tc, 1) * 4 + th) * HUF;
                var total: i64 = 0;
                for i in 16 { let c = es.isrc[p + 1 + i] as i64; total += c; if i == 15 { es.huf[base] = c; } else { es.huf[base + 1 + i] = c; } }
                p += 17;
                if p + total > end || total > 256 { break; }
                for i in total { es.huf[base + 16 + i] = es.isrc[p + i] as i64; }
                p += total;
            }
        } else if m == 0xDD { restart = be16(es, p); }
        else if m == 0xEE { if src_is(es, p, "Adobe") && p + 12 <= end { adobe = es.isrc[p + 11] as i64; } }
        else if m == 0xC0 || m == 0xC1 || m == 0xC2 {
            prog = m == 0xC2;
            if p + 6 > end { return -1; }
            h = be16(es, p + 1); w = be16(es, p + 3); nc = es.isrc[p + 5] as i64;
            if w < 1 || h < 1 || w * h > 100000000 || nc < 1 || nc > 4 || nc == 2 || p + 6 + nc * 3 > end { return -1; }
            for i in nc {
                let q = p + 6 + i * 3;
                let hv = es.isrc[q + 1] as i64;
                comps[i] = JComp { id: es.isrc[q] as i64, h: max(1, min(4, hv >> 4)), v: max(1, min(4, hv & 15)), q: (es.isrc[q + 2] as i64) & 3 };
                hm = max(hm, comps[i].h); vm = max(vm, comps[i].v);
            }
            mw = (w + 8 * hm - 1) / (8 * hm);
            mh = (h + 8 * vm - 1) / (8 * vm);
            es.jcoef.clear();
            for i in nc {
                let bw = mw * comps[i].h; let bh = mh * comps[i].v;
                comps[i].bw = bw; comps[i].bh = bh; comps[i].at = es.jcoef.len;
                for k in bw * bh * 64 { es.jcoef.push(0); }
            }
        } else if m == 0xC3 || (m >= 0xC5 && m <= 0xCF && m != 0xC8 && m != 0xCC) { return -1; }
        else if m == 0xDA {
            if nc == 0 || p >= end { return -1; }
            let ns = es.isrc[p] as i64;
            if ns < 1 || ns > nc || p + 4 + ns * 2 > end { return -1; }
            var which: i64[4] = [0; 4];
            for i in ns {
                let id = es.isrc[p + 1 + i * 2] as i64; let t = es.isrc[p + 2 + i * 2] as i64;
                for k in nc { if comps[k].id == id { which[i] = k; } }
                let k = which[i];
                comps[k].td = (t >> 4) & 3; comps[k].ta = t & 3; comps[k].dc = 0;
            }
            let q = p + 1 + ns * 2;
            var s = JScan { ss: es.isrc[q] as i64, se: min(63, es.isrc[q + 1] as i64), ah: (es.isrc[q + 2] as i64) >> 4, al: (es.isrc[q + 2] as i64) & 15, prog: prog };
            var b = BitIn { pos: end, end: n };
            var units: i64 = mw * mh;
            var uw: i64 = 0; var uh: i64 = 0;
            let c0 = which[0];
            if ns == 1 {
                uw = ((w * comps[c0].h + hm - 1) / hm + 7) / 8;
                uh = ((h * comps[c0].v + vm - 1) / vm + 7) / 8;
                units = uw * uh;
            }
            for u in units {
                if restart > 0 && u > 0 && u % restart == 0 {
                    // the next restart marker
                    b.n = 0;
                    while b.pos + 1 < n && !(es.isrc[b.pos] == 0xFF && es.isrc[b.pos + 1] >= 0xD0 && es.isrc[b.pos + 1] <= 0xD7) { if es.isrc[b.pos] == 0xFF && es.isrc[b.pos + 1] != 0 && es.isrc[b.pos + 1] != 0xFF { break; } b.pos += 1; }
                    if b.pos + 1 < n && es.isrc[b.pos + 1] >= 0xD0 && es.isrc[b.pos + 1] <= 0xD7 { b.pos += 2; b.bad = false; }
                    s.run = 0;
                    for k in 4 { comps[k].dc = 0; }
                }
                if ns == 1 {
                    let to = comps[c0].at + ((u / uw) * comps[c0].bw + u % uw) * 64;
                    jblock(es, b, comps[c0], to, s);
                } else {
                    for i in ns {
                        let k = which[i];
                        for v in comps[k].v { for x in comps[k].h {
                            let to = comps[k].at + (((u / mw) * comps[k].v + v) * comps[k].bw + (u % mw) * comps[k].h + x) * 64;
                            jblock(es, b, comps[k], to, s);
                        } }
                    }
                }
            }
            at = b.pos;
        }
    }
    if nc == 0 || es.jcoef.len == 0 { return -1; }
    // each component's samples
    cos_table(es);
    es.idat.clear();
    var planes: i64[4] = [0; 4];
    var tmp: f64[64] = [0.0; 64];
    for k in nc {
        let c = comps[k];
        planes[k] = es.idat.len;
        for i in c.bw * c.bh * 64 { es.idat.push(0); }
        for by in c.bh { for bx in c.bw {
            let src = c.at + (by * c.bw + bx) * 64;
            for y in 8 { for x in 8 {
                var sum = 0.0;
                for u in 8 { let v = es.jcoef[src + y * 8 + u]; if v != 0 { sum += ((v as i64) * quant[c.q * 64 + y * 8 + u]) as f64 * es.icos[x * 8 + u]; } }
                tmp[y * 8 + x] = sum;
            } }
            for x in 8 { for y in 8 {
                var sum = 128.5;
                for u in 8 { sum += tmp[u * 8 + x] * es.icos[y * 8 + u]; }
                es.idat[planes[k] + (by * 8 + y) * c.bw * 8 + bx * 8 + x] = max(0.0, min(255.0, sum)) as! u8;
            } }
        } }
    }
    let id = if orientation >= 5 { img_new(es, h, w, reuse) } else { img_new(es, w, h, reuse) };
    es.imgs[id].orientation = orientation;
    let out_ = es.imgs[id].at;
    for y in h { for x in w {
        var v: i64[4] = [0; 4];
        for k in nc { v[k] = es.idat[planes[k] + (y * comps[k].v / vm) * comps[k].bw * 8 + x * comps[k].h / hm] as i64; }
        let to = out_ + oriented_pixel(orientation, x, y, w, h) * 4;
        if nc == 1 { put_px(es, to, v[0], v[0], v[0], 255); continue; }
        if adobe != 0 || nc == 3 && adobe < 0 {
            let yy = v[0] as f64; let cb = (v[1] - 128) as f64; let cr = (v[2] - 128) as f64;
            v[0] = clamp8(yy + 1.402 * cr); v[1] = clamp8(yy - 0.344136 * cb - 0.714136 * cr); v[2] = clamp8(yy + 1.772 * cb);
        }
        if nc == 4 { for k in 3 { v[k] = v[k] * v[3] / 255; } }
        put_px(es, to, v[0], v[1], v[2], 255);
    } }
    // Keep the original samples for VideoFrame.copyTo. The RGBA image
    // above remains available for canvas drawing.
    if planar {
        es.itmp.clear();
        if nc == 3 && adobe != 0 && comps[0].h == hm && comps[0].v == vm &&
           comps[1].h * 2 == hm && comps[1].v * 2 == vm && comps[2].h * 2 == hm && comps[2].v * 2 == vm {
            for k in 3 {
                let width = if k == 0 { w } else { (w + 1) / 2 };
                let height = if k == 0 { h } else { (h + 1) / 2 };
                for y in height {
                    let row = planes[k] + y * comps[k].bw * 8;
                    es.itmp.append(es.idat[row..row + width]);
                }
            }
        }
    }
    es.jcoef.clear();
    es.idat.clear();
    return id;
}
fn clamp8(v: f64) -> i64 { return max(0.0, min(255.0, v + 0.5)) as! i64; }

// The image in es.isrc, or -1 when it is no kind known here.
fn image_decode(es: Es&, reuse: i64) -> i64 {
    return image_decode_frame(es, reuse, 0, false);
}
fn image_decode_frame(es: Es&, reuse: i64, index: i64, planar: bool) -> i64 {
    if src_is(es, 1, "PNG\r\n") { return png_decode(es, reuse, !planar); }
    if src_is(es, 0, "GIF8") { return gif_decode(es, reuse, index); }
    if es.isrc.len > 4 && es.isrc[0] == 0xFF && es.isrc[1] == 0xD8 { return jpeg_decode(es, reuse, planar); }
    if src_is(es, 0, "RIFF") { return webp_decode(es, reuse, planar); }
    return -1;
}


// Draw a packed, uncropped VideoFrame into a fresh bitmap. Do color
// conversion, rotation and mirroring together, without staging RGBA rows.
fn frame_sample(es: const Es&, at: i64, unit: i64) -> f64 {
    let v = es.bytes[at] as i64;
    if unit == 1 { return v as f64; }
    return (v + (es.bytes[at + 1] as i64) * 256) as f64;
}
fn frame_byte(value: f64) -> i64 {
    let v = max(0.0, min(255.0, value));
    let n = v as! i64;
    if v == (n as f64) + 0.5 { return n + (n & 1); }
    return (v + 0.5) as! i64;
}
fn frame_display(es: Es&, img: i64, buf: i64, p: i64[10]) -> bool {
    if img < 0 || img >= es.imgs.len || es.objs[buf].cls != OC_BUFFER { return false; }
    let m = es.imgs[img];
    let w = p[0]; let h = p[1]; let turn = p[2]; let flip = p[3] != 0;
    let kind = p[4]; let depth = p[5]; let dx = p[6]; let dy = p[7];
    let matrix = p[8]; let full = p[9] != 0;
    if w <= 0 || h <= 0 || w > 32767 || h > 32767 || turn < 0 || turn > 3 { return false; }
    if (turn & 1) != 0 {
        if m.w != h || m.h != w { return false; }
    } else if m.w != w || m.h != h { return false; }
    if (depth != 8 && depth != 10 && depth != 12) || dx < 1 || dx > 2 || dy < 1 || dy > 2 { return false; }
    let src = es.objs[buf].a; let size = es.objs[buf].b;
    let unit = if depth > 8 { 2 } else { 1 };
    let cw = (w + dx - 1) / dx; let ch = (h + dy - 1) / dy;
    if kind == 0 {
        if size < (w * h + 2 * cw * ch) * unit { return false; }
    } else if size < w * h * 4 { return false; }
    let scale = (1 << (depth - 8)) as f64;
    let maximum = 256.0 * scale - 1.0;
    let black = if full { 0.0 } else { 16.0 * scale };
    let ys = if full { 255.0 / maximum } else { 255.0 / (219.0 * scale) };
    let cs = if full { ys } else { 255.0 / (224.0 * scale) };
    let mid = 128.0 * scale;
    let kr = if matrix == 9 { 0.2627 } else if matrix == 6 { 0.299 } else { 0.2126 };
    let kb = if matrix == 9 { 0.0593 } else if matrix == 6 { 0.114 } else { 0.0722 };
    for y in h { for x in w {
        var u = x; var v = y;
        if turn == 1 { u = h - 1 - y; v = x; }
        else if turn == 2 { u = w - 1 - x; v = h - 1 - y; }
        else if turn == 3 { u = y; v = w - 1 - x; }
        if flip { u = m.w - 1 - u; }
        let to = m.at + (v * m.w + u) * 4;
        if kind != 0 {
            let at = src + (y * w + x) * 4;
            let r = if kind == 2 || kind == 4 { 2 } else { 0 };
            let a = if kind >= 3 { 255 } else { es.bytes[at + 3] as i64 };
            if a != 0 { put_px(es, to, es.bytes[at + r] as i64, es.bytes[at + 1] as i64, es.bytes[at + 2 - r] as i64, a); }
        } else {
            let l = frame_sample(es, src + (y * w + x) * unit, unit);
            let at = src + (w * h + y / dy * cw + x / dx) * unit;
            let cb = frame_sample(es, at, unit); let cr = frame_sample(es, at + cw * ch * unit, unit);
            if matrix == 0 {
                put_px(es, to, frame_byte(cr * ys), frame_byte(l * ys), frame_byte(cb * ys), 255);
            } else {
                let yy = (l - black) * ys;
                let red = yy + 2.0 * (1.0 - kr) * (cr - mid) * cs;
                let blue = yy + 2.0 * (1.0 - kb) * (cb - mid) * cs;
                let green = (yy - kr * red - kb * blue) / (1.0 - kr - kb);
                put_px(es, to, frame_byte(red), frame_byte(green), frame_byte(blue), 255);
            }
        }
    } }
    return true;
}

// ------------------------------------------------------------ JPEG encoder
// Pixels come from es.fb, es.pw x es.ph x 3.
const Q_LUMA: i64[64] = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const Q_CHROMA: i64[64] = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];
fn jw(es: Es&, b: BitIn&, v: i64, n: i64) {
    b.acc = (b.acc << n) | (v & ((1 << n) - 1));
    b.n += n;
    while b.n >= 8 {
        let x = (b.acc >> (b.n - 8)) & 255;
        es.zout.push(x as! u8);
        if x == 255 { es.zout.push(0); }
        b.n -= 8;
        b.acc = b.acc & ((1 << b.n) - 1);
    }
}
fn jmark(es: Es&, m: i64, len: i64) { es.zout.push(0xFF); es.zout.push(m as! u8); es.zout.push((len >> 8) as! u8); es.zout.push((len & 255) as! u8); }
fn bit_size(v: i64) -> i64 { var n: i64 = 0; var a = abs_i(v); while a > 0 { n += 1; a = a >> 1; } return n; }
fn hex_at(s: const u8[:], i: i64) -> i64 { return nibble(s[i * 2]) * 16 + nibble(s[i * 2 + 1]); }
fn nibble(c: u8) -> i64 { if c >= 'a' { return (c as i64) - 87; } return (c as i64) - 48; }
// Counts of codes by length, then the symbols, of the four standard tables.
const JT_DC0 = "00010501010101010100000000000000000102030405060708090a0b";
const JT_DC1 = "00030101010101010101010000000000000102030405060708090a0b";
const JT_AC0 = "0002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa";
const JT_AC1 = "00020102040403040705040400010277000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa";

// A standard table's codes into es.jcodes[256 * t..], each code * 32 + length,
// and its segment into the output.
fn jtable(es: Es&, t: i64, class: i64, s: const u8[:]) {
    let n = s.len / 2 - 16;
    jmark(es, 0xC4, n + 19);
    es.zout.push(class as! u8);
    for i in s.len / 2 { let v = hex_at(s, i); es.zout.push(v as! u8); }
    for i in 256 { es.jcodes.push(0); }
    var code: i64 = 0;
    var k: i64 = 16;
    for l in 16 {
        let count = hex_at(s, l);
        for i in count { es.jcodes[t * 256 + hex_at(s, k)] = code * 32 + l + 1; code += 1; k += 1; }
        code = code << 1;
    }
}
fn jput(es: Es&, b: BitIn&, t: i64, sym: i64) { let c = es.jcodes[t * 256 + sym]; jw(es, b, c >> 5, c & 31); }
fn jnum(es: Es&, b: BitIn&, v: i64, n: i64) { if n == 0 { return; } var x = v; if v < 0 { x = v + (1 << n) - 1; } jw(es, b, x, n); }
// The framebuffer as a JPEG file in es.zout.
fn jpeg_encode(es: Es&, quality: i64) {
    cos_table(es);
    es.zout.clear();
    es.jcodes.clear();
    let q = max(1, min(100, quality));
    var scale = 200 - 2 * q;
    if q < 50 { scale = 5000 / q; }
    var quant: i64[128] = [1; 128];
    for i in 64 {
        quant[i] = max(1, min(255, (Q_LUMA[i] * scale + 50) / 100));
        quant[64 + i] = max(1, min(255, (Q_CHROMA[i] * scale + 50) / 100));
    }
    es.zout.push(0xFF); es.zout.push(0xD8);
    jmark(es, 0xE0, 16);
    es.zout.append("JFIF");
    let rest: u8[10] = [0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
    es.zout.append(rest[..]);
    for t in 2 {
        jmark(es, 0xDB, 67);
        es.zout.push(t as! u8);
        for i in 64 { es.zout.push(quant[t * 64 + ZIGZAG[i]] as! u8); }
    }
    jmark(es, 0xC0, 17);
    es.zout.push(8);
    es.zout.push((es.ph >> 8) as! u8); es.zout.push((es.ph & 255) as! u8);
    es.zout.push((es.pw >> 8) as! u8); es.zout.push((es.pw & 255) as! u8);
    es.zout.push(3);
    for c in 3 { es.zout.push((c + 1) as! u8); es.zout.push(0x11); es.zout.push((min(c, 1)) as! u8); }
    jtable(es, 0, 0x00, JT_DC0);
    jtable(es, 1, 0x10, JT_AC0);
    jtable(es, 2, 0x01, JT_DC1);
    jtable(es, 3, 0x11, JT_AC1);
    jmark(es, 0xDA, 12);
    let scan: u8[10] = [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0];
    es.zout.append(scan[..]);
    var b = BitIn { pos: 0, end: 0 };
    var dc: i64[3] = [0; 3];
    var px: f64[192] = [0.0; 192];
    var tmp: f64[64] = [0.0; 64];
    var by: i64 = 0;
    while by < es.ph {
        var bx: i64 = 0;
        while bx < es.pw {
            for y in 8 { for x in 8 {
                let at = (min(by + y, es.ph - 1) * es.pw + min(bx + x, es.pw - 1)) * 3;
                let r = es.fb[at] as f64; let g = es.fb[at + 1] as f64; let bl = es.fb[at + 2] as f64;
                let k = y * 8 + x;
                px[k] = 0.299 * r + 0.587 * g + 0.114 * bl - 128.0;
                px[64 + k] = -0.168736 * r - 0.331264 * g + 0.5 * bl;
                px[128 + k] = 0.5 * r - 0.418688 * g - 0.081312 * bl;
            } }
            for c in 3 {
                let t = min(c, 1);
                for y in 8 { for u in 8 { var sum = 0.0; for x in 8 { sum += px[c * 64 + y * 8 + x] * es.icos[x * 8 + u]; } tmp[y * 8 + u] = sum; } }
                var run: i64 = 0;
                for i in 64 {
                    let z = ZIGZAG[i];
                    var sum = 0.0;
                    for y in 8 { sum += tmp[y * 8 + z % 8] * es.icos[y * 8 + z / 8]; }
                    sum = sum / (quant[t * 64 + z] as f64);
                    var v: i64 = 0;
                    if sum < 0.0 { v = -((0.5 - sum) as! i64); } else { v = (sum + 0.5) as! i64; }
                    if i == 0 {
                        let d = v - dc[c];
                        dc[c] = v;
                        let n = bit_size(d);
                        jput(es, b, t * 2, n);
                        jnum(es, b, d, n);
                    } else if v == 0 { run += 1; }
                    else {
                        while run > 15 { jput(es, b, t * 2 + 1, 0xF0); run -= 16; }
                        let n = bit_size(v);
                        jput(es, b, t * 2 + 1, run * 16 + n);
                        jnum(es, b, v, n);
                        run = 0;
                    }
                }
                if run > 0 { jput(es, b, t * 2 + 1, 0); }
            }
            bx += 8;
        }
        by += 8;
    }
    if b.n > 0 { jw(es, b, 127, 7); }
    es.zout.push(0xFF); es.zout.push(0xD9);
}

// ------------------------------------------------------------ WebP encoder
// Lossless (VP8L): subtracted green, back references, one set of codes.
fn vbits(es: Es&, b: BitIn&, v: i64, n: i64) {
    b.acc = b.acc | (v << b.n);
    b.n += n;
    while b.n >= 8 { es.zout.push((b.acc & 255) as! u8); b.acc = b.acc >> 8; b.n -= 8; }
}
fn vprefix(v: i64) -> i64, i64, i64 {
    let d = v - 1;
    if d < 4 { return d, 0, 0; }
    var h: i64 = 0;
    while (d >> (h + 1)) > 0 { h += 1; }
    let extra = h - 1;
    return 2 * h + ((d >> (h - 1)) & 1), extra, d & ((1 << extra) - 1);
}
// Code lengths of at most 15 for the counts es.vcount[from..from + n], and
// the codes themselves (bit-reversed) into es.vcode, as code * 32 + length.
fn vcodes(es: Es&, from: i64, n: i64) {
    var div: i64 = 1;
    loop {
        es.vweight.clear(); es.vparent.clear();
        for i in n { var c = es.vcount[from + i]; if c > 0 { c = max(1, c / div); } es.vweight.push(c); es.vparent.push(-1); }
        // the two lightest trees join until one is left
        var live: i64 = 0;
        for i in n { if es.vweight[i] > 0 { live += 1; } }
        while live > 1 {
            var a: i64 = -1; var c: i64 = -1;
            for i in es.vweight.len {
                let w = es.vweight[i];
                if w <= 0 { continue; }
                if a < 0 || w < es.vweight[a] { c = a; a = i; }
                else if c < 0 || w < es.vweight[c] { c = i; }
            }
            let id = es.vweight.len;
            let sum = es.vweight[a] + es.vweight[c];
            es.vweight.push(sum);
            es.vparent.push(-1);
            es.vweight[a] = 0; es.vweight[c] = 0;
            es.vparent[a] = id; es.vparent[c] = id;
            live -= 1;
        }
        var deep: i64 = 0;
        es.hlen.clear();
        for i in n {
            var l: i64 = 0;
            var k = es.vparent[i];
            while k >= 0 { l += 1; k = es.vparent[k]; }
            es.hlen.push(l);
            deep = max(deep, l);
        }
        if deep <= 15 { break; }
        div = div * 4;
    }
    var code: i64 = 0;
    for l in 1..16 {
        for i in n { if es.hlen[i] == l {
            var rev: i64 = 0;
            for k in l { if ((code >> k) & 1) == 1 { rev = rev | (1 << (l - 1 - k)); } }
            es.vcode[from + i] = rev * 32 + l;
            code += 1;
        } }
        code = code << 1;
    }
}
fn vtable(es: Es&, b: BitIn&, from: i64, n: i64) {
    var used: i64 = 0;
    var one: i64 = 0;
    for i in n { es.vcode[from + i] = 0; if es.vcount[from + i] > 0 { used += 1; one = i; } }
    if used <= 1 && one < 256 {
        vbits(es, b, 1, 1); vbits(es, b, 0, 1); vbits(es, b, 1, 1); vbits(es, b, one, 8);
        return;
    }
    vcodes(es, from, n);
    // the lengths themselves, as sixteen 4-bit codes
    vbits(es, b, 0, 1);
    vbits(es, b, 15, 4);
    let order: i64[19] = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    for i in 19 { if order[i] < 16 { vbits(es, b, 4, 3); } else { vbits(es, b, 0, 3); } }
    vbits(es, b, 0, 1);
    for i in n {
        let l = es.hlen[i];
        vbits(es, b, ((l & 1) << 3) | ((l & 2) << 1) | ((l & 4) >> 1) | (l >> 3), 4);
    }
}
fn vput(es: Es&, b: BitIn&, at: i64) { let c = es.vcode[at]; vbits(es, b, c >> 5, c & 31); }
// The framebuffer, with alpha from es.fa when `alpha`, as a WebP in es.zout.
fn webp_encode(es: Es&, alpha: bool) {
    let n = es.pw * es.ph;
    // pixels as ARGB numbers after subtracting green
    es.vpix.clear();
    for i in n {
        let r = es.fb[i * 3] as i64; let g = es.fb[i * 3 + 1] as i64; let bl = es.fb[i * 3 + 2] as i64;
        var a: i64 = 255;
        if alpha { a = es.fa[i] as i64; }
        es.vpix.push(a * 16777216 + ((r - g) & 255) * 65536 + g * 256 + ((bl - g) & 255));
    }
    // tokens: a pixel, or -(length * 2^32 + distance)
    es.vtok.clear();
    es.zhash.clear();
    es.zhash.resize(65536, -1);
    es.vcount.clear(); es.vcode.clear();
    for i in 280 + 256 * 3 + 40 { es.vcount.push(0); es.vcode.push(0); }
    var i: i64 = 0;
    while i < n {
        var best: i64 = 0;
        var dist: i64 = 0;
        if i >= es.pw {
            let l = vmatch(es, i, i - es.pw, n);
            if l > 3 { best = l; dist = es.pw; }
        }
        if i > 0 && best < 4096 { let l = vmatch(es, i, i - 1, n); if l > 3 && l > best { best = l; dist = 1; } }
        if i + 1 < n {
            let h = ((es.vpix[i] * 2654435761 + es.vpix[i + 1] * 40503) >> 12) & 65535;
            let at = es.zhash[h] as i64;
            es.zhash[h] = i as i32;
            if at >= 0 && best < 4096 && i - at < 1000000 { let l = vmatch(es, i, at, n); if l > 3 && l > best { best = l; dist = i - at; } }
        }
        if best > 0 {
            es.vtok.push(-(best * 4294967296 + dist));
            let c, e, v = vprefix(best);
            let d, e2, v2 = vprefix(dist + 120);
            es.vcount[256 + c] = es.vcount[256 + c] + 1;
            es.vcount[1048 + d] = es.vcount[1048 + d] + 1;
            i += best;
        } else {
            let p = es.vpix[i];
            es.vtok.push(p);
            let g = (p >> 8) & 255; let r = 280 + ((p >> 16) & 255); let bl = 536 + (p & 255); let a = 792 + (p >> 24);
            es.vcount[g] = es.vcount[g] + 1; es.vcount[r] = es.vcount[r] + 1; es.vcount[bl] = es.vcount[bl] + 1; es.vcount[a] = es.vcount[a] + 1;
            i += 1;
        }
    }
    es.zout.clear();
    let head: u8[21] = ['R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P', 'V', 'P', '8', 'L', 0, 0, 0, 0, 0x2F];
    es.zout.append(head[..]);
    var b = BitIn { pos: 0, end: 0 };
    vbits(es, b, es.pw - 1, 14);
    vbits(es, b, es.ph - 1, 14);
    if alpha { vbits(es, b, 1, 1); } else { vbits(es, b, 0, 1); }
    vbits(es, b, 0, 3);
    vbits(es, b, 1, 1); vbits(es, b, 2, 2); // subtract green
    vbits(es, b, 0, 1);
    vbits(es, b, 0, 1); // no colour cache
    vbits(es, b, 0, 1); // one set of codes
    vtable(es, b, 0, 280);
    vtable(es, b, 280, 256);
    vtable(es, b, 536, 256);
    vtable(es, b, 792, 256);
    vtable(es, b, 1048, 40);
    for t in es.vtok {
        if t >= 0 {
            vput(es, b, (t >> 8) & 255); vput(es, b, 280 + ((t >> 16) & 255)); vput(es, b, 536 + (t & 255)); vput(es, b, 792 + (t >> 24));
        } else {
            let x = -t;
            let c, e, v = vprefix(x / 4294967296);
            vput(es, b, 256 + c);
            vbits(es, b, v, e);
            let d, e2, v2 = vprefix(x % 4294967296 + 120);
            vput(es, b, 1048 + d);
            vbits(es, b, v2, e2);
        }
    }
    if b.n > 0 { vbits(es, b, 0, 8 - b.n); }
    let size = es.zout.len - 20;
    if es.zout.len % 2 == 1 { es.zout.push(0); }
    let whole = es.zout.len - 8;
    for k in 4 { es.zout[4 + k] = ((whole >> (8 * k)) & 255) as! u8; es.zout[16 + k] = ((size >> (8 * k)) & 255) as! u8; }
    es.vpix.clear(); es.vtok.clear();
}
fn vmatch(es: const Es&, i: i64, at: i64, n: i64) -> i64 {
    var l: i64 = 0;
    let lim = min(4096, n - i);
    while l < lim && es.vpix[at + l] == es.vpix[i + l] { l += 1; }
    return l;
}
