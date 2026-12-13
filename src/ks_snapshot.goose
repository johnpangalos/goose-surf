// The page engine and the native controller use one representation for
// compiled scripts. Only the engine restores a fourth block of live objects.
// All blocks are linked into the executable that recorded the program.
import es_run;
import ks_assets;
import os;
import binary;

extern fn ks_prelude_size() -> i64;
extern fn ks_prelude_slice(off: i64, dst: u8[:]);
extern fn ks_prelude_digest(dst: u8[:]);
extern fn ks_prelude_release(off: i64, len: i64);

const HOST_MAGIC: i64 = 0x3148534B; // "KSH1"
const PRELUDE_MAGIC: i64 = 0x3350534B; // "KSP3"

// Detect local edits before restoring a compiled script. Both recording and
// source comparison use the same fingerprint. Packed assets omit the
// source and carry its separate build identifier from tools/pack-assets.py.
fn prelude_hash(data: const u8[:], out: u8[32]&) {
    var a: u64 = 0x243f6a8885a308d3 ^ (data.len as! u64);
    var b: u64 = 0x13198a2e03707344;
    var c: u64 = 0xa4093822299f31d0 ^ (data.len as! u64);
    var d: u64 = 0x082efa98ec4e6c89;
    let p1: u64 = 0x9e3779b185ebca87;
    let p2: u64 = 0xc2b2ae3d27d4eb4f;
    let p3: u64 = 0x165667b19e3779f9;
    let p4: u64 = 0x85ebca77c2b2ae63;
    var i: i64 = 0;
    let n = data.len - (data.len & 31);
    while i < n {
        a = rotr((a ^ binary::u64le(data, i)) * p1, 31) + b;
        b = rotr((b ^ binary::u64le(data, i + 8)) * p2, 29) + c;
        c = rotr((c ^ binary::u64le(data, i + 16)) * p3, 27) + d;
        d = rotr((d ^ binary::u64le(data, i + 24)) * p4, 25) + a;
        i += 32;
    }
    while i < data.len {
        a = (a ^ (data[i] as u64)) * p1;
        b = rotr(b ^ a, 17) + p2;
        i += 1;
    }
    for _ in 4 {
        a = rotr((a ^ b) * p1, 31) + c;
        b = rotr((b ^ c) * p2, 29) + d;
        c = rotr((c ^ d) * p3, 27) + a;
        d = rotr((d ^ a) * p4, 25) + b;
    }
    for j in 8 {
        out[j] = ((a >> (j * 8)) & 255) as! u8;
        out[8 + j] = ((b >> (j * 8)) & 255) as! u8;
        out[16 + j] = ((c >> (j * 8)) & 255) as! u8;
        out[24 + j] = ((d >> (j * 8)) & 255) as! u8;
    }
}

fn enc_u32(out: u8[>..]&, v: i64) {
    out.push((v & 255) as! u8);
    out.push(((v >> 8) & 255) as! u8);
    out.push(((v >> 16) & 255) as! u8);
    out.push(((v >> 24) & 255) as! u8);
}

fn enc_u64(out: u8[>..]&, v: u64) {
    for i in 8 { out.push(((v >> (i * 8)) & 255) as! u8); }
}

fn enc_uv(out: u8[>..]&, v0: i64) {
    var v = v0;
    while v >= 128 {
        out.push(((v & 127) | 128) as! u8);
        v = v >> 7;
    }
    out.push(v as! u8);
}

fn enc_sv(out: u8[>..]&, v: i64) {
    let u = if v >= 0 { v << 1 } else { ((-v) << 1) - 1 };
    enc_uv(out, u);
}

struct Reader { pos: i64 = 0, bad: bool = false }

fn dec_u32(src: const u8[:], r: Reader&) -> i64 {
    if r.pos + 4 > src.len { r.bad = true; return 0; }
    let v = binary::u32le(src, r.pos) as i64;
    r.pos += 4;
    return v;
}

fn dec_u64(src: const u8[:], r: Reader&) -> u64 {
    if r.pos + 8 > src.len { r.bad = true; return 0; }
    let v = binary::u64le(src, r.pos);
    r.pos += 8;
    return v;
}

fn dec_uv(src: const u8[:], r: Reader&) -> i64 {
    var v: i64 = 0;
    var shift: i64 = 0;
    while r.pos < src.len && shift < 63 {
        let b = src[r.pos] as i64;
        r.pos += 1;
        v = v | ((b & 127) << shift);
        if (b & 128) == 0 { return v; }
        shift += 7;
    }
    r.bad = true;
    return 0;
}

fn dec_sv(src: const u8[:], r: Reader&) -> i64 {
    let u = dec_uv(src, r);
    if (u & 1) == 0 { return u >> 1; }
    return -((u + 1) >> 1);
}

fn prelude_error(msg: const u8[:]) -> bool {
    write_stderr("prelude_record: ");
    write_stderr(msg);
    write_stderr("\n");
    return false;
}

// Native prototypes are created by both builds before the first script.
struct PreludeBase {
    objects: i64, strings: i64, units: i64,
    props: i64, accessors: i64, syms: i64,
}

fn prelude_base(es: const Es&) -> PreludeBase {
    return PreludeBase {
        objects: es.objs.len, strings: es.strs.len, units: es.units.len,
        props: es.props.len, accessors: es.accessors.len, syms: es.syms.len,
    };
}

fn record_program(es: const Es&, base: PreludeBase, entry: i64, source: const u8[:], heap: const u8[:]) -> bool {
    if entry < 0 || es.mark_pc.len != 0 || es.mark_pos.len != 0 { return prelude_error("prelude/marks"); }
    if es.wide_base.len != (es.code.len + 255) / 256 { return prelude_error("wide_base"); }
    var n_atoms: i64 = 0;
    for i in es.strs.len {
        if es.strs[i].managed { return prelude_error("managed str"); }
        if es.strs[i].atom == i { n_atoms += 1; }
    }
    for i in base.syms..es.syms.len {
        if es.syms[i].registered { return prelude_error("registered sym"); }
    }
    for v in es.consts {
        if pv_k(v) != VK_NUM && pv_k(v) != VK_BIG { return prelude_error("const kind"); }
    }
    for t in es.tmpls {
        if t.world != 0 { return prelude_error("tmpl world"); }
    }
    // Block 0. Guards + Units (Latin-1 bulk + non-Latin-1 patches) + Strings + Symbols
    var sec0: u8[>..] = [];
    enc_u32(sec0, base.objects);
    enc_u32(sec0, base.strings);
    enc_u32(sec0, base.units);
    enc_u32(sec0, base.props);
    enc_u32(sec0, base.accessors);
    enc_u32(sec0, base.syms);
    enc_u32(sec0, entry);
    let n_units = es.units.len;
    enc_u32(sec0, n_units);
    var wide_u_idx: i64[>..] = [];
    var wide_u_val: u16[>..] = [];
    for k in n_units {
        let u = es.units[k];
        if u < 256 {
            sec0.push(u as! u8);
        } else {
            sec0.push(0);
            wide_u_idx.push(k);
            wide_u_val.push(u);
        }
    }
    enc_u32(sec0, wide_u_idx.len);
    for i in wide_u_idx.len {
        enc_uv(sec0, wide_u_idx[i]);
        let u = wide_u_val[i];
        sec0.push((u & 255) as! u8);
        sec0.push((u >> 8) as! u8);
    }
    let n_strs = es.strs.len;
    enc_u32(sec0, n_strs);
    enc_u32(sec0, n_atoms);
    var prev_end: i64 = 0;
    for k in n_strs {
        let id = k;
        let s = es.strs[id];
        enc_sv(sec0, s.start - prev_end);
        let amode: i64 = if s.atom == id { 1 } else if s.atom < 0 { 0 } else { 2 };
        enc_uv(sec0, (s.len << 2) | amode);
        if amode == 2 { enc_uv(sec0, s.atom); }
        prev_end = s.start + s.len;
    }
    let n_syms = es.syms.len - base.syms;
    enc_u32(sec0, n_syms);
    for k in n_syms {
        let id = base.syms + k;
        let desc = es.syms[id].desc;
        var hidden: i64 = 0;
        if desc >= 0 {
            let hit = es.hidden_syms.get(desc);
            if hit && hit == id { hidden = 1; }
        }
        enc_uv(sec0, ((desc + 1) << 1) | hidden);
    }

    // Block 1. Constants + Templates (delta code_start + compact slot layout)
    var sec1: u8[>..] = [];
    enc_u32(sec1, es.consts.len);
    for v in es.consts { enc_u64(sec1, v); }
    enc_u32(sec1, es.tmpls.len);
    var n_tiers: i64 = 0;
    var prev_cs_end: i64 = 0;
    for t, i in es.tmpls {
        if es.tmpl_tier[i] < -1 { n_tiers += 1; }
        enc_sv(sec1, t.code_start - prev_cs_end);
        enc_uv(sec1, t.code_len);
        prev_cs_end = t.code_start + t.code_len;
        enc_uv(sec1, t.flags);
        enc_uv(sec1, t.nparams);
        enc_sv(sec1, t.param_start);
        enc_uv(sec1, t.nslots);
        enc_sv(sec1, t.name);
        if t.this_slot == -1 && t.args_slot == -1 && t.newtarget_slot == -1 && t.func_slot == -1 && t.self_slot == -1 && t.home_slot == -1 {
            sec1.push(0);
        } else if t.this_slot == 0 && t.newtarget_slot == 1 && t.home_slot == 2 && t.func_slot == 3 && t.args_slot == -1 && t.self_slot == -1 {
            sec1.push(1);
        } else {
            sec1.push(2);
            enc_sv(sec1, t.this_slot); enc_sv(sec1, t.args_slot); enc_sv(sec1, t.newtarget_slot);
            enc_sv(sec1, t.func_slot); enc_sv(sec1, t.self_slot); enc_sv(sec1, t.home_slot);
        }
    }
    enc_u32(sec1, n_tiers);
    for i in es.tmpl_tier.len {
        if es.tmpl_tier[i] < -1 {
            enc_uv(sec1, i);
            enc_sv(sec1, es.tmpl_tier[i]);
        }
    }

    // Block 2. Bytecode (pack224) + explicit wide block positions + Reductions
    var sec2: u8[>..] = [];
    enc_u32(sec2, es.code.len);
    enc_u32(sec2, es.wide_code.len);
    var wide_blks: i64[>..] = [];
    for i in es.code.len {
        if (i & 255) == 0 && es.wide_base[i >> 8] != wide_blks.len { return prelude_error("wide_base drift"); }
        let w = es.code[i] as i64;
        if w >= CODE_WIDE { wide_blks.push(i >> 8); }
        if w < 224 {
            sec2.push(w as! u8);
        } else if w < 224 + 31 * 256 {
            let x = w - 224;
            sec2.push((224 + (x >> 8)) as! u8);
            sec2.push((x & 255) as! u8);
        } else {
            sec2.push(255);
            sec2.push((w & 255) as! u8);
            sec2.push((w >> 8) as! u8);
        }
    }
    if wide_blks.len != es.wide_code.len { return prelude_error("wide_code count"); }
    for i in wide_blks.len {
        enc_uv(sec2, wide_blks[i]);
        enc_sv(sec2, es.wide_code[i]);
    }
    enc_u32(sec2, es.reductions.len);
    for red in es.reductions {
        enc_sv(sec2, red.top); enc_sv(sec2, red.limit); enc_sv(sec2, red.acc);
        enc_sv(sec2, red.left); enc_sv(sec2, red.right); enc_sv(sec2, red.exit);
        enc_sv(sec2, red.term_op); enc_sv(sec2, red.acc_op); enc_sv(sec2, red.warmup);
    }

    // The build packs each section using the same codec as bundled fonts.
    var hdr: u8[>..] = [];
    enc_u32(hdr, if heap.len == 0 { HOST_MAGIC } else { PRELUDE_MAGIC });
    enc_u32(hdr, sec0.len);
    enc_u32(hdr, sec1.len);
    enc_u32(hdr, sec2.len);
    if heap.len > 0 { enc_u32(hdr, heap.len); }

    var dig: u8[32] = [0; 32];
    prelude_hash(source, dig);
    write_stdout(dig[..]);
    write_stdout(hdr[..]);
    write_stdout(sec0[..]);
    write_stdout(sec1[..]);
    write_stdout(sec2[..]);
    if heap.len > 0 { write_stdout(heap); }
    return true;
}

fn load_section(off: i64, comp_len: i64, raw: u8[>..]&) -> bool {
    if comp_len < 5 { return false; }
    var comp: u8[>..] = [];
    comp.resize(comp_len, 0);
    ks_prelude_slice(off, comp[..]);
    let raw_len = binary::u32le(comp[..], 0) as i64;
    if raw_len <= 0 || raw_len > 16777216 { return false; }
    raw.resize(raw_len, 0);
    return asset_block(comp[4..], raw[..]);
}

struct Program { entry: i64 = -1, heap: i64 = 0, heap_len: i64 = 0 }

fn load_program(es: Es&, base: PreludeBase, magic: i64, program: Program&) -> bool {
    let bsz = ks_prelude_size();
    let header = if magic == HOST_MAGIC { 16 } else { 20 };
    if bsz < header + 4 || es.tmpls.len != 0 || es.code.len != 0 || es.consts.len != 0 {
        return false;
    }
    var hdr: u8[20] = [0; 20];
    ks_prelude_slice(0, hdr[..header]);
    if (binary::u32le(hdr[..], 0) as i64) != magic { return false; }
    let l0 = binary::u32le(hdr[..], 4) as i64;
    let l1 = binary::u32le(hdr[..], 8) as i64;
    let l2 = binary::u32le(hdr[..], 12) as i64;
    let l3 = binary::u32le(hdr[..], 16) as i64;
    if header + l0 + l1 + l2 + l3 != bsz { return false; }

    var prelude_t: i64 = -1;
    // Block 0. Guards + Units + Strings + Symbols
    {
        var raw: u8[>..] = [];
        if !load_section(header, l0, raw) { return false; }
        let src = raw[..];
        var r = Reader {};
        if dec_u32(src, r) != base.objects || dec_u32(src, r) != base.strings ||
           dec_u32(src, r) != base.units || dec_u32(src, r) != base.props ||
           dec_u32(src, r) != base.accessors || dec_u32(src, r) != base.syms { return false; }
        prelude_t = dec_u32(src, r);
        let n_units = dec_u32(src, r);
        if r.bad || n_units < 0 || r.pos + n_units > src.len { return false; }
        es.units.resize(n_units, 0);
        let u_bytes = src[r.pos..r.pos + n_units];
        for k in n_units { es.units[k] = u_bytes[k] as u16; }
        r.pos += n_units;
        let n_wide_u = dec_u32(src, r);
        for _ in n_wide_u {
            let idx = dec_uv(src, r);
            if r.pos + 2 > src.len || idx < 0 || idx >= n_units { return false; }
            es.units[idx] = binary::u16le(src, r.pos);
            r.pos += 2;
        }
        let n_strs = dec_u32(src, r);
        let n_atoms = dec_u32(src, r);
        if r.bad || n_strs < 0 || n_atoms < 0 { return false; }
        // The build deduplicates all string storage before the fork. The
        // native prefix keeps its IDs but can have different unit offsets.
        es.strs.resize(n_strs, Str { start: 0, len: 0 });
        es.atom_buckets.clear();
        es.atom_count = 0;
        es.base_atoms.resize(max(64, n_atoms), -1);
        var prev_end: i64 = 0;
        for id in n_strs {
            let start = prev_end + dec_sv(src, r);
            let tag = dec_uv(src, r);
            let slen = tag >> 2;
            let amode = tag & 3;
            if r.bad || start < 0 || start + slen > es.units.len || amode == 3 { return false; }
            let a = if amode == 1 { id } else if amode == 2 { dec_uv(src, r) } else { -1 };
            if amode == 2 && (a < 0 || a >= n_strs) { return false; }
            let h = str_hash32(str_hash_units(es.units[start..start + slen]));
            es.strs[id] = Str { start: start, len: slen, hash: h, atom: a as i32, hashed: true };
            if amode == 1 {
                let slot = atom_base_slot(h, es.base_atoms.len);
                es.strs[id].chain = es.base_atoms[slot];
                es.base_atoms[slot] = id as i32;
            }
            prev_end = start + slen;
        }
        init_compiler_atoms(es);
        let n_syms = dec_u32(src, r);
        if r.bad || n_syms < 0 { return false; }
        es.syms.resize(base.syms + n_syms, Sym {});
        es.hidden_syms.reserve(n_syms);
        for k in n_syms {
            let id = base.syms + k;
            let tag = dec_uv(src, r);
            let hidden = (tag & 1) != 0;
            let desc = (tag >> 1) - 1;
            es.syms[id] = Sym { desc: desc, registered: false };
            if hidden && desc >= 0 { es.hidden_syms.insert(desc, id); }
        }
        if r.bad || r.pos != src.len { return false; }
    }

    // Block 1. Constants + Templates
    {
        var raw: u8[>..] = [];
        if !load_section(header + l0, l1, raw) { return false; }
        let src = raw[..];
        var r = Reader {};
        let n_consts = dec_u32(src, r);
        if r.bad || n_consts < 0 { return false; }
        es.consts.resize(n_consts, PV_UNDEF);
        for i in n_consts { es.consts[i] = dec_u64(src, r); }
        let n_tmpls = dec_u32(src, r);
        if r.bad || n_tmpls <= 0 { return false; }
        es.tmpls.resize(n_tmpls, Tmpl {});
        if prelude_t < 0 || prelude_t >= n_tmpls { return false; }
        es.tmpl_tier.resize(n_tmpls, 0);
        var prev_cs_end: i64 = 0;
        for i in n_tmpls {
            let cs = prev_cs_end + dec_sv(src, r);
            let cl = dec_uv(src, r);
            prev_cs_end = cs + cl;
            let fl = dec_uv(src, r);
            let np = dec_uv(src, r);
            let ps = dec_sv(src, r);
            let ns = dec_uv(src, r);
            let nm = dec_sv(src, r);
            if r.pos >= src.len { return false; }
            let sm = src[r.pos];
            r.pos += 1;
            var ts: i64 = -1; var ag: i64 = -1; var nt: i64 = -1;
            var fn_s: i64 = -1; var sf: i64 = -1; var hm: i64 = -1;
            if sm == 1 { ts = 0; nt = 1; hm = 2; fn_s = 3; }
            else if sm == 2 {
                ts = dec_sv(src, r); ag = dec_sv(src, r); nt = dec_sv(src, r);
                fn_s = dec_sv(src, r); sf = dec_sv(src, r); hm = dec_sv(src, r);
            }
            es.tmpls[i] = Tmpl {
                code_start: cs as i32, code_len: cl as i32, nslots: ns as i32, name: nm as i32,
                nparams: np as i32, flags: fl as u16, param_start: ps as i16,
                this_slot: ts as i16, args_slot: ag as i32, newtarget_slot: nt as i16,
                func_slot: fn_s as i16, self_slot: sf as i16, home_slot: hm as i16,
            };
        }
        let n_tiers = dec_u32(src, r);
        for _ in n_tiers {
            let idx = dec_uv(src, r);
            let tier = dec_sv(src, r);
            if idx < 0 || idx >= es.tmpls.len { return false; }
            es.tmpl_tier[idx] = tier as i16;
        }
        if r.bad || r.pos != src.len { return false; }
    }

    // Block 2. Bytecode + WideCode + Reductions
    {
        var raw: u8[>..] = [];
        if !load_section(header + l0 + l1, l2, raw) { return false; }
        let src = raw[..];
        var r = Reader {};
        let n_code = dec_u32(src, r);
        let n_wide = dec_u32(src, r);
        if r.bad || n_code <= 0 || n_wide < 0 { return false; }
        es.code.resize(n_code, 0);
        let slen = src.len;
        let fast_lim = slen - 2;
        var p = r.pos;
        var i: i64 = 0;
        while i < n_code && p < fast_lim {
            let b = src[p] as i64;
            p += 1;
            if b < 224 {
                es.code[i] = b as! u16;
            } else if b < 255 {
                es.code[i] = (224 + ((b - 224) << 8) + (src[p] as i64)) as! u16;
                p += 1;
            } else {
                es.code[i] = binary::u16le(src, p);
                p += 2;
            }
            i += 1;
        }
        while i < n_code {
            if p >= slen { return false; }
            let b = src[p] as i64;
            p += 1;
            if b < 224 {
                es.code[i] = b as! u16;
            } else if b < 255 {
                if p >= slen { return false; }
                es.code[i] = (224 + ((b - 224) << 8) + (src[p] as i64)) as! u16;
                p += 1;
            } else {
                if p + 2 > slen { return false; }
                es.code[i] = binary::u16le(src, p);
                p += 2;
            }
            i += 1;
        }
        r.pos = p;
        let n_wb = (n_code + 255) / 256;
        es.wide_base.resize(n_wb, 0);
        es.wide_code.resize(n_wide, 0);
        var wb_cur: i64 = 0;
        for i in n_wide {
            let blk = dec_uv(src, r);
            es.wide_code[i] = dec_sv(src, r) as i32;
            if blk < 0 || blk >= n_wb { return false; }
            while wb_cur <= blk {
                es.wide_base[wb_cur] = i as i32;
                wb_cur += 1;
            }
        }
        while wb_cur < n_wb {
            es.wide_base[wb_cur] = n_wide as i32;
            wb_cur += 1;
        }
        let n_reds = dec_u32(src, r);
        for _ in n_reds {
            let top = dec_sv(src, r); let lim = dec_sv(src, r); let acc = dec_sv(src, r);
            let left = dec_sv(src, r); let right = dec_sv(src, r); let exit = dec_sv(src, r);
            let term_op = dec_sv(src, r); let acc_op = dec_sv(src, r); let warmup = dec_sv(src, r);
            es.reductions.push(Reduction { top: top, limit: lim, acc: acc, left: left, right: right, exit: exit, term_op: term_op, acc_op: acc_op, warmup: warmup });
        }
        if r.bad || r.pos != src.len { return false; }
    }
    // Discard decoded pages before allocating the engine's heap arenas.
    program.entry = prelude_t;
    program.heap = header + l0 + l1 + l2;
    program.heap_len = l3;
    ks_prelude_release(0, program.heap);
    es.quiet_tmpls = es.tmpls.len;
    return true;
}

// Always prefer an edited source, including a locally repacked one.
fn use_snapshot(dir: const u8[:], source: const u8[:], found: bool, seal_name: const u8[:]) -> bool {
    if ks_prelude_size() == 0 { return false; }
    var keys: u8[64] = [0; 64];
    ks_prelude_digest(keys[..]);
    if found {
        var fingerprint: u8[32] = [0; 32];
        prelude_hash(source, fingerprint);
        return fingerprint[..] == keys[..32];
    }
    var path: u8[>..] = [];
    path.append(dir);
    path.append(seal_name);
    var seal: u8[>..] = [];
    return read_file(path[..], seal) && seal[..] == keys[32..];
}
