// Record the live part of the unstarted document's Web API setup once.
// Each replay creates its own objects, environments and properties on demand.
// No frame document or window is itself retained by the image.
import es_gc;
import es_lib3;

fn seed_link(es: Es&, obj: i64, name: const u8[:]) -> i64 {
    if obj < 0 { return -1; }
    let p = own_prop(es, obj, atom(es, name));
    if p < 0 || pv_k(es.props[p].v) != VK_OBJ { return -1; }
    return pv_r(es.props[p].v);
}
// Only these references lead back to the embedding document. Resolve
// them for each instance, including children of frames and popups.
fn seed_links(es: Es&, r: i64) -> bool {
    let h = es.realms[es.realms[r].parent].hooks;
    let stores = seed_link(es, h, "stores");
    es.seed_refs.clear();
    es.seed_refs.push(h);
    es.seed_refs.push(seed_link(es, h, "blobs"));
    es.seed_refs.push(seed_link(es, stores, "localStorage"));
    es.seed_refs.push(seed_link(es, stores, "sessionStorage"));
    let tree = seed_link(es, h, "treeState");
    es.seed_refs.push(tree);
    es.seed_refs.push(seed_link(es, tree, "ranges"));
    es.seed_refs.push(seed_link(es, tree, "iterators"));
    let watches = seed_link(es, h, "watches");
    es.seed_refs.push(watches);
    es.seed_refs.push(seed_link(es, watches, "observers"));
    es.seed_refs.push(seed_link(es, watches, "pending"));
    es.seed_refs.push(seed_link(es, watches, "slots"));
    if es.seed_refs.len != SEED_LINKS { return false; }
    for id in es.seed_refs { if id < 0 { return false; } }
    return true;
}
// -1 is the absent reference. Smaller negatives are indices in the
// per-frame remap. A positive value names a shared language builtin.
fn seed_id(es: Es&, id: i64) -> i64 {
    if id < 0 { return -1; }
    let local = es.gc_index[id];
    if local >= 0 { return -2 - local; }
    if id >= es.gc_floor {
        let o = es.objs[id];
        // Polyfills installed on shared builtins (e.g. Math.f16round).
        if o.cls != OC_FUNC || fn_world(o.pv) != 0 || !is_prelude(es, o.a) {
            es.seed_valid = false;
        } else { es.seed_pins.push(id); }
    }
    return id;
}
fn seed_pack_pv(es: Es&, u: u64) -> u64 {
    let k = pv_k(u);
    if k == VK_OBJ { return pv_tag(VK_OBJ, seed_id(es, pv_r(u)) as i32); }
    if k == VK_STR {
        let s: i64 = pv_r(u);
        if es.strs[s].managed { return pv_tag(VK_STR, intern(es, s) as i32); }
    }
    return u;
}
fn seed_reject(es: Es&) {
    es.seed_valid = false;
    es.seed_doc_idx = -1;
    es.seed_obj_dir_len = 0;
    es.seed_env_dir_len = 0;
    es.seed_objs.clear(); es.seed_props.clear(); es.seed_vals.clear(); es.seed_envs.clear();
    es.seed_index.clear(); es.seed_proto_map.clear(); es.seed_entries.clear();
    es.seed_pins.clear(); es.seed_refs.clear();
}
// This is a local graph walk. It neither moves nor releases any active
// storage. Already existing objects are stops, including the parent.
fn seed_record(es: Es&, r: i64, base: i64, env: i64, pins: i64) {
    jit_flush_spares(es);
    let realm = es.realms[r];
    let g = realm.global;
    // A different prelude may initialize asynchronous state. Let it run
    // normally instead of following suspended stacks from an active call.
    for i in base..es.objs.len {
        let o = es.objs[i];
        if o.cls == OC_GENERATOR || o.cls == OC_PROMISE || gc_reply(o) { return; }
    }
    es.gc_live.clear();
    es.gc_live.resize(base, true); es.gc_live.resize(es.objs.len, false);
    es.gc_live[g] = false;
    es.gc_env.clear(); es.gc_env.resize(env, 0); es.gc_env.resize(es.envs.len, -1);
    es.gc_nodes.clear(); es.gc_nodes.resize(es.nodes.len, false);
    es.gc_tables.clear(); es.gc_tables.resize(es.maptabs.len, -1);
    es.gc_strings.clear(); es.gc_str_min = 1; es.gc_str_max = 0;
    gc_realm(es, realm);
    for i in pins..es.gc_owned.len { gc_mark(es, es.gc_owned[i].obj); }
    gc_drain(es);
    if !seed_links(es, r) { seed_reject(es); return; }
    es.gc_index.clear(); es.gc_index.resize(es.objs.len, -1);
    for i in SEED_LINKS {
        let id = es.seed_refs[i];
        es.gc_index[id] = i;
    }
    es.seed_valid = true;
    es.seed_doc_idx = -1;
    es.gc_index[g] = SEED_LINKS;
    var n = SEED_LINKS + 1;
    for id in base..es.objs.len {
        if es.gc_live[id] { es.gc_index[id] = n; n += 1; }
    }
    es.seed_hooks = seed_id(es, realm.hooks);
    for i in INTRINSICS { es.seed_intrinsics[i] = seed_id(es, realm.intrinsics[i]) as i32; }
    for i in 4 { es.seed_w_hooks[i] = seed_id(es, realm.w_hooks[i]); }
    for i in env..es.envs.len {
        if es.gc_env[i] < 0 { continue; }
        var e = es.envs[i];
        if e.parent <= -2 || (e.parent >= 0 && e.parent < env) { seed_reject(es); return; }
        if e.parent >= 0 { e.parent = es.gc_env[e.parent] as i32; }
        es.gc_env[i] = es.seed_envs.len;
        let start = e.start;
        e.start = es.seed_vals.len as i32;
        for j in e.len { es.seed_vals.push(seed_pack_pv(es, es.env_vals[start + j])); }
        es.seed_envs.push(e);
    }
    for j in (base - 1)..es.objs.len {
        let id = if j < base { g } else { j };
        if !es.gc_live[id] { continue; }
        var o = es.objs[id];
        if o.el_len > o.el_cap { seed_reject(es); return; }
        o.proto = seed_id(es, o.proto) as i32;
        if o.cls == OC_FUNC {
            if fn_world(o.pv) != world_make(r, 0) || !is_prelude(es, o.a) || (o.b >= 0 && o.b < env) { seed_reject(es); return; }
            if o.b >= 0 { o.b = es.gc_env[o.b]; }
            o.c = seed_id(es, o.c); o.d = seed_id(es, o.d);
        } else if o.cls == OC_NATIVE {
            if o.a != 718 && !child_builtin(o) { seed_reject(es); return; }
        } else if o.cls == OC_NODE {
            if o.a != realm.doc { seed_reject(es); return; }
            es.seed_doc_idx = es.seed_objs.len;
        } else if o.cls == OC_BOUND {
            // The bound receiver and arguments use the ordinary element
            // array. The callable target is a separate object reference.
            o.a = seed_id(es, o.a);
        } else if o.cls == OC_PROXY {
            o.a = seed_id(es, o.a); o.b = seed_id(es, o.b);
        } else if gc_is_collection(o.cls) {
            let tab = o.a;
            o.a = es.seed_entries.len;
            if tab >= 0 {
                var k = es.maptabs[tab].first;
                while k >= 0 {
                    let pair = es.mapents[k];
                    if pair.live { es.seed_entries.push(SeedEntry { key: seed_pack_pv(es, pair.key), v: seed_pack_pv(es, pair.v) }); }
                    k = pair.next;
                }
            }
            o.b = es.seed_entries.len;
        } else if o.cls == OC_PLAIN || o.cls == OC_ARRAY || o.cls == OC_NUMBER || o.cls == OC_BOOLEAN || o.cls == OC_STRING {
            o.pv = seed_pack_pv(es, o.pv);
            if o.a >= 0 || o.b >= 0 || o.c >= 0 || o.d >= 0 { seed_reject(es); return; }
        } else if o.cls != OC_REGEXP { seed_reject(es); return; }
        let start = o.el_start;
        o.el_start = es.seed_vals.len as u32;
        o.el_cap = o.el_len;
        for i in o.el_len { es.seed_vals.push(seed_pack_pv(es, es.els[start + i])); }
        var p = o.first;
        o.first = es.seed_props.len as i32;
        if o.indexed {
            o.shape = o.first;
            o.indexed = false;
        }
        while p >= 0 {
            let item = es.props[p];
            if o.shape >= 0 { es.seed_index.insert(pkey(o.shape, item.key), (es.seed_props.len - o.first) as i32); }
            var sv: u64 = PV_UNDEF;
            if (item.flags & PF_ACCESSOR) != 0 {
                let pair = es.accessors[prop_access(item)];
                let g_id = seed_id(es, pair.getter) as i32;
                let s_id = seed_id(es, pair.setter) as i32;
                sv = ((g_id as! u32) as u64) | (((s_id as! u32) as u64) << 32);
            } else {
                sv = seed_pack_pv(es, item.v);
            }
            es.seed_props.push(SeedProp { key: item.key, v: sv, flags: item.flags });
            p = item.next;
        }
        es.seed_objs.push(o);
    }
    for i in pins..es.gc_owned.len {
        let pin = es.gc_owned[i];
        if pin.realm != r || pin.cdp { seed_reject(es); return; }
        let rel_key = pin.key - (r << 40);
        let obj_ref = seed_id(es, pin.obj);
        if es.seed_proto_map.contains(rel_key) { es.seed_proto_map.update(rel_key, obj_ref) { it = obj_ref; }; }
        else { es.seed_proto_map.insert(rel_key, obj_ref); }
    }
    if !es.seed_valid || es.seed_doc_idx < 0 || es.seed_objs.len == 0 {
        seed_reject(es);
        return;
    }
    es.seed_obj_dir_len = (es.seed_objs.len + SEED_CHUNK - 1) / SEED_CHUNK;
    es.seed_env_dir_len = (es.seed_envs.len + SEED_CHUNK - 1) / SEED_CHUNK;
}
// Create a fresh per-realm lazy shell from the immutable seed image.
// Objects, properties, closure environments and DOM prototypes are
// materialized on first use with strict per-realm object identity.
fn seed_restore(es: Es&, r: i64) -> bool {
    ensure_intrinsic_slots(es);
    if !seed_links(es, r) { return false; }
    for i in SEED_LINKS { es.realms[r].seed_links[i] = es.seed_refs[i] as i32; }
    seed_map_alloc(es, r);
    let g = es.realms[r].global;
    seed_obj_set(es, r, 0, g);
    let so = es.seed_objs[0];
    var o = so;
    o.first = -1;
    o.last = -1;
    o.count = 0;
    o.shape = -1;
    o.indexed = false;
    o.el_start = 0;
    o.el_len = 0;
    o.el_cap = 0;
    o.pv = PV_UNDEF;
    o.seed_idx = if so.count > 0 { 0 } else { -1 };
    o.owner_realm = r as i32;
    es.objs[g] = o;
    for i in INTRINSICS {
        let local = seed_obj_for(es, r, es.seed_intrinsics[i]);
        es.realms[r].intrinsics[i] = local as i32;
    }
    let gproto = seed_obj_for(es, r, so.proto);
    es.objs[g].proto = gproto as i32;
    let gpv = seed_pv_for(es, r, so.pv);
    es.objs[g].pv = gpv;
    let _doc = seed_obj_for(es, r, -2 - SEED_LINKS - es.seed_doc_idx);
    let hooks = seed_obj_for(es, r, es.seed_hooks);
    es.realms[r].hooks = hooks;
    let origin_prop = own_prop(es, hooks, atom(es, "origin"));
    if origin_prop >= 0 {
        es.props[origin_prop].v = val_pack_num(floor((time_ns() as f64) / 1000000.0));
    }
    return true;
}
