// Save the built-in web.js bytecode and the first window after collection.
// Only this executable's read-only data can supply the snapshot. Its four
// blocks hold strings, templates, instructions and heap records. Addresses
// are arena offsets. Process-specific state is created at startup.
import es_gc;
import es_regex;
import es_run;
import ks_assets;
import os;
import binary;

extern fn ks_prelude_size() -> i64;
extern fn ks_prelude_slice(off: i64, dst: u8[:]);
extern fn ks_prelude_digest(dst: u8[:]);
extern fn ks_prelude_release(off: i64, len: i64);

const PRELUDE_MAGIC: i64 = 0x3350534B; // "KSP3"

// Detect local edits before using the built-in window. Both recording and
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

fn valid_heap_class(cls: i64) -> bool {
    return cls == -1 || cls == OC_PLAIN || cls == OC_ARRAY || cls == OC_FUNC || cls == OC_NATIVE ||
        cls == OC_BOUND || cls == OC_ERROR || cls == OC_BOOLEAN || cls == OC_NUMBER ||
        cls == OC_STRING || cls == OC_SYMBOL || cls == OC_DATE || cls == OC_ARGUMENTS ||
        cls == OC_ITER || cls == OC_REGEXP || cls == OC_HOST || cls == OC_PROXY ||
        cls == OC_BUFFER || cls == OC_NODE || gc_is_collection(cls);
}

fn prelude_error(msg: const u8[:]) -> bool {
    write_stderr("prelude_record: ");
    write_stderr(msg);
    write_stderr("\n");
    return false;
}

fn encode_props(es: const Es&, o: const Obj&, origin_old: i64, out: u8[>..]&) {
    enc_uv(out, o.count);
    var p = o.first;
    while p >= 0 {
        let pr = es.props[p];
        enc_sv(out, pr.key);
        out.push(pr.flags as! u8);
        if (pr.flags & PF_ACCESSOR) != 0 {
            let pair = es.accessors[prop_access(pr)];
            enc_sv(out, pair.getter);
            enc_sv(out, pair.setter);
        } else if p == origin_old {
            enc_u64(out, 0);
        } else {
            enc_u64(out, pr.v);
        }
        p = pr.next;
    }
}

// Native prototypes are created by both builds before the first script.
struct PreludeBase {
    objects: i64, strings: i64, units: i64,
    props: i64, accessors: i64, syms: i64,
}

fn prelude_record(es: Es&, base: PreludeBase, web_bytes: const u8[:]) -> bool {
    // Strict invariant checks on post-GC realm-0 state before emitting snapshot.
    if es.prelude < 0 || es.mark_pc.len != 0 || es.mark_pos.len != 0 { return prelude_error("prelude/marks"); }
    if es.wide_base.len != (es.code.len + 255) / 256 { return prelude_error("wide_base"); }
    if es.timers.len != 0 || es.page_tasks.len != 0 || es.jobs.len != 0 || es.promises.len != 0 || es.susp.len != 0 { return prelude_error("async state"); }
    if es.gc_templates.len != 0 || es.global_lex_env != -1 || es.leaves.len != 0 { return prelude_error("gc_templates/lex/leaves"); }
    if es.nodes.len != 1 || es.attrs.len != 0 || es.decls.len != 0 || es.rules.len != 0 || es.sheets.len != 0 { return prelude_error("dom/css"); }
    if es.css_regs.len != 0 || es.web_fonts.len != 0 || es.faces.len != 0 || es.imgs.len != 0 { return prelude_error("fonts/imgs"); }
    if es.w_mods.len != 0 || es.w_insts.len != 0 || es.handles.len != 0 || es.realms.len != 1 || es.slots.len != 1 { return prelude_error("wasm/realms"); }
    if es.rooms.len != 0 || es.gc_candidates.len != 0 || es.gc_text_free.len != 0 { return prelude_error("gc_text"); }
    let nd = es.nodes[0];
    if nd.first != -1 || nd.last != -1 || nd.attr != -1 || nd.parent != -1 || nd.data != -1 || nd.ext != -1 || nd.state != 0 { return prelude_error("doc node"); }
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
    for e in es.envs {
        if env_gkey(es, e) >= 0 { return prelude_error("env global_key"); }
    }
    for pin in es.gc_owned {
        if pin.realm != 0 || pin.cdp { return prelude_error("gc_owned"); }
    }
    var live_props: i64 = 0;
    var live_acc: i64 = 1;
    var live_els: i64 = 0;
    var pmap_ents: i64 = 0;
    var map_ents: i64 = 0;
    for i in es.objs.len {
        let o = es.objs[i];
        if !valid_heap_class(o.cls) { return prelude_error("obj class"); }
        if o.cls < 0 { continue; }
        if o.shape >= 0 || o.el_len > o.el_cap { return prelude_error("obj shape/el"); }
        if o.cls == OC_REGEXP && (o.c < 0 || o.d != -1) { return prelude_error("regexp"); }
        if gc_is_collection(o.cls) && o.a >= 0 { map_ents += es.maptabs[o.a].size; }
        if (o.indexed || o.shape == -2) { pmap_ents += o.count; }
        live_els += o.el_len;
        var p = o.first;
        var cnt: i64 = 0;
        while p >= 0 {
            let pr = es.props[p];
            if (pr.flags & PF_DELETED) != 0 { return prelude_error("deleted prop"); }
            if (pr.flags & PF_ACCESSOR) != 0 { live_acc += 1; }
            cnt += 1;
            p = pr.next;
        }
        if cnt != o.count { return prelude_error("prop count"); }
        live_props += cnt;
    }

    let hooks_id = es.realms[0].hooks;
    let origin_key = atom(es, "origin");
    let origin_old = if hooks_id >= 0 { own_prop(es, hooks_id, origin_key) } else { -1 };

    // Block 0. Guards + Units (Latin-1 bulk + non-Latin-1 patches) + Strings + Symbols
    var sec0: u8[>..] = [];
    enc_u32(sec0, base.objects);
    enc_u32(sec0, base.strings);
    enc_u32(sec0, base.units);
    enc_u32(sec0, base.props);
    enc_u32(sec0, base.accessors);
    enc_u32(sec0, base.syms);
    enc_u32(sec0, es.prelude);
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

    // Block 3. Post-GC Heap Snapshot
    var origin_out: i64 = -1;
    if origin_old >= 0 {
        var cur_p: i64 = 0;
        for i in es.objs.len {
            let o = es.objs[i];
            if o.cls < 0 { continue; }
            var p = o.first;
            while p >= 0 {
                if p == origin_old { origin_out = cur_p; break; }
                cur_p += 1;
                p = es.props[p].next;
            }
            if origin_out >= 0 { break; }
        }
    }

    var sec3: u8[>..] = [];
    enc_u32(sec3, es.objs.len);
    enc_u32(sec3, live_props);
    enc_u32(sec3, live_acc);
    enc_u32(sec3, live_els);
    enc_u32(sec3, es.envs.len);
    enc_u32(sec3, es.env_vals.len);
    enc_u32(sec3, pmap_ents);
    enc_u32(sec3, map_ents);
    enc_sv(sec3, es.gc_free);
    enc_sv(sec3, es.dom_watch);
    enc_sv(sec3, es.dom_document);
    enc_sv(sec3, es.realms[0].hooks);
    enc_sv(sec3, es.realms[0].alone);
    enc_sv(sec3, es.nodes[0].wrap);
    enc_sv(sec3, origin_out);

    var prev_fn_a: i64 = 0;
    var prev_fn_b: i64 = 0;
    for id in es.objs.len {
        let o = es.objs[id];
        if o.cls < 0 {
            sec3.push(255);
            enc_sv(sec3, o.a);
            continue;
        }
        let pv_nz = o.pv != PV_UNDEF;
        // Fast compact encoding for ordinary OC_FUNC (61% of objects): tags 240..247
        if o.cls == OC_FUNC && o.proto == P_FUNCTION && o.extensible && o.callable &&
           !(o.indexed || o.shape == -2) && o.el_len == 0 && o.c == -1 && o.d == -1 {
            var ft: i64 = 240;
            if o.ctor { ft = ft | 4; }
            if pv_nz { ft = ft | 2; }
            if o.count > 0 { ft = ft | 1; }
            sec3.push(ft as! u8);
            enc_sv(sec3, o.a - prev_fn_a);
            enc_sv(sec3, o.b - prev_fn_b);
            prev_fn_a = o.a;
            prev_fn_b = o.b;
            if pv_nz { enc_u64(sec3, o.pv); }
            if o.count > 0 { encode_props(es, o, origin_old, sec3); }
            continue;
        }
        // Fast compact encoding for ordinary OC_PLAIN: tags 232..235
        if o.cls == OC_PLAIN && o.extensible && !o.callable && !o.ctor &&
           o.el_len == 0 && !pv_nz && o.a == -1 && o.b == -1 && o.c == -1 && o.d == -1 {
            var pt: i64 = 232;
            if (o.indexed || o.shape == -2) { pt = pt | 2; }
            if o.count > 0 { pt = pt | 1; }
            sec3.push(pt as! u8);
            enc_sv(sec3, o.proto);
            if o.count > 0 { encode_props(es, o, origin_old, sec3); }
            continue;
        }
        sec3.push(o.cls as! u8);
        let abcd_nz = o.a != -1 || o.b != -1 || o.c != -1 || o.d != -1 || gc_is_collection(o.cls);
        var fl: i64 = 0;
        if o.extensible { fl = fl | 1; }
        if o.callable { fl = fl | 2; }
        if o.ctor { fl = fl | 4; }
        if (o.indexed || o.shape == -2) { fl = fl | 8; }
        if pv_nz { fl = fl | 16; }
        if o.count > 0 { fl = fl | 32; }
        if o.el_len > 0 { fl = fl | 64; }
        if abcd_nz { fl = fl | 128; }
        sec3.push(fl as! u8);
        enc_sv(sec3, o.proto);
        if abcd_nz {
            if o.cls == OC_REGEXP {
                enc_sv(sec3, o.a);
                enc_sv(sec3, o.b);
            } else if gc_is_collection(o.cls) {
                let tab = o.a;
                if tab >= 0 {
                    enc_uv(sec3, es.maptabs[tab].size);
                    var k = es.maptabs[tab].first;
                    var wrote: i64 = 0;
                    while k >= 0 {
                        let pair = es.mapents[k];
                        if pair.live {
                            enc_u64(sec3, pair.key);
                            enc_u64(sec3, pair.v);
                            wrote += 1;
                        }
                        k = pair.next;
                    }
                    if wrote != es.maptabs[tab].size { return prelude_error("map size"); }
                } else {
                    enc_uv(sec3, 0);
                }
            } else {
                enc_sv(sec3, o.a);
                enc_sv(sec3, o.b);
                enc_sv(sec3, o.c);
                enc_sv(sec3, o.d);
            }
        }
        if pv_nz { enc_u64(sec3, o.pv); }
        if o.count > 0 { encode_props(es, o, origin_old, sec3); }
        if o.el_len > 0 {
            enc_uv(sec3, o.el_len);
            for j in o.el_len { enc_u64(sec3, es.els[o.el_start + j]); }
        }
    }
    for e in es.envs {
        enc_sv(sec3, e.parent);
        enc_uv(sec3, e.len);
        for j in e.len { enc_u64(sec3, es.env_vals[e.start + j]); }
    }
    enc_uv(sec3, es.bytes.len);
    sec3.append(es.bytes[..]);
    enc_uv(sec3, es.gc_owned.len);
    for pin in es.gc_owned {
        enc_sv(sec3, pin.key);
        enc_uv(sec3, pin.obj);
    }
    var css_list: i64[>..] = [];
    for i in es.strs.len {
        if es.css_known.contains(i) { css_list.push(i); }
    }
    enc_uv(sec3, css_list.len);
    for a in css_list { enc_uv(sec3, a); }
    for id in es.realms[0].w_hooks { enc_sv(sec3, id); }
    for id in es.realms[0].iter_protos { enc_sv(sec3, id); }

    // The build packs each section using the same codec as bundled fonts.
    var hdr: u8[>..] = [];
    enc_u32(hdr, PRELUDE_MAGIC);
    enc_u32(hdr, sec0.len);
    enc_u32(hdr, sec1.len);
    enc_u32(hdr, sec2.len);
    enc_u32(hdr, sec3.len);

    var dig: u8[32] = [0; 32];
    prelude_hash(web_bytes, dig);
    write_stdout(dig[..]);
    write_stdout(hdr[..]);
    write_stdout(sec0[..]);
    write_stdout(sec1[..]);
    write_stdout(sec2[..]);
    write_stdout(sec3[..]);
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

fn decode_props(es: Es&, src: const u8[:], r: Reader&, id: i64, indexed: bool, n_props: i64, n_acc: i64, p_cur: i64&, a_cur: i64&, first: i64&, last: i64&, cnt: i64&) -> bool {
    cnt = dec_uv(src, r);
    if p_cur + cnt > n_props { return false; }
    first = p_cur;
    last = p_cur + cnt - 1;
    for j in cnt {
        let pid = p_cur + j;
        let key = dec_sv(src, r);
        if r.pos >= src.len { return false; }
        let pflags = src[r.pos] as i64;
        r.pos += 1;
        var value = PV_UNDEF;
        if (pflags & PF_ACCESSOR) != 0 {
            let getter = dec_sv(src, r);
            let setter = dec_sv(src, r);
            if a_cur >= n_acc { return false; }
            let access = a_cur;
            value = pv_tag(VK_UNDEF, access as i32);
            a_cur += 1;
            es.accessors[access] = Accessor { getter: getter as i32, setter: setter as i32 };
        } else {
            value = dec_u64(src, r);
        }
        es.props[pid] = Prop {
            key: key as i32, v: value, flags: pflags as u8,
            next: if j + 1 == cnt { -1 } else { (pid + 1) as i32 },
        };
        if indexed { pmap_base_add(es, PMapSlot { key: pkey(id, key), prop: pid as i32 }); }
    }
    p_cur += cnt;
    return true;
}

fn prelude_load(es: Es&, base: PreludeBase) -> bool {
    let bsz = ks_prelude_size();
    if bsz < 24 || es.tmpls.len != 0 || es.code.len != 0 || es.consts.len != 0 || es.nodes.len != 1 {
        return false;
    }
    var hdr: u8[20] = [0; 20];
    ks_prelude_slice(0, hdr[..]);
    if (binary::u32le(hdr[..], 0) as i64) != PRELUDE_MAGIC { return false; }
    let l0 = binary::u32le(hdr[..], 4) as i64;
    let l1 = binary::u32le(hdr[..], 8) as i64;
    let l2 = binary::u32le(hdr[..], 12) as i64;
    let l3 = binary::u32le(hdr[..], 16) as i64;
    if 20 + l0 + l1 + l2 + l3 != bsz { return false; }

    var prelude_t: i64 = -1;
    // Block 0. Guards + Units + Strings + Symbols
    {
        var raw: u8[>..] = [];
        if !load_section(20, l0, raw) { return false; }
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
        if !load_section(20 + l0, l1, raw) { return false; }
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
        if !load_section(20 + l0 + l1, l2, raw) { return false; }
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
    // Release the already-consumed .rodata pages for Sections 0..2 before
    // allocating the heap arenas in Section 3 so they do not overlap in VmHWM.
    ks_prelude_release(0, 20 + l0 + l1 + l2);

    es.prelude = prelude_t;
    es.quiet_tmpls = es.tmpls.len;

    // Block 3. Post-GC Heap Snapshot
    {
        var raw: u8[>..] = [];
        if !load_section(20 + l0 + l1 + l2, l3, raw) { return false; }
        ks_prelude_release(0, bsz);
        let src = raw[..];
        var r = Reader {};
        let n_objs = dec_u32(src, r);
        let n_props = dec_u32(src, r);
        let n_acc = dec_u32(src, r);
        let n_els = dec_u32(src, r);
        let n_envs = dec_u32(src, r);
        let n_envv = dec_u32(src, r);
        let pmap_ents = dec_u32(src, r);
        let map_ents = dec_u32(src, r);
        let gc_free = dec_sv(src, r);
        let dom_watch = dec_sv(src, r);
        let dom_doc = dec_sv(src, r);
        let hooks = dec_sv(src, r);
        let alone = dec_sv(src, r);
        let doc_wrap = dec_sv(src, r);
        let origin_prop = dec_sv(src, r);
        if r.bad || n_objs < base.objects || n_acc < 1 { return false; }

        es.pmap_slots.clear();
        es.pmap_count = 0;
        pmap_base_init(es, pmap_ents);
        var mcap: i64 = 16;
        while mcap < map_ents { mcap *= 2; }
        es.map_buckets.resize(mcap, -1);
        es.objs.resize(n_objs, Obj {});
        es.props.resize(n_props, Prop { key: 0, v: PV_UNDEF });
        es.accessors.resize(n_acc, Accessor {});
        es.accessors[0] = Accessor {};
        es.els.resize(n_els, PV_UNDEF);
        es.envs.resize(n_envs, Env { parent: -1, start: 0, len: 0 });
        es.env_vals.resize(n_envv, PV_UNDEF);

        var p_cur: i64 = 0;
        var a_cur: i64 = 1;
        var el_cur: i64 = 0;
        var prev_fn_a: i64 = 0;
        var prev_fn_b: i64 = 0;
        for id in n_objs {
            if r.pos >= src.len { return false; }
            let tag = src[r.pos] as i64;
            r.pos += 1;
            if tag == 255 {
                let next_free = dec_sv(src, r);
                es.objs[id] = Obj { cls: -1, a: next_free };
                continue;
            }
            if tag >= 240 && tag <= 247 {
                // Fast compact OC_FUNC
                let oa = prev_fn_a + dec_sv(src, r);
                let ob = prev_fn_b + dec_sv(src, r);
                prev_fn_a = oa;
                prev_fn_b = ob;
                let pv = if (tag & 2) != 0 { dec_u64(src, r) } else { PV_UNDEF };
                var first: i64 = -1; var last: i64 = -1; var cnt: i64 = 0;
                if (tag & 1) != 0 {
                    if !decode_props(es, src, r, id, false, n_props, n_acc, p_cur, a_cur, first, last, cnt) { return false; }
                }
                es.objs[id] = Obj {
                    proto: P_FUNCTION as i32, cls: OC_FUNC as i8,
                    extensible: true, callable: true, ctor: (tag & 4) != 0, indexed: false,
                    first: first as i32, last: last as i32, count: cnt as i32,
                    el_start: 0, shape: -1, el_len: 0, el_cap: 0,
                    a: oa, b: ob, c: -1, d: -1, pv: pv,
                };
                continue;
            }
            if tag >= 232 && tag <= 235 {
                // Fast compact OC_PLAIN
                let proto = dec_sv(src, r);
                let indexed = (tag & 2) != 0;
                var first: i64 = -1; var last: i64 = -1; var cnt: i64 = 0;
                if (tag & 1) != 0 {
                    if !decode_props(es, src, r, id, indexed, n_props, n_acc, p_cur, a_cur, first, last, cnt) { return false; }
                }
                es.objs[id] = Obj {
                    proto: proto as i32, cls: OC_PLAIN as i8,
                    extensible: true, callable: false, ctor: false, indexed: false,
                    first: first as i32, last: last as i32, count: cnt as i32,
                    el_start: 0, shape: if indexed { -2 } else { -1 }, el_len: 0, el_cap: 0,
                    a: -1, b: -1, c: -1, d: -1, pv: PV_UNDEF,
                };
                continue;
            }
            if r.pos >= src.len { return false; }
            let fl = src[r.pos] as i64;
            r.pos += 1;
            let proto = dec_sv(src, r);
            var oa: i64 = -1; var ob: i64 = -1; var oc: i64 = -1; var od: i64 = -1;
            if (fl & 128) != 0 {
                if tag == OC_REGEXP {
                    oa = dec_sv(src, r);
                    ob = dec_sv(src, r);
                    oc = re_compile(es, oa, ob);
                    if oc < 0 { return false; }
                } else if gc_is_collection(tag) {
                    let tab = map_new_tab(es);
                    let n_ent = dec_uv(src, r);
                    for _ in n_ent {
                        let mk = dec_u64(src, r);
                        let mv = dec_u64(src, r);
                        map_put(es, tab, val_unpack(mk), val_unpack(mv));
                    }
                    oa = tab;
                } else {
                    oa = dec_sv(src, r);
                    ob = dec_sv(src, r);
                    oc = dec_sv(src, r);
                    od = dec_sv(src, r);
                }
            }
            let pv = if (fl & 16) != 0 { dec_u64(src, r) } else { PV_UNDEF };
            let indexed = (fl & 8) != 0;
            var first: i64 = -1;
            var last: i64 = -1;
            var cnt: i64 = 0;
            if (fl & 32) != 0 {
                if !decode_props(es, src, r, id, indexed, n_props, n_acc, p_cur, a_cur, first, last, cnt) { return false; }
            }
            var el_start: i64 = 0;
            var el_len: i64 = 0;
            if (fl & 64) != 0 {
                el_len = dec_uv(src, r);
                if el_cur + el_len > n_els { return false; }
                el_start = el_cur;
                for j in el_len { es.els[el_cur + j] = dec_u64(src, r); }
                el_cur += el_len;
            }
            es.objs[id] = Obj {
                proto: proto as i32, cls: tag as i8,
                extensible: (fl & 1) != 0, callable: (fl & 2) != 0, ctor: (fl & 4) != 0, indexed: false,
                first: first as i32, last: last as i32, count: cnt as i32,
                el_start: el_start as u32, shape: if indexed { -2 } else { -1 }, el_len: el_len as u32, el_cap: el_len as u32,
                a: oa, b: ob, c: oc, d: od, pv: pv,
            };
        }
        if p_cur != n_props || a_cur != n_acc || el_cur != n_els { return false; }

        var ev_cur: i64 = 0;
        for i in n_envs {
            let parent = dec_sv(src, r);
            let elen = dec_uv(src, r);
            if ev_cur + elen > n_envv { return false; }
            es.envs[i] = Env { parent: parent as i32, start: ev_cur as i32, len: elen as i32 };
            for j in elen { es.env_vals[ev_cur + j] = dec_u64(src, r); }
            ev_cur += elen;
        }
        if ev_cur != n_envv { return false; }

        let n_bytes = dec_uv(src, r);
        if r.pos + n_bytes > src.len { return false; }
        es.bytes.append(src[r.pos..r.pos + n_bytes]);
        r.pos += n_bytes;

        let n_owned = dec_uv(src, r);
        es.protos.reserve(n_owned);
        for _ in n_owned {
            let key = dec_sv(src, r);
            let obj = dec_uv(src, r);
            es.gc_owned.push(RealmRoot { realm: 0, key: key, obj: obj });
            es.protos.insert(key, obj);
        }
        let n_css = dec_uv(src, r);
        es.css_known.reserve(n_css);
        for _ in n_css { es.css_known.insert(dec_uv(src, r), 1); }
        for i in es.realms[0].w_hooks.len { es.realms[0].w_hooks[i] = dec_sv(src, r); }
        for i in es.realms[0].iter_protos.len { es.realms[0].iter_protos[i] = dec_sv(src, r); }
        if r.bad || r.pos != src.len { return false; }

        es.gc_free = gc_free;
        es.dom_watch = dom_watch;
        es.dom_document = dom_doc;
        es.realms[0].hooks = hooks;
        es.realms[0].alone = alone;
        es.nodes[0].wrap = doc_wrap as i32;
        if origin_prop >= 0 && origin_prop < es.props.len {
            es.props[origin_prop].v = val_pack_num(floor((time_ns() as f64) / 1000000.0));
        }
        es.proto_ver += 1;
        es.proto_bits.clear();
        pin_scripts(es);
        es.gc_floor = base.objects;
        es.gc_base_objs = es.objs.len;
        es.recent_text.clear();
        gc_budget(es);
    }
    return true;
}

// Always prefer an edited source, including a locally repacked one.
fn use_snapshot(dir: const u8[:], source: const u8[:], found: bool) -> bool {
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
    path.append("/web.seal");
    var seal: u8[>..] = [];
    return read_file(path[..], seal) && seal[..] == keys[32..];
}
