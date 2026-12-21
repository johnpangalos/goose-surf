// Save web.js or host.js with its initial objects after collection.
// Only this executable's read-only data can supply the snapshot. Its four
// blocks hold strings, templates, instructions and heap records. Addresses
// are arena offsets. Process-specific state is created at startup.
import es_gc;
import es_regex;
import es_run;
import ks_snapshot;

fn valid_heap_class(cls: i64) -> bool {
    return cls == -1 || cls == OC_PLAIN || cls == OC_ARRAY || cls == OC_FUNC || cls == OC_NATIVE ||
        cls == OC_BOUND || cls == OC_ERROR || cls == OC_BOOLEAN || cls == OC_NUMBER ||
        cls == OC_STRING || cls == OC_SYMBOL || cls == OC_DATE || cls == OC_ARGUMENTS ||
        cls == OC_ITER || cls == OC_REGEXP || cls == OC_HOST || cls == OC_PROXY ||
        cls == OC_BUFFER || cls == OC_NODE || gc_is_collection(cls);
}

// Most saved bindings point to an object or a string. Store the kind
// beside the descriptor flags and give the arena index a variable width.
// The escape also preserves every bit of doubles, including negative zero.
fn saved_kind(v: u64) -> i64 {
    let k = pv_k(v);
    if k <= VK_OBJ && k != VK_NUM && pv_r(v) >= 0 { return k; }
    return VK_NUM;
}

fn encode_props(es: const Es&, o: const Obj&, origin_old: i64, out: u8[>..]&) {
    enc_uv(out, o.count);
    var p = o.first;
    while p >= 0 {
        let pr = es.props[p];
        enc_sv(out, pr.key);
        if (pr.flags & PF_ACCESSOR) != 0 {
            out.push(pr.flags as! u8);
            let pair = es.accessors[prop_access(pr)];
            enc_sv(out, pair.getter);
            enc_sv(out, pair.setter);
        } else {
            let v = if p == origin_old { 0 as u64 } else { pr.v };
            let kind = saved_kind(v);
            out.push(((kind << 4) | pr.flags) as! u8);
            if kind == VK_NUM { enc_u64(out, v); }
            else { enc_uv(out, pv_r(v)); }
        }
        p = pr.next;
    }
}

fn prelude_encode_heap(es: Es&, base: PreludeBase, sec3: u8[>..]&) -> bool {
    // Strict invariant checks on post-GC realm-0 state before emitting snapshot.
    if es.timers.len != 0 || es.page_tasks.len != 0 || es.jobs.len != 0 || es.promises.len != 0 || es.susp.len != 0 { return prelude_error("async state"); }
    if es.gc_templates.len != 0 || es.global_lex_env != -1 || es.leaves.len != 0 { return prelude_error("gc_templates/lex/leaves"); }
    if es.nodes.len != (if es.gc_host { 0 } else { 1 }) || es.attrs.len != 0 || es.decls.len != 0 || es.rules.len != 0 || es.sheets.len != 0 { return prelude_error("dom/css"); }
    if es.css_regs.len != 0 || es.web_fonts.len != 0 || es.faces.len != 0 || es.imgs.len != 0 { return prelude_error("fonts/imgs"); }
    if es.w_mods.len != 0 || es.w_insts.len != 0 || es.handles.len != 0 || es.realms.len != 1 || es.slots.len != 1 { return prelude_error("wasm/realms"); }
    if es.rooms.len != 0 || es.gc_candidates.len != 0 || es.gc_text_free.len != 0 { return prelude_error("gc_text"); }
    if !es.gc_host {
        let nd = es.nodes[0];
        if nd.first != -1 || nd.last != -1 || nd.attr != -1 || nd.parent != -1 || nd.data != -1 || nd.ext != -1 || nd.state != 0 { return prelude_error("doc node"); }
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
    var origin_old: i64 = -1;
    if hooks_id >= 0 {
        let origin_key = atom(es, "origin");
        origin_old = own_prop(es, hooks_id, origin_key);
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
    enc_sv(sec3, es.dom_doc_getter as i64);
    enc_sv(sec3, es.realms[0].hooks);
    enc_sv(sec3, es.realms[0].alone);
    enc_sv(sec3, if es.gc_host { -1 } else { es.nodes[0].wrap as i64 });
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
        for j in e.len {
            let v = es.env_vals[e.start + j];
            let kind = saved_kind(v);
            if kind == VK_NUM { sec3.push(VK_NUM as u8); enc_u64(sec3, v); }
            else { enc_uv(sec3, ((pv_r(v) as i64) << 3) | kind); }
        }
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
    return true;
}

// Append the pre-recorded embedded-frame seed so the first iframe avoids
// re-executing web.js at runtime. Any extra units/strings/symbols created
// while initializing the temporary seed realm are encoded ahead of the seed.
fn prelude_append_seed(es: const Es&, prev_units: i64, prev_strs: i64, prev_syms: i64, sec3: u8[>..]&) -> bool {
    if !es.seed_valid || es.seed_objs.len == 0 || es.seed_doc_idx < 0 {
        sec3.push(0);
        return false;
    }
    sec3.push(1);
    let extra_u = es.units.len - prev_units;
    enc_uv(sec3, extra_u);
    for k in extra_u {
        let u = es.units[prev_units + k];
        sec3.push((u & 255) as! u8);
        sec3.push((u >> 8) as! u8);
    }
    let extra_s = es.strs.len - prev_strs;
    enc_uv(sec3, extra_s);
    for k in extra_s {
        let id = prev_strs + k;
        let s = es.strs[id];
        enc_uv(sec3, s.start);
        let amode: i64 = if s.atom == id { 1 } else if s.atom < 0 { 0 } else { 2 };
        enc_uv(sec3, (s.len << 2) | amode);
        if amode == 2 { enc_uv(sec3, s.atom); }
    }
    let extra_sym = es.syms.len - prev_syms;
    enc_uv(sec3, extra_sym);
    for k in extra_sym {
        let id = prev_syms + k;
        let desc = es.syms[id].desc;
        var hidden: i64 = 0;
        if desc >= 0 {
            let hit = es.hidden_syms.get(desc);
            if hit && hit == id { hidden = 1; }
        }
        enc_uv(sec3, ((desc + 1) << 3) | ((es.syms[id].private_kind as i64) << 1) | hidden);
    }
    enc_sv(sec3, es.seed_hooks);
    enc_sv(sec3, es.seed_doc_idx);
    for i in INTRINSICS { enc_sv(sec3, es.seed_intrinsics[i] as i64); }
    for i in 4 { enc_sv(sec3, es.seed_w_hooks[i]); }
    enc_u32(sec3, es.seed_objs.len);
    for o in es.seed_objs {
        sec3.push(o.cls as! u8);
        var fl: i64 = 0;
        if o.extensible { fl = fl | 1; }
        if o.immutable_proto { fl = fl | 2; }
        if o.callable { fl = fl | 4; }
        if o.ctor { fl = fl | 8; }
        if o.pv != PV_UNDEF { fl = fl | 16; }
        if o.a != -1 || o.b != -1 || o.c != -1 || o.d != -1 { fl = fl | 32; }
        if o.el_len > 0 || o.el_cap > 0 { fl = fl | 64; }
        if o.shape >= 0 { fl = fl | 128; }
        sec3.push(fl as! u8);
        enc_sv(sec3, o.proto as i64);
        enc_sv(sec3, o.first as i64);
        enc_sv(sec3, o.last as i64);
        enc_uv(sec3, o.count as i64);
        if (fl & 128) != 0 { enc_sv(sec3, o.shape as i64); }
        if (fl & 64) != 0 {
            enc_uv(sec3, o.el_start as i64);
            enc_uv(sec3, o.el_len as i64);
            enc_uv(sec3, o.el_cap as i64);
        }
        if (fl & 32) != 0 {
            enc_sv(sec3, o.a); enc_sv(sec3, o.b);
            if o.cls == OC_REGEXP { enc_sv(sec3, -1); enc_sv(sec3, -1); }
            else { enc_sv(sec3, o.c); enc_sv(sec3, o.d); }
        }
        if (fl & 16) != 0 { enc_u64(sec3, o.pv); }
    }
    var seed_origin_sp: i64 = -1;
    let sh_idx = -2 - SEED_LINKS - es.seed_hooks;
    if sh_idx >= 0 && sh_idx < es.seed_objs.len {
        let so = es.seed_objs[sh_idx];
        for j in (so.count as i64) {
            if str_eq_ascii(es, es.seed_props[(so.first as i64) + j].key as i64, "origin") {
                seed_origin_sp = (so.first as i64) + j;
                break;
            }
        }
    }
    enc_u32(sec3, es.seed_props.len);
    for sp, sp_i in es.seed_props {
        enc_sv(sec3, sp.key as i64);
        if (sp.flags & PF_ACCESSOR) != 0 {
            sec3.push(sp.flags);
            let g_id = ((sp.v & 0xFFFFFFFF) as! u32) as! i32;
            let s_id = (((sp.v >> 32) & 0xFFFFFFFF) as! u32) as! i32;
            enc_sv(sec3, g_id as i64);
            enc_sv(sec3, s_id as i64);
        } else {
            let spv = if sp_i == seed_origin_sp { 0 as u64 } else { sp.v };
            let kind = saved_kind(spv);
            sec3.push(((kind << 4) | (sp.flags as i64)) as! u8);
            if kind == VK_NUM { enc_u64(sec3, spv); }
            else { enc_sv(sec3, pv_r(spv) as i64); }
        }
    }
    enc_u32(sec3, es.seed_vals.len);
    for v in es.seed_vals {
        let kind = saved_kind(v);
        if kind == VK_NUM { sec3.push(VK_NUM as u8); enc_u64(sec3, v); }
        else { sec3.push(kind as u8); enc_sv(sec3, pv_r(v) as i64); }
    }
    enc_u32(sec3, es.seed_envs.len);
    for e in es.seed_envs {
        enc_sv(sec3, e.parent as i64);
        enc_uv(sec3, e.start as i64);
        enc_uv(sec3, e.len as i64);
    }
    enc_u32(sec3, es.seed_entries.len);
    for ent in es.seed_entries {
        enc_u64(sec3, ent.key);
        enc_u64(sec3, ent.v);
    }
    enc_uv(sec3, es.seed_pins.len);
    for pin in es.seed_pins { enc_sv(sec3, pin); }
    enc_uv(sec3, es.seed_proto_map.count);
    for s in es.seed_proto_map.slots {
        if s.tag != 0 {
            enc_sv(sec3, s.key);
            enc_sv(sec3, s.val);
        }
    }
    return true;
}

fn prelude_record(es: Es&, base: PreludeBase, web_bytes: const u8[:]) -> bool {
    var sec3: u8[>..] = [];
    if !prelude_encode_heap(es, base, sec3) { return false; }
    sec3.push(0);
    return record_program(es, base, es.prelude, web_bytes, sec3[..]);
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
        let tag = src[r.pos] as i64;
        let pflags = tag & 15;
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
            let kind = tag >> 4;
            if kind == VK_NUM { value = dec_u64(src, r); }
            else { value = pv_tag(kind as i32, dec_uv(src, r) as i32); }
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
    var program = Program {};
    let magic = if es.gc_host { HOST_MAGIC } else { PRELUDE_MAGIC };
    if es.nodes.len != (if es.gc_host { 0 } else { 1 }) || !load_program(es, base, magic, program) { return false; }
    es.prelude = program.entry;

    // Block 3. Post-GC Heap Snapshot
    {
        var raw: u8[>..] = [];
        if !load_section(program.heap, program.heap_len, raw) { return false; }
        ks_prelude_release(0, ks_prelude_size());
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
        let dom_doc_getter = dec_sv(src, r);
        let hooks = dec_sv(src, r);
        let alone = dec_sv(src, r);
        let doc_wrap = dec_sv(src, r);
        let origin_prop = dec_sv(src, r);
        if r.bad || n_objs < base.objects || n_acc < 1 { return false; }

        es.pmap_slots.clear();
        es.pmap_count = 0;
        pmap_base_init(es, pmap_ents);
        var mcap: i64 = 16;
        let mtarget = if !es.gc_host { max(8192, map_ents * 2) } else { map_ents };
        while mcap < mtarget { mcap *= 2; }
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
                    // The recorder already compiled and validated the expression.
                    // Defer recreating the program until a page first uses it.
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
            for j in elen {
                let v = dec_uv(src, r);
                let kind = (v & 7) as i32;
                es.env_vals[ev_cur + j] = if kind == VK_NUM { dec_u64(src, r) } else { pv_tag(kind, (v >> 3) as i32) };
            }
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
        if r.pos < src.len {
            let has_seed = src[r.pos];
            r.pos += 1;
            if has_seed == 1 {
                let extra_u = dec_uv(src, r);
                if r.bad || extra_u < 0 || r.pos + extra_u * 2 > src.len { return false; }
                let u_base = es.units.len;
                es.units.resize(u_base + extra_u, 0);
                for k in extra_u {
                    es.units[u_base + k] = binary::u16le(src, r.pos);
                    r.pos += 2;
                }
                let extra_s = dec_uv(src, r);
                if r.bad || extra_s < 0 { return false; }
                let s_base = es.strs.len;
                es.strs.resize(s_base + extra_s, Str { start: 0, len: 0 });
                for k in extra_s {
                    let id = s_base + k;
                    let start = dec_uv(src, r);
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
                }
                let extra_sym = dec_uv(src, r);
                if r.bad || extra_sym < 0 { return false; }
                let sym_base = es.syms.len;
                es.syms.resize(sym_base + extra_sym, Sym {});
                for k in extra_sym {
                    let id = sym_base + k;
                    let tag = dec_uv(src, r);
                    let hidden = (tag & 1) != 0;
                    let desc = (tag >> 3) - 1;
                    es.syms[id] = Sym { desc: desc, private_kind: ((tag >> 1) & 3) as! u8 };
                    if hidden && desc >= 0 { es.hidden_syms.insert(desc, id); }
                }
                es.seed_hooks = dec_sv(src, r);
                es.seed_doc_idx = dec_sv(src, r);
                for i in INTRINSICS { es.seed_intrinsics[i] = dec_sv(src, r) as i32; }
                for i in 4 { es.seed_w_hooks[i] = dec_sv(src, r); }
                let n_so = dec_u32(src, r);
                if r.bad || n_so <= 0 { return false; }
                es.seed_objs.resize(n_so, Obj {});
                for i in n_so {
                    if r.pos + 2 > src.len { return false; }
                    let cls = src[r.pos] as! i8;
                    let fl = src[r.pos + 1] as i64;
                    r.pos += 2;
                    let proto = dec_sv(src, r) as i32;
                    let first = dec_sv(src, r) as i32;
                    let last = dec_sv(src, r) as i32;
                    let count = dec_uv(src, r) as i32;
                    let shape = if (fl & 128) != 0 { dec_sv(src, r) as i32 } else { -1 };
                    var el_start: u32 = 0; var el_len: u32 = 0; var el_cap: u32 = 0;
                    if (fl & 64) != 0 {
                        el_start = dec_uv(src, r) as u32;
                        el_len = dec_uv(src, r) as u32;
                        el_cap = dec_uv(src, r) as u32;
                    }
                    var oa: i64 = -1; var ob: i64 = -1; var oc: i64 = -1; var od: i64 = -1;
                    if (fl & 32) != 0 {
                        oa = dec_sv(src, r); ob = dec_sv(src, r); oc = dec_sv(src, r); od = dec_sv(src, r);
                    }
                    let pv = if (fl & 16) != 0 { dec_u64(src, r) } else { PV_UNDEF };
                    es.seed_objs[i] = Obj {
                        proto: proto, cls: cls,
                        extensible: (fl & 1) != 0, immutable_proto: (fl & 2) != 0,
                        callable: (fl & 4) != 0, ctor: (fl & 8) != 0, indexed: false,
                        first: first, last: last, count: count,
                        el_start: el_start, shape: shape, el_len: el_len, el_cap: el_cap,
                        seed_idx: -1, owner_realm: -1,
                        a: oa, b: ob, c: oc, d: od, pv: pv,
                    };
                }
                let n_sp = dec_u32(src, r);
                if r.bad || n_sp < 0 { return false; }
                es.seed_props.resize(n_sp, SeedProp { key: 0, v: PV_UNDEF, flags: 0 });
                for i in n_sp {
                    let key = dec_sv(src, r) as i32;
                    if r.pos >= src.len { return false; }
                    let tag = src[r.pos] as i64;
                    r.pos += 1;
                    let pflags = (tag & 15) as u8;
                    var sv: u64 = PV_UNDEF;
                    if (pflags & PF_ACCESSOR) != 0 {
                        let g_id = dec_sv(src, r) as i32;
                        let s_id = dec_sv(src, r) as i32;
                        sv = ((g_id as! u32) as u64) | (((s_id as! u32) as u64) << 32);
                    } else {
                        let kind = tag >> 4;
                        if kind == VK_NUM { sv = dec_u64(src, r); }
                        else { sv = pv_tag(kind as i32, dec_sv(src, r) as i32); }
                    }
                    es.seed_props[i] = SeedProp { key: key, v: sv, flags: pflags };
                }
                let n_sv = dec_u32(src, r);
                if r.bad || n_sv < 0 { return false; }
                es.seed_vals.resize(n_sv, PV_UNDEF);
                for i in n_sv {
                    if r.pos >= src.len { return false; }
                    let kind = src[r.pos] as i32;
                    r.pos += 1;
                    es.seed_vals[i] = if kind == VK_NUM { dec_u64(src, r) } else { pv_tag(kind, dec_sv(src, r) as i32) };
                }
                let n_se = dec_u32(src, r);
                if r.bad || n_se < 0 { return false; }
                es.seed_envs.resize(n_se, Env { parent: -1, start: 0, len: 0 });
                for i in n_se {
                    let parent = dec_sv(src, r) as i32;
                    let start = dec_uv(src, r) as i32;
                    let len = dec_uv(src, r) as i32;
                    es.seed_envs[i] = Env { parent: parent, start: start, len: len };
                }
                let n_sent = dec_u32(src, r);
                if r.bad || n_sent < 0 { return false; }
                es.seed_entries.resize(n_sent, SeedEntry { key: PV_UNDEF, v: PV_UNDEF });
                for i in n_sent {
                    let k = dec_u64(src, r);
                    let v = dec_u64(src, r);
                    es.seed_entries[i] = SeedEntry { key: k, v: v };
                }
                let n_spins = dec_uv(src, r);
                if r.bad || n_spins < 0 { return false; }
                es.seed_pins.resize(n_spins, -1);
                for i in n_spins { es.seed_pins[i] = dec_sv(src, r); }
                let n_spm = dec_uv(src, r);
                if r.bad || n_spm < 0 { return false; }
                es.seed_proto_map.reserve(n_spm);
                for _ in n_spm {
                    let k = dec_sv(src, r);
                    let v = dec_sv(src, r);
                    es.seed_proto_map.insert(k, v);
                }
                var idx_cnt: i64 = 0;
                for o in es.seed_objs { if o.shape >= 0 { idx_cnt += o.count as i64; } }
                es.seed_index.reserve(idx_cnt);
                for o in es.seed_objs {
                    if o.shape >= 0 {
                        for j in (o.count as i64) {
                            let sp = es.seed_props[(o.first as i64) + j];
                            es.seed_index.insert(pkey(o.shape as i64, sp.key as i64), j as i32);
                        }
                    }
                }
                es.seed_obj_dir_len = (es.seed_objs.len + SEED_CHUNK - 1) / SEED_CHUNK;
                es.seed_env_dir_len = (es.seed_envs.len + SEED_CHUNK - 1) / SEED_CHUNK;
                es.seed_valid = true;
                es.seed_tried = true;
                ensure_intrinsic_slots(es);
            }
        }
        if r.bad || r.pos != src.len { return false; }

        es.gc_free = if !es.gc_host { -1 } else { gc_free };
        es.dom_watch = dom_watch;
        es.dom_document = dom_doc;
        es.dom_doc_getter = dom_doc_getter as i32;
        es.realms[0].hooks = hooks;
        es.realms[0].alone = alone;
        if !es.gc_host { es.nodes[0].wrap = doc_wrap as i32; }
        if origin_prop >= 0 && origin_prop < es.props.len {
            es.props[origin_prop].v = val_pack_num(floor((time_ns() as f64) / 1000000.0));
        }
        es.proto_ver += 1;
        es.proto_bits.clear();
        pin_scripts(es);
        es.gc_floor = if es.gc_host { es.objs.len } else { base.objects };
        if !es.gc_host {
            es.gc_base_objs = es.objs.len;
            es.gc_base_props = es.props.len;
            es.gc_base_accessors = max(1, es.accessors.len);
            es.gc_base_els = es.els.len;
            es.gc_base_envs = es.envs.len;
            es.gc_base_env_vals = es.env_vals.len;
            es.gc_base_maptabs = es.maptabs.len;
            es.gc_base_mapents = es.mapents.len;
            es.map_rehashed = false;
        }
        es.recent_text.clear();
        gc_budget(es);
    }
    return true;
}
