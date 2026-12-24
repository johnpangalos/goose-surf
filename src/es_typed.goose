// Array buffers and their views. An OC_BUFFER's bytes are a region of
// es.bytes (a = start, b = length, c = maximum or -1, d = flags and
// capacity). An OC_HOST object is an integer-indexed view: a = element kind, b =
// buffer object, c = byte offset, d = length, or -1 when it follows its buffer.
// The classes themselves are in web/1-typed.js.
import es_vm;
import binary;

const TK_U8: i64 = 0;
const TK_I8: i64 = 1;
const TK_U16: i64 = 2;
const TK_I16: i64 = 3;
const TK_U32: i64 = 4;
const TK_I32: i64 = 5;
const TK_F32: i64 = 6;
const TK_F64: i64 = 7;
const TK_U8C: i64 = 8;
const TK_I64: i64 = 9;
const TK_U64: i64 = 10;
const TK_F16: i64 = 11;

const BF_DETACHED: i64 = 1;
const BF_SHARED: i64 = 2;
const BF_KEEP: i64 = 4;      // may not be detached

fn buffer_capacity(o: Obj) -> i64 {
    // Resizable buffers reserve only the allocated bytes. Wasm memory
    // tracks its reserved region separately from any exported view.
    if o.d < 0 { return o.b; }
    if (o.d & BF_DETACHED) != 0 { return 0; }
    return max(o.b, o.d >> 8);
}

// Keep the capacity of a resizable JS buffer above its flag byte in d.
// The visible length (b) and the permitted maximum (c) are independent.
// Fixed buffers and views of Wasm memory need no extra capacity here.
fn buffer_flags(es: const Es&, o: i64) -> i64 { return max(0, es.objs[o].d) & 255; }
fn buffer_resize(es: Es&, o: i64, size: i64) {
    let v = es.objs[o];
    let capacity = buffer_capacity(v);
    var cap = capacity;
    if size > capacity {
        if v.a + capacity == es.bytes.len {
            // The arena already grows geometrically at its end.
            cap = size;
            bytes_grow_zero(es, size - capacity);
        } else {
            // Other buffers follow this one. Keep spare room for gradual
            // growth and let GC reclaim the old range at its next pass.
            cap = max(size, min(v.c, max(64, capacity + capacity / 2)));
            let at = es.bytes.len;
            bytes_grow_zero(es, cap);
            es.bytes[at..at + v.b].copy_from(es.bytes[v.a..v.a + v.b]);
            es.objs[o].a = at;
        }
    } else if size < v.b && size * 4 < capacity && capacity >= 65536 {
        cap = size;
        if v.a + capacity == es.bytes.len { es.bytes.resize(v.a + size); }
        // A tail shrink reduces gc_weight before the collector samples it.
        // Include large releases in the next command's page trim.
        if capacity - size >= 4194304 { es.gc_finish = true; }
    }
    // A formerly hidden suffix can contain data from before a shrink.
    let at = es.objs[o].a;
    for i in v.b..min(size, capacity) { es.bytes[at + i] = 0; }
    es.objs[o].d = (cap << 8) | (v.d & 255);
    es.objs[o].b = size;
}
// Elements a view has now.
fn typed_len(es: const Es&, o: i64) -> i64 {
    let x = es.objs[o];
    let b = es.objs[x.b];
    if b.d >= 0 && (b.d & BF_DETACHED) != 0 { return 0; }
    let n = b.b;
    if x.d < 0 { if x.c > n { return 0; } return (n - x.c) / typed_size(x.a); }
    if x.c + x.d * typed_size(x.a) > n { return 0; }
    return x.d;
}
// Byte start, element count, kind, and element size in a single object/buffer read.
fn typed_span(es: const Es&, o: i64) -> i64, i64, i64, i64 {
    let x = es.objs[o];
    let b = es.objs[x.b];
    let size = typed_size(x.a);
    if b.d >= 0 && (b.d & BF_DETACHED) != 0 { return 0, 0, x.a, size; }
    let n = b.b;
    if x.d < 0 {
        if x.c > n { return 0, 0, x.a, size; }
        return b.a + x.c, (n - x.c) / size, x.a, size;
    }
    if x.c + x.d * size > n { return 0, 0, x.a, size; }
    return b.a + x.c, x.d, x.a, size;
}
// Original inherited %TypedArray%.prototype.length getter check, or -1 if overridden.
fn typed_plain_length(es: Es&, o: i64, site: i64) -> i64 {
    if es.objs[o].count != 0 || es.objs[o].seed_idx >= 0 { return -1; }
    let p = cached_proto_prop(es, site, es.objs[o].proto, A_LENGTH);
    if p >= 0 && (es.props[p].flags & PF_ACCESSOR) != 0 {
        let g = es.accessors[prop_access(es.props[p])].getter;
        if g >= 0 && es.objs[g].cls == OC_FUNC && es.tmpl_tier[es.objs[g].a] == -11 {
            return typed_len(es, o);
        }
    }
    return -1;
}
// Is all of it outside of its buffer?
fn typed_lost(es: const Es&, o: i64) -> bool {
    let x = es.objs[o];
    if (buffer_flags(es, x.b) & BF_DETACHED) != 0 { return true; }
    if x.d < 0 { return x.c > es.objs[x.b].b; }
    return x.c + x.d * typed_size(x.a) > es.objs[x.b].b;
}
fn typed_size(k: i64) -> i64 {
    if k == TK_U16 || k == TK_I16 || k == TK_F16 { return 2; }
    if k == TK_U32 || k == TK_I32 || k == TK_F32 { return 4; }
    if k == TK_F64 || k == TK_I64 || k == TK_U64 { return 8; }
    return 1;
}
// Little-endian unsigned number at `at`.
fn bytes_load(es: const Es&, at: i64, n: i64, little: bool) -> u64 {
    var v: u64 = 0;
    for i in n {
        var j = n - 1 - i;
        if !little { j = i; }
        v = (v << 8) | (es.bytes[at + j] as u64);
    }
    return v;
}
// IEEE half precision, to the nearest and to even.
fn half_of(x: f64) -> u64 {
    let bits = f64_bits(x);
    let sign = (bits >> 48) & 32768;
    if x != x { return 32256; }
    var a = x;
    if a < 0.0 { a = -a; }
    if a >= 65520.0 { return sign | 31744; }
    // units in the last place of the result
    var ulp = 0.000000059604644775390625;
    var e: u64 = 0;
    while a >= ulp * 2048.0 { ulp = ulp * 2.0; e += 1; }
    let q = a / ulp;
    let f = floor(q);
    var n = f as! u64;
    if q - f > 0.5 || (q - f == 0.5 && (n & 1) == 1) { n += 1; }
    // a significand from 1024 on adds the first exponent bit by itself
    return sign | ((e << 10) + n);
}
fn half_to(u: u64) -> f64 {
    let e = (u >> 10) & 31;
    var m = (u & 1023) as f64;
    if e == 31 { if (u & 1023) != 0 { return 0.0 / 0.0; } m = 1.0 / 0.0; }
    else {
        if e != 0 { m += 1024.0; }
        m = m * 0.000000059604644775390625;
        var i = e;
        while i > 1 { m = m * 2.0; i -= 1; }
    }
    if (u & 32768) != 0 { return -m; }
    return m;
}
fn bytes_read(es: const Es&, at: i64, k: i64, little: bool) -> f64 {
    let n = typed_size(k);
    let u = bytes_load(es, at, n, little);
    if k == TK_F64 { return f64_from(u); }
    if k == TK_F32 { return binary::f32_of_bits(u as! u32) as f64; }
    if k == TK_F16 { return half_to(u); }
    if k == TK_U64 { return u as f64; }
    if k == TK_I64 {
        if (u >> 63) != 0 { return -((18446744073709551615 - u + 1) as f64); }
        return u as f64;
    }
    let i = u as! i64;
    if (k == TK_I8 || k == TK_I16 || k == TK_I32) && (i >> (n * 8 - 1)) != 0 { return (i - (1 << (n * 8))) as f64; }
    return i as f64;
}
fn bytes_write(es: Es&, at: i64, k: i64, x: f64, little: bool) {
    let n = typed_size(k);
    var u: u64 = 0;
    if k == TK_F64 { u = f64_bits(x); }
    else if k == TK_F32 { u = binary::bits_of_f32(x as! f32) as u64; }
    else if k == TK_F16 { u = half_of(x); }
    else if k == TK_U8C {
        var c = x;
        if !(c > 0.0) { c = 0.0; }
        if c > 255.0 { c = 255.0; }
        let f = floor(c);
        var i = f as! i64;
        if c - f > 0.5 || (c - f == 0.5 && (i & 1) == 1) { i += 1; }
        u = i as! u64;
    }
    else if n == 8 {
        // modulo 2^64, as far as a double tells
        let t = trunc_f(x);
        let hi = to_uint32(floor(t / 4294967296.0));
        let lo = to_uint32(t);
        u = ((hi as! u64) << 32) | (lo as! u64);
    }
    else { u = to_uint32(x) as! u64; }
    for i in n {
        var j = i;
        if !little { j = n - 1 - i; }
        es.bytes[at + j] = ((u >> ((i * 8) as! u64)) & 255) as! u8;
    }
}

fn bytes_store(es: Es&, at: i64, u: u64, little: bool) {
    for i in 8 {
        var j = i;
        if !little { j = 7 - i; }
        es.bytes[at + j] = ((u >> ((i * 8) as! u64)) & 255) as! u8;
    }
}
fn typed_read_num(es: const Es&, at: i64, k: i64) -> f64 {
    match k {
        TK_U8, TK_U8C => { return es.bytes[at] as f64; },
        TK_I8 => { return ((es.bytes[at] as! i8) as i64) as f64; },
        TK_U16 => { return ((es.bytes[at] as i64) | ((es.bytes[at + 1] as i64) << 8)) as f64; },
        TK_I16 => {
            let u = (es.bytes[at] as i64) | ((es.bytes[at + 1] as i64) << 8);
            return (if u >= 32768 { u - 65536 } else { u }) as f64;
        },
        TK_U32 => {
            let u = (es.bytes[at] as u64) | ((es.bytes[at + 1] as u64) << 8) |
                ((es.bytes[at + 2] as u64) << 16) | ((es.bytes[at + 3] as u64) << 24);
            return u as f64;
        },
        TK_I32 => {
            let u = (es.bytes[at] as i64) | ((es.bytes[at + 1] as i64) << 8) |
                ((es.bytes[at + 2] as i64) << 16) | ((es.bytes[at + 3] as i64) << 24);
            return (if u >= 2147483648 { u - 4294967296 } else { u }) as f64;
        },
        TK_F32 => {
            let u = (es.bytes[at] as u32) | ((es.bytes[at + 1] as u32) << 8) |
                ((es.bytes[at + 2] as u32) << 16) | ((es.bytes[at + 3] as u32) << 24);
            return binary::f32_of_bits(u) as f64;
        },
        TK_F64 => {
            let u = (es.bytes[at] as u64) | ((es.bytes[at + 1] as u64) << 8) |
                ((es.bytes[at + 2] as u64) << 16) | ((es.bytes[at + 3] as u64) << 24) |
                ((es.bytes[at + 4] as u64) << 32) | ((es.bytes[at + 5] as u64) << 40) |
                ((es.bytes[at + 6] as u64) << 48) | ((es.bytes[at + 7] as u64) << 56);
            return f64_from(u);
        },
        TK_F16 => {
            let u = (es.bytes[at] as u64) | ((es.bytes[at + 1] as u64) << 8);
            return half_to(u);
        },
        _ => { return bytes_read(es, at, k, true); },
    }
}
fn typed_write_num(es: Es&, at: i64, k: i64, x: f64) {
    match k {
        TK_U8, TK_I8 => {
            es.bytes[at] = ((x as! i64) & 255) as! u8;
        },
        TK_U8C => {
            var c = x;
            if !(c > 0.0) { c = 0.0; }
            if c > 255.0 { c = 255.0; }
            let f = floor(c);
            var i = f as! i64;
            if c - f > 0.5 || (c - f == 0.5 && (i & 1) == 1) { i += 1; }
            es.bytes[at] = i as! u8;
        },
        TK_U16, TK_I16 => {
            let u = x as! i64;
            es.bytes[at] = (u & 255) as! u8;
            es.bytes[at + 1] = ((u >> 8) & 255) as! u8;
        },
        TK_U32, TK_I32 => {
            let u = x as! i64;
            es.bytes[at] = (u & 255) as! u8;
            es.bytes[at + 1] = ((u >> 8) & 255) as! u8;
            es.bytes[at + 2] = ((u >> 16) & 255) as! u8;
            es.bytes[at + 3] = ((u >> 24) & 255) as! u8;
        },
        TK_F32 => {
            let u = binary::bits_of_f32(x as! f32);
            es.bytes[at] = (u & 255) as! u8;
            es.bytes[at + 1] = ((u >> 8) & 255) as! u8;
            es.bytes[at + 2] = ((u >> 16) & 255) as! u8;
            es.bytes[at + 3] = ((u >> 24) & 255) as! u8;
        },
        TK_F64 => {
            let u = f64_bits(x);
            es.bytes[at] = (u & 255) as! u8;
            es.bytes[at + 1] = ((u >> 8) & 255) as! u8;
            es.bytes[at + 2] = ((u >> 16) & 255) as! u8;
            es.bytes[at + 3] = ((u >> 24) & 255) as! u8;
            es.bytes[at + 4] = ((u >> 32) & 255) as! u8;
            es.bytes[at + 5] = ((u >> 40) & 255) as! u8;
            es.bytes[at + 6] = ((u >> 48) & 255) as! u8;
            es.bytes[at + 7] = ((u >> 56) & 255) as! u8;
        },
        TK_F16 => {
            let u = half_of(x);
            es.bytes[at] = (u & 255) as! u8;
            es.bytes[at + 1] = ((u >> 8) & 255) as! u8;
        },
        _ => { bytes_write(es, at, k, x, true); },
    }
}
fn typed_at(es: const Es&, o: i64, i: i64) -> i64 {
    let x = es.objs[o];
    return es.objs[x.b].a + x.c + i * typed_size(x.a);
}
// Element i of a view, undefined when out of range.
fn typed_get(es: Es&, o: i64, i: i64) -> Val {
    let base, len, kd, size = typed_span(es, o);
    if i < 0 || i >= len { return v_undef(); }
    let at = base + i * size;
    if kd == TK_I64 || kd == TK_U64 { return big_of_u64(es, bytes_load(es, at, 8, true), kd == TK_I64); }
    return v_num(typed_read_num(es, at, kd));
}
fn typed_put(es: Es&, o: i64, i: i64, x: f64) {
    let base, len, k, size = typed_span(es, o);
    if i < 0 || i >= len { return; }
    typed_write_num(es, base + i * size, k, x);
}

// ToBigInt: the atom.
recursive fn to_bigint(es: Es&, v: Val) -> i64, bool {
    let p, ok = to_primitive(es, v, 1);
    if !ok { return 0, false; }
    if p.k == VK_BIG { return p.r, true; }
    if p.k == VK_BOOL { if p.r != 0 { return big_one(es), true; } return atom(es, "0"), true; }
    if p.k == VK_STR {
        let b = big_parse(es, p.r);
        if b >= 0 { return b, true; }
    }
    if p.k == VK_SYM { throw_type(es, "Cannot convert Symbol() to a BigInt"); return 0, false; }
    let s, ok2 = to_string(es, p);
    if !ok2 { return 0, false; }
    var m: u8[>..] = [];
    m.append("Cannot convert ");
    units_to_utf8(m, str_units(es, s));
    m.append(" to a BigInt");
    if p.k == VK_STR { throw_syntax(es, m[..]); } else { throw_type(es, m[..]); }
    return 0, false;
}
// The element a key names: -1 for other names; a number that cannot be an
// index names an element that is never there.
fn view_index(es: Es&, key: i64) -> i64 {
    if key_is_sym(key) { return -1; }
    let i = str_index(es, key);
    if i >= 0 { return i; }
    let s = es.strs[key];
    if s.len == 0 { return -1; }
    let c = es.units[s.start] as i64;
    if !((c >= '0' && c <= '9') || c == '-' || c == 'I' || c == 'N') { return -1; }
    if s.len == 2 && c == '-' && es.units[s.start + 1] as i64 == '0' { return 9007199254740991; }
    let x = units_to_num(str_units(es, key)); let n = num_to_str(es, x);
    if intern(es, n) == key { return 9007199254740991; }
    return -1;
}
// Forms, selects and documents have their parts as properties: what a node's
// property is when it is one of those, and whether it is.
const NODE_FORM: i64 = 1;
const NODE_SELECT: i64 = 2;
const NODE_DOC: i64 = 3;
fn node_hook(es: Es&, o: i64, name: const u8[:]) -> Val {
    let r = node_realm(es, es.objs[o].a);
    let h = es.realms[r].hooks;
    if h < 0 { return v_undef(); }
    let p = own_prop(es, h, atom(es, name));
    if p < 0 { return v_undef(); }
    return val_unpack(es.props[p].v);
}
fn node_could(es: Es&, o: i64, key: i64) -> bool {
    if key_is_sym(key) { return false; }
    if str_index(es, key) >= 0 { return es.objs[o].b != NODE_DOC; }
    return es.objs[o].b != NODE_SELECT && es.names_used.contains(key);
}
recursive fn node_named(es: Es&, o: i64, key: i64) -> Val, bool, bool {
    if !node_could(es, o, key) { return v_undef(), false, true; }
    let f = node_hook(es, o, "named");
    if f.k != VK_OBJ { return v_undef(), false, true; }
    let v, ok = call2(es, f, v_undef(), v_obj(o), v_str(key));
    return v, !ok || v.k != VK_UNDEF, ok;
}
recursive fn node_named_set(es: Es&, o: i64, key: i64, v: Val) -> bool, bool {
    if !node_could(es, o, key) { return false, true; }
    let idx = str_index(es, key);
    if es.objs[o].b == NODE_SELECT {
        if idx < 0 { return false, true; }
        let f = node_hook(es, o, "namedSet");
        if f.k != VK_OBJ { return false, true; }
        let _r, ok = call3(es, f, v_undef(), v_obj(o), v_str(key), v);
        return true, ok;
    }
    if idx >= 0 {
        // Indexed getter without setter (e.g. HTMLFormElement).
        es.set_failed = true;
        return true, true;
    }
    // Named getter without setter (HTMLFormElement, Document): per WebIDL
    // [[Set]] step 2, fall through to OrdinarySet with OrdinaryGetOwnProperty
    // so shadowed prototype setters (e.g. form.method = "post") still run.
    return false, true;
}
recursive fn node_names(es: Es&, o: i64, enum_only: bool) {
    let f = node_hook(es, o, "namedKeys");
    if f.k != VK_OBJ { return; }
    let l, ok = call2(es, f, v_undef(), v_obj(o), v_bool(enum_only));
    if !ok || l.k != VK_OBJ { return; }
    for i in es.objs[l.r].el_len { let k = el_get(es, l.r, i); let a = intern(es, k.r); es.ktmp.push(a); }
}
// Property hooks of views: value, handled?, no exception?
fn host_get(es: Es&, o: i64, key: i64, receiver: Val) -> Val, bool, bool {
    if key_is_sym(key) { return v_undef(), false, true; }
    if key == A_LENGTH {
        // Unlike an Array, a view inherits length. Only the original
        // getter applied to the view itself can read its size directly.
        if receiver.k == VK_OBJ && receiver.r == o {
            let n = typed_plain_length(es, o, o);
            if n >= 0 { return v_int(n), true, true; }
        }
        return v_undef(), false, true;
    }
    let i = view_index(es, key);
    if i < 0 { return v_undef(), false, true; }
    return typed_get(es, o, i), true, true;
}
recursive fn host_set(es: Es&, o: i64, key: i64, v: Val, receiver: Val) -> bool, bool {
    if key_is_sym(key) { return false, true; }
    let i = view_index(es, key);
    if i < 0 { return false, true; }
    if es.objs[o].a == TK_I64 || es.objs[o].a == TK_U64 {
        let b, ok = to_bigint(es, v);
        if !ok { return true, false; }
        if i < typed_len(es, o) { let u = big_to_u64(es, b); bytes_store(es, typed_at(es, o, i), u, true); }
        return true, true;
    }
    let n, ok = to_number(es, v);
    if !ok { return true, false; }
    typed_put(es, o, i, n);
    return true, true;
}
fn host_has_own(es: Es&, o: i64, key: i64) -> bool {
    if key_is_sym(key) { return false; }
    let i = str_index(es, key);
    return i >= 0 && i < typed_len(es, o);
}
fn host_own_keys(es: Es&, o: i64) {
    for i in typed_len(es, o) { let k = index_atom(es, i); es.ktmp.push(k); }
}

fn buffer_new(es: Es&, n: i64, proto: i64) -> i64 {
    let o = obj_new(es, proto, OC_BUFFER);
    es.objs[o].a = es.bytes.len;
    es.objs[o].b = n;
    bytes_grow_zero(es, n);
    return o;
}
fn buffer_copy(es: Es&, from: i64, to: i64, n: i64) {
    if n <= 0 || from == to { return; }
    if to + n <= from || from + n <= to {
        es.bytes[to..to + n].copy_from(es.bytes[from..from + n]);
    } else if from < to {
        for i in n { es.bytes[to + n - 1 - i] = es.bytes[from + n - 1 - i]; }
    } else {
        for i in n { es.bytes[to + i] = es.bytes[from + i]; }
    }
}
fn typed_new(es: Es&, kind: i64, buf: i64, offset: i64, length: i64, proto: i64) -> i64 {
    let o = obj_new(es, proto, OC_HOST);
    es.objs[o].a = kind;
    es.objs[o].b = buf;
    es.objs[o].c = offset;
    es.objs[o].d = length;
    return o;
}
fn f64_bits_to_i64_fast(bits: u64) -> i64 {
    if bits < 0x3FF0000000000000 { return 0; }
    if bits < 0x4330000000000000 {
        return (((bits & 0xFFFFFFFFFFFFF) | 0x10000000000000) >> (1075 - (bits >> 52))) as! i64;
    }
    return f64_from(bits) as! i64;
}
// Bulk write of n pre-verified packed VK_NUM values from es.els[els_start..] into es.bytes[at..].
fn typed_write_els_verified(es: Es&, at: i64, kind: i64, els_start: i64, n: i64) -> bool {
    if n <= 0 { return true; }
    let els = es.els[els_start..els_start + n];
    match kind {
        TK_U8, TK_I8 => {
            let dst = es.bytes[at..at + n];
            for i in n {
                dst[i] = (f64_bits_to_i64_fast(els[i]) & 255) as! u8;
            }
            return true;
        },
        TK_U8C => {
            let dst = es.bytes[at..at + n];
            for i in n {
                var c = f64_from(els[i]);
                if !(c > 0.0) { c = 0.0; }
                if c > 255.0 { c = 255.0; }
                let f = floor(c);
                var iv = f as! i64;
                if c - f > 0.5 || (c - f == 0.5 && (iv & 1) == 1) { iv += 1; }
                dst[i] = iv as! u8;
            }
            return true;
        },
        TK_U16, TK_I16 => {
            let dst = es.bytes[at..at + n * 2];
            var i: i64 = 0;
            while i + 4 <= n {
                let u0 = f64_bits_to_i64_fast(els[i]);
                let u1 = f64_bits_to_i64_fast(els[i + 1]);
                let u2 = f64_bits_to_i64_fast(els[i + 2]);
                let u3 = f64_bits_to_i64_fast(els[i + 3]);
                let p = i * 2;
                let d = dst[p..p + 8];
                d[0] = (u0 & 255) as! u8; d[1] = ((u0 >> 8) & 255) as! u8;
                d[2] = (u1 & 255) as! u8; d[3] = ((u1 >> 8) & 255) as! u8;
                d[4] = (u2 & 255) as! u8; d[5] = ((u2 >> 8) & 255) as! u8;
                d[6] = (u3 & 255) as! u8; d[7] = ((u3 >> 8) & 255) as! u8;
                i += 4;
            }
            while i < n {
                let u = f64_bits_to_i64_fast(els[i]);
                dst[i * 2] = (u & 255) as! u8;
                dst[i * 2 + 1] = ((u >> 8) & 255) as! u8;
                i += 1;
            }
            return true;
        },
        TK_U32, TK_I32 => {
            let dst = es.bytes[at..at + n * 4];
            for i in n {
                let u = f64_bits_to_i64_fast(els[i]);
                let p = i * 4;
                let d = dst[p..p + 4];
                d[0] = (u & 255) as! u8;
                d[1] = ((u >> 8) & 255) as! u8;
                d[2] = ((u >> 16) & 255) as! u8;
                d[3] = ((u >> 24) & 255) as! u8;
            }
            return true;
        },
        TK_F32 => {
            let dst = es.bytes[at..at + n * 4];
            for i in n {
                let u = binary::bits_of_f32(f64_from(els[i]) as! f32);
                let p = i * 4;
                let d = dst[p..p + 4];
                d[0] = (u & 255) as! u8;
                d[1] = ((u >> 8) & 255) as! u8;
                d[2] = ((u >> 16) & 255) as! u8;
                d[3] = ((u >> 24) & 255) as! u8;
            }
            return true;
        },
        TK_F64 => {
            let dst = es.bytes[at..at + n * 8];
            for i in n {
                let u = els[i];
                let p = i * 8;
                let d = dst[p..p + 8];
                d[0] = (u & 255) as! u8;
                d[1] = ((u >> 8) & 255) as! u8;
                d[2] = ((u >> 16) & 255) as! u8;
                d[3] = ((u >> 24) & 255) as! u8;
                d[4] = ((u >> 32) & 255) as! u8;
                d[5] = ((u >> 40) & 255) as! u8;
                d[6] = ((u >> 48) & 255) as! u8;
                d[7] = ((u >> 56) & 255) as! u8;
            }
            return true;
        },
        TK_F16 => {
            let dst = es.bytes[at..at + n * 2];
            for i in n {
                let u = half_of(f64_from(els[i]));
                dst[i * 2] = (u & 255) as! u8;
                dst[i * 2 + 1] = ((u >> 8) & 255) as! u8;
            }
            return true;
        },
        _ => { return false; },
    }
}
// Single-pass verified bulk write of n packed VK_NUM values from es.els[els_start..]
// into es.bytes[at..]. Returns false if any element is not a packed number.
fn typed_write_els_checked(es: Es&, at: i64, kind: i64, els_start: i64, n: i64) -> bool {
    if n <= 0 { return true; }
    let els = es.els[els_start..els_start + n];
    var hi: u64 = 0;
    for u in els { if u > hi { hi = u; } }
    if hi >= PV_TAG { return false; }
    return typed_write_els_verified(es, at, kind, els_start, n);
}
// Copy count primitive items from a packed Array into a TypedArray at offset.
// Returns false if any hole, accessor, custom prototype or value conversion hook is possible.
fn typed_copy_from(es: Es&, dst: Val, src: Val, offset: i64, count: i64) -> bool {
    if dst.k != VK_OBJ || es.objs[dst.r].cls != OC_HOST || src.k != VK_OBJ || es.objs[src.r].cls != OC_ARRAY { return false; }
    if offset < 0 || count < 0 { return false; }
    let a = es.objs[src.r];
    if count > (a.el_len as i64) || a.el_len > a.el_cap { return false; }
    if a.proto != P_ARRAY || !plain_array_prototypes(es) { return false; }
    if (a.count > 0 || a.seed_idx >= 0) && indexed_properties(es, src.r) { return false; }
    let base, len, kind, size = typed_span(es, dst.r);
    if typed_lost(es, dst.r) || offset + count > len { return false; }
    if count == 0 { return true; }
    let start: i64 = a.el_start;
    let els = es.els[start..start + count];
    if kind == TK_I64 || kind == TK_U64 {
        for u in els { if u < PV_TAG || ((u >> 32) & 0xFFFF) != VK_BIG { return false; } }
        for i in count {
            let u = big_to_u64(es, pv_r(es.els[start + i]));
            bytes_store(es, base + (offset + i) * 8, u, true);
        }
        return true;
    }
    var hi: u64 = 0;
    for u in els { if u > hi { hi = u; } }
    if hi >= PV_TAG { return false; }
    return typed_write_els_verified(es, base + offset * size, kind, start, count);
}
// Reading a packed array of numbers needs no observable calls, so it is
// already the snapshot required by IterableToList. Bail out before publishing
// any objects for accessors, custom iteration, holes and values with conversion hooks.
fn typed_numbers(es: Es&, src: Val, kind: i64, proto: i64, buffer_proto: i64) -> Val {
    if src.k != VK_OBJ || es.objs[src.r].cls != OC_ARRAY || kind == TK_I64 || kind == TK_U64 { return v_undef(); }
    let a = es.objs[src.r];
    let n: i64 = a.el_len;
    let size = typed_size(kind);
    if n > a.el_cap || n * size > 2147483647 || !array_iter_pristine(es, src.r) { return v_undef(); }
    let next = own_prop(es, P_ARRAY_ITER, A_NEXT);
    if next < 0 || es.props[next].v != pv_tag(VK_OBJ, NATIVE_ITER_NEXT_OBJ as i32) { return v_undef(); }
    let start: i64 = a.el_start;
    if n > 0 {
        let els = es.els[start..start + n];
        var hi: u64 = 0;
        for u in els { if u > hi { hi = u; } }
        if hi >= PV_TAG { return v_undef(); }
    }
    let byte_start = es.bytes.len;
    let byte_len = n * size;
    bytes_grow_zero(es, byte_len);
    if !typed_write_els_verified(es, byte_start, kind, start, n) {
        es.bytes.resize(byte_start);
        return v_undef();
    }
    let buf = obj_new(es, buffer_proto, OC_BUFFER);
    es.objs[buf].a = byte_start;
    es.objs[buf].b = byte_len;
    return v_obj(typed_new(es, kind, buf, 0, n, proto));
}
fn typed_copy_within(es: Es&, view: Val, tv: Val, sv: Val, ev: Val) -> Val {
    if view.k != VK_OBJ || es.objs[view.r].cls != OC_HOST || typed_lost(es, view.r) { return v_bool(false); }
    if tv.k != VK_NUM || sv.k != VK_NUM || (ev.k != VK_UNDEF && ev.k != VK_NUM) { return v_bool(false); }
    let x = es.objs[view.r];
    let len = typed_len(es, view.r);
    let ti = tv.n as! i64;
    let si = sv.n as! i64;
    let ei = if ev.k == VK_UNDEF { len } else { ev.n as! i64 };
    if (ti as f64) != tv.n || (si as f64) != sv.n || (ev.k == VK_NUM && (ei as f64) != ev.n) { return v_bool(false); }
    let to = if ti < 0 { max(len + ti, 0) } else { min(ti, len) };
    let from = if si < 0 { max(len + si, 0) } else { min(si, len) };
    let fin = if ei < 0 { max(len + ei, 0) } else { min(ei, len) };
    let count = min(fin - from, len - to);
    if count > 0 {
        let size = typed_size(x.a);
        let base = es.objs[x.b].a + x.c;
        buffer_copy(es, base + from * size, base + to * size, count * size);
    }
    return v_bool(true);
}
// Primitives for web/1-typed.js, which checks every argument.
recursive fn native_bytes(es: Es&, id: i64, ab: i64, argc: i64) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    let a2 = arg(es, ab, argc, 2);
    let a3 = arg(es, ab, argc, 3);
    let a4 = arg(es, ab, argc, 4);
    if id == 1464 { // buffer(n, proto)
        let o = buffer_new(es, a0.n as! i64, a1.r);
        return v_obj(o), true;
    }
    if id == 1465 { // bufferLength(x), -1 when not a buffer
        if a0.k != VK_OBJ || es.objs[a0.r].cls != OC_BUFFER { return v_int(-1), true; }
        return v_int(es.objs[a0.r].b), true;
    }
    if id == 1466 { // typed(kind, buffer, offset, length, proto)
        return v_obj(typed_new(es, a0.n as! i64, a1.r, a2.n as! i64, a3.n as! i64, a4.r)), true;
    }
    if id == 1614 { return typed_numbers(es, a0, a1.n as! i64, a2.r, a3.r), true; }
    if id == 1621 { return v_bool(typed_copy_from(es, a0, a1, a2.n as! i64, a3.n as! i64)), true; }
    if id == 1467 { // typedInfo(x, 0 kind | 1 buffer | 2 offset | 3 length); kind -1 when not a view
        if a0.k != VK_OBJ || es.objs[a0.r].cls != OC_HOST { return v_int(-1), true; }
        let x = es.objs[a0.r];
        if a1.n == 0.0 { return v_int(x.a), true; }
        if a1.n == 1.0 { return v_obj(x.b), true; }
        if a1.n == 2.0 { if typed_lost(es, a0.r) { return v_int(0), true; } return v_int(x.c), true; }
        if a1.n == 4.0 { return v_bool(x.d < 0), true; }
        if a1.n == 6.0 { return v_bool(x.d < 0), true; }
        if a1.n == 7.0 { return v_int(x.c), true; } // original offset for subarray, even when out of bounds
        if a1.n == 5.0 { return v_bool(typed_lost(es, a0.r)), true; }
        return v_int(typed_len(es, a0.r)), true;
    }
    if id == 1468 { // bytesCopy(from, at, to, at, n)
        let from = es.objs[a0.r].a + (a1.n as! i64);
        let to = es.objs[a2.r].a + (a3.n as! i64);
        let n = a4.n as! i64;
        // A custom typed-array slice can alias later bytes of the
        // source. Unlike set and copyWithin it observes earlier writes.
        if argc > 5 && truthy(es, arg(es, ab, argc, 5)) && from < to && to < from + n {
            for i in n { es.bytes[to + i] = es.bytes[from + i]; }
        } else { buffer_copy(es, from, to, n); }
        return v_undef(), true;
    }
    if id == 1469 { // bytesGet(buffer, at, kind, little)
        let at = es.objs[a0.r].a + (a1.n as! i64);
        let little = truthy(es, a3);
        if a2.n == 9.0 || a2.n == 10.0 { return big_of_u64(es, bytes_load(es, at, 8, little), a2.n == 9.0), true; }
        return v_num(bytes_read(es, at, a2.n as! i64, little)), true;
    }
    if id == 1470 { // bytesSet(buffer, at, kind, value, little)
        let lit = truthy(es, a4);
        if a2.n == 9.0 || a2.n == 10.0 {
            let b, ok = to_bigint(es, a3);
            if !ok { return v_undef(), false; }
            let u = big_to_u64(es, b);
            bytes_store(es, es.objs[a0.r].a + (a1.n as! i64), u, lit);
            return v_undef(), true;
        }
        let n, ok = to_number(es, a3);
        if !ok { return v_undef(), false; }
        bytes_write(es, es.objs[a0.r].a + (a1.n as! i64), a2.n as! i64, n, lit);
        return v_undef(), true;
    }
    if id == 1471 { // latin1(buffer, at, n): the bytes as a string
        let offset = a1.n as! i64;
        let size = a2.n as! i64;
        if a0.k != VK_OBJ || es.objs[a0.r].cls != OC_BUFFER || offset < 0 || size < 0 || size > es.objs[a0.r].b - offset {
            return v_undef(), throw_range(es, "Invalid source byte range");
        }
        let st = es.objs[a0.r].a + offset;
        let u0 = es.units.len;
        es.units.resize(u0 + size, 0);
        for i in size { es.units[u0 + i] = es.bytes[st + i] as u16; }
        return v_str(js_tail(es, u0)), true;
    }
    if id == 1500 { // bufferInfo(buffer, 0 detached | 1 shared | 2 the most it may hold, or -1 | 3 kept)
        let fl = buffer_flags(es, a0.r);
        if a1.n == 0.0 { return v_bool((fl & BF_DETACHED) != 0), true; }
        if a1.n == 1.0 { return v_bool((fl & BF_SHARED) != 0), true; }
        if a1.n == 3.0 { return v_bool((fl & BF_KEEP) != 0), true; }
        return v_int(es.objs[a0.r].c), true;
    }
    if id == 1505 { // classOf(object): what kind of object the engine takes it for
        if a0.k != VK_OBJ { return v_int(-1), true; }
        return v_int(es.objs[a0.r].cls), true;
    }
    if id == 1501 { // bufferMark(buffer, maximum length or -1, flags)
        es.objs[a0.r].c = a1.n as! i64;
        es.objs[a0.r].d = a2.n as! i64;
        return a0, true;
    }
    if id == 1502 { // bufferResize(buffer, n)
        buffer_resize(es, a0.r, a1.n as! i64);
        return v_undef(), true;
    }
    if id == 1503 { // detach(buffer)
        let fl = buffer_flags(es, a0.r);
        es.objs[a0.r].d = fl | BF_DETACHED;
        es.objs[a0.r].b = 0;
        return v_undef(), true;
    }
    if id == 1504 { // move(buffer, proto): another buffer with its bytes; it loses them
        let x = es.objs[a0.r];
        let o = obj_new(es, a1.r, OC_BUFFER);
        es.objs[o].a = x.a;
        es.objs[o].b = x.b;
        es.objs[o].c = x.c;
        es.objs[o].d = x.d;
        es.objs[a0.r].d = max(0, x.d) | BF_DETACHED;
        es.objs[a0.r].b = 0;
        return v_obj(o), true;
    }
    if id == 1472 { // unlatin1(string, buffer): the string's units into the buffer
        if a0.k != VK_STR || a1.k != VK_OBJ || es.objs[a1.r].cls != OC_BUFFER || es.strs[a0.r].len > es.objs[a1.r].b {
            return v_undef(), throw_range(es, "Invalid destination byte range");
        }
        let s = es.strs[a0.r];
        let to = es.objs[a1.r].a;
        for i in s.len { es.bytes[to + i] = (es.units[s.start + i] & 255) as! u8; }
        return v_undef(), true;
    }
    return v_undef(), true;
}
