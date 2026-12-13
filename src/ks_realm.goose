// Record the live part of the unstarted document's Web API setup once.
// Every replay creates new JS objects, environments and property records.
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
const SEED_LINKS: i64 = 4;
fn seed_links(es: Es&, r: i64) -> bool {
    let h = es.realms[es.realms[r].parent].hooks;
    let stores = seed_link(es, h, "stores");
    es.seed_refs.clear();
    es.seed_refs.push(h);
    es.seed_refs.push(seed_link(es, h, "blobs"));
    es.seed_refs.push(seed_link(es, stores, "localStorage"));
    es.seed_refs.push(seed_link(es, stores, "sessionStorage"));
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
fn seed_val(es: Es&, v: Val) -> Val {
    if v.k == VK_OBJ { return v_obj(seed_id(es, v.r)); }
    if v.k == VK_STR && es.strs[v.r].managed { return v_str(intern(es, v.r)); }
    return v;
}
fn seed_reject(es: Es&) {
    es.seed_valid = false;
    es.seed_objs.clear(); es.seed_props.clear(); es.seed_vals.clear(); es.seed_envs.clear();
    es.seed_index.clear(); es.seed_entries.clear(); es.seed_protos.clear(); es.seed_pins.clear(); es.seed_refs.clear();
}
// This is a local graph walk. It neither moves nor releases any active
// storage. Already existing objects are stops, including the parent.
fn seed_record(es: Es&, r: i64, base: i64, env: i64, pins: i64) {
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
    es.gc_strings.clear();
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
    es.gc_index[g] = SEED_LINKS;
    var n = SEED_LINKS + 1;
    for id in base..es.objs.len {
        if es.gc_live[id] { es.gc_index[id] = n; n += 1; }
    }
    es.seed_hooks = seed_id(es, realm.hooks);
    for i in 7 { es.seed_iter[i] = seed_id(es, realm.iter_protos[i]); }
    for i in 4 { es.seed_w_hooks[i] = seed_id(es, realm.w_hooks[i]); }
    for i in env..es.envs.len {
        if es.gc_env[i] < 0 { continue; }
        var e = es.envs[i];
        if e.parent <= -2 || (e.parent >= 0 && e.parent < env) { seed_reject(es); return; }
        if e.parent >= 0 { e.parent = es.gc_env[e.parent] as i32; }
        es.gc_env[i] = es.seed_envs.len;
        let start = e.start;
        e.start = es.seed_vals.len as i32;
        for j in e.len { es.seed_vals.push(seed_val(es, val_unpack(es.env_vals[start + j]))); }
        es.seed_envs.push(e);
    }
    for j in (base - 1)..es.objs.len {
        let id = if j < base { g } else { j };
        if !es.gc_live[id] { continue; }
        var o = es.objs[id];
        if o.el_len > o.el_cap { seed_reject(es); return; }
        o.proto = seed_id(es, o.proto) as i32;
        if o.cls == OC_FUNC {
            if fn_world(o.pv) != r * 2 || !is_prelude(es, o.a) || (o.b >= 0 && o.b < env) { seed_reject(es); return; }
            if o.b >= 0 { o.b = es.gc_env[o.b]; }
            o.c = seed_id(es, o.c); o.d = seed_id(es, o.d);
        } else if o.cls == OC_NATIVE {
            if o.a != 718 { seed_reject(es); return; }
        } else if o.cls == OC_NODE {
            if o.a != realm.doc { seed_reject(es); return; }
        } else if o.cls == OC_PROXY {
            o.a = seed_id(es, o.a); o.b = seed_id(es, o.b);
        } else if gc_is_collection(o.cls) {
            let tab = o.a;
            o.a = es.seed_entries.len;
            if tab >= 0 {
                var k = es.maptabs[tab].first;
                while k >= 0 {
                    let pair = es.mapents[k];
                    if pair.live { es.seed_entries.push(SeedEntry { key: seed_val(es, val_unpack(pair.key)), v: seed_val(es, val_unpack(pair.v)) }); }
                    k = pair.next;
                }
            }
            o.b = es.seed_entries.len;
        } else if o.cls == OC_PLAIN || o.cls == OC_ARRAY {
            o.pv = val_pack(seed_val(es, val_unpack(o.pv)));
            if o.a >= 0 || o.b >= 0 || o.c >= 0 || o.d >= 0 { seed_reject(es); return; }
        } else if o.cls != OC_REGEXP { seed_reject(es); return; }
        let start = o.el_start;
        o.el_start = es.seed_vals.len as u32;
        o.el_cap = o.el_len;
        for i in o.el_len { es.seed_vals.push(seed_val(es, val_unpack(es.els[start + i]))); }
        var p = o.first;
        o.first = es.seed_props.len as i32;
        if o.indexed {
            o.shape = o.first;
            o.indexed = false;
        }
        while p >= 0 {
            let item = es.props[p];
            if o.shape >= 0 { es.seed_index.insert(pkey(o.shape, item.key), (es.seed_props.len - o.first) as i32); }
            let pair = es.accessors[prop_access(item)];
            let sv = if (item.flags & PF_ACCESSOR) != 0 { v_undef() } else { seed_val(es, val_unpack(item.v)) };
            es.seed_props.push(SeedProp { key: item.key, v: sv, flags: item.flags,
                getter: seed_id(es, pair.getter) as i32, setter: seed_id(es, pair.setter) as i32 });
            p = item.next;
        }
        es.seed_objs.push(o);
    }
    for i in pins..es.gc_owned.len {
        let pin = es.gc_owned[i];
        if pin.realm != r || pin.cdp { seed_reject(es); return; }
        es.seed_protos.push(RealmRoot { realm: 0, key: pin.key - (r << 40), obj: seed_id(es, pin.obj) });
    }
    if !es.seed_valid { seed_reject(es); }
}
fn seed_resolve(es: const Es&, ref: i64) -> i64 {
    if ref < -1 { return es.seed_refs[-2 - ref]; }
    return ref;
}
fn seed_value(es: const Es&, v: Val) -> Val {
    if v.k == VK_OBJ { return v_obj(seed_resolve(es, v.r)); }
    return v;
}
fn seed_restore(es: Es&, r: i64) -> bool {
    if !seed_links(es, r) { return false; }
    let realm = es.realms[r];
    let before = gc_slots(es);
    // Allocate all identities before resolving cyclic references. Keep
    // the existing window identity if this is a navigation.
    es.seed_refs.push(realm.global);
    for i in 1..es.seed_objs.len { es.seed_refs.push(obj_new(es, -1, OC_PLAIN)); }
    let base = es.envs.len;
    for i in es.seed_envs.len {
        var e = es.seed_envs[i];
        if e.parent >= 0 { e.parent = (e.parent + base) as i32; }
        let start = e.start;
        e.start = es.env_vals.len as i32;
        for j in e.len { es.env_vals.push(val_pack(seed_value(es, es.seed_vals[start + j]))); }
        es.envs.push(e);
    }
    for j in es.seed_objs.len {
        let id = es.seed_refs[SEED_LINKS + j];
        var o = es.seed_objs[j];
        o.proto = seed_resolve(es, o.proto) as i32;
        if o.cls == OC_FUNC {
            if o.b >= 0 { o.b += base; }
            o.c = seed_resolve(es, o.c); o.d = seed_resolve(es, o.d);
            o.pv = fn_pv(r * 2, fn_mat(o.pv), fn_pending(o.pv));
        } else if o.cls == OC_NATIVE {
            o.pv = pv_tag(1, (r * 2) as i32);
        } else if o.cls == OC_NODE {
            o.a = realm.doc; es.nodes[realm.doc].wrap = id as i32;
        } else if o.cls == OC_PROXY {
            o.a = seed_resolve(es, o.a); o.b = seed_resolve(es, o.b);
        } else if gc_is_collection(o.cls) {
            let tab = map_new_tab(es);
            for k in o.a..o.b {
                let item = es.seed_entries[k];
                map_put(es, tab, seed_value(es, item.key), seed_value(es, item.v));
            }
            o.a = tab; o.b = -1;
        } else if o.cls == OC_PLAIN || o.cls == OC_ARRAY {
            o.pv = val_pack(seed_value(es, val_unpack(o.pv)));
        }
        let start = o.el_start;
        o.el_start = es.els.len as u32;
        for i in o.el_len { es.els.push(val_pack(seed_value(es, es.seed_vals[start + i]))); }
        let first = o.first;
        o.first = -1; o.last = -1;
        if o.count > 0 {
            o.first = es.props.len as i32;
            o.last = o.first + o.count - 1;
            for i in o.count {
                let p = es.seed_props[first + i];
                let pos = es.props.len as i32;
                var v = val_pack(seed_value(es, p.v));
                if (p.flags & PF_ACCESSOR) != 0 {
                    let access = es.accessors.len as i32;
                    es.accessors.push(Accessor { getter: seed_resolve(es, p.getter) as i32, setter: seed_resolve(es, p.setter) as i32 });
                    v = pv_tag(VK_UNDEF, access);
                }
                es.props.push(Prop { key: p.key as i32, v: v, flags: p.flags as u8,
                    next: if pos == o.last { -1 } else { pos + 1 } });
            }
        }
        es.objs[id] = o;
    }
    for pin in es.seed_protos {
        let key = pin.key + (r << 40);
        let obj = seed_resolve(es, pin.obj);
        es.gc_owned.push(RealmRoot { realm: r, key: key, obj: obj });
        if es.protos.contains(key) { es.protos.update(key, obj) { it = obj; }; } else { es.protos.insert(key, obj); }
        proto_cache_gen += 1;
    }
    es.realms[r].hooks = seed_resolve(es, es.seed_hooks);
    for i in 7 { es.realms[r].iter_protos[i] = seed_resolve(es, es.seed_iter[i]); }
    for i in 4 { es.realms[r].w_hooks[i] = seed_resolve(es, es.seed_w_hooks[i]); }
    // These records were traced when the image was built. The new
    // window still owns them all, so exclude the initial copy from
    // allocation pressure. realm_end accounts for retired frames.
    es.gc_next += gc_slots(es) - before;
    return true;
}
