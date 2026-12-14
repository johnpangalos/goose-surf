// Specializations compiled with the engine. A plan refers only to the
// compiler's own bytecode. No page supplies executable memory.
import es_compile;

fn local_slot(es: const Es&, env: i64, at: i64) -> i64 {
    var e = env;
    for _ in code_operand(es, at) { e = es.envs[e].parent; }
    return es.envs[e].start + code_operand(es, at + 1);
}
fn var_slot(es: const Es&, env: i64, pc: i64) -> i64, i64 {
    let op = es.code[pc];
    if op == OP_GET_LOCAL || op == OP_SET_LOCAL {
        return es.envs[env].start + code_operand(es, pc + 1), pc + 2;
    }
    return local_slot(es, env, pc + 1), pc + 3;
}

// An index term has no array. A bad array guard stops before the next
// observable operation. The ordinary VM handles holes, proxies and coercion.
struct Series { start: i64 = -1, scalar: f64 = 0.0, len: i64 = 0, field: i64 = -1, site: i64 = 0, view_kind: i64 = -1, view_size: i64 = 0 }
fn invariant_term(v: Val) -> Series {
    if v.k == VK_NUM { return Series { start: -2, scalar: v.n }; }
    return Series { start: 0 };
}
fn series(es: const Es&, env: i64, pc: i64, index: i64) -> Series {
    let op = es.code[pc];
    if op == OP_CONST { return invariant_term(val_unpack(es.consts[code_operand(es, pc + 1)])); }
    if op == OP_GET_LOCAL_ELEM {
        let slot = es.envs[env].start + code_operand(es, pc + 1);
        let a = val_unpack(es.env_vals[slot]);
        if a.k != VK_OBJ { return Series { start: 0 }; }
        var key: i64 = -1;
        if es.code[pc + 3] == OP_GET_PROP { key = code_operand(es, pc + 4); }
        if es.objs[a.r].cls == OC_HOST {
            if key >= 0 || es.objs[a.r].a == TK_I64 || es.objs[a.r].a == TK_U64 { return Series { start: 0 }; }
            let vbase, vlen, vkind, vsize = typed_span(es, a.r);
            return Series { start: vbase, len: vlen, view_kind: vkind, view_size: vsize };
        }
        if es.objs[a.r].cls != OC_ARRAY || el_compact(es, a.r) { return Series { start: 0 }; }
        return Series { start: es.objs[a.r].el_start, len: es.objs[a.r].el_len, field: key, site: pc };
    }
    let slot, next = var_slot(es, env, pc);
    if slot == index { return Series {}; }
    let a = val_unpack(es.env_vals[slot]);
    let nop = es.code[next];
    let nlen = if nop == OP_GET_LOCAL { 2 } else if nop == OP_GET_VAR { 3 } else { 0 };
    if nlen == 0 || es.code[next + nlen] != OP_GET_ELEM {
        return invariant_term(a);
    }
    if a.k != VK_OBJ { return Series { start: 0 }; }
    var key: i64 = -1;
    let after = next + nlen + 1;
    if es.code[after] == OP_GET_PROP { key = code_operand(es, after + 1); }
    if es.objs[a.r].cls == OC_HOST {
        if key >= 0 || es.objs[a.r].a == TK_I64 || es.objs[a.r].a == TK_U64 { return Series { start: 0 }; }
        let vbase, vlen, vkind, vsize = typed_span(es, a.r);
        return Series { start: vbase, len: vlen, view_kind: vkind, view_size: vsize };
    }
    if es.objs[a.r].cls != OC_ARRAY || el_compact(es, a.r) { return Series { start: 0 }; }
    return Series { start: es.objs[a.r].el_start, len: es.objs[a.r].el_len, field: key, site: pc };
}
fn series_value(es: Es&, s: Series, i: i64) -> Val {
    if s.start == -2 { return v_num(s.scalar); }
    if s.start < 0 { return v_int(i); }
    if i >= s.len { return v_undef(); }
    if s.view_kind >= 0 { return v_num(typed_read_num(es, s.start + i * s.view_size, s.view_kind)); }
    let v = val_unpack(es.els[s.start + i]);
    if s.field < 0 { return v; }
    if v.k != VK_OBJ || es.objs[v.r].cls != OC_PLAIN { return v_undef(); }
    let p = cached_field(es, s.site, v.r, s.field);
    if p < 0 || (es.props[p].flags & PF_ACCESSOR) != 0 { return v_undef(); }
    return val_unpack(es.props[p].v);
}

// Called at the back edge after the regular update. Commit only complete
// iterations. On a failed guard the VM resumes at the test of the first
// unprocessed index, with both locals up to date. Preserve addition order.
fn reduce_loop(es: Es&, id: i64, base: i64, env: i64, keep: bool) -> i64 {
    let plan = es.reductions[id];
    let top = base + plan.top;
    if plan.warmup > 0 { es.reductions[id].warmup -= 1; return top; }
    let top_op = es.code[top];
    var index: i64 = 0;
    if top_op == OP_LT_LOCAL_JF || top_op == OP_LT_LEN_JF || top_op == OP_LT_IMM_JF {
        index = es.envs[env].start + code_operand(es, top + 1);
    } else {
        let idx_s, _ = var_slot(es, env, top);
        index = idx_s;
    }
    let acc, _ = var_slot(es, env, base + plan.acc);
    let start = val_unpack(es.env_vals[index]);
    let old = val_unpack(es.env_vals[acc]);
    if start.k != VK_NUM || old.k != VK_NUM { return top; }
    let start_i = f64_to_index(start.n);
    if start_i < 0 { return top; }
    let limit = base + plan.limit;
    let lim_op = es.code[limit];
    var n: f64 = 0.0;
    if lim_op == OP_LT_LEN_JF {
        let v = val_unpack(es.env_vals[es.envs[env].start + code_operand(es, limit + 2)]);
        if v.k != VK_OBJ { return top; }
        if es.objs[v.r].cls == OC_ARRAY { n = es.objs[v.r].el_len as f64; }
        else if es.objs[v.r].cls == OC_HOST {
            let tlen = typed_plain_length(es, v.r, limit);
            if tlen < 0 { return top; }
            n = tlen as f64;
        } else { return top; }
    } else if lim_op == OP_LT_LOCAL_JF {
        let v = val_unpack(es.env_vals[es.envs[env].start + code_operand(es, limit + 2)]);
        if v.k != VK_NUM { return top; }
        n = v.n;
    } else if lim_op == OP_LT_IMM_JF {
        n = code_operand(es, limit + 2) as f64;
    } else if lim_op == OP_GET_LOCAL_PROP {
        let v = val_unpack(es.env_vals[es.envs[env].start + code_operand(es, limit + 1)]);
        if v.k != VK_OBJ { return top; }
        if es.objs[v.r].cls == OC_ARRAY { n = es.objs[v.r].el_len as f64; }
        else if es.objs[v.r].cls == OC_HOST {
            let tlen = typed_plain_length(es, v.r, limit);
            if tlen < 0 { return top; }
            n = tlen as f64;
        } else { return top; }
    } else if lim_op == OP_CONST {
        let v = val_unpack(es.consts[code_operand(es, limit + 1)]);
        if v.k != VK_NUM { return top; }
        n = v.n;
    } else {
        let lslot, lafter = var_slot(es, env, limit);
        let v = val_unpack(es.env_vals[lslot]);
        if es.code[lafter] == OP_GET_PROP {
            if v.k != VK_OBJ { return top; }
            if es.objs[v.r].cls == OC_ARRAY { n = es.objs[v.r].el_len as f64; }
            else if es.objs[v.r].cls == OC_HOST {
                let tlen = typed_plain_length(es, v.r, limit);
                if tlen < 0 { return top; }
                n = tlen as f64;
            } else { return top; }
        } else {
            if v.k != VK_NUM { return top; }
            n = v.n;
        }
    }
    if !(n > start.n && n <= 4294967295.0) { return top; }
    let left = series(es, env, base + plan.left, index);
    var right = Series {};
    if plan.right >= 0 { right = series(es, env, base + plan.right, index); }
    var sum = old.n;
    var i = start_i;
    if left.start == -1 && right.start == -1 && plan.acc_op == OP_ADD && plan.term_op == OP_MUL {
        while (i as f64) < n { sum += (i as f64) * (i as f64); i += 1; }
    } else if plan.right < 0 && plan.acc_op == OP_ADD && left.view_kind >= 0 {
        let lim_n = f64_to_pos_uint52(n);
        let lim = min(left.len, if lim_n >= 0 { lim_n } else { ceil(n) as! i64 });
        while i < lim {
            sum += typed_read_num(es, left.start + i * left.view_size, left.view_kind);
            i += 1;
        }
    } else if plan.right >= 0 && left.view_kind >= 0 && right.start == -2 {
        let lim_n = f64_to_pos_uint52(n);
        let lim = min(left.len, if lim_n >= 0 { lim_n } else { ceil(n) as! i64 });
        let sc = right.scalar;
        while i < lim {
            sum = leaf_math(plan.acc_op, sum, leaf_math(plan.term_op, typed_read_num(es, left.start + i * left.view_size, left.view_kind), sc));
            i += 1;
        }
    } else if plan.right < 0 && plan.acc_op == OP_ADD && left.start >= 0 && left.field < 0 && left.view_kind < 0 {
        // A dense sum has no per-element operator or field dispatch. A
        // hole or non-number returns to the VM at exactly that index.
        let lim_n = f64_to_pos_uint52(n);
        let lim = min(left.len, if lim_n >= 0 { lim_n } else { ceil(n) as! i64 });
        if lim > i {
            let els = es.els[left.start + i..left.start + lim];
            for item in els {
                if item >= PV_TAG { break; }
                sum += f64_from(item);
                i += 1;
            }
        }
    } else if plan.right >= 0 && left.start >= 0 && left.field < 0 && left.view_kind < 0 && right.start == -2 {
        // Dense array combined with an invariant scalar (e.g. s -= a[i] * rate).
        let lim_n = f64_to_pos_uint52(n);
        let lim = min(left.len, if lim_n >= 0 { lim_n } else { ceil(n) as! i64 });
        if lim > i {
            let els = es.els[left.start + i..left.start + lim];
            let sc = right.scalar;
            if plan.term_op == OP_MUL && plan.acc_op == OP_SUB {
                for item in els {
                    if item >= PV_TAG { break; }
                    sum -= f64_from(item) * sc;
                    i += 1;
                }
            } else if plan.term_op == OP_MUL && plan.acc_op == OP_ADD {
                for item in els {
                    if item >= PV_TAG { break; }
                    sum += f64_from(item) * sc;
                    i += 1;
                }
            } else {
                for item in els {
                    if item >= PV_TAG { break; }
                    sum = leaf_math(plan.acc_op, sum, leaf_math(plan.term_op, f64_from(item), sc));
                    i += 1;
                }
            }
        }
    } else if left.start >= 0 && left.field >= 0 && left.view_kind < 0 && (plan.right < 0 || (right.start == left.start && right.field >= 0 && right.view_kind < 0)) {
        // Dense array of homogeneous plain records (e.g. t += rows[i].price * rows[i].qty).
        let lim_n = f64_to_pos_uint52(n);
        let lim = min(left.len, if lim_n >= 0 { lim_n } else { ceil(n) as! i64 });
        if lim > i {
            let first_u = es.els[left.start + i];
            if first_u >= PV_TAG && ((first_u >> 32) & 0xFFFF) == VK_OBJ {
                let o0: i64 = pv_r(first_u);
                if es.objs[o0].cls == OC_PLAIN {
                    let f0: i64 = es.objs[o0].first;
                    let p0_1 = cached_field(es, left.site, o0, left.field);
                    let p0_2 = if plan.right >= 0 { cached_field(es, right.site, o0, right.field) } else { p0_1 };
                    if f0 >= 0 && p0_1 >= f0 && p0_2 >= f0 {
                        let off1 = p0_1 - f0;
                        let off2 = p0_2 - f0;
                        let key1 = left.field;
                        let key2 = right.field;
                        let els = es.els[left.start + i..left.start + lim];
                        if plan.right >= 0 && plan.term_op == OP_MUL && plan.acc_op == OP_ADD {
                            for item in els {
                                if item < PV_TAG || ((item >> 32) & 0xFFFF) != VK_OBJ { break; }
                                let o: i64 = pv_r(item);
                                if es.objs[o].cls != OC_PLAIN { break; }
                                let first: i64 = es.objs[o].first;
                                let last: i64 = es.objs[o].last;
                                if first < 0 || last - first + 1 != es.objs[o].count { break; }
                                let p1 = first + off1;
                                let p2 = first + off2;
                                if p1 > last || p2 > last { break; }
                                if es.props[p1].key != key1 || (es.props[p1].flags & (PF_ACCESSOR | PF_DELETED)) != 0 { break; }
                                if es.props[p2].key != key2 || (es.props[p2].flags & (PF_ACCESSOR | PF_DELETED)) != 0 { break; }
                                let u1 = es.props[p1].v;
                                let u2 = es.props[p2].v;
                                if u1 >= PV_TAG || u2 >= PV_TAG { break; }
                                sum += f64_from(u1) * f64_from(u2);
                                i += 1;
                            }
                        } else if plan.right < 0 && plan.acc_op == OP_ADD {
                            for item in els {
                                if item < PV_TAG || ((item >> 32) & 0xFFFF) != VK_OBJ { break; }
                                let o: i64 = pv_r(item);
                                if es.objs[o].cls != OC_PLAIN { break; }
                                let first: i64 = es.objs[o].first;
                                let last: i64 = es.objs[o].last;
                                if first < 0 || last - first + 1 != es.objs[o].count { break; }
                                let p1 = first + off1;
                                if p1 > last || es.props[p1].key != key1 || (es.props[p1].flags & (PF_ACCESSOR | PF_DELETED)) != 0 { break; }
                                let u1 = es.props[p1].v;
                                if u1 >= PV_TAG { break; }
                                sum += f64_from(u1);
                                i += 1;
                            }
                        } else {
                            for item in els {
                                if item < PV_TAG || ((item >> 32) & 0xFFFF) != VK_OBJ { break; }
                                let o: i64 = pv_r(item);
                                if es.objs[o].cls != OC_PLAIN { break; }
                                let first: i64 = es.objs[o].first;
                                let last: i64 = es.objs[o].last;
                                if first < 0 || last - first + 1 != es.objs[o].count { break; }
                                let p1 = first + off1;
                                if p1 > last || es.props[p1].key != key1 || (es.props[p1].flags & (PF_ACCESSOR | PF_DELETED)) != 0 { break; }
                                let u1 = es.props[p1].v;
                                if u1 >= PV_TAG { break; }
                                var term = f64_from(u1);
                                if plan.right >= 0 {
                                    let p2 = first + off2;
                                    if p2 > last || es.props[p2].key != key2 || (es.props[p2].flags & (PF_ACCESSOR | PF_DELETED)) != 0 { break; }
                                    let u2 = es.props[p2].v;
                                    if u2 >= PV_TAG { break; }
                                    term = leaf_math(plan.term_op, term, f64_from(u2));
                                }
                                sum = leaf_math(plan.acc_op, sum, term);
                                i += 1;
                            }
                        }
                    }
                }
            }
        }
        // Finish any remaining elements with the general loop (handles mixed layouts cleanly).
        while (i as f64) < n {
            let x = series_value(es, left, i);
            if x.k != VK_NUM { break; }
            var term = x.n;
            if plan.right >= 0 {
                let y = series_value(es, right, i);
                if y.k != VK_NUM { break; }
                term = leaf_math(plan.term_op, term, y.n);
            }
            sum = leaf_math(plan.acc_op, sum, term);
            i += 1;
        }
    } else {
        while (i as f64) < n {
            let x = series_value(es, left, i);
            if x.k != VK_NUM { break; }
            var term = x.n;
            if plan.right >= 0 {
                let y = series_value(es, right, i);
                if y.k != VK_NUM { break; }
                term = leaf_math(plan.term_op, term, y.n);
            }
            sum = leaf_math(plan.acc_op, sum, term);
            i += 1;
        }
    }
    if i == start_i { es.reductions[id].warmup = 8; return top; }
    es.env_vals[acc] = val_pack_num(sum);
    if keep { es.stack[es.frames[es.fp - 1].base] = v_num(sum); }
    es.env_vals[index] = val_pack_num(i as f64);
    if (i as f64) < n { return top; }
    return base + code_operand(es, base + plan.exit);
}

// Compile frequently called leaves to native expression
// templates. No frame or environment is needed unless a guard fails.
// An operand is a parameter, literal, captured lexical variable, or own field
// of one of those (or receiver). Reject uninitialized TDZ / seed slots at run time.
// arg >= 0: parameter index; arg == -1: receiver; arg <= -2: captured (-2 - (((hops - 1) << 16) | slot)).
// constant >= 0 encodes es.consts[constant]; constant <= -2 encodes string atom (-2 - constant).
fn leaf_operand(es: const Es&, t: i64, start: i64, end: i64) -> Operand, i64 {
    var x = Operand { site: start as i32 };
    var p = start;
    if p + 2 <= end && es.code[p] == OP_CONST {
        x.constant = code_operand(es, p + 1) as i32;
        return x, p + 2;
    }
    if p + 2 <= end && es.code[p] == OP_STR {
        x.constant = (-2 - code_operand(es, p + 1)) as i32;
        return x, p + 2;
    }
    if p + 3 <= end && es.code[p] == OP_GET_LOCAL_PROP {
        let sl = code_operand(es, p + 1);
        if sl == es.tmpls[t].this_slot {
            x.arg = -1;
        } else {
            x.arg = (sl - es.tmpls[t].param_start) as i32;
            if x.arg < 0 || x.arg >= es.tmpls[t].nparams { return x, -1; }
        }
        x.key = code_operand(es, p + 2) as i32;
        return x, p + 3;
    }
    if p + 2 <= end && es.code[p] == OP_GET_LOCAL {
        let sl = code_operand(es, p + 1);
        if sl == es.tmpls[t].this_slot {
            x.arg = -1;
        } else {
            x.arg = (sl - es.tmpls[t].param_start) as i32;
            if x.arg < 0 || x.arg >= es.tmpls[t].nparams { return x, -1; }
        }
        p += 2;
    } else if p + 3 <= end && es.code[p] == OP_GET_VAR {
        let hops = code_operand(es, p + 1);
        let slot = code_operand(es, p + 2);
        if hops == 0 {
            x.arg = (slot - es.tmpls[t].param_start) as i32;
            if x.arg < 0 || x.arg >= es.tmpls[t].nparams { return x, -1; }
        } else if hops > 0 && hops <= 32767 && slot >= 0 && slot <= 65535 {
            x.arg = (-2 - (((hops - 1) << 16) | slot)) as i32;
        } else { return x, -1; }
        p += 3;
    } else if p + 4 <= end && es.code[p] == OP_GET_VAR_CHK && code_operand(es, p + 1) == 0 &&
        code_operand(es, p + 2) == es.tmpls[t].this_slot && code_operand(es, p + 3) == A_THIS_PSEUDO {
        p += 4;
    } else { return x, -1; }
    if p + 2 <= end && es.code[p] == OP_GET_PROP { x.key = code_operand(es, p + 1) as i32; p += 2; }
    return x, p;
}
fn leaf_op(op: i64) -> bool {
    return op == OP_ADD || op == OP_SUB || op == OP_MUL || op == OP_DIV || op == OP_MOD ||
        op == OP_BAND || op == OP_BOR || op == OP_BXOR || op == OP_SHL || op == OP_SAR || op == OP_SHR;
}
fn leaf_cmp_op(op: i64) -> bool { return (op >= OP_LT && op <= OP_GE) || op == OP_SEQ || op == OP_SNE; }
fn leaf_term_op(op: i64) -> bool { return op == OP_RETURN || op == OP_JF_KEEP || op == OP_JT_KEEP; }
fn leaf_is_pure(es: const Es&, start_idx: i64) -> bool {
    var idx = start_idx;
    while idx >= 0 {
        if es.leaves[idx].store { return false; }
        idx = es.leaves[idx].next_leaf;
    }
    return true;
}
// Pre-resolved scalar numeric leaf: constants and loop-invariant captured
// lexical numbers are hoisted once before a pure callback loop.
// Source tags: 0 = hoisted f64 constant/capture, 1 = arg0, 2 = arg1, 3 = arg2.
struct NumLeaf {
    va: f64 = 0.0, vb: f64 = 0.0, vc: f64 = 0.0, vd: f64 = 0.0,
    sa: i8 = 0, sb: i8 = 0, sc: i8 = 0, sd: i8 = 0,
    first: i8 = 0, second: i8 = 0, combine: i8 = 0,
    right_assoc: bool = false,
}
// The mask names arguments whose numeric value the caller supplies.
// A missing array-like item is undefined. A TypedArray callback's final
// argument is the view and can run user code during coercion. In either
// case a leaf that reads it must use the ordinary value path.
const LEAF_INDEX: i64 = 2;
const LEAF_ITEM_INDEX: i64 = 3;
const LEAF_ACC_ITEM_INDEX: i64 = 7;
fn resolve_num_operand(es: const Es&, x: const Operand&, callee_env: i64, numeric_args: i64) -> f64, i8, bool {
    if x.key >= 0 { return 0.0, 0, false; }
    let c: i64 = x.constant;
    if c >= 0 {
        let u = es.consts[c];
        if u >= PV_TAG { return 0.0, 0, false; }
        return f64_from(u), 0, true;
    }
    if c <= -2 { return 0.0, 0, false; }
    let a: i64 = x.arg;
    if a >= 0 && a <= 2 {
        if (numeric_args & (1 << a)) == 0 { return 0.0, 0, false; }
        return 0.0, (a + 1) as! i8, true;
    }
    if a <= -2 {
        let enc = -2 - a;
        var e = callee_env;
        var h = enc >> 16;
        while h > 0 && e >= 0 { e = es.envs[e].parent; h -= 1; }
        if e < 0 { return 0.0, 0, false; }
        let slot = enc & 65535;
        if slot >= es.envs[e].len { return 0.0, 0, false; }
        let u = es.env_vals[es.envs[e].start + slot];
        if u >= PV_TAG { return 0.0, 0, false; }
        return f64_from(u), 0, true;
    }
    return 0.0, 0, false;
}
fn prepare_num_leaf(es: const Es&, leaf_id: i64, callee: i64, numeric_args: i64) -> NumLeaf, bool {
    if es.fp >= 2000 { return NumLeaf {}, false; }
    let lf = es.leaves[leaf_id];
    if lf.store || lf.choose || lf.next_leaf >= 0 || lf.first == 0 { return NumLeaf {}, false; }
    let cenv: i64 = es.objs[callee].b;
    let va, sa, oka = resolve_num_operand(es, lf.a, cenv, numeric_args);
    if !oka { return NumLeaf {}, false; }
    let vb, sb, okb = resolve_num_operand(es, lf.b, cenv, numeric_args);
    if !okb { return NumLeaf {}, false; }
    var nl = NumLeaf {
        va: va, vb: vb, sa: sa, sb: sb,
        first: lf.first as! i8, second: lf.second as! i8, combine: lf.combine as! i8,
        right_assoc: lf.right_assoc,
    };
    if lf.combine != 0 {
        let vc, sc, okc = resolve_num_operand(es, lf.c, cenv, numeric_args);
        if !okc { return NumLeaf {}, false; }
        nl.vc = vc; nl.sc = sc;
        if lf.second != 0 {
            let vd, sd, okd = resolve_num_operand(es, lf.d, cenv, numeric_args);
            if !okd { return NumLeaf {}, false; }
            nl.vd = vd; nl.sd = sd;
        }
    }
    return nl, true;
}
fn num_leaf_is_bool(nl: const NumLeaf&) -> bool {
    if nl.combine != 0 { return leaf_cmp_op(nl.combine as i64); }
    return !nl.right_assoc && leaf_cmp_op(nl.first as i64);
}
fn nl_val(tag: i8, c: f64, a0: f64, a1: f64, a2: f64) -> f64 {
    if tag == 0 { return c; }
    if tag == 1 { return a0; }
    if tag == 2 { return a1; }
    return a2;
}
fn eval_num_leaf_f64(nl: NumLeaf, a0: f64, a1: f64, a2: f64) -> f64 {
    let ax = nl_val(nl.sa, nl.va, a0, a1, a2);
    let bx = nl_val(nl.sb, nl.vb, a0, a1, a2);
    let comb: i64 = nl.combine;
    if comb == 0 { return leaf_math(nl.first as i64, ax, bx); }
    let cx = nl_val(nl.sc, nl.vc, a0, a1, a2);
    if nl.right_assoc { return leaf_math(comb, ax, leaf_math(nl.first as i64, bx, cx)); }
    var rhs = cx;
    if nl.second != 0 {
        let dx = nl_val(nl.sd, nl.vd, a0, a1, a2);
        rhs = leaf_math(nl.second as i64, cx, dx);
    }
    return leaf_math(comb, leaf_math(nl.first as i64, ax, bx), rhs);
}
fn eval_num_leaf_bool(nl: NumLeaf, a0: f64, a1: f64, a2: f64) -> bool {
    let ax = nl_val(nl.sa, nl.va, a0, a1, a2);
    let bx = nl_val(nl.sb, nl.vb, a0, a1, a2);
    let comb: i64 = nl.combine;
    if comb == 0 {
        let fop: i64 = nl.first;
        if leaf_cmp_op(fop) { return leaf_num_cmp(fop, ax, bx); }
        let n = leaf_math(fop, ax, bx);
        return !(n == 0.0 || n != n);
    }
    let cx = nl_val(nl.sc, nl.vc, a0, a1, a2);
    var lhs: f64 = 0.0;
    var rhs: f64 = 0.0;
    if nl.right_assoc {
        lhs = ax;
        rhs = leaf_math(nl.first as i64, bx, cx);
    } else {
        lhs = leaf_math(nl.first as i64, ax, bx);
        rhs = cx;
        if nl.second != 0 {
            let dx = nl_val(nl.sd, nl.vd, a0, a1, a2);
            rhs = leaf_math(nl.second as i64, cx, dx);
        }
    }
    if leaf_cmp_op(comb) { return leaf_num_cmp(comb, lhs, rhs); }
    let n = leaf_math(comb, lhs, rhs);
    return !(n == 0.0 || n != n);
}
fn lower_clause(es: const Es&, t: i64, start: i64, end: i64, allow_store: bool) -> Leaf, i64 {
    let code_start: i64 = es.tmpls[t].code_start;
    if start + 4 < end && (es.code[start] == OP_LT_LOCAL_JF || es.code[start] == OP_LE_LOCAL_JF) {
        let s1 = code_operand(es, start + 1);
        let s2 = code_operand(es, start + 2);
        let a_arg = if s1 == es.tmpls[t].this_slot { -1 } else { s1 - es.tmpls[t].param_start };
        let b_arg = if s2 == es.tmpls[t].this_slot { -1 } else { s2 - es.tmpls[t].param_start };
        if (a_arg >= -1 && a_arg < es.tmpls[t].nparams) && (b_arg >= -1 && b_arg < es.tmpls[t].nparams) {
            let other = code_start + code_operand(es, start + 3);
            if other > start + 4 && other < end {
                let c, cp = leaf_operand(es, t, start + 4, other);
                let d, dp = leaf_operand(es, t, other, end);
                if cp >= 0 && cp < other && dp >= 0 && dp < end {
                    var ok_arms = false;
                    if es.code[cp] == OP_RETURN {
                        ok_arms = cp + 1 == other && es.code[dp] == OP_RETURN;
                    } else if es.code[cp] == OP_JMP && cp + 2 == other && code_start + code_operand(es, cp + 1) == dp {
                        ok_arms = true;
                    }
                    if ok_arms && leaf_term_op(es.code[dp]) {
                        let cmp_op = if es.code[start] == OP_LT_LOCAL_JF { OP_LT } else { OP_LE };
                        return Leaf {
                            a: Operand { arg: a_arg as i32, site: start as i32 },
                            b: Operand { arg: b_arg as i32, site: (start + 1) as i32 },
                            c: c, d: d, first: cmp_op as i32, choose: true,
                        }, dp;
                    }
                }
            }
        }
        return Leaf {}, -1;
    }
    let a, after = leaf_operand(es, t, start, end);
    if after < 0 || after >= end { return Leaf {}, -1; }
    var leaf = Leaf { a: a };
    var p = after;
    // Compound assignment followed immediately by returning the same
    // field. No observable write is made before all guards have passed.
    if allow_store && p + 3 <= end && es.code[p] == OP_DUP && es.code[p + 1] == OP_GET_PROP &&
        a.key < 0 && a.constant == -1 && a.arg >= -1 {
        leaf.store = true;
        leaf.a.key = code_operand(es, p + 2) as i32;
        p += 3;
    }
    if p < end && !leaf_term_op(es.code[p]) {
        let b, bp = leaf_operand(es, t, p, end);
        if bp < 0 || bp >= end { return Leaf {}, -1; }
        let bop = es.code[bp];
        if leaf_op(bop) || (!leaf.store && leaf_cmp_op(bop)) {
            leaf.b = b;
            leaf.first = bop as i32;
            p = bp + 1;
        } else if !leaf.store {
            // Right-associated binary expression: a combine (b first c).
            let c, cp = leaf_operand(es, t, bp, end);
            if cp < 0 || cp + 1 >= end || !leaf_op(es.code[cp]) { return Leaf {}, -1; }
            let outer = es.code[cp + 1];
            if !leaf_op(outer) && !leaf_cmp_op(outer) { return Leaf {}, -1; }
            leaf.b = b;
            leaf.c = c;
            leaf.first = es.code[cp] as i32;
            leaf.combine = outer as i32;
            leaf.right_assoc = true;
            p = cp + 2;
        } else { return Leaf {}, -1; }
    }
    if leaf.store {
        if leaf.first == 0 { return Leaf {}, -1; }
        var after_store: i64 = -1;
        if p + 2 < end && es.code[p] == OP_SET_PROP_POP && code_operand(es, p + 1) == leaf.a.key {
            after_store = p + 2;
        } else if p + 3 < end && es.code[p] == OP_SET_PROP && code_operand(es, p + 1) == leaf.a.key && es.code[p + 2] == OP_POP {
            after_store = p + 3;
        } else { return Leaf {}, -1; }
        let result, rp = leaf_operand(es, t, after_store, end);
        if rp < 0 || result.arg != a.arg || result.key != leaf.a.key { return Leaf {}, -1; }
        p = rp;
    } else if !leaf.right_assoc && leaf_cmp_op(leaf.first) {
        // Recognize a ternary or an early return. Both paths must join
        // at a return without skipping any other bytecode.
        if p + 2 < end && es.code[p] == OP_JF {
            let other = code_start + code_operand(es, p + 1);
            if other <= p + 2 || other >= end { return Leaf {}, -1; }
            let c, cp = leaf_operand(es, t, p + 2, other);
            let d, dp = leaf_operand(es, t, other, end);
            if cp < 0 || cp >= other || dp < 0 || dp >= end { return Leaf {}, -1; }
            if es.code[cp] == OP_RETURN {
                if cp + 1 != other || es.code[dp] != OP_RETURN { return Leaf {}, -1; }
            } else if es.code[cp] != OP_JMP || cp + 2 != other || code_start + code_operand(es, cp + 1) != dp {
                return Leaf {}, -1;
            }
            leaf.choose = true;
            leaf.c = c;
            leaf.d = d;
            p = dp;
        }
    } else if !leaf.right_assoc && p < end && !leaf_term_op(es.code[p]) {
        let c, cp = leaf_operand(es, t, p, end);
        if cp < 0 || cp >= end { return Leaf {}, -1; }
        leaf.c = c;
        p = cp;
        if !leaf_op(es.code[p]) && !leaf_cmp_op(es.code[p]) {
            let d, dp = leaf_operand(es, t, p, end);
            if dp < 0 || dp >= end || !leaf_op(es.code[dp]) { return Leaf {}, -1; }
            leaf.d = d;
            leaf.second = es.code[dp] as i32;
            p = dp + 1;
        }
        if p >= end || (!leaf_op(es.code[p]) && !leaf_cmp_op(es.code[p])) { return Leaf {}, -1; }
        leaf.combine = es.code[p] as i32;
        p += 1;
    }
    if p >= end || !leaf_term_op(es.code[p]) { return Leaf {}, -1; }
    return leaf, p;
}
recursive fn lower_leaf(es: Es&, t: i64) -> i64 {
    if es.tmpls[t].param_start < 0 || es.tmpls[t].args_slot >= 0 || es.tmpls[t].code_len > 64 || es.leaves.len >= 1020 { return -1; }
    let code_start: i64 = es.tmpls[t].code_start;
    let end = code_start + es.tmpls[t].code_len;
    let mark = es.leaves.len;
    var cur_p = code_start;
    var prev_id: i64 = -1;
    var depth: i64 = 0;
    loop {
        let leaf, p = lower_clause(es, t, cur_p, end, depth == 0);
        if p < 0 { es.leaves.resize(mark); return -1; }
        let id = es.leaves.len;
        if id >= 1024 { es.leaves.resize(mark); return -1; }
        es.leaves.push(leaf);
        if prev_id >= 0 { es.leaves[prev_id].next_leaf = id as i16; }
        let term = es.code[p];
        if term == OP_RETURN {
            return HOT_CALLS + mark;
        }
        // Short-circuit && / || chain: must jump straight to the final OP_RETURN.
        if leaf.store || depth >= 3 || p + 2 >= end { es.leaves.resize(mark); return -1; }
        let target = code_start + code_operand(es, p + 1);
        if target >= end || es.code[target] != OP_RETURN { es.leaves.resize(mark); return -1; }
        es.leaves[id].chain_op = term as i16;
        prev_id = id;
        cur_p = p + 2;
        depth += 1;
    }
}
// Own non-accessor field lookup for a plain object in a leaf. Returns prop index >= 0, or -2 on miss.
fn leaf_field(es: Es&, o: i64, key: i64, site: i64) -> i64 {
    if es.objs[o].cls != OC_PLAIN { return -2; }
    let at = site & (FIELD_SITES - 1);
    if es.field_ic.len > 0 {
        let ic = es.field_ic[at];
        if ic.object == o {
            let p: i64 = ic.prop;
            if p >= es.objs[o].first && p <= es.objs[o].last && es.props[p].key == key && (es.props[p].flags & (PF_DELETED | PF_ACCESSOR)) == 0 { return p; }
        } else {
            let first: i64 = es.objs[o].first;
            if first < 0 { return -2; }
            let off: i64 = ic.offset;
            if off >= 0 {
                let last: i64 = es.objs[o].last;
                if last - first + 1 == es.objs[o].count {
                    let p = first + off;
                    if p <= last && es.props[p].key == key && (es.props[p].flags & (PF_DELETED | PF_ACCESSOR)) == 0 { return p; }
                }
            }
        }
    }
    let p = cached_field_miss(es, at, o, key);
    if p < 0 || (es.props[p].flags & PF_ACCESSOR) != 0 { return -2; }
    return p;
}
// Read a captured outer lexical slot from the callee's closure chain.
fn leaf_captured_u(es: const Es&, arg: i64, base: i64) -> u64 {
    let enc = -2 - arg;
    var e: i64 = es.objs[es.stack[base - 2].r].b;
    var h = enc >> 16;
    while h > 0 && e >= 0 { e = es.envs[e].parent; h -= 1; }
    if e < 0 { return PV_HOLE; }
    let slot = enc & 65535;
    if slot >= es.envs[e].len { return PV_HOLE; }
    let u = es.env_vals[es.envs[e].start + slot];
    if u == PV_TDZ || u == PV_HOLE || pv_k(u) == VK_SEED { return PV_HOLE; }
    return u;
}
// Read a leaf operand as a packed u64 (returns PV_HOLE on guard miss).
fn leaf_read_u(es: Es&, x: const Operand&, base: i64, argc: i64) -> u64 {
    let c: i64 = x.constant;
    if c != -1 {
        if c >= 0 { return es.consts[c]; }
        return pv_tag(VK_STR, (-2 - c) as i32);
    }
    let a: i64 = x.arg;
    let key: i64 = x.key;
    if a <= -2 {
        let u = leaf_captured_u(es, a, base);
        if u == PV_HOLE || key < 0 { return u; }
        if u < PV_TAG || ((u >> 32) & 0xFFFF) != VK_OBJ { return PV_HOLE; }
        let p = leaf_field(es, pv_r(u), key, x.site as i64);
        if p < 0 { return PV_HOLE; }
        return es.props[p].v;
    }
    if a >= argc { return PV_HOLE; }
    let v = es.stack[base + a];
    if key < 0 {
        if a < 0 && v.k != VK_OBJ { return PV_HOLE; }
        return val_pack(v);
    }
    if v.k != VK_OBJ { return PV_HOLE; }
    let p = leaf_field(es, v.r, key, x.site as i64);
    if p < 0 { return PV_HOLE; }
    return es.props[p].v;
}
fn number_compare(op: i64, x: f64, y: f64) -> bool {
    if op == OP_LT { return x < y; }
    if op == OP_GT { return x > y; }
    if op == OP_LE { return x <= y; }
    return x >= y;
}
fn leaf_num_cmp(op: i64, x: f64, y: f64) -> bool {
    if op == OP_SEQ { return x == y; }
    if op == OP_SNE { return x != y; }
    return number_compare(op, x, y);
}
fn leaf_math_slow(op: i64, x: f64, y: f64) -> f64 {
    if op == OP_MOD { return fmod(x, y); }
    if op == OP_BOR { return (to_int32(x) | to_int32(y)) as f64; }
    if op == OP_BXOR { return (to_int32(x) ^ to_int32(y)) as f64; }
    if op == OP_SHL {
        let u = (to_uint32(x) << (to_uint32(y) & 31)) & 4294967295;
        return (if u >= 2147483648 { u - 4294967296 } else { u }) as f64;
    }
    if op == OP_SAR { return (to_int32(x) >> (to_uint32(y) & 31)) as f64; }
    return (to_uint32(x) >> (to_uint32(y) & 31)) as f64;
}
fn leaf_math(op: i64, x: f64, y: f64) -> f64 {
    if op == OP_ADD { return x + y; }
    if op == OP_SUB { return x - y; }
    if op == OP_MUL { return x * y; }
    if op == OP_BAND { return (to_int32(x) & to_int32(y)) as f64; }
    if op == OP_DIV { return x / y; }
    return leaf_math_slow(op, x, y);
}
fn leaf_truthy_u(es: const Es&, u: u64) -> bool {
    if u < PV_TAG { let n = f64_from(u); return !(n == 0.0 || n != n); }
    let k = ((u >> 32) & 0xFFFF) as! i64;
    if k == VK_BOOL { return pv_r(u) != 0; }
    if k == VK_UNDEF || k == VK_NULL { return false; }
    if k == VK_OBJ || k == VK_SYM { return true; }
    if k == VK_STR { return es.strs[pv_r(u)].len > 0; }
    return !big_zero(es, pv_r(u));
}
fn leaf_seq_u(es: const Es&, a: u64, b: u64) -> bool {
    if a < PV_TAG {
        if b < PV_TAG { return f64_from(a) == f64_from(b); }
        return false;
    }
    if b < PV_TAG { return false; }
    if a == b { return true; }
    let ka = ((a >> 32) & 0xFFFF) as! i64;
    if ka != (((b >> 32) & 0xFFFF) as! i64) { return false; }
    if ka == VK_STR { return str_eq(es, pv_r(a), pv_r(b)); }
    return false;
}
// Evaluate a single lowered leaf (or chain of && / || leaves). Lean stack frame:
// never calls lower_leaf directly; avoids Operand copies and tuple returns.
fn run_leaf(es: Es&, start_idx: i64, base: i64, argc: i64) -> bool {
    if es.fp >= 2000 { return false; }
    var idx = start_idx;
    loop {
        let first: i64 = es.leaves[idx].first;
        let chain: i64 = es.leaves[idx].chain_op;
        if first != 0 && first != OP_SEQ && first != OP_SNE {
            // Fast numeric compare / choose / arithmetic / store path.
            var ax: f64 = 0.0;
            var prop: i64 = -1;
            let a_key: i64 = es.leaves[idx].a.key;
            let a_c: i64 = es.leaves[idx].a.constant;
            if a_key < 0 && a_c == -1 {
                let a_arg: i64 = es.leaves[idx].a.arg;
                if a_arg >= 0 {
                    if a_arg >= argc { return false; }
                    let av = es.stack[base + a_arg];
                    if av.k != VK_NUM { return false; }
                    ax = av.n;
                } else if a_arg <= -2 {
                    let au = leaf_captured_u(es, a_arg, base);
                    if au >= PV_TAG { return false; }
                    ax = f64_from(au);
                } else { return false; }
            } else if a_key >= 0 && a_c == -1 && es.leaves[idx].a.arg >= -1 {
                let a_arg: i64 = es.leaves[idx].a.arg;
                if a_arg >= argc { return false; }
                let av = es.stack[base + a_arg];
                if av.k != VK_OBJ { return false; }
                prop = leaf_field(es, av.r, a_key, es.leaves[idx].a.site as i64);
                if prop < 0 { return false; }
                let au = es.props[prop].v;
                if au >= PV_TAG { return false; }
                ax = f64_from(au);
            } else {
                let au = leaf_read_u(es, es.leaves[idx].a, base, argc);
                if au >= PV_TAG { return false; }
                ax = f64_from(au);
            }
            var bx: f64 = 0.0;
            let b_key: i64 = es.leaves[idx].b.key;
            let b_c: i64 = es.leaves[idx].b.constant;
            if b_key < 0 && b_c == -1 {
                let b_arg: i64 = es.leaves[idx].b.arg;
                if b_arg >= 0 {
                    if b_arg >= argc { return false; }
                    let bv = es.stack[base + b_arg];
                    if bv.k != VK_NUM { return false; }
                    bx = bv.n;
                } else if b_arg <= -2 {
                    let bu = leaf_captured_u(es, b_arg, base);
                    if bu >= PV_TAG { return false; }
                    bx = f64_from(bu);
                } else { return false; }
            } else if b_key >= 0 && b_c == -1 && es.leaves[idx].b.arg >= -1 {
                let b_arg: i64 = es.leaves[idx].b.arg;
                if b_arg >= argc { return false; }
                let bv = es.stack[base + b_arg];
                if bv.k != VK_OBJ { return false; }
                let bp = leaf_field(es, bv.r, b_key, es.leaves[idx].b.site as i64);
                if bp < 0 { return false; }
                let bu = es.props[bp].v;
                if bu >= PV_TAG { return false; }
                bx = f64_from(bu);
            } else if b_c >= 0 {
                let bu = es.consts[b_c];
                if bu >= PV_TAG { return false; }
                bx = f64_from(bu);
            } else {
                let bu = leaf_read_u(es, es.leaves[idx].b, base, argc);
                if bu >= PV_TAG { return false; }
                bx = f64_from(bu);
            }
            if !es.leaves[idx].right_assoc && first >= OP_LT && first <= OP_GE {
                let yes = number_compare(first, ax, bx);
                if !es.leaves[idx].choose {
                    if chain == 0 || (chain == OP_JF_KEEP && !yes) || (chain == OP_JT_KEEP && yes) {
                        es.stack[base - 2] = v_bool(yes);
                        es.sp = base - 1;
                        return true;
                    }
                    idx = es.leaves[idx].next_leaf;
                    continue;
                }
                // Ternary / early-return choice: fast path direct arg return (e.g. cheaper, cap).
                var res = v_undef();
                if yes {
                    let ck: i64 = es.leaves[idx].c.key;
                    let cc: i64 = es.leaves[idx].c.constant;
                    if ck < 0 && cc == -1 {
                        let ca: i64 = es.leaves[idx].c.arg;
                        if ca >= argc { return false; }
                        res = es.stack[base + ca];
                        if ca < 0 && res.k != VK_OBJ { return false; }
                    } else {
                        let cu = leaf_read_u(es, es.leaves[idx].c, base, argc);
                        if cu == PV_HOLE { return false; }
                        res = val_unpack(cu);
                    }
                } else {
                    let dk: i64 = es.leaves[idx].d.key;
                    let dc: i64 = es.leaves[idx].d.constant;
                    if dk < 0 && dc == -1 {
                        let da: i64 = es.leaves[idx].d.arg;
                        if da >= argc { return false; }
                        res = es.stack[base + da];
                        if da < 0 && res.k != VK_OBJ { return false; }
                    } else {
                        let du = leaf_read_u(es, es.leaves[idx].d, base, argc);
                        if du == PV_HOLE { return false; }
                        res = val_unpack(du);
                    }
                }
                if chain == 0 {
                    es.stack[base - 2] = res;
                    es.sp = base - 1;
                    return true;
                }
                let tr = leaf_truthy_u(es, val_pack(res));
                if (chain == OP_JF_KEEP && !tr) || (chain == OP_JT_KEEP && tr) {
                    es.stack[base - 2] = res;
                    es.sp = base - 1;
                    return true;
                }
                idx = es.leaves[idx].next_leaf;
                continue;
            }
            // Arithmetic/bitwise: a op b, optionally combined with c (or c op2 d),
            // or right-associated a combine (b first c), optionally compared or stored.
            var n: f64 = 0.0;
            let combine: i64 = es.leaves[idx].combine;
            if combine != 0 {
                var cx: f64 = 0.0;
                let c_key: i64 = es.leaves[idx].c.key;
                let c_c: i64 = es.leaves[idx].c.constant;
                if c_key < 0 && c_c == -1 {
                    let c_arg: i64 = es.leaves[idx].c.arg;
                    if c_arg >= 0 {
                        if c_arg >= argc { return false; }
                        let cv = es.stack[base + c_arg];
                        if cv.k != VK_NUM { return false; }
                        cx = cv.n;
                    } else if c_arg <= -2 {
                        let cu = leaf_captured_u(es, c_arg, base);
                        if cu >= PV_TAG { return false; }
                        cx = f64_from(cu);
                    } else { return false; }
                } else if c_key >= 0 && c_c == -1 && es.leaves[idx].c.arg >= -1 {
                    let c_arg: i64 = es.leaves[idx].c.arg;
                    if c_arg >= argc { return false; }
                    let cv = es.stack[base + c_arg];
                    if cv.k != VK_OBJ { return false; }
                    let cp = leaf_field(es, cv.r, c_key, es.leaves[idx].c.site as i64);
                    if cp < 0 { return false; }
                    let cu = es.props[cp].v;
                    if cu >= PV_TAG { return false; }
                    cx = f64_from(cu);
                } else if c_c >= 0 {
                    let cu = es.consts[c_c];
                    if cu >= PV_TAG { return false; }
                    cx = f64_from(cu);
                } else {
                    let cu = leaf_read_u(es, es.leaves[idx].c, base, argc);
                    if cu >= PV_TAG { return false; }
                    cx = f64_from(cu);
                }
                var lhs: f64 = 0.0;
                var rhs: f64 = 0.0;
                if es.leaves[idx].right_assoc {
                    lhs = ax;
                    rhs = leaf_math(first, bx, cx);
                } else {
                    lhs = leaf_math(first, ax, bx);
                    rhs = cx;
                    let second: i64 = es.leaves[idx].second;
                    if second != 0 {
                        var dx: f64 = 0.0;
                        let d_key: i64 = es.leaves[idx].d.key;
                        let d_c: i64 = es.leaves[idx].d.constant;
                        if d_key < 0 && d_c == -1 {
                            let d_arg: i64 = es.leaves[idx].d.arg;
                            if d_arg >= 0 {
                                if d_arg >= argc { return false; }
                                let dv = es.stack[base + d_arg];
                                if dv.k != VK_NUM { return false; }
                                dx = dv.n;
                            } else if d_arg <= -2 {
                                let du = leaf_captured_u(es, d_arg, base);
                                if du >= PV_TAG { return false; }
                                dx = f64_from(du);
                            } else { return false; }
                        } else if d_key >= 0 && d_c == -1 && es.leaves[idx].d.arg >= -1 {
                            let d_arg: i64 = es.leaves[idx].d.arg;
                            if d_arg >= argc { return false; }
                            let dv = es.stack[base + d_arg];
                            if dv.k != VK_OBJ { return false; }
                            let dp = leaf_field(es, dv.r, d_key, es.leaves[idx].d.site as i64);
                            if dp < 0 { return false; }
                            let du = es.props[dp].v;
                            if du >= PV_TAG { return false; }
                            dx = f64_from(du);
                        } else {
                            let du = leaf_read_u(es, es.leaves[idx].d, base, argc);
                            if du >= PV_TAG { return false; }
                            dx = f64_from(du);
                        }
                        rhs = leaf_math(second, cx, dx);
                    }
                }
                if leaf_cmp_op(combine) {
                    let yes = leaf_num_cmp(combine, lhs, rhs);
                    if chain == 0 || (chain == OP_JF_KEEP && !yes) || (chain == OP_JT_KEEP && yes) {
                        es.stack[base - 2] = v_bool(yes);
                        es.sp = base - 1;
                        return true;
                    }
                    idx = es.leaves[idx].next_leaf;
                    continue;
                }
                n = leaf_math(combine, lhs, rhs);
            } else {
                n = leaf_math(first, ax, bx);
            }
            if es.leaves[idx].store {
                if prop < 0 || (es.props[prop].flags & PF_WRITE) == 0 { return false; }
                es.props[prop].v = val_pack_num(n);
            }
            if chain == 0 {
                es.stack[base - 2] = v_num(n);
                es.sp = base - 1;
                return true;
            }
            let tr = !(n == 0.0 || n != n);
            if (chain == OP_JF_KEEP && !tr) || (chain == OP_JT_KEEP && tr) {
                es.stack[base - 2] = v_num(n);
                es.sp = base - 1;
                return true;
            }
            idx = es.leaves[idx].next_leaf;
            continue;
        }
        // Single-value or strict-equality (=== / !==) leaf clause.
        let au = leaf_read_u(es, es.leaves[idx].a, base, argc);
        if au == PV_HOLE { return false; }
        var ru = au;
        if first != 0 {
            let bu = leaf_read_u(es, es.leaves[idx].b, base, argc);
            if bu == PV_HOLE { return false; }
            let eq = leaf_seq_u(es, au, bu);
            let yes = if first == OP_SEQ { eq } else { !eq };
            if !es.leaves[idx].choose {
                if chain == 0 || (chain == OP_JF_KEEP && !yes) || (chain == OP_JT_KEEP && yes) {
                    es.stack[base - 2] = v_bool(yes);
                    es.sp = base - 1;
                    return true;
                }
                idx = es.leaves[idx].next_leaf;
                continue;
            }
            ru = if yes { leaf_read_u(es, es.leaves[idx].c, base, argc) } else { leaf_read_u(es, es.leaves[idx].d, base, argc) };
            if ru == PV_HOLE { return false; }
        }
        if chain == 0 {
            es.stack[base - 2] = val_unpack(ru);
            es.sp = base - 1;
            return true;
        }
        let tr = leaf_truthy_u(es, ru);
        if (chain == OP_JF_KEEP && !tr) || (chain == OP_JT_KEEP && tr) {
            es.stack[base - 2] = val_unpack(ru);
            es.sp = base - 1;
            return true;
        }
        idx = es.leaves[idx].next_leaf;
    }
}
// Cold warmup & lowering path kept strictly separate from run_leaf.
recursive fn warm_leaf(es: Es&, t: i64, base: i64, argc: i64) -> bool {
    var tier: i64 = es.tmpl_tier[t] + 1;
    if tier == HOT_CALLS { tier = lower_leaf(es, t); }
    es.tmpl_tier[t] = tier as i16;
    if tier >= HOT_CALLS { return run_leaf(es, tier - HOT_CALLS, base, argc); }
    return false;
}
// Only ordinary calls, with [callee, receiver, arguments...] on the stack.
fn try_leaf(es: Es&, t: i64, base: i64, argc: i64) -> bool {
    let tier: i64 = es.tmpl_tier[t];
    if tier >= HOT_CALLS { return run_leaf(es, tier - HOT_CALLS, base, argc); }
    if tier == -1 || es.fp >= 2000 { return false; }
    // Only the host can register these precompiled implementations.
    if tier < -1 { return host_leaf(es, -tier - 2, base, argc); }
    return warm_leaf(es, t, base, argc);
}
