// WebAssembly player for the KSC0 image scenes emitted by host/scene.mjs.
// The client calls ks_alloc, ks_call, ks_free(input), ks_free(result) in
// order. Input and output have separate storage and are reused every call.
import std;
import ks_inflate;
import ks_png;

extern fn span_bits(data: const u8[:]) -> i64;
root struct Tile {
    isrc: u8[>..] = [], idat: u8[>..] = [],
    huf: i64[..2432] = [], hlen: i64[..384] = [], hlen2: i64[..32] = [],
    width: i64 = 0, height: i64 = 0, channels: i64 = 0,
    key: i64 = 0, missing: bool = false, decoded: bool = false,
}
const MAX_INPUT: i64 = 16777216;
const MAX_PIXELS: i64 = 4194304;
var img: Tile;
var request: u8[>..] = [];
var response: u8[>..] = [];
var surface: u8[>..] = [];
var retained: i64 = -1;
var opaque: bool = true;
var sw: i64 = 0;
var sh: i64 = 0;
var ansi: bool = false;

fn le(at: i64) -> i64 {
    var v: i64 = 0;
    for i in 4 { v |= (request[at + i] as i64) << (8 * i); }
    return v;
}
fn hash_at(at: i64) -> i64 { return le(at) | (le(at + 4) << 32); }
fn signed(v: i64) -> i64 { if v >= 2147483648 { return v - 4294967296; } return v; }
fn word(v: i64) {
    for i in 4 { response.push(((v >> (8 * i)) & 255) as! u8); }
}
fn dimensions(w: i64, h: i64) -> bool {
    return w > 0 && h > 0 && w <= 65535 && h <= 65535 && w * h <= MAX_PIXELS;
}

// Each resource message carries a single PNG, separate from the retained
// surface. A patch can therefore replace its resource without losing the base.
fn store_image() -> bool {
    let n = request.len;
    if n < 34 + 57 || le(0) != 1 || request[4] != 2 || le(13) != n - 17 || request[25] != 2 { return false; }
    let w = le(17);
    let h = le(21);
    if !dimensions(w, h) { return false; }
    img.isrc.clear();
    img.isrc.append(request[34..]);
    img.width = 0;
    img.decoded = false;
    // The engine emits a single IDAT and noninterlaced, 8-bit RGB(A).
    if be32(img, 0) != 0x89504E47 || be32(img, 4) != 0x0D0A1A0A || be32(img, 8) != 13 ||
        !src_is(img, 12, "IHDR") || be32(img, 16) != w || be32(img, 20) != h ||
        img.isrc[24] != 8 || img.isrc[28] != 0 ||
        be32(img, 33) + 57 != img.isrc.len || !src_is(img, 37, "IDAT") { return false; }
    let kind = img.isrc[25];
    if kind != 2 && kind != 6 { return false; }
    img.channels = if kind == 2 { 3 } else { 4 };
    img.width = w;
    img.height = h;
    img.key = hash_at(5);
    img.missing = false;
    return true;
}

// The only paint op in this wire subset is an identity image fill.
fn has_image(at: i64) -> bool {
    if at + 112 > request.len || le(at) != 0x3043534B || le(at + 4) != 18 ||
        le(at + 24) != 1 || le(at + 40) != 4 || request[at + 44] != 2 { return false; }
    let key = hash_at(at + 45);
    let refs = at + le(at + 28);
    if refs + 36 != request.len || le(refs) != 1 || hash_at(refs + 4) != key { return false; }
    if img.width == 0 || img.key != key || le(at + 8) != img.width || le(at + 12) != img.height {
        img.missing = true;
        return false;
    }
    img.missing = false;
    return true;
}
fn decode() -> bool {
    if img.decoded { return true; }
    let stride = 1 + img.width * img.channels;
    let n = stride * img.height;
    img.idat.clear();
    if inflate_until(img, 43, img.isrc.len - 20, n) < 0 || img.idat.len != n { return false; }
    for y in img.height {
        let start = y * stride;
        if img.idat[start] != 0 { return false; }
    }
    img.decoded = true;
    return true;
}
fn blit(dx: i64, dy: i64) {
    let k = img.channels;
    if k == 4 { opaque = false; }
    let x0 = max(0, -dx);
    let x1 = min(img.width, sw - dx);
    let y0 = max(0, -dy);
    let y1 = min(img.height, sh - dy);
    if x0 >= x1 || y0 >= y1 { return; }
    for y in y0..y1 {
        var src = y * (img.width * k + 1) + 1 + x0 * k;
        var dst = 8 + ((y + dy) * sw + x0 + dx) * 4;
        if k == 4 {
            let count = (x1 - x0) * 4;
            surface[dst..dst+count].copy_from(img.idat[src..src+count]);
        } else {
            // Check the row slices once per group. Expanding this loop in
            // Goose keeps a bounds check out of each channel assignment.
            let n = x1 - x0;
            let source = img.idat[src..src + n * 3];
            let out_ = surface[dst..dst + n * 4];
            var i: i64 = 0;
            while i + 16 <= n {
                let rgb = source[i*3..i*3+48];
                let dst4 = out_[i*4..i*4+64];
                const for <J> in [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15] {
                    dst4[J*4] = rgb[J*3];
                    dst4[J*4+1] = rgb[J*3+1];
                    dst4[J*4+2] = rgb[J*3+2];
                    dst4[J*4+3] = 255;
                }
                i += 16;
            }
            for q in i..n {
                out_[4*q] = source[3*q];
                out_[4*q+1] = source[3*q+1];
                out_[4*q+2] = source[3*q+2];
                out_[4*q+3] = 255;
            }
        }
    }
}
// Keep the width and height prefix with the retained pixels. A raw
// read of an opaque surface needs no conversion or frame-sized copy.
fn rgba() -> i64 {
    if opaque { return span_bits(surface); }
    response.append(surface[..]);
    for i in sw * sh {
        let at = 8 + i * 4;
        let alpha = response[at + 3] as i64;
        if alpha < 255 {
            for k in 3 { response[at + k] = (((response[at + k] as i64) * alpha + 127) / 255) as! u8; }
        }
    }
    return span_bits(response);
}
fn scroll_surface(dx: i64, dy: i64) {
    if dx == 0 && dy == 0 { return; }
    if dx >= sw || dx <= -sw || dy >= sh || dy <= -sh { return; }
    let row_bytes = sw * 4;
    if dy > 0 {
        for y in 0..sh - dy {
            let dst = 8 + y * row_bytes;
            let src = 8 + (y + dy) * row_bytes;
            surface[dst..dst + row_bytes].copy_from(surface[src..src + row_bytes]);
        }
    } else if dy < 0 {
        let shift = -dy;
        var y = sh - 1;
        while y >= shift {
            let dst = 8 + y * row_bytes;
            let src = 8 + (y - shift) * row_bytes;
            surface[dst..dst + row_bytes].copy_from(surface[src..src + row_bytes]);
            y -= 1;
        }
    }
}
fn fill_rect(rx: i64, ry: i64, rw: i64, rh: i64, r: u8, g: u8, b: u8, a: u8) {
    let x0 = max(0, rx);
    let y0 = max(0, ry);
    let x1 = min(sw, rx + rw);
    let y1 = min(sh, ry + rh);
    if x0 >= x1 || y0 >= y1 { return; }
    if a < 255 { opaque = false; }
    for y in y0..y1 {
        let base = 8 + y * sw * 4;
        for x in x0..x1 {
            let p = base + x * 4;
            surface[p] = r; surface[p + 1] = g; surface[p + 2] = b; surface[p + 3] = a;
        }
    }
}
fn render(op: i64) -> i64 {
    var at: i64 = 0;
    var dx: i64 = 0;
    var dy: i64 = 0;
    if op == 11 || op == 13 { at = 16; }
    if op == 15 { at = 8; }
    if op == 16 {
        at = 20;
        if request.len < at || retained != le(4) { return 0; }
        dx = signed(le(8)); dy = signed(le(12));
    }
    if !has_image(at) { return 0; }
    if op == 3 || op == 10 { return span_bits(img.isrc); }
    if !decode() { return 0; }
    if op != 16 {
        sw = img.width;
        sh = img.height;
        opaque = true;
        surface.resize(8 + sw * sh * 4, 0);
        for i in 4 {
            surface[i] = ((sw >> (8 * i)) & 255) as! u8;
            surface[i+4] = ((sh >> (8 * i)) & 255) as! u8;
        }
    }
    blit(dx, dy);
    retained = -1;
    if op == 15 || op == 16 {
        retained = le(0);
        if le(at - 4) == 0 {
            if op == 15 { return span_bits(img.isrc); }
            surface_png(0, 0, sw, sh);
            return span_bits(response);
        }
    }
    if op == 11 { surface_png(le(0), le(4), le(8), le(12)); }
    else if op == 13 { if ansi { halfblocks(le(0), le(4)); } }
    else { return rgba(); }
    return span_bits(response);
}
export fn ks_alloc(n: i32) -> i32 {
    if n <= 0 || (n as i64) > MAX_INPUT || request.len != 0 { return 0; }
    request.resize(n as i64, 0);
    return (span_bits(request) & 0x7FFFFFFF) as! i32;
}
export fn ks_free(ptr: i32, n: i32) {
    if n > 0 && span_bits(request) == ((ptr as i64) | ((n as i64) << 32)) { request.clear(); }
}
export fn ks_call(code: i32, ptr: i32, n: i32) -> i64 {
    let op = code as i64;
    if n < 0 || n as i64 != request.len || (n > 0 && span_bits(request) != ((ptr as i64) | ((n as i64) << 32))) { return 0; }
    response.clear();
    if op == 1 { word(if store_image() { 1 } else { 0 }); }
    else if op == 2 {
        if has_image(0) || request.len < 53 || !img.missing { word(0); }
        else { word(1); response.push(2); response.append(request[45..53]); }
    }
    else if op == 3 || (op >= 10 && op <= 16 && op != 12) { return render(op); }
    else if op == 5 || op == 8 { response.append("[]"); }
    else if op == 7 {
        response.append("{\"error\":\"\",\"missingFonts\":0,\"missingImages\":");
        response.push(if img.missing { '1' } else { '0' });
        response.append(",\"textRuns\":0}");
    }
    else if op == 9 {
        if request.len == 8 && hash_at(0) == img.key { img.width = 0; img.decoded = false; word(1); }
        else { word(0); }
    }
    else if op == 12 { ansi = true; }
    else if op == 17 {
        // Scroll-shift retained surface by (scrollDx, scrollDy) and optionally blit exposed strip.
        // Layout: [seq, baseSeq, scrollDx, scrollDy, patchDx, patchDy, rawFlag, scene...]
        if request.len < 28 || retained != le(4) { return 0; }
        let sdx = signed(le(8));
        let sdy = signed(le(12));
        let pdx = signed(le(16));
        let pdy = signed(le(20));
        let raw = le(24);
        if request.len > 28 {
            if !has_image(28) || !decode() { return 0; }
            scroll_surface(sdx, sdy);
            blit(pdx, pdy);
        } else {
            scroll_surface(sdx, sdy);
        }
        retained = le(0);
        if raw == 0 { surface_png(0, 0, sw, sh); return span_bits(response); }
        return rgba();
    }
    else if op == 18 {
        // Direct solid-rect paint op on retained surface: [seq, baseSeq, x, y, w, h, rgba, rawFlag]
        if request.len != 32 || retained != le(4) { return 0; }
        let c = le(24);
        fill_rect(signed(le(8)), signed(le(12)), signed(le(16)), signed(le(20)),
            (c & 255) as! u8, ((c >> 8) & 255) as! u8, ((c >> 16) & 255) as! u8, ((c >> 24) & 255) as! u8);
        retained = le(0);
        if le(28) == 0 { surface_png(0, 0, sw, sh); return span_bits(response); }
        return rgba();
    }
    return span_bits(response);
}
fn main() {}

// Full captures pass through the browser's compressed PNG. A crop or a
// composite can be returned as PNG too. Write stored blocks directly to
// the result, without allocating a second copy of the framebuffer.
fn network_word(v: i64) {
    for k in 4 { response.push(((v >> (24 - 8*k)) & 255) as! u8); }
}
fn surface_png(left: i64, top: i64, w: i64, h: i64) {
    if !dimensions(w, h) || left + w > sw || top + h > sh { return; }
    let sig: u8[8] = [137,80,78,71,13,10,26,10];
    response.append(sig[..]);
    var header: u8[13] = [0;13];
    for i in 4 {
        header[i] = ((w >> (24-8*i)) & 255) as! u8;
        header[4+i] = ((h >> (24-8*i)) & 255) as! u8;
    }
    header[8] = 8; header[9] = 6;
    png_chunk(response, "IHDR", header[..]);
    let row = w * 4 + 1;
    let total = row * h;
    network_word(6 + total + 5 * ((total + 65534) / 65535));
    let chunk = response.len;
    response.append("IDAT");
    response.push(120); response.push(1);
    var at: i64 = 0;
    var check: i64 = 1;
    while at < total {
        let n = min(65535, total - at);
        let end = at + n;
        response.push(if end == total { 1 } else { 0 });
        word(n | ((65535 - n) << 16));
        let body = response.len;
        while at < end {
            let y = at / row;
            if at % row == 0 { response.push(0); at += 1; }
            let count = min((y + 1) * row, end) - at;
            let source = 8 + ((top + y) * sw + left) * 4 + at % row - 1;
            response.append(surface[source..source + count]);
            at += count;
        }
        check = adler_update(response[body..], check);
    }
    network_word(check);
    let crc = crc_of(response[chunk..]);
    network_word(crc);
    png_chunk(response, "IEND", "");
}

fn number_text(n: i64) {
    if n >= 100 { response.push((48 + n / 100) as! u8); }
    if n >= 10 { response.push((48 + n / 10 % 10) as! u8); }
    response.push((48 + n % 10) as! u8);
}
fn ansi_color(p: i64, foreground: bool) {
    response.push(27);
    if foreground { response.append("[38;2"); } else { response.append("[48;2"); }
    for k in 3 { response.push(59); number_text(surface[8 + p + k] as i64); }
    response.push(109);
}
fn halfblocks(cols: i64, rows: i64) {
    if cols < 1 || cols > 2560 || rows < 1 || rows > 1440 || cols * rows > 300000 { return; }
    for y in rows {
        if y > 0 { response.push(13); response.push(10); }
        let top = (4*y + 1) * sh / (4*rows);
        let bottom = (4*y + 3) * sh / (4*rows);
        for x in cols {
            let sx = (2*x+1) * sw / (2*cols);
            ansi_color((top * sw + sx) * 4, true);
            ansi_color((bottom * sw + sx) * 4, false);
            response.append("▀");
        }
        response.push(27);
        response.append("[0m");
    }
}
