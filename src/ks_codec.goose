// CompressionStream uses the same DEFLATE codec as PNG. The prelude owns
// the stream buffers. These calls are synchronous and cannot reenter JS.
import ks_paint;

fn gzip_start(es: const Es&) -> i64 {
    let len = es.isrc.len;
    if len < 10 { return -1; }
    let flags = es.isrc[3] as i64;
    if le16(es, 0) != 0x8B1F || es.isrc[2] != 8 || flags >= 32 { return -2; }
    var p: i64 = 10;
    if (flags & 4) != 0 {
        if p + 2 > len { return -1; }
        p += 2 + le16(es, p);
        if p > len { return -1; }
    }
    for i in 2 {
        if (flags & (8 << i)) == 0 { continue; }
        while p < len && es.isrc[p] != 0 { p += 1; }
        if p == len { return -1; }
        p += 1;
    }
    if (flags & 2) != 0 {
        if p + 2 > len { return -1; }
        if le16(es, p) != (crc_of(es.isrc[0..p]) & 65535) { return -2; }
        p += 2;
    }
    return p;
}
fn codec_end(es: Es&, gzip: bool, raw: bool) -> i64 {
    let len = es.isrc.len;
    var start: i64 = 0;
    if gzip {
        start = gzip_start(es);
        if start < 0 { return start; }
    } else if !raw {
        if len < 2 { return -1; }
        let cm = es.isrc[0] as i64;
        if (cm & 15) != 8 || cm >= 128 || (es.isrc[1] & 32) != 0 || be16(es, 0) % 31 != 0 { return -2; }
        start = 2;
    }
    let p = inflate_end(es, start, len);
    if p < 0 || raw { return p; }
    if gzip {
        if p + 8 > len { return -1; }
        if le16(es, p) + le16(es, p + 2) * 65536 != crc_of(es.idat[..]) ||
            le16(es, p + 4) + le16(es, p + 6) * 65536 != es.idat.len { return -2; }
        return p + 8;
    }
    if p + 4 > len { return -1; }
    if be32(es, p) != adler32(es.idat[..]) { return -2; }
    return p + 4;
}
fn trailer_le(es: Es&, n: i64) {
    for i in 4 { es.units.push(((n >> (8 * i)) & 255) as! u16); }
}
fn stream_codec(es: Es&, format: i64, data: i64, decode: bool, last: bool) -> Val {
    let gzip = str_eq_ascii(es, format, "gzip");
    let raw = str_eq_ascii(es, format, "deflate-raw");
    let s = es.strs[data];
    let obj = plain_obj(es);
    var mark = es.units.len;
    if decode {
        es.isrc.clear();
        es.idat.clear();
        for i in s.len { es.isrc.push(es.units[s.start + i] as! u8); }
        let p = codec_end(es, gzip, raw);
        if p == -2 || (last && p < 0) {
            put_named(es, obj, "error", v_str(str_new(es, "Invalid or incomplete compressed data")));
            return v_obj(obj);
        }
        put_named(es, obj, "ended", v_bool(p >= 0));
        put_named(es, obj, "extra", v_bool(p >= 0 && p < s.len));
        mark = es.units.len;
        for x in es.idat { es.units.push(x as u16); }
    } else {
        es.zin.clear();
        for i in s.len { es.zin.push(es.units[s.start + i] as! u8); }
        zlib(es);
        if gzip {
            let header: u16[10] = [31, 139, 8, 0, 0, 0, 0, 0, 0, 255];
            for x in header { es.units.push(x); }
        }
        if raw || gzip {
            for i in 2..(es.zout.len - 4) { es.units.push(es.zout[i] as u16); }
        } else {
            for x in es.zout { es.units.push(x as u16); }
        }
        if gzip { trailer_le(es, crc_of(es.zin[..])); trailer_le(es, s.len); }
    }
    let result = js_text(es, str_from_tail(es, mark));
    put_named(es, obj, "bytes", v_str(result));
    return v_obj(obj);
}

// ------------------------------------------------ incremental streaming codec
// Stateful handles process each chunk once in O(n) time with bounded per-stream
// 32 KiB sliding windows instead of replaying accumulated input.
fn codec_open(es: Es&, format: i64, decode: bool) -> i64 {
    let fmt: u8 = if str_eq_ascii(es, format, "brotli") { 3 } else if str_eq_ascii(es, format, "gzip") { 2 } else if str_eq_ascii(es, format, "deflate-raw") { 1 } else { 0 };
    var slot: i64 = -1;
    for i in es.codecs.len {
        if !es.codecs[i].live { slot = i; break; }
    }
    if slot < 0 {
        slot = es.codecs.len;
        es.codecs.push(CodecStream {});
    }
    if fmt == 3 {
        es.codecs[slot] = CodecStream { live: true, decode: decode, fmt: fmt };
        return slot;
    }
    if es.codec_win.len < (slot + 1) * CODEC_WIN {
        es.codec_win.resize((slot + 1) * CODEC_WIN, 0);
        es.codec_tail.resize((slot + 1) * CODEC_TAIL, 0);
        es.codec_huf.resize((slot + 1) * CODEC_HUF, 0);
        es.codec_hash.resize((slot + 1) * CODEC_HASH, 0);
    }
    let init_check: i64 = if fmt == 2 { 0xFFFFFFFF } else { 1 };
    let init_phase: u8 = if fmt == 1 { 1 } else { 0 };
    es.codecs[slot] = CodecStream {
        live: true, decode: decode, fmt: fmt, phase: init_phase,
        check: init_check, win_origin: 1,
    };
    if !decode {
        let hb = slot * CODEC_HASH;
        for i in CODEC_HASH { es.codec_hash[hb + i] = 0; }
    }
    return slot;
}
fn codec_close(es: Es&, slot: i64) {
    if slot >= 0 && slot < es.codecs.len {
        if es.codecs[slot].br_handle != 0 {
            ks_br_close(es.codecs[slot].br_handle, if es.codecs[slot].decode { 1 } else { 0 });
            es.codecs[slot].br_handle = 0;
        }
        es.codecs[slot].live = false;
        es.codecs[slot].win_len = 0;
        es.codecs[slot].tail_len = 0;
    }
}
fn stream_fixed_span(es: Es&, b: Bits&, hbase: i64, origin: i64, start: i64, stop: i64, n: i64) {
    let src = es.zin[0..n];
    let ht = es.codec_hash[hbase..hbase + CODEC_HASH];
    var out: u8[4096] = [0; 4096];
    var out_n: i64 = 0;
    var acc = b.acc;
    var nb = b.n;
    var i = start;
    while i < stop {
        if i + 3 < n {
            let s4 = src[i..i + 4];
            let h = (((s4[0] as i64) * 2654435 + (s4[1] as i64) * 40503 + (s4[2] as i64) * 2971 + (s4[3] as i64) * 131) >> 4) & 8191;
            let at = (ht[h] as i64) - origin;
            ht[h] = (origin + i) as! i32;
            if at >= 0 && at < i && i - at <= 32768 {
                let l = match_length(src, src, at, i, min(258, n - i), 0);
                if l >= 4 {
                    let lp = Z_LEN[l] as u64;
                    let lnb = (lp >> 16) as! i64;
                    let dv, dn = dist_pack(i - at);
                    acc |= ((lp & 65535) | (dv << (lnb as! u64))) << (nb as! u64);
                    nb += lnb + dn;
                    drain_word(es.zout, out, out_n, acc, nb);
                    i += l;
                    continue;
                }
            }
        }
        let lit = Z_LIT[src[i] as i64] as u64;
        acc |= (lit & 4095) << (nb as! u64);
        nb += (lit >> 12) as! i64;
        drain_word(es.zout, out, out_n, acc, nb);
        i += 1;
    }
    while nb >= 8 {
        out[out_n] = (acc & 255) as! u8;
        out_n += 1; acc >>= 8; nb -= 8;
    }
    if out_n > 0 { es.zout.append(out[0..out_n]); }
    b.acc = acc;
    b.n = nb;
}
fn codec_enc_step(es: Es&, slot: i64, data: i64, last: bool) -> Val {
    let obj = plain_obj(es);
    if slot < 0 || slot >= es.codecs.len || !es.codecs[slot].live || es.codecs[slot].decode {
        put_named(es, obj, "error", v_str(str_new(es, "Codec stream is closed")));
        return v_obj(obj);
    }
    let fmt = es.codecs[slot].fmt;
    let wb = slot * CODEC_WIN;
    let tb = slot * CODEC_TAIL;
    let hb = slot * CODEC_HASH;
    let wlen = es.codecs[slot].win_len;
    let tlen = es.codecs[slot].tail_len;
    let s = es.strs[data];
    es.zout.clear();
    if !es.codecs[slot].header_sent {
        if fmt == 2 {
            let hdr: u8[10] = [31, 139, 8, 0, 0, 0, 0, 0, 0, 255];
            for x in hdr { es.zout.push(x); }
        } else if fmt == 0 {
            es.zout.push(0x78);
            es.zout.push(0x01);
        }
        es.codecs[slot].header_sent = true;
    }
    // No block can be emitted yet. Append only the new bytes and
    // checksum them once instead of restoring the dictionary on every write.
    if !last && tlen + s.len < 8192 {
        let start = tb + tlen;
        for i in s.len { es.codec_tail[start + i] = es.units[s.start + i] as! u8; }
        let bytes = es.codec_tail[start..start + s.len];
        if fmt == 2 { es.codecs[slot].check = crc_update(es.codecs[slot].check, bytes); }
        else if fmt == 0 { es.codecs[slot].check = adler_update(bytes, es.codecs[slot].check); }
        es.codecs[slot].total = (es.codecs[slot].total + s.len) & 0xFFFFFFFF;
        es.codecs[slot].tail_len = tlen + s.len;
        return codec_enc_result(es, obj, false);
    }
    es.zin.clear();
    if wlen > 0 { es.zin.append(es.codec_win[wb..wb + wlen]); }
    if tlen > 0 { es.zin.append(es.codec_tail[tb..tb + tlen]); }
    let new_start = es.zin.len;
    for i in s.len { es.zin.push(es.units[s.start + i] as! u8); }
    if s.len > 0 {
        if fmt == 2 { es.codecs[slot].check = crc_update(es.codecs[slot].check, es.zin[new_start..es.zin.len]); }
        else if fmt == 0 { es.codecs[slot].check = adler_update(es.zin[new_start..es.zin.len], es.codecs[slot].check); }
        es.codecs[slot].total = (es.codecs[slot].total + s.len) & 0xFFFFFFFF;
    }
    var b = Bits { acc: es.codecs[slot].acc, n: es.codecs[slot].nbits };
    var pos = wlen;
    let end_all = es.zin.len;
    let origin = es.codecs[slot].win_origin;
    var emitted_final = false;
    while (end_all - pos >= 8192) || (last && (pos < end_all || !emitted_final)) {
        let blk_end = min(pos + 8192, end_all);
        let blen = blk_end - pos;
        let is_final: i64 = if last && blk_end == end_all { 1 } else { 0 };
        let at = es.zout.len;
        let saved = b;
        put_bits(es, b, is_final, 1);
        put_bits(es, b, 1, 2);
        stream_fixed_span(es, b, hb, origin, pos, blk_end, blk_end);
        put_bits(es, b, 0, 7);
        let stored = (saved.n + 3 + 7) / 8 + 4 + blen;
        if (es.zout.len - at) * 8 + b.n > stored * 8 {
            es.zout.resize(at);
            b = saved;
            put_bits(es, b, is_final, 3);
            if b.n > 0 { put_bits(es, b, 0, 8 - b.n); }
            put_bits(es, b, blen, 16);
            put_bits(es, b, 65535 - blen, 16);
            es.zout.append(es.zin[pos..blk_end]);
        }
        pos = blk_end;
        if is_final == 1 { emitted_final = true; break; }
    }
    if last {
        if b.n > 0 { put_bits(es, b, 0, 8 - b.n); }
        if fmt == 2 {
            let crc = (es.codecs[slot].check ^ 0xFFFFFFFF) & 0xFFFFFFFF;
            let tot = es.codecs[slot].total & 0xFFFFFFFF;
            for i in 4 { es.zout.push(((crc >> (8 * i)) & 255) as! u8); }
            for i in 4 { es.zout.push(((tot >> (8 * i)) & 255) as! u8); }
        } else if fmt == 0 {
            put32(es, es.codecs[slot].check);
        }
        codec_close(es, slot);
    } else {
        let rem = end_all - pos;
        for i in rem { es.codec_tail[tb + i] = es.zin[pos + i]; }
        es.codecs[slot].tail_len = rem;
        let keep = min(pos, CODEC_WIN);
        let drop = pos - keep;
        for i in keep { es.codec_win[wb + i] = es.zin[drop + i]; }
        es.codecs[slot].win_len = keep;
        var next_origin = origin + drop;
        if next_origin > 1000000000 {
            for i in CODEC_HASH { es.codec_hash[hb + i] = 0; }
            next_origin = 1;
        }
        es.codecs[slot].win_origin = next_origin;
        es.codecs[slot].acc = b.acc;
        es.codecs[slot].nbits = b.n;
    }
    return codec_enc_result(es, obj, last);
}
fn codec_enc_result(es: Es&, obj: i64, last: bool) -> Val {
    let mark = es.units.len;
    for x in es.zout { es.units.push(x as u16); }
    put_named(es, obj, "bytes", v_str(js_text(es, str_from_tail(es, mark))));
    put_named(es, obj, "ended", v_bool(last));
    put_named(es, obj, "extra", v_bool(false));
    return v_obj(obj);
}
fn codec_dec_step(es: Es&, slot: i64, data: i64, last: bool) -> Val {
    let len_base: i64[29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    let len_bits: i64[29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    let dist_base: i64[30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    let order: i64[19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    let obj = plain_obj(es);
    if slot < 0 || slot >= es.codecs.len || !es.codecs[slot].live || !es.codecs[slot].decode {
        put_named(es, obj, "error", v_str(str_new(es, "Codec stream is closed")));
        return v_obj(obj);
    }
    huf_room(es);
    let fmt = es.codecs[slot].fmt;
    let wb = slot * CODEC_WIN;
    let tb = slot * CODEC_TAIL;
    let fb = slot * CODEC_HUF;
    let tlen = es.codecs[slot].tail_len;
    let s = es.strs[data];
    es.isrc.clear();
    if tlen > 0 { es.isrc.append(es.codec_tail[tb..tb + tlen]); }
    for i in s.len { es.isrc.push(es.units[s.start + i] as! u8); }
    es.idat.clear();
    var checked: i64 = 0;
    for i in CODEC_HUF { es.huf[i] = es.codec_huf[fb + i]; }
    var phase = es.codecs[slot].phase;
    var bfinal = es.codecs[slot].bfinal;
    var stored_rem = es.codecs[slot].stored_rem;
    var check = es.codecs[slot].check;
    var total = es.codecs[slot].total;
    var total_all = es.codecs[slot].total_all;
    var b = BitIn { pos: 0, end: es.isrc.len, acc: es.codecs[slot].acc as! i64, n: es.codecs[slot].nbits };
    let cap: i64 = 600000000;
    loop {
        if phase == 0 {
            if fmt == 2 {
                let start = gzip_start(es);
                if start == -1 { break; }
                if start == -2 { phase = 8; break; }
                b.pos = start;
                phase = 1;
            } else {
                if b.end < 2 { break; }
                let cm = es.isrc[0] as i64;
                if (cm & 15) != 8 || cm >= 128 || (es.isrc[1] & 32) != 0 || be16(es, 0) % 31 != 0 { phase = 8; break; }
                b.pos = 2;
                phase = 1;
            }
        } else if phase == 1 {
            let sp = b.pos; let sa = b.acc; let sn = b.n;
            let lb = bi_bits(es, b, 1);
            let kind = bi_bits(es, b, 2);
            if b.short { b.pos = sp; b.acc = sa; b.n = sn; b.bad = false; b.short = false; break; }
            if kind == 3 { phase = 8; break; }
            bfinal = lb == 1;
            if kind == 0 { b.acc = 0; b.n = 0; phase = 2; }
            else if kind == 1 {
                es.hlen.clear();
                for i in 288 { if i < 144 { es.hlen.push(8); } else if i < 256 { es.hlen.push(9); } else if i < 280 { es.hlen.push(7); } else { es.hlen.push(8); } }
                huf_build(es, 0);
                es.hlen.clear();
                for i in 30 { es.hlen.push(5); }
                huf_build(es, 1);
                phase = 4;
            } else { phase = 3; }
        } else if phase == 2 {
            if b.pos + 4 > b.end { break; }
            let n = le16(es, b.pos);
            if n + le16(es, b.pos + 2) != 65535 { phase = 8; break; }
            b.pos += 4;
            stored_rem = n;
            if stored_rem == 0 { phase = if bfinal { if fmt == 1 { 7 } else { 6 } } else { 1 }; }
            else { phase = 5; }
        } else if phase == 5 {
            let take = min(stored_rem, b.end - b.pos);
            if take == 0 { break; }
            if total_all + take > cap { phase = 8; break; }
            es.idat.append(es.isrc[b.pos..b.pos + take]);
            b.pos += take;
            stored_rem -= take;
            total_all += take;
            if stored_rem == 0 { phase = if bfinal { if fmt == 1 { 7 } else { 6 } } else { 1 }; }
        } else if phase == 3 {
            let sp = b.pos; let sa = b.acc; let sn = b.n;
            let nl = bi_bits(es, b, 5) + 257;
            let nd = bi_bits(es, b, 5) + 1;
            let nc = bi_bits(es, b, 4) + 4;
            if b.short { b.pos = sp; b.acc = sa; b.n = sn; b.bad = false; b.short = false; break; }
            if nl > 286 || nd > 30 { phase = 8; break; }
            es.hlen.clear();
            for i in 19 { es.hlen.push(0); }
            for i in nc { let v = bi_bits(es, b, 3); es.hlen[order[i]] = v; }
            if b.short { b.pos = sp; b.acc = sa; b.n = sn; b.bad = false; b.short = false; break; }
            huf_build(es, 2);
            if !valid_lengths(es, 2) { phase = 8; break; }
            es.hlen.clear();
            var dyn_short = false;
            var dyn_bad = false;
            while es.hlen.len < nl + nd {
                let sym = bi_code(es, b, 2);
                if b.bad { if b.short { dyn_short = true; } else { dyn_bad = true; } break; }
                if sym < 16 { es.hlen.push(sym); continue; }
                var rep: i64 = 0;
                var v: i64 = 0;
                if sym == 16 {
                    if es.hlen.len == 0 { dyn_bad = true; break; }
                    v = es.hlen[es.hlen.len - 1];
                    rep = 3 + bi_bits(es, b, 2);
                } else if sym == 17 { rep = 3 + bi_bits(es, b, 3); }
                else { rep = 11 + bi_bits(es, b, 7); }
                if b.short { dyn_short = true; break; }
                for i in rep { es.hlen.push(v); }
            }
            if dyn_short || b.short { b.pos = sp; b.acc = sa; b.n = sn; b.bad = false; b.short = false; break; }
            if dyn_bad || es.hlen[256] == 0 || es.hlen.len > nl + nd { phase = 8; break; }
            let at = es.hlen.len - nd;
            es.hlen2.clear();
            for i in nd { es.hlen2.push(es.hlen[at + i]); }
            es.hlen.resize(at);
            huf_build(es, 0);
            es.hlen.clear();
            for v in es.hlen2 { es.hlen.push(v); }
            huf_build(es, 1);
            if !valid_lengths(es, 0) || !valid_lengths(es, 1) { phase = 8; break; }
            phase = 4;
        } else if phase == 4 {
            var need_more = false;
            loop {
                let sp = b.pos; let sa = b.acc; let sn = b.n;
                let sym = bi_code(es, b, 0);
                if b.bad {
                    if b.short { b.pos = sp; b.acc = sa; b.n = sn; b.bad = false; b.short = false; need_more = true; break; }
                    phase = 8; break;
                }
                if sym < 256 {
                    if total_all >= cap { phase = 8; break; }
                    es.idat.push(sym as! u8);
                    total_all += 1;
                    continue;
                }
                if sym == 256 {
                    phase = if bfinal { if fmt == 1 { 7 } else { 6 } } else { 1 };
                    break;
                }
                if sym > 285 { phase = 8; break; }
                let n = len_base[sym - 257] + bi_bits(es, b, len_bits[sym - 257]);
                if b.short { b.pos = sp; b.acc = sa; b.n = sn; b.bad = false; b.short = false; need_more = true; break; }
                let ds = bi_code(es, b, 1);
                if b.short { b.pos = sp; b.acc = sa; b.n = sn; b.bad = false; b.short = false; need_more = true; break; }
                if ds > 29 || b.bad { phase = 8; break; }
                let d = dist_base[ds] + bi_bits(es, b, max(0, ds / 2 - 1));
                if b.short { b.pos = sp; b.acc = sa; b.n = sn; b.bad = false; b.short = false; need_more = true; break; }
                if d > total_all || total_all + n > cap { phase = 8; break; }
                let at = es.idat.len;
                if d > at {
                    // A match can begin in a previous write, wrap around
                    // the history ring and overlap its own new output.
                    for i in n {
                        let from = at + i - d;
                        let v = if from < 0 { es.codec_win[wb + ((total_all + i - d) % CODEC_WIN)] } else { es.idat[from] };
                        es.idat.push(v);
                    }
                } else if n < 12 {
                    for i in n { let v = es.idat[at - d + i]; es.idat.push(v); }
                } else if d == 1 {
                    let v = es.idat[at - 1];
                    es.idat.resize(at + n, v);
                } else {
                    var written: i64 = 0;
                    while written < n {
                        let amount = min(n - written, d + written);
                        es.idat.append(es.idat[at - d..at - d + amount]);
                        written += amount;
                    }
                }
                total_all += n;
            }
            if need_more || phase == 8 { break; }
        } else if phase == 6 {
            b.acc = 0;
            b.n = 0;
            if es.idat.len > checked {
                if fmt == 2 { check = crc_update(check, es.idat[checked..es.idat.len]); }
                else if fmt == 0 { check = adler_update(es.idat[checked..es.idat.len], check); }
                total = (total + (es.idat.len - checked)) & 0xFFFFFFFF;
                checked = es.idat.len;
            }
            if fmt == 2 {
                if b.pos + 8 > b.end { break; }
                let want_crc = le16(es, b.pos) + le16(es, b.pos + 2) * 65536;
                let want_len = le16(es, b.pos + 4) + le16(es, b.pos + 6) * 65536;
                if want_crc != ((check ^ 0xFFFFFFFF) & 0xFFFFFFFF) || want_len != total { phase = 8; break; }
                b.pos += 8;
                phase = 7;
            } else {
                if b.pos + 4 > b.end { break; }
                if be32(es, b.pos) != check { phase = 8; break; }
                b.pos += 4;
                phase = 7;
            }
        } else {
            break;
        }
    }
    if es.idat.len > checked {
        if fmt == 2 { check = crc_update(check, es.idat[checked..es.idat.len]); }
        else if fmt == 0 { check = adler_update(es.idat[checked..es.idat.len], check); }
        total = (total + (es.idat.len - checked)) & 0xFFFFFFFF;
    }
    let rem_in = b.end - b.pos;
    if phase != 7 && rem_in > CODEC_TAIL { phase = 8; }
    let ended = phase == 7;
    let extra = ended && rem_in > 0;
    let bad = phase == 8 || (last && !ended);
    if bad {
        codec_close(es, slot);
        put_named(es, obj, "error", v_str(str_new(es, "Invalid or incomplete compressed data")));
        return v_obj(obj);
    }
    if ended {
        codec_close(es, slot);
    } else {
        for i in rem_in { es.codec_tail[tb + i] = es.isrc[b.pos + i]; }
        es.codecs[slot].tail_len = rem_in;
        let keep = min(es.idat.len, CODEC_WIN);
        // Preserve only new output that can be referenced by later writes.
        for i in keep {
            es.codec_win[wb + ((total_all - keep + i) % CODEC_WIN)] = es.idat[es.idat.len - keep + i];
        }
        for i in CODEC_HUF { es.codec_huf[fb + i] = es.huf[i]; }
        es.codecs[slot].phase = phase;
        es.codecs[slot].bfinal = bfinal;
        es.codecs[slot].stored_rem = stored_rem;
        es.codecs[slot].check = check;
        es.codecs[slot].total = total;
        es.codecs[slot].total_all = total_all;
        es.codecs[slot].acc = b.acc as! u64;
        es.codecs[slot].nbits = b.n;
    }
    let mark = es.units.len;
    for i in es.idat.len { es.units.push(es.idat[i] as u16); }
    put_named(es, obj, "bytes", v_str(js_text(es, str_from_tail(es, mark))));
    put_named(es, obj, "ended", v_bool(ended));
    put_named(es, obj, "extra", v_bool(extra));
    return v_obj(obj);
}
extern fn ks_has_br_stream() -> i64;
extern fn ks_br_close(handle: i64, decode: i64);
extern fn ks_br_step(state: i64[:], input: const u8[:], output: u8[:]) -> i64;

// Process new input once. A pending output span does not require the caller
// to resend input, even when the last write expands to several buffers.
fn codec_br_step(es: Es&, slot: i64, data: i64, last: bool) -> Val {
    let obj = plain_obj(es);
    let stream = es.codecs[slot];
    let s = es.strs[data];
    es.zin.resize(s.len, 0);
    for i in s.len { es.zin[i] = es.units[s.start + i] as! u8; }
    es.zout.resize(65536, 0);
    var args: i64[5] = [stream.br_handle, if stream.decode { 1 } else { 0 }, if last { 1 } else { 0 }, 0, 0];
    let mark = es.units.len;
    var at: i64 = 0;
    loop {
        // 0 needs more input, 1 finished, 2 needs more output space.
        let rc = ks_br_step(args[..], es.zin[at..], es.zout[..]);
        es.codecs[slot].br_handle = args[0];
        if rc < 0 || rc == 0 && last || rc == 2 && args[3] + args[4] == 0 ||
            es.codecs[slot].total_all + args[4] > 600000000 {
            es.units.resize(mark);
            codec_close(es, slot);
            put_named(es, obj, "error", v_str(str_new(es, "Invalid or incomplete Brotli stream")));
            return v_obj(obj);
        }
        at += args[3];
        es.codecs[slot].total_all += args[4];
        for i in args[4] { es.units.push(es.zout[i] as u16); }
        if rc == 2 { continue; }
        if rc == 1 { codec_close(es, slot); }
        put_named(es, obj, "bytes", v_str(js_text(es, str_from_tail(es, mark))));
        put_named(es, obj, "ended", v_bool(rc == 1));
        put_named(es, obj, "extra", v_bool(at != s.len));
        return v_obj(obj);
    }
}
fn codec_step(es: Es&, slot: i64, data: i64, last: bool) -> Val {
    if slot >= 0 && slot < es.codecs.len && es.codecs[slot].live && es.codecs[slot].fmt == 3 {
        return codec_br_step(es, slot, data, last);
    }
    if slot >= 0 && slot < es.codecs.len && es.codecs[slot].live && es.codecs[slot].decode {
        return codec_dec_step(es, slot, data, last);
    }
    return codec_enc_step(es, slot, data, last);
}
