// Built-ins part 3: Map/Set/WeakMap/WeakSet, Promise, Reflect/Proxy, Date, BigInt.
import es_vm;
import es_typed;

// ---------------------------------------------------------------------------
// Hash tables for Map/Set (map_key_hash_pv, map_slot, map_new_tab, map_rehash live in es_core)

fn map_find(es: Es&, tab: i64, key: Val) -> i64 {
    let nb = es.map_buckets.len;
    if nb == 0 { return -1; }
    let pk = val_pack(key);
    let slot = (map_slot(tab, map_key_hash_pv(es, pk)) & ((nb - 1) as u64)) as! i64;
    var e: i64 = es.map_buckets[slot];
    while e >= 0 {
        if es.mapents[e].live && es.mapents[e].tab == tab {
            let ek = es.mapents[e].key;
            if ek == pk || same_value_zero(es, val_unpack(ek), key) { return e; }
        }
        e = es.mapents[e].chain;
    }
    return -1;
}
fn map_put(es: Es&, tab: i64, key: Val, v: Val) {
    var k = key;
    if k.k == VK_NUM && k.n == 0.0 { k = v_num(0.0); }
    let pk = val_pack(k);
    let pv = val_pack(v);
    let h = map_slot(tab, map_key_hash_pv(es, pk));
    let nb = es.map_buckets.len;
    if nb > 0 {
        let slot0 = (h & ((nb - 1) as u64)) as! i64;
        var e: i64 = es.map_buckets[slot0];
        while e >= 0 {
            if es.mapents[e].live && es.mapents[e].tab == tab {
                let ek = es.mapents[e].key;
                if ek == pk || same_value_zero(es, val_unpack(ek), k) {
                    es.mapents[e].v = pv;
                    return;
                }
            }
            e = es.mapents[e].chain;
        }
        if es.map_live >= nb { map_rehash(es, nb * 2); }
    } else {
        es.map_buckets.resize(64, -1);
    }
    let slot = (h & ((es.map_buckets.len - 1) as u64)) as! i64;
    var id: i64 = 0;
    let chain = es.map_buckets[slot];
    if es.jit_live_mapents >= 0 && es.jit_live_mapents < es.mapents.len {
        id = es.jit_live_mapents;
        es.jit_live_mapents = id + 1;
        es.mapents[id] = MapEnt { key: pk, v: pv, tab: tab as i32, chain: chain };
    } else {
        if es.jit_live_mapents >= 0 { es.jit_live_mapents = -1; }
        id = es.mapents.len;
        es.mapents.push(MapEnt { key: pk, v: pv, tab: tab as i32, chain: chain });
    }
    es.map_buckets[slot] = id as i32;
    es.map_live += 1;
    let last = es.maptabs[tab].last;
    if last >= 0 { es.mapents[last].next = id as i32; }
    if es.maptabs[tab].first < 0 { es.maptabs[tab].first = id as i32; }
    es.maptabs[tab].last = id as i32;
    es.maptabs[tab].size += 1;
}
// Deletion must preserve the insertion-order link for suspended iterators.
// The bucket chain, in contrast, must not keep accumulating dead matches.
fn map_erase(es: Es&, tab: i64, e: i64) {
    let slot = (map_slot(tab, map_key_hash_pv(es, es.mapents[e].key)) & ((es.map_buckets.len - 1) as u64)) as! i64;
    var prev: i64 = es.map_buckets[slot];
    if prev == e { es.map_buckets[slot] = es.mapents[e].chain; }
    else {
        while es.mapents[prev].chain != e { prev = es.mapents[prev].chain; }
        es.mapents[prev].chain = es.mapents[e].chain;
    }
    es.mapents[e].live = false;
    es.mapents[e].key = PV_UNDEF;
    es.mapents[e].v = PV_UNDEF;
    es.maptabs[tab].size -= 1;
    if es.maptabs[tab].size == 0 { es.maptabs[tab].first = -1; }
    es.map_live -= 1;
}
fn map_remove(es: Es&, tab: i64, key: Val) -> bool {
    let e = map_find(es, tab, key);
    if e < 0 { return false; }
    map_erase(es, tab, e);
    return true;
}
fn map_clear(es: Es&, tab: i64) {
    var e: i64 = es.maptabs[tab].first;
    while e >= 0 {
        if es.mapents[e].live { map_erase(es, tab, e); }
        e = es.mapents[e].next;
    }
}

fn init_collections(es: Es&) {
    let cm = def_ctor(es, "Map", 800, 0, P_MAP);
    def_fn(es, P_MAP, "get", 801, 1);
    def_fn(es, P_MAP, "getOrInsert", 811, 2);
    def_fn(es, P_MAP, "getOrInsertComputed", 812, 2);
    def_fn(es, P_MAP, "set", 802, 2);
    def_fn(es, P_MAP, "has", 803, 1);
    def_fn(es, P_MAP, "delete", 804, 1);
    def_fn(es, P_MAP, "clear", 805, 0);
    def_getter(es, P_MAP, "size", 806);
    def_fn(es, P_MAP, "forEach", 807, 1);
    def_fn(es, P_MAP, "keys", 808, 0);
    def_fn(es, P_MAP, "values", 809, 0);
    let me = def_fn(es, P_MAP, "entries", 810, 0);
    put_prop(es, P_MAP, key_sym(SYM_ITERATOR), v_obj(me), PF_HIDDEN);
    put_prop(es, P_MAP, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Map")), PF_CONF);
    def_fn(es, cm, "groupBy", 860, 2);
    let sg = make_native(es, 870, "get [Symbol.species]", 0);
    put_accessor(es, cm, key_sym(SYM_SPECIES), sg, -1, PF_CONF);

    let cs = def_ctor(es, "Set", 820, 0, P_SET);
    def_fn(es, P_SET, "add", 821, 1);
    def_fn(es, P_SET, "has", 822, 1);
    def_fn(es, P_SET, "delete", 823, 1);
    def_fn(es, P_SET, "clear", 824, 0);
    def_getter(es, P_SET, "size", 825);
    def_fn(es, P_SET, "forEach", 826, 1);
    let sv = def_fn(es, P_SET, "values", 827, 0);
    put_prop(es, P_SET, atom(es, "keys"), v_obj(sv), PF_HIDDEN);
    put_prop(es, P_SET, key_sym(SYM_ITERATOR), v_obj(sv), PF_HIDDEN);
    def_fn(es, P_SET, "entries", 828, 0);
    put_prop(es, P_SET, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Set")), PF_CONF);
    def_fn(es, P_SET, "union", 829, 1);
    def_fn(es, P_SET, "intersection", 830, 1);
    def_fn(es, P_SET, "difference", 831, 1);
    def_fn(es, P_SET, "symmetricDifference", 832, 1);
    def_fn(es, P_SET, "isSubsetOf", 833, 1);
    def_fn(es, P_SET, "isSupersetOf", 834, 1);
    def_fn(es, P_SET, "isDisjointFrom", 835, 1);
    let species = make_native(es, 870, "get [Symbol.species]", 0);
    put_accessor(es, cs, key_sym(SYM_SPECIES), species, -1, PF_CONF);

    def_ctor(es, "WeakMap", 840, 0, P_WEAKMAP);
    def_fn(es, P_WEAKMAP, "get", 841, 1);
    def_fn(es, P_WEAKMAP, "getOrInsert", 845, 2);
    def_fn(es, P_WEAKMAP, "getOrInsertComputed", 846, 2);
    def_fn(es, P_WEAKMAP, "set", 842, 2);
    def_fn(es, P_WEAKMAP, "has", 843, 1);
    def_fn(es, P_WEAKMAP, "delete", 844, 1);
    put_prop(es, P_WEAKMAP, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "WeakMap")), PF_CONF);
    def_ctor(es, "WeakSet", 850, 0, P_WEAKSET);
    def_fn(es, P_WEAKSET, "add", 851, 1);
    def_fn(es, P_WEAKSET, "has", 852, 1);
    def_fn(es, P_WEAKSET, "delete", 853, 1);
    put_prop(es, P_WEAKSET, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "WeakSet")), PF_CONF);

    let pwr = obj_new(es, js_intrinsic(es, P_OBJECT), OC_PLAIN);
    P_WEAKREF = pwr;
    def_ctor(es, "WeakRef", 861, 1, pwr);
    def_fn(es, pwr, "deref", 862, 0);
    put_prop(es, pwr, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "WeakRef")), PF_CONF);
    let pfr = obj_new(es, js_intrinsic(es, P_OBJECT), OC_PLAIN);
    P_FINALIZATION = pfr;
    def_ctor(es, "FinalizationRegistry", 863, 1, pfr);
    def_fn(es, pfr, "register", 864, 2);
    def_fn(es, pfr, "unregister", 865, 1);
    put_prop(es, pfr, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "FinalizationRegistry")), PF_CONF);
}

recursive fn this_coll(es: Es&, this: Val, cls: i64, name: const u8[:]) -> i64, bool {
    if this.k == VK_OBJ && es.objs[this.r].cls == cls { return es.objs[this.r].a, true; }
    var b: u8[>..] = [];
    b.append("Method ");
    b.append(name);
    b.append(" called on incompatible receiver");
    throw_type(es, b[..]);
    return -1, false;
}

fn weak_target(es: const Es&, x: Val) -> bool {
    return x.k == VK_OBJ || x.k == VK_SYM && !es.syms[x.r].registered;
}
// Only holdings are strong. A cleared target is represented by undefined,
// which cannot be registered. Callers never observe the order of cells.
fn registry_remove(es: Es&, id: i64, pos: i64) {
    let o = es.objs[id];
    let last = (o.el_len as i64) - 3;
    if pos != last {
        for j in 3 { es.els[o.el_start + pos + j] = es.els[o.el_start + last + j]; }
    }
    es.objs[id].el_len = last as u32;
}
fn registry_schedule(es: Es&, id: i64) {
    let o = es.objs[id];
    if o.b == 1 || o.owner_realm < 0 || o.owner_realm >= es.realms.len || es.realms[o.owner_realm].gone { return; }
    es.objs[id].b = 1;
    es.page_tasks.push(PageTask { callback: id as i32, realm: o.owner_realm });
}
// Remove each cell before the callback. A callback can register, unregister,
// throw or allocate enough to move the element arena.
recursive fn registry_cleanup(es: Es&, id: i64) -> bool {
    es.objs[id].b = 0;
    var limit: i64 = es.objs[id].el_len;
    while limit > 0 {
        let o = es.objs[id];
        limit = min(limit, o.el_len as i64);
        if limit == 0 { break; }
        limit -= 3;
        if es.els[o.el_start + limit] != PV_UNDEF { continue; }
        let held = val_unpack(es.els[o.el_start + limit + 1]);
        registry_remove(es, id, limit);
        let result, ok = call1(es, val_unpack(o.pv), v_undef(), held);
        if !ok {
            if limit > 0 { registry_schedule(es, id); }
            return false;
        }
    }
    return true;
}
// IteratorClose on an abrupt completion keeps the original exception,
// including when the iterator's return getter itself throws.
recursive fn close_collection_iterator(es: Es&, it: Val) -> Val, bool {
    let error = es.exc;
    iter_close(es, it);
    es.exc = error;
    return v_undef(), false;
}
// Set operations observe the argument's size, has and keys in order, even
// if comparison by size alone determines the result. The receiver and the
// result always use their internal data, ignoring user overrides of add,
// has, the constructor, and the iterator.
recursive fn set_method(es: Es&, id: i64, this: Val, other: Val) -> Val, bool {
    let own, valid = this_coll(es, this, OC_SET, "Set method");
    if !valid { return v_undef(), false; }
    if other.k != VK_OBJ { return v_undef(), throw_type(es, "Expected a set-like object"); }
    let count, got = get(es, other, atom(es, "size"));
    if !got { return v_undef(), false; }
    let number, numeric = to_number(es, count);
    if !numeric { return v_undef(), false; }
    if number != number { return v_undef(), throw_type(es, "Invalid set size"); }
    let size = to_integer_f(number);
    if size < 0.0 { return v_undef(), throw_range(es, "Negative set size"); }
    let has, ok = get(es, other, atom(es, "has"));
    if !ok { return v_undef(), false; }
    if !is_callable(es, has) { return v_undef(), throw_type(es, "has is not callable"); }
    let keys, got_keys = get(es, other, atom(es, "keys"));
    if !got_keys { return v_undef(), false; }
    if !is_callable(es, keys) { return v_undef(), throw_type(es, "keys is not callable"); }
    let n = es.maptabs[own].size as f64;
    let union = id == 829;
    let intersection = id == 830;
    let difference = id == 831;
    let symmetric = id == 832;
    let subset = id == 833;
    let superset = id == 834;
    let disjoint = id == 835;
    if subset && n > size || superset && n < size { return v_bool(false), true; }
    var out: i64 = -1;
    var table: i64 = -1;
    if id <= 832 {
        out = obj_new(es, js_intrinsic(es, P_SET), OC_SET);
        table = map_new_tab(es);
        es.objs[out].a = table;
        if !intersection {
            var e = es.maptabs[own].first;
            while e >= 0 {
                let item = es.mapents[e];
                if item.live {
                    let k = val_unpack(item.key);
                    map_put(es, table, k, k);
                }
                e = item.next;
            }
        }
    }
    if subset || (intersection || difference || disjoint) && n <= size {
        // Difference visits a snapshot. The other operations visit the
        // live receiver and must observe keys appended by other.has().
        let source = if difference { table } else { own };
        var e = es.maptabs[source].first;
        while e >= 0 {
            let item = es.mapents[e];
            if item.live {
                let k = val_unpack(item.key);
                let found, called = call1(es, has, other, k);
                if !called { return v_undef(), false; }
                if truthy(es, found) {
                    if disjoint { return v_bool(false), true; }
                    if intersection { map_put(es, table, k, k); }
                    if difference { map_erase(es, table, e); }
                } else if subset { return v_bool(false), true; }
            }
            e = es.mapents[e].next;
        }
    } else {
        let it, next, started = iterator_from_method(es, other, keys);
        if !started { return v_undef(), false; }
        loop {
            let k, done, stepped = iter_step(es, it, next);
            if !stepped { return v_undef(), false; }
            if done { break; }
            if union { map_put(es, table, k, k); continue; }
            if difference { map_remove(es, table, k); continue; }
            let present = map_find(es, own, k) >= 0;
            if superset && !present || disjoint && present {
                let stop, got_stop = get(es, it, A_RETURN);
                if !got_stop { return v_undef(), false; }
                if !is_nullish(stop) {
                    let r, stopped = call0(es, stop, it);
                    if !stopped { return v_undef(), false; }
                    if r.k != VK_OBJ { return v_undef(), throw_type(es, "Iterator return result is not an object"); }
                }
                return v_bool(false), true;
            }
            if intersection && present { map_put(es, table, k, k); }
            if symmetric {
                if present { map_remove(es, table, k); }
                else { map_put(es, table, k, k); }
            }
        }
    }
    if out >= 0 { return v_obj(out), true; }
    return v_bool(true), true;
}
recursive fn native_collection(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    if id == 800 || id == 820 || id == 840 || id == 850 {
        if !construct {
            throw_type(es, "Constructor requires 'new'");
            return v_undef(), false;
        }
        var cls = OC_MAP;
        var proto = P_MAP;
        if id == 820 { cls = OC_SET; proto = P_SET; }
        if id == 840 { cls = OC_WEAKMAP; proto = P_WEAKMAP; }
        if id == 850 { cls = OC_WEAKSET; proto = P_WEAKSET; }
        let o, ok = ordinary_create_from(es, nt, proto, cls);
        if !ok { return v_undef(), false; }
        es.objs[o].a = map_new_tab(es);
        if is_nullish(a0) { return v_obj(o), true; }
        let tab = es.objs[o].a;
        // fast paths when adder is pristine
        var adder_name = A_SET;
        if id == 820 || id == 850 { adder_name = atom(es, "add"); }
        let adder, ok0 = get(es, v_obj(o), adder_name);
        if !ok0 { return v_undef(), false; }
        if !is_callable(es, adder) { return v_undef(), throw_type(es, "Collection adder is not callable"); }
        let adder_id = if id == 800 || id == 840 { id + 2 } else { id + 1 };
        let pristine = es.objs[adder.r].cls == OC_NATIVE && es.objs[adder.r].a == adder_id;
        let it, nx, ok2 = get_iterator(es, a0);
        if !ok2 { return v_undef(), false; }
        loop {
            let e, done, ok3 = iter_step(es, it, nx);
            if !ok3 { return v_undef(), false; }
            if done { break; }
            if id == 820 || id == 850 {
                if pristine {
                    if id == 850 && !weak_target(es, e) { iter_close(es, it); throw_type(es, "Invalid value used in weak set"); return v_undef(), false; }
                    map_put(es, tab, e, e);
                } else {
                    let r, ok4 = call1(es, adder, v_obj(o), e);
                    if !ok4 { return close_collection_iterator(es, it); }
                }
            } else {
                if e.k != VK_OBJ { iter_close(es, it); throw_type(es, "Iterator value is not an entry object"); return v_undef(), false; }
                let k, ok5 = get_index(es, e, 0.0);
                if !ok5 { return close_collection_iterator(es, it); }
                let v, ok6 = get_index(es, e, 1.0);
                if !ok6 { return close_collection_iterator(es, it); }
                if pristine {
                    if id == 840 && !weak_target(es, k) { iter_close(es, it); throw_type(es, "Invalid value used as weak map key"); return v_undef(), false; }
                    map_put(es, tab, k, v);
                } else {
                    let r, ok7 = call2(es, adder, v_obj(o), k, v);
                    if !ok7 { return close_collection_iterator(es, it); }
                }
            }
        }
        return v_obj(o), true;
    }
    match id {
        801 => { let t, ok = this_coll(es, this, OC_MAP, "Map.prototype.get"); if !ok { return v_undef(), false; } let e = map_find(es, t, a0); if e < 0 { return v_undef(), true; } return val_unpack(es.mapents[e].v), true; },
        802 => { let t, ok = this_coll(es, this, OC_MAP, "Map.prototype.set"); if !ok { return v_undef(), false; } map_put(es, t, a0, a1); return this, true; },
        803 => { let t, ok = this_coll(es, this, OC_MAP, "Map.prototype.has"); if !ok { return v_undef(), false; } return v_bool(map_find(es, t, a0) >= 0), true; },
        804 => { let t, ok = this_coll(es, this, OC_MAP, "Map.prototype.delete"); if !ok { return v_undef(), false; } return v_bool(map_remove(es, t, a0)), true; },
        805 => { let t, ok = this_coll(es, this, OC_MAP, "Map.prototype.clear"); if !ok { return v_undef(), false; } map_clear(es, t); return v_undef(), true; },
        806 => { let t, ok = this_coll(es, this, OC_MAP, "get Map.prototype.size"); if !ok { return v_undef(), false; } return v_int(es.maptabs[t].size), true; },
        821 => { let t, ok = this_coll(es, this, OC_SET, "Set.prototype.add"); if !ok { return v_undef(), false; } map_put(es, t, a0, a0); return this, true; },
        822 => { let t, ok = this_coll(es, this, OC_SET, "Set.prototype.has"); if !ok { return v_undef(), false; } return v_bool(map_find(es, t, a0) >= 0), true; },
        823 => { let t, ok = this_coll(es, this, OC_SET, "Set.prototype.delete"); if !ok { return v_undef(), false; } return v_bool(map_remove(es, t, a0)), true; },
        824 => { let t, ok = this_coll(es, this, OC_SET, "Set.prototype.clear"); if !ok { return v_undef(), false; } map_clear(es, t); return v_undef(), true; },
        825 => { let t, ok = this_coll(es, this, OC_SET, "get Set.prototype.size"); if !ok { return v_undef(), false; } return v_int(es.maptabs[t].size), true; },
        811, 812, 845, 846 => {
            let weak = id >= 845;
            let cls = if weak { OC_WEAKMAP } else { OC_MAP };
            let t, ok = this_coll(es, this, cls, "getOrInsert");
            if !ok { return v_undef(), false; }
            let computed = id == 812 || id == 846;
            if computed && !is_callable(es, a1) { return v_undef(), throw_type(es, "Callback is not a function"); }
            if weak && !weak_target(es, a0) { return v_undef(), throw_type(es, "Invalid value used as weak map key"); }
            let e = map_find(es, t, a0);
            if e >= 0 { return val_unpack(es.mapents[e].v), true; }
            var key = a0;
            if key.k == VK_NUM && key.n == 0.0 { key = v_num(0.0); }
            var result = a1;
            if computed {
                let v, called = call1(es, a1, v_undef(), key);
                if !called { return v_undef(), false; }
                result = v;
            }
            // The callback can insert or delete this key before returning.
            map_put(es, t, key, result);
            return result, true;
        },
        829, 830, 831, 832, 833, 834, 835 => { return set_method(es, id, this, a0); },
        807, 826 => {
            var cls = OC_MAP;
            if id == 826 { cls = OC_SET; }
            let t, ok = this_coll(es, this, cls, "forEach");
            if !ok { return v_undef(), false; }
            if !is_callable(es, a0) { throw_type(es, "forEach callback is not a function"); return v_undef(), false; }
            var e = es.maptabs[t].first;
            while e >= 0 {
                if es.mapents[e].live {
                    let ent = es.mapents[e];
                    let r, ok2 = call3(es, a0, a1, val_unpack(ent.v), val_unpack(ent.key), this);
                    if !ok2 { return v_undef(), false; }
                }
                e = es.mapents[e].next;
            }
            return v_undef(), true;
        },
        808, 809, 810, 827, 828 => {
            var cls = OC_MAP;
            var proto = P_MAP_ITER;
            if id >= 827 { cls = OC_SET; proto = P_SET_ITER; }
            let t, ok = this_coll(es, this, cls, "iterator");
            if !ok { return v_undef(), false; }
            let it = obj_new(es, js_intrinsic(es, proto), OC_ITER);
            var kind = ITK_MAP_ENTRIES;
            if id == 808 { kind = ITK_MAP_KEYS; }
            if id == 809 { kind = ITK_MAP_VALUES; }
            if id == 827 { kind = ITK_SET_VALUES; }
            if id == 828 { kind = ITK_SET_ENTRIES; }
            es.objs[it].a = kind;
            es.objs[it].b = t;
            es.objs[it].c = -2;
            return v_obj(it), true;
        },
        841 => { let t, ok = this_coll(es, this, OC_WEAKMAP, "WeakMap.prototype.get"); if !ok { return v_undef(), false; } let e = map_find(es, t, a0); if e < 0 { return v_undef(), true; } return val_unpack(es.mapents[e].v), true; },
        842 => {
            let t, ok = this_coll(es, this, OC_WEAKMAP, "WeakMap.prototype.set");
            if !ok { return v_undef(), false; }
            if !weak_target(es, a0) { throw_type(es, "Invalid value used as weak map key"); return v_undef(), false; }
            map_put(es, t, a0, a1);
            return this, true;
        },
        843 => { let t, ok = this_coll(es, this, OC_WEAKMAP, "WeakMap.prototype.has"); if !ok { return v_undef(), false; } return v_bool(map_find(es, t, a0) >= 0), true; },
        844 => { let t, ok = this_coll(es, this, OC_WEAKMAP, "WeakMap.prototype.delete"); if !ok { return v_undef(), false; } return v_bool(map_remove(es, t, a0)), true; },
        851 => {
            let t, ok = this_coll(es, this, OC_WEAKSET, "WeakSet.prototype.add");
            if !ok { return v_undef(), false; }
            if !weak_target(es, a0) { throw_type(es, "Invalid value used in weak set"); return v_undef(), false; }
            map_put(es, t, a0, a0);
            return this, true;
        },
        852 => { let t, ok = this_coll(es, this, OC_WEAKSET, "WeakSet.prototype.has"); if !ok { return v_undef(), false; } return v_bool(map_find(es, t, a0) >= 0), true; },
        853 => { let t, ok = this_coll(es, this, OC_WEAKSET, "WeakSet.prototype.delete"); if !ok { return v_undef(), false; } return v_bool(map_remove(es, t, a0)), true; },
        860 => {
            if !is_callable(es, a1) { return v_undef(), throw_type(es, "Callback is not a function"); }
            let m = obj_new(es, js_intrinsic(es, P_MAP), OC_MAP);
            let t = map_new_tab(es);
            es.objs[m].a = t;
            let it, nx, ok = get_iterator(es, a0);
            if !ok { return v_undef(), false; }
            var i: i64 = 0;
            loop {
                let e, done, ok2 = iter_step(es, it, nx);
                if !ok2 { return v_undef(), false; }
                if done { break; }
                let k, ok3 = call2(es, a1, v_undef(), e, v_int(i));
                if !ok3 { return close_collection_iterator(es, it); }
                var ent = map_find(es, t, k);
                if ent < 0 { map_put(es, t, k, v_obj(array_new(es))); ent = map_find(es, t, k); }
                el_push(es, pv_r(es.mapents[ent].v), e);
                i += 1;
            }
            return v_obj(m), true;
        },
        861 => {
            if !construct { return v_undef(), throw_type(es, "Constructor WeakRef requires 'new'"); }
            if !weak_target(es, a0) { return v_undef(), throw_type(es, "Invalid WeakRef target"); }
            let o, ok = ordinary_create_from(es, nt, P_WEAKREF, OC_WEAKREF);
            if !ok { return v_undef(), false; }
            es.objs[o].pv = val_pack(a0);
            return v_obj(o), true;
        },
        862 => {
            if this.k != VK_OBJ || es.objs[this.r].cls != OC_WEAKREF { return v_undef(), throw_type(es, "Invalid WeakRef receiver"); }
            return val_unpack(es.objs[this.r].pv), true;
        },
        863 => {
            if !construct { return v_undef(), throw_type(es, "Constructor FinalizationRegistry requires 'new'"); }
            if !is_callable(es, a0) { return v_undef(), throw_type(es, "Cleanup callback is not a function"); }
            let o, ok = ordinary_create_from(es, nt, P_FINALIZATION, OC_FINALIZATION);
            if !ok { return v_undef(), false; }
            es.objs[o].owner_realm = builtin_world(es) as i32;
            es.objs[o].pv = val_pack(a0);
            return v_obj(o), true;
        },
        864, 865 => {
            if this.k != VK_OBJ || es.objs[this.r].cls != OC_FINALIZATION { return v_undef(), throw_type(es, "Invalid registry receiver"); }
            if !weak_target(es, a0) { return v_undef(), throw_type(es, "Invalid registry target or token"); }
            let idr = this.r;
            if id == 864 {
                let token = arg(es, ab, argc, 2);
                if same_value(es, a0, a1) { return v_undef(), throw_type(es, "Registry target and holdings must differ"); }
                if token.k != VK_UNDEF && !weak_target(es, token) { return v_undef(), throw_type(es, "Invalid unregister token"); }
                el_push(es, idr, a0);
                el_push(es, idr, a1);
                el_push(es, idr, token);
                return v_undef(), true;
            }
            let o = es.objs[idr];
            let key = val_pack(a0);
            var pos: i64 = o.el_len;
            while pos > 0 {
                pos -= 3;
                if es.els[o.el_start + pos + 2] == key { registry_remove(es, idr, pos); }
            }
            return v_bool(o.el_len != es.objs[idr].el_len), true;
        },
        _ => { return v_undef(), true; },
    }
}

// ---------------------------------------------------------------------------
// Promise

fn init_promise(es: Es&) {
    let c = def_ctor(es, "Promise", 900, 1, P_PROMISE);
    C_PROMISE = c;
    def_fn(es, P_PROMISE, "then", 901, 2);
    def_fn(es, P_PROMISE, "catch", 902, 1);
    def_fn(es, P_PROMISE, "finally", 903, 1);
    put_prop(es, P_PROMISE, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Promise")), PF_CONF);
    def_fn(es, c, "resolve", 904, 1);
    def_fn(es, c, "reject", 905, 1);
    def_fn(es, c, "all", 906, 1);
    def_fn(es, c, "allSettled", 907, 1);
    def_fn(es, c, "race", 908, 1);
    def_fn(es, c, "any", 909, 1);
    def_fn(es, c, "withResolvers", 910, 0);
    let sg = make_native(es, 870, "get [Symbol.species]", 0);
    put_accessor(es, c, key_sym(SYM_SPECIES), sg, -1, PF_CONF);
}

// Create a promise whose prototype follows newTarget / this constructor.
recursive fn promise_for_ctor(es: Es&, cv: Val) -> i64, bool {
    let p = promise_new(es);
    if cv.k == VK_OBJ && cv.r != js_intrinsic(es, C_PROMISE) {
        let pv, ok = get(es, cv, A_PROTOTYPE);
        if !ok { return -1, false; }
        if pv.k == VK_OBJ { es.objs[p].proto = pv.r; }
    }
    return p, true;
}

recursive fn promise_resolve_static(es: Es&, cv: Val, v: Val) -> i64, bool {
    if v.k == VK_OBJ && es.objs[v.r].cls == OC_PROMISE {
        let ctor, ok = get(es, v, A_CONSTRUCTOR);
        if !ok { return -1, false; }
        if ctor.k == cv.k && ctor.r == cv.r { return v.r, true; }
    }
    let p, ok2 = promise_for_ctor(es, cv);
    if !ok2 { return -1, false; }
    promise_resolve_val(es, p, v);
    return p, true;
}

// then() on any thenable promise-ish value: returns derived promise.
recursive fn invoke_then(es: Es&, p: Val, onf: Val, onr: Val) -> bool {
    if p.k == VK_OBJ && es.objs[p.r].cls == OC_PROMISE {
        let t, ok = get(es, p, A_THEN);
        if !ok { return false; }
        if t.k == VK_OBJ && es.objs[t.r].cls == OC_NATIVE && es.objs[t.r].a == 901 {
            let d = promise_new(es);
            es.promises[es.objs[d].a].handled = true;
            promise_then(es, p.r, onf, onr, d);
            return true;
        }
        let r, ok2 = call2(es, t, p, onf, onr);
        return ok2;
    }
    let t, ok = get(es, p, A_THEN);
    if !ok { return false; }
    let r, ok2 = call2(es, t, p, onf, onr);
    return ok2;
}

recursive fn native_promise(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    match id {
        900 => {
            if !construct { throw_type(es, "Promise constructor cannot be invoked without 'new'"); return v_undef(), false; }
            if !is_callable(es, a0) { throw_type(es, "Promise resolver is not a function"); return v_undef(), false; }
            let p = promise_new(es);
            if nt.k == VK_OBJ && nt.r != f {
                let proto, ok = constructor_proto(es, nt, P_PROMISE);
                if !ok { return v_undef(), false; }
                es.objs[p].proto = proto as i32;
            }
            let res, rej = resolving_functions(es, p);
            let r, ok = call2(es, a0, v_undef(), v_obj(res), v_obj(rej));
            if !ok {
                let e = es.exc;
                if es.objs[es.objs[res].d].a == 0 { es.objs[es.objs[res].d].a = 1; promise_reject(es, p, e); }
            }
            return v_obj(p), true;
        },
        901, 902 => {
            if this.k != VK_OBJ || es.objs[this.r].cls != OC_PROMISE {
                if id == 902 && this.k == VK_OBJ {
                    let t, ok = get(es, this, A_THEN);
                    if !ok { return v_undef(), false; }
                    return call2(es, t, this, v_undef(), a0);
                }
                throw_type(es, "Method Promise.prototype.then called on incompatible receiver");
                return v_undef(), false;
            }
            var onf = a0;
            var onr = a1;
            if id == 902 {
                onf = v_undef();
                onr = a0;
                let t, ok = get(es, this, A_THEN);
                if !ok { return v_undef(), false; }
                if !(t.k == VK_OBJ && es.objs[t.r].cls == OC_NATIVE && es.objs[t.r].a == 901) {
                    return call2(es, t, this, v_undef(), a0);
                }
            }
            if !is_callable(es, onf) { onf = v_undef(); }
            if !is_callable(es, onr) { onr = v_undef(); }
            var d = promise_new(es);
            if es.objs[this.r].proto != js_intrinsic(es, P_PROMISE) { es.objs[d].proto = es.objs[this.r].proto; }
            promise_then(es, this.r, onf, onr, d);
            return v_obj(d), true;
        },
        903 => {
            if this.k != VK_OBJ { throw_type(es, "Promise.prototype.finally called on non-object"); return v_undef(), false; }
            if !is_callable(es, a0) {
                let t, ok = get(es, this, A_THEN);
                if !ok { return v_undef(), false; }
                return call2(es, t, this, a0, a0);
            }
            let tf = make_native_anon(es, 922, 1);
            es.objs[tf].b = a0.r;
            let cf = make_native_anon(es, 924, 1);
            es.objs[cf].b = a0.r;
            let t, ok = get(es, this, A_THEN);
            if !ok { return v_undef(), false; }
            return call2(es, t, this, v_obj(tf), v_obj(cf));
        },
        922, 924 => {
            // thenFinally / catchFinally
            let onf = v_obj(es.objs[f].b);
            let r, ok = call0(es, onf, v_undef());
            if !ok { return v_undef(), false; }
            let p, ok2 = promise_resolve_static(es, v_obj(js_intrinsic(es, C_PROMISE)), r);
            if !ok2 { return v_undef(), false; }
            let thunk = make_native_anon(es, 923, 0);
            es.objs[thunk].pv = val_pack(a0);
            es.objs[thunk].d = 0;
            if id == 924 { es.objs[thunk].d = 1; }
            let d = promise_new(es);
            promise_then(es, p, v_obj(thunk), v_undef(), d);
            return v_obj(d), true;
        },
        923 => {
            // value thunk / thrower: pv holds value; d=1 rethrow
            if es.objs[f].d == 1 { es.exc = val_unpack(es.objs[f].pv); return v_undef(), false; }
            return val_unpack(es.objs[f].pv), true;
        },
        904 => {
            var cv = this;
            if cv.k != VK_OBJ { cv = v_obj(js_intrinsic(es, C_PROMISE)); }
            let p, ok = promise_resolve_static(es, cv, a0);
            return v_obj(p), ok;
        },
        905 => {
            let p, ok = promise_for_ctor(es, this);
            if !ok { return v_undef(), false; }
            promise_reject(es, p, a0);
            debug_pause_rejection(es, p, a0);
            return v_obj(p), true;
        },
        906, 907, 909 => {
            let p, okp = promise_for_ctor(es, this);
            if !okp { return v_undef(), false; }
            let values = array_new(es);
            let rec = obj_new(es, -1, OC_PLAIN);
            es.objs[rec].a = 1;           // remaining
            es.objs[rec].b = values;
            es.objs[rec].c = p;
            es.objs[rec].d = id;
            let res, rej = resolving_functions(es, p);
            let it, nx, ok = get_iterator(es, a0);
            if !ok { let e = es.exc; promise_reject(es, p, e); return v_obj(p), true; }
            var idx: i64 = 0;
            loop {
                let v, done, ok2 = iter_step(es, it, nx);
                if !ok2 { let e = es.exc; promise_reject(es, p, e); return v_obj(p), true; }
                if done { break; }
                el_set(es, values, idx, v_undef());
                var cv = this;
                if cv.k != VK_OBJ { cv = v_obj(js_intrinsic(es, C_PROMISE)); }
                let np, ok3 = promise_resolve_static(es, cv, v);
                if !ok3 { let e = es.exc; promise_reject(es, p, e); return v_obj(p), true; }
                es.objs[rec].a += 1;
                var onf = v_obj(rej);
                var onr = v_obj(rej);
                if id == 906 {
                    let ef = make_native_anon(es, 926, 1);
                    es.objs[ef].b = idx; es.objs[ef].c = rec; es.objs[ef].d = 0;
                    onf = v_obj(ef);
                } else if id == 907 {
                    let ef = make_native_anon(es, 927, 1);
                    es.objs[ef].b = idx; es.objs[ef].c = rec; es.objs[ef].d = 0;
                    let rf = make_native_anon(es, 928, 1);
                    es.objs[rf].b = idx; es.objs[rf].c = rec; es.objs[rf].d = 0;
                    es.objs[rf].pv = pv_tag(VK_OBJ, ef as i32);
                    es.objs[ef].pv = pv_tag(VK_OBJ, rf as i32);
                    onf = v_obj(ef);
                    onr = v_obj(rf);
                } else {
                    let rf = make_native_anon(es, 929, 1);
                    es.objs[rf].b = idx; es.objs[rf].c = rec; es.objs[rf].d = 0;
                    onf = v_obj(res);
                    onr = v_obj(rf);
                }
                if !invoke_then(es, v_obj(np), onf, onr) { let e = es.exc; promise_reject(es, p, e); return v_obj(p), true; }
                idx += 1;
            }
            es.objs[rec].a -= 1;
            if es.objs[rec].a == 0 {
                if id == 909 {
                    let err = make_error(es, P_ERROR, "All promises were rejected");
                    put_prop(es, err.r, A_NAME, v_str(atom(es, "AggregateError")), PF_HIDDEN);
                    put_prop(es, err.r, A_ERRORS, v_obj(values), PF_HIDDEN);
                    promise_reject(es, p, err);
                } else {
                    promise_resolve_val(es, p, v_obj(values));
                }
            }
            return v_obj(p), true;
        },
        926, 927, 928, 929 => {
            if es.objs[f].d != 0 { return v_undef(), true; }
            es.objs[f].d = 1;
            if id == 927 || id == 928 { let other = es.objs[f].pv; if pv_k(other) == VK_OBJ { es.objs[pv_r(other)].d = 1; } }
            let rec = es.objs[f].c;
            let values = es.objs[rec].b;
            let idx = es.objs[f].b;
            var stored = a0;
            if id == 927 || id == 928 {
                let o = plain_obj(es);
                if id == 927 {
                    add_prop(es, o, A_STATUS, v_str(A_FULFILLED), PF_DEFAULT);
                    add_prop(es, o, A_VALUE, a0, PF_DEFAULT);
                } else {
                    add_prop(es, o, A_STATUS, v_str(A_REJECTED), PF_DEFAULT);
                    add_prop(es, o, A_REASON, a0, PF_DEFAULT);
                }
                stored = v_obj(o);
            }
            el_set(es, values, idx, stored);
            es.objs[rec].a -= 1;
            if es.objs[rec].a == 0 {
                let p = es.objs[rec].c;
                if id == 929 {
                    let err = make_error(es, P_ERROR, "All promises were rejected");
                    put_prop(es, err.r, A_NAME, v_str(atom(es, "AggregateError")), PF_HIDDEN);
                    put_prop(es, err.r, A_ERRORS, v_obj(values), PF_HIDDEN);
                    promise_reject(es, p, err);
                } else {
                    promise_resolve_val(es, p, v_obj(values));
                }
            }
            return v_undef(), true;
        },
        908 => {
            let p, okp = promise_for_ctor(es, this);
            if !okp { return v_undef(), false; }
            let res, rej = resolving_functions(es, p);
            let it, nx, ok = get_iterator(es, a0);
            if !ok { let e = es.exc; promise_reject(es, p, e); return v_obj(p), true; }
            loop {
                let v, done, ok2 = iter_step(es, it, nx);
                if !ok2 { let e = es.exc; promise_reject(es, p, e); return v_obj(p), true; }
                if done { break; }
                var cv = this;
                if cv.k != VK_OBJ { cv = v_obj(js_intrinsic(es, C_PROMISE)); }
                let np, ok3 = promise_resolve_static(es, cv, v);
                if !ok3 { let e = es.exc; promise_reject(es, p, e); return v_obj(p), true; }
                if !invoke_then(es, v_obj(np), v_obj(res), v_obj(rej)) { let e = es.exc; promise_reject(es, p, e); return v_obj(p), true; }
            }
            return v_obj(p), true;
        },
        910 => {
            let p, okp = promise_for_ctor(es, this);
            if !okp { return v_undef(), false; }
            let res, rej = resolving_functions(es, p);
            let o = plain_obj(es);
            add_prop(es, o, atom(es, "promise"), v_obj(p), PF_DEFAULT);
            add_prop(es, o, A_RESOLVE_KEY, v_obj(res), PF_DEFAULT);
            add_prop(es, o, A_REJECT_KEY, v_obj(rej), PF_DEFAULT);
            return v_obj(o), true;
        },
        920, 921 => {
            let rec = es.objs[f].d;
            if es.objs[rec].a != 0 { return v_undef(), true; }
            es.objs[rec].a = 1;
            let p = es.objs[f].b;
            if id == 920 { promise_resolve_val(es, p, a0); }
            else { promise_reject(es, p, a0); debug_pause_rejection(es, p, a0); }
            return v_undef(), true;
        },
        _ => { return v_undef(), true; },
    }
}

// ---------------------------------------------------------------------------
// Reflect and Proxy

fn init_reflect(es: Es&) {
    let r = plain_obj(es);
    put_prop(es, es.global, atom(es, "Reflect"), v_obj(r), PF_HIDDEN);
    put_prop(es, r, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Reflect")), PF_CONF);
    def_fn(es, r, "apply", 1100, 3);
    def_fn(es, r, "construct", 1101, 2);
    def_fn(es, r, "defineProperty", 1102, 3);
    def_fn(es, r, "deleteProperty", 1103, 2);
    def_fn(es, r, "get", 1104, 2);
    def_fn(es, r, "getOwnPropertyDescriptor", 1105, 2);
    def_fn(es, r, "getPrototypeOf", 1106, 1);
    def_fn(es, r, "has", 1107, 2);
    def_fn(es, r, "isExtensible", 1108, 1);
    def_fn(es, r, "ownKeys", 1109, 1);
    def_fn(es, r, "preventExtensions", 1110, 1);
    def_fn(es, r, "set", 1111, 3);
    def_fn(es, r, "setPrototypeOf", 1112, 2);
    let px = make_native(es, 1150, "Proxy", 2);
    es.objs[px].ctor = true;
    put_prop(es, es.global, atom(es, "Proxy"), v_obj(px), PF_HIDDEN);
    def_fn(es, px, "revocable", 1151, 2);
}

recursive fn native_reflect(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    let a2 = arg(es, ab, argc, 2);
    if id == 1150 || id == 1151 {
        if id == 1150 && !construct { throw_type(es, "Constructor Proxy requires 'new'"); return v_undef(), false; }
        if a0.k != VK_OBJ || a1.k != VK_OBJ { throw_type(es, "Cannot create proxy with a non-object as target or handler"); return v_undef(), false; }
        let p = obj_new(es, -1, OC_PROXY);
        es.objs[p].a = a0.r;
        es.objs[p].b = a1.r;
        es.objs[p].callable = es.objs[a0.r].callable;
        es.objs[p].ctor = es.objs[a0.r].ctor;
        es.objs[p].proto = es.objs[a0.r].proto;
        if id == 1150 { return v_obj(p), true; }
        let o = plain_obj(es);
        add_prop(es, o, atom(es, "proxy"), v_obj(p), PF_DEFAULT);
        let rv = make_native_anon(es, 1152, 0);
        es.objs[rv].b = p;
        add_prop(es, o, atom(es, "revoke"), v_obj(rv), PF_DEFAULT);
        return v_obj(o), true;
    }
    if id == 1152 {
        let p = es.objs[f].b;
        if p >= 0 { es.objs[p].b = -1; }
        return v_undef(), true;
    }
    if a0.k != VK_OBJ && id != 1100 { throw_type(es, "Reflect method called on non-object"); return v_undef(), false; }
    match id {
        1100 => {
            let base = es.sp;
            push(es, a0);
            push(es, a1);
            var n: i64 = 0;
            if a2.k == VK_OBJ {
                let len, ok = len_of(es, a2);
                if !ok { return v_undef(), false; }
                for i in len { let v, ok2 = get_index(es, a2, i as f64); push(es, v); }
                n = len;
            }
            return call_at(es, base + 2, n);
        },
        1101 => {
            var ntv = a0;
            if argc > 2 { ntv = a2; }
            if !is_ctor(es, a0) { throw_type(es, "Reflect.construct target is not a constructor"); return v_undef(), false; }
            if !is_ctor(es, ntv) { return v_undef(), throw_type(es, "Reflect.construct newTarget is not a constructor"); }
            if a1.k != VK_OBJ { return v_undef(), throw_type(es, "Reflect.construct requires an object argument list"); }
            let len, ok = len_of(es, a1);
            if !ok { return v_undef(), false; }
            let base = es.sp;
            push(es, a0);
            push(es, v_undef());
            for i in len {
                let v, ok2 = get_index(es, a1, i as f64);
                if !ok2 { es.sp = base; return v_undef(), false; }
                push(es, v);
            }
            return construct_at(es, base + 2, len, ntv);
        },
        1102 => {
            let key, ok = to_key(es, a1);
            if !ok { return v_undef(), false; }
            let accepted, done = define_result(es, a0.r, key, a2);
            return v_bool(accepted), done;
        },
        1103 => {
            let key, ok = to_key(es, a1);
            if !ok { return v_undef(), false; }
            let removed, done = delete_result(es, a0.r, key);
            return v_bool(removed), done;
        },
        1104 => {
            let key, ok = to_key(es, a1);
            if !ok { return v_undef(), false; }
            var recv = a0;
            if argc > 2 { recv = a2; }
            return get_from(es, a0.r, key, recv);
        },
        1105 => {
            let key, ok = to_key(es, a1);
            if !ok { return v_undef(), false; }
            return from_property_descriptor(es, a0.r, key);
        },
        1106 => { return object_prototype(es, a0.r); },
        1107 => {
            let key, ok = to_key(es, a1);
            if !ok { return v_undef(), false; }
            let r, ok2 = has_property(es, a0.r, key);
            return v_bool(r), ok2;
        },
        1108 => { let r, ok = is_extensible(es, a0.r); return v_bool(r), ok; },
        1109 => {
            let kmark = es.ktmp.len;
            if !own_keys(es, a0.r, true, true, false) { es.ktmp.resize(kmark); return v_undef(), false; }
            let kend = es.ktmp.len;
            let out = array_new(es);
            for kix in kmark..kend {
                let k = es.ktmp[kix]; el_push(es, out, key_to_val(es, k)); }
            es.ktmp.resize(kmark);
            return v_obj(out), true;
        },
        1110 => { let r, ok = prevent_extensions(es, a0.r); return v_bool(r), ok; },
        1111 => {
            let key, ok = to_key(es, a1);
            if !ok { return v_undef(), false; }
            var recv = a0;
            if argc > 3 { recv = arg(es, ab, argc, 3); }
            let r = set_on(es, a0.r, key, a2, recv);
            let kept = !es.set_failed;
            es.set_failed = false;
            return v_bool(kept), r;
        },
        1112 => { let r, ok = set_prototype(es, a0.r, a1); return v_bool(r), ok; },
        _ => { return v_undef(), true; },
    }
}

// Proxy trap helpers. Returns trap function (or undefined) and ok.
recursive fn proxy_trap(es: Es&, p: i64, name: i64) -> Val, bool {
    let h = es.objs[p].b;
    if h < 0 { throw_type(es, "Cannot perform operation on a revoked proxy"); return v_undef(), false; }
    let t, ok = get_from(es, h, name, v_obj(h));
    if !ok { return v_undef(), false; }
    if is_nullish(t) { return v_undef(), true; }
    if !is_callable(es, t) { return v_undef(), throw_type(es, "Proxy trap must be callable"); }
    return t, true;
}

recursive fn proxy_check_value(es: Es&, target: i64, key: i64, value: Val, write: bool) -> bool {
    if es.objs[target].cls == OC_PLAIN {
        let p = own(es, target, key);
        if p < 0 || (es.props[p].flags & PF_CONF) != 0 { return true; }
    }
    let current, ok = from_property_descriptor(es, target, key);
    if !ok { return false; }
    if current.k == VK_UNDEF || truthy(es, descriptor_field(es, current, A_CONFIGURABLE)) { return true; }
    let writable = descriptor_field(es, current, A_WRITABLE);
    if writable.k == VK_HOLE {
        let method = descriptor_field(es, current, if write { A_SET } else { A_GET });
        if method.k != VK_UNDEF || (!write && value.k == VK_UNDEF) { return true; }
    } else if truthy(es, writable) || same_value(es, value, descriptor_field(es, current, A_VALUE)) { return true; }
    return throw_type(es, "Proxy returned an incompatible value for a non-configurable property");
}

recursive fn proxy_can_hide(es: Es&, target: i64, current: Val) -> bool {
    if current.k == VK_UNDEF { return true; }
    if !truthy(es, descriptor_field(es, current, A_CONFIGURABLE)) { return throw_type(es, "Proxy cannot hide a non-configurable property"); }
    let ext, ok = is_extensible(es, target);
    if !ok { return false; }
    if !ext { return throw_type(es, "Proxy cannot hide a property of a non-extensible target"); }
    return true;
}

recursive fn proxy_get(es: Es&, p: i64, key: i64, receiver: Val) -> Val, bool {
    let handler = es.objs[p].b;
    let t, ok = proxy_trap(es, p, atom(es, "get"));
    if !ok { return v_undef(), false; }
    let target = es.objs[p].a;
    if t.k == VK_UNDEF { return get_from(es, target, key, receiver); }
    let base = es.sp;
    push(es, t); push(es, v_obj(handler));
    push(es, v_obj(target)); push(es, key_to_val(es, key)); push(es, receiver);
    let r, done = call_at(es, base + 2, 3);
    if !done { return v_undef(), false; }
    return r, proxy_check_value(es, target, key, r, false);
}
recursive fn proxy_set(es: Es&, p: i64, key: i64, v: Val, receiver: Val) -> bool {
    let handler = es.objs[p].b;
    let t, ok = proxy_trap(es, p, atom(es, "set"));
    if !ok { return false; }
    let target = es.objs[p].a;
    if t.k == VK_UNDEF { return set_on(es, target, key, v, receiver); }
    let base = es.sp;
    push(es, t); push(es, v_obj(handler));
    push(es, v_obj(target)); push(es, key_to_val(es, key)); push(es, v); push(es, receiver);
    let r, ok2 = call_at(es, base + 2, 4);
    if !ok2 { return false; }
    es.set_failed = !truthy(es, r);
    if es.set_failed { return true; }
    return proxy_check_value(es, target, key, v, true);
}
recursive fn proxy_has(es: Es&, p: i64, key: i64) -> bool, bool {
    let handler = es.objs[p].b;
    let t, ok = proxy_trap(es, p, atom(es, "has"));
    if !ok { return false, false; }
    let target = es.objs[p].a;
    if t.k == VK_UNDEF { return has_property(es, target, key); }
    let r, ok2 = call2(es, t, v_obj(handler), v_obj(target), key_to_val(es, key));
    if !ok2 { return false, false; }
    if truthy(es, r) { return true, true; }
    let current, read = from_property_descriptor(es, target, key);
    if !read { return false, false; }
    return false, proxy_can_hide(es, target, current);
}

recursive fn delete_result(es: Es&, p: i64, key: i64) -> bool, bool {
    if es.objs[p].cls == OC_WASM_OBJ { return false, throw_type(es, "Cannot delete property of WebAssembly object"); }
    if es.objs[p].cls != OC_PROXY { return delete_prop(es, p, key), true; }
    let handler = es.objs[p].b;
    let target = es.objs[p].a;
    let t, ok = proxy_trap(es, p, atom(es, "deleteProperty"));
    if !ok { return false, false; }
    if t.k == VK_UNDEF { return delete_result(es, target, key); }
    let r, called = call2(es, t, v_obj(handler), v_obj(target), key_to_val(es, key));
    if !called || !truthy(es, r) { return false, called; }
    let current, read = from_property_descriptor(es, target, key);
    if !read { return false, false; }
    let valid = proxy_can_hide(es, target, current);
    return valid, valid;
}

// These temporary sets are local to a single pass, so a trap which
// enumerates another proxy can never see the outer invocation's keys.
fn proxy_duplicates(es: Es&, start: i64) -> bool {
    var seen = dictionary<i64, i32> {};
    for i in start..es.ktmp.len {
        let key = es.ktmp[i];
        if seen.contains(key) { return true; }
        seen.insert(key, 1);
    }
    return false;
}
fn proxy_includes_keys(es: Es&, start: i64, base: i64, end: i64) -> bool {
    if base == end { return true; }
    var seen = dictionary<i64, i32> {};
    for i in start..base { seen.insert(es.ktmp[i], 1); }
    for i in base..end {
        if !seen.contains(es.ktmp[i]) { return false; }
    }
    return true;
}

recursive fn proxy_own_keys(es: Es&, p: i64, strings: bool, symbols: bool, enum_only: bool) -> bool {
    let handler = es.objs[p].b;
    let target = es.objs[p].a;
    let t, ok = proxy_trap(es, p, atom(es, "ownKeys"));
    if !ok { return false; }
    let start = es.ktmp.len;
    if t.k == VK_UNDEF {
        if !own_keys(es, target, true, true, false) { return false; }
    } else {
        let r, called = call1(es, t, v_obj(handler), v_obj(target));
        if !called { return false; }
        if r.k != VK_OBJ { return throw_type(es, "Proxy ownKeys must return an array-like object"); }
        let len, sized = len_of(es, r);
        if !sized { return false; }
        for i in len {
            let v, read = get_index(es, r, i as f64);
            if !read { return false; }
            if v.k == VK_STR { let k = intern(es, v.r); es.ktmp.push(k); }
            else if v.k == VK_SYM { es.ktmp.push(key_sym(v.r)); }
            else { return throw_type(es, "Proxy ownKeys must contain only strings and symbols"); }
        }
        // Check for duplicates after reading all entries. A later getter
        // can throw before a duplicate is reported.
        if proxy_duplicates(es, start) { return throw_type(es, "Proxy ownKeys returned duplicate entries"); }
        let ext, checked = is_extensible(es, target);
        if !checked { return false; }
        let base = es.ktmp.len;
        if !own_keys(es, target, true, true, false) { return false; }
        let end = es.ktmp.len;
        var required = base;
        for i in base..end {
            let key = es.ktmp[i];
            var fixed = false;
            if es.objs[target].cls == OC_PLAIN {
                let item = own(es, target, key);
                fixed = item >= 0 && (es.props[item].flags & PF_CONF) == 0;
            } else {
                let d, got = from_property_descriptor(es, target, key);
                if !got { return false; }
                fixed = d.k == VK_OBJ && !truthy(es, descriptor_field(es, d, A_CONFIGURABLE));
            }
            if !ext || fixed {
                es.ktmp[required] = key;
                required += 1;
            }
        }
        let valid = (ext || end - base == base - start) && proxy_includes_keys(es, start, base, required);
        es.ktmp.resize(base);
        if !valid { return throw_type(es, "Proxy ownKeys returned keys inconsistent with its target"); }
    }
    let end = es.ktmp.len;
    var at = start;
    for i in start..end {
        let key = es.ktmp[i];
        if (key_is_sym(key) && !symbols) || (!key_is_sym(key) && !strings) { continue; }
        if enum_only {
            let d, got = proxy_get_own_descriptor(es, p, key);
            if !got { return false; }
            if d.k != VK_OBJ || !truthy(es, descriptor_field(es, d, A_ENUMERABLE)) { continue; }
        }
        es.ktmp[at] = key;
        at += 1;
    }
    es.ktmp.resize(at);
    return true;
}

recursive fn proxy_call(es: Es&, p: i64, argbase: i64, argc: i64, construct: bool, newtarget: Val) -> bool {
    var name = atom(es, "apply");
    if construct { name = atom(es, "construct"); }
    let handler = es.objs[p].b;
    let t, ok = proxy_trap(es, p, name);
    if !ok { es.sp = argbase - 2; return false; }
    let target = es.objs[p].a;
    let thisv = es.stack[argbase - 1];
    if t.k == VK_UNDEF {
        es.stack[argbase - 2] = v_obj(target);
        return invoke(es, argbase, argc, construct, newtarget);
    }
    let arr = array_new(es);
    for i in argc { el_push(es, arr, es.stack[argbase + i]); }
    es.sp = argbase - 2;
    var r = v_undef();
    var okc = false;
    if construct {
        let x, ok2 = call3(es, t, v_obj(handler), v_obj(target), v_obj(arr), newtarget);
        r = x; okc = ok2;
    } else {
        let x, ok2 = call3(es, t, v_obj(handler), v_obj(target), thisv, v_obj(arr));
        r = x; okc = ok2;
    }
    if !okc { return false; }
    if construct && r.k != VK_OBJ { return throw_type(es, "Proxy constructor must return an object"); }
    push(es, r);
    return true;
}
recursive fn proxy_get_own_descriptor(es: Es&, p: i64, key: i64) -> Val, bool {
    let handler = es.objs[p].b;
    let target = es.objs[p].a;
    let t, ok = proxy_trap(es, p, atom(es, "getOwnPropertyDescriptor"));
    if !ok { return v_undef(), false; }
    if t.k == VK_UNDEF { return from_property_descriptor(es, target, key); }
    let r, called = call2(es, t, v_obj(handler), v_obj(target), key_to_val(es, key));
    if !called { return v_undef(), false; }
    if r.k != VK_OBJ && r.k != VK_UNDEF { return v_undef(), throw_type(es, "Proxy property description must be an object or undefined"); }
    let current, read = from_property_descriptor(es, target, key);
    if !read { return v_undef(), false; }
    if r.k == VK_UNDEF { return v_undef(), proxy_can_hide(es, target, current); }
    let ext, checked = is_extensible(es, target);
    if !checked { return v_undef(), false; }
    var d: Val[6] = [v_hole(); 6];
    if !read_descriptor(es, r, d) { return v_undef(), false; }
    if d[0].k == VK_HOLE { d[0] = v_bool(false); }
    if d[1].k == VK_HOLE { d[1] = v_bool(false); }
    if d[4].k != VK_HOLE || d[5].k != VK_HOLE {
        if d[4].k == VK_HOLE { d[4] = v_undef(); }
        if d[5].k == VK_HOLE { d[5] = v_undef(); }
    } else {
        if d[2].k == VK_HOLE { d[2] = v_undef(); }
        if d[3].k == VK_HOLE { d[3] = v_bool(false); }
    }
    if !proxy_compatible(es, current, d, ext) { return v_undef(), false; }
    return v_obj(descriptor_object(es, d)), true;
}
recursive fn proxy_get_proto(es: Es&, p: i64) -> Val, bool {
    let handler = es.objs[p].b;
    let target = es.objs[p].a;
    let t, ok = proxy_trap(es, p, atom(es, "getPrototypeOf"));
    if !ok { return v_undef(), false; }
    if t.k == VK_UNDEF { return object_prototype(es, target); }
    let value, seen = call1(es, t, v_obj(handler), v_obj(target));
    if !seen { return v_undef(), false; }
    if value.k != VK_OBJ && value.k != VK_NULL { return v_undef(), throw_type(es, "Proxy reported an invalid prototype"); }
    let extensible, checked = is_extensible(es, target);
    if !checked { return v_undef(), false; }
    if !extensible {
        let actual, read = object_prototype(es, target);
        if !read { return v_undef(), false; }
        if !same_value(es, actual, value) { return v_undef(), throw_type(es, "Proxy reported a different prototype for a non-extensible target"); }
    }
    return value, true;
}

recursive fn object_prototype(es: Es&, o: i64) -> Val, bool {
    if es.objs[o].cls == OC_PROXY { return proxy_get_proto(es, o); }
    let proto = es.objs[o].proto;
    if proto < 0 { return v_null(), true; }
    return v_obj(proto), true;
}

// The result and the completion are separate. Reflect exposes rejection
// as false. Object turns it into a TypeError. Either can propagate a throw.
recursive fn is_extensible(es: Es&, o: i64) -> bool, bool {
    if es.objs[o].cls != OC_PROXY { return es.objs[o].extensible, true; }
    let target = es.objs[o].a;
    let handler = es.objs[o].b;
    let t, ok = proxy_trap(es, o, atom(es, "isExtensible"));
    if !ok { return false, false; }
    if t.k == VK_UNDEF { return is_extensible(es, target); }
    let r, called = call1(es, t, v_obj(handler), v_obj(target));
    if !called { return false, false; }
    let actual, read = is_extensible(es, target);
    if !read { return false, false; }
    if actual != truthy(es, r) { return false, throw_type(es, "Proxy reported incompatible extensibility"); }
    return actual, true;
}

recursive fn prevent_extensions(es: Es&, o: i64) -> bool, bool {
    if es.objs[o].cls == OC_WASM_OBJ { return false, true; }
    if es.objs[o].cls != OC_PROXY { es.objs[o].extensible = false; return true, true; }
    let target = es.objs[o].a;
    let handler = es.objs[o].b;
    let t, ok = proxy_trap(es, o, atom(es, "preventExtensions"));
    if !ok { return false, false; }
    if t.k == VK_UNDEF { return prevent_extensions(es, target); }
    let r, called = call1(es, t, v_obj(handler), v_obj(target));
    if !called || !truthy(es, r) { return false, called; }
    let actual, read = is_extensible(es, target);
    if !read { return false, false; }
    if actual { return false, throw_type(es, "Proxy target is still extensible"); }
    return true, true;
}

recursive fn set_prototype(es: Es&, o: i64, v: Val) -> bool, bool {
    if v.k != VK_OBJ && v.k != VK_NULL { return false, throw_type(es, "Object prototype may only be an object or null"); }
    if es.objs[o].cls == OC_PROXY {
        let target = es.objs[o].a;
        let handler = es.objs[o].b;
        let t, ok = proxy_trap(es, o, atom(es, "setPrototypeOf"));
        if !ok { return false, false; }
        if t.k == VK_UNDEF { return set_prototype(es, target, v); }
        let r, called = call2(es, t, v_obj(handler), v_obj(target), v);
        if !called || !truthy(es, r) { return false, called; }
        let ext, checked = is_extensible(es, target);
        if !checked { return false, false; }
        if ext { return true, true; }
        let actual, read = object_prototype(es, target);
        if !read { return false, false; }
        if !same_value(es, actual, v) { return false, throw_type(es, "Proxy cannot change prototype of a non-extensible target"); }
        return true, true;
    }
    let next = if v.k == VK_OBJ { v.r as i64 } else { -1 };
    if es.objs[o].proto == next { return true, true; }
    if !es.objs[o].extensible || es.objs[o].immutable_proto || o == P_OBJECT { return false, true; }
    if es.objs[o].proto < 0 {
        for r in 1..es.realms.len {
            if o == intrinsic_in(es, r, P_OBJECT) { return false, true; }
        }
    }
    // OrdinarySetPrototypeOf stops checking for cycles at exotic objects.
    var p = next;
    while p >= 0 {
        if p == o { return false, true; }
        if es.objs[p].cls == OC_PROXY { break; }
        p = es.objs[p].proto;
    }
    proto_touch(es, o);
    if es.objs[o].cls == OC_NODE { es.node_proto_mutated = true; }
    es.objs[o].proto = next as i32;
    return true, true;
}

recursive fn set_prototype_or_throw(es: Es&, o: i64, v: Val) -> bool {
    let changed, ok = set_prototype(es, o, v);
    if !ok { return false; }
    if !changed { return throw_type(es, "Cannot set object prototype"); }
    return true;
}

recursive fn has_prototype(es: Es&, obj: i64, wanted: i64) -> bool, bool {
    var p = obj;
    var depth = 0;
    while depth < 100000 {
        if es.objs[p].cls == OC_PROXY {
            let v, ok = proxy_get_proto(es, p);
            if !ok || v.k == VK_NULL { return false, ok; }
            p = v.r;
        } else {
            p = es.objs[p].proto;
            if p < 0 { return false, true; }
        }
        if p == wanted { return true, true; }
        depth += 1;
    }
    return false, throw_range(es, "Prototype chain is too deep");
}

// ---------------------------------------------------------------------------
// Date (UTC only)

fn init_date(es: Es&) {
    let c = def_ctor(es, "Date", 1000, 7, P_DATE);
    def_fn(es, c, "now", 1001, 0);
    def_fn(es, c, "parse", 1002, 1);
    def_fn(es, c, "UTC", 1003, 7);
    def_fn(es, P_DATE, "getTime", 1010, 0);
    def_fn(es, P_DATE, "valueOf", 1011, 0);
    def_fn(es, P_DATE, "toISOString", 1012, 0);
    def_fn(es, P_DATE, "toJSON", 1013, 1);
    def_fn(es, P_DATE, "toString", 1014, 0);
    def_fn(es, P_DATE, "getFullYear", 1015, 0);
    def_fn(es, P_DATE, "getMonth", 1016, 0);
    def_fn(es, P_DATE, "getDate", 1017, 0);
    def_fn(es, P_DATE, "getDay", 1018, 0);
    def_fn(es, P_DATE, "getHours", 1019, 0);
    def_fn(es, P_DATE, "getMinutes", 1020, 0);
    def_fn(es, P_DATE, "getSeconds", 1021, 0);
    def_fn(es, P_DATE, "getMilliseconds", 1022, 0);
    def_fn(es, P_DATE, "getTimezoneOffset", 1023, 0);
    def_fn(es, P_DATE, "getUTCFullYear", 1015, 0);
    def_fn(es, P_DATE, "getUTCMonth", 1016, 0);
    def_fn(es, P_DATE, "getUTCDate", 1017, 0);
    def_fn(es, P_DATE, "getUTCDay", 1018, 0);
    def_fn(es, P_DATE, "getUTCHours", 1019, 0);
    def_fn(es, P_DATE, "getUTCMinutes", 1020, 0);
    def_fn(es, P_DATE, "getUTCSeconds", 1021, 0);
    def_fn(es, P_DATE, "getUTCMilliseconds", 1022, 0);
    def_fn(es, P_DATE, "setTime", 1030, 1);
    def_fn(es, P_DATE, "setFullYear", 1031, 3);
    def_fn(es, P_DATE, "setMonth", 1032, 2);
    def_fn(es, P_DATE, "setDate", 1033, 1);
    def_fn(es, P_DATE, "setHours", 1034, 4);
    def_fn(es, P_DATE, "setMinutes", 1035, 3);
    def_fn(es, P_DATE, "setSeconds", 1036, 2);
    def_fn(es, P_DATE, "setMilliseconds", 1037, 1);
    def_fn(es, P_DATE, "setUTCFullYear", 1031, 3);
    def_fn(es, P_DATE, "setUTCMonth", 1032, 2);
    def_fn(es, P_DATE, "setUTCDate", 1033, 1);
    def_fn(es, P_DATE, "setUTCHours", 1034, 4);
    def_fn(es, P_DATE, "setUTCMinutes", 1035, 3);
    def_fn(es, P_DATE, "setUTCSeconds", 1036, 2);
    def_fn(es, P_DATE, "setUTCMilliseconds", 1037, 1);
    def_fn(es, P_DATE, "toDateString", 1040, 0);
    def_fn(es, P_DATE, "toTimeString", 1041, 0);
    def_fn(es, P_DATE, "toLocaleDateString", 1042, 0);
    def_fn(es, P_DATE, "toLocaleTimeString", 1043, 0);
    def_fn(es, P_DATE, "toLocaleString", 1044, 0);
    def_fn(es, P_DATE, "toUTCString", 1045, 0);
    def_fn(es, P_DATE, "toGMTString", 1045, 0);
    def_sym_fn(es, P_DATE, SYM_TO_PRIMITIVE, "[Symbol.toPrimitive]", 1046, 1);
    let _c = c;
}

fn floor_div(a: i64, b: i64) -> i64 {
    var q = a / b;
    if (a % b != 0) && ((a < 0) != (b < 0)) { q -= 1; }
    return q;
}
fn days_from_civil(y0: i64, m: i64, d: i64) -> i64 {
    var y = y0;
    if m <= 2 { y -= 1; }
    let era = floor_div(y, 400);
    let yoe = y - era * 400;
    var mp = m + 9;
    if m > 2 { mp = m - 3; }
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    return era * 146097 + doe - 719468;
}
// returns y, m (1-12), d
fn civil_from_days(z0: i64) -> i64, i64, i64 {
    let z = z0 + 719468;
    let era = floor_div(z, 146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    var m = mp + 3;
    if mp >= 10 { m = mp - 9; }
    var yy = y;
    if m <= 2 { yy += 1; }
    return yy, m, d;
}
fn make_time(y: f64, mo: f64, d: f64, h: f64, mi: f64, s: f64, ms: f64) -> f64 {
    if !num_is_finite(y) || !num_is_finite(mo) || !num_is_finite(d) || !num_is_finite(h) || !num_is_finite(mi) || !num_is_finite(s) || !num_is_finite(ms) { return 0.0 / 0.0; }
    let yi = trunc_f(y) as! i64;
    let moi = trunc_f(mo) as! i64;
    let ym = yi + floor_div(moi, 12);
    let mn = moi - floor_div(moi, 12) * 12;
    let days = days_from_civil(ym, mn + 1, 1) as f64 + trunc_f(d) - 1.0;
    let t = days * 86400000.0 + trunc_f(h) * 3600000.0 + trunc_f(mi) * 60000.0 + trunc_f(s) * 1000.0 + trunc_f(ms);
    if abs(t) > 8.64e15 { return 0.0 / 0.0; }
    return t + 0.0;
}
struct DateParts { y: i64, mo: i64, d: i64, h: i64, mi: i64, s: i64, ms: i64, wd: i64 }
fn date_parts(t: f64) -> DateParts {
    let ti = t as! i64;
    let days = floor_div(ti, 86400000);
    let msday = ti - days * 86400000;
    let y, m, d = civil_from_days(days);
    var wd = (days + 4) % 7;
    if wd < 0 { wd += 7; }
    return DateParts { y: y, mo: m - 1, d: d, h: msday / 3600000, mi: (msday / 60000) % 60, s: (msday / 1000) % 60, ms: msday % 1000, wd: wd };
}
fn pad_num(out: u8[>..]&, v: i64, w: i64) {
    var sc: u8[>..] = [];
    format(sc, abs(v));
    var k = sc.len;
    while k < w { out.push('0'); k += 1; }
    out.append(sc[..]);
}
fn date_iso(es: Es&, t: f64) -> i64, bool {
    if t != t { throw_range(es, "Invalid time value"); return A_EMPTY, false; }
    let p = date_parts(t);
    es.buf.clear();
    if p.y < 0 || p.y > 9999 { if p.y < 0 { es.buf.push('-'); } else { es.buf.push('+'); } pad_num(es.buf, p.y, 6); }
    else { pad_num(es.buf, p.y, 4); }
    es.buf.push('-'); pad_num(es.buf, p.mo + 1, 2);
    es.buf.push('-'); pad_num(es.buf, p.d, 2);
    es.buf.push('T'); pad_num(es.buf, p.h, 2);
    es.buf.push(':'); pad_num(es.buf, p.mi, 2);
    es.buf.push(':'); pad_num(es.buf, p.s, 2);
    es.buf.push('.'); pad_num(es.buf, p.ms, 3);
    es.buf.push('Z');
    return str_new(es, es.buf[..]), true;
}
fn date_string(es: Es&, t: f64, mode: i64) -> i64 {
    if t != t { return atom(es, "Invalid Date"); }
    let p = date_parts(t);
    let days = "SunMonTueWedThuFriSat";
    let months = "JanFebMarAprMayJunJulAugSepOctNovDec";
    es.buf.clear();
    if mode == 3 {
        es.buf.append(days[p.wd * 3..p.wd * 3 + 3]);
        es.buf.append(", ");
        pad_num(es.buf, p.d, 2);
        es.buf.push(' ');
        es.buf.append(months[p.mo * 3..p.mo * 3 + 3]);
        es.buf.push(' ');
        pad_num(es.buf, p.y, 4);
        es.buf.push(' ');
        pad_num(es.buf, p.h, 2); es.buf.push(':'); pad_num(es.buf, p.mi, 2); es.buf.push(':'); pad_num(es.buf, p.s, 2);
        es.buf.append(" GMT");
        return str_new(es, es.buf[..]);
    }
    if mode == 4 {
        // toLocaleString-ish: M/D/YYYY, h:mm:ss AM
        var sc: u8[>..] = [];
        format(sc, p.mo + 1, "/", p.d, "/", p.y);
        es.buf.append(sc[..]);
        return str_new(es, es.buf[..]);
    }
    if mode != 2 {
        es.buf.append(days[p.wd * 3..p.wd * 3 + 3]);
        es.buf.push(' ');
        es.buf.append(months[p.mo * 3..p.mo * 3 + 3]);
        es.buf.push(' ');
        pad_num(es.buf, p.d, 2);
        es.buf.push(' ');
        if p.y < 0 { es.buf.push('-'); }
        pad_num(es.buf, p.y, 4);
    }
    if mode == 0 { es.buf.push(' '); }
    if mode != 1 {
        pad_num(es.buf, p.h, 2); es.buf.push(':'); pad_num(es.buf, p.mi, 2); es.buf.push(':'); pad_num(es.buf, p.s, 2);
        es.buf.append(" GMT+0000 (Coordinated Universal Time)");
    }
    return str_new(es, es.buf[..]);
}

// Parse ISO-8601 and a few common formats.
fn date_parse(es: Es&, s: i64) -> f64 {
    var b: u8[>..] = [];
    str_utf8(es, s, b);
    var i: i64 = 0;
    let n = b.len;
    var sign: i64 = 1;
    var y: i64 = 0;
    var mo: i64 = 1;
    var d: i64 = 1;
    var h: i64 = 0;
    var mi: i64 = 0;
    var sec: i64 = 0;
    var ms: i64 = 0;
    var tz: i64 = 0;
    if n == 0 { return 0.0 / 0.0; }
    if b[0] == '+' || b[0] == '-' { if b[0] == '-' { sign = -1; } i = 1; }
    var digits: i64 = 0;
    while i < n && b[i] >= '0' && b[i] <= '9' { y = y * 10 + (b[i] - '0') as i64; i += 1; digits += 1; }
    if digits < 4 {
        // Try "Mon DD YYYY" style
        return date_parse_text(b[..]);
    }
    y = y * sign;
    if i < n && b[i] == '-' {
        i += 1;
        mo = 0;
        while i < n && b[i] >= '0' && b[i] <= '9' { mo = mo * 10 + (b[i] - '0') as i64; i += 1; }
        if i < n && b[i] == '-' {
            i += 1;
            d = 0;
            while i < n && b[i] >= '0' && b[i] <= '9' { d = d * 10 + (b[i] - '0') as i64; i += 1; }
        }
    }
    var local = false;
    if i < n && (b[i] == 'T' || b[i] == ' ') {
        i += 1;
        local = true;
        h = 0;
        while i < n && b[i] >= '0' && b[i] <= '9' { h = h * 10 + (b[i] - '0') as i64; i += 1; }
        if i < n && b[i] == ':' { i += 1; while i < n && b[i] >= '0' && b[i] <= '9' { mi = mi * 10 + (b[i] - '0') as i64; i += 1; } }
        if i < n && b[i] == ':' { i += 1; while i < n && b[i] >= '0' && b[i] <= '9' { sec = sec * 10 + (b[i] - '0') as i64; i += 1; } }
        if i < n && b[i] == '.' {
            i += 1;
            var k: i64 = 0;
            while i < n && b[i] >= '0' && b[i] <= '9' { if k < 3 { ms = ms * 10 + (b[i] - '0') as i64; } k += 1; i += 1; }
            while k < 3 { ms = ms * 10; k += 1; }
        }
        if i < n && b[i] == 'Z' { i += 1; local = false; }
        else if i < n && (b[i] == '+' || b[i] == '-') {
            let sg = b[i];
            i += 1;
            var th: i64 = 0;
            var tm: i64 = 0;
            var k: i64 = 0;
            while i < n && b[i] >= '0' && b[i] <= '9' && k < 2 { th = th * 10 + (b[i] - '0') as i64; i += 1; k += 1; }
            if i < n && b[i] == ':' { i += 1; }
            k = 0;
            while i < n && b[i] >= '0' && b[i] <= '9' && k < 2 { tm = tm * 10 + (b[i] - '0') as i64; i += 1; k += 1; }
            tz = th * 60 + tm;
            if sg == '+' { tz = -tz; }
        }
    }
    let _l = local;
    if i != n { return 0.0 / 0.0; }
    if mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || sec > 59 { return 0.0 / 0.0; }
    let t = make_time(y as f64, (mo - 1) as f64, d as f64, h as f64, mi as f64, sec as f64, ms as f64);
    return t + (tz as f64) * 60000.0;
}
fn date_parse_text(b: const u8[:]) -> f64 {
    let months = "janfebmaraprmayjunjulaugsepoctnovdec";
    var mo: i64 = -1;
    var nums: i64[>..] = [];
    var i: i64 = 0;
    while i < b.len {
        let c = b[i];
        if c >= '0' && c <= '9' {
            var v: i64 = 0;
            while i < b.len && b[i] >= '0' && b[i] <= '9' { v = v * 10 + (b[i] - '0') as i64; i += 1; }
            nums.push(v);
            continue;
        }
        if (c | 32) >= 'a' && (c | 32) <= 'z' {
            let st = i;
            while i < b.len && (b[i] | 32) >= 'a' && (b[i] | 32) <= 'z' { i += 1; }
            if i - st >= 3 && mo < 0 {
                for m in 12 {
                    if (b[st] | 32) == months[m * 3] && (b[st + 1] | 32) == months[m * 3 + 1] && (b[st + 2] | 32) == months[m * 3 + 2] { mo = m; }
                }
            }
            continue;
        }
        i += 1;
    }
    if mo < 0 || nums.len < 2 { return 0.0 / 0.0; }
    var h: i64 = 0;
    var mi: i64 = 0;
    var s: i64 = 0;
    if nums.len >= 3 { h = nums[2]; }
    if nums.len >= 4 { mi = nums[3]; }
    if nums.len >= 5 { s = nums[4]; }
    return make_time(nums[1] as f64, mo as f64, nums[0] as f64, h as f64, mi as f64, s as f64, 0.0);
}

fn date_from_parts(es: const Es&, pb: i64) -> f64 {
    var yv = es.stack[pb].n;
    if yv == yv && trunc_f(yv) >= 0.0 && trunc_f(yv) <= 99.0 { yv = 1900.0 + trunc_f(yv); }
    return make_time(yv, es.stack[pb + 1].n, es.stack[pb + 2].n, es.stack[pb + 3].n, es.stack[pb + 4].n, es.stack[pb + 5].n, es.stack[pb + 6].n);
}

recursive fn this_time(es: Es&, this: Val) -> f64, bool {
    if this.k == VK_OBJ && es.objs[this.r].cls == OC_DATE { return pv_num(es.objs[this.r].pv), true; }
    throw_type(es, "this is not a Date object.");
    return 0.0, false;
}

recursive fn native_date(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    if id == 1000 {
        let now = host_now_ms(es);
        if !construct { return v_str(date_string(es, now, 0)), true; }
        let o, ok = ordinary_create_from(es, nt, P_DATE, OC_DATE);
        if !ok { return v_undef(), false; }
        var t = now;
        if argc == 1 {
            if a0.k == VK_OBJ && es.objs[a0.r].cls == OC_DATE { t = pv_num(es.objs[a0.r].pv); }
            else {
                let pv, ok2 = to_primitive(es, a0, 0);
                if !ok2 { return v_undef(), false; }
                if pv.k == VK_STR { t = date_parse(es, pv.r); }
                else { let n, ok3 = to_number(es, pv); if !ok3 { return v_undef(), false; } t = n; if abs(t) > 8.64e15 { t = 0.0 / 0.0; } else { t = trunc_f(t) + 0.0; } }
            }
        } else if argc > 1 {
            let pb = es.sp;
            for i in 7 {
                if i < argc { let n, ok2 = to_number(es, es.stack[ab + i]); if !ok2 { es.sp = pb; return v_undef(), false; } push(es, v_num(n)); }
                else if i == 2 { push(es, v_num(1.0)); } else { push(es, v_num(0.0)); }
            }
            t = date_from_parts(es, pb);
            es.sp = pb;
        }
        es.objs[o].pv = val_pack_num(t);
        return v_obj(o), true;
    }
    if id == 1001 { return v_num(host_now_ms(es)), true; }
    if id == 1002 { let s, ok = to_string(es, a0); if !ok { return v_undef(), false; } return v_num(date_parse(es, s)), true; }
    if id == 1003 {
        let pb = es.sp;
        for i in 7 {
            if i < argc { let n, ok2 = to_number(es, es.stack[ab + i]); if !ok2 { es.sp = pb; return v_undef(), false; } push(es, v_num(n)); }
            else if i == 2 { push(es, v_num(1.0)); } else { push(es, v_num(0.0)); }
        }
        let t = date_from_parts(es, pb);
        es.sp = pb;
        return v_num(t), true;
    }
    if id == 1013 {
        let tv, ok = to_primitive(es, this, 2);
        if !ok { return v_undef(), false; }
        if tv.k == VK_NUM && !num_is_finite(tv.n) { return v_null(), true; }
        let m, ok2 = get(es, this, atom(es, "toISOString"));
        if !ok2 { return v_undef(), false; }
        return call0(es, m, this);
    }
    if id == 1046 {
        let hint, ok = to_string(es, a0);
        if !ok { return v_undef(), false; }
        var order: i64 = 1;
        if str_eq_ascii(es, hint, "number") { order = 2; }
        else if !str_eq_ascii(es, hint, "string") && !str_eq_ascii(es, hint, "default") { throw_type(es, "Invalid hint"); return v_undef(), false; }
        let t, ok2 = this_time(es, this);
        if !ok2 { return v_undef(), false; }
        if order == 2 { return v_num(t), true; }
        return v_str(date_string(es, t, 0)), true;
    }
    let t, ok = this_time(es, this);
    if !ok { return v_undef(), false; }
    if id >= 1015 && id <= 1022 && t != t { return v_num(0.0 / 0.0), true; }
    match id {
        1010, 1011 => { return v_num(t), true; },
        1012 => { let s, ok2 = date_iso(es, t); return v_str(s), ok2; },
        1014 => { return v_str(date_string(es, t, 0)), true; },
        1040 => { return v_str(date_string(es, t, 1)), true; },
        1041 => { return v_str(date_string(es, t, 2)), true; },
        1045 => { return v_str(date_string(es, t, 3)), true; },
        1042, 1043, 1044 => { return v_str(date_string(es, t, 4)), true; },
        1015 => { return v_int(date_parts(t).y), true; },
        1016 => { return v_int(date_parts(t).mo), true; },
        1017 => { return v_int(date_parts(t).d), true; },
        1018 => { return v_int(date_parts(t).wd), true; },
        1019 => { return v_int(date_parts(t).h), true; },
        1020 => { return v_int(date_parts(t).mi), true; },
        1021 => { return v_int(date_parts(t).s), true; },
        1022 => { return v_int(date_parts(t).ms), true; },
        1023 => { return v_int(0), true; },
        1030 => {
            let n, ok2 = to_number(es, a0);
            var nt2 = trunc_f(n);
            if abs(n) > 8.64e15 || n != n { nt2 = 0.0 / 0.0; }
            es.objs[this.r].pv = val_pack_num(nt2);
            return v_num(nt2), true;
        },
        1031, 1032, 1033, 1034, 1035, 1036, 1037 => {
            let vb = es.sp;
            for i in argc { let n, ok2 = to_number(es, es.stack[ab + i]); if !ok2 { es.sp = vb; return v_undef(), false; } push(es, v_num(n)); }
            let nv = es.sp - vb;
            es.sp = vb;
            var vals: f64[8] = [0.0 / 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
            for i in min(nv, 8) { vals[i] = es.stack[vb + i].n; }
            var base = t;
            if base != base { if id == 1031 { base = 0.0; } else { return v_num(base), true; } }
            let p = date_parts(base);
            var y = p.y as f64; var mo = p.mo as f64; var d = p.d as f64;
            var h = p.h as f64; var mi = p.mi as f64; var s = p.s as f64; var ms = p.ms as f64;
            if id == 1031 { y = vals[0]; if nv > 1 { mo = vals[1]; } if nv > 2 { d = vals[2]; } }
            if id == 1032 { mo = vals[0]; if nv > 1 { d = vals[1]; } }
            if id == 1033 { d = vals[0]; }
            if id == 1034 { h = vals[0]; if nv > 1 { mi = vals[1]; } if nv > 2 { s = vals[2]; } if nv > 3 { ms = vals[3]; } }
            if id == 1035 { mi = vals[0]; if nv > 1 { s = vals[1]; } if nv > 2 { ms = vals[2]; } }
            if id == 1036 { s = vals[0]; if nv > 1 { ms = vals[1]; } }
            if id == 1037 { ms = vals[0]; }
            let nt2 = make_time(y, mo, d, h, mi, s, ms);
            es.objs[this.r].pv = val_pack_num(nt2);
            return v_num(nt2), true;
        },
        _ => { return v_undef(), true; },
    }
}

// ---------------------------------------------------------------------------
// BigInt

fn init_bigint(es: Es&) {
    P_BIGINT = obj_new(es, js_intrinsic(es, P_OBJECT), OC_PLAIN);
    let bi = def_ctor(es, "BigInt", 1301, 1, P_BIGINT);
    def_fn(es, P_BIGINT, "toString", 1302, 0);
    def_fn(es, P_BIGINT, "toLocaleString", 1303, 0);
    def_fn(es, P_BIGINT, "valueOf", 1304, 0);
    def_fn(es, bi, "asIntN", 1305, 2);
    def_fn(es, bi, "asUintN", 1306, 2);
    put_prop(es, P_BIGINT, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "BigInt")), PF_CONF);
}
