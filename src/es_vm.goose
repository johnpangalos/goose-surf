// Interpreter: conversions, property access, calls and the bytecode loop.
import es_tier;

// ---------------------------------------------------------------------------
// Errors

fn make_error(es: Es&, proto: i64, msg: const u8[:]) -> Val {
    return make_realm_error(es, builtin_world(es), proto, msg);
}
fn make_realm_error(es: Es&, r: i64, proto: i64, msg: const u8[:]) -> Val {
    let o = obj_new(es, intrinsic_in(es, r, proto), OC_ERROR);
    let m = js_new(es, msg);
    put_prop(es, o, A_MESSAGE, v_str(m), PF_HIDDEN);
    es.objs[o].pv = val_pack(v_str(error_stack_text(es, proto, m)));
    return v_obj(o);
}
fn make_suppressed_error(es: Es&, err: Val, suppressed: Val) -> Val {
    let o = obj_new(es, intrinsic_in(es, builtin_world(es), P_SUPPRESSED_ERROR), OC_ERROR);
    let m = str_new(es, "An error was suppressed during disposal");
    put_prop(es, o, A_MESSAGE, v_str(m), PF_HIDDEN);
    put_prop(es, o, atom(es, "error"), err, PF_HIDDEN);
    put_prop(es, o, atom(es, "suppressed"), suppressed, PF_HIDDEN);
    es.objs[o].pv = val_pack(v_str(error_stack_text(es, P_SUPPRESSED_ERROR, m)));
    return v_obj(o);
}
fn error_stack_text(es: Es&, proto: i64, m: i64) -> i64 {
    let st = es.units.len;
    if proto == P_TYPE_ERROR { push_ascii(es.units, "TypeError"); }
    else if proto == P_RANGE_ERROR { push_ascii(es.units, "RangeError"); }
    else if proto == P_SYNTAX_ERROR { push_ascii(es.units, "SyntaxError"); }
    else if proto == P_REFERENCE_ERROR { push_ascii(es.units, "ReferenceError"); }
    else if proto == P_URI_ERROR { push_ascii(es.units, "URIError"); }
    else if proto == P_SUPPRESSED_ERROR { push_ascii(es.units, "SuppressedError"); }
    else { push_ascii(es.units, "Error"); }
    let ms = es.strs[m];
    if ms.len > 0 {
        push_ascii(es.units, ": ");
        for i in ms.len { es.units.push(es.units[ms.start + i]); }
    }
    es.ubuf.clear();
    push_stack(es, es.ubuf, es.fp - 1);
    es.units.append(es.ubuf[..]);
    return js_tail(es, st);
}
// "\n    at f (<anonymous>)" for the functions running, innermost first. The
// platform's own functions are left out.
recursive fn push_int(out: u16[>..]&, n: i64) {
    if n >= 10 { push_int(out, n / 10); }
    out.push((48 + n % 10) as! u16);
}
// Where in es.src the code at pc, or right before it, is from; or -1.
fn code_pos(es: const Es&, t: i64, pc: i64) -> i64 {
    var lo: i64 = 0;
    var hi = es.mark_pc.len;
    while lo < hi { let m = (lo + hi) / 2; if es.mark_pc[m] < pc { lo = m + 1; } else { hi = m; } }
    if lo == 0 || es.mark_pc[lo - 1] < es.tmpls[t].code_start { return -1; }
    return es.mark_pos[lo - 1];
}
// The script that a place in es.src is in (or -1), and the line and column there.
fn source_place(es: Es&, pos: i64) -> i64, i64, i64 {
    if pos < 0 { return -1, 0, 0; }
    var lo: i64 = 0;
    var hi = es.srcs.len;
    while lo < hi { let m = (lo + hi) / 2; if es.srcs[m].start <= pos { lo = m + 1; } else { hi = m; } }
    let k = lo - 1;
    if k < 0 || pos > es.srcs[k].end { return -1, 0, 0; }
    if es.srcs[k].l0 < 0 {
        let l0 = es.src_nl.len;
        es.srcs[k].l0 = l0;
        for i in es.srcs[k].start..es.srcs[k].end { if es.src[i] == 10 { es.src_nl.push(i); } }
        es.srcs[k].ln = es.src_nl.len - l0;
    }
    let s = es.srcs[k];
    var a: i64 = 0;
    var z = s.ln;
    while a < z { let m = (a + z) / 2; if es.src_nl[s.l0 + m] < pos { a = m + 1; } else { z = m; } }
    var from = s.start;
    if a > 0 { from = es.src_nl[s.l0 + a - 1] + 1; }
    var col = pos - from;
    if col < 4096 { col = 0; for i in from..pos { let b = es.src[i] as i64; if (b & 0xC0) != 0x80 { col += 1; if b >= 0xF0 { col += 1; } } } }
    return k, s.line + a, col + 1;
}
// The page's number for the script that a place in es.src belongs to. The
// page keeps what an import() there needs to know, see scriptHost in
// 4-modules.js. 0 is a script with nothing special to it.
fn host_at(es: const Es&, pos: i64) -> i64 {
    if pos < 0 { return 0; }
    var lo: i64 = 0;
    var hi = es.srcs.len;
    while lo < hi { let m = (lo + hi) / 2; if es.srcs[m].start <= pos { lo = m + 1; } else { hi = m; } }
    if lo == 0 || pos > es.srcs[lo - 1].end { return 0; }
    return es.srcs[lo - 1].host;
}
// The number of the script that is running, past the page's own natives.
// Each realm has its own numbers.
fn running_host(es: const Es&, world: i64) -> i64 {
    var i = es.fp - 1;
    while i >= 0 {
        let f = es.frames[i];
        if !is_prelude(es, f.tmpl) {
            if world_realm(f.world) != world_realm(world) { return 0; }
            return host_at(es, code_pos(es, f.tmpl, f.pc));
        }
        i -= 1;
    }
    return 0;
}
// The number for source about to be compiled: what the page said, or that
// of the script which asks (eval and Function).
fn script_host(es: Es&, world: i64) -> i64 {
    let said = es.src_host;
    es.src_host = -1;
    if said == HOST_HANDLER { return 0; }
    return if said >= 0 { said } else { running_host(es, world) };
}
// "url:line:column" of a place in es.src.
fn push_place(es: Es&, out: u16[>..]&, pos: i64) {
    let k, line, col = source_place(es, pos);
    var url: i64 = -1;
    if k >= 0 { url = es.srcs[k].url; }
    if url >= 0 { let s = es.strs[url]; for i in s.len { out.push(es.units[s.start + i]); } } else { push_ascii(out, "<anonymous>"); }
    if k < 0 { return; }
    out.push(58 as u16); push_int(out, line); out.push(58 as u16); push_int(out, col);
}
// Constructor name of an object, without running page code.
fn ctor_name(es: Es&, o: i64) -> i64 {
    var p = o;
    var guard_n: i64 = 0;
    while p >= 0 && guard_n < 50 {
        let c = own_prop(es, p, A_CONSTRUCTOR);
        if c >= 0 && (es.props[c].flags & PF_ACCESSOR) == 0 && pv_k(es.props[c].v) == VK_OBJ {
            let f: i64 = pv_r(es.props[c].v);
            let np = own(es, f, A_NAME);
            if np >= 0 && (es.props[np].flags & PF_ACCESSOR) == 0 && pv_k(es.props[np].v) == VK_STR { return pv_r(es.props[np].v); }
        }
        p = es.objs[p].proto;
        guard_n += 1;
    }
    return atom(es, "Object");
}
fn push_stack(es: Es&, out: u16[>..]&, from: i64) {
    var fi = from;
    var n: i64 = 0;
    while fi >= 0 && n < 10 {
        let frame = es.frames[fi];
        let t = frame.tmpl;
        let pos = code_pos(es, t, frame.pc);
        fi -= 1;
        if is_prelude(es, t) { continue; }
        n += 1;
        push_ascii(out, "\n    at ");
        let nm = es.tmpls[t].name;
        if nm >= 0 && es.strs[nm].len > 0 {
            if frame.construct { push_ascii(out, "new "); }
            else {
                let receiver = frame.thisv;
                if receiver.k == VK_OBJ && es.objs[receiver.r].cls == OC_PLAIN {
                    let proto = es.objs[receiver.r].proto;
                    let method = if proto >= 0 && proto != P_OBJECT { own_prop(es, proto, nm) } else { -1 };
                    if method >= 0 && (es.props[method].flags & PF_ACCESSOR) == 0 &&
                        pv_k(es.props[method].v) == VK_OBJ && pv_r(es.props[method].v) == frame.fobj {
                        let owner = ctor_name(es, proto);
                        if owner != atom(es, "Object") && es.strs[owner].len > 0 {
                            let name = es.strs[owner];
                            out.append(es.units[name.start..name.start + name.len]);
                            out.push(46);
                        }
                    }
                }
            }
            let s = es.strs[nm];
            for i in s.len { out.push(es.units[s.start + i]); }
            push_ascii(out, " ("); push_place(es, out, pos); push_ascii(out, ")");
        } else { push_place(es, out, pos); }
    }
    if n == 0 { push_ascii(out, "\n    at <anonymous>"); }
}
fn throw_val(es: Es&, v: Val) -> bool { es.exc = v; return false; }
fn throw_type(es: Es&, msg: const u8[:]) -> bool { es.exc = make_error(es, P_TYPE_ERROR, msg); return false; }
fn throw_range(es: Es&, msg: const u8[:]) -> bool { es.exc = make_error(es, P_RANGE_ERROR, msg); return false; }
fn throw_syntax(es: Es&, msg: const u8[:]) -> bool { es.exc = make_error(es, P_SYNTAX_ERROR, msg); return false; }
fn throw_ref(es: Es&, msg: const u8[:]) -> bool { es.exc = make_error(es, P_REFERENCE_ERROR, msg); return false; }
fn throw_not_defined(es: Es&, name: i64) -> bool {
    var b: u8[>..] = [];
    str_utf8(es, name, b);
    b.append(" is not defined");
    return throw_ref(es, b[..]);
}
fn throw_tdz(es: Es&, name: i64) -> bool {
    if name == A_THIS_PSEUDO { return throw_ref(es, "Must call super constructor in derived class before accessing 'this' or returning from derived constructor"); }
    var b: u8[>..] = [];
    b.append("Cannot access '");
    str_utf8(es, name, b);
    b.append("' before initialization");
    return throw_ref(es, b[..]);
}
fn describe_for_error(es: Es&, v: Val, out: u8[>..]&) {
    if v.k == VK_STR { out.push('"'); str_utf8(es, v.r, out); out.push('"'); return; }
    if v.k == VK_UNDEF { out.append("undefined"); return; }
    if v.k == VK_NULL { out.append("null"); return; }
    if v.k == VK_NUM { var u: u16[>..] = []; var sc: u8[>..] = []; num_to_units(u, v.n, sc); units_to_utf8(out, u[..]); return; }
    if v.k == VK_BOOL { if v.r != 0 { out.append("true"); } else { out.append("false"); } return; }
    if v.k == VK_OBJ { if es.objs[v.r].callable { out.append("function"); } else { out.append("object"); } return; }
    out.append("value");
}

// ---------------------------------------------------------------------------
// Stack

recursive fn push_grow(es: Es&, v: Val) {
    let sp = es.sp;
    es.stack.resize(sp + 64, v_undef());
    es.stack[sp] = v;
    es.sp = sp + 1;
}
fn push(es: Es&, v: Val) {
    let sp = es.sp;
    if sp < es.stack.len { es.stack[sp] = v; es.sp = sp + 1; return; }
    push_grow(es, v);
}
fn pop(es: Es&) -> Val { es.sp -= 1; return es.stack[es.sp]; }
fn top(es: const Es&) -> Val { return es.stack[es.sp - 1]; }
fn peek(es: const Es&, n: i64) -> Val { return es.stack[es.sp - 1 - n]; }
fn arg(es: const Es&, base: i64, argc: i64, i: i64) -> Val {
    if i < argc { return es.stack[base + i]; }
    return v_undef();
}

// ---------------------------------------------------------------------------
// Conversions

fn truthy(es: const Es&, v: Val) -> bool {
    match v.k {
        VK_UNDEF, VK_NULL, VK_HOLE, VK_TDZ => false,
        VK_BOOL => v.r != 0,
        VK_NUM => !(v.n == 0.0 || v.n != v.n),
        VK_STR => es.strs[v.r].len > 0,
        VK_BIG => !big_zero(es, v.r),
        _ => true,
    }
}

fn typeof_atom(es: Es&, v: Val) -> i64 {
    match v.k {
        VK_UNDEF => A_UNDEFINED,
        VK_NULL => A_OBJECT,
        VK_BOOL => A_BOOLEAN,
        VK_NUM => A_NUMBER,
        VK_STR => A_STRING,
        VK_SYM => A_SYMBOL,
        VK_BIG => A_BIGINT,
        VK_OBJ => { if es.objs[v.r].callable { A_FUNCTION } else { A_OBJECT } },
        _ => A_UNDEFINED,
    }
}

recursive fn to_primitive(es: Es&, v: Val, hint: i64) -> Val, bool {
    // hint: 0 default, 1 number, 2 string
    if v.k != VK_OBJ { return v, true; }
    let ex, ok0 = get(es, v, key_sym(SYM_TO_PRIMITIVE));
    if !ok0 { return v_undef(), false; }
    if !is_nullish(ex) {
        var h = A_DEFAULT;
        if hint == 1 { h = A_NUMBER; }
        if hint == 2 { h = A_STRING; }
        let r, ok = call1(es, ex, v, v_str(h));
        if !ok { return v_undef(), false; }
        if r.k == VK_OBJ { throw_type(es, "Cannot convert object to primitive value"); return v_undef(), false; }
        return r, true;
    }
    var first = A_VALUE_OF;
    var second = A_TO_STRING;
    if hint == 2 || (hint == 0 && es.objs[v.r].cls == OC_DATE) { first = A_TO_STRING; second = A_VALUE_OF; }
    for i in 2 {
        var name = first;
        if i == 1 { name = second; }
        let f, ok = get(es, v, name);
        if !ok { return v_undef(), false; }
        if is_callable(es, f) {
            let r, ok2 = call0(es, f, v);
            if !ok2 { return v_undef(), false; }
            if r.k != VK_OBJ { return r, true; }
        }
    }
    throw_type(es, "Cannot convert object to primitive value");
    return v_undef(), false;
}

recursive fn to_number(es: Es&, v: Val) -> f64, bool {
    match v.k {
        VK_NUM => { return v.n, true; },
        VK_UNDEF => { return 0.0 / 0.0, true; },
        VK_NULL => { return 0.0, true; },
        VK_BOOL => { if v.r != 0 { return 1.0, true; } return 0.0, true; },
        VK_STR => { return units_to_num(str_units(es, v.r)), true; },
        VK_SYM => { throw_type(es, "Cannot convert a Symbol value to a number"); return 0.0, false; },
        VK_BIG => { throw_type(es, "Cannot convert a BigInt value to a number"); return 0.0, false; },
        VK_OBJ => {
            let p, ok = to_primitive(es, v, 1);
            if !ok { return 0.0, false; }
            return to_number(es, p);
        },
        _ => { return 0.0 / 0.0, true; },
    }
}

recursive fn to_string(es: Es&, v: Val) -> i64, bool {
    match v.k {
        VK_STR => { return v.r, true; },
        VK_NUM => { return num_to_str(es, v.n), true; },
        VK_UNDEF => { return A_UNDEFINED, true; },
        VK_NULL => { return A_NULL, true; },
        VK_BOOL => { if v.r != 0 { return A_TRUE, true; } return A_FALSE, true; },
        VK_SYM => { throw_type(es, "Cannot convert a Symbol value to a string"); return A_EMPTY, false; },
        VK_BIG => { return big_text(es, v.r, 10), true; },
        VK_OBJ => {
            let p, ok = to_primitive(es, v, 2);
            if !ok { return A_EMPTY, false; }
            return to_string(es, p);
        },
        _ => { return A_UNDEFINED, true; },
    }
}

recursive fn to_key(es: Es&, v: Val) -> i64, bool {
    if v.k == VK_STR { return intern(es, v.r), true; }
    if v.k == VK_SYM { return key_sym(v.r), true; }
    if v.k == VK_NUM {
        let n = v.n;
        if n >= 0.0 && n < 1000000.0 && n == floor(n) && !(n == 0.0 && 1.0 / n < 0.0) {
            return intern(es, num_to_str(es, n)), true;
        }
        return intern(es, num_to_str(es, n)), true;
    }
    if v.k == VK_OBJ {
        let p, ok = to_primitive(es, v, 2);
        if !ok { return A_EMPTY, false; }
        return to_key(es, p);
    }
    let s, ok = to_string(es, v);
    if !ok { return A_EMPTY, false; }
    return intern(es, s), true;
}
fn key_to_val(es: const Es&, key: i64) -> Val {
    if key_is_sym(key) { return v_sym(key_sym_id(key)); }
    return v_str(key);
}

recursive fn to_object(es: Es&, v: Val) -> i64, bool {
    return to_object_in(es, v, builtin_world(es));
}

recursive fn to_object_in(es: Es&, v: Val, r: i64) -> i64, bool {
    match v.k {
        VK_OBJ => { return v.r, true; },
        VK_UNDEF, VK_NULL => { throw_type(es, "Cannot convert undefined or null to object"); return -1, false; },
        VK_BOOL => { let o = obj_new(es, intrinsic_in(es, r, P_BOOLEAN), OC_BOOLEAN); es.objs[o].pv = val_pack(v); return o, true; },
        VK_NUM => { let o = obj_new(es, intrinsic_in(es, r, P_NUMBER), OC_NUMBER); es.objs[o].pv = val_pack(v); return o, true; },
        VK_STR => { let o = obj_new(es, intrinsic_in(es, r, P_STRING), OC_STRING); es.objs[o].pv = val_pack(v); return o, true; },
        VK_BIG => { let o = obj_new(es, intrinsic_in(es, r, P_BIGINT), OC_NUMBER); es.objs[o].pv = val_pack(v); return o, true; },
        VK_SYM => { let o = obj_new(es, intrinsic_in(es, r, P_SYMBOL), OC_SYMBOL); es.objs[o].pv = val_pack(v); return o, true; },
        _ => { throw_type(es, "Cannot convert to object"); return -1, false; },
    }
}

fn is_callable(es: const Es&, v: Val) -> bool { return v.k == VK_OBJ && es.objs[v.r].callable; }
fn is_ctor(es: const Es&, v: Val) -> bool { return v.k == VK_OBJ && es.objs[v.r].ctor; }
fn is_array(es: const Es&, v: Val) -> bool { return v.k == VK_OBJ && es.objs[v.r].cls == OC_ARRAY; }
fn has_elements(es: const Es&, o: i64) -> bool { let c = es.objs[o].cls; return c == OC_ARRAY || c == OC_ARGUMENTS; }

fn same_value_zero(es: Es&, a: Val, b: Val) -> bool {
    if a.k == VK_NUM && b.k == VK_NUM {
        if a.n != a.n && b.n != b.n { return true; }
        return a.n == b.n;
    }
    return strict_eq(es, a, b);
}
fn same_value(es: Es&, a: Val, b: Val) -> bool {
    if a.k == VK_NUM && b.k == VK_NUM {
        if a.n != a.n && b.n != b.n { return true; }
        if a.n == 0.0 && b.n == 0.0 { return (1.0 / a.n) == (1.0 / b.n); }
        return a.n == b.n;
    }
    return strict_eq(es, a, b);
}
fn strict_eq(es: Es&, a: Val, b: Val) -> bool {
    if a.k != b.k {
        return (a.k == VK_UNDEF && b.k == VK_HOLE) || (a.k == VK_HOLE && b.k == VK_UNDEF);
    }
    match a.k {
        VK_UNDEF, VK_NULL, VK_HOLE => true,
        VK_NUM => a.n == b.n,
        VK_STR => str_eq(es, a.r, b.r),
        _ => a.r == b.r,
    }
}
// A live collection only keeps its dense snapshot until its owner's
// direct children (when scoped to a parent node) or DOM version changes.
fn live_snapshot(es: const Es&, o: i64) -> i64 {
    let v = es.objs[o].pv;
    if pv_k(v) != VK_OBJ || es.objs[o].b < 0 { return -1; }
    let ow = es.objs[o].c;
    let cur = if ow >= 0 {
        if ow < es.nodes.len && es.nodes[ow].kind != 0 { es.nodes[ow].child_ver as i64 } else { return -1; }
    } else { es.dom_ver };
    if es.objs[o].d == cur { return pv_r(v); }
    return -1;
}
recursive fn scan_proto_check(es: Es&, proto: i64) -> i64 {
    mark_proto(es, proto);
    let p = own_prop(es, proto, A_LENGTH);
    if p < 0 || (es.props[p].flags & (PF_DELETED | PF_ACCESSOR)) != PF_ACCESSOR { return -1; }
    let getter = es.accessors[prop_access(es.props[p])].getter;
    if getter < 0 || es.objs[getter].cls != OC_FUNC { return -1; }
    let tier: i64 = es.tmpl_tier[es.objs[getter].a];
    if tier == -6 || tier == -7 {
        es.scan_proto = proto as i32;
        es.scan_proto_ver = es.proto_ver;
        es.scan_proto_tier = tier as i32;
    }
    return tier;
}
// The length is stable only while the original getter is visible
// directly on the prototype. Guard both it and the proxy's target.
fn scan_items(es: Es&, o: i64) -> i64 {
    let cls = es.objs[o].cls;
    if cls == OC_ARRAY { return o; }
    var items = o;
    var target = o;
    if cls == OC_PROXY {
        items = live_snapshot(es, o);
        if items < 0 { return -1; }
        target = es.objs[o].a;
    } else if cls != OC_ARGUMENTS || es.objs[o].d != 1 { return -1; }
    if (es.objs[target].count > 0 || es.objs[target].seed_idx >= 0) && own_prop(es, target, A_LENGTH) >= 0 { return -1; }
    let proto: i64 = es.objs[target].proto;
    if proto < 0 || es.objs[proto].cls != OC_PLAIN { return -1; }
    let tier = if es.scan_proto == proto && es.scan_proto_ver == es.proto_ver {
        es.scan_proto_tier as i64
    } else {
        scan_proto_check(es, proto)
    };
    if tier == -6 || (tier == -7 && cls == OC_PROXY) { return items; }
    return -1;
}
// Skip dense unequal entries. Jumps directly to `body` on an exact non-hole
// match, to `exit` when reaching `len` without a hole, or back to `top`
// before any hole, guard miss, or chunk boundary with the index up to date.
fn scan_loop(es: Es&, env: i64, top: i64, operand: i64, body: i64, exit: i64, keep: bool) -> i64 {
    let env_start = es.envs[env].start;
    var at: i64 = 0;
    var arr_slot: i64 = 0;
    if es.code[top] == OP_LT_LEN_JF {
        let w1 = es.code[top + 1] as i64;
        at = env_start + (if w1 < CODE_WIDE { w1 } else { code_wide(es, top + 1, w1) });
        let w2 = es.code[top + 2] as i64;
        arr_slot = env_start + (if w2 < CODE_WIDE { w2 } else { code_wide(es, top + 2, w2) });
    } else {
        var arr_pc: i64 = 0;
        if es.code[top] == OP_GET_LOCAL {
            let w = es.code[top + 1] as i64;
            at = env_start + (if w < CODE_WIDE { w } else { code_wide(es, top + 1, w) });
            arr_pc = top + 2;
        } else {
            at, arr_pc = var_slot(es, env, top);
        }
        if es.code[arr_pc] == OP_GET_LOCAL || es.code[arr_pc] == OP_GET_LOCAL_PROP {
            let w = es.code[arr_pc + 1] as i64;
            arr_slot = env_start + (if w < CODE_WIDE { w } else { code_wide(es, arr_pc + 1, w) });
        } else {
            let s, _ = var_slot(es, env, arr_pc);
            arr_slot = s;
        }
    }
    let array = val_unpack(es.env_vals[arr_slot]);
    if array.k != VK_OBJ { return top; }
    let items = if es.objs[array.r].cls == OC_ARRAY { array.r } else { scan_items(es, array.r) };
    if items < 0 { return top; }
    let start = val_unpack(es.env_vals[at]);
    let len: i64 = es.objs[items].el_len;
    if start.k != VK_NUM { return top; }
    let start_i = f64_to_index(start.n);
    if start_i < 0 { return top; }
    if start_i >= len { return exit; }
    // A nonempty batch enters at least one if statement. The last match
    // remains the result only when no subsequent iteration supersedes it.
    if keep { es.stack[es.frames[es.fp - 1].base] = v_undef(); }
    var needle_u: u64 = PV_UNDEF;
    let nop = es.code[operand];
    if nop == OP_GET_LOCAL {
        let w = es.code[operand + 1] as i64;
        needle_u = es.env_vals[env_start + (if w < CODE_WIDE { w } else { code_wide(es, operand + 1, w) })];
    } else if nop == OP_CONST {
        let w = es.code[operand + 1] as i64;
        needle_u = es.consts[if w < CODE_WIDE { w } else { code_wide(es, operand + 1, w) }];
    } else { let nslot, _ = var_slot(es, env, operand); needle_u = es.env_vals[nslot]; }
    let needle = val_unpack(needle_u);
    if needle.k == VK_SEED { return top; }
    var i = start_i;
    let limit = min(len, i + 4096);
    if needle.k == VK_OBJ && len <= es.objs[items].el_cap {
        // Object equality only needs the reference. Never skip a hole,
        // which may resolve to an inherited value or call a getter.
        let base: i64 = es.objs[items].el_start;
        let slice = es.els[base + i..base + limit];
        for item in slice {
            if item == needle_u {
                if i != start_i { es.env_vals[at] = val_pack_num(i as f64); }
                return body;
            }
            if item == PV_HOLE {
                if i != start_i { es.env_vals[at] = val_pack_num(i as f64); }
                return top;
            }
            i += 1;
        }
        es.env_vals[at] = val_pack_num(i as f64);
        if i == len { return exit; }
        return top;
    }
    if needle.k == VK_NUM && needle.n == needle.n && len <= es.objs[items].el_cap {
        let base: i64 = es.objs[items].el_start;
        let target = needle.n;
        let slice = es.els[base + i..base + limit];
        for item in slice {
            if item < PV_TAG {
                if f64_from(item) == target {
                    if i != start_i { es.env_vals[at] = val_pack_num(i as f64); }
                    return body;
                }
            } else if item == PV_HOLE {
                if i != start_i { es.env_vals[at] = val_pack_num(i as f64); }
                return top;
            }
            i += 1;
        }
        es.env_vals[at] = val_pack_num(i as f64);
        if i == len { return exit; }
        return top;
    }
    while i < limit {
        let v = el_get(es, items, i);
        if v.k == VK_HOLE {
            if i != start_i { es.env_vals[at] = val_pack_num(i as f64); }
            return top;
        }
        if strict_eq(es, v, needle) {
            if i != start_i { es.env_vals[at] = val_pack_num(i as f64); }
            return body;
        }
        i += 1;
    }
    if i != start_i { es.env_vals[at] = val_pack_num(i as f64); }
    if i == len { return exit; }
    return top;
}
recursive fn loose_eq(es: Es&, a: Val, b: Val) -> bool, bool {
    if a.k == b.k { return strict_eq(es, a, b), true; }
    if is_nullish(a) && is_nullish(b) { return true, true; }
    if (a.k == VK_NUM && b.k == VK_STR) {
        return a.n == units_to_num(str_units(es, b.r)), true;
    }
    if (a.k == VK_STR && b.k == VK_NUM) {
        return units_to_num(str_units(es, a.r)) == b.n, true;
    }
    if a.k == VK_BIG && b.k == VK_NUM { return big_vs_num(es, a.r, b.n) == 0, true; }
    if a.k == VK_NUM && b.k == VK_BIG { return big_vs_num(es, b.r, a.n) == 0, true; }
    if a.k == VK_BIG && b.k == VK_STR { return big_parse(es, b.r) == a.r, true; }
    if a.k == VK_STR && b.k == VK_BIG { return big_parse(es, a.r) == b.r, true; }
    if a.k == VK_BOOL {
        var n = 0.0;
        if a.r != 0 { n = 1.0; }
        return loose_eq(es, v_num(n), b);
    }
    if b.k == VK_BOOL {
        var n = 0.0;
        if b.r != 0 { n = 1.0; }
        return loose_eq(es, a, v_num(n));
    }
    if (a.k == VK_NUM || a.k == VK_STR || a.k == VK_SYM || a.k == VK_BIG) && b.k == VK_OBJ {
        let p, ok = to_primitive(es, b, 0);
        if !ok { return false, false; }
        return loose_eq(es, a, p);
    }
    if a.k == VK_OBJ && (b.k == VK_NUM || b.k == VK_STR || b.k == VK_SYM || b.k == VK_BIG) {
        let p, ok = to_primitive(es, a, 0);
        if !ok { return false, false; }
        return loose_eq(es, p, b);
    }
    return false, true;
}

// ---------------------------------------------------------------------------
// Properties

// Lazily create own properties of function objects.
recursive fn materialize(es: Es&, o: i64) {
    if es.objs[o].cls != OC_FUNC || fn_mat(es.objs[o].pv) { return; }
    let pending = fn_pending(es.objs[o].pv);
    es.objs[o].pv = fn_pv(fn_world(es.objs[o].pv), true, 0);
    let t = es.objs[o].a;
    let tm = es.tmpls[t];
    if own_prop(es, o, A_LENGTH) < 0 { add_prop(es, o, A_LENGTH, v_int(tm.nparams), PF_CONF); }
    if own_prop(es, o, A_NAME) < 0 {
        var nm: i64 = tm.name;
        if pending > 0 { nm = accessor_name(es, pending - 1, 1); }
        else if pending < 0 { nm = accessor_name(es, -pending - 1, 2); }
        if nm < 0 { nm = A_EMPTY; }
        add_prop(es, o, A_NAME, v_str(nm), PF_CONF);
    }
    // Legacy properties of ordinary non-strict functions shadow the
    // restricted prototype accessors. Keep caller frames private.
    if (tm.flags & (TF_STRICT | TF_ARROW | TF_METHOD | TF_ASYNC | TF_GEN | TF_CTOR)) == 0 && !is_prelude(es, t) {
        add_prop(es, o, A_ARGUMENTS, v_null(), 0);
        add_prop(es, o, atom(es, "caller"), v_null(), 0);
    }
    if own_prop(es, o, A_PROTOTYPE) < 0 {
        if (tm.flags & TF_GEN) != 0 {
            var gp = intrinsic_in(es, world_realm(fn_world(es.objs[o].pv)), P_GENERATOR);
            if (tm.flags & TF_ASYNC) != 0 { gp = intrinsic_in(es, world_realm(fn_world(es.objs[o].pv)), P_ASYNC_GENERATOR); }
            let proto = obj_new(es, gp, OC_PLAIN);
            add_prop(es, o, A_PROTOTYPE, v_obj(proto), PF_WRITE);
        } else if es.objs[o].ctor {
            let proto = obj_new(es, intrinsic_in(es, world_realm(fn_world(es.objs[o].pv)), P_OBJECT), OC_PLAIN);
            add_prop(es, proto, A_CONSTRUCTOR, v_obj(o), PF_HIDDEN);
            add_prop(es, o, A_PROTOTYPE, v_obj(proto), PF_WRITE);
        }
    }
}

// DOM state and event listeners belong to the node. Named properties
// added by scripts belong to their wrapper in each isolated world. Keep
// these dictionaries lazy and linked through GC-traced object values.
fn isolated_node_key(es: const Es&, o: i64, key: i64) -> bool {
    return es.objs[o].cls == OC_NODE && es.fp > 0 && world_off(es.frames[es.fp - 1].world) != 0 &&
        !key_is_sym(key) && !(es.objs[o].b == NODE_DOC && str_eq_ascii(es, key, "location"));
}
// An adopted node retains its page wrapper, but access from an isolated
// world uses the interface of the containing document.
fn lookup_proto(es: Es&, o: i64, key: i64) -> i64 {
    if isolated_node_key(es, o, key) {
        return node_interface(es, es.objs[o].a, world_realm(es.frames[es.fp - 1].world));
    }
    return es.objs[o].proto;
}
fn node_properties(es: Es&, o: i64, create: bool) -> i64 {
    let w = es.frames[es.fp - 1].world;
    let realm = world_realm(w);
    let off = world_off(w);
    var link = es.objs[o].pv;
    while pv_k(link) == VK_OBJ {
        let id = pv_r(link);
        if es.objs[id].owner_realm == realm as i32 && es.objs[id].a == off { return id; }
        link = es.objs[id].pv;
    }
    if !create { return -1; }
    let id = obj_new(es, -1, OC_PLAIN);
    es.objs[id].owner_realm = realm as i32;
    es.objs[id].a = off;
    es.objs[id].pv = es.objs[o].pv;
    es.objs[o].pv = val_pack(v_obj(id));
    return id;
}

fn own(es: Es&, o: i64, key: i64) -> i64 {
    if isolated_node_key(es, o, key) {
        let props = node_properties(es, o, false);
        return if props < 0 { -1 } else { own_prop(es, props, key) };
    }
    if es.objs[o].cls == OC_FUNC && !fn_mat(es.objs[o].pv) { materialize(es, o); }
    return own_prop(es, o, key);
}

// A world's key in Es.global_lex.
fn lex_key(world: i64, name: i64) -> i64 { return (world << 40) + name; }
// Can code assign to the global lexical binding in `slot` now? Throws if not.
fn lex_writable(es: Es&, lk: i64, slot: i64, name: i64) -> bool {
    if es.env_vals[slot] == PV_TDZ { return throw_tdz(es, name); }
    if es.global_const.contains(lk) { return throw_type(es, "Assignment to constant variable."); }
    return true;
}
// The property holding global `name` for code of a world, or -1.
fn world_prop(es: Es&, w: i64, name: i64) -> i64 {
    if world_off(w) == 0 { return -1; }
    let iso = world_iso(es, w);
    return if iso < 0 { -1 } else { own_prop(es, iso, name) };
}
// Get with receiver; obj is an object id.
recursive fn get_from(es: Es&, obj: i64, key: i64, receiver: Val) -> Val, bool {
    var o = obj;
    var depth = 0;
    while o >= 0 {
        let cls = es.objs[o].cls;
        if cls == OC_ARRAY || cls == OC_ARGUMENTS {
            if !key_is_sym(key) {
                let idx = str_index(es, key);
                if idx >= 0 {
                    let v = el_get(es, o, idx);
                    if v.k != VK_HOLE { return v, true; }
                } else if key == A_LENGTH && cls == OC_ARRAY {
                    return v_int(es.objs[o].el_len), true;
                }
            }
        } else if cls == OC_STRING {
            if !key_is_sym(key) {
                let s: i64 = pv_r(es.objs[o].pv);
                if key == A_LENGTH { return v_int(es.strs[s].len), true; }
                let idx = str_index(es, key);
                if idx >= 0 && idx < es.strs[s].len { return v_str(str_slice(es, s, idx, idx + 1)), true; }
            }
        } else if cls == OC_PROXY {
            if key == A_LENGTH && receiver.k == VK_OBJ && receiver.r == o {
                let items = scan_items(es, o);
                if items >= 0 { return v_int(es.objs[items].el_len), true; }
            }
            return proxy_get(es, o, key, receiver);
        } else if cls == OC_HOST {
            let hv, handled, ok = host_get(es, o, key, receiver);
            if handled { return hv, ok; }
        } else if cls == OC_NODE && es.objs[o].b > 0 {
            let hv, handled, ok = node_named(es, o, key);
            if handled { return hv, ok; }
        }
        let p = own(es, o, key);
        if p >= 0 {
            let pr = es.props[p];
            if (pr.flags & PF_ACCESSOR) != 0 {
                let acc = prop_access(pr);
                if es.accessors[acc].getter < 0 { return v_undef(), true; }
                return call0(es, v_obj(es.accessors[acc].getter), receiver);
            }
            return val_unpack(pr.v), true;
        }
        o = lookup_proto(es, o, key);
        depth += 1;
        if depth > 10000 { break; }
    }
    return v_undef(), true;
}

recursive fn throw_null_prop(es: Es&, base: Val, key: i64, setting: bool) -> bool {
    var b: u8[>..] = [];
    if setting { b.append("Cannot set properties of "); } else { b.append("Cannot read properties of "); }
    if base.k == VK_NULL { b.append("null"); } else { b.append("undefined"); }
    if setting { b.append(" (setting '"); } else { b.append(" (reading '"); }
    if key_is_sym(key) { b.append("Symbol()"); } else { str_utf8(es, key, b); }
    b.append("')");
    return throw_type(es, b[..]);
}
recursive fn throw_not_callable(es: Es&, fv: Val, construct: bool) -> bool {
    var b: u8[>..] = [];
    describe_for_error(es, fv, b);
    if construct { b.append(" is not a constructor"); } else { b.append(" is not a function"); }
    return throw_type(es, b[..]);
}
recursive fn throw_not_iterable(es: Es&, v: Val) -> bool {
    var b: u8[>..] = [];
    describe_for_error(es, v, b);
    b.append(" is not iterable");
    return throw_type(es, b[..]);
}
recursive fn get(es: Es&, base: Val, key: i64) -> Val, bool {
    if private_key(es, key) {
        let p = if base.k == VK_OBJ { own_prop(es, base.r, key) } else { -1 };
        if p < 0 { return v_undef(), throw_type(es, "Cannot read private member from this object"); }
        let pr = es.props[p];
        if (pr.flags & PF_ACCESSOR) == 0 { return val_unpack(pr.v), true; }
        let getter = es.accessors[prop_access(pr)].getter;
        if getter < 0 { return v_undef(), throw_type(es, "Private accessor has no getter"); }
        return call0(es, v_obj(getter), base);
    }
    if base.k == VK_OBJ { return get_from(es, base.r, key, base); }
    if base.k == VK_STR {
        if key == A_LENGTH { return v_int(es.strs[base.r].len), true; }
        if !key_is_sym(key) {
            let idx = str_index(es, key);
            if idx >= 0 {
                if idx < es.strs[base.r].len { return v_str(str_slice(es, base.r, idx, idx + 1)), true; }
                return v_undef(), true;
            }
        }
        return get_from(es, js_intrinsic(es, P_STRING), key, base);
    }
    if base.k == VK_NUM { return get_from(es, js_intrinsic(es, P_NUMBER), key, base); }
    if base.k == VK_BOOL { return get_from(es, js_intrinsic(es, P_BOOLEAN), key, base); }
    if base.k == VK_SYM { return get_from(es, js_intrinsic(es, P_SYMBOL), key, base); }
    if base.k == VK_BIG { return get_from(es, js_intrinsic(es, P_BIGINT), key, base); }
    throw_null_prop(es, base, key, false);
    return v_undef(), false;
}
recursive fn get_named(es: Es&, base: Val, name: const u8[:]) -> Val, bool {
    return get(es, base, atom(es, name));
}

// Fast element get by number.
recursive fn get_index(es: Es&, base: Val, n: f64) -> Val, bool {
    let idx = f64_to_index(n);
    if idx >= 0 {
        if base.k == VK_OBJ {
            let o = base.r;
            let cls = es.objs[o].cls;
            if cls == OC_ARRAY || cls == OC_ARGUMENTS {
                let v = el_get(es, o, idx);
                if v.k != VK_HOLE { return v, true; }
            } else if cls == OC_PROXY {
                let items = live_snapshot(es, o);
                if items >= 0 {
                    let v = el_get(es, items, idx);
                    if v.k != VK_HOLE { return v, true; }
                }
            } else if cls == OC_HOST { return typed_get(es, o, idx), true; }
        } else if base.k == VK_STR {
            if idx < es.strs[base.r].len { return v_str(str_slice(es, base.r, idx, idx + 1)), true; }
            return v_undef(), true;
        }
    }
    let k, ok = to_key(es, v_num(n));
    if !ok { return v_undef(), false; }
    return get(es, base, k);
}

// Array elements with special descriptors use the ordinary property
// list. A missing element can also resolve to an inherited setter.
fn indexed_properties(es: Es&, o: i64) -> bool {
    if es.objs[o].seed_idx >= 0 { seed_materialize_all_props(es, o); }
    var p = es.objs[o].first;
    while p >= 0 {
        let key = es.props[p].key;
        if !key_is_sym(key) && str_index(es, key) >= 0 { return true; }
        p = es.props[p].next;
    }
    return false;
}
fn plain_array_prototypes(es: Es&) -> bool {
    if es.objs[P_ARRAY].el_len != 0 { return false; }
    if es.array_proto_ver == es.proto_ver { return true; }
    if es.objs[P_ARRAY].proto != P_OBJECT || es.objs[P_OBJECT].proto >= 0 ||
        indexed_properties(es, P_ARRAY) || indexed_properties(es, P_OBJECT) { return false; }
    mark_proto(es, P_ARRAY);
    mark_proto(es, P_OBJECT);
    es.array_proto_ver = es.proto_ver;
    return true;
}
fn direct_array_write(es: Es&, o: i64, i: i64) -> bool {
    let pv = es.objs[o].pv;
    if pv_k(pv) == VK_BOOL { return false; } // frozen
    let el_len: i64 = es.objs[o].el_len;
    if i >= el_len && pv_r(pv) != 0 { return false; } // non-writable length
    if es.objs[o].extensible && es.objs[o].count == 0 && es.objs[o].seed_idx < 0 {
        let proto: i64 = es.objs[o].proto;
        if proto < 0 || (proto == P_ARRAY && plain_array_prototypes(es)) { return true; }
    }
    return i < el_len && el_get(es, o, i).k != VK_HOLE;
}
// The highest non-configurable index blocks truncation past that point.
fn truncate_indices(es: Es&, o: i64, n: i64) -> i64 {
    if es.objs[o].seed_idx >= 0 { seed_materialize_all_props(es, o); }
    var limit = n;
    var p = es.objs[o].first;
    while p >= 0 {
        let pr = es.props[p];
        if !key_is_sym(pr.key) && (pr.flags & PF_CONF) == 0 {
            let idx = str_index(es, pr.key);
            if idx >= limit { limit = idx + 1; }
        }
        p = pr.next;
    }
    p = es.objs[o].first;
    while p >= 0 {
        let pr = es.props[p];
        if !key_is_sym(pr.key) && str_index(es, pr.key) >= limit { remove_prop(es, o, p); }
        p = pr.next;
    }
    return limit;
}
// ArraySetLength converts the same value to uint32 and to number.
// An object can run a different conversion or freeze the array each time.
recursive fn array_length_value(es: Es&, v: Val) -> i64, bool {
    let n, ok = to_number(es, v);
    if !ok { return 0, false; }
    if v.k == VK_OBJ {
        let other, converted = to_number(es, v);
        if !converted { return 0, false; }
        let length = to_uint32(n);
        if other != (length as f64) { return 0, throw_range(es, "Invalid array length"); }
        return length, true;
    }
    if n < 0.0 || n != floor(n) || n > 4294967295.0 { return 0, throw_range(es, "Invalid array length"); }
    return n as! i64, true;
}
recursive fn set_length(es: Es&, o: i64, v: Val) -> bool {
    let len, ok = array_length_value(es, v);
    if !ok { return false; }
    if v.k == VK_OBJ && (pv_k(es.objs[o].pv) == VK_BOOL || pv_r(es.objs[o].pv) != 0) {
        es.set_failed = len != es.objs[o].el_len;
        return true;
    }
    if len < es.objs[o].el_len {
        let limit = if es.objs[o].count > 0 || es.objs[o].seed_idx >= 0 { truncate_indices(es, o, len) } else { len };
        el_truncate(es, o, limit);
        if limit != len { es.set_failed = true; }
    }
    else if len > es.objs[o].el_len {
        // Logical length may span all uint32 indices without allocating
        // their storage. Apply the allocation guard only to dense growth.
        if es.objs[o].cls == OC_ARRAY && el_grow_sparse(es, o, len) { return true; }
        if len - (es.objs[o].el_len as i64) > 10000000 { return throw_range(es, "Invalid array length"); }
        el_reserve(es, o, len);
        let s: i64 = es.objs[o].el_start;
        for i in (es.objs[o].el_len as i64)..len { es.els[s + i] = PV_HOLE; }
        es.objs[o].el_len = len as u32;
    }
    return true;
}

// What is set through a proxy becomes a property of what it stands for, by way
// of the traps for properties.
recursive fn proxy_receive(es: Es&, p: i64, key: i64, v: Val) -> bool {
    // Looking ahead for missing traps is itself observable when the
    // handler is a proxy or defines accessors. Use the specified order.
    let was, ok3 = proxy_get_own_descriptor(es, p, key);
    if !ok3 { return false; }
    var d: Val[6] = [v_hole(); 6];
    d[2] = v;
    if was.k == VK_OBJ {
        let w, ok4 = get(es, was, A_WRITABLE);
        if !ok4 { return false; }
        if !truthy(es, w) { es.set_failed = true; return true; }
    } else {
        d[3] = v_bool(true);
        d[0] = v_bool(true);
        d[1] = v_bool(true);
    }
    let accepted, done = apply_descriptor(es, p, key, d);
    if done && !accepted { es.set_failed = true; }
    return done;
}
// A boxed string has virtual, non-writable own properties for its
// length and each code unit, even when used as another object's prototype.
fn string_own_index(es: const Es&, o: i64, key: i64) -> bool {
    if key == A_LENGTH { return true; }
    if key_is_sym(key) { return false; }
    let i = str_index(es, key);
    return i >= 0 && i < es.strs[pv_r(es.objs[o].pv)].len;
}
// [[Set]]; returns false on exception.
recursive fn set_on(es: Es&, obj: i64, key: i64, v: Val, receiver: Val) -> bool {
    let cls = es.objs[obj].cls;
    if (cls == OC_ARRAY || cls == OC_ARGUMENTS) && !key_is_sym(key) && receiver.k == VK_OBJ && receiver.r == obj {
        let idx = str_index(es, key);
        if idx >= 0 {
            if direct_array_write(es, obj, idx) {
                if idx > (es.objs[obj].el_len as i64) + 50000000 && !el_can_grow_sparse(es, obj, idx + 1) {
                    return throw_range(es, "Array index too large");
                }
                el_set(es, obj, idx, v);
                return true;
            }
            if el_get(es, obj, idx).k != VK_HOLE { es.set_failed = true; return true; }
        }
        if key == A_LENGTH && cls == OC_ARRAY {
            if pv_k(es.objs[obj].pv) == VK_BOOL || pv_r(es.objs[obj].pv) != 0 { es.set_failed = true; return true; }
            return set_length(es, obj, v);
        }
    }
    if cls == OC_WASM_OBJ { return throw_type(es, "Cannot set property on WebAssembly object"); }
    if cls == OC_PROXY { return proxy_set(es, obj, key, v, receiver); }
    if cls == OC_NODE && es.objs[obj].b > 0 {
        let handled, ok = node_named_set(es, obj, key, v);
        if handled { return ok; }
    }
    // find property along the chain
    var o = obj;
    var depth = 0;
    while o >= 0 {
        if o != obj && es.objs[o].cls == OC_PROXY { return proxy_set(es, o, key, v, receiver); }
        if es.objs[o].cls == OC_STRING && string_own_index(es, o, key) { es.set_failed = true; return true; }
        if o != obj && has_elements(es, o) && !key_is_sym(key) {
            let idx = str_index(es, key);
            if idx >= 0 && el_get(es, o, idx).k != VK_HOLE {
                if pv_k(es.objs[o].pv) == VK_BOOL { es.set_failed = true; return true; }
                break;
            }
        }
        let p = own(es, o, key);
        if p >= 0 {
            let pr = es.props[p];
            if (pr.flags & PF_ACCESSOR) != 0 {
                let acc = prop_access(pr);
                if es.accessors[acc].setter < 0 { es.set_failed = true; return true; }
                let r, ok = call1(es, v_obj(es.accessors[acc].setter), receiver, v);
                es.set_failed = false;
                return ok;
            }
            if (pr.flags & PF_WRITE) == 0 { es.set_failed = true; return true; }
            if o == obj && receiver.k == VK_OBJ && receiver.r == obj {
                es.props[p].v = val_pack(v);
                return true;
            }
            break;
        }
        // With a distinct receiver, only a valid integer index
        // supplies a writable inherited property. Invalid numeric
        // indices end the lookup without converting the value.
        if es.objs[o].cls == OC_HOST {
            let i = view_index(es, key);
            if i >= 0 {
                if receiver.k == VK_OBJ && receiver.r == o {
                    let handled, ok = host_set(es, o, key, v, receiver);
                    return ok;
                }
                if i >= typed_len(es, o) { return true; }
                break;
            }
        }
        o = lookup_proto(es, o, key);
        depth += 1;
        if depth > 10000 { break; }
    }
    if receiver.k != VK_OBJ { es.set_failed = true; return true; }
    let r = if isolated_node_key(es, receiver.r, key) { node_properties(es, receiver.r, true) } else { receiver.r };
    if es.objs[r].cls == OC_PROXY { return proxy_receive(es, r, key, v); }
    if es.objs[r].cls == OC_HOST {
        let i = view_index(es, key);
        if i >= 0 {
            if i >= typed_len(es, r) { es.set_failed = true; return true; }
            let handled, ok = host_set(es, r, key, v, receiver);
            return ok;
        }
    }
    if es.objs[r].cls == OC_STRING && string_own_index(es, r, key) { es.set_failed = true; return true; }
    let p = own(es, r, key);
    if p >= 0 {
        if (es.props[p].flags & (PF_ACCESSOR | PF_WRITE)) == PF_WRITE { es.props[p].v = val_pack(v); }
        else { es.set_failed = true; }
        return true;
    }
    if !es.objs[r].extensible { es.set_failed = true; return true; }
    if has_elements(es, r) && !key_is_sym(key) {
        let idx = str_index(es, key);
        if idx >= 0 && (idx <= (es.objs[r].el_len as i64) + 50000000 || el_can_grow_sparse(es, r, idx + 1)) {
            if es.objs[r].cls == OC_ARRAY && idx >= es.objs[r].el_len && pv_r(es.objs[r].pv) != 0 {
                es.set_failed = true; return true;
            }
            el_set(es, r, idx, v);
            return true;
        }
    }
    add_prop(es, r, key, v, PF_DEFAULT);
    return true;
}

recursive fn set(es: Es&, base: Val, key: i64, v: Val) -> bool {
    if private_key(es, key) {
        es.set_failed = false;
        let p = if base.k == VK_OBJ { own_prop(es, base.r, key) } else { -1 };
        if p < 0 { return throw_type(es, "Cannot write private member on this object"); }
        let pr = es.props[p];
        if (pr.flags & PF_ACCESSOR) != 0 {
            let setter = es.accessors[prop_access(pr)].setter;
            if setter < 0 { return throw_type(es, "Private accessor has no setter"); }
            let _, ok = call1(es, v_obj(setter), base, v);
            es.set_failed = false;
            return ok;
        }
        if (pr.flags & PF_WRITE) == 0 { return throw_type(es, "Private method is not writable"); }
        es.props[p].v = val_pack(v);
        return true;
    }
    if base.k == VK_OBJ { return set_on(es, base.r, key, v, base); }
    if is_nullish(base) {
        return throw_null_prop(es, base, key, true);
    }
    // A primitive can reach an inherited setter or a proxy. It cannot
    // retain a new own property when the lookup reaches the end.
    var proto = js_intrinsic(es, P_OBJECT);
    if base.k == VK_STR {
        if key == A_LENGTH || (!key_is_sym(key) && str_index(es, key) >= 0 && str_index(es, key) < es.strs[base.r].len) { es.set_failed = true; return true; }
        proto = js_intrinsic(es, P_STRING);
    }
    if base.k == VK_NUM { proto = js_intrinsic(es, P_NUMBER); }
    if base.k == VK_BOOL { proto = js_intrinsic(es, P_BOOLEAN); }
    if base.k == VK_SYM { proto = js_intrinsic(es, P_SYMBOL); }
    if base.k == VK_BIG { proto = js_intrinsic(es, P_BIGINT); }
    return set_on(es, proto, key, v, base);
}

// A silent [[Set]] failure throws in strict code.
recursive fn set_failure(es: Es&, fi: i64) -> bool {
    es.set_failed = false;
    if (es.tmpls[es.frames[fi].tmpl].flags & TF_STRICT) == 0 { return true; }
    return throw_type(es, "Cannot assign to read only property");
}

recursive fn set_index(es: Es&, base: Val, n: f64, v: Val) -> bool {
    let i = f64_to_index(n);
    if i >= 0 && base.k == VK_OBJ {
        let o = base.r;
        let cls = es.objs[o].cls;
        if cls == OC_ARRAY && direct_array_write(es, o, i) {
            if i <= (es.objs[o].el_len as i64) + 1000000 { el_set(es, o, i, v); return true; }
        } else if cls == OC_HOST && es.objs[o].a != TK_I64 && es.objs[o].a != TK_U64 {
            let x, ok = to_number(es, v);
            if ok { typed_put(es, o, i, x); }
            return ok;
        }
    }
    let k, ok = to_key(es, v_num(n));
    if !ok { return false; }
    return set(es, base, k, v);
}

recursive fn has_property(es: Es&, obj: i64, key: i64) -> bool, bool {
    var o = obj;
    while o >= 0 {
        if es.objs[o].cls == OC_HOST {
            let i = view_index(es, key);
            if i >= 0 { return i < typed_len(es, o), true; }
        }
        if has_own(es, o, key) { return true, true; }
        if es.objs[o].cls == OC_PROXY { return proxy_has(es, o, key); }
        o = lookup_proto(es, o, key);
    }
    return false, true;
}
recursive fn has_own(es: Es&, o: i64, key: i64) -> bool {
    let cls = es.objs[o].cls;
    if (cls == OC_ARRAY || cls == OC_ARGUMENTS) && !key_is_sym(key) {
        let idx = str_index(es, key);
        if idx >= 0 && el_get(es, o, idx).k != VK_HOLE { return true; }
        if key == A_LENGTH && cls == OC_ARRAY { return true; }
    }
    if cls == OC_STRING && !key_is_sym(key) {
        let s: i64 = pv_r(es.objs[o].pv);
        if key == A_LENGTH { return true; }
        let idx = str_index(es, key);
        if idx >= 0 && idx < es.strs[s].len { return true; }
    }
    if cls == OC_HOST {
        let h = host_has_own(es, o, key);
        if h { return true; }
    }
    if cls == OC_NODE && es.objs[o].b > 0 {
        let _v, h, _ok = node_named(es, o, key);
        if h { return true; }
    }
    return own(es, o, key) >= 0;
}

recursive fn delete_prop(es: Es&, obj: i64, key: i64) -> bool {
    let cls = es.objs[obj].cls;
    if cls == OC_HOST {
        let i = view_index(es, key);
        if i >= 0 { return i >= typed_len(es, obj); }
    }
    if (cls == OC_ARRAY || cls == OC_ARGUMENTS) && !key_is_sym(key) {
        let idx = str_index(es, key);
        if idx >= 0 && el_get(es, obj, idx).k != VK_HOLE {
            if pv_k(es.objs[obj].pv) == VK_BOOL { return false; }
            unshare_arg(es, obj, idx, el_get(es, obj, idx));
            el_set(es, obj, idx, v_hole());
            return true;
        }
        if key == A_LENGTH && cls == OC_ARRAY { return false; }
    }
    if cls == OC_STRING && !key_is_sym(key) {
        let index = str_index(es, key);
        if key == A_LENGTH || (index >= 0 && index < es.strs[pv_r(es.objs[obj].pv)].len) { return false; }
    }
    if cls == OC_PROXY { let removed, ok = delete_result(es, obj, key); return removed && ok; }
    if cls == OC_NODE && es.objs[obj].b > 0 {
        let _v, h, _ok = node_named(es, obj, key);
        if h { return false; }
    }
    let p = own(es, obj, key);
    if p >= 0 && (es.props[p].flags & PF_CONF) == 0 { return false; }
    // A caller can request a stackless diagnostic even on a fresh Error.
    // Preserve the internal trace for the prototype getter and debugger.
    if cls == OC_ERROR && key == A_STACK { es.objs[obj].a = 1; }
    if p < 0 { return true; }
    let storage = if isolated_node_key(es, obj, key) { node_properties(es, obj, false) } else { obj };
    remove_prop(es, storage, p);
    return true;
}

// Define an own data property (CreateDataProperty).
recursive fn define_own(es: Es&, obj: i64, key: i64, v: Val, flags: i64) {
    if has_elements(es, obj) && !key_is_sym(key) {
        let idx = str_index(es, key);
        if idx >= 0 && flags == PF_DEFAULT && (idx <= (es.objs[obj].el_len as i64) + 50000000 ||
            el_can_grow_sparse(es, obj, idx + 1)) { el_set(es, obj, idx, v); return; }
        if key == A_LENGTH && es.objs[obj].cls == OC_ARRAY { set_length(es, obj, v); return; }
    }
    if es.objs[obj].callable { materialize(es, obj); }
    let storage = if isolated_node_key(es, obj, key) { node_properties(es, obj, true) } else { obj };
    put_prop(es, storage, key, v, flags);
}

// Own enumerable/all keys in spec order. include: 1 strings, 2 symbols; enum_only.
// Appends keys to es.ktmp. Callers take a mark before and resize back after use.
recursive fn own_keys(es: Es&, obj: i64, strings: bool, symbols: bool, enum_only: bool) -> bool {
    if es.objs[obj].cls == OC_PROXY {
        let start = es.ktmp.len;
        let ok = proxy_own_keys(es, obj, strings, symbols, enum_only);
        if !ok { es.ktmp.resize(start); }
        return ok;
    }
    own_keys_prefix(es, obj, strings, symbols, enum_only, -1);
    return true;
}
// Dense elements already come first in index order. Inspector previews
// only need a prefix and one more key to report overflow.
recursive fn own_keys_prefix(es: Es&, obj: i64, strings: bool, symbols: bool, enum_only: bool, limit: i64) {
    if es.objs[obj].seed_idx >= 0 { seed_materialize_all_props(es, obj); }
    let cls = es.objs[obj].cls;
    if es.objs[obj].callable { materialize(es, obj); }
    if cls == OC_PROXY { own_keys(es, obj, strings, symbols, enum_only); return; }
    if strings {
        let first = es.ktmp.len;
        if cls == OC_ARRAY || cls == OC_ARGUMENTS {
            let ob = es.objs[obj];
            let compact = ob.el_len > ob.el_cap;
            let fill_hole = compact && es.els[ob.el_start] == PV_HOLE;
            if fill_hole && ob.el_cap > 1 {
                // Only modified non-hole entries exist in the compact hash table.
                let buckets = ((ob.el_cap as i64) - 2) >> 1;
                let s0: i64 = ob.el_start;
                var idxs: i64[>..] = [];
                for b in buckets {
                    let at = s0 + 2 + (b << 1);
                    let k = pv_r(es.els[at]);
                    if k != 0 && es.els[at + 1] != PV_HOLE {
                        let idx = ((k as! u32) as i64) - 1;
                        if idx < ob.el_len { idxs.push(idx); }
                    }
                }
                // Insertion sort (usually small) or shell sort for ascending index order.
                var gap = idxs.len >> 1;
                while gap > 0 {
                    for ii in gap..idxs.len {
                        let x = idxs[ii];
                        var j = ii;
                        while j >= gap && idxs[j - gap] > x { idxs[j] = idxs[j - gap]; j -= gap; }
                        idxs[j] = x;
                    }
                    gap = gap >> 1;
                }
                let start = es.ktmp.len;
                for idx in idxs {
                    let k = index_atom(es, idx);
                    es.ktmp.push(k);
                    if limit >= 0 && es.ktmp.len - start >= limit { if ob.count == 0 { return; } break; }
                }
            } else {
                let n: i64 = if fill_hole { 0 } else { ob.el_len };
                let start = es.ktmp.len;
                for i in n {
                    if el_get(es, obj, i).k == VK_HOLE { continue; }
                    let k = index_atom(es, i);
                    es.ktmp.push(k);
                    if limit >= 0 && es.ktmp.len - start >= limit { if ob.count == 0 { return; } break; }
                }
            }
        } else if cls == OC_STRING {
            let s: i64 = pv_r(es.objs[obj].pv);
            for i in es.strs[s].len { let k = index_atom(es, i); es.ktmp.push(k); }
        } else if cls == OC_HOST {
            host_own_keys(es, obj);
        } else if cls == OC_NODE && es.objs[obj].b > 0 {
            node_names(es, obj, enum_only);
        }
        let isolated = cls == OC_NODE && es.fp > 0 && world_off(es.frames[es.fp - 1].world) != 0;
        let storage = if isolated { node_properties(es, obj, false) } else { obj };
        let head = if storage < 0 { -1 } else { es.objs[storage].first as i64 };
        // integer-like named keys first (ascending), then others
        let ist = es.ktmp.len;
        var p = head;
        while p >= 0 {
            let pr = es.props[p];
            if !key_is_sym(pr.key) && (!enum_only || (pr.flags & PF_ENUM) != 0) {
                if str_index(es, pr.key) >= 0 { es.ktmp.push(pr.key); }
            }
            p = pr.next;
        }
        // Merge numeric descriptors with ordinary elements. Host-provided
        // names can include strings and have their own prescribed order.
        let ordered = if has_elements(es, obj) { first } else { ist };
        var i = max(ordered + 1, ist);
        while i < es.ktmp.len {
            let x = es.ktmp[i];
            let xi = str_index(es, x);
            var j = i - 1;
            while j >= ordered && str_index(es, es.ktmp[j]) > xi { es.ktmp[j + 1] = es.ktmp[j]; j -= 1; }
            es.ktmp[j + 1] = x;
            i += 1;
        }
        if !enum_only && (cls == OC_ARRAY || cls == OC_STRING) { es.ktmp.push(A_LENGTH); }
        // The unforgeable location getter is installed on the document itself.
        if isolated && es.objs[obj].b == NODE_DOC {
            let location = atom(es, "location");
            let loc = own_prop(es, obj, location);
            if loc >= 0 && (!enum_only || (es.props[loc].flags & PF_ENUM) != 0) { es.ktmp.push(location); }
        }
        p = head;
        while p >= 0 {
            let pr = es.props[p];
            if !key_is_sym(pr.key) && (!enum_only || (pr.flags & PF_ENUM) != 0) && str_index(es, pr.key) < 0 {
                es.ktmp.push(pr.key);
            }
            p = pr.next;
        }
    }
    if symbols {
        var p = es.objs[obj].first;
        while p >= 0 {
            let pr = es.props[p];
            if key_is_sym(pr.key) && !private_key(es, pr.key) && (!enum_only || (pr.flags & PF_ENUM) != 0) { es.ktmp.push(pr.key); }
            p = pr.next;
        }
    }
}
fn index_atom(es: Es&, i: i64) -> i64 {
    if i < 10 {
        let u: u16[1] = [('0' + i) as u16];
        return atom_units(es, u[..]);
    }
    es.buf.clear();
    format(es.buf, i);
    return atom(es, es.buf[..]);
}
// Is own property enumerable (for keys already known to exist)?
recursive fn check_enumerable(es: Es&, obj: i64, key: i64) -> bool, bool {
    if es.objs[obj].cls != OC_PROXY { return own_enumerable(es, obj, key), true; }
    let d, ok = proxy_get_own_descriptor(es, obj, key);
    if !ok || d.k != VK_OBJ { return false, ok; }
    return truthy(es, descriptor_field(es, d, A_ENUMERABLE)), true;
}
recursive fn own_enumerable(es: Es&, obj: i64, key: i64) -> bool {
    let cls = es.objs[obj].cls;
    if ((cls == OC_ARRAY || cls == OC_ARGUMENTS) && !key_is_sym(key)) {
        let idx = str_index(es, key);
        if idx >= 0 && el_get(es, obj, idx).k != VK_HOLE { return true; }
    }
    if cls == OC_STRING && !key_is_sym(key) && str_index(es, key) >= 0 { return true; }
    if cls == OC_HOST && host_has_own(es, obj, key) { return true; }
    if cls == OC_NODE && es.objs[obj].b > 0 && !key_is_sym(key) && str_index(es, key) >= 0 { return true; }
    if cls == OC_PROXY {
        let d, ok = proxy_get_own_descriptor(es, obj, key);
        if !ok || d.k != VK_OBJ { return false; }
        let e, ok2 = get(es, d, A_ENUMERABLE);
        return ok2 && truthy(es, e);
    }
    let p = own(es, obj, key);
    if p < 0 { return false; }
    return (es.props[p].flags & PF_ENUM) != 0;
}

// ---------------------------------------------------------------------------
// Function objects

fn make_closure(es: Es&, t: i64, env: i64) -> i64 {
    return closure_in_world(es, t, env, es.tmpls[t].world);
}
// OC_FUNC uses pv.k for lazy properties and pv.r for the lexical world.
// Templates, including their bytecode and tier plans, can be shared even
// when callbacks outlive the realm in which they were created.
fn closure_in_world(es: Es&, t: i64, env: i64, world: i64) -> i64 {
    let f = es.tmpls[t].flags;
    var proto = P_FUNCTION;
    if (f & TF_GEN) != 0 { proto = if (f & TF_ASYNC) != 0 { P_ASYNC_GENERATOR_FUNCTION } else { P_GENERATOR_FUNCTION }; }
    else if (f & TF_ASYNC) != 0 { proto = P_ASYNC_FUNCTION; }
    let o = obj_new(es, intrinsic_in(es, world_realm(world), proto), OC_FUNC);
    es.objs[o].a = t;
    es.objs[o].pv = fn_pv(world, false, 0);
    es.objs[o].b = env;
    es.objs[o].callable = true;
    es.objs[o].ctor = (f & (TF_ARROW | TF_METHOD | TF_ASYNC | TF_GEN)) == 0;
    return o;
}
fn make_native(es: Es&, id: i64, name: const u8[:], length: i64) -> i64 {
    let o = obj_new(es, js_intrinsic(es, P_FUNCTION), OC_NATIVE);
    es.objs[o].a = id;
    es.objs[o].callable = true;
    es.objs[o].pv = pv_tag(1, world_make(es.installing_realm, 0) as i32);
    add_prop(es, o, A_LENGTH, v_int(length), PF_CONF);
    add_prop(es, o, A_NAME, v_str(atom(es, name)), PF_CONF);
    return o;
}
fn make_native_anon(es: Es&, id: i64, length: i64) -> i64 {
    let o = obj_new(es, js_intrinsic(es, P_FUNCTION), OC_NATIVE);
    es.objs[o].a = id;
    es.objs[o].callable = true;
    es.objs[o].pv = pv_tag(1, world_make(es.installing_realm, 0) as i32);
    add_prop(es, o, A_LENGTH, v_int(length), PF_CONF);
    add_prop(es, o, A_NAME, v_str(A_EMPTY), PF_CONF);
    return o;
}

// ---------------------------------------------------------------------------
// Calls

// Call helpers for native code.
recursive fn call0(es: Es&, f: Val, this: Val) -> Val, bool {
    let base = es.sp;
    push(es, f); push(es, this);
    return call_at(es, base + 2, 0);
}
recursive fn call1(es: Es&, f: Val, this: Val, a: Val) -> Val, bool {
    let base = es.sp;
    push(es, f); push(es, this); push(es, a);
    return call_at(es, base + 2, 1);
}
recursive fn call2(es: Es&, f: Val, this: Val, a: Val, b: Val) -> Val, bool {
    let base = es.sp;
    push(es, f); push(es, this); push(es, a); push(es, b);
    return call_at(es, base + 2, 2);
}
recursive fn call3(es: Es&, f: Val, this: Val, a: Val, b: Val, c: Val) -> Val, bool {
    let base = es.sp;
    push(es, f); push(es, this); push(es, a); push(es, b); push(es, c);
    return call_at(es, base + 2, 3);
}
// Call with args from an array-like object's elements.
recursive fn call_with_array(es: Es&, f: Val, this: Val, arr: i64) -> Val, bool {
    let base = es.sp;
    push(es, f); push(es, this);
    let n = push_array_args(es, arr);
    return call_at(es, base + 2, n);
}
fn push_array_args(es: Es&, arr: i64) -> i64 {
    let n = es.objs[arr].el_len;
    for i in n {
        var v = el_get(es, arr, i);
        if v.k == VK_HOLE { v = v_undef(); }
        push(es, v);
    }
    return n;
}
// Invoke callee at stack[argbase-2] with this at [argbase-1]; pops all.
recursive fn call_at(es: Es&, argbase: i64, argc: i64) -> Val, bool {
    let ok = invoke(es, argbase, argc, false, v_undef());
    if !ok { es.sp = argbase - 2; return v_undef(), false; }
    let r = pop(es);
    return r, true;
}
recursive fn construct_at(es: Es&, argbase: i64, argc: i64, newtarget: Val) -> Val, bool {
    let ok = invoke(es, argbase, argc, true, newtarget);
    if !ok { es.sp = argbase - 2; return v_undef(), false; }
    return pop(es), true;
}

// Ordinary object creation from constructor's prototype.
// GetFunctionRealm follows transparent wrappers only after the observable
// prototype read. That getter may itself revoke a proxy.
recursive fn constructor_realm(es: Es&, target: i64) -> i64, bool {
    var f = target;
    while es.objs[f].cls == OC_BOUND || es.objs[f].cls == OC_PROXY {
        if es.objs[f].cls == OC_PROXY && es.objs[f].b < 0 { return -1, throw_type(es, "Cannot use a revoked proxy as constructor"); }
        f = es.objs[f].a;
    }
    if es.objs[f].cls == OC_FUNC { return world_realm(fn_world(es.objs[f].pv)), true; }
    if es.objs[f].cls == OC_NATIVE {
        if child_builtin(es.objs[f]) { return world_realm(pv_r(es.objs[f].pv)), true; }
        return 0, true;
    }
    return builtin_world(es), true;
}
recursive fn constructor_proto(es: Es&, newtarget: Val, fallback: i64) -> i64, bool {
    return constructor_proto_for(es, newtarget, fallback, -1);
}
recursive fn constructor_proto_for(es: Es&, newtarget: Val, fallback: i64, f: i64) -> i64, bool {
    if newtarget.k != VK_OBJ { return js_intrinsic(es, fallback), true; }
    let pv, ok = get(es, newtarget, A_PROTOTYPE);
    if !ok { return -1, false; }
    if pv.k == VK_OBJ { return pv.r, true; }
    let r, rok = constructor_realm(es, newtarget.r);
    if !rok { return -1, false; }
    if f >= 0 && is_prelude(es, es.objs[f].a) {
        let marker = es.hidden_syms.get(atom(es, "constructorDefault"));
        if marker {
            let p = own_prop(es, f, key_sym(marker));
            if p >= 0 {
                let key = val_unpack(es.props[p].v);
                let obj = realm_proto(es, r, key.n as! i64);
                if obj >= 0 { return obj, true; }
            }
        }
    }
    return intrinsic_in(es, r, fallback), true;
}
recursive fn ordinary_create_from(es: Es&, newtarget: Val, fallback: i64, cls: i64) -> i64, bool {
    let proto, ok = constructor_proto(es, newtarget, fallback);
    if !ok { return -1, false; }
    return obj_new(es, proto, cls), true;
}

// Set up a bytecode frame for function object f (stack layout ready).
recursive fn enter_frame(es: Es&, f: i64, argbase: i64, argc: i64, construct: bool, newtarget: Val, stop: bool) -> bool {
    let t = es.objs[f].a;
    // A user callback during the first frame's setup makes that result
    // unsuitable as a template for subsequent frames.
    if es.loading_prelude && !is_prelude(es, t) { es.seed_custom = true; }
    var outer_env = es.objs[f].b;
    if outer_env <= -2 {
        outer_env = seed_env_for(es, world_realm(fn_world(es.objs[f].pv)), -2 - outer_env);
        es.objs[f].b = outer_env;
    }
    let env = env_new(es, outer_env, es.tmpls[t].nslots);
    let ev: i64 = es.envs[env].start;
    let flags: i64 = es.tmpls[t].flags;
    var thisv = es.stack[argbase - 1];
    if (flags & TF_ARROW) == 0 {
        if construct {
            if (flags & TF_DERIVED) != 0 { thisv = v_tdz(); }
            else {
                let proto, ok = constructor_proto_for(es, newtarget, P_OBJECT, f);
                if !ok { return false; }
                thisv = v_obj(obj_new(es, proto, OC_PLAIN));
            }
        } else if (flags & TF_STRICT) == 0 && thisv.k != VK_OBJ {
            let world = fn_world(es.objs[f].pv);
            if is_nullish(thisv) { thisv = v_obj(realm_this(es, world)); }
            else {
                let boxed, ok = to_object_in(es, thisv, world_realm(world));
                if !ok { return false; }
                thisv = v_obj(boxed);
            }
        }
        let this_slot: i64 = es.tmpls[t].this_slot;
        if this_slot >= 0 { es.env_vals[ev + this_slot] = val_pack(thisv); }
        if construct {
            let nt_slot: i64 = es.tmpls[t].newtarget_slot;
            if nt_slot >= 0 { es.env_vals[ev + nt_slot] = val_pack(newtarget); }
        }
        let home_slot: i64 = es.tmpls[t].home_slot;
        if home_slot >= 0 && es.objs[f].c >= 0 { es.env_vals[ev + home_slot] = pv_tag(VK_OBJ, es.objs[f].c as i32); }
        let func_slot: i64 = es.tmpls[t].func_slot;
        if func_slot >= 0 { es.env_vals[ev + func_slot] = pv_tag(VK_OBJ, f as i32); }
        let args_slot: i64 = es.tmpls[t].args_slot;
        if args_slot >= 0 {
            let a = obj_new(es, intrinsic_in(es, world_realm(fn_world(es.objs[f].pv)), P_OBJECT), OC_ARGUMENTS);
            el_reserve(es, a, argc);
            let s: i64 = es.objs[a].el_start;
            for i in argc { es.els[s + i] = val_pack(es.stack[argbase + i]); }
            es.objs[a].el_len = argc as u32;
            add_prop(es, a, A_LENGTH, v_int(argc), PF_HIDDEN);
            let r = world_realm(fn_world(es.objs[f].pv));
            add_prop(es, a, key_sym(SYM_ITERATOR), v_obj(intrinsic_in(es, r, P_ARRAY_VALUES)), PF_HIDDEN);
            if (flags & (TF_STRICT | TF_SIMPLE_PARAMS)) == TF_SIMPLE_PARAMS {
                add_prop(es, a, A_CALLEE, v_obj(f), PF_HIDDEN);
            } else {
                let poison = intrinsic_in(es, r, P_THROW_TYPE_ERROR);
                put_accessor(es, a, A_CALLEE, poison, poison, 0);
            }
            es.env_vals[ev + args_slot] = pv_tag(VK_OBJ, a as i32);
        }
    }
    let self_slot: i64 = es.tmpls[t].self_slot;
    if self_slot >= 0 { es.env_vals[ev + self_slot] = pv_tag(VK_OBJ, f as i32); }
    // env_new has already filled missing arguments with undefined.
    let param_start: i64 = es.tmpls[t].param_start;
    if param_start >= 0 {
        let ncopy = min(argc, es.tmpls[t].nparams as i64);
        for i in ncopy { es.env_vals[ev + param_start + i] = val_pack(es.stack[argbase + i]); }
    }
    let fw = fn_world(es.objs[f].pv);
    let cstart: i64 = es.tmpls[t].code_start;
    if es.fp >= es.frames.len {
        es.frames.push(Frame { world: fw, fobj: f, tmpl: t, pc: cstart, base: es.sp, env: env, entry_env: env, argc: argc, args: argbase, hbase: es.hp, construct: construct, newtarget: newtarget, thisv: thisv, stop: stop });
    } else {
        es.frames[es.fp] = Frame { world: fw, fobj: f, tmpl: t, pc: cstart, base: es.sp, env: env, entry_env: env, argc: argc, args: argbase, hbase: es.hp, construct: construct, newtarget: newtarget, thisv: thisv, stop: stop };
    }
    es.fp += 1;
    if es.fp > MAX_JS_FRAMES {
        es.fp -= 1;
        return throw_range(es, "Maximum call stack size exceeded");
    }
    return true;
}

// Generic invocation. On success leaves result at stack (sp = argbase-2 + 1).
recursive fn invoke(es: Es&, argbase: i64, argc: i64, construct: bool, newtarget: Val) -> bool {
    let fv = es.stack[argbase - 2];
    if fv.k != VK_OBJ || !es.objs[fv.r].callable {
        return throw_not_callable(es, fv, construct);
    }
    let f = fv.r;
    if construct && !es.objs[f].ctor {
        return throw_type(es, "value is not a constructor");
    }
    let cls = es.objs[f].cls;
    if cls == OC_FUNC {
        let tf = es.tmpls[es.objs[f].a].flags;
        if (tf & TF_CTOR) != 0 && !construct {
            es.exc = make_realm_error(es, world_realm(fn_world(es.objs[f].pv)), P_TYPE_ERROR, "Class constructor cannot be invoked without 'new'");
            return false;
        }
        if (tf & (TF_GEN | TF_ASYNC)) != 0 {
            return invoke_special(es, f, argbase, argc, tf);
        }
        if !construct && es.depth < 400 && try_leaf(es, es.objs[f].a, argbase, argc) { return true; }
        if !construct {
            let jit_ran, jit_ok = jit_try_call(es, f, argbase, argc);
            if jit_ran { return jit_ok; }
        }
        if !enter_frame(es, f, argbase, argc, construct, newtarget, true) { es.sp = argbase - 2; return false; }
        es.depth += 1;
        if es.depth > 400 {
            es.depth -= 1;
            es.fp -= 1;
            es.sp = argbase - 2;
            return throw_range(es, "Maximum call stack size exceeded");
        }
        let st = run(es, es.fp - 1);
        es.depth -= 1;
        return st == 0;
    }
    if cls == OC_NATIVE {
        var thisv = es.stack[argbase - 1];
        let r, ok = native_call(es, es.objs[f].a, f, thisv, argbase, argc, construct, newtarget);
        es.sp = argbase - 2;
        if !ok { return false; }
        push(es, r);
        return true;
    }
    if cls == OC_BOUND {
        // rebuild args: target, boundThis, boundArgs..., args...
        let target = es.objs[f].a;
        let bs: i64 = es.objs[f].el_start;
        let bn: i64 = es.objs[f].el_len;
        // shift call args right by bn-1 slots, then lay out target, boundThis, boundArgs
        let shift = bn - 1;
        for i in shift { push(es, v_undef()); }
        var i = argc - 1;
        while i >= 0 { es.stack[argbase + shift + i] = es.stack[argbase + i]; i -= 1; }
        let nb = argbase - 2;
        es.stack[nb] = v_obj(target);
        es.stack[nb + 1] = val_unpack(es.els[bs]);
        for j in 1..bn { es.stack[argbase + j - 1] = val_unpack(es.els[bs + j]); }
        es.sp = argbase + shift + argc;
        var nt = newtarget;
        if construct && nt.k == VK_OBJ && nt.r == f { nt = v_obj(target); }
        return invoke(es, nb + 2, bn - 1 + argc, construct, nt);
    }
    if cls == OC_PROXY {
        return proxy_call(es, f, argbase, argc, construct, newtarget);
    }
    return throw_type(es, "not a function");
}

// ---------------------------------------------------------------------------
// Generators and async functions

const GEN_START: i64 = 0;
const GEN_YIELD: i64 = 1;
const GEN_RUNNING: i64 = 2;
const GEN_DONE: i64 = 3;

// Save the top frame (index fi) as a suspended record.
fn suspend_frame(es: Es&, susp: i64) {
    let fi = es.fp - 1;
    let fr = es.frames[fi];
    let lo = fr.args - 2;
    let start = es.saved_stack.len;
    for i in lo..es.sp { es.saved_stack.push(es.stack[i]); }
    let hstart = es.saved_handlers.len;
    var hn = 0;
    var hp = fr.hbase;
    while hp < es.hp {
        let h = es.handlers[hp];
        es.saved_handlers.push(Handler { frame: 0, pc: h.pc, sp: h.sp - lo, env: h.env, is_catch: h.is_catch });
        hn += 1;
        hp += 1;
    }
    es.hp = fr.hbase;
    var f2 = fr;
    f2.base = fr.base - lo;
    f2.args = fr.args - lo;
    f2.stop = false;
    es.susp[susp].frame = f2;
    es.susp[susp].stack_start = start;
    es.susp[susp].stack_len = es.sp - lo;
    es.susp[susp].h_start = hstart;
    es.susp[susp].h_len = hn;
    es.sp = lo;
    es.fp -= 1;
}
// Restore a suspended frame on top of the stack with stop=true.
fn resume_frame(es: Es&, susp: i64) {
    let s = es.susp[susp];
    let lo = es.sp;
    for i in s.stack_len { push(es, es.saved_stack[s.stack_start + i]); }
    var f2 = s.frame;
    f2.base = f2.base + lo;
    f2.args = f2.args + lo;
    f2.stop = true;
    f2.hbase = es.hp;
    if es.fp >= es.frames.len { es.frames.push(f2); } else { es.frames[es.fp] = f2; }
    es.fp += 1;
    for i in s.h_len {
        let h = es.saved_handlers[s.h_start + i];
        let hh = Handler { frame: es.fp - 1, pc: h.pc, sp: h.sp + lo, env: h.env, is_catch: h.is_catch };
        if es.hp < es.handlers.len { es.handlers[es.hp] = hh; } else { es.handlers.push(hh); }
        es.hp += 1;
    }
    if s.stack_start + s.stack_len == es.saved_stack.len { es.saved_stack.resize(s.stack_start); }
    if s.h_start + s.h_len == es.saved_handlers.len { es.saved_handlers.resize(s.h_start); }
    // While the frame runs, what was saved is out of date.
    es.susp[susp].stack_len = 0;
    es.susp[susp].h_len = 0;
}

recursive fn invoke_special(es: Es&, f: i64, argbase: i64, argc: i64, tf: i64) -> bool {
    let sid = es.susp.len;
    es.susp.push(Suspended { frame: Frame { fobj: f, tmpl: 0, pc: 0, base: 0, env: 0, entry_env: 0, argc: 0, args: 0, hbase: 0 }, stack_start: 0, stack_len: 0, h_start: 0, h_len: 0 });
    if (tf & TF_GEN) != 0 {
        // generator: run prologue until GEN_START, then return generator object
        var proto = intrinsic_in(es, world_realm(fn_world(es.objs[f].pv)), P_GENERATOR);
        if (tf & TF_ASYNC) != 0 { proto = intrinsic_in(es, world_realm(fn_world(es.objs[f].pv)), P_ASYNC_GENERATOR); }
        let pv, ok0 = get_from(es, f, A_PROTOTYPE, v_obj(f));
        if !ok0 { es.sp = argbase - 2; return false; }
        if pv.k == VK_OBJ { proto = pv.r; }
        let g = obj_new(es, proto, OC_GENERATOR);
        es.objs[g].a = sid;
        if (tf & TF_ASYNC) != 0 { es.susp[sid].async_gen = true; }
        if !enter_frame(es, f, argbase, argc, false, v_undef(), true) { es.sp = argbase - 2; return false; }
        es.frames[es.fp - 1].gen = sid;
        let st = run(es, es.fp - 1);
        if st == 1 { return false; }
        // suspended at GEN_START
        es.susp[sid].state = GEN_START;
        es.sp = argbase - 2;
        push(es, v_obj(g));
        return true;
    }
    // async function
    let pr = promise_new(es);
    es.susp[sid].promise = pr;
    if !enter_frame(es, f, argbase, argc, false, v_undef(), true) {
        let e = es.exc;
        promise_reject(es, pr, e);
        es.sp = argbase - 2;
        push(es, v_obj(pr));
        return true;
    }
    es.frames[es.fp - 1].gen = sid;
    es.susp[sid].state = GEN_RUNNING;
    let st = run(es, es.fp - 1);
    if st == 0 {
        let v = pop(es);
        es.susp[sid].state = GEN_DONE;
        promise_resolve_val(es, pr, v);
    } else if st == 1 {
        es.susp[sid].state = GEN_DONE;
        let e = es.exc;
        promise_reject(es, pr, e);
    }
    es.sp = argbase - 2;
    push(es, v_obj(pr));
    return true;
}

// A return() completion that reached the generator's edge is a normal return.
fn finish_return(es: Es&, sid: i64, st: i64) -> i64 {
    if st != 1 || es.exc.k != VK_RETSIG { return st; }
    push(es, es.susp[sid].ret);
    es.exc = v_undef();
    return 0;
}
// Resume a generator: mode 0 next, 1 throw, 2 return. Returns status
// (0 completed with value pushed, 1 threw, 2 yielded with value pushed).
recursive fn gen_resume(es: Es&, sid: i64, mode: i64, v: Val) -> i64 {
    let state = es.susp[sid].state;
    if state == GEN_RUNNING { throw_type(es, "Generator is already running"); return 1; }
    if state == GEN_DONE {
        if mode == 1 { es.exc = v; return 1; }
        if mode == 2 { push(es, v); return 0; }
        push(es, v_undef());
        return 0;
    }
    if state == GEN_START && mode != 0 {
        es.susp[sid].state = GEN_DONE;
        if mode == 1 { es.exc = v; return 1; }
        push(es, v);
        return 0;
    }
    resume_frame(es, sid);
    es.susp[sid].state = GEN_RUNNING;
    let fi = es.fp - 1;
    es.frames[fi].gen = sid;
    if state == GEN_YIELD || mode != 0 {
        if mode == 0 { push(es, v); }
        else if mode == 1 {
            es.exc = v;
            es.frames[fi].pc = -1 - es.frames[fi].pc; // signal throw at resume
        } else {
            // return: unwind through finally blocks only
            es.susp[sid].ret = v;
            es.exc = Val { k: VK_RETSIG, r: sid as i32, n: 0.0 };
            es.frames[fi].pc = -1 - es.frames[fi].pc;
        }
    }
    var st = run(es, fi);
    st = finish_return(es, sid, st);
    if st != 2 && st != 3 { es.susp[sid].state = GEN_DONE; }
    return st;
}

// ---------------------------------------------------------------------------
// Promises

const PS_PENDING: i64 = 0;
const PS_FULFILLED: i64 = 1;
const PS_REJECTED: i64 = 2;
// reaction kinds
const RK_FULFILL: i64 = 0;
const RK_REJECT: i64 = 1;
const RK_AWAIT: i64 = 2;      // cap = susp id
// job kinds
const JOB_REACTION: i32 = 0;  // a handler, b argument, c derived promise (obj) or undefined, d kind
const JOB_THENABLE: i32 = 1;  // a promise, b thenable, c then
const JOB_AWAIT: i32 = 2;     // d susp id, a value, b ok flag (bool)
const JOB_CALLBACK: i32 = 3;  // a fn, b arg

fn promise_new(es: Es&) -> i64 {
    let o = obj_new(es, js_intrinsic(es, P_PROMISE), OC_PROMISE);
    let of = realm_now(es) as! i32;
    var r = es.free_promise;
    if r >= 0 {
        es.free_promise = es.promises[r].first;
        es.promises[r] = PromiseRec { realm: of };
    } else {
        r = es.promises.len;
        es.promises.push(PromiseRec { realm: of });
    }
    es.objs[o].a = r;
    return o;
}
fn promise_state(es: const Es&, p: i64) -> i64 { return es.promises[es.objs[p].a].state; }

const TRACE_PROMISE: i64 = 1;
const TRACE_AWAIT: i64 = 2;
const TRACE_MICROTASK: i64 = 3;
const TRACE_NETWORK: i64 = 4;
const TRACE_POSTMESSAGE: i64 = 5;
const TRACE_TASK: i64 = 6;
const TRACE_SLOTS: i64 = 512;
// Capture at registration, even for an unsettled promise. Settlement can
// run in another callback long after the registering function returned.
fn async_schedule(es: Es&, kind: i64) -> i32 {
    let r = realm_now(es);
    if es.realms[r].async_depth == 0 { return 0; }
    var fi = es.fp - 1;
    while fi >= 0 && is_prelude(es, es.frames[fi].tmpl) { fi -= 1; }
    if fi < 0 || es.async_serial == 2147483647 { return es.async_current; }
    var buf: u16[>..] = [];
    push_stack(es, buf, fi);
    if buf.len > 8192 { return es.async_current; }
    let start = es.units.len;
    es.units.append(buf[..]);
    let text = js_tail(es, start);
    es.async_serial += 1;
    let id = es.async_serial;
    let index = ((id as i64) - 1) % TRACE_SLOTS;
    let item = AsyncTrace { id: id, parent: es.async_current, kind: kind, realm: r, text: text };
    if index == es.async_traces.len { es.async_traces.push(item); }
    else { es.async_traces[index] = item; }
    return id;
}
fn enqueue(es: Es&, j: Job) { es.jobs.push(j); }

// Enqueued jobs own their arguments. The old reaction list is no
// longer reachable once the jobs have been copied to the queue.
fn release_reactions(es: Es&, rec: i64) {
    var r = es.promises[rec].first;
    while r >= 0 {
        let next = es.reactions[r].next;
        es.reactions[r] = Reaction { kind: -1, cap: -1, handler: v_undef(), next: es.free_reaction };
        es.free_reaction = r;
        r = next;
    }
    es.promises[rec].first = -1;
    es.promises[rec].last = -1;
}
fn trigger_reactions(es: Es&, p: i64) {
    let rec = es.objs[p].a;
    let st = es.promises[rec].state;
    let v = es.promises[rec].value;
    var r = es.promises[rec].first;
    while r >= 0 {
        let re = es.reactions[r];
        if re.kind == RK_AWAIT {
            var okv = v_bool(st == PS_FULFILLED);
            enqueue(es, Job { kind: JOB_AWAIT, trace: re.trace, a: v, b: okv, c: v_undef(), d: re.cap });
        } else if (re.kind == RK_FULFILL && st == PS_FULFILLED) || (re.kind == RK_REJECT && st == PS_REJECTED) {
            var kind: i64 = 0;
            if st == PS_REJECTED { kind = 1; }
            enqueue(es, Job { kind: JOB_REACTION, trace: re.trace, a: re.handler, b: v, c: v_obj(re.cap), d: kind });
        }
        r = re.next;
    }
    release_reactions(es, rec);
}
fn promise_settle(es: Es&, p: i64, st: i64, v: Val) {
    let rec = es.objs[p].a;
    if es.promises[rec].state != PS_PENDING { return; }
    es.promises[rec].state = st;
    es.promises[rec].value = v;
    if st == PS_REJECTED && !es.promises[rec].handled { es.rejects.push(p); }
    trigger_reactions(es, p);
}
fn promise_reject(es: Es&, p: i64, v: Val) { promise_settle(es, p, PS_REJECTED, v); }
fn promise_fulfill(es: Es&, p: i64, v: Val) { promise_settle(es, p, PS_FULFILLED, v); }

// Resolve a promise with a value (handles thenables).
recursive fn promise_resolve_val(es: Es&, p: i64, v: Val) {
    if v.k == VK_OBJ && v.r == p {
        let e = make_error(es, P_TYPE_ERROR, "Chaining cycle detected for promise");
        promise_reject(es, p, e);
        return;
    }
    if v.k != VK_OBJ { promise_fulfill(es, p, v); return; }
    let then, ok = get(es, v, A_THEN);
    if !ok { let e = es.exc; promise_reject(es, p, e); return; }
    if !is_callable(es, then) { promise_fulfill(es, p, v); return; }
    enqueue(es, Job { kind: JOB_THENABLE, trace: es.async_current, a: v_obj(p), b: v, c: then });
}

fn add_reaction(es: Es&, p: i64, kind: i64, cap: i64, handler: Val, trace: i32) {
    let rec = es.objs[p].a;
    let reaction = Reaction { kind: kind as i32, trace: trace, cap: cap, handler: handler };
    var id = es.free_reaction;
    if id >= 0 {
        es.free_reaction = es.reactions[id].next;
        es.reactions[id] = reaction;
    } else {
        id = es.reactions.len;
        es.reactions.push(reaction);
    }
    let last = es.promises[rec].last;
    if last >= 0 { es.reactions[last].next = id; } else { es.promises[rec].first = id; }
    es.promises[rec].last = id;
}

// promise.then(onF, onR) -> derived promise
recursive fn promise_then(es: Es&, p: i64, onf: Val, onr: Val, derived: i64) {
    let rec = es.objs[p].a;
    es.promises[rec].handled = true;
    let st = es.promises[rec].state;
    let trace = async_schedule(es, TRACE_PROMISE);
    if st == PS_PENDING {
        add_reaction(es, p, RK_FULFILL, derived, onf, trace);
        add_reaction(es, p, RK_REJECT, derived, onr, trace);
        return;
    }
    let v = es.promises[rec].value;
    if st == PS_FULFILLED {
        enqueue(es, Job { kind: JOB_REACTION, trace: trace, a: onf, b: v, c: v_obj(derived), d: 0 });
    } else {
        enqueue(es, Job { kind: JOB_REACTION, trace: trace, a: onr, b: v, c: v_obj(derived), d: 1 });
    }
}

// Coerce a value to a promise (PromiseResolve with %Promise%).
recursive fn to_promise(es: Es&, v: Val) -> i64 {
    if v.k == VK_OBJ && es.objs[v.r].cls == OC_PROMISE && es.objs[v.r].proto == js_intrinsic(es, P_PROMISE) { return v.r; }
    let p = promise_new(es);
    promise_resolve_val(es, p, v);
    return p;
}

// Resolving functions for a promise: native ids with shared "already" record.
recursive fn resolving_functions(es: Es&, p: i64) -> i64, i64 {
    let rec = obj_new(es, -1, OC_PLAIN);
    es.objs[rec].a = 0;
    let res = make_native_anon(es, NATIVE_RESOLVE_FN, 1);
    es.objs[res].b = p;
    es.objs[res].d = rec;
    let rej = make_native_anon(es, NATIVE_REJECT_FN, 1);
    es.objs[rej].b = p;
    es.objs[rej].d = rec;
    return res, rej;
}

// Run one job.
recursive fn run_job(es: Es&, j: Job) {
    if j.kind == JOB_REACTION {
        var derived: i64 = -1;
        if j.c.k == VK_OBJ { derived = j.c.r; }
        if !is_callable(es, j.a) {
            if derived >= 0 {
                if j.d == 0 { promise_resolve_val(es, derived, j.b); } else { promise_reject(es, derived, j.b); }
            }
            return;
        }
        let r, ok = call1(es, j.a, v_undef(), j.b);
        if derived < 0 { return; }
        if ok {
            if es.objs[derived].cls == OC_PROMISE { promise_resolve_val(es, derived, r); }
            else { capability_settle(es, derived, true, r); }
        } else {
            let e = es.exc;
            if es.objs[derived].cls == OC_PROMISE { promise_reject(es, derived, e); }
            else { capability_settle(es, derived, false, e); }
        }
        return;
    }
    if j.kind == JOB_THENABLE {
        let p = j.a.r;
        let res, rej = resolving_functions(es, p);
        let r, ok = call2(es, j.c, j.b, v_obj(res), v_obj(rej));
        if !ok {
            let e = es.exc;
            if es.objs[es.objs[res].d].a == 0 {
                es.objs[es.objs[res].d].a = 1;
                promise_reject(es, p, e);
            }
        }
        return;
    }
    if j.kind == JOB_AWAIT {
        async_resume(es, j.d, j.a, j.b.r != 0);
        return;
    }
    if j.kind == JOB_CALLBACK {
        let r, ok = call1(es, j.a, v_undef(), j.b);
        if !ok { let e = es.exc; host_report(es, e); }
        return;
    }
}
// Non-promise capability objects: {promise, resolve, reject} plain objects.
recursive fn capability_settle(es: Es&, cap: i64, fulfilled: bool, v: Val) {
    var name = A_REJECT_KEY;
    if fulfilled { name = A_RESOLVE_KEY; }
    let f, ok = get_from(es, cap, name, v_obj(cap));
    if ok && is_callable(es, f) { call1(es, f, v_undef(), v); }
}
var A_RESOLVE_KEY: i64 = -1;
var A_REJECT_KEY: i64 = -1;

recursive fn run_microtasks(es: Es&) {
    if es.in_jobs { return; }
    es.in_jobs = true;
    let parent = es.async_current;
    let before = heap_mark(es);
    var limit = task_limit(es);
    while es.job_head < es.jobs.len {
        if gc_weight(es) >= limit && !es.gc_host && !es.loading_prelude && es.gc_floor > 0 {
            let left = es.jobs.len - es.job_head;
            for i in left { es.jobs[i] = es.jobs[es.job_head + i]; }
            es.jobs.resize(left);
            es.job_head = 0;
            limit = gc_task(es, before);
        }
        let j = es.jobs[es.job_head];
        es.job_head += 1;
        es.async_current = j.trace;
        run_job(es, j);
        if es.job_head == es.jobs.len { es.jobs.clear(); es.job_head = 0; }
    }
    es.async_current = parent;
    es.in_jobs = false;
}

// Await: suspend the current async frame (top) on value v.
recursive fn async_await(es: Es&, v: Val) {
    let fi = es.fp - 1;
    let sid = es.frames[fi].gen;
    let p = to_promise(es, v);
    es.promises[es.objs[p].a].handled = true;
    let trace = async_schedule(es, TRACE_AWAIT);
    suspend_frame(es, sid);
    es.susp[sid].state = GEN_YIELD;
    add_reaction_await(es, p, sid, trace);
}
fn add_reaction_await(es: Es&, p: i64, sid: i64, trace: i32) {
    let rec = es.objs[p].a;
    let st = es.promises[rec].state;
    if st == PS_PENDING { add_reaction(es, p, RK_AWAIT, sid, v_undef(), trace); return; }
    enqueue(es, Job { kind: JOB_AWAIT, trace: trace, a: es.promises[rec].value, b: v_bool(st == PS_FULFILLED), c: v_undef(), d: sid });
}
recursive fn debug_pause_rejection(es: Es&, p: i64, reason: Val) {
    if es.debug_silent || es.in_pause_loop || es.fp <= 0 || is_prelude(es, es.frames[es.fp - 1].tmpl) { return; }
    let r = world_realm(es.frames[es.fp - 1].world);
    let mode = es.realms[r].debug_mask;
    if (mode & 6) == 0 { return; }
    let handled = p >= 0 && es.objs[p].cls == OC_PROMISE && es.promises[es.objs[p].a].handled;
    if (mode & (if handled { 2 } else { 4 })) == 0 { return; }
    let saved = es.exc;
    es.exc = reason;
    host_pause(es, true, true, if handled { 1 } else { 0 }, -1);
    es.exc = saved;
}
fn source_url(es: Es&, start: i64, end: i64) -> i64 {
    let tag: const u8[:] = "# sourceURL=";
    var i = end - tag.len;
    let lo = max(start, end - 512);
    while i >= lo {
        var hit = true;
        for c, k in tag { if es.src[i + k] != c { hit = false; break; } }
        if hit && i >= start + 2 && es.src[i - 1] == 47 && es.src[i - 2] == 47 {
            let a = i + tag.len;
            var z = a;
            while z < end && es.src[z] > 32 { z += 1; }
            if z > a { return str_new(es, es.src[a..z]); }
        }
        i -= 1;
    }
    return es.src_url;
}
fn debug_mark_at(es: const Es&, pc: i64) -> i64 {
    var lo: i64 = 0;
    var hi = es.mark_pc.len;
    while lo < hi {
        let mid = (lo + hi) >> 1;
        if es.mark_pc[mid] < pc { lo = mid + 1; } else { hi = mid; }
    }
    if lo < es.mark_pc.len && es.mark_pc[lo] == pc { return lo; }
    return -1;
}
fn debug_step_check(es: Es&, fi: i64, pc: i64) -> bool {
    if es.in_pause_loop || is_prelude(es, es.frames[fi].tmpl) { return false; }
    if es.debug_step == 5 { return pc == es.debug_step_pc; }
    if es.debug_step == 2 && es.fp > es.debug_step_fp { return false; }
    if es.debug_step == 3 && es.fp >= es.debug_step_fp { return false; }
    let mi = debug_mark_at(es, pc);
    if mi < 0 { return false; }
    if es.debug_step == 4 { return true; }
    if pc == es.debug_skip_once_pc { return false; }
    let k, line, col = source_place(es, es.mark_pos[mi]);
    if k < 0 { return false; }
    if (es.debug_step == 1 || es.debug_step == 2) && es.fp == es.debug_step_fp &&
       k == es.debug_step_file && line == es.debug_step_line && col == es.debug_step_col {
        return false;
    }
    return true;
}

recursive fn async_resume(es: Es&, sid: i64, v: Val, ok: bool) {
    if es.susp[sid].async_gen {
        async_gen_resume_await(es, sid, v, ok);
        return;
    }
    let base_sp = es.sp;
    resume_frame(es, sid);
    es.susp[sid].state = GEN_RUNNING;
    let fi = es.fp - 1;
    es.frames[fi].gen = sid;
    if ok { push(es, v); } else { es.exc = v; es.frames[fi].pc = -1 - es.frames[fi].pc; }
    let st = run(es, fi);
    let pr = es.susp[sid].promise;
    if st == 0 {
        let r = pop(es);
        es.susp[sid].state = GEN_DONE;
        promise_resolve_val(es, pr, r);
    } else if st == 1 {
        es.susp[sid].state = GEN_DONE;
        let e = es.exc;
        promise_reject(es, pr, e);
    }
    es.sp = base_sp;
}

// ---------------------------------------------------------------------------
// Async generators (simplified: requests queue in order)


recursive fn async_gen_enqueue(es: Es&, g: i64, mode: i64, v: Val) -> i64 {
    let sid = es.objs[g].a;
    let pr = promise_new(es);
    // store request as a small array object [mode, value, promise]
    let req = array_new(es);
    el_push(es, req, v_int(mode));
    el_push(es, req, v);
    el_push(es, req, v_obj(pr));
    if es.susp[sid].queue_first < 0 {
        let q = array_new(es);
        es.susp[sid].queue_first = q;
    }
    el_push(es, es.susp[sid].queue_first, v_obj(req));
    if es.susp[sid].state != GEN_RUNNING && es.susp[sid].promise < 0 {
        async_gen_drain(es, sid);
    }
    return pr;
}
recursive fn async_gen_drain(es: Es&, sid: i64) {
    loop {
        let q = es.susp[sid].queue_first;
        if q < 0 { return; }
        var head = es.objs[q].d;
        if head < 0 { head = 0; }
        if head >= es.objs[q].el_len { return; }
        if es.susp[sid].state == GEN_RUNNING || es.susp[sid].promise >= 0 { return; }
        let req: i64 = pv_r(es.els[es.objs[q].el_start + head]);
        let mode = pv_num(es.els[es.objs[req].el_start]) as! i64;
        let v = val_unpack(es.els[es.objs[req].el_start + 1]);
        let pr: i64 = pv_r(es.els[es.objs[req].el_start + 2]);
        es.objs[q].d = head + 1;
        es.susp[sid].promise = pr;
        let base_sp = es.sp;
        let st = gen_resume(es, sid, mode, v);
        async_gen_after(es, sid, st, base_sp);
    }
}
recursive fn async_gen_after(es: Es&, sid: i64, st: i64, base_sp: i64) {
    let pr = es.susp[sid].promise;
    if st == 3 { es.sp = base_sp; return; } // awaiting
    if st == 2 {
        let v = pop(es);
        if pr >= 0 { promise_resolve_val(es, pr, iter_result(es, v, false)); }
    } else if st == 0 {
        let v = pop(es);
        if pr >= 0 { promise_resolve_val(es, pr, iter_result(es, v, true)); }
    } else {
        let e = es.exc;
        if pr >= 0 { promise_reject(es, pr, e); }
    }
    es.susp[sid].promise = -1;
    es.sp = base_sp;
}
recursive fn async_gen_resume_await(es: Es&, sid: i64, v: Val, ok: bool) {
    let base_sp = es.sp;
    resume_frame(es, sid);
    es.susp[sid].state = GEN_RUNNING;
    let fi = es.fp - 1;
    es.frames[fi].gen = sid;
    if ok { push(es, v); } else { es.exc = v; es.frames[fi].pc = -1 - es.frames[fi].pc; }
    var st = run(es, fi);
    st = finish_return(es, sid, st);
    if st != 2 && st != 3 { es.susp[sid].state = GEN_DONE; }
    if st == 2 { es.susp[sid].state = GEN_YIELD; }
    async_gen_after(es, sid, st, base_sp);
    async_gen_drain(es, sid);
}

fn iter_result(es: Es&, v: Val, done: bool) -> Val {
    let o = plain_obj(es);
    add_prop(es, o, A_VALUE, v, PF_DEFAULT);
    add_prop(es, o, A_DONE, v_bool(done), PF_DEFAULT);
    return v_obj(o);
}

// ---------------------------------------------------------------------------
// Iteration helpers

// GetIterator: returns iterator object and next method.
recursive fn get_iterator(es: Es&, v: Val) -> Val, Val, bool {
    if v.k == VK_OBJ && es.objs[v.r].cls == OC_ARRAY && array_iter_pristine(es, v.r) {
        let it = obj_new(es, js_intrinsic(es, P_ARRAY_ITER), OC_ITER);
        es.objs[it].a = ITK_ARRAY_VALUES;
        es.objs[it].b = v.r;
        es.objs[it].c = 0;
        return v_obj(it), v_obj(NATIVE_ITER_NEXT_OBJ), true;
    }
    let m, ok = get(es, v, key_sym(SYM_ITERATOR));
    if !ok { return v_undef(), v_undef(), false; }
    if !is_callable(es, m) {
        throw_not_iterable(es, v);
        return v_undef(), v_undef(), false;
    }
    return iterator_from_method(es, v, m);
}
recursive fn iterator_from_method(es: Es&, v: Val, m: Val) -> Val, Val, bool {
    let it, ok2 = call0(es, m, v);
    if !ok2 { return v_undef(), v_undef(), false; }
    if it.k != VK_OBJ { throw_type(es, "Result of the Symbol.iterator method is not an object"); return v_undef(), v_undef(), false; }
    let nx, ok3 = get(es, it, A_NEXT);
    if !ok3 { return v_undef(), v_undef(), false; }
    return it, nx, true;
}
var NATIVE_ITER_NEXT_OBJ: i64 = -1;
var ARRAY_VALUES_FN: i64 = -1;
fn array_iter_pristine(es: Es&, a: i64) -> bool {
    if es.objs[a].proto != P_ARRAY || !plain_array_prototypes(es) || indexed_properties(es, a) { return false; }
    if (es.objs[a].count > 0 || es.objs[a].seed_idx >= 0) && own_prop(es, a, key_sym(SYM_ITERATOR)) >= 0 { return false; }
    let p = own_prop(es, P_ARRAY, key_sym(SYM_ITERATOR));
    return p >= 0 && es.props[p].v == pv_tag(VK_OBJ, ARRAY_VALUES_FN as i32);
}

recursive fn get_async_iterator(es: Es&, v: Val) -> Val, Val, bool {
    let m, ok = get(es, v, key_sym(SYM_ASYNC_ITERATOR));
    if !ok { return v_undef(), v_undef(), false; }
    if is_nullish(m) { return get_iterator(es, v); }
    let it, ok2 = call0(es, m, v);
    if !ok2 { return v_undef(), v_undef(), false; }
    let nx, ok3 = get(es, it, A_NEXT);
    if !ok3 { return v_undef(), v_undef(), false; }
    return it, nx, true;
}

const ITK_ARRAY_VALUES: i64 = 0;
const ITK_ARRAY_KEYS: i64 = 1;
const ITK_ARRAY_ENTRIES: i64 = 2;
const ITK_MAP_ENTRIES: i64 = 3;
const ITK_MAP_KEYS: i64 = 4;
const ITK_MAP_VALUES: i64 = 5;
const ITK_SET_VALUES: i64 = 6;
const ITK_SET_ENTRIES: i64 = 7;
const ITK_STRING: i64 = 8;
const ITK_REGEXP: i64 = 9;
const ITK_DONE: i64 = 99;

// Step a built-in iterator: returns value, done, ok.
recursive fn builtin_iter_step(es: Es&, it: i64) -> Val, bool, bool {
    let kind = es.objs[it].a;
    if kind == ITK_DONE { return v_undef(), true, true; }
    if kind <= ITK_ARRAY_ENTRIES {
        let target = es.objs[it].b;
        let i = es.objs[it].c;
        var len: i64 = 0;
        if has_elements(es, target) && es.objs[target].cls == OC_ARRAY { len = es.objs[target].el_len; }
        else if es.objs[target].cls == OC_HOST {
            // Array iterators over views recheck the backing buffer on
            // each step, even when created via Array.prototype.values.
            if typed_lost(es, target) {
                return v_undef(), true, throw_type(es, "Cannot iterate an out-of-bounds typed array");
            }
            len = typed_len(es, target);
        }
        else {
            let lv, ok = get_from(es, target, A_LENGTH, v_obj(target));
            if !ok { return v_undef(), true, false; }
            let ln, ok2 = to_number(es, lv);
            if !ok2 { return v_undef(), true, false; }
            len = ln as! i64;
        }
        if i >= len { es.objs[it].a = ITK_DONE; return v_undef(), true, true; }
        es.objs[it].c = i + 1;
        if kind == ITK_ARRAY_KEYS { return v_int(i), false, true; }
        let v, ok = get_index(es, v_obj(target), i as f64);
        if !ok { return v_undef(), true, false; }
        if kind == ITK_ARRAY_VALUES { return v, false, true; }
        let pair = array_new(es);
        el_push(es, pair, v_int(i));
        el_push(es, pair, v);
        return v_obj(pair), false, true;
    }
    if kind >= ITK_MAP_ENTRIES && kind <= ITK_SET_ENTRIES {
        let tab = es.objs[it].b;
        var e = es.objs[it].c;
        if e == -2 { e = es.maptabs[tab].first; }
        else if e >= 0 { e = es.mapents[e].next; }
        else { es.objs[it].a = ITK_DONE; return v_undef(), true, true; }
        while e >= 0 && !es.mapents[e].live { e = es.mapents[e].next; }
        if e < 0 { es.objs[it].a = ITK_DONE; es.objs[it].c = -1; return v_undef(), true, true; }
        es.objs[it].c = e;
        let ent = es.mapents[e];
        if kind == ITK_MAP_KEYS || kind == ITK_SET_VALUES { return val_unpack(ent.key), false, true; }
        if kind == ITK_MAP_VALUES { return val_unpack(ent.v), false, true; }
        let pair = array_new(es);
        let ek = val_unpack(ent.key);
        el_push(es, pair, ek);
        if kind == ITK_SET_ENTRIES { el_push(es, pair, ek); } else { el_push(es, pair, val_unpack(ent.v)); }
        return v_obj(pair), false, true;
    }
    if kind == ITK_STRING {
        let s = es.objs[it].b;
        let i = es.objs[it].c;
        let len = es.strs[s].len;
        if i >= len { es.objs[it].a = ITK_DONE; return v_undef(), true, true; }
        var n = 1;
        let u = es.units[es.strs[s].start + i];
        if u >= 0xD800 && u < 0xDC00 && i + 1 < len {
            let u2 = es.units[es.strs[s].start + i + 1];
            if u2 >= 0xDC00 && u2 < 0xE000 { n = 2; }
        }
        es.objs[it].c = i + n;
        return v_str(str_slice(es, s, i, i + n)), false, true;
    }
    if kind == ITK_REGEXP {
        return regexp_iter_step(es, it);
    }
    return v_undef(), true, true;
}

// Step an iterator record: value, done, ok.
recursive fn iter_step(es: Es&, it: Val, nx: Val) -> Val, bool, bool {
    if nx.k == VK_OBJ && nx.r == NATIVE_ITER_NEXT_OBJ && it.k == VK_OBJ && es.objs[it.r].cls == OC_ITER {
        return builtin_iter_step(es, it.r);
    }
    if it.k == VK_OBJ && es.objs[it.r].cls == OC_GENERATOR && nx.k == VK_OBJ && nx.r == NATIVE_GEN_NEXT_OBJ && !es.susp[es.objs[it.r].a].async_gen {
        let base = es.sp;
        let st = gen_resume(es, es.objs[it.r].a, 0, v_undef());
        if st == 1 { es.sp = base; return v_undef(), true, false; }
        let v = pop(es);
        es.sp = base;
        if st == 2 { return v, false, true; }
        return v_undef(), true, true;
    }
    let r, ok = call0(es, nx, it);
    if !ok { return v_undef(), true, false; }
    if r.k != VK_OBJ { throw_type(es, "Iterator result is not an object"); return v_undef(), true, false; }
    let d, ok2 = get(es, r, A_DONE);
    if !ok2 { return v_undef(), true, false; }
    if truthy(es, d) { return v_undef(), true, true; }
    let v, ok3 = get(es, r, A_VALUE);
    if !ok3 { return v_undef(), true, false; }
    return v, false, true;
}
var NATIVE_GEN_NEXT_OBJ: i64 = -1;

recursive fn iter_close(es: Es&, it: Val) -> bool {
    if it.k != VK_OBJ { return true; }
    let cls = es.objs[it.r].cls;
    if cls == OC_ITER { es.objs[it.r].a = ITK_DONE; return true; }
    let m, ok = get(es, it, A_RETURN);
    if !ok { return false; }
    if !is_callable(es, m) { return true; }
    let r, ok2 = call0(es, m, it);
    return ok2;
}

// Collect an iterable into a new array.
recursive fn iterable_to_array(es: Es&, v: Val) -> i64, bool {
    if v.k == VK_OBJ && es.objs[v.r].cls == OC_ARRAY && array_iter_pristine(es, v.r) {
        let src = v.r;
        let a = array_new(es);
        let n: i64 = es.objs[src].el_len;
        // Copy the physical span, including the override table. Array
        // iteration converts missing elements to explicit undefined.
        let count = min(n, es.objs[src].el_cap as i64);
        el_reserve(es, a, count);
        if count < n { es.objs[a].el_cap = count as u32; }
        let ds: i64 = es.objs[a].el_start;
        let ss: i64 = es.objs[src].el_start;
        for i in count {
            var x = es.els[ss + i];
            if x == PV_HOLE { x = PV_UNDEF; }
            es.els[ds + i] = x;
        }
        es.objs[a].el_len = n as u32;
        return a, true;
    }
    let it, nx, ok = get_iterator(es, v);
    if !ok { return -1, false; }
    let a = array_new(es);
    loop {
        let x, done, ok2 = iter_step(es, it, nx);
        if !ok2 { return -1, false; }
        if done { break; }
        el_push(es, a, x);
    }
    return a, true;
}

// ---------------------------------------------------------------------------
// Operators

// A decimal string created by JS addition, interpolation or String() is
// temporary unless retained, interned as a key or reused from the cache.
recursive fn js_conversion_text(es: Es&, v: Val) -> i64, bool {
    if v.k != VK_NUM || es.gc_floor == 0 { return to_string(es, v); }
    return number_text(es, v.n, true), true;
}
recursive fn op_add(es: Es&, a: Val, b: Val) -> Val, bool {
    if a.k == VK_NUM && b.k == VK_NUM { return v_num(a.n + b.n), true; }
    if a.k == VK_STR && b.k == VK_STR { return v_str(str_concat(es, a.r, b.r)), true; }
    let pa, ok1 = to_primitive(es, a, 0);
    if !ok1 { return v_undef(), false; }
    let pb, ok2 = to_primitive(es, b, 0);
    if !ok2 { return v_undef(), false; }
    if pa.k == VK_STR || pb.k == VK_STR {
        let sa, ok3 = js_conversion_text(es, pa);
        if !ok3 { return v_undef(), false; }
        let sb, ok4 = js_conversion_text(es, pb);
        if !ok4 { return v_undef(), false; }
        return v_str(str_concat(es, sa, sb)), true;
    }
    if pa.k == VK_BIG && pb.k == VK_BIG { return big_add(es, pa.r, pb.r, false), true; }
    if pa.k == VK_BIG || pb.k == VK_BIG { throw_type(es, MIX_ERROR); return v_undef(), false; }
    let na, ok5 = to_number(es, pa);
    if !ok5 { return v_undef(), false; }
    let nb, ok6 = to_number(es, pb);
    if !ok6 { return v_undef(), false; }
    return v_num(na + nb), true;
}

fn fmod(a: f64, b: f64) -> f64 {
    let ia = f64_to_pos_uint52(a);
    let ib = f64_to_pos_uint52(b);
    if ia >= 0 && ib > 0 { return (ia % ib) as f64; }
    if b == 0.0 || a != a || b != b || a - a != 0.0 { return 0.0 / 0.0; }
    if b - b != 0.0 { return a; }
    if a == 0.0 { return a; }
    var x = abs_f(a);
    let y = abs_f(b);
    let ix = f64_to_pos_uint52(x);
    let iy = f64_to_pos_uint52(y);
    if ix >= 0 && iy > 0 {
        x = (ix % iy) as f64;
    } else if x < 9007199254740992.0 && y < 9007199254740992.0 && trunc_f(x) == x && trunc_f(y) == y {
        let r = (x as! i64) % (y as! i64);
        x = r as f64;
    } else {
        // long division: each difference is exact
        let half = x * 0.5;
        var t = y;
        while t <= half { t *= 2.0; }
        while t >= y {
            if x >= t { x -= t; }
            t *= 0.5;
        }
    }
    if a < 0.0 { return -x; }
    return x;
}
fn abs_f(x: f64) -> f64 { if x < 0.0 { return -x; } return x; }

// A number or a BigInt.
recursive fn to_numeric(es: Es&, v: Val) -> Val, bool {
    if v.k == VK_NUM || v.k == VK_BIG { return v, true; }
    let p, ok = to_primitive(es, v, 1);
    if !ok { return v_undef(), false; }
    if p.k == VK_BIG { return p, true; }
    let n, ok2 = to_number(es, p);
    return v_num(n), ok2;
}
fn big_arith(es: Es&, op: i64, a: i64, b: i64) -> Val, bool {
    match op {
        OP_SUB => { return big_add(es, a, b, true), true; },
        OP_MUL => { return big_mul(es, a, b), true; },
        OP_DIV, OP_MOD => {
            if big_zero(es, b) { throw_range(es, "Division by zero"); return v_undef(), false; }
            return big_div(es, a, b, op == OP_MOD), true;
        },
        OP_EXP => {
            if big_neg(es, b) { throw_range(es, "Exponent must be positive"); return v_undef(), false; }
            var n = big_to_num(es, b);
            if n > 1000000.0 { throw_range(es, "Maximum BigInt size exceeded"); return v_undef(), false; }
            var e = n as! i64;
            var base = a;
            var r = big_one(es);
            while e > 0 {
                if (e & 1) == 1 { let t = big_mul(es, r, base); r = t.r; }
                e = e >> 1;
                if e > 0 { let t = big_mul(es, base, base); base = t.r; }
            }
            return v_big(r), true;
        },
        OP_SHL, OP_SAR => {
            let n = big_to_num(es, b);
            if abs_f(n) > 1073741824.0 {
                if (op == OP_SHL) == (n > 0.0) && !big_zero(es, a) { throw_range(es, "Maximum BigInt size exceeded"); return v_undef(), false; }
                if big_neg(es, a) { return v_big(atom(es, "-1")), true; }
                return v_big(atom(es, "0")), true;
            }
            if op == OP_SHL { return big_shift(es, a, n as! i64), true; }
            return big_shift(es, a, -(n as! i64)), true;
        },
        OP_SHR => { throw_type(es, "BigInts have no unsigned right shift, use >> instead"); return v_undef(), false; },
        OP_BAND => { return big_bits(es, 0, a, b), true; },
        OP_BOR => { return big_bits(es, 1, a, b), true; },
        OP_BXOR => { return big_bits(es, 2, a, b), true; },
        _ => { return v_undef(), true; },
    }
}
recursive fn op_arith(es: Es&, op: i64, a: Val, b: Val) -> Val, bool {
    var x: f64 = 0.0;
    var y: f64 = 0.0;
    if a.k == VK_NUM && b.k == VK_NUM { x = a.n; y = b.n; }
    else {
        let pa, ok1 = to_numeric(es, a);
        if !ok1 { return v_undef(), false; }
        let pb, ok2 = to_numeric(es, b);
        if !ok2 { return v_undef(), false; }
        if pa.k == VK_BIG && pb.k == VK_BIG { let r, ok3 = big_arith(es, op, pa.r, pb.r); return r, ok3; }
        if pa.k == VK_BIG || pb.k == VK_BIG { throw_type(es, MIX_ERROR); return v_undef(), false; }
        x = pa.n; y = pb.n;
    }
    match op {
        OP_SUB => { return v_num(x - y), true; },
        OP_MUL => { return v_num(x * y), true; },
        OP_DIV => { return v_num(x / y), true; },
        OP_MOD => { return v_num(fmod(x, y)), true; },
        OP_EXP => { return v_num(js_pow(x, y)), true; },
        OP_SHL => { return v_int(to_int32((to_int32(x) << (to_uint32(y) & 31)) as f64)), true; },
        OP_SAR => { return v_int(to_int32(x) >> (to_uint32(y) & 31)), true; },
        OP_SHR => { return v_num((to_uint32(x) >> (to_uint32(y) & 31)) as f64), true; },
        OP_BAND => { return v_int(to_int32(x) & to_int32(y)), true; },
        OP_BOR => { return v_int(to_int32(x) | to_int32(y)), true; },
        OP_BXOR => { return v_int(to_int32(x) ^ to_int32(y)), true; },
        _ => { return v_undef(), true; },
    }
}
fn js_pow(x: f64, y: f64) -> f64 {
    if y != y { return 0.0 / 0.0; }
    if y == 0.0 { return 1.0; }
    return m_pow(x, y);
}

// Relational comparison a < b: returns 1 true, 0 false, -1 undefined (NaN).
recursive fn op_less(es: Es&, a: Val, b: Val, left_first: bool) -> i64, bool {
    var pa = a;
    var pb = b;
    if left_first {
        let x, ok = to_primitive(es, a, 1);
        if !ok { return 0, false; }
        let y, ok2 = to_primitive(es, b, 1);
        if !ok2 { return 0, false; }
        pa = x; pb = y;
    } else {
        let y, ok2 = to_primitive(es, b, 1);
        if !ok2 { return 0, false; }
        let x, ok = to_primitive(es, a, 1);
        if !ok { return 0, false; }
        pa = x; pb = y;
    }
    if pa.k == VK_STR && pb.k == VK_STR {
        if str_cmp(es, pa.r, pb.r) < 0 { return 1, true; }
        return 0, true;
    }
    if pa.k == VK_BIG || pb.k == VK_BIG {
        // strings beside a BigInt are read as one
        if pa.k == VK_STR { let s = big_parse(es, pa.r); if s < 0 { return -1, true; } pa = v_big(s); }
        if pb.k == VK_STR { let s = big_parse(es, pb.r); if s < 0 { return -1, true; } pb = v_big(s); }
        var c: i64 = 0;
        if pa.k == VK_BIG && pb.k == VK_BIG { c = big_compare(es, pa.r, pb.r); }
        else if pa.k == VK_BIG {
            let y, ok4 = to_number(es, pb);
            if !ok4 { return 0, false; }
            c = big_vs_num(es, pa.r, y);
        } else {
            let x, ok4 = to_number(es, pa);
            if !ok4 { return 0, false; }
            c = big_vs_num(es, pb.r, x);
            if c != 2 { c = -c; }
        }
        if c == 2 { return -1, true; }
        if c < 0 { return 1, true; }
        return 0, true;
    }
    let x, ok3 = to_number(es, pa);
    if !ok3 { return 0, false; }
    let y, ok4 = to_number(es, pb);
    if !ok4 { return 0, false; }
    if x != x || y != y { return -1, true; }
    if x < y { return 1, true; }
    return 0, true;
}

recursive fn op_compare(es: Es&, op: i64, a: Val, b: Val) -> Val, bool {
    if a.k == VK_NUM && b.k == VK_NUM {
        return v_bool(number_compare(op, a.n, b.n)), true;
    }
    if op == OP_LT {
        let r, ok = op_less(es, a, b, true);
        return v_bool(r == 1), ok;
    }
    if op == OP_GT {
        let r, ok = op_less(es, b, a, false);
        return v_bool(r == 1), ok;
    }
    if op == OP_LE {
        let r, ok = op_less(es, b, a, false);
        return v_bool(r == 0), ok;
    }
    let r, ok = op_less(es, a, b, true);
    return v_bool(r == 0), ok;
}

recursive fn ordinary_has_instance(es: Es&, c: Val, o: Val) -> bool, bool {
    if !is_callable(es, c) { return false, true; }
    if es.objs[c.r].cls == OC_BOUND {
        return instance_of(es, o, v_obj(es.objs[c.r].a));
    }
    if o.k != VK_OBJ { return false, true; }
    let pv, ok = get(es, c, A_PROTOTYPE);
    if !ok { return false, false; }
    if pv.k != VK_OBJ { throw_type(es, "Function has non-object prototype in instanceof check"); return false, false; }
    return has_prototype(es, o.r, pv.r);
}
recursive fn instance_of(es: Es&, o: Val, c: Val) -> bool, bool {
    if c.k != VK_OBJ { throw_type(es, "Right-hand side of 'instanceof' is not an object"); return false, false; }
    let h, ok = get(es, c, key_sym(SYM_HAS_INSTANCE));
    if !ok { return false, false; }
    if !is_nullish(h) && !(h.k == VK_OBJ && h.r == FN_HAS_INSTANCE_OBJ) {
        let r, ok2 = call1(es, h, c, o);
        if !ok2 { return false, false; }
        return truthy(es, r), true;
    }
    if !is_callable(es, c) { throw_type(es, "Right-hand side of 'instanceof' is not callable"); return false, false; }
    return ordinary_has_instance(es, c, o);
}
var FN_HAS_INSTANCE_OBJ: i64 = -1;

// ---------------------------------------------------------------------------
// for-in enumeration

recursive fn for_in_keys(es: Es&, v: Val) -> i64, bool {
    let a = array_new(es);
    if is_nullish(v) { return a, true; }
    let o0, ok = to_object(es, v);
    if !ok { return -1, false; }
    // keys seen so far are tracked in es.ktmp above the mark
    let mark = es.ktmp.len;
    var o = o0;
    while o >= 0 {
        if o != o0 && es.objs[o].cls == OC_PLAIN && es.objs[o].proto < 0 {
            var p = es.objs[o].first;
            var has_enum = false;
            while p >= 0 {
                if (es.props[p].flags & PF_ENUM) != 0 { has_enum = true; break; }
                p = es.props[p].next;
            }
            if !has_enum { break; }
        }
        let st = es.ktmp.len;
        if !own_keys(es, o, true, false, false) { es.ktmp.resize(mark); return -1, false; }
        let en = es.ktmp.len;
        for ki in st..en {
            let k = es.ktmp[ki];
            var dup = false;
            for j in mark..st { if es.ktmp[j] == k { dup = true; break; } }
            if !dup && (o != o0 || es.objs[o].cls != OC_PLAIN) {
                for j in st..ki { if es.ktmp[j] == k { dup = true; break; } }
            }
            if dup { continue; }
            let visible, found = check_enumerable(es, o, k);
            if !found { es.ktmp.resize(mark); return -1, false; }
            if visible { el_push(es, a, v_str(k)); }
        }
        if es.objs[o].cls == OC_PROXY {
            let pv, ok2 = proxy_get_proto(es, o);
            o = -1;
            if !ok2 { es.ktmp.resize(mark); return -1, false; }
            if pv.k == VK_OBJ { o = pv.r; }
        } else { o = es.objs[o].proto; }
    }
    es.ktmp.resize(mark);
    return a, true;
}

// ---------------------------------------------------------------------------
// The interpreter loop. Returns 0 on return (value pushed), 1 on throw,
// 2 on yield/await suspension (value pushed for yield), 3 on await.
// Only the outermost command can opt into pausing at a loop backedge.
// Reentrant calls may have native code with unregistered references.
const VM_COLLECT: i64 = 4;
const RETIRED_FRAME_LIMIT: i64 = 524288;
const LOOP_TURNS: i64 = 500;      // go round a loop this often before asking for compiled code
const LOOP_TURNS_OFF: i64 = 20000; // and this much more when it can't be had
recursive fn run(es: Es&, floor: i64) -> i64 {
    return run_loop(es, floor, false);
}
fn pv_truthy(es: const Es&, u: u64) -> bool {
    if u < PV_TAG { let n = f64_from(u); return !(n == 0.0 || n != n); }
    let k = ((u >> 32) & 0xFFFF) as! i32;
    if k == VK_BOOL { return (u as! u32) != 0; }
    if k == VK_OBJ || k == VK_SYM { return true; }
    if k == VK_STR { return es.strs[(u as! u32) as! i32].len > 0; }
    if k == VK_BIG { return !big_zero(es, (u as! u32) as! i32); }
    return false;
}
fn global_ic_fill(es: Es&, at: i64, world: i64, global: i64, name: i64, kind: i64, idx: i64) {
    if es.global_ic.len == 0 { es.global_ic.resize(GLOBAL_SITES, GlobalCache {}); }
    if kind == 2 { mark_proto(es, global); }
    es.global_ic[at] = GlobalCache {
        ver: es.proto_ver as! i32, world: world as i32, obj: global as i32,
        key: name as i32, kind: kind as i32, idx: idx as i32,
    };
}
fn compile_direct_eval(es: Es&, s_id: i64, site: i64, world: i64) -> i64 {
    let start = es.src.len;
    let s = es.strs[s_id];
    var i: i64 = 0;
    while i < s.len {
        var cp = es.units[s.start + i] as i64;
        i += 1;
        if cp >= 0xD800 && cp <= 0xDBFF && i < s.len {
            let lo = es.units[s.start + i] as i64;
            if lo >= 0xDC00 && lo <= 0xDFFF { cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00); i += 1; }
        }
        if cp < 0x80 { es.src.push(cp as! u8); }
        else if cp < 0x800 { es.src.push((0xC0 | (cp >> 6)) as! u8); es.src.push((0x80 | (cp & 63)) as! u8); }
        else if cp < 0x10000 { es.src.push((0xE0 | (cp >> 12)) as! u8); es.src.push((0x80 | ((cp >> 6) & 63)) as! u8); es.src.push((0x80 | (cp & 63)) as! u8); }
        else { es.src.push((0xF0 | (cp >> 18)) as! u8); es.src.push((0x80 | ((cp >> 12) & 63)) as! u8); es.src.push((0x80 | ((cp >> 6) & 63)) as! u8); es.src.push((0x80 | (cp & 63)) as! u8); }
    }
    let unit = script_mark(es, start);
    var p = Ps { collect_literals: es.gc_floor > 0 && !es.gc_host };
    p.base = start;
    p.s.append(es.src[start..es.src.len]);
    let eflags = if es.eval_sites[site].strict { FN_STRICT } else { 0 };
    let efi = parse_script(p, es, eflags);
    es.scripts.push(unit);
    let file = es.srcs.len;
    let prev_url = es.src_url;
    es.src_url = -1;
    let url = source_url(es, start, es.src.len);
    es.src_url = prev_url;
    es.srcs.push(Src { start: start, end: es.src.len, host: script_host(es, world), url: url, line: 1 });
    if p.err {
        es.script_literals.resize(unit.literals);
        es.thrown_pos = start + p.err_pos;
        var b: u8[>..] = [];
        b.append(p.err_msg[..]);
        es.exc = make_error(es, P_SYNTAX_ERROR, b[..]);
        es.syntax_error = es.exc.r;
        if (es.realms[world_realm(world)].debug_mask & 8) != 0 && !es.in_pause_loop { host_script_event(es, file, world, true); }
        return -1;
    }
    es.compile_world = world;
    var c = Cs { relocatable: p.collect_literals };
    let t = compile_eval_script(c, p, es, efi, site);
    es.compile_world = 0;
    if c.err {
        var b: u8[>..] = [];
        b.append(c.err_msg[..]);
        es.exc = make_error(es, P_SYNTAX_ERROR, b[..]);
        es.syntax_error = es.exc.r;
        if (es.realms[world_realm(world)].debug_mask & 8) != 0 && !es.in_pause_loop { host_script_event(es, file, world, true); }
        return -1;
    }
    if (es.realms[world_realm(world)].debug_mask & 8) != 0 && !es.in_pause_loop { host_script_event(es, file, world, false); }
    return t;
}
// Where in es.els the value of parameter `i` of a sloppy function is, or -1
// when it is only in its variable. An arguments object has in `a` the mask of
// the parameters it was made with, in `b` those that share an element still,
// and in `c` an array for the values of the others.
fn shared_arg(es: const Es&, o: i64, i: i64) -> i64 {
    let ob = es.objs[o];
    if ob.a <= 0 || (ob.a >> i & 1) == 0 { return -1; }
    let from = if (ob.b >> i & 1) != 0 { o } else { ob.c };
    if from < 0 || i >= es.objs[from].el_len || es.objs[from].el_len > es.objs[from].el_cap { return -1; }
    return (es.objs[from].el_start as i64) + i;
}
// Element `i` of an arguments object is deleted or no longer plain data. Its
// parameter keeps the value.
fn unshare_arg(es: Es&, o: i64, i: i64, v: Val) {
    let ob = es.objs[o];
    if ob.cls != OC_ARGUMENTS || ob.a <= 0 || ob.b <= 0 || i < 0 || i > 30 || (ob.b >> i & 1) == 0 { return; }
    var kept: i64 = ob.c;
    if kept < 0 {
        var none: Val[>..] = [];
        for _k in 31 { none.push(v_undef()); }
        kept = array_from_vals(es, none[..]);
        es.objs[o].c = kept;
    }
    el_set(es, kept, i, v);
    es.objs[o].b = ob.b & ~((1 as i64) << i);
}
// Out-of-line cold opcodes so run_loop stays compact in L1 I-cache and registers.
recursive fn exec_cold_op(es: Es&, op: i64, fi: i64, pc_in: i64, env: i64, code_base: i64) -> i64, bool {
    var pc = pc_in;
    var ok = true;
    match op {
        OP_DEL_PROP => {
            let key = code_operand(es, pc);
            pc += 1;
            let b = pop(es);
            if b.k == VK_OBJ {
                let r, deleted = delete_result(es, b.r, key);
                if !deleted { ok = false; }
                else if !r && (es.tmpls[es.frames[fi].tmpl].flags & TF_STRICT) != 0 { ok = throw_type(es, "Cannot delete property"); }
                else { push(es, v_bool(r)); }
            } else if is_nullish(b) { ok = throw_type(es, "Cannot convert undefined or null to object"); }
            else { push(es, v_bool(true)); }
        },
        OP_DEL_ELEM => {
            let k = pop(es);
            let b = pop(es);
            let key, ok2 = to_key(es, k);
            if !ok2 { ok = false; }
            else if b.k == VK_OBJ {
                let r, deleted = delete_result(es, b.r, key);
                if !deleted { ok = false; }
                else if !r && (es.tmpls[es.frames[fi].tmpl].flags & TF_STRICT) != 0 { ok = throw_type(es, "Cannot delete property"); }
                else { push(es, v_bool(r)); }
            } else if is_nullish(b) { ok = throw_type(es, "Cannot convert undefined or null to object"); }
            else { push(es, v_bool(true)); }
        },
        OP_ARRAY_SPREAD => {
            let v = pop(es);
            es.frames[fi].pc = pc;
            let a = es.stack[es.sp - 1].r;
            if v.k == VK_OBJ && es.objs[v.r].cls == OC_ARRAY && array_iter_pristine(es, v.r) {
                let n = es.objs[v.r].el_len;
                for i in n {
                    var x = el_get(es, v.r, i);
                    if x.k == VK_HOLE { x = v_undef(); }
                    el_push(es, a, x);
                }
            } else {
                let it, nx, ok2 = get_iterator(es, v);
                if !ok2 { ok = false; }
                else {
                    loop {
                        let x, done, ok3 = iter_step(es, it, nx);
                        if !ok3 { ok = false; break; }
                        if done { break; }
                        el_push(es, a, x);
                    }
                }
            }
        },
        OP_DEFINE_ELEM => {
            let v = pop(es);
            let k = pop(es);
            let key, ok2 = to_key(es, k);
            if !ok2 { ok = false; } else { define_own(es, es.stack[es.sp - 1].r, key, v, PF_DEFAULT); }
        },
        OP_DEFINE_ACCESSOR => {
            let kind = code_operand(es, pc);
            let en = code_operand(es, pc + 1);
            pc += 2;
            let f = pop(es);
            let k = pop(es);
            let key, ok2 = to_key(es, k);
            if !ok2 { ok = false; }
            else {
                var fl = PF_CONF;
                if en != 0 { fl = fl | PF_ENUM; }
                set_accessor_name(es, f.r, key, kind);
                if kind == 1 { put_accessor(es, es.stack[es.sp - 1].r, key, f.r, -1, fl); }
                else { put_accessor(es, es.stack[es.sp - 1].r, key, -1, f.r, fl); }
            }
        },
        OP_SET_HOME_OBJ => {
            let f = es.stack[es.sp - 1];
            let o = es.stack[es.sp - 2];
            es.objs[f.r].c = o.r;
        },
        OP_SET_HOME_OBJ_K => {
            let f = es.stack[es.sp - 1];
            let k = es.stack[es.sp - 2];
            let o = es.stack[es.sp - 3];
            es.objs[f.r].c = o.r;
            if es.objs[f.r].cls == OC_FUNC && es.tmpls[es.objs[f.r].a].name < 0 {
                set_fn_name_from_key(es, f.r, k, A_EMPTY);
            }
        },
        OP_SET_FN_NAME => {
            let f = es.stack[es.sp - 1];
            let k = es.stack[es.sp - 2];
            if f.k == VK_OBJ { set_fn_name_from_key(es, f.r, k, A_EMPTY); }
        },
        OP_SET_PROTO_LIT => {
            let pv = pop(es);
            let o = es.stack[es.sp - 1].r;
            proto_touch(es, o);
            if pv.k == VK_OBJ { es.objs[o].proto = pv.r; }
            else if pv.k == VK_NULL { es.objs[o].proto = -1; }
        },
        OP_SPREAD_OBJ => {
            let src = pop(es);
            let o = es.stack[es.sp - 1].r;
            es.frames[fi].pc = pc;
            ok = copy_data_properties(es, o, src, -1, 0);
        },
        OP_REGEX => {
            let src = code_operand(es, pc);
            let flags = code_operand(es, pc + 1);
            pc += 2;
            es.frames[fi].pc = pc;
            let r, ok2 = regexp_create(es, src, flags);
            if ok2 { push(es, v_obj(r)); } else { ok = false; }
        },
        OP_TEMPLATE_OBJ => {
            // The instruction itself is unique across compiled scripts.
            let site = pc - 1;
            let raw = pop(es);
            let cooked = es.stack[es.sp - 1];
            let cached = es.host_obj_cache.get(site + 7000000000000);
            if cached {
                es.stack[es.sp - 1] = v_obj(cached);
            } else {
                put_prop(es, cooked.r, A_RAW, raw, 0);
                es.objs[raw.r].extensible = false;
                es.objs[raw.r].pv = pv_tag(VK_BOOL, 0);
                es.objs[cooked.r].extensible = false;
                es.objs[cooked.r].pv = pv_tag(VK_BOOL, 0);
                es.gc_templates.push(TemplateSite { pc: site, obj: cooked.r });
                es.host_obj_cache.insert(site + 7000000000000, cooked.r);
            }
        },
        OP_WITH_HAS => {
            let key = code_operand(es, pc);
            pc += 1;
            es.frames[fi].pc = pc;
            let a = es.stack[es.sp - 1];
            let r, ok2 = has_property(es, a.r, key);
            if !ok2 { ok = false; }
            else {
                var found = r;
                if r {
                    let u, ok3 = get(es, a, key_sym(SYM_UNSCOPABLES));
                    if !ok3 { ok = false; }
                    else if u.k == VK_OBJ {
                        let hidden, ok4 = get(es, u, key);
                        if !ok4 { ok = false; } else if truthy(es, hidden) { found = false; }
                    }
                }
                es.stack[es.sp - 1] = v_bool(found);
            }
        },
        OP_PRIVATE_NAME => {
            let name = code_operand(es, pc);
            let kind = code_operand(es, pc + 1);
            pc += 2;
            let k = sym_new(es, name);
            es.syms[k].private_kind = kind as! u8;
            push(es, v_sym(k));
        },
        OP_DIRECT_EVAL => {
            let argc = code_operand(es, pc);
            let site = code_operand(es, pc + 1);
            pc += 2;
            es.frames[fi].pc = pc;
            es.frames[fi].env = env;
            let argbase = es.sp - argc;
            let fv = es.stack[argbase - 2];
            if fv.k == VK_OBJ && es.objs[fv.r].cls == OC_NATIVE && es.objs[fv.r].a == 718 {
                if argc == 0 {
                    es.sp = argbase - 2;
                    push(es, v_undef());
                } else {
                    let a0 = es.stack[argbase];
                    if a0.k != VK_STR {
                        es.sp = argbase - 2;
                        push(es, a0);
                    } else {
                        let world = es.frames[fi].world;
                        let t = compile_direct_eval(es, a0.r, site, world);
                        if t < 0 {
                            ok = false;
                        } else {
                            let cf = closure_in_world(es, t, env, world);
                            es.objs[cf].ctor = false;
                            let rv, ok2 = call0(es, v_obj(cf), es.frames[fi].thisv);
                            if !ok2 { ok = false; }
                            else { es.sp = argbase - 2; push(es, rv); }
                        }
                    }
                }
            } else {
                ok = invoke(es, argbase, argc, false, v_undef());
            }
        },
        OP_USING_ADD => {
            let is_async = code_operand(es, pc);
            pc += 1;
            es.frames[fi].pc = pc;
            es.frames[fi].env = env;
            let arr = pop(es);
            let val = es.stack[es.sp - 1];
            if is_nullish(val) {
                if is_async != 0 {
                    el_push(es, arr.r, v_undef());
                    el_push(es, arr.r, v_undef());
                    el_push(es, arr.r, v_int(1));
                }
            } else if val.k != VK_OBJ {
                ok = throw_type(es, "Object expected in using declaration");
            } else if is_async == 0 {
                let m, ok1 = get(es, val, key_sym(SYM_DISPOSE));
                if !ok1 { ok = false; }
                else if !is_callable(es, m) { ok = throw_type(es, "Object is not disposable"); }
                else {
                    el_push(es, arr.r, val);
                    el_push(es, arr.r, m);
                    el_push(es, arr.r, v_int(0));
                }
            } else {
                let am, ok1 = get(es, val, key_sym(SYM_ASYNC_DISPOSE));
                if !ok1 { ok = false; }
                else if !is_nullish(am) {
                    if !is_callable(es, am) { ok = throw_type(es, "Object is not async disposable"); }
                    else {
                        el_push(es, arr.r, val);
                        el_push(es, arr.r, am);
                        el_push(es, arr.r, v_int(1));
                    }
                } else {
                    let sm, ok2 = get(es, val, key_sym(SYM_DISPOSE));
                    if !ok2 { ok = false; }
                    else if !is_callable(es, sm) { ok = throw_type(es, "Object is not disposable"); }
                    else {
                        el_push(es, arr.r, val);
                        el_push(es, arr.r, sm);
                        el_push(es, arr.r, v_int(2));
                    }
                }
            }
        },
        OP_DISPOSE_SYNC => {
            let has_err = code_operand(es, pc);
            pc += 1;
            es.frames[fi].pc = pc;
            es.frames[fi].env = env;
            let arr = pop(es);
            var state_err = v_undef();
            var flag: i64 = 0; // 0 none, 1 thrown, 2 retsig
            if has_err != 0 {
                state_err = pop(es);
                flag = if state_err.k == VK_RETSIG { 2 } else { 1 };
            }
            if arr.k == VK_OBJ {
                loop {
                    let len: i64 = es.objs[arr.r].el_len;
                    if len < 3 { break; }
                    let base = es.objs[arr.r].el_start + (len - 3);
                    let val = val_unpack(es.els[base]);
                    let method = val_unpack(es.els[base + 1]);
                    es.els[base] = val_pack(v_undef());
                    es.els[base + 1] = val_pack(v_undef());
                    es.els[base + 2] = val_pack(v_undef());
                    es.objs[arr.r].el_len = (len - 3) as! u32;
                    if method.k != VK_UNDEF {
                        let _, cok = call0(es, method, val);
                        if !cok {
                            let ne = es.exc;
                            if flag == 1 { state_err = make_suppressed_error(es, ne, state_err); }
                            else { state_err = ne; flag = 1; }
                        }
                    }
                }
            }
            if flag != 0 { es.exc = state_err; ok = false; }
        },
        OP_DISPOSE_START => {
            let has_err = code_operand(es, pc);
            pc += 1;
            let arr = pop(es);
            var state_err = v_undef();
            var flag: i64 = 0;
            if has_err != 0 {
                state_err = pop(es);
                flag = if state_err.k == VK_RETSIG { 2 } else { 1 };
            }
            push(es, state_err);
            push(es, v_int(flag));
            push(es, arr);
        },
        OP_DISPOSE_POP => {
            let target = code_base + code_operand(es, pc);
            pc += 1;
            let arr = es.stack[es.sp - 1];
            let len: i64 = if arr.k == VK_OBJ { es.objs[arr.r].el_len } else { 0 };
            if len < 3 {
                pc = target;
            } else {
                let base = es.objs[arr.r].el_start + (len - 3);
                let val = val_unpack(es.els[base]);
                let method = val_unpack(es.els[base + 1]);
                let kind = val_unpack(es.els[base + 2]);
                es.els[base] = val_pack(v_undef());
                es.els[base + 1] = val_pack(v_undef());
                es.els[base + 2] = val_pack(v_undef());
                es.objs[arr.r].el_len = (len - 3) as! u32;
                push(es, val);
                push(es, method);
                push(es, kind);
            }
        },
        OP_DISPOSE_CALL => {
            es.frames[fi].pc = pc;
            es.frames[fi].env = env;
            let kind = pop(es);
            let method = pop(es);
            let val = pop(es);
            if method.k == VK_UNDEF {
                push(es, v_undef());
                push(es, v_bool(true));
            } else {
                let r, cok = call0(es, method, val);
                if !cok { ok = false; }
                else if kind.n == 0.0 {
                    push(es, v_undef());
                    push(es, v_bool(false));
                } else if kind.n == 1.0 {
                    push(es, r);
                    push(es, v_bool(true));
                } else {
                    push(es, v_undef());
                    push(es, v_bool(true));
                }
            }
        },
        OP_DISPOSE_SUPPRESS => {
            let ne = pop(es);
            let flag = es.stack[es.sp - 2];
            if flag.n == 1.0 {
                es.stack[es.sp - 3] = make_suppressed_error(es, ne, es.stack[es.sp - 3]);
            } else {
                es.stack[es.sp - 3] = ne;
                es.stack[es.sp - 2] = v_int(1);
            }
        },
        OP_DISPOSE_FINISH => {
            let _arr = pop(es);
            let flag = pop(es);
            let state_err = pop(es);
            if flag.n != 0.0 { es.exc = state_err; ok = false; }
        },
        OP_HAS_PRIVATE => {
            let b = pop(es);
            let k = es.stack[es.sp - 1];
            if b.k != VK_OBJ { ok = throw_type(es, "Cannot use 'in' operator to search for a private field in a non-object"); }
            else { let has = k.k == VK_SYM && own_prop(es, b.r, key_sym(k.r)) >= 0; es.stack[es.sp - 1] = v_bool(has); }
        },
        OP_CALL_SPREAD, OP_NEW_SPREAD => {
            let arr = pop(es);
            es.frames[fi].pc = pc;
            if op == OP_NEW_SPREAD { push(es, v_undef()); }
            let argbase = es.sp;
            let n = es.objs[arr.r].el_len;
            for i in n { push(es, el_get(es, arr.r, i)); }
            let fv = es.stack[argbase - 2];
            var nt = v_undef();
            if op == OP_NEW_SPREAD { nt = fv; }
            ok = invoke(es, argbase, n, op == OP_NEW_SPREAD, nt);
        },
        OP_SUPER_CALL, OP_SUPER_CALL_SPREAD => {
            var argc: i64 = 0;
            if op == OP_SUPER_CALL { argc = code_operand(es, pc); pc += 1; }
            es.frames[fi].pc = pc;
            if op == OP_SUPER_CALL_SPREAD {
                let arr = pop(es);
                argc = es.objs[arr.r].el_len;
                for i in argc { push(es, el_get(es, arr.r, i)); }
            }
            // stack: fnself newtarget args...
            let argbase = es.sp - argc;
            let self_ = es.stack[argbase - 2];
            let nt = es.stack[argbase - 1];
            let parent = es.objs[self_.r].proto;
            if parent < 0 || !es.objs[parent].ctor { ok = throw_type(es, "Super constructor is not a constructor"); }
            else {
                es.stack[argbase - 2] = v_obj(parent);
                es.stack[argbase - 1] = v_undef();
                ok = invoke(es, argbase, argc, true, nt);
            }
        },
        OP_DEFAULT_SUPER => {
            es.frames[fi].pc = pc;
            let fr = es.frames[fi];
            let parent = es.objs[fr.fobj].proto;
            if parent < 0 || !es.objs[parent].ctor { ok = throw_type(es, "Super constructor is not a constructor"); }
            else {
                let base = es.sp;
                push(es, v_obj(parent));
                push(es, v_undef());
                for i in fr.argc { push(es, es.stack[fr.args + i]); }
                ok = invoke(es, base + 2, fr.argc, true, fr.newtarget);
                if ok {
                    let thisv = pop(es);
                    let tm = es.tmpls[fr.tmpl];
                    es.env_vals[es.envs[env].start + tm.this_slot] = val_pack(thisv);
                    ok = init_fields(es, fr.fobj, thisv);
                }
            }
        },
        OP_INIT_FIELDS => {
            let thisv = pop(es);
            let f = pop(es);
            es.frames[fi].pc = pc;
            ok = init_fields(es, f.r, thisv);
        },
        OP_THROW_CONST => {
            pc += 1;
            ok = throw_type(es, "Assignment to constant variable.");
        },
        OP_ARG_MAP => {
            let start: i64 = es.envs[env].start;
            let o = val_unpack(es.env_vals[start + code_operand(es, pc)]);
            if o.k == VK_OBJ && es.objs[o.r].cls == OC_ARGUMENTS {
                let argc = min(es.objs[o.r].el_len as i64, 31);
                es.objs[o.r].a = code_operand(es, pc + 2) & (((1 as i64) << argc) - 1);
                es.objs[o.r].b = es.objs[o.r].a;
            }
            es.env_vals[start + code_operand(es, pc + 1)] = val_pack(o);
            pc += 3;
        },
        OP_ARG_LOAD, OP_ARG_SYNC => {
            var e = env;
            for _h in code_operand(es, pc) { e = es.envs[e].parent; }
            let o = val_unpack(es.env_vals[(es.envs[e].start as i64) + code_operand(es, pc + 1)]);
            let at = if o.k == VK_OBJ { shared_arg(es, o.r, code_operand(es, pc + 2)) } else { -1 };
            if at >= 0 {
                if op == OP_ARG_LOAD { es.stack[es.sp - 1] = val_unpack(es.els[at]); }
                else { es.els[at] = val_pack(es.stack[es.sp - 1]); }
            }
            pc += 3;
        },
        OP_THROW_TDZ => {
            let name = code_operand(es, pc);
            pc += 1;
            ok = throw_tdz(es, name);
        },
        OP_ASYNC_ITER_STEP => {
            es.frames[fi].pc = pc;
            let it = es.stack[es.sp - 2];
            let nx = es.stack[es.sp - 1];
            let r, ok2 = call0(es, nx, it);
            if ok2 { push(es, r); } else { ok = false; }
        },
        OP_DELEGATE_YIELD => {
            es.frames[fi].pc = pc;
            let received = pop(es);
            let it = es.stack[es.sp - 2];
            let nx = es.stack[es.sp - 1];
            let r, ok2 = call1(es, nx, it, received);
            if ok2 { push(es, r); } else { ok = false; }
        },
        OP_ITER_VALUE => {
            es.frames[fi].pc = pc;
            let it = es.stack[es.sp - 2];
            let nx = es.stack[es.sp - 1];
            if it.k == VK_UNDEF { push(es, v_undef()); }
            else {
                let v, done, ok2 = iter_step(es, it, nx);
                if !ok2 { ok = false; }
                else if done { es.stack[es.sp - 2] = v_undef(); push(es, v_undef()); }
                else { push(es, v); }
            }
        },
        OP_ITER_REST => {
            es.frames[fi].pc = pc;
            let it = es.stack[es.sp - 2];
            let nx = es.stack[es.sp - 1];
            let a = array_new(es);
            if it.k != VK_UNDEF {
                loop {
                    let v, done, ok2 = iter_step(es, it, nx);
                    if !ok2 { ok = false; break; }
                    if done { break; }
                    el_push(es, a, v);
                }
                es.stack[es.sp - 2] = v_undef();
            }
            if ok { push(es, v_obj(a)); }
        },
        OP_CLOSE_THROW => {
            let e = pop(es);
            let nx = pop(es);
            let it = pop(es);
            es.frames[fi].pc = pc;
            let closed = it.k == VK_UNDEF || iter_close(es, it);
            if closed || e.k != VK_RETSIG { es.exc = e; }
            ok = false;
        },
        OP_ASYNC_CLOSE => {
            let nx = pop(es);
            let it = pop(es);
            es.frames[fi].pc = pc;
            let m, ok1 = get(es, it, A_RETURN);
            if !ok1 { ok = false; }
            else if is_callable(es, m) {
                let r, ok2 = call0(es, m, it);
                if ok2 { push(es, r); } else { ok = false; }
            } else { push(es, v_undef()); }
        },
        OP_COPY_REST => {
            let n = code_operand(es, pc);
            pc += 1;
            es.frames[fi].pc = pc;
            let src = es.stack[es.sp - 1 - n];
            let o = plain_obj(es);
            ok = copy_data_properties(es, o, src, es.sp - n, n);
            es.sp -= n + 1;
            push(es, v_obj(o));
        },
        OP_CLASS => {
            let t = code_operand(es, pc);
            let has_super = code_operand(es, pc + 1);
            let name = code_operand(es, pc + 2);
            pc += 3;
            es.frames[fi].pc = pc;
            var proto_parent = js_intrinsic(es, P_OBJECT);
            var ctor_parent = intrinsic_in(es, world_realm(es.frames[fi].world), P_FUNCTION);
            if has_super != 0 {
                let sv = pop(es);
                if sv.k == VK_NULL { proto_parent = -1; }
                else if !is_ctor(es, sv) { ok = throw_type(es, "Class extends value is not a constructor or null"); }
                else {
                    let pp, ok2 = get(es, sv, A_PROTOTYPE);
                    if !ok2 { ok = false; }
                    else if pp.k == VK_OBJ { proto_parent = pp.r; }
                    else if pp.k == VK_NULL { proto_parent = -1; }
                    else { ok = throw_type(es, "Class extends value does not have valid prototype property"); }
                    ctor_parent = sv.r;
                }
            }
            if ok {
                let proto = obj_new(es, proto_parent, OC_PLAIN);
                let ctor = closure_in_world(es, t, env, es.frames[fi].world);
                es.objs[ctor].proto = ctor_parent as i32;
                es.objs[ctor].ctor = true;
                es.objs[ctor].c = proto;
                add_prop(es, ctor, A_LENGTH, v_int(es.tmpls[t].nparams), PF_CONF);
                add_prop(es, ctor, A_NAME, v_str(if name >= 0 { name } else { A_EMPTY }), PF_CONF);
                add_prop(es, ctor, A_PROTOTYPE, v_obj(proto), 0);
                add_prop(es, proto, A_CONSTRUCTOR, v_obj(ctor), PF_HIDDEN);
                es.tmpls[t].name = name as i32;
                push(es, v_obj(ctor));
                push(es, v_obj(proto));
            }
        },
        OP_CLASS_METHOD => {
            let kind = code_operand(es, pc);
            let st = code_operand(es, pc + 1);
            pc += 2;
            let f = pop(es);
            let k = pop(es);
            var target = es.stack[es.sp - 1].r;
            if st != 0 { target = es.stack[es.sp - 2].r; }
            let key, ok2 = to_key(es, k);
            if !ok2 { ok = false; }
            else {
                es.objs[f.r].c = target;
                if st == 0 && private_key(es, key) {
                    // Instance methods and accessors are branded on each
                    // receiver, never inherited from its public prototype.
                    let ctor = es.stack[es.sp - 2].r;
                    if kind == CM_METHOD { set_fn_name_from_key(es, f.r, k, A_EMPTY); }
                    else { set_accessor_name(es, f.r, key, if kind == CM_GET { 1 } else { 2 }); }
                    add_class_field(es, ctor, k, f);
                } else if kind == CM_METHOD {
                    set_fn_name_from_key(es, f.r, key_to_val(es, key), A_EMPTY);
                    put_prop(es, target, key, f, if private_key(es, key) { 0 } else { PF_HIDDEN });
                } else if kind == CM_GET {
                    set_accessor_name(es, f.r, key, 1);
                    put_accessor(es, target, key, f.r, -1, PF_CONF);
                } else {
                    set_accessor_name(es, f.r, key, 2);
                    put_accessor(es, target, key, -1, f.r, PF_CONF);
                }
            }
        },
        OP_CLASS_FIELD => {
            let st = code_operand(es, pc);
            pc += 1;
            es.frames[fi].pc = pc;
            let f = pop(es);
            let k = pop(es);
            let ctor = es.stack[es.sp - 2].r;
            let proto = es.stack[es.sp - 1].r;
            let key, ok2 = to_key(es, k);
            if !ok2 { ok = false; }
            else if st != 0 {
                var v = v_undef();
                if f.k == VK_OBJ {
                    es.objs[f.r].c = ctor;
                    let r, ok3 = call0(es, f, v_obj(ctor));
                    if !ok3 { ok = false; }
                    v = r;
                    if ok && v.k == VK_OBJ && es.objs[v.r].cls == OC_FUNC { set_fn_name_from_key(es, v.r, key_to_val(es, key), A_EMPTY); }
                }
                if ok { define_own(es, ctor, key, v, if private_key(es, key) { PF_WRITE } else { PF_DEFAULT }); }
            } else {
                if f.k == VK_OBJ { es.objs[f.r].c = proto; }
                add_class_field(es, ctor, key_to_val(es, key), f);
            }
        },
        OP_CLASS_STATIC_BLOCK => {
            let f = pop(es);
            es.frames[fi].pc = pc;
            let ctor = es.stack[es.sp - 2].r;
            es.objs[f.r].c = ctor;
            let r, ok2 = call0(es, f, v_obj(ctor));
            ok = ok2;
        },
        OP_GET_SUPER => {
            let k = pop(es);
            let thisv = pop(es);
            let home = pop(es);
            es.frames[fi].pc = pc;
            let key, ok2 = to_key(es, k);
            if !ok2 { ok = false; }
            else if home.k != VK_OBJ { ok = throw_syntax(es, "'super' keyword unexpected here"); }
            else {
                let proto = es.objs[home.r].proto;
                if proto < 0 { push(es, v_undef()); }
                else {
                    let v, ok3 = get_from(es, proto, key, thisv);
                    if ok3 { push(es, v); } else { ok = false; }
                }
            }
        },
        OP_SET_SUPER => {
            let v = pop(es);
            let k = pop(es);
            let thisv = pop(es);
            let home = pop(es);
            es.frames[fi].pc = pc;
            let key, ok2 = to_key(es, k);
            if !ok2 { ok = false; }
            else {
                let proto = es.objs[home.r].proto;
                if proto >= 0 { ok = set_on(es, proto, key, v, thisv); }
                push(es, v);
            }
        },
        OP_DEBUGGER => {
            if !es.debug_silent && !es.in_pause_loop && (es.realms[world_realm(es.frames[fi].world)].debug_mask & 1) != 0 {
                es.frames[fi].pc = pc;
                es.frames[fi].env = env;
                es.debug_step = 0;
                host_pause(es, false, false, -1, -1);
            }
        },
        OP_DUP3 => { let a = es.stack[es.sp - 3]; let b = es.stack[es.sp - 2]; let c = es.stack[es.sp - 1]; push(es, a); push(es, b); push(es, c); },
        OP_PICK => { let n = code_operand(es, pc); pc += 1; push(es, es.stack[es.sp - 1 - n]); },
        OP_ROT4 => {
            let d = es.stack[es.sp - 1];
            es.stack[es.sp - 1] = es.stack[es.sp - 2];
            es.stack[es.sp - 2] = es.stack[es.sp - 3];
            es.stack[es.sp - 3] = es.stack[es.sp - 4];
            es.stack[es.sp - 4] = d;
        },
        OP_ROT5 => {
            let e = es.stack[es.sp - 1];
            es.stack[es.sp - 1] = es.stack[es.sp - 2];
            es.stack[es.sp - 2] = es.stack[es.sp - 3];
            es.stack[es.sp - 3] = es.stack[es.sp - 4];
            es.stack[es.sp - 4] = es.stack[es.sp - 5];
            es.stack[es.sp - 5] = e;
        },
        OP_INIT_THIS => {
            var e = env;
            var h = code_operand(es, pc);
            while h > 0 { e = es.envs[e].parent; h -= 1; }
            let slot = es.envs[e].start + code_operand(es, pc + 1);
            if es.env_vals[slot] != PV_TDZ { ok = throw_ref(es, "Super constructor may only be called once"); }
            else { es.env_vals[slot] = val_pack(es.stack[es.sp - 1]); }
            pc += 2;
        },
        OP_TYPEOF_GLOBAL => {
            let name = code_operand(es, pc);
            pc += 1;
            let world = es.frames[fi].world;
            let global = realm_global(es, world);
            let gl = es.global_lex.get(lex_key(world, name));
            let wp = world_prop(es, world, name);
            if wp >= 0 {
                es.frames[fi].pc = pc;
                let v, read = get(es, v_obj(world_iso(es, world)), name);
                if read { push(es, v_str(typeof_atom(es, v))); } else { ok = false; }
            }
            else if gl {
                let v = val_unpack(es.env_vals[gl]);
                if v.k == VK_TDZ { ok = throw_tdz(es, name); }
                else { push(es, v_str(typeof_atom(es, v))); }
            } else {
                es.frames[fi].pc = pc;
                let v, ok2 = get_from(es, global, name, v_obj(global));
                if ok2 { push(es, v_str(typeof_atom(es, v))); } else { ok = false; }
            }
        },
        OP_DECL_GVAR => {
            let name = code_operand(es, pc);
            pc += 1;
            let world = es.frames[fi].world;
            let global = realm_global(es, world);
            if world_off(world) != 0 {
                let alone = world_iso(es, world);
                if own_prop(es, alone, name) < 0 { add_prop(es, alone, name, v_undef(), PF_DEFAULT); }
            } else if own(es, global, name) < 0 && !es.global_lex.contains(lex_key(world, name)) {
                add_prop(es, global, name, v_undef(), PF_ENUM | PF_WRITE);
            }
        },
        OP_DECL_GLEX => {
            var name = code_operand(es, pc);
            pc += 1;
            let constant = (name & 1) != 0;
            name = name >> 1;
            let v = pop(es);
            let world = es.frames[fi].world;
            let lk = lex_key(world, name);
            es.global_const.remove(lk);
            if constant { es.global_const.insert(lk, true); }
            if !es.global_lex.contains(lk) {
                var slot: i64 = 0;
                if es.jit_live_env_vals >= 0 && es.jit_live_env_vals < es.env_vals.len {
                    slot = es.jit_live_env_vals;
                    es.jit_live_env_vals = slot + 1;
                    es.env_vals[slot] = val_pack(v);
                } else {
                    if es.jit_live_env_vals >= 0 { es.jit_live_env_vals = -1; }
                    slot = es.env_vals.len;
                    es.env_vals.push(val_pack(v));
                }
                let gk = es.env_gkeys.len;
                es.env_gkeys.push(lk);
                if es.jit_live_envs >= 0 && es.jit_live_envs < es.envs.len {
                    let eid = es.jit_live_envs;
                    es.jit_live_envs = eid + 1;
                    es.envs[eid] = Env { parent: (-2 - gk) as i32, start: slot as i32, len: 1 };
                } else {
                    if es.jit_live_envs >= 0 { es.jit_live_envs = -1; }
                    es.envs.push(Env { parent: (-2 - gk) as i32, start: slot as i32, len: 1 });
                }
                es.global_lex.insert(lk, slot);
                es.proto_ver += 1;
            }
        },
        OP_DEL_VAR => {
            let name = code_operand(es, pc);
            pc += 1;
            let r = delete_prop(es, realm_global(es, es.frames[fi].world), name);
            push(es, v_bool(r));
        },
        OP_THIS_GLOBAL => { push(es, v_obj(realm_this(es, es.frames[fi].world))); },
        OP_GET_PROP_KEEP => {
            let key = code_operand(es, pc);
            pc += 1;
            let b = es.stack[es.sp - 1];
            es.frames[fi].pc = pc;
            let v, ok2 = get(es, b, key);
            if ok2 { push(es, v); } else { ok = false; }
        },
        OP_GET_ELEM_KEEP => {
            let k = pop(es);
            let b = es.stack[es.sp - 1];
            es.frames[fi].pc = pc;
            let key, ok2 = to_key(es, k);
            if !ok2 { ok = false; }
            else {
                let v, ok3 = get(es, b, key);
                if ok3 { push(es, v); } else { ok = false; }
            }
        },
        OP_ARRAY_HOLE => {
            let a = es.stack[es.sp - 1].r;
            el_set(es, a, es.objs[a].el_len, v_hole());
        },
        OP_EXP => {
            let b = pop(es);
            let a = es.stack[es.sp - 1];
            es.frames[fi].pc = pc;
            let r, ok2 = op_arith(es, OP_EXP, a, b);
            if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; }
        },
        OP_INSTANCEOF => {
            let b = pop(es);
            let a = es.stack[es.sp - 1];
            es.frames[fi].pc = pc;
            let r, ok2 = instance_of(es, a, b);
            if ok2 { es.stack[es.sp - 1] = v_bool(r); } else { ok = false; }
        },
        OP_IN => {
            let b = pop(es);
            let a = es.stack[es.sp - 1];
            es.frames[fi].pc = pc;
            if b.k != VK_OBJ { ok = throw_type(es, "Cannot use 'in' operator to search for a key in a non-object"); }
            else {
                let key, ok2 = to_key(es, a);
                if !ok2 { ok = false; }
                else {
                    let r, ok3 = has_property(es, b.r, key);
                    if ok3 { es.stack[es.sp - 1] = v_bool(r); } else { ok = false; }
                }
            }
        },
        OP_TO_OBJECT => {
            es.frames[fi].pc = pc;
            let a = es.stack[es.sp - 1];
            let o, ok2 = to_object(es, a);
            if ok2 { es.stack[es.sp - 1] = v_obj(o); } else { ok = false; }
        },
        OP_BNOT => {
            let a = es.stack[es.sp - 1];
            es.frames[fi].pc = pc;
            let n, ok2 = to_numeric(es, a);
            if !ok2 { ok = false; }
            else if n.k == VK_BIG { let one = atom(es, "-1"); let r = big_add(es, one, n.r, true); es.stack[es.sp - 1] = r; }
            else { es.stack[es.sp - 1] = v_int(~to_int32(n.n)); }
        },
        OP_TO_KEY => {
            let a = es.stack[es.sp - 1];
            if a.k != VK_STR && a.k != VK_SYM && a.k != VK_NUM {
                es.frames[fi].pc = pc;
                let k, ok2 = to_key(es, a);
                if ok2 { es.stack[es.sp - 1] = key_to_val(es, k); } else { ok = false; }
            }
        },
        OP_JNN_KEEP => {
            if !is_nullish(es.stack[es.sp - 1]) { pc = code_base + code_operand(es, pc); } else { es.sp -= 1; pc += 1; }
        },
        OP_JNULLISH => {
            let extra = code_operand(es, pc);
            if is_nullish(es.stack[es.sp - 1]) {
                es.sp -= extra + 1;
                push(es, v_undef());
                pc = code_base + code_operand(es, pc + 1);
            } else { pc += 2; }
        },
        OP_SAVE_COMPLETION => {
            let base = es.frames[fi].base;
            let value = es.stack[base];
            es.stack[base] = v_undef();
            push(es, value);
        },
        OP_SET_RET => { es.frames[fi].thisv = pop(es); },
        OP_RETHROW => { es.exc = pop(es); ok = false; },
        OP_GET_ASYNC_ITER => {
            let v = pop(es);
            es.frames[fi].pc = pc;
            let it, nx, ok2 = get_async_iterator(es, v);
            if ok2 { push(es, it); push(es, nx); } else { ok = false; }
        },
        OP_REST_ARGS => {
            let i = code_operand(es, pc);
            pc += 1;
            let f_argc = es.frames[fi].argc;
            let f_args = es.frames[fi].args;
            let a = array_new(es);
            var j = i;
            while j < f_argc { el_push(es, a, es.stack[f_args + j]); j += 1; }
            push(es, v_obj(a));
        },
        OP_CHECK_OBJ => {
            let v = es.stack[es.sp - 1];
            if is_nullish(v) {
                ok = throw_type(es, "Cannot destructure value as it is undefined or null.");
            }
        },
        _ => {
            ok = throw_syntax(es, "internal: bad opcode");
        },
    }
    return pc, ok;
}
recursive fn slow_inc_local(es: Es&, slot: i64, dec: bool, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    let n, ok = to_numeric(es, val_unpack(es.env_vals[slot]));
    if !ok { return false; }
    if n.k == VK_BIG {
        let one = big_one(es);
        let r = big_add(es, n.r, one, dec);
        es.env_vals[slot] = val_pack(r);
    } else {
        es.env_vals[slot] = val_pack_num(if dec { n.n - 1.0 } else { n.n + 1.0 });
    }
    return true;
}
recursive fn slow_get_local_prop(es: Es&, slot: i64, key: i64, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    let b = val_unpack(es.env_vals[slot]);
    let v, ok = get(es, b, key);
    if ok { push(es, v); }
    return ok;
}
recursive fn slow_get_local_method(es: Es&, slot: i64, key: i64, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    let b = val_unpack(es.env_vals[slot]);
    let v, ok = get(es, b, key);
    if ok { push(es, v); push(es, b); }
    return ok;
}
recursive fn slow_get_local_elem(es: Es&, arr_slot: i64, idx_slot: i64, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    let b = val_unpack(es.env_vals[arr_slot]);
    let k = val_unpack(es.env_vals[idx_slot]);
    if k.k == VK_NUM {
        let v, ok = get_index(es, b, k.n);
        if ok { push(es, v); }
        return ok;
    }
    let key, ok = to_key(es, k);
    if !ok { return false; }
    let v, ok2 = get(es, b, key);
    if ok2 { push(es, v); }
    return ok2;
}
recursive fn slow_set_local_elem_pop(es: Es&, arr_slot: i64, idx_slot: i64, v: Val, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    es.set_failed = false;
    let b = val_unpack(es.env_vals[arr_slot]);
    let k = val_unpack(es.env_vals[idx_slot]);
    var ok = true;
    if k.k == VK_NUM {
        ok = set_index(es, b, k.n, v);
    } else {
        let key, ok2 = to_key(es, k);
        if !ok2 { ok = false; } else { ok = set(es, b, key, v); }
    }
    if ok && es.set_failed { ok = set_failure(es, fi); }
    return ok;
}
recursive fn slow_add_local_local(es: Es&, dst: i64, src: i64, sub: bool, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    let a = val_unpack(es.env_vals[dst]);
    let b = val_unpack(es.env_vals[src]);
    if sub {
        let r, ok = op_arith(es, OP_SUB, a, b);
        if ok { es.env_vals[dst] = val_pack(r); }
        return ok;
    }
    let r, ok = op_add(es, a, b);
    if ok { es.env_vals[dst] = val_pack(r); }
    return ok;
}
recursive fn slow_add_prop_pop(es: Es&, obj_slot: i64, key: i64, rhs: Val, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    let obj = val_unpack(es.env_vals[obj_slot]);
    let cur, ok1 = get(es, obj, key);
    if !ok1 { return false; }
    let r, ok2 = op_add(es, cur, rhs);
    if !ok2 { return false; }
    es.set_failed = false;
    var ok3 = set(es, obj, key, r);
    if ok3 && es.set_failed { ok3 = set_failure(es, fi); }
    return ok3;
}
recursive fn slow_cond_jf(es: Es&, op: i64, s1: i64, s2: i64, fi: i64, pc: i64) -> i64, bool {
    es.frames[fi].pc = pc;
    let a = val_unpack(es.env_vals[s1]);
    if op == OP_LT_LEN_JF {
        let b_obj = val_unpack(es.env_vals[s2]);
        let len, ok1 = get(es, b_obj, A_LENGTH);
        if !ok1 { return 0, false; }
        let r, ok2 = op_compare(es, OP_LT, a, len);
        if !ok2 { return 0, false; }
        return if truthy(es, r) { 0 } else { 1 }, true;
    }
    if op == OP_LT_IMM_JF || op == OP_GT_IMM_JF {
        let cmp = if op == OP_LT_IMM_JF { OP_LT } else { OP_GT };
        let r, ok2 = op_compare(es, cmp, a, v_int(s2));
        if !ok2 { return 0, false; }
        return if truthy(es, r) { 0 } else { 1 }, true;
    }
    let b = val_unpack(es.env_vals[s2]);
    let cmp = if op == OP_LT_LOCAL_JF { OP_LT } else { OP_LE };
    let r, ok2 = op_compare(es, cmp, a, b);
    if !ok2 { return 0, false; }
    return if truthy(es, r) { 0 } else { 1 }, true;
}
recursive fn slow_get_global(es: Es&, world: i64, global: i64, name: i64, at: i64, fi: i64, pc: i64, for_call: bool) -> bool {
    es.frames[fi].pc = pc; // an error's stack reads it
    // Classic scripts lower dynamic import to a compiler-only identifier.
    // Look it up on this realm's prelude hooks, never on the Window or
    // worker object. Module code already captures its own base-URL binding.
    if str_eq_ascii(es, name, "%import") || str_eq_ascii(es, name, "%import_source") {
        let hooks = es.realms[world_realm(world)].hooks;
        if hooks >= 0 {
            let slot = own_prop(es, hooks, name);
            if slot < 0 { return throw_not_defined(es, name); }
            push(es, val_unpack(es.props[slot].v));
            if for_call { push(es, v_undef()); }
            return true;
        }
    }
    let wp = world_prop(es, world, name);
    if wp >= 0 {
        if (es.props[wp].flags & PF_ACCESSOR) != 0 {
            let v, read = get(es, v_obj(world_iso(es, world)), name);
            if !read { return false; }
            push(es, v);
        } else { push(es, val_unpack(es.props[wp].v)); }
        if for_call { push(es, v_undef()); }
        return true;
    }
    var gl_slot: i64 = -1;
    if es.global_lex.count > 0 {
        let gl = es.global_lex.get(lex_key(world, name));
        if gl { gl_slot = gl; }
    }
    if gl_slot >= 0 {
        let u = es.env_vals[gl_slot];
        if u == PV_TDZ { return throw_tdz(es, name); }
        if world_off(world) == 0 { global_ic_fill(es, at, world, global, name, 1, gl_slot); }
        push(es, val_unpack(u));
        if for_call { push(es, v_undef()); }
        return true;
    }
    let p = own_prop(es, global, name);
    if p >= 0 && (es.props[p].flags & PF_ACCESSOR) == 0 {
        let u = es.props[p].v;
        if world_off(world) == 0 { global_ic_fill(es, at, world, global, name, 2, p); }
        push(es, val_unpack(u));
        if for_call { push(es, v_undef()); }
        return true;
    }
    if p >= 0 && (es.props[p].flags & PF_ACCESSOR) != 0 && name == es.dom_document &&
       es.realms.len == 1 && es.dom_doc_getter >= 0 && es.doc >= 0 && es.doc < es.nodes.len {
        let dw: i64 = es.nodes[es.doc].wrap;
        let g = es.accessors[prop_access(es.props[p])].getter;
        if dw >= 0 && g >= 0 && es.objs[g].cls == OC_FUNC && es.objs[g].a == es.dom_doc_getter as i64 {
            mark_proto(es, global);
            if world_off(world) == 0 { global_ic_fill(es, at, world, global, name, 3, p); }
            push(es, v_obj(dw));
            if for_call { push(es, v_undef()); }
            return true;
        }
    }
    let found, ok2 = has_property(es, global, name);
    if !ok2 { return false; }
    if !found { return throw_not_defined(es, name); }
    let v, ok3 = get_from(es, global, name, v_obj(global));
    if !ok3 { return false; }
    push(es, v);
    if for_call { push(es, v_undef()); }
    return true;
}
// The texts at from..to of the stack as one.
fn concat_stack(es: Es&, from: i64, to: i64) -> i64 {
    var total: i64 = 0;
    var non_empty: i64 = 0;
    var last_id: i64 = A_EMPTY;
    for i in from..to {
        let sid: i64 = es.stack[i].r;
        let sl = es.strs[sid].len;
        if sl > 0 {
            total += sl;
            non_empty += 1;
            last_id = sid;
        }
    }
    if non_empty <= 1 { return last_id; }
    let start = es.units.len;
    es.units.resize(start + total, 0);
    var pos = start;
    for i in from..to {
        let sid: i64 = es.stack[i].r;
        let sl = es.strs[sid].len;
        if sl > 0 {
            let ss = es.strs[sid].start;
            es.units[pos..pos + sl].copy_from(es.units[ss..ss + sl]);
            pos += sl;
        }
    }
    let before = strs_len(es);
    var res = str_appended(es, start, start, true);
    if res >= before && es.gc_floor > 0 { res = manage_result(es, res); }
    return res;
}
fn exec_concat(es: Es&, count: i64) {
    let base = es.sp - count;
    // A long text that is added to at either end grows in place.
    var long: i64 = -1;
    var most: i64 = 255;
    for i in base..es.sp {
        let len = es.strs[es.stack[i].r].len;
        if len > most { long = i; most = len; }
    }
    let res = if long < 0 { concat_stack(es, base, es.sp) } else {
        let before = concat_stack(es, base, long);
        let after = concat_stack(es, long + 1, es.sp);
        str_concat(es, str_concat(es, before, es.stack[long].r), after)
    };
    es.stack[base] = v_str(res);
    es.sp = base + 1;
}
recursive fn exec_set_prop_slow(es: Es&, b: Val, key: i64, v: Val, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    es.set_failed = false;
    var ok = set(es, b, key, v);
    if ok && es.set_failed { ok = set_failure(es, fi); }
    return ok;
}
recursive fn exec_set_elem_slow(es: Es&, b: Val, k: Val, v: Val, fi: i64, pc: i64) -> bool {
    es.frames[fi].pc = pc;
    es.set_failed = false;
    var ok = true;
    if k.k == VK_NUM { ok = set_index(es, b, k.n, v); }
    else {
        let key, ok2 = to_key(es, k);
        if !ok2 { ok = false; } else { ok = set(es, b, key, v); }
    }
    if ok && es.set_failed { ok = set_failure(es, fi); }
    return ok;
}
recursive fn exec_get_prop_slow(es: Es&, b: Val, key: i64, fi: i64, pc: i64, is_method: bool) -> bool {
    es.frames[fi].pc = pc;
    let v, ok = get(es, b, key);
    if !ok { return false; }
    es.stack[es.sp - 1] = v;
    if is_method { push(es, b); }
    return true;
}
fn exec_seq_op(es: Es&, a: Val, b: Val, negate: bool, pc: i64, code_base: i64) -> i64 {
    var eq = false;
    if a.k == b.k {
        if a.k == VK_NUM { eq = a.n == b.n; }
        else if a.k == VK_OBJ || a.k == VK_BOOL || a.k == VK_SYM || a.k == VK_BIG { eq = a.r == b.r; }
        else if a.k == VK_STR { eq = a.r == b.r || str_eq(es, a.r, b.r); }
        else { eq = true; }
    } else if a.k == VK_HOLE || b.k == VK_HOLE {
        eq = (a.k == VK_UNDEF && b.k == VK_HOLE) || (a.k == VK_HOLE && b.k == VK_UNDEF);
    }
    let res = if negate { !eq } else { eq };
    let next = es.code[pc];
    if next == OP_JF {
        es.sp -= 1;
        if res { return pc + 2; }
        let tw = es.code[pc + 1] as i64;
        return code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) });
    }
    if next == OP_JT && es.gc_retired < RETIRED_FRAME_LIMIT {
        es.sp -= 1;
        if res {
            let tw = es.code[pc + 1] as i64;
            return code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) });
        }
        return pc + 2;
    }
    if next == OP_JT_KEEP {
        if res {
            es.stack[es.sp - 1] = v_bool(true);
            let tw = es.code[pc + 1] as i64;
            return code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) });
        }
        es.sp -= 1;
        return pc + 2;
    }
    if next == OP_JF_KEEP {
        if !res {
            es.stack[es.sp - 1] = v_bool(false);
            let tw = es.code[pc + 1] as i64;
            return code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) });
        }
        es.sp -= 1;
        return pc + 2;
    }
    es.stack[es.sp - 1] = v_bool(res);
    return pc;
}
fn exec_scan_op(es: Es&, env: i64, pc: i64, code_base: i64, keep: bool) -> i64 {
    let w0 = es.code[pc] as i64;
    let top = code_base + (if w0 < CODE_WIDE { w0 } else { code_wide(es, pc, w0) });
    let w1 = es.code[pc + 1] as i64;
    let raw1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc + 1, w1) };
    let w2 = es.code[pc + 2] as i64;
    let body = code_base + (if w2 < CODE_WIDE { w2 } else { code_wide(es, pc + 2, w2) });
    let w3 = es.code[pc + 3] as i64;
    let exit = code_base + (if w3 < CODE_WIDE { w3 } else { code_wide(es, pc + 3, w3) });
    if raw1 == SCAN_TRUTHY { return scan_truthy_loop(es, env, top, body, exit); }
    if raw1 == SCAN_FILL { return fill_strided_loop(es, env, top, body, exit); }
    return scan_loop(es, env, top, code_base + raw1, body, exit, keep);
}
// These errors are reported after the constructor body has returned.
fn constructor_caller(es: const Es&, fi: i64) -> i64 {
    if es.builtin_fp == fi { return es.builtin_realm; }
    if fi > 0 { return world_realm(es.frames[fi - 1].world); }
    return es.realm;
}
// Give back the environments from `env` out to `entry_env`, while they are the newest.
fn drop_envs(es: Es&, env: i64, entry_env: i64) {
    var e = env;
    while e == envs_len(es) - 1 {
        let x_start = es.envs[e].start;
        let x_parent = es.envs[e].parent;
        if es.jit_live_env_vals >= 0 { es.jit_live_env_vals = x_start; } else { es.env_vals.resize(x_start); }
        if es.jit_live_envs >= 0 { es.jit_live_envs = e; } else { es.envs.resize(e); }
        if e == entry_env { break; }
        e = x_parent;
    }
}
fn exec_return_val(es: Es&, v_in: Val, fi: i64, env: i64) -> bool, bool {
    var v = v_in;
    let f_tmpl = es.frames[fi].tmpl;
    let f_entry_env = es.frames[fi].entry_env;
    if es.frames[fi].construct {
        if v.k != VK_OBJ {
            if (es.tmpls[f_tmpl].flags & TF_DERIVED) != 0 && v.k != VK_UNDEF {
                es.exc = make_realm_error(es, constructor_caller(es, fi), P_TYPE_ERROR,
                    "Derived constructors may only return object or undefined");
                return false, true;
            }
            v = val_unpack(es.env_vals[es.envs[f_entry_env].start + es.tmpls[f_tmpl].this_slot]);
            if v.k == VK_TDZ {
                es.exc = make_realm_error(es, constructor_caller(es, fi), P_REFERENCE_ERROR,
                    "Must call super constructor in derived class before accessing 'this' or returning from derived constructor");
                return false, true;
            }
        }
    }
    if (es.tmpls[f_tmpl].flags & TF_CLOSED) != 0 && es.frames[fi].gen < 0 { drop_envs(es, env, f_entry_env); }
    let f_args = es.frames[fi].args;
    let f_stop = es.frames[fi].stop;
    es.hp = es.frames[fi].hbase;
    es.stack[f_args - 2] = v;
    es.sp = f_args - 1;
    es.fp -= 1;
    return true, f_stop;
}
fn heap_mark(es: const Es&) -> HeapMark {
    return HeapMark {
        objs: objs_len(es), props: props_len(es), accessors: accessors_len(es), els: els_len(es),
        envs: envs_len(es), env_vals: env_vals_len(es), maptabs: es.maptabs.len, mapents: mapents_len(es),
        strs: strs_len(es), units: es.units.len, bytes: es.bytes.len, pixels: es.ipix.len, nodes: es.nodes.len
    };
}
recursive fn run_loop(es: Es&, floor: i64, can_pause: bool) -> i64 {
    es.debug_escape = 0;
    let before = heap_mark(es);
    var limit: i64 = 0;      // the heap's weight at which to collect, 0 when not known yet
    var turns = LOOP_TURNS;  // back edges to go before memory is looked at and compiled code asked to take a loop over
    var turns_left: i64 = 0; // the rest of them, when memory has to be looked at before
    var turns_off: i64 = 0;  // how often not to ask, after it could not
    var due = false;
    var fi = es.fp - 1;
    var pc = es.frames[fi].pc;
    var env = es.frames[fi].env;
    var env_start = if env >= 0 { es.envs[env].start } else { 0 };
    var code_base = es.tmpls[es.frames[fi].tmpl].code_start;
    if pc < 0 {
        // resumed with throw
        pc = -1 - pc;
        es.frames[fi].pc = pc;
        if !unwind(es, floor) { return 1; }
        fi = es.fp - 1; pc = es.frames[fi].pc; env = es.frames[fi].env;
        env_start = if env >= 0 { es.envs[env].start } else { 0 };
        code_base = es.tmpls[es.frames[fi].tmpl].code_start;
    }
    loop {
        if es.debug_step != 0 && !es.debug_silent && debug_step_check(es, fi, pc) {
            es.frames[fi].pc = pc;
            es.frames[fi].env = env;
            es.debug_step = 0;
            host_pause(es, false, false, -1, -2);
            fi = es.fp - 1;
            env = es.frames[fi].env;
            env_start = if env >= 0 { es.envs[env].start } else { 0 };
            code_base = es.tmpls[es.frames[fi].tmpl].code_start;
        }
        var op = es.code[pc];
        let op_pc = pc;
        pc += 1;
        if op == OP_BREAK {
            if !es.debug_silent && !es.in_pause_loop && es.debug_skip_once_pc != op_pc && (es.realms[world_realm(es.frames[fi].world)].debug_mask & 1) != 0 {
                es.frames[fi].pc = op_pc;
                es.frames[fi].env = env;
                es.debug_step = 0;
                host_pause(es, false, false, -1, op_pc);
                fi = es.fp - 1;
                env = es.frames[fi].env;
                env_start = if env >= 0 { es.envs[env].start } else { 0 };
                code_base = es.tmpls[es.frames[fi].tmpl].code_start;
            }
            if es.debug_skip_once_pc == op_pc { es.debug_skip_once_pc = -1; }
            op = if es.code[op_pc] == OP_BREAK as u16 { dict_or(es.debug_bps, op_pc, OP_NOP) as u16 } else { es.code[op_pc] };
        } else if es.debug_skip_once_pc >= 0 && op_pc != es.debug_skip_once_pc {
            es.debug_skip_once_pc = -1;
        }
        var ok = true;
        if op >= OP_COLD_BASE {
            let npc, cok = exec_cold_op(es, op, fi, pc, env, code_base);
            pc = npc;
            ok = cok;
            if limit == 0 { limit = task_limit(es); } else if gc_weight(es) >= limit { turns_left += turns; turns = 0; }
        } else {
        match op {
            OP_NOP => {},
            OP_UNDEF => { push(es, v_undef()); },
            OP_NULL => { push(es, v_null()); },
            OP_TRUE => { push(es, v_bool(true)); },
            OP_FALSE => { push(es, v_bool(false)); },
            OP_CONST => {
                let w = es.code[pc] as i64;
                let idx = if w < CODE_WIDE { w } else { code_wide(es, pc, w) };
                pc += 1;
                let u = es.consts[idx];
                let v = if u < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(u) } } else { Val { k: ((u >> 32) & 0xFFFF) as! i32, r: (u as! u32) as! i32, n: 0.0 } };
                let sp = es.sp;
                if sp < es.stack.len { es.stack[sp] = v; es.sp = sp + 1; } else { push_grow(es, v); }
            },
            OP_STR => {
                let w = es.code[pc] as i64;
                let s = if w < CODE_WIDE { w } else { code_wide(es, pc, w) };
                pc += 1;
                let sp = es.sp;
                if sp < es.stack.len { es.stack[sp] = v_str(s); es.sp = sp + 1; } else { push_grow(es, v_str(s)); }
            },
            OP_POP => { es.sp -= 1; },
            OP_DUP => { push(es, es.stack[es.sp - 1]); },
            OP_GET_LOCAL => {
                let w = es.code[pc] as i64;
                let slot = if w < CODE_WIDE { w } else { code_wide(es, pc, w) };
                pc += 1;
                let u = es.env_vals[env_start + slot];
                let v = if u < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(u) } } else { Val { k: ((u >> 32) & 0xFFFF) as! i32, r: (u as! u32) as! i32, n: 0.0 } };
                let sp = es.sp;
                if sp < es.stack.len { es.stack[sp] = v; es.sp = sp + 1; } else { push_grow(es, v); }
            },
            OP_SET_LOCAL => {
                let w = es.code[pc] as i64;
                let slot = if w < CODE_WIDE { w } else { code_wide(es, pc, w) };
                pc += 1;
                es.env_vals[env_start + slot] = val_pack(es.stack[es.sp - 1]);
            },
            OP_SET_LOCAL_POP => {
                let w = es.code[pc] as i64;
                let slot = if w < CODE_WIDE { w } else { code_wide(es, pc, w) };
                pc += 1;
                es.sp -= 1;
                es.env_vals[env_start + slot] = val_pack(es.stack[es.sp]);
            },
            OP_INC_LOCAL => {
                let w = es.code[pc] as i64;
                let slot = if w < CODE_WIDE { w } else { code_wide(es, pc, w) };
                pc += 1;
                let idx = env_start + slot;
                let u = es.env_vals[idx];
                if u < PV_TAG { es.env_vals[idx] = val_pack_num(f64_from(u) + 1.0); }
                else { ok = slow_inc_local(es, idx, false, fi, pc); }
            },
            OP_DEC_LOCAL => {
                let w = es.code[pc] as i64;
                let slot = if w < CODE_WIDE { w } else { code_wide(es, pc, w) };
                pc += 1;
                let idx = env_start + slot;
                let u = es.env_vals[idx];
                if u < PV_TAG { es.env_vals[idx] = val_pack_num(f64_from(u) - 1.0); }
                else { ok = slow_inc_local(es, idx, true, fi, pc); }
            },
            OP_GET_LOCAL_PROP => {
                let sw = es.code[pc] as i64;
                let slot = if sw < CODE_WIDE { sw } else { code_wide(es, pc, sw) };
                let kw = es.code[pc + 1] as i64;
                let key = if kw < CODE_WIDE { kw } else { code_wide(es, pc + 1, kw) };
                pc += 2;
                let u = es.env_vals[env_start + slot];
                var pu: u64 = 0;
                var hit = false;
                if u >= PV_TAG {
                    let k = ((u >> 32) & 0xFFFF) as! i64;
                    if k == VK_OBJ {
                        let o: i64 = pv_r(u);
                        let cls = es.objs[o].cls;
                        if cls == OC_PLAIN {
                            let p = cached_field(es, pc, o, key);
                            if p >= 0 {
                                if (es.props[p].flags & PF_ACCESSOR) == 0 { pu = es.props[p].v; hit = true; }
                            } else {
                                let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                                if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; hit = true; }
                            }
                        } else if cls == OC_ARRAY && key == A_LENGTH {
                            let lv = v_int(es.objs[o].el_len);
                            let sp = es.sp;
                            if sp < es.stack.len { es.stack[sp] = lv; es.sp = sp + 1; } else { push_grow(es, lv); }
                            continue;
                        } else if cls == OC_NODE && world_off(es.frames[fi].world) == 0 {
                            let nb = es.objs[o].b;
                            if nb <= 0 || (nb == NODE_DOC && (es.names_used.count == 0 || !es.names_used.contains(key))) {
                                let cnt = es.objs[o].count;
                                if cnt == 0 || (cnt == 1 && es.props[es.objs[o].first].key != key) {
                                    let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                                    if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; hit = true; }
                                }
                            }
                        }
                    } else if k == VK_STR && key == A_LENGTH {
                        let lv = v_int(es.strs[pv_r(u)].len);
                        let sp = es.sp;
                        if sp < es.stack.len { es.stack[sp] = lv; es.sp = sp + 1; } else { push_grow(es, lv); }
                        continue;
                    }
                }
                if hit {
                    let op2 = es.code[pc];
                    if op2 == OP_JF {
                        let tw = es.code[pc + 1] as i64;
                        if tw < CODE_WIDE {
                            if pv_truthy(es, pu) { pc += 2; } else { pc = code_base + tw; }
                            continue;
                        }
                    } else if op2 == OP_JT {
                        let tw = es.code[pc + 1] as i64;
                        if tw < CODE_WIDE {
                            if pv_truthy(es, pu) { pc = code_base + tw; } else { pc += 2; }
                            continue;
                        }
                    } else if op2 == OP_SET_LOCAL_POP {
                        let sw2 = es.code[pc + 1] as i64;
                        if sw2 < CODE_WIDE {
                            es.env_vals[env_start + sw2] = pu;
                            pc += 2;
                            continue;
                        }
                    } else if op2 == OP_JF_KEEP {
                        let tw = es.code[pc + 1] as i64;
                        if tw < CODE_WIDE {
                            if pv_truthy(es, pu) { pc += 2; continue; }
                            let pv = if pu < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(pu) } } else { Val { k: ((pu >> 32) & 0xFFFF) as! i32, r: (pu as! u32) as! i32, n: 0.0 } };
                            let sp = es.sp;
                            if sp < es.stack.len { es.stack[sp] = pv; es.sp = sp + 1; } else { push_grow(es, pv); }
                            pc = code_base + tw;
                            continue;
                        }
                    } else if op2 == OP_STR {
                        let aw = es.code[pc + 1] as i64;
                        let op3 = es.code[pc + 2];
                        if aw < CODE_WIDE && (op3 == OP_SEQ || op3 == OP_SNE) && es.code[pc + 3] == OP_JF {
                            let tw = es.code[pc + 4] as i64;
                            if tw < CODE_WIDE {
                                let eq = pu >= PV_TAG && ((pu >> 32) & 0xFFFF) == VK_STR && (pv_r(pu) == aw || str_eq(es, pv_r(pu), aw));
                                let res = if op3 == OP_SEQ { eq } else { !eq };
                                if res { pc += 5; } else { pc = code_base + tw; }
                                continue;
                            }
                        }
                    }
                    let pv = if pu < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(pu) } } else { Val { k: ((pu >> 32) & 0xFFFF) as! i32, r: (pu as! u32) as! i32, n: 0.0 } };
                    let sp = es.sp;
                    if sp < es.stack.len { es.stack[sp] = pv; es.sp = sp + 1; } else { push_grow(es, pv); }
                } else {
                    ok = slow_get_local_prop(es, env_start + slot, key, fi, pc);
                }
            },
            OP_GET_LOCAL_METHOD => {
                let sw = es.code[pc] as i64;
                let slot = if sw < CODE_WIDE { sw } else { code_wide(es, pc, sw) };
                let kw = es.code[pc + 1] as i64;
                let key = if kw < CODE_WIDE { kw } else { code_wide(es, pc + 1, kw) };
                pc += 2;
                let u = es.env_vals[env_start + slot];
                if u >= PV_TAG && ((u >> 32) & 0xFFFF) == VK_OBJ {
                    let o: i64 = pv_r(u);
                    let cls = es.objs[o].cls;
                    var pu: u64 = 0;
                    var hit = false;
                    if cls == OC_PLAIN {
                        let p = cached_field(es, pc, o, key);
                        if p >= 0 {
                            if (es.props[p].flags & PF_ACCESSOR) == 0 { pu = es.props[p].v; hit = true; }
                        } else {
                            let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                            if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; hit = true; }
                        }
                    } else if ((cls == OC_ARRAY && key != A_LENGTH) || cls == OC_MAP || cls == OC_SET) && es.objs[o].count == 0 && es.objs[o].seed_idx < 0 {
                        let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                        if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; hit = true; }
                    } else if cls == OC_NODE && world_off(es.frames[fi].world) == 0 {
                        let nb = es.objs[o].b;
                        if nb <= 0 || (nb == NODE_DOC && (es.names_used.count == 0 || !es.names_used.contains(key))) {
                            let cnt = es.objs[o].count;
                            if cnt == 0 || (cnt == 1 && es.props[es.objs[o].first].key != key) {
                                let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                                if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; hit = true; }
                            }
                        }
                    }
                    if hit {
                        let pv = if pu < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(pu) } } else { Val { k: ((pu >> 32) & 0xFFFF) as! i32, r: (pu as! u32) as! i32, n: 0.0 } };
                        let sp = es.sp;
                        if sp + 1 < es.stack.len {
                            es.stack[sp] = pv;
                            es.stack[sp + 1] = v_obj(o);
                            es.sp = sp + 2;
                        } else { push_grow(es, pv); push(es, v_obj(o)); }
                        continue;
                    }
                }
                ok = slow_get_local_method(es, env_start + slot, key, fi, pc);
            },
            OP_GET_LOCAL_ELEM => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let w2 = es.code[pc + 1] as i64;
                let s2 = if w2 < CODE_WIDE { w2 } else { code_wide(es, pc + 1, w2) };
                pc += 2;
                let u1 = es.env_vals[env_start + s1];
                let u2 = es.env_vals[env_start + s2];
                if u1 >= PV_TAG && ((u1 >> 32) & 0xFFFF) == VK_OBJ && u2 < PV_TAG {
                    let idx = f64_to_index(f64_from(u2));
                    if idx >= 0 {
                        var o: i64 = pv_r(u1);
                        let cls = es.objs[o].cls;
                        if cls == OC_HOST {
                            let tv = typed_get(es, o, idx);
                            let sp = es.sp;
                            if sp < es.stack.len { es.stack[sp] = tv; es.sp = sp + 1; } else { push_grow(es, tv); }
                            continue;
                        }
                        if cls == OC_PROXY { o = live_snapshot(es, o); }
                        else if cls != OC_ARRAY && cls != OC_ARGUMENTS { o = -1; }
                        if o >= 0 {
                            let el_len: i64 = es.objs[o].el_len;
                            if idx < el_len {
                                let eu = if el_len <= es.objs[o].el_cap { es.els[(es.objs[o].el_start as i64) + idx] } else { val_pack(el_get(es, o, idx)) };
                                if eu != PV_HOLE {
                                    let op2 = es.code[pc];
                                    if op2 == OP_JF {
                                        let tw = es.code[pc + 1] as i64;
                                        if tw < CODE_WIDE {
                                            if pv_truthy(es, eu) { pc += 2; } else { pc = code_base + tw; }
                                            continue;
                                        }
                                    } else if op2 == OP_JT {
                                        let tw = es.code[pc + 1] as i64;
                                        if tw < CODE_WIDE {
                                            if pv_truthy(es, eu) { pc = code_base + tw; } else { pc += 2; }
                                            continue;
                                        }
                                    } else if op2 == OP_SET_LOCAL_POP {
                                        let sw2 = es.code[pc + 1] as i64;
                                        if sw2 < CODE_WIDE {
                                            es.env_vals[env_start + sw2] = eu;
                                            pc += 2;
                                            continue;
                                        }
                                    }
                                    let ev = if eu < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(eu) } } else { Val { k: ((eu >> 32) & 0xFFFF) as! i32, r: (eu as! u32) as! i32, n: 0.0 } };
                                    let sp = es.sp;
                                    if sp < es.stack.len { es.stack[sp] = ev; es.sp = sp + 1; } else { push_grow(es, ev); }
                                    continue;
                                }
                            }
                        }
                    }
                }
                ok = slow_get_local_elem(es, env_start + s1, env_start + s2, fi, pc);
            },
            OP_SET_LOCAL_ELEM_POP => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let w2 = es.code[pc + 1] as i64;
                let s2 = if w2 < CODE_WIDE { w2 } else { code_wide(es, pc + 1, w2) };
                pc += 2;
                let v = pop(es);
                let u1 = es.env_vals[env_start + s1];
                let u2 = es.env_vals[env_start + s2];
                if u1 >= PV_TAG && ((u1 >> 32) & 0xFFFF) == VK_OBJ && u2 < PV_TAG {
                    let o: i64 = pv_r(u1);
                    if es.objs[o].cls == OC_ARRAY {
                        let el_len: i64 = es.objs[o].el_len;
                        let idx = f64_to_index(f64_from(u2));
                        if idx >= 0 && idx < el_len && el_len <= es.objs[o].el_cap && es.objs[o].count == 0 && es.objs[o].seed_idx < 0 && pv_k(es.objs[o].pv) != VK_BOOL {
                            let eslot = (es.objs[o].el_start as i64) + idx;
                            if es.els[eslot] != PV_HOLE {
                                es.els[eslot] = val_pack(v);
                                continue;
                            }
                        }
                    } else if es.objs[o].cls == OC_HOST && v.k == VK_NUM && es.objs[o].a != TK_I64 && es.objs[o].a != TK_U64 {
                        let idx = f64_to_index(f64_from(u2));
                        if idx >= 0 { typed_put(es, o, idx, v.n); continue; }
                    }
                }
                ok = slow_set_local_elem_pop(es, env_start + s1, env_start + s2, v, fi, pc);
            },
            OP_ADD_LOCAL_LOCAL => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let w2 = es.code[pc + 1] as i64;
                let s2 = if w2 < CODE_WIDE { w2 } else { code_wide(es, pc + 1, w2) };
                pc += 2;
                let u1 = es.env_vals[env_start + s1];
                let u2 = es.env_vals[env_start + s2];
                if u1 < PV_TAG && u2 < PV_TAG {
                    es.env_vals[env_start + s1] = val_pack_num(f64_from(u1) + f64_from(u2));
                    if es.code[pc] == OP_JMP && turns > 0 && es.gc_retired < RETIRED_FRAME_LIMIT {
                        turns -= 1;
                        let tw = es.code[pc + 1] as i64;
                        if tw < CODE_WIDE { pc = code_base + tw; }
                    }
                } else {
                    ok = slow_add_local_local(es, env_start + s1, env_start + s2, false, fi, pc);
                }
            },
            OP_SUB_LOCAL_LOCAL => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let w2 = es.code[pc + 1] as i64;
                let s2 = if w2 < CODE_WIDE { w2 } else { code_wide(es, pc + 1, w2) };
                pc += 2;
                let u1 = es.env_vals[env_start + s1];
                let u2 = es.env_vals[env_start + s2];
                if u1 < PV_TAG && u2 < PV_TAG {
                    es.env_vals[env_start + s1] = val_pack_num(f64_from(u1) - f64_from(u2));
                    if es.code[pc] == OP_JMP && turns > 0 && es.gc_retired < RETIRED_FRAME_LIMIT {
                        turns -= 1;
                        let tw = es.code[pc + 1] as i64;
                        if tw < CODE_WIDE { pc = code_base + tw; }
                    }
                } else {
                    ok = slow_add_local_local(es, env_start + s1, env_start + s2, true, fi, pc);
                }
            },
            OP_ADD_PROP_POP => {
                let sw = es.code[pc] as i64;
                let slot = if sw < CODE_WIDE { sw } else { code_wide(es, pc, sw) };
                let kw = es.code[pc + 1] as i64;
                let key = if kw < CODE_WIDE { kw } else { code_wide(es, pc + 1, kw) };
                pc += 2;
                let rhs = pop(es);
                let u = es.env_vals[env_start + slot];
                if rhs.k == VK_NUM && u >= PV_TAG && ((u >> 32) & 0xFFFF) == VK_OBJ {
                    let o: i64 = pv_r(u);
                    if es.objs[o].cls == OC_PLAIN {
                        let p = cached_field(es, pc, o, key);
                        if p >= 0 && (es.props[p].flags & (PF_WRITE | PF_ACCESSOR)) == PF_WRITE {
                            let cur = es.props[p].v;
                            if cur < PV_TAG {
                                es.props[p].v = val_pack_num(f64_from(cur) + rhs.n);
                                continue;
                            }
                        }
                    }
                }
                ok = slow_add_prop_pop(es, env_start + slot, key, rhs, fi, pc);
            },
            OP_LT_LOCAL_JF => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let w2 = es.code[pc + 1] as i64;
                let s2 = if w2 < CODE_WIDE { w2 } else { code_wide(es, pc + 1, w2) };
                let tw = es.code[pc + 2] as i64;
                let tgt = if tw < CODE_WIDE { tw } else { code_wide(es, pc + 2, tw) };
                pc += 3;
                let u1 = es.env_vals[env_start + s1];
                let u2 = es.env_vals[env_start + s2];
                if u1 < PV_TAG && u2 < PV_TAG {
                    if !(f64_from(u1) < f64_from(u2)) { pc = code_base + tgt; }
                } else {
                    let take, ok2 = slow_cond_jf(es, OP_LT_LOCAL_JF, env_start + s1, env_start + s2, fi, pc);
                    if !ok2 { ok = false; } else if take != 0 { pc = code_base + tgt; }
                }
            },
            OP_LE_LOCAL_JF => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let w2 = es.code[pc + 1] as i64;
                let s2 = if w2 < CODE_WIDE { w2 } else { code_wide(es, pc + 1, w2) };
                let tw = es.code[pc + 2] as i64;
                let tgt = if tw < CODE_WIDE { tw } else { code_wide(es, pc + 2, tw) };
                pc += 3;
                let u1 = es.env_vals[env_start + s1];
                let u2 = es.env_vals[env_start + s2];
                if u1 < PV_TAG && u2 < PV_TAG {
                    if !(f64_from(u1) <= f64_from(u2)) { pc = code_base + tgt; }
                } else {
                    let take, ok2 = slow_cond_jf(es, OP_LE_LOCAL_JF, env_start + s1, env_start + s2, fi, pc);
                    if !ok2 { ok = false; } else if take != 0 { pc = code_base + tgt; }
                }
            },
            OP_LT_LEN_JF => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let w2 = es.code[pc + 1] as i64;
                let s2 = if w2 < CODE_WIDE { w2 } else { code_wide(es, pc + 1, w2) };
                let tw = es.code[pc + 2] as i64;
                let tgt = if tw < CODE_WIDE { tw } else { code_wide(es, pc + 2, tw) };
                pc += 3;
                let u1 = es.env_vals[env_start + s1];
                let u2 = es.env_vals[env_start + s2];
                if u1 < PV_TAG && u2 >= PV_TAG && ((u2 >> 32) & 0xFFFF) == VK_OBJ {
                    let o: i64 = pv_r(u2);
                    if es.objs[o].cls == OC_ARRAY {
                        if !(f64_from(u1) < (es.objs[o].el_len as f64)) { pc = code_base + tgt; }
                        continue;
                    }
                    if es.objs[o].cls == OC_HOST {
                        let tlen = typed_plain_length(es, o, pc);
                        if tlen >= 0 {
                            if !(f64_from(u1) < (tlen as f64)) { pc = code_base + tgt; }
                            continue;
                        }
                    }
                }
                let take, ok2 = slow_cond_jf(es, OP_LT_LEN_JF, env_start + s1, env_start + s2, fi, pc);
                if !ok2 { ok = false; } else if take != 0 { pc = code_base + tgt; }
            },
            OP_LT_IMM_JF => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let imm = es.code[pc + 1] as i64;
                let tw = es.code[pc + 2] as i64;
                let tgt = if tw < CODE_WIDE { tw } else { code_wide(es, pc + 2, tw) };
                pc += 3;
                let u1 = es.env_vals[env_start + s1];
                if u1 < PV_TAG {
                    if !(f64_from(u1) < (imm as f64)) { pc = code_base + tgt; }
                } else {
                    let take, ok2 = slow_cond_jf(es, OP_LT_IMM_JF, env_start + s1, imm, fi, pc);
                    if !ok2 { ok = false; } else if take != 0 { pc = code_base + tgt; }
                }
            },
            OP_GT_IMM_JF => {
                let w1 = es.code[pc] as i64;
                let s1 = if w1 < CODE_WIDE { w1 } else { code_wide(es, pc, w1) };
                let imm = es.code[pc + 1] as i64;
                let tw = es.code[pc + 2] as i64;
                let tgt = if tw < CODE_WIDE { tw } else { code_wide(es, pc + 2, tw) };
                pc += 3;
                let u1 = es.env_vals[env_start + s1];
                if u1 < PV_TAG {
                    if !(f64_from(u1) > (imm as f64)) { pc = code_base + tgt; }
                } else {
                    let take, ok2 = slow_cond_jf(es, OP_GT_IMM_JF, env_start + s1, imm, fi, pc);
                    if !ok2 { ok = false; } else if take != 0 { pc = code_base + tgt; }
                }
            },
            OP_CONCAT => {
                let cw = es.code[pc] as i64;
                let cnt = if cw < CODE_WIDE { cw } else { code_wide(es, pc, cw) };
                pc += 1;
                exec_concat(es, cnt);
            },
            OP_GET_VAR => {
                let hw = es.code[pc] as i64;
                var h = if hw < CODE_WIDE { hw } else { code_wide(es, pc, hw) };
                let sw = es.code[pc + 1] as i64;
                let s = if sw < CODE_WIDE { sw } else { code_wide(es, pc + 1, sw) };
                pc += 2;
                var e = env;
                while h > 0 { e = es.envs[e].parent; h -= 1; }
                let slot = es.envs[e].start + s;
                var u = es.env_vals[slot];
                if pv_k(u) == VK_SEED {
                    let obj = seed_obj_for(es, world_realm(es.frames[fi].world), pv_r(u));
                    u = pv_tag(VK_OBJ, obj as i32);
                    es.env_vals[slot] = u;
                }
                let v = if u < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(u) } } else { Val { k: ((u >> 32) & 0xFFFF) as! i32, r: (u as! u32) as! i32, n: 0.0 } };
                let sp = es.sp;
                if sp < es.stack.len { es.stack[sp] = v; es.sp = sp + 1; } else { push_grow(es, v); }
            },
            OP_SET_VAR => {
                let hw = es.code[pc] as i64;
                var h = if hw < CODE_WIDE { hw } else { code_wide(es, pc, hw) };
                let sw = es.code[pc + 1] as i64;
                let s = if sw < CODE_WIDE { sw } else { code_wide(es, pc + 1, sw) };
                pc += 2;
                var e = env;
                while h > 0 { e = es.envs[e].parent; h -= 1; }
                es.env_vals[es.envs[e].start + s] = val_pack(es.stack[es.sp - 1]);
                if es.code[pc] == OP_POP { es.sp -= 1; pc += 1; }
            },
            OP_GET_GLOBAL => {
                let nw = es.code[pc] as i64;
                let name = if nw < CODE_WIDE { nw } else { code_wide(es, pc, nw) };
                pc += 1;
                let world = es.frames[fi].world;
                let global = es.realms[world_realm(world)].global;
                var u: u64 = 0;
                var got_u = false;
                let at = pc & (GLOBAL_SITES - 1);
                if world_off(world) == 0 && es.global_ic.len > 0 {
                    if es.global_ic[at].ver == (es.proto_ver as! i32) && es.global_ic[at].world == world &&
                       es.global_ic[at].obj == global && es.global_ic[at].key == name {
                        let idx: i64 = es.global_ic[at].idx;
                        if es.global_ic[at].kind == 1 {
                            u = es.env_vals[idx]; got_u = true;
                        } else if es.global_ic[at].kind == 3 && es.realms.len == 1 && es.doc >= 0 && es.doc < es.nodes.len && es.nodes[es.doc].wrap >= 0 {
                            u = pv_tag(VK_OBJ, es.nodes[es.doc].wrap); got_u = true;
                        } else if idx >= es.objs[global].first && idx <= es.objs[global].last && es.props[idx].key == name && (es.props[idx].flags & (PF_ACCESSOR | PF_DELETED)) == 0 {
                            u = es.props[idx].v; got_u = true;
                        }
                    }
                }
                if !got_u {
                    ok = slow_get_global(es, world, global, name, at, fi, pc, false);
                } else {
                    let op2 = es.code[pc];
                    if (op2 == OP_GET_METHOD || op2 == OP_GET_PROP) && u >= PV_TAG && ((u >> 32) & 0xFFFF) == VK_OBJ {
                        let kw = es.code[pc + 1] as i64;
                        if kw < CODE_WIDE {
                            let o: i64 = pv_r(u);
                            let cls = es.objs[o].cls;
                            var pu: u64 = 0;
                            var mhit = false;
                            let site = pc + 2;
                            if cls == OC_PLAIN {
                                let p = cached_field(es, site, o, kw);
                                if p >= 0 {
                                    if (es.props[p].flags & PF_ACCESSOR) == 0 { pu = es.props[p].v; mhit = true; }
                                } else {
                                    let pp = cached_proto_prop(es, site, es.objs[o].proto, kw);
                                    if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; mhit = true; }
                                }
                            } else if cls == OC_NODE && world_off(es.frames[fi].world) == 0 {
                                let nb = es.objs[o].b;
                                if nb <= 0 || (nb == NODE_DOC && (es.names_used.count == 0 || !es.names_used.contains(kw))) {
                                    let cnt = es.objs[o].count;
                                    if cnt == 0 || (cnt == 1 && es.props[es.objs[o].first].key != kw) {
                                        let pp = cached_proto_prop(es, site, es.objs[o].proto, kw);
                                        if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; mhit = true; }
                                    }
                                }
                            }
                            if mhit {
                                pc = site;
                                let pv = if pu < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(pu) } } else { Val { k: ((pu >> 32) & 0xFFFF) as! i32, r: (pu as! u32) as! i32, n: 0.0 } };
                                let sp = es.sp;
                                if op2 == OP_GET_METHOD {
                                    if sp + 1 < es.stack.len {
                                        es.stack[sp] = pv;
                                        es.stack[sp + 1] = v_obj(o);
                                        es.sp = sp + 2;
                                    } else { push_grow(es, pv); push(es, v_obj(o)); }
                                } else {
                                    if sp < es.stack.len { es.stack[sp] = pv; es.sp = sp + 1; } else { push_grow(es, pv); }
                                }
                                continue;
                            }
                        }
                    }
                    let v = if u < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(u) } } else { Val { k: ((u >> 32) & 0xFFFF) as! i32, r: (u as! u32) as! i32, n: 0.0 } };
                    let sp = es.sp;
                    if sp < es.stack.len { es.stack[sp] = v; es.sp = sp + 1; } else { push_grow(es, v); }
                }
            },
            OP_GET_GLOBAL_CALL => {
                let nw = es.code[pc] as i64;
                let name = if nw < CODE_WIDE { nw } else { code_wide(es, pc, nw) };
                pc += 1;
                let world = es.frames[fi].world;
                let global = es.realms[world_realm(world)].global;
                var u: u64 = 0;
                var got_u = false;
                let at = pc & (GLOBAL_SITES - 1);
                if world_off(world) == 0 && es.global_ic.len > 0 {
                    if es.global_ic[at].ver == (es.proto_ver as! i32) && es.global_ic[at].world == world &&
                       es.global_ic[at].obj == global && es.global_ic[at].key == name {
                        let idx: i64 = es.global_ic[at].idx;
                        if es.global_ic[at].kind == 1 {
                            u = es.env_vals[idx]; got_u = true;
                        } else if es.global_ic[at].kind == 3 && es.realms.len == 1 && es.doc >= 0 && es.doc < es.nodes.len && es.nodes[es.doc].wrap >= 0 {
                            u = pv_tag(VK_OBJ, es.nodes[es.doc].wrap); got_u = true;
                        } else if idx >= es.objs[global].first && idx <= es.objs[global].last && es.props[idx].key == name && (es.props[idx].flags & (PF_ACCESSOR | PF_DELETED)) == 0 {
                            u = es.props[idx].v; got_u = true;
                        }
                    }
                }
                if !got_u {
                    ok = slow_get_global(es, world, global, name, at, fi, pc, true);
                } else {
                    let v = if u < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(u) } } else { Val { k: ((u >> 32) & 0xFFFF) as! i32, r: (u as! u32) as! i32, n: 0.0 } };
                    let sp = es.sp;
                    if sp + 1 < es.stack.len {
                        es.stack[sp] = v;
                        es.stack[sp + 1] = v_undef();
                        es.sp = sp + 2;
                    } else { push_grow(es, v); push(es, v_undef()); }
                }
            },
            OP_GET_PROP => {
                let kw = es.code[pc] as i64;
                let key = if kw < CODE_WIDE { kw } else { code_wide(es, pc, kw) };
                pc += 1;
                let b = es.stack[es.sp - 1];
                if b.k == VK_OBJ {
                    let o: i64 = b.r;
                    let cls = es.objs[o].cls;
                    if cls == OC_PLAIN {
                        let p = cached_field(es, pc, o, key);
                        if p >= 0 {
                            if (es.props[p].flags & PF_ACCESSOR) == 0 { es.stack[es.sp - 1] = val_unpack(es.props[p].v); continue; }
                        } else {
                            let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                            if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { es.stack[es.sp - 1] = val_unpack(es.props[pp].v); continue; }
                        }
                    } else if cls == OC_ARRAY {
                        if key == A_LENGTH { es.stack[es.sp - 1] = v_int(es.objs[o].el_len); continue; }
                        if es.objs[o].count == 0 && es.objs[o].seed_idx < 0 && (key_is_sym(key) || str_index(es, key) < 0) {
                            let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                            if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { es.stack[es.sp - 1] = val_unpack(es.props[pp].v); continue; }
                        }
                    } else if (cls == OC_NODE && world_off(es.frames[fi].world) == 0 && (es.objs[o].b <= 0 || (es.objs[o].b == NODE_DOC && (es.names_used.count == 0 || !es.names_used.contains(key))))) ||
                              (cls == OC_ARGUMENTS && es.objs[o].count == 0 && es.objs[o].seed_idx < 0 && (key == A_LENGTH || key_is_sym(key) || str_index(es, key) < 0)) {
                        var op_own: i64 = -1;
                        if es.objs[o].count > 0 || es.objs[o].seed_idx >= 0 { op_own = cached_field(es, pc, o, key); }
                        if op_own >= 0 {
                            if (es.props[op_own].flags & PF_ACCESSOR) == 0 { es.stack[es.sp - 1] = val_unpack(es.props[op_own].v); continue; }
                        } else {
                            let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                            if pp >= 0 {
                                let pflags = es.props[pp].flags;
                                if (pflags & PF_ACCESSOR) == 0 { es.stack[es.sp - 1] = val_unpack(es.props[pp].v); continue; }
                                let getter: i64 = es.accessors[pv_r(es.props[pp].v)].getter;
                                if getter < 0 { es.stack[es.sp - 1] = v_undef(); continue; }
                                if es.objs[getter].cls == OC_FUNC && es.tmpl_tier[es.objs[getter].a] < -1 {
                                    let sp0 = es.sp;
                                    push(es, v_obj(getter));
                                    push(es, b);
                                    if host_leaf(es, -es.tmpl_tier[es.objs[getter].a] - 2, sp0 + 2, 0) {
                                        let v = pop(es);
                                        es.stack[es.sp - 1] = v;
                                        continue;
                                    }
                                    es.sp = sp0;
                                }
                            }
                        }
                    }
                }
                ok = exec_get_prop_slow(es, b, key, fi, pc, false);
            },
            OP_GET_METHOD => {
                let kw = es.code[pc] as i64;
                let key = if kw < CODE_WIDE { kw } else { code_wide(es, pc, kw) };
                pc += 1;
                let b = es.stack[es.sp - 1];
                if b.k == VK_OBJ {
                    let o: i64 = b.r;
                    let cls = es.objs[o].cls;
                    var pu: u64 = 0;
                    var hit = false;
                    if cls == OC_PLAIN {
                        let p = cached_field(es, pc, o, key);
                        if p >= 0 {
                            if (es.props[p].flags & PF_ACCESSOR) == 0 { pu = es.props[p].v; hit = true; }
                        } else {
                            let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                            if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; hit = true; }
                        }
                    } else if ((cls == OC_ARRAY && key != A_LENGTH) || cls == OC_MAP || cls == OC_SET) && es.objs[o].count == 0 && es.objs[o].seed_idx < 0 {
                        let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                        if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; hit = true; }
                    } else if cls == OC_NODE && world_off(es.frames[fi].world) == 0 {
                        let nb = es.objs[o].b;
                        if nb <= 0 || (nb == NODE_DOC && (es.names_used.count == 0 || !es.names_used.contains(key))) {
                            let cnt = es.objs[o].count;
                            if cnt == 0 || (cnt == 1 && es.props[es.objs[o].first].key != key) {
                                let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                                if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) == 0 { pu = es.props[pp].v; hit = true; }
                            }
                        }
                    }
                    if hit {
                        es.stack[es.sp - 1] = val_unpack(pu);
                        let sp = es.sp;
                        if sp < es.stack.len { es.stack[sp] = b; es.sp = sp + 1; } else { push_grow(es, b); }
                        continue;
                    }
                }
                ok = exec_get_prop_slow(es, b, key, fi, pc, true);
            },
            OP_SET_PROP => {
                let kw = es.code[pc] as i64;
                let key = if kw < CODE_WIDE { kw } else { code_wide(es, pc, kw) };
                pc += 1;
                let v = pop(es);
                let b = es.stack[es.sp - 1];
                var done = false;
                if b.k == VK_OBJ && es.objs[b.r].cls == OC_PLAIN {
                    let p = cached_field(es, pc, b.r, key);
                    if p >= 0 && (es.props[p].flags & (PF_WRITE | PF_ACCESSOR)) == PF_WRITE {
                        es.props[p].v = val_pack(v);
                        done = true;
                    }
                }
                if !done { ok = exec_set_prop_slow(es, b, key, v, fi, pc); }
                if ok { es.stack[es.sp - 1] = v; }
            },
            OP_SET_PROP_POP => {
                let kw = es.code[pc] as i64;
                let key = if kw < CODE_WIDE { kw } else { code_wide(es, pc, kw) };
                pc += 1;
                let v = pop(es);
                let b = es.stack[es.sp - 1];
                var done = false;
                if b.k == VK_OBJ {
                    let o: i64 = b.r;
                    let cls = es.objs[o].cls;
                    if cls == OC_PLAIN {
                        let p = cached_field(es, pc, o, key);
                        if p >= 0 && (es.props[p].flags & (PF_WRITE | PF_ACCESSOR)) == PF_WRITE {
                            es.props[p].v = val_pack(v);
                            done = true;
                        }
                    } else if cls == OC_NODE && world_off(es.frames[fi].world) == 0 && es.objs[o].b <= 0 && es.objs[o].count == 0 && es.objs[o].seed_idx < 0 {
                        let pp = cached_proto_prop(es, pc, es.objs[o].proto, key);
                        if pp >= 0 && (es.props[pp].flags & PF_ACCESSOR) != 0 {
                            let setter: i64 = es.accessors[pv_r(es.props[pp].v)].setter;
                            if setter >= 0 && es.objs[setter].cls == OC_FUNC && es.tmpl_tier[es.objs[setter].a] < -1 {
                                let sp0 = es.sp;
                                if sp0 + 2 <= es.stack.len {
                                    es.stack[sp0] = b;
                                    es.stack[sp0 + 1] = v;
                                    es.sp = sp0 + 2;
                                    if host_leaf(es, -es.tmpl_tier[es.objs[setter].a] - 2, sp0 + 1, 1) {
                                        es.sp = sp0;
                                        done = true;
                                    } else { es.sp = sp0; }
                                } else {
                                    push(es, v_obj(setter));
                                    push(es, b);
                                    push(es, v);
                                    if host_leaf(es, -es.tmpl_tier[es.objs[setter].a] - 2, sp0 + 2, 1) {
                                        es.sp = sp0;
                                        done = true;
                                    } else { es.sp = sp0; }
                                }
                            }
                        }
                    }
                }
                if !done { ok = exec_set_prop_slow(es, b, key, v, fi, pc); }
                if ok { es.sp -= 1; }
            },
            OP_GET_ELEM => {
                let k = pop(es);
                let b = es.stack[es.sp - 1];
                if k.k == VK_NUM {
                    let idx = f64_to_index(k.n);
                    if idx >= 0 && b.k == VK_OBJ {
                        let o: i64 = b.r;
                        let cls = es.objs[o].cls;
                        if cls == OC_ARRAY || cls == OC_ARGUMENTS {
                            let el_len: i64 = es.objs[o].el_len;
                            if idx < el_len {
                                let v = if el_len <= es.objs[o].el_cap { val_unpack(es.els[(es.objs[o].el_start as i64) + idx]) } else { el_get(es, o, idx) };
                                if v.k != VK_HOLE { es.stack[es.sp - 1] = v; continue; }
                            }
                        } else if cls == OC_PROXY {
                            let items = live_snapshot(es, o);
                            if items >= 0 {
                                let ilen: i64 = es.objs[items].el_len;
                                if idx < ilen {
                                    let v = if ilen <= es.objs[items].el_cap { val_unpack(es.els[(es.objs[items].el_start as i64) + idx]) } else { el_get(es, items, idx) };
                                    if v.k != VK_HOLE { es.stack[es.sp - 1] = v; continue; }
                                }
                            }
                        } else if cls == OC_HOST {
                            es.stack[es.sp - 1] = typed_get(es, o, idx);
                            continue;
                        }
                    }
                    es.frames[fi].pc = pc;
                    let v, ok2 = get_index(es, b, k.n);
                    if ok2 { es.stack[es.sp - 1] = v; } else { ok = false; }
                } else {
                    es.frames[fi].pc = pc;
                    let key, ok2 = to_key(es, k);
                    if !ok2 { ok = false; }
                    else {
                        let v, ok3 = get(es, b, key);
                        if ok3 { es.stack[es.sp - 1] = v; } else { ok = false; }
                    }
                }
            },
            OP_SET_ELEM => {
                let v = pop(es);
                let k = pop(es);
                let b = es.stack[es.sp - 1];
                if k.k == VK_NUM && b.k == VK_OBJ && es.objs[b.r].cls == OC_ARRAY {
                    let o: i64 = b.r;
                    let idx = f64_to_index(k.n);
                    let el_len: i64 = es.objs[o].el_len;
                    if idx >= 0 && idx < el_len && el_len <= es.objs[o].el_cap && es.objs[o].count == 0 && es.objs[o].seed_idx < 0 && pv_k(es.objs[o].pv) != VK_BOOL {
                        let eslot = (es.objs[o].el_start as i64) + idx;
                        if es.els[eslot] != PV_HOLE { es.els[eslot] = val_pack(v); es.stack[es.sp - 1] = v; continue; }
                    }
                    if idx >= 0 && direct_array_write(es, o, idx) && idx <= el_len + 1000000 {
                        el_set(es, o, idx, v); es.stack[es.sp - 1] = v; continue;
                    }
                } else if k.k == VK_NUM && b.k == VK_OBJ && es.objs[b.r].cls == OC_HOST && v.k == VK_NUM && es.objs[b.r].a != TK_I64 && es.objs[b.r].a != TK_U64 {
                    let idx = f64_to_index(k.n);
                    if idx >= 0 { typed_put(es, b.r, idx, v.n); es.stack[es.sp - 1] = v; continue; }
                }
                ok = exec_set_elem_slow(es, b, k, v, fi, pc);
                if ok { es.stack[es.sp - 1] = v; }
            },
            OP_SET_ELEM_POP => {
                let v = pop(es);
                let k = pop(es);
                let b = es.stack[es.sp - 1];
                if k.k == VK_NUM && b.k == VK_OBJ && es.objs[b.r].cls == OC_ARRAY {
                    let o: i64 = b.r;
                    let idx = f64_to_index(k.n);
                    let el_len: i64 = es.objs[o].el_len;
                    if idx >= 0 && idx < el_len && el_len <= es.objs[o].el_cap && es.objs[o].count == 0 && es.objs[o].seed_idx < 0 && pv_k(es.objs[o].pv) != VK_BOOL {
                        let eslot = (es.objs[o].el_start as i64) + idx;
                        if es.els[eslot] != PV_HOLE { es.els[eslot] = val_pack(v); es.sp -= 1; continue; }
                    }
                    if idx >= 0 && direct_array_write(es, o, idx) && idx <= el_len + 1000000 {
                        el_set(es, o, idx, v); es.sp -= 1; continue;
                    }
                } else if k.k == VK_NUM && b.k == VK_OBJ && es.objs[b.r].cls == OC_HOST && v.k == VK_NUM && es.objs[b.r].a != TK_I64 && es.objs[b.r].a != TK_U64 {
                    let idx = f64_to_index(k.n);
                    if idx >= 0 { typed_put(es, b.r, idx, v.n); es.sp -= 1; continue; }
                }
                ok = exec_set_elem_slow(es, b, k, v, fi, pc);
                if ok { es.sp -= 1; }
            },
            OP_NEW_OBJECT => { push(es, v_obj(plain_obj(es))); },
            OP_NEW_ARRAY => { push(es, v_obj(array_new(es))); },
            OP_ARRAY_PUSH => { let v = pop(es); el_push(es, es.stack[es.sp - 1].r, v); },
            OP_DEFINE_FIELD => {
                let kw = es.code[pc] as i64;
                let key = if kw < CODE_WIDE { kw } else { code_wide(es, pc, kw) };
                pc += 1;
                let v = pop(es);
                let o: i64 = es.stack[es.sp - 1].r;
                if es.objs[o].cls == OC_PLAIN {
                    if es.objs[o].count == 0 && es.objs[o].seed_idx < 0 { add_prop(es, o, key, v, PF_DEFAULT); }
                    else { put_prop(es, o, key, v, PF_DEFAULT); }
                } else {
                    define_own(es, o, key, v, PF_DEFAULT);
                }
            },
            OP_CLOSURE => {
                let t = code_operand(es, pc);
                pc += 1;
                push(es, v_obj(closure_in_world(es, t, env, es.frames[fi].world)));
            },
            OP_ADD => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM {
                    let res = a.n + b.n;
                    if es.code[pc] == OP_SET_LOCAL_POP {
                        let sw = es.code[pc + 1] as i64;
                        if sw < CODE_WIDE {
                            es.sp -= 1;
                            es.env_vals[env_start + sw] = val_pack_num(res);
                            pc += 2;
                            if es.code[pc] == OP_JMP && turns > 0 && es.gc_retired < RETIRED_FRAME_LIMIT {
                                turns -= 1;
                                let tw = es.code[pc + 1] as i64;
                                if tw < CODE_WIDE { pc = code_base + tw; }
                            }
                            continue;
                        }
                    }
                    es.stack[es.sp - 1] = v_num(res);
                }
                else if a.k == VK_STR && b.k == VK_STR { es.stack[es.sp - 1] = v_str(str_concat(es, a.r, b.r)); }
                else if a.k == VK_STR && b.k == VK_NUM {
                    es.stack[es.sp - 1] = v_str(str_concat_num(es, a.r, b.n));
                } else if a.k == VK_NUM && b.k == VK_STR {
                    let sa = number_text(es, a.n, es.gc_floor != 0);
                    es.stack[es.sp - 1] = v_str(str_concat(es, sa, b.r));
                } else {
                    es.frames[fi].pc = pc;
                    let r, ok2 = op_add(es, a, b);
                    if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; }
                }
            },
            OP_SUB => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM {
                    let res = a.n - b.n;
                    if es.code[pc] == OP_SET_LOCAL_POP {
                        let sw = es.code[pc + 1] as i64;
                        if sw < CODE_WIDE { es.sp -= 1; es.env_vals[env_start + sw] = val_pack_num(res); pc += 2; continue; }
                    }
                    es.stack[es.sp - 1] = v_num(res);
                } else {
                    es.frames[fi].pc = pc;
                    let r, ok2 = op_arith(es, OP_SUB, a, b);
                    if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; }
                }
            },
            OP_MUL => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM { es.stack[es.sp - 1] = v_num(a.n * b.n); }
                else { es.frames[fi].pc = pc; let r, ok2 = op_arith(es, OP_MUL, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_DIV => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM { es.stack[es.sp - 1] = v_num(a.n / b.n); }
                else { es.frames[fi].pc = pc; let r, ok2 = op_arith(es, OP_DIV, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_MOD => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM {
                    let ia = f64_to_pos_uint52(a.n);
                    let ib = f64_to_pos_uint52(b.n);
                    if ia >= 0 && ib > 0 { es.stack[es.sp - 1] = v_num((ia % ib) as f64); continue; }
                }
                es.frames[fi].pc = pc;
                let r, ok2 = op_arith(es, OP_MOD, a, b);
                if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; }
            },
            OP_LT => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM && es.code[pc] == OP_JF {
                    es.sp -= 1;
                    if a.n < b.n { pc += 2; } else { let tw = es.code[pc + 1] as i64; pc = code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) }); }
                } else { es.frames[fi].pc = pc; let r, ok2 = op_compare(es, OP_LT, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_GT => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM && es.code[pc] == OP_JF {
                    es.sp -= 1;
                    if a.n > b.n { pc += 2; } else { let tw = es.code[pc + 1] as i64; pc = code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) }); }
                } else { es.frames[fi].pc = pc; let r, ok2 = op_compare(es, OP_GT, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_LE => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM && es.code[pc] == OP_JF {
                    es.sp -= 1;
                    if a.n <= b.n { pc += 2; } else { let tw = es.code[pc + 1] as i64; pc = code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) }); }
                } else { es.frames[fi].pc = pc; let r, ok2 = op_compare(es, OP_LE, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_GE => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM && es.code[pc] == OP_JF {
                    es.sp -= 1;
                    if a.n >= b.n { pc += 2; } else { let tw = es.code[pc + 1] as i64; pc = code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) }); }
                } else { es.frames[fi].pc = pc; let r, ok2 = op_compare(es, OP_GE, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_SEQ => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                let next = exec_seq_op(es, a, b, false, pc, code_base);
                if next < pc {
                    turns -= 1;
                    if turns < 0 { due = true; ok = false; }
                }
                pc = next;
            },
            OP_SNE => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                let next = exec_seq_op(es, a, b, true, pc, code_base);
                if next < pc {
                    turns -= 1;
                    if turns < 0 { due = true; ok = false; }
                }
                pc = next;
            },
            OP_CALL => {
                let aw = es.code[pc] as i64;
                let argc = if aw < CODE_WIDE { aw } else { code_wide(es, pc, aw) };
                pc += 1;
                let argbase = es.sp - argc;
                let fv = es.stack[argbase - 2];
                if fv.k == VK_OBJ {
                    let f: i64 = fv.r;
                    let cls = es.objs[f].cls;
                    if cls == OC_FUNC {
                        let t = es.objs[f].a;
                        let tf: i64 = es.tmpls[t].flags;
                        if (tf & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0 {
                            let tier: i64 = es.tmpl_tier[t];
                            var leaf_ok = false;
                            if tier >= HOT_CALLS {
                                leaf_ok = run_leaf(es, tier - HOT_CALLS, argbase, argc);
                            } else if tier < -1 {
                                // DOM creation traces read the calling frame before a native operation returns.
                                es.frames[fi].pc = pc;
                                es.frames[fi].env = env;
                                leaf_ok = host_leaf(es, -tier - 2, argbase, argc);
                            } else if tier >= 0 && es.fp < MAX_JS_FRAMES {
                                leaf_ok = warm_leaf(es, t, argbase, argc);
                            }
                            if leaf_ok {
                                let next = es.code[pc];
                                if next == OP_POP { es.sp -= 1; pc += 1; }
                                else if next == OP_SET_LOCAL_POP {
                                    let sw = es.code[pc + 1] as i64;
                                    if sw < CODE_WIDE {
                                        es.sp -= 1;
                                        es.env_vals[env_start + sw] = val_pack(es.stack[es.sp]);
                                        pc += 2;
                                    }
                                } else if next == OP_JF {
                                    let tw = es.code[pc + 1] as i64;
                                    if tw < CODE_WIDE {
                                        es.sp -= 1;
                                        let rv = es.stack[es.sp];
                                        let tr = if rv.k == VK_BOOL { rv.r != 0 }
                                            else if rv.k == VK_NUM { !(rv.n == 0.0 || rv.n != rv.n) }
                                            else if rv.k == VK_OBJ { true }
                                            else if rv.k == VK_UNDEF || rv.k == VK_NULL { false }
                                            else { truthy(es, rv) };
                                        if tr { pc += 2; } else { pc = code_base + tw; }
                                    }
                                }
                                continue;
                            }
                            es.frames[fi].pc = pc;
                            es.frames[fi].env = env;
                            let jit_ran, jit_ok = jit_try_call(es, f, argbase, argc);
                            if jit_ran {
                                if limit == 0 { limit = task_limit(es); } else if gc_weight(es) >= limit { turns_left += turns; turns = 0; }
                                if jit_ok { continue; }
                                ok = false;
                            } else if !enter_frame(es, f, argbase, argc, false, fv, false) { ok = false; }
                            else {
                                fi = es.fp - 1;
                                pc = es.frames[fi].pc;
                                env = es.frames[fi].env;
                                env_start = if env >= 0 { es.envs[env].start } else { 0 };
                                code_base = es.tmpls[es.frames[fi].tmpl].code_start;
                            }
                            if ok { continue; }
                        }
                    } else if cls == OC_NATIVE {
                        let nid = es.objs[f].a;
                        // Object.is compares its arguments without coercion or realm state.
                        if nid == 120 && argc == 2 {
                            let equal = same_value(es, es.stack[argbase], es.stack[argbase + 1]);
                            es.stack[argbase - 2] = v_bool(equal);
                            es.sp = argbase - 1;
                            continue;
                        }
                        let recv = es.stack[argbase - 1];
                        if nid == 310 && argc == 1 && recv.k == VK_OBJ {
                            let ao: i64 = recv.r;
                            if es.objs[ao].cls == OC_ARRAY {
                                let el_len: i64 = es.objs[ao].el_len;
                                if el_len < es.objs[ao].el_cap && es.objs[ao].extensible && es.objs[ao].count == 0 && es.objs[ao].seed_idx < 0 &&
                                   pv_k(es.objs[ao].pv) != VK_BOOL && pv_r(es.objs[ao].pv) == 0 &&
                                   es.objs[ao].proto == P_ARRAY && plain_array_prototypes(es) {
                                    es.els[(es.objs[ao].el_start as i64) + el_len] = val_pack(es.stack[argbase]);
                                    es.objs[ao].el_len = (el_len + 1) as u32;
                                    if es.code[pc] == OP_POP { es.sp = argbase - 2; pc += 1; }
                                    else { es.stack[argbase - 2] = v_int(el_len + 1); es.sp = argbase - 1; }
                                    continue;
                                }
                            }
                        }
                        es.frames[fi].pc = pc;
                        es.frames[fi].env = env;
                        if limit == 0 { limit = task_limit(es); } else if gc_weight(es) >= limit { turns_left += turns; turns = 0; }
                        let r, ok2 = native_call(es, nid, f, recv, argbase, argc, false, v_undef());
                        es.sp = argbase - 2;
                        if ok2 {
                            if es.code[pc] == OP_POP { pc += 1; }
                            else {
                                let sp = es.sp;
                                if sp < es.stack.len { es.stack[sp] = r; es.sp = sp + 1; } else { push_grow(es, r); }
                            }
                            continue;
                        }
                        ok = false;
                    }
                }
                if ok {
                    es.frames[fi].pc = pc;
                    es.frames[fi].env = env;
                    if limit == 0 { limit = task_limit(es); } else if gc_weight(es) >= limit { turns_left += turns; turns = 0; }
                    ok = invoke(es, argbase, argc, false, v_undef());
                }
            },
            OP_RETURN => {
                let v = pop(es);
                let rok, f_stop = exec_return_val(es, v, fi, env);
                if !rok { ok = false; }
                else {
                    if f_stop || es.fp <= floor { return 0; }
                    fi = es.fp - 1;
                    pc = es.frames[fi].pc;
                    env = es.frames[fi].env;
                    env_start = if env >= 0 { es.envs[env].start } else { 0 };
                    code_base = es.tmpls[es.frames[fi].tmpl].code_start;
                }
            },
            OP_RET_UNDEF => {
                let rok, f_stop = exec_return_val(es, v_undef(), fi, env);
                if !rok { ok = false; }
                else {
                    if f_stop || es.fp <= floor { return 0; }
                    fi = es.fp - 1;
                    pc = es.frames[fi].pc;
                    env = es.frames[fi].env;
                    env_start = if env >= 0 { es.envs[env].start } else { 0 };
                    code_base = es.tmpls[es.frames[fi].tmpl].code_start;
                }
            },
            OP_STEP => {
                let hw = es.code[pc] as i64;
                let h = if hw < CODE_WIDE { hw } else { code_wide(es, pc, hw) };
                let sw = es.code[pc + 1] as i64;
                let s = if sw < CODE_WIDE { sw } else { code_wide(es, pc + 1, sw) };
                let kw = es.code[pc + 2] as i64;
                let skip = if kw < CODE_WIDE { kw } else { code_wide(es, pc + 2, kw) };
                pc += 3;
                var slot = env_start + s;
                if h != 0 {
                    var e = env;
                    var hh = h;
                    while hh > 0 { e = es.envs[e].parent; hh -= 1; }
                    slot = es.envs[e].start + s;
                }
                let u = es.env_vals[slot];
                if u < PV_TAG {
                    if skip > 0 { es.env_vals[slot] = val_pack_num(f64_from(u) + 1.0); pc += skip; }
                    else { es.env_vals[slot] = val_pack_num(f64_from(u) - 1.0); pc -= skip; }
                    // Keep the normal back edge when retired documents need collection.
                    if es.code[pc] == OP_JMP && turns > 0 && es.gc_retired < RETIRED_FRAME_LIMIT {
                        turns -= 1;
                        let tw = es.code[pc + 1] as i64;
                        pc = code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc + 1, tw) });
                    }
                }
            },
            OP_JMP => {
                let tw = es.code[pc] as i64;
                let next = code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc, tw) });
                if es.gc_retired >= RETIRED_FRAME_LIMIT && can_pause && next < pc {
                    es.frames[fi].pc = next;
                    es.frames[fi].env = env;
                    return VM_COLLECT;
                }
                if next < pc {
                    turns -= 1;
                    if turns < 0 { due = true; ok = false; }
                }
                pc = next;
            },
            OP_JF => {
                let v = pop(es);
                let tr = if v.k == VK_BOOL { v.r != 0 }
                    else if v.k == VK_NUM { !(v.n == 0.0 || v.n != v.n) }
                    else if v.k == VK_OBJ { true }
                    else if v.k == VK_UNDEF || v.k == VK_NULL { false }
                    else { truthy(es, v) };
                if !tr {
                    let tw = es.code[pc] as i64;
                    pc = code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc, tw) });
                } else { pc += 1; }
            },
            OP_JT => {
                let v = pop(es);
                if truthy(es, v) {
                    let tw = es.code[pc] as i64;
                    let next = code_base + (if tw < CODE_WIDE { tw } else { code_wide(es, pc, tw) });
                    if es.gc_retired >= RETIRED_FRAME_LIMIT && can_pause && next < pc {
                        es.frames[fi].pc = next;
                        es.frames[fi].env = env;
                        return VM_COLLECT;
                    }
                    if next < pc {
                        turns -= 1;
                        if turns < 0 { due = true; ok = false; }
                    }
                    pc = next;
                } else { pc += 1; }
            },
            OP_JF_KEEP => {
                if !truthy(es, es.stack[es.sp - 1]) { pc = code_base + code_operand(es, pc); } else { es.sp -= 1; pc += 1; }
            },
            OP_JT_KEEP => {
                if truthy(es, es.stack[es.sp - 1]) { pc = code_base + code_operand(es, pc); } else { es.sp -= 1; pc += 1; }
            },
            OP_REDUCE => { pc = reduce_loop(es, code_operand(es, pc), code_base, env, false); },
            OP_SCAN => { pc = exec_scan_op(es, env, pc, code_base, false); },
            OP_GET_ITER => {
                let v = pop(es);
                es.frames[fi].pc = pc;
                let it, nx, ok2 = get_iterator(es, v);
                if ok2 { push(es, it); push(es, nx); } else { ok = false; }
            },
            OP_ITER_STEP => {
                let tw = es.code[pc] as i64;
                let target = if tw < CODE_WIDE { tw } else { code_wide(es, pc, tw) };
                pc += 1;
                let it = es.stack[es.sp - 2];
                let nx = es.stack[es.sp - 1];
                if nx.k == VK_OBJ && nx.r == NATIVE_ITER_NEXT_OBJ && it.k == VK_OBJ && es.objs[it.r].cls == OC_ITER && es.objs[it.r].a == ITK_ARRAY_VALUES {
                    let target_obj = es.objs[it.r].b;
                    if es.objs[target_obj].cls == OC_ARRAY {
                        let idx = es.objs[it.r].c;
                        let el_len: i64 = es.objs[target_obj].el_len;
                        if idx >= el_len {
                            es.objs[it.r].a = ITK_DONE;
                            pc = code_base + target;
                            continue;
                        }
                        if el_len <= es.objs[target_obj].el_cap {
                            let eu = es.els[(es.objs[target_obj].el_start as i64) + idx];
                            if eu != PV_HOLE {
                                es.objs[it.r].c = idx + 1;
                                let ev = if eu < PV_TAG { Val { k: VK_NUM, r: 0, n: f64_from(eu) } } else { Val { k: ((eu >> 32) & 0xFFFF) as! i32, r: (eu as! u32) as! i32, n: 0.0 } };
                                let sp = es.sp;
                                if sp < es.stack.len { es.stack[sp] = ev; es.sp = sp + 1; } else { push_grow(es, ev); }
                                continue;
                            }
                        }
                    }
                }
                es.frames[fi].pc = pc;
                let v, done, ok2 = iter_step(es, it, nx);
                if !ok2 { ok = false; }
                else if done { pc = code_base + target; }
                else { push(es, v); }
            },
            OP_FOR_IN => {
                let v = pop(es);
                es.frames[fi].pc = pc;
                let keys, ready = for_in_keys(es, v);
                if !ready { ok = false; }
                else {
                    let en = obj_new(es, -1, OC_ITER);
                    es.objs[en].a = ITK_ARRAY_VALUES;
                    es.objs[en].b = keys;
                    es.objs[en].c = 0;
                    es.objs[en].d = if v.k == VK_OBJ { v.r } else { -1 };
                    push(es, v_obj(en));
                }
            },
            OP_FOR_IN_NEXT => {
                let tw = es.code[pc] as i64;
                let target = if tw < CODE_WIDE { tw } else { code_wide(es, pc, tw) };
                pc += 1;
                let en = es.stack[es.sp - 1].r;
                let keys = es.objs[en].b;
                let src = es.objs[en].d;
                loop {
                    let i = es.objs[en].c;
                    if i >= es.objs[keys].el_len { pc = code_base + target; break; }
                    es.objs[en].c = i + 1;
                    let k = val_unpack(es.els[(es.objs[keys].el_start as i64) + i]);
                    if src >= 0 {
                        var present = false;
                        if es.objs[src].cls == OC_PLAIN && es.strs[k.r].atom == k.r && own_prop(es, src, k.r) >= 0 {
                            present = true;
                        } else {
                            let p2, okp = has_property(es, src, intern(es, k.r));
                            present = p2;
                        }
                        if !present { continue; }
                    }
                    push(es, k);
                    break;
                }
            },
            OP_PUSH_ENV => {
                env = env_new(es, env, code_operand(es, pc));
                env_start = es.envs[env].start;
                pc += 1;
            },
            OP_POP_ENV => {
                env = es.envs[env].parent;
                env_start = if env >= 0 { es.envs[env].start } else { 0 };
            },
            OP_DROP_ENV => {
                let e_start = es.envs[env].start;
                let e_parent = es.envs[env].parent;
                if env == envs_len(es) - 1 {
                    if es.jit_live_env_vals >= 0 { es.jit_live_env_vals = e_start; } else { es.env_vals.resize(e_start); }
                    if es.jit_live_envs >= 0 { es.jit_live_envs = env; } else { es.envs.resize(env); }
                }
                env = e_parent;
                env_start = if env >= 0 { es.envs[env].start } else { 0 };
            },
            OP_TO_STRING => {
                let a = es.stack[es.sp - 1];
                if a.k != VK_STR {
                    if a.k == VK_NUM {
                        es.stack[es.sp - 1] = v_str(number_text(es, a.n, es.gc_floor != 0));
                    } else {
                        es.frames[fi].pc = pc;
                        let s, ok2 = js_conversion_text(es, a);
                        if ok2 { es.stack[es.sp - 1] = v_str(s); } else { ok = false; }
                    }
                }
            },
            OP_NOT => { let a = es.stack[es.sp - 1]; es.stack[es.sp - 1] = v_bool(!truthy(es, a)); },
            OP_DUP2 => { let a = es.stack[es.sp - 2]; let b = es.stack[es.sp - 1]; push(es, a); push(es, b); },
            OP_SWAP => { let a = es.stack[es.sp - 1]; es.stack[es.sp - 1] = es.stack[es.sp - 2]; es.stack[es.sp - 2] = a; },
            OP_ROT3 => {
                let c = es.stack[es.sp - 1];
                es.stack[es.sp - 1] = es.stack[es.sp - 2];
                es.stack[es.sp - 2] = es.stack[es.sp - 3];
                es.stack[es.sp - 3] = c;
            },
            OP_GET_VAR_CHK => {
                var e = env;
                var h = code_operand(es, pc);
                while h > 0 { e = es.envs[e].parent; h -= 1; }
                let slot = es.envs[e].start + code_operand(es, pc + 1);
                var u = es.env_vals[slot];
                if pv_k(u) == VK_SEED {
                    let obj = seed_obj_for(es, world_realm(es.frames[fi].world), pv_r(u));
                    u = pv_tag(VK_OBJ, obj as i32);
                    es.env_vals[slot] = u;
                }
                if u == PV_TDZ {
                    ok = throw_tdz(es, code_operand(es, pc + 2));
                } else { push(es, val_unpack(u)); }
                pc += 3;
            },
            OP_SET_GLOBAL => {
                let name = code_operand(es, pc);
                let mode = code_operand(es, pc + 1);
                pc += 2;
                let v = es.stack[es.sp - 1];
                let world = es.frames[fi].world;
                let global = realm_global(es, world);
                let lk = lex_key(world, name);
                let gl = es.global_lex.get(lk);
                let alone = world_iso(es, world);
                if world_off(world) != 0 && (mode == 2 || own_prop(es, alone, name) >= 0 || (!es.global_lex.contains(lk) && own_prop(es, global, name) < 0)) {
                    let wp = own_prop(es, alone, name);
                    if wp >= 0 && (es.props[wp].flags & PF_ACCESSOR) != 0 {
                        es.frames[fi].pc = pc;
                        ok = set_on(es, alone, name, v, v_obj(alone));
                    } else { put_prop(es, alone, name, v, PF_DEFAULT); }
                } else if gl {
                    let slot: i64 = gl;
                    if mode == 1 || lex_writable(es, lk, slot, name) { es.env_vals[slot] = val_pack(v); } else { ok = false; }
                } else if mode == 2 {
                    put_prop(es, global, name, v, PF_ENUM | PF_WRITE);
                } else {
                    let strict = (es.tmpls[es.frames[fi].tmpl].flags & TF_STRICT) != 0;
                    if strict && own(es, global, name) < 0 {
                        let found, ok2 = has_property(es, global, name);
                        if !found { ok = throw_not_defined(es, name); }
                    }
                    if ok {
                        es.frames[fi].pc = pc;
                        ok = set_on(es, global, name, v, v_obj(global));
                    }
                }
            },
            OP_COPY_ENV => {
                env = env_copy(es, env);
                env_start = es.envs[env].start;
            },
            OP_SHL => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM { es.stack[es.sp - 1] = v_int(to_int32((to_int32(a.n) << (to_uint32(b.n) & 31)) as f64)); }
                else { es.frames[fi].pc = pc; let r, ok2 = op_arith(es, OP_SHL, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_SAR => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM { es.stack[es.sp - 1] = v_int(to_int32(a.n) >> (to_uint32(b.n) & 31)); }
                else { es.frames[fi].pc = pc; let r, ok2 = op_arith(es, OP_SAR, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_SHR => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM { es.stack[es.sp - 1] = v_num((to_uint32(a.n) >> (to_uint32(b.n) & 31)) as f64); }
                else { es.frames[fi].pc = pc; let r, ok2 = op_arith(es, OP_SHR, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_BAND => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM { es.stack[es.sp - 1] = v_int(to_int32(a.n) & to_int32(b.n)); }
                else { es.frames[fi].pc = pc; let r, ok2 = op_arith(es, OP_BAND, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_BOR => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM { es.stack[es.sp - 1] = v_int(to_int32(a.n) | to_int32(b.n)); }
                else { es.frames[fi].pc = pc; let r, ok2 = op_arith(es, OP_BOR, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_BXOR => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM && b.k == VK_NUM { es.stack[es.sp - 1] = v_int(to_int32(a.n) ^ to_int32(b.n)); }
                else { es.frames[fi].pc = pc; let r, ok2 = op_arith(es, OP_BXOR, a, b); if ok2 { es.stack[es.sp - 1] = r; } else { ok = false; } }
            },
            OP_EQ => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                es.frames[fi].pc = pc;
                let r, ok2 = loose_eq(es, a, b);
                if ok2 { es.stack[es.sp - 1] = v_bool(r); } else { ok = false; }
            },
            OP_NE => {
                let b = pop(es);
                let a = es.stack[es.sp - 1];
                es.frames[fi].pc = pc;
                let r, ok2 = loose_eq(es, a, b);
                if ok2 { es.stack[es.sp - 1] = v_bool(!r); } else { ok = false; }
            },
            OP_NEG => {
                let a = es.stack[es.sp - 1];
                if a.k == VK_NUM { es.stack[es.sp - 1] = v_num(-a.n); }
                else {
                    es.frames[fi].pc = pc;
                    let n, ok2 = to_numeric(es, a);
                    if !ok2 { ok = false; }
                    else if n.k == VK_BIG { let z = atom(es, "0"); let r = big_add(es, z, n.r, true); es.stack[es.sp - 1] = r; }
                    else { es.stack[es.sp - 1] = v_num(-n.n); }
                }
            },
            OP_TO_NUMERIC => {
                let a = es.stack[es.sp - 1];
                if a.k != VK_NUM && a.k != VK_BIG {
                    es.frames[fi].pc = pc;
                    let n, ok2 = to_numeric(es, a);
                    if ok2 { es.stack[es.sp - 1] = n; } else { ok = false; }
                }
            },
            OP_PLUS => {
                let a = es.stack[es.sp - 1];
                if a.k != VK_NUM {
                    es.frames[fi].pc = pc;
                    let n, ok2 = to_number(es, a);
                    if ok2 { es.stack[es.sp - 1] = v_num(n); } else { ok = false; }
                }
            },
            OP_TYPEOF => { let a = es.stack[es.sp - 1]; es.stack[es.sp - 1] = v_str(typeof_atom(es, a)); },
            OP_INC => {
                let a = es.stack[es.sp - 1];
                if a.k == VK_BIG { es.stack[es.sp - 1] = big_add(es, a.r, big_one(es), false); }
                else { es.stack[es.sp - 1] = v_num(a.n + 1.0); }
            },
            OP_DEC => {
                let a = es.stack[es.sp - 1];
                if a.k == VK_BIG { es.stack[es.sp - 1] = big_add(es, a.r, big_one(es), true); }
                else { es.stack[es.sp - 1] = v_num(a.n - 1.0); }
            },
            OP_NEW => {
                let aw = es.code[pc] as i64;
                let argc = if aw < CODE_WIDE { aw } else { code_wide(es, pc, aw) };
                pc += 1;
                if limit == 0 { limit = task_limit(es); } else if gc_weight(es) >= limit { turns_left += turns; turns = 0; }
                push(es, v_undef());
                var i = es.sp - 1;
                while i > es.sp - 1 - argc { es.stack[i] = es.stack[i - 1]; i -= 1; }
                es.stack[es.sp - 1 - argc] = v_undef();
                let argbase = es.sp - argc;
                let fv = es.stack[argbase - 2];
                if fv.k == VK_OBJ && es.objs[fv.r].cls == OC_FUNC {
                    let f: i64 = fv.r;
                    let tf: i64 = es.tmpls[es.objs[f].a].flags;
                    if ((tf & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0 && es.objs[f].ctor) || (tf & TF_CTOR) != 0 {
                        es.frames[fi].pc = pc;
                        es.frames[fi].env = env;
                        if !enter_frame(es, f, argbase, argc, true, fv, false) { ok = false; }
                        else {
                            fi = es.fp - 1;
                            pc = es.frames[fi].pc;
                            env = es.frames[fi].env;
                            env_start = if env >= 0 { es.envs[env].start } else { 0 };
                            code_base = es.tmpls[es.frames[fi].tmpl].code_start;
                        }
                        if ok { continue; }
                    }
                }
                if ok {
                    es.frames[fi].pc = pc;
                    es.frames[fi].env = env;
                    ok = invoke(es, argbase, argc, true, fv);
                }
            },
            OP_RETURN_RET => {
                let rok, f_stop = exec_return_val(es, es.frames[fi].thisv, fi, env);
                if !rok { ok = false; }
                else {
                    if f_stop || es.fp <= floor { return 0; }
                    fi = es.fp - 1;
                    pc = es.frames[fi].pc;
                    env = es.frames[fi].env;
                    env_start = if env >= 0 { es.envs[env].start } else { 0 };
                    code_base = es.tmpls[es.frames[fi].tmpl].code_start;
                }
            },
            OP_COMPLETION => { let value = pop(es); es.stack[es.frames[fi].base] = value; },
            OP_THROW => {
                es.exc = pop(es);
                es.thrown_pos = code_pos(es, es.frames[fi].tmpl, pc);
                ok = false;
            },
            OP_TRY_PUSH => {
                let target = code_base + code_operand(es, pc);
                pc += 1;
                let h = Handler { frame: fi, pc: target, sp: es.sp, env: env, is_catch: false };
                if es.hp < es.handlers.len { es.handlers[es.hp] = h; } else { es.handlers.push(h); }
                es.hp += 1;
            },
            OP_CATCH_PUSH => {
                let target = code_base + code_operand(es, pc);
                pc += 1;
                let h = Handler { frame: fi, pc: target, sp: es.sp, env: env, is_catch: true };
                if es.hp < es.handlers.len { es.handlers[es.hp] = h; } else { es.handlers.push(h); }
                es.hp += 1;
            },
            OP_TRY_POP => { es.hp -= 1; },
            OP_ITER_CLOSE => {
                let nx = pop(es);
                let it = pop(es);
                es.frames[fi].pc = pc;
                if it.k != VK_UNDEF { ok = iter_close(es, it); }
            },
            OP_LOOP_CATCH => { pc += 1; },
            OP_REDUCE_RESULT => { pc = reduce_loop(es, code_operand(es, pc), code_base, env, true); },
            OP_SCAN_RESULT => { pc = exec_scan_op(es, env, pc, code_base, true); },
            OP_ARG => {
                let i = code_operand(es, pc);
                pc += 1;
                if i < es.frames[fi].argc { push(es, es.stack[es.frames[fi].args + i]); } else { push(es, v_undef()); }
            },
            OP_GEN_START => {
                es.frames[fi].pc = pc;
                es.frames[fi].env = env;
                let sid = es.frames[fi].gen;
                suspend_frame(es, sid);
                return 2;
            },
            OP_YIELD => {
                let v = pop(es);
                es.frames[fi].pc = pc;
                es.frames[fi].env = env;
                let sid = es.frames[fi].gen;
                suspend_frame(es, sid);
                es.susp[sid].state = GEN_YIELD;
                push(es, v);
                return 2;
            },
            OP_AWAIT => {
                let v = pop(es);
                es.frames[fi].pc = pc;
                es.frames[fi].env = env;
                let sid = es.frames[fi].gen;
                if sid < 0 { ok = throw_syntax(es, "await is only valid in async functions"); }
                else { async_await(es, v); return 3; }
            },
            OP_AWAIT_PROMISE => {
                let v = es.stack[es.sp - 1];
                if v.k == VK_OBJ && es.objs[v.r].cls == OC_PROMISE {
                    es.sp -= 1;
                    es.frames[fi].pc = pc;
                    es.frames[fi].env = env;
                    let sid = es.frames[fi].gen;
                    if sid < 0 { ok = throw_syntax(es, "await is only valid in async functions"); }
                    else { async_await(es, v); return 3; }
                }
            },
            _ => { ok = throw_syntax(es, "internal: bad opcode"); },
        }
        }
        if !ok && due {
            // At a loop head, after many turns.
            due = false;
            ok = true;
            turns = LOOP_TURNS;
            if !es.gc_host && !es.loading_prelude && es.gc_floor > 0 {
                if limit == 0 { limit = task_limit(es); }
                else if gc_weight(es) >= limit {
                    es.frames[fi].pc = pc;
                    es.frames[fi].env = env;
                    limit = gc_task(es, before);
                    env = es.frames[fi].env;
                    env_start = if env >= 0 { es.envs[env].start } else { 0 };
                }
            }
            if turns_left > 0 { turns = turns_left; turns_left = 0; continue; }
            if !HAS_JIT { continue; }
            if turns_off > 0 { turns_off -= 1; continue; }
            // Compiled code may take over.
            let stop = es.frames[fi].stop || fi <= floor;
            let status = jit_enter_loop(es, pc, env, can_pause, limit);
            ok = status != JIT_DONE_EXC;
            if status == JIT_DONE_BAIL { turns_off = LOOP_TURNS_OFF / LOOP_TURNS; }
            else {
                if status == JIT_DONE_MID { turns = 0; }
                if stop && status == JIT_DONE_OK { return 0; }
                if stop && status == JIT_DONE_EXC { return 1; }
                fi = es.fp - 1;
                pc = es.frames[fi].pc;
                env = es.frames[fi].env;
                env_start = if env >= 0 { es.envs[env].start } else { 0 };
                code_base = es.tmpls[es.frames[fi].tmpl].code_start;
            }
        }
        if !ok {
            es.frames[fi].pc = pc;
            es.frames[fi].env = env;
            // Native calls (e.g. Array.map) may run a nested VM loop. Stop
            // at the original throw, not again at the calling instruction.
            let escaped = es.debug_escape == fi + 1 && es.debug_resume_pc == pc;
            es.debug_escape = 0;
            let watching = !es.debug_silent && !es.in_pause_loop && es.exc.k != VK_RETSIG && (es.realms[world_realm(es.frames[fi].world)].debug_mask & 6) != 0;
            if watching && !escaped && op != OP_RETHROW && op != OP_CLOSE_THROW { host_pause(es, true, false, -1, -1); }
            if !unwind(es, floor) {
                if watching && floor > 0 {
                    es.debug_escape = floor;
                    es.debug_resume_pc = es.frames[floor - 1].pc;
                }
                return 1;
            }
            fi = es.fp - 1;
            pc = es.frames[fi].pc;
            env = es.frames[fi].env;
            env_start = if env >= 0 { es.envs[env].start } else { 0 };
            code_base = es.tmpls[es.frames[fi].tmpl].code_start;
        }
    }
    return 0;
}

// Find a handler for es.exc within frames >= floor. On success the target
// frame's pc/env are set; returns true. Otherwise unwinds to below floor.
fn unwind(es: Es&, floor: i64) -> bool {
    while es.hp > 0 {
        let h = es.handlers[es.hp - 1];
        if h.frame < floor { break; }
        es.hp -= 1;
        if h.is_catch && es.exc.k == VK_RETSIG { continue; }
        // a loop's handler is for its body, not for its iterator
        if es.code[h.pc] == OP_LOOP_CATCH && es.frames[h.frame].pc <= es.tmpls[es.frames[h.frame].tmpl].code_start + code_operand(es, h.pc + 1) { continue; }
        es.fp = h.frame + 1;
        es.sp = h.sp;
        es.frames[h.frame].pc = h.pc;
        es.frames[h.frame].env = h.env;
        push(es, es.exc);
        return true;
    }
    // no handler: drop frames down to floor
    let fr = es.frames[floor];
    es.sp = fr.args - 2;
    es.hp = fr.hbase;
    es.fp = floor;
    return false;
}

fn add_class_field(es: Es&, ctor: i64, key: Val, init: Val) {
    var list = es.objs[ctor].d;
    if list < 0 { list = array_new(es); es.objs[ctor].d = list; }
    el_push(es, list, key);
    el_push(es, list, init);
}
recursive fn init_fields(es: Es&, f: i64, thisv: Val) -> bool {
    let list = es.objs[f].d;
    if list < 0 || thisv.k != VK_OBJ { return true; }
    let n = es.objs[list].el_len;
    var i = 0;
    while i < n {
        let k = val_unpack(es.els[es.objs[list].el_start + i]);
        let init = val_unpack(es.els[es.objs[list].el_start + i + 1]);
        if k.k == VK_SYM && es.syms[k.r].private_kind == 2 {
            let key = key_sym(k.r);
            let flags = es.tmpls[es.objs[init.r].a].flags;
            let existing = own_prop(es, thisv.r, key);
            if existing >= 0 {
                let prop = es.props[existing];
                if (prop.flags & PF_ACCESSOR) == 0 { return throw_type(es, "Cannot initialize private method twice"); }
                let pair = es.accessors[prop_access(prop)];
                if ((flags & TF_GETTER) != 0 && pair.getter >= 0) || ((flags & TF_SETTER) != 0 && pair.setter >= 0) {
                    return throw_type(es, "Cannot initialize private accessor twice");
                }
            }
            if (flags & TF_GETTER) != 0 { put_accessor(es, thisv.r, key, init.r, -1, 0); }
            else if (flags & TF_SETTER) != 0 { put_accessor(es, thisv.r, key, -1, init.r, 0); }
            else { put_prop(es, thisv.r, key, init, 0); }
            i += 2;
            continue;
        }
        var v = v_undef();
        if init.k == VK_OBJ {
            let r, ok = call0(es, init, thisv);
            if !ok { return false; }
            v = r;
            if v.k == VK_OBJ && es.objs[v.r].cls == OC_FUNC { set_fn_name_from_key(es, v.r, k, A_EMPTY); }
        }
        let key, ok2 = to_key(es, k);
        if !ok2 { return false; }
        if private_key(es, key) {
            if own_prop(es, thisv.r, key) >= 0 { return throw_type(es, "Cannot initialize private field twice"); }
            put_prop(es, thisv.r, key, v, PF_WRITE);
        } else { define_own(es, thisv.r, key, v, PF_DEFAULT); }
        i += 2;
    }
    return true;
}

fn set_fn_name_from_key(es: Es&, f: i64, k: Val, prefix: i64) {
    if es.objs[f].cls != OC_FUNC { return; }
    let t = es.objs[f].a;
    if es.tmpls[t].name >= 0 && own_prop(es, f, A_NAME) < 0 && !fn_mat(es.objs[f].pv) {
        // template already named; but anonymous class/fn shares template: set own name
    }
    if fn_mat(es.objs[f].pv) {
        let p = own_prop(es, f, A_NAME);
        if p >= 0 && pv_k(es.props[p].v) == VK_STR && es.strs[pv_r(es.props[p].v)].len > 0 { return; }
    }
    var name = A_EMPTY;
    if k.k == VK_STR { name = k.r; }
    else if k.k == VK_NUM { name = num_to_str(es, k.n); }
    else if k.k == VK_SYM {
        let d = es.syms[k.r].desc;
        if es.syms[k.r].private_kind != 0 { name = d; }
        else if d >= 0 {
            es.ubuf.clear();
            es.ubuf.push('[' as u16);
            for u in str_units(es, d) { es.ubuf.push(u); }
            es.ubuf.push(']' as u16);
            name = atom_units(es, es.ubuf[..]);
        }
    }
    if es.tmpls[t].name >= 0 && es.strs[es.tmpls[t].name].len > 0 { return; }
    materialize(es, f);
    put_prop(es, f, A_NAME, v_str(name), PF_CONF);
}
fn accessor_name(es: Es&, key: i64, kind: i64) -> i64 {
    es.ubuf.clear();
    if kind == 1 { push_ascii(es.ubuf, "get "); } else { push_ascii(es.ubuf, "set "); }
    if key_is_sym(key) {
        let d = es.syms[key_sym_id(key)].desc;
        es.ubuf.push('[' as u16);
        if d >= 0 { for u in str_units(es, d) { es.ubuf.push(u); } }
        es.ubuf.push(']' as u16);
    } else {
        for u in str_units(es, key) { es.ubuf.push(u); }
    }
    return atom_units(es, es.ubuf[..]);
}
fn set_accessor_name(es: Es&, f: i64, key: i64, kind: i64) {
    if es.objs[f].cls != OC_FUNC { return; }
    if !key_is_sym(key) && !fn_mat(es.objs[f].pv) {
        // Store key + 1 in the high 32 bits of pv until .name is read.
        // Negative means setter.
        es.objs[f].pv = fn_pv(fn_world(es.objs[f].pv), false, if kind == 1 { key + 1 } else { -key - 1 });
        return;
    }
    let name = accessor_name(es, key, kind);
    materialize(es, f);
    put_prop(es, f, A_NAME, v_str(name), PF_CONF);
}

// CopyDataProperties(target, source, excluded keys on stack[ex_base..+n]).
recursive fn copy_data_properties(es: Es&, target: i64, src: Val, ex_base: i64, n: i64) -> bool {
    if is_nullish(src) { return true; }
    let o, ok = to_object(es, src);
    if !ok { return false; }
    let mark = es.ktmp.len;
    for i in n {
        let k, ok2 = to_key(es, es.stack[ex_base + i]);
        es.ktmp.push(k);
    }
    let kst = es.ktmp.len;
    if !own_keys(es, o, true, true, false) { es.ktmp.resize(mark); return false; }
    let ken = es.ktmp.len;
    for ki in kst..ken {
        let k = es.ktmp[ki];
        var skip = false;
        for j in mark..kst { if es.ktmp[j] == k { skip = true; } }
        if skip { continue; }
        let visible, found = check_enumerable(es, o, k);
        if !found { es.ktmp.resize(mark); return false; }
        if !visible { continue; }
        let v, ok3 = get_from(es, o, k, v_obj(o));
        if !ok3 { es.ktmp.resize(mark); return false; }
        define_own(es, target, k, v, PF_DEFAULT);
    }
    es.ktmp.resize(mark);
    return true;
}
