// Bytecode compiler: AST -> per-function templates.
import es_parse;
import es_bigint;

// Opcodes: 0..73 fit in LLVM's single primary jump table in run_loop;
// 74..109 form the secondary hot jump table; OP_COLD_BASE (110)..177 go to exec_cold_op.
// Invariants: OP_ADD..OP_DIV contiguous (< OP_LT); OP_LT..OP_GE contiguous (> OP_DIV).
const OP_NOP: i64 = 0;
const OP_UNDEF: i64 = 1;
const OP_NULL: i64 = 2;
const OP_TRUE: i64 = 3;
const OP_FALSE: i64 = 4;
const OP_CONST: i64 = 5;        // idx
const OP_STR: i64 = 6;          // atom
const OP_POP: i64 = 7;
const OP_DUP: i64 = 8;
const OP_GET_LOCAL: i64 = 9;    // slot (hops == 0)
const OP_SET_LOCAL: i64 = 10;   // slot (hops == 0, keeps value)
const OP_SET_LOCAL_POP: i64 = 11;    // slot: pop value and store to local
const OP_INC_LOCAL: i64 = 12;        // slot: local[slot] += 1 (statement)
const OP_DEC_LOCAL: i64 = 13;        // slot: local[slot] -= 1 (statement)
const OP_GET_LOCAL_PROP: i64 = 14;   // slot atom: push local[slot].atom
const OP_GET_LOCAL_METHOD: i64 = 15; // slot atom: push local[slot].atom, local[slot]
const OP_GET_LOCAL_ELEM: i64 = 16;   // arr_slot idx_slot: push local[arr_slot][local[idx_slot]]
const OP_SET_LOCAL_ELEM_POP: i64 = 17; // arr_slot idx_slot: pop val, set local[arr][local[idx]] = val
const OP_ADD_LOCAL_LOCAL: i64 = 18;  // dst_slot src_slot: local[dst] += local[src]
const OP_SUB_LOCAL_LOCAL: i64 = 19;  // dst_slot src_slot: local[dst] -= local[src]
const OP_ADD_PROP_POP: i64 = 20;     // obj_slot atom: pop rhs, local[obj].atom += rhs
const OP_LT_LOCAL_JF: i64 = 21;      // a_slot b_slot target: jump if !(local[a] < local[b])
const OP_LE_LOCAL_JF: i64 = 22;      // a_slot b_slot target: jump if !(local[a] <= local[b])
const OP_LT_LEN_JF: i64 = 23;        // i_slot arr_slot target: jump if !(local[i] < local[arr].length)
const OP_LT_IMM_JF: i64 = 24;        // slot imm target: jump if !(local[slot] < imm)
const OP_GT_IMM_JF: i64 = 25;        // slot imm target: jump if !(local[slot] > imm)
const OP_CONCAT: i64 = 26;           // count: concat top `count` strings into 1
const OP_GET_VAR: i64 = 27;     // hops slot
const OP_SET_VAR: i64 = 28;     // hops slot (keeps value)
const OP_GET_GLOBAL: i64 = 29;  // atom
const OP_GET_GLOBAL_CALL: i64 = 30;  // atom: push global[atom], undefined
const OP_GET_PROP: i64 = 31;    // atom
const OP_GET_METHOD: i64 = 32;  // atom: receiver -> method receiver
const OP_SET_PROP: i64 = 33;    // atom
const OP_SET_PROP_POP: i64 = 34;     // atom: pop val, pop obj, set obj.atom = val
const OP_GET_ELEM: i64 = 35;
const OP_SET_ELEM: i64 = 36;
const OP_SET_ELEM_POP: i64 = 37;     // pop val, pop key, pop obj, set obj[key] = val
const OP_NEW_OBJECT: i64 = 38;
const OP_NEW_ARRAY: i64 = 39;
const OP_ARRAY_PUSH: i64 = 40;
const OP_DEFINE_FIELD: i64 = 41; // atom: obj val -> obj
const OP_CLOSURE: i64 = 42;      // tmpl
const OP_ADD: i64 = 43;
const OP_SUB: i64 = 44;
const OP_MUL: i64 = 45;
const OP_DIV: i64 = 46;
const OP_MOD: i64 = 47;
const OP_LT: i64 = 48;
const OP_GT: i64 = 49;
const OP_LE: i64 = 50;
const OP_GE: i64 = 51;
const OP_SEQ: i64 = 52;
const OP_SNE: i64 = 53;
const OP_CALL: i64 = 54;         // argc
const OP_RETURN: i64 = 55;
const OP_RET_UNDEF: i64 = 56;
const OP_STEP: i64 = 57;         // hops, slot, signed skip over generic update
const OP_JMP: i64 = 58;          // target
const OP_JF: i64 = 59;           // pops
const OP_JT: i64 = 60;           // pops
const OP_JF_KEEP: i64 = 61;      // if falsy keep & jump else pop
const OP_JT_KEEP: i64 = 62;      // if truthy keep & jump else pop
const OP_REDUCE: i64 = 63;       // plan index, replaces the back edge
const OP_SCAN: i64 = 64;         // loop test, comparison operand or scan kind, body, exit
const SCAN_TRUTHY: i64 = -1;
const SCAN_FILL: i64 = -2;
const OP_GET_ITER: i64 = 65;     // iterable -> iter next
const OP_ITER_STEP: i64 = 66;    // target: iter next -> iter next value | jump when done
const OP_FOR_IN: i64 = 67;       // obj -> enum
const OP_FOR_IN_NEXT: i64 = 68;  // target: enum -> enum key | jump when done
const OP_PUSH_ENV: i64 = 69;     // n
const OP_POP_ENV: i64 = 70;
const OP_DROP_ENV: i64 = 71;     // pop a block's variables for good
const OP_TO_STRING: i64 = 72;
const OP_NOT: i64 = 73;

// Secondary hot jump table (74..109).
const OP_DUP2: i64 = 74;
const OP_SWAP: i64 = 75;
const OP_ROT3: i64 = 76;        // a b c -> c a b
const OP_GET_VAR_CHK: i64 = 77; // hops slot atom
const OP_SET_GLOBAL: i64 = 78;  // atom, 1 initializes a lexical binding, 2 declares a function
const OP_COPY_ENV: i64 = 79;
const OP_SHL: i64 = 80;
const OP_SAR: i64 = 81;
const OP_SHR: i64 = 82;
const OP_BAND: i64 = 83;
const OP_BOR: i64 = 84;
const OP_BXOR: i64 = 85;
const OP_EQ: i64 = 86;
const OP_NE: i64 = 87;
const OP_NEG: i64 = 88;
const OP_TO_NUMERIC: i64 = 89;
const OP_PLUS: i64 = 90;
const OP_TYPEOF: i64 = 91;
const OP_INC: i64 = 92;
const OP_DEC: i64 = 93;
const OP_NEW: i64 = 94;          // argc: fn args...
const OP_RETURN_RET: i64 = 95;
const OP_COMPLETION: i64 = 96;   // replace the script result below statement temporaries
const OP_THROW: i64 = 97;
const OP_TRY_PUSH: i64 = 98;     // target
const OP_CATCH_PUSH: i64 = 99;
const OP_TRY_POP: i64 = 100;
const OP_ITER_CLOSE: i64 = 101;  // iter next -> (pops both, calls return)
const OP_LOOP_CATCH: i64 = 102;  // start: handles what a for-of loop's body, from start to here, throws
const OP_REDUCE_RESULT: i64 = 103;
const OP_SCAN_RESULT: i64 = 104;
const OP_ARG: i64 = 105;         // i
const OP_GEN_START: i64 = 106;
const OP_YIELD: i64 = 107;
const OP_AWAIT: i64 = 108;
const OP_AWAIT_PROMISE: i64 = 109;

// Cold opcodes (>= OP_COLD_BASE), handled in exec_cold_op.
const OP_COLD_BASE: i64 = 110;
const OP_GET_PROP_KEEP: i64 = 110; // atom: obj -> obj val
const OP_ROT4: i64 = 111;        // a b c d -> d a b c
const OP_ROT5: i64 = 112;        // a b c d e -> e a b c d
const OP_DUP3: i64 = 113;
const OP_PICK: i64 = 114;        // n: push copy of stack[sp-1-n]
const OP_INIT_THIS: i64 = 115;    // hops slot: like SET_VAR but errors if already init
const OP_TYPEOF_GLOBAL: i64 = 116; // atom
const OP_DECL_GVAR: i64 = 117;   // atom
const OP_DECL_GLEX: i64 = 118;   // atom * 2 + is a const (pops value)
const OP_DEL_VAR: i64 = 119;
const OP_THIS_GLOBAL: i64 = 120;
const OP_GET_ELEM_KEEP: i64 = 121; // obj key -> obj val
const OP_DEL_PROP: i64 = 122;    // atom
const OP_DEL_ELEM: i64 = 123;
const OP_DEFINE_ELEM: i64 = 124;  // obj key val -> obj
const OP_DEFINE_ACCESSOR: i64 = 125; // kind(1 get,2 set) enumerable: obj key fn -> obj
const OP_SPREAD_OBJ: i64 = 126;   // obj src -> obj
const OP_ARRAY_HOLE: i64 = 127;
const OP_ARRAY_SPREAD: i64 = 128;
const OP_REGEX: i64 = 129;        // src atom, flags atom
const OP_TEMPLATE_OBJ: i64 = 130; // site identified by this instruction's address
const OP_EXP: i64 = 131;
const OP_INSTANCEOF: i64 = 132;
const OP_IN: i64 = 133;
const OP_TO_OBJECT: i64 = 134;
const OP_BNOT: i64 = 135;
const OP_TO_KEY: i64 = 136;
const OP_JNN_KEEP: i64 = 137;     // if not nullish keep & jump else pop
const OP_JNULLISH: i64 = 138;     // extra target: if top nullish pop extra+1, push undef, jump
const OP_CALL_SPREAD: i64 = 139;  // fn this arr
const OP_NEW_SPREAD: i64 = 140;   // fn arr
const OP_SUPER_CALL: i64 = 141;   // argc: fnself newtarget args...
const OP_SUPER_CALL_SPREAD: i64 = 142;
const OP_DEFAULT_SUPER: i64 = 143; // derived default ctor: super(...arguments), init fields
const OP_SAVE_COMPLETION: i64 = 144; // save the result while running finally
const OP_SET_RET: i64 = 145;      // pops into frame retval
const OP_RETHROW: i64 = 146; // propagate a saved exception through cleanup
const OP_GET_ASYNC_ITER: i64 = 147;
const OP_ASYNC_ITER_STEP: i64 = 148;
const OP_ITER_VALUE: i64 = 149;   // iter next -> iter next value (undefined when done)
const OP_ITER_REST: i64 = 150;    // iter next -> iter next array
const OP_CLOSE_THROW: i64 = 151; // iter next error -> closes the iterator and throws the error
const OP_ASYNC_CLOSE: i64 = 152; // iter next -> what the iterator's return() gave
const OP_COPY_REST: i64 = 153;    // n: src k1..kn -> obj
const OP_REST_ARGS: i64 = 154;   // i
const OP_CHECK_OBJ: i64 = 155;    // throw TypeError if top not object (destructuring)
const OP_WITH_HAS: i64 = 156;   // atom; obj -> whether a with statement over obj finds the name there
const OP_HAS_PRIVATE: i64 = 157;
const OP_CLASS: i64 = 158;       // ctor_tmpl has_super name_atom: [super] -> ctor proto
const OP_CLASS_METHOD: i64 = 159; // kind static: ctor proto key fn -> ctor proto
const OP_CLASS_FIELD: i64 = 160;  // static: ctor proto key fn|undef -> ctor proto
const OP_CLASS_STATIC_BLOCK: i64 = 161; // ctor proto fn -> ctor proto
const OP_INIT_FIELDS: i64 = 162;  // fn this -> (pops)
const OP_GET_SUPER: i64 = 163;    // home this key -> val
const OP_SET_SUPER: i64 = 164;    // home this key val -> val
const OP_THROW_CONST: i64 = 165;  // atom
const OP_THROW_TDZ: i64 = 166;    // atom: ReferenceError, its binding has no value yet
const OP_DEBUGGER: i64 = 167;
const OP_SET_FN_NAME: i64 = 168;  // fn key -> fn key  (sets name if anonymous)
const OP_SET_HOME_OBJ: i64 = 169;   // obj fn -> obj fn (home = obj)
const OP_SET_HOME_OBJ_K: i64 = 170; // obj key fn -> obj key fn
const OP_SET_PROTO_LIT: i64 = 171;  // obj proto -> obj
const OP_DELEGATE_YIELD: i64 = 172; // (internal) unused
const OP_TYPEOF_VAR_DONE: i64 = 173;
const OP_CHECK_TDZ_THIS: i64 = 174;
const OP_PROLOGUE_DONE: i64 = 175;
const OP_SET_HOME: i64 = 176;     // obj fn -> obj fn (sets fn home object)
const OP_NEW_TARGET_CHECK: i64 = 177;
const OP_PRIVATE_NAME: i64 = 178; // spelling kind -> hidden symbol
const OP_DIRECT_EVAL: i64 = 179;  // argc site: fn this args... -> val
const OP_USING_ADD: i64 = 180;    // is_async: val arr -> val
const OP_DISPOSE_SYNC: i64 = 181; // has_err: [err,] arr ->
const OP_DISPOSE_START: i64 = 182; // has_err: [err,] arr -> err flag arr
const OP_DISPOSE_POP: i64 = 183;  // jdone: ... arr -> ... arr val method kind
const OP_DISPOSE_CALL: i64 = 184; // val method kind -> res need_await
const OP_DISPOSE_SUPPRESS: i64 = 185; // err flag arr new_err -> err flag arr
const OP_DISPOSE_FINISH: i64 = 186; // err flag arr ->
const OP_BREAK: i64 = 187; // patched breakpoint placeholder
// Sloppy functions share their simple parameters with the arguments object.
// See arg_uses. Only functions that could tell have these.
const OP_ARG_MAP: i64 = 188;  // args slot, slot to keep it in, mask of the shared elements
const OP_ARG_LOAD: i64 = 189; // hops slot index: replace the parameter's value with the element
const OP_ARG_SYNC: i64 = 190; // hops slot index: copy the value to the element, keep it

// Binding kinds.
const BK_VAR: i64 = 0;
const BK_LET: i64 = 1;
const BK_CONST: i64 = 2;
const BK_PARAM: i64 = 3;
const BK_FUNC: i64 = 4;
const BK_CLASS: i64 = 5;
const BK_PSEUDO: i64 = 6;
const BK_CATCH: i64 = 7;
const BK_IMPORT: i64 = 8; // the slot holds a module namespace

// What a declaration means for later ones of the same name.
const BS_HARD: u8 = 0;
const BS_ARGS: u8 = 1;   // the arguments object: a declaration of the program comes before it
const BS_SELF: u8 = 2;   // a function expression's own name, which is in a scope outside
const BS_ANNEX: u8 = 3;  // for a function in a block, only if nothing else has the name
const BS_CATCH: u8 = 4;  // `catch (e)`: a var in the handler can have the name too
// Whether a lexical binding has its value yet, where the compiler is now.
const TDZ_DONE: u8 = 0;
const TDZ_BEFORE: u8 = 1; // no. Closures compiled here may still run after its declaration
const TDZ_MAYBE: u8 = 2;  // depends on the way here: a later case of a switch
const TDZ_NEVER: u8 = 3;  // the names of a for-of statement, while its iterable is evaluated
struct Binding { resource: bool = false, name: i64, slot: i64, kind: i64, scope: i64, imported: i64 = -1, next_bind: i64 = -1, plain: bool = false, soft: u8 = BS_HARD, tdz: u8 = TDZ_DONE,
    arg: i32 = -1,          // its element in the arguments object, when they are shared
    hidden: bool = false }  // declared in a function's body, while its parameters are compiled
struct Scope {
    parent: i64,
    is_fn: bool,
    materialized: bool,
    first: i64,       // first binding index
    nbind: i64,
    nslots: i64,
    fctx: i64,        // owning function context index
    arrow: bool = false,
    script: bool = false,
    over: bool = false, // the object of a with statement, in slot 0
    slot_host: i64 = -1, // materialized ancestor hosting flattened slots
    flat_ok: bool = false, // subtree has no closures, classes, or with
    disp_slot: i64 = -1,
    disp_async: bool = false,
    disp_err: i64 = -1,
    pc_start: i32 = 0,
    pc_end: i32 = -1,
    first_bind: i64 = -1,
    last_bind: i64 = -1,
    next_fscope: i64 = -1,
    debug_start: i32 = -1,
    debug_count: i32 = 0,
    debug_catch: bool = false,
    debug_idx: i32 = -1,
    body_binds: i32 = 0,     // bindings before this one are parameters
    arg_slot: i32 = -1,      // keeps the arguments object for parameters shared with it
    arg_load: bool = false,  // something can change its elements
    tdz_at: i32 = -1,        // code that marks the lexical bindings as not there yet
    tdz_used: bool = false,  // something looks at the marks
}
struct Target {
    label: i64,       // atom or -1
    kind: i64,        // 0 loop, 1 switch, 2 block(label only), 3 try-finally, 4 env, 5 iter(for-of), 6 for-in enum, 7 stack item
    brk: i64,         // patch list head for break
    cont: i64,        // patch list head for continue (or continue target)
    cont_pc: i64,     // continue target pc, -1 if forward patch
    fin_node: i64,    // finally block node for kind 3
    is_loop: bool,
    scope: i64 = -1,  // the scope it was pushed in
}
struct FnCtx {
    fi: i64,
    code_mark: i64,
    scope: i64,
    targets_mark: i64,
    tmpl: i64,
    flags: i64,
    class_fields: bool = false,
    inner: i64 = 0,       // functions compiled before this one
    first_scope: i64 = -1,
    last_scope: i64 = -1,
}

root struct Cs {
    result_depth: i64 = -1, // which function context is compiling the script body
    has_template_site: bool = false,
    has_resources: bool = false,
    hidden: Target[>..] = [],
    jstack: i64[>..] = [],
    scopes: Scope[>..] = [],
    binds: Binding[>..] = [],
    bind_map: dictionary<u64, i64> = dictionary<u64, i64> {},  // (scope, name) -> binding
    targets: Target[>..] = [],
    patches: i64[>..] = [],  // linked patch lists: value = code pos, chain stored in buffer
    code: i64[>..] = [],
    relocatable: bool = false,
    refs: i64[>..] = [],
    fctx: FnCtx[>..] = [],
    nfns: i64 = 0,           // functions compiled so far
    cur_scope: i64 = -1,
    chain_lists: i64[>..] = [],
    names: i64[>..] = [],
    err: bool = false,
    err_msg: u8[>..] = [],
    global_code: bool = true,
    fin_stack: i64[>..] = [],
    withs: i64 = 0,          // with statements around
    trusted: bool = false,   // the engine's own scripts don't read names too early
    tdz_const: i64 = -1,
    let_atom: i64 = -1,
    catch_scope: i64 = -1,   // the parameter's scope, for the handler that is next
    once: bool = false, // left out a name that this world has already
    lex_scope: i64 = -1,     // the global lexical names of the script
    with_jumps: i64[>..] = [],
    base: i64 = 0,
    mark_pc: i64[>..] = [],  // places in code, and where they come from
    mark_pos: i64[>..] = [],
    block_names: dictionary<i64, i64> = dictionary<i64, i64> {},
    block_list: i64[>..] = [],
    num_consts: dictionary<u64, i32> = dictionary<u64, i32> {},
}

fn cs_error(c: Cs&, msg: const u8[:]) {
    if !c.err { c.err = true; c.err_msg.clear(); c.err_msg.append(msg); }
}

fn fn_start(c: const Cs&) -> i64 { return c.fctx[c.fctx.len - 1].code_mark; }
fn here(c: const Cs&) -> i64 { return c.code.len - fn_start(c); }
// What is emitted next is from a place in the source.
fn mark_at(c: Cs&, pos: i64) {
    let n = c.mark_pc.len;
    if n > 0 && c.mark_pc[n - 1] == c.code.len { c.mark_pos[n - 1] = pos; return; }
    c.mark_pc.push(c.code.len);
    c.mark_pos.push(pos);
}
// An opcode or small operand occupies a single word. Each block of 256
// words can also address up to 256 signed operands in wide_code. Keeping
// the two streams separate leaves jump offsets and source positions intact.
const CODE_WIDE: i64 = 65280;
fn code_push(es: Es&, v: i64) {
    if (es.code.len & 255) == 0 { es.wide_base.push(es.wide_code.len as i32); }
    if v >= 0 && v < CODE_WIDE { es.code.push(v as! u16); return; }
    let off = es.wide_code.len - es.wide_base[es.code.len >> 8];
    es.code.push((CODE_WIDE + off) as! u16);
    es.wide_code.push(v as i32);
}
recursive fn code_wide(es: const Es&, pc: i64, v: i64) -> i64 {
    return es.wide_code[es.wide_base[pc >> 8] + (v & 255)];
}
fn code_operand(es: const Es&, pc: i64) -> i64 {
    let v = es.code[pc] as i64;
    if v < CODE_WIDE { return v; }
    return code_wide(es, pc, v);
}
// A function's code, from mark on, is done: move it and its places to es.
fn code_done(c: Cs&, es: Es&, mark: i64, marks: i64) -> i64 {
    let start = es.code.len;
    let count = c.code.len - mark;
    if count > 0 {
        let end_pc = start + count;
        es.code.resize(end_pc, 0);
        var pos = start;
        for i in mark..c.code.len {
            if (pos & 255) == 0 { es.wide_base.push(es.wide_code.len as i32); }
            let v = c.code[i];
            if v >= 0 && v < CODE_WIDE {
                es.code[pos] = v as! u16;
            } else {
                let off = es.wide_code.len - es.wide_base[pos >> 8];
                es.code[pos] = (CODE_WIDE + off) as! u16;
                es.wide_code.push(v as i32);
            }
            pos += 1;
        }
    }
    // Nested functions finish first. Publish only this function's operands,
    // in the same order as the now permanent instruction stream.
    var first = c.refs.len;
    while first > 0 && c.refs[first - 1] >= mark { first -= 1; }
    for i in first..c.refs.len { es.script_refs.push((start + c.refs[i] - mark) as i32); }
    c.refs.resize(first, 0);
    c.code.resize(mark, 0);
    let mcount = c.mark_pc.len - marks;
    if es.quiet_tmpls != 0 && mcount > 0 {
        let m0 = es.mark_pc.len;
        es.mark_pc.resize(m0 + mcount, 0);
        es.mark_pos.resize(m0 + mcount, 0);
        let pc_delta = start - mark;
        let base = c.base;
        for j in mcount {
            es.mark_pc[m0 + j] = c.mark_pc[marks + j] + pc_delta;
            es.mark_pos[m0 + j] = base + c.mark_pos[marks + j];
        }
    }
    c.mark_pc.resize(marks, 0);
    c.mark_pos.resize(marks, 0);
    return start;
}
fn emit(c: Cs&, op: i64) { c.code.push(op); }
fn emit1(c: Cs&, op: i64, a: i64) {
    if c.relocatable && (op == OP_CONST || op == OP_CLOSURE || op == OP_REDUCE || op == OP_REDUCE_RESULT) { c.refs.push(c.code.len + 1); }
    c.code.push(op); c.code.push(a);
    if op == OP_PUSH_ENV && c.cur_scope >= 0 && c.fctx.len > 0 && c.scopes[c.cur_scope].materialized {
        c.scopes[c.cur_scope].pc_start = here(c) as i32;
    }
}
fn emit2(c: Cs&, op: i64, a: i64, b: i64) { c.code.push(op); c.code.push(a); c.code.push(b); }
fn emit3(c: Cs&, op: i64, a: i64, b: i64, d: i64) {
    if c.relocatable && op == OP_CLASS { c.refs.push(c.code.len + 1); }
    c.code.push(op); c.code.push(a); c.code.push(b); c.code.push(d);
}
// Emit jump with placeholder; returns absolute code index of operand.
fn emit_jump(c: Cs&, op: i64) -> i64 { c.code.push(op); c.code.push(-1); return c.code.len - 1; }
fn emit_jnullish(c: Cs&, extra: i64) -> i64 { c.code.push(OP_JNULLISH); c.code.push(extra); c.code.push(-1); return c.code.len - 1; }
fn patch(c: Cs&, at: i64) { c.code[at] = here(c); }
fn patch_to(c: Cs&, at: i64, target: i64) { c.code[at] = target; }

// Patch lists stored in c.patches as (pos, next) pairs; head index or -1.
fn plist_add(c: Cs&, head: i64, pos: i64) -> i64 {
    let id = c.patches.len;
    c.patches.push(pos);
    c.patches.push(head);
    return id;
}
fn plist_patch(c: Cs&, head: i64, target: i64) {
    var h = head;
    while h >= 0 {
        c.code[c.patches[h]] = target;
        h = c.patches[h + 1];
    }
}

fn const_big(es: Es&, text: i64) -> i64 {
    let b = big_parse(es, text);
    let id = es.consts.len;
    es.consts.push(val_pack(v_big(b)));
    return id;
}
fn const_num(c: Cs&, es: Es&, n: f64) -> i64 {
    let bits: u64 = if n != n { 0x7FF8000000000000 } else { f64_bits(n) };
    let hit = c.num_consts.get(bits);
    if hit { return hit; }
    let id = es.consts.len;
    es.consts.push(bits);
    c.num_consts.insert(bits, id as i32);
    return id;
}

// ---------------------------------------------------------------------------
// Scopes

fn push_scope(c: Cs&, is_fn: bool, materialized: bool) -> i64 {
    let id = c.scopes.len;
    let fi = c.fctx.len - 1;
    let p0 = if fi >= 0 { here(c) as i32 } else { 0 };
    c.scopes.push(Scope { parent: c.cur_scope, is_fn: is_fn, materialized: materialized, first: c.binds.len, nbind: 0, nslots: 0, fctx: fi, pc_start: p0, pc_end: -1 });
    if fi >= 0 {
        let prev = c.fctx[fi].last_scope;
        if prev >= 0 { c.scopes[prev].next_fscope = id; } else { c.fctx[fi].first_scope = id; }
        c.fctx[fi].last_scope = id;
    }
    c.cur_scope = id;
    return id;
}
fn add_bind(c: Cs&, s: i64, b: Binding) -> i64 {
    let id = c.binds.len;
    c.binds.push(b);
    let prev = c.scopes[s].last_bind;
    if prev >= 0 { c.binds[prev].next_bind = id; } else { c.scopes[s].first_bind = id; }
    c.scopes[s].debug_start = -1;
    c.scopes[s].last_bind = id;
    c.scopes[s].nbind += 1;
    return id;
}
fn pop_scope(c: Cs&) {
    if c.cur_scope >= 0 && c.fctx.len > 0 { c.scopes[c.cur_scope].pc_end = here(c) as i32; }
    c.cur_scope = c.scopes[c.cur_scope].parent;
}
// Every nested function sees the same binding descriptors for a given
// enclosing scope. Only the environment hops vary. A later declaration
// starts a new snapshot without changing any already compiled function.
fn debug_bindings(c: Cs&, es: Es&, si: i64) -> i32, i32, bool {
    let sc = c.scopes[si];
    if sc.debug_start >= 0 { return sc.debug_start, sc.debug_count, sc.debug_catch; }
    let start = es.debug_binds.len;
    var has_catch = false;
    var bi = sc.first_bind;
    while bi >= 0 {
        let b = c.binds[bi];
        bi = b.next_bind;
        if b.kind == BK_PSEUDO && b.name != A_THIS_PSEUDO { continue; }
        if b.kind == BK_CATCH { has_catch = true; }
        es.debug_binds.push(DebugBind { name: b.name as i32, slot: b.slot as i32, kind: b.kind as i32, imported: b.imported as i32 });
    }
    let count = es.debug_binds.len - start;
    c.scopes[si].debug_start = start as i32;
    c.scopes[si].debug_count = count as i32;
    c.scopes[si].debug_catch = has_catch;
    return start as i32, count as i32, has_catch;
}
fn record_debug_scopes(c: Cs&, es: Es&, tmpl: i64, fn_scope: i64) {
    if es.loading_prelude || fn_scope < 0 { return; }
    let s0 = es.debug_scopes.len;
    let my_fctx = c.scopes[fn_scope].fctx;
    var si = if my_fctx >= 0 { c.fctx[my_fctx].first_scope } else { -1 };
    while si >= 0 {
        let sc = c.scopes[si];
        let next_si = sc.next_fscope;
        if si < fn_scope || (si != fn_scope && sc.is_fn) { si = next_si; continue; }
        let b0, bn, has_catch = debug_bindings(c, es, si);
        let kind = if si == fn_scope { if sc.script { 4 } else { 0 } } else if sc.over { 3 } else if has_catch { 2 } else { 1 };
        var par: i64 = -1;
        if sc.parent >= fn_scope { par = c.scopes[sc.parent].debug_idx as i64; }
        let idx = es.debug_scopes.len;
        c.scopes[si].debug_idx = idx as i32;
        let pe = if sc.pc_end < 0 { here(c) as i32 } else { sc.pc_end };
        es.debug_scopes.push(DebugScope { tmpl: tmpl as i32, parent: par as i32, kind: kind as i32, pc_start: sc.pc_start, pc_end: pe, b0: b0, bn: bn, hops: 0, materialized: sc.materialized });
        si = next_si;
    }
    var rst = if my_fctx >= 0 { c.fctx[my_fctx].first_scope } else { -1 };
    while rst >= 0 {
        let next_rst = c.scopes[rst].next_fscope;
        if rst >= fn_scope && (rst == fn_scope || !c.scopes[rst].is_fn) { c.scopes[rst].debug_idx = -1; }
        rst = next_rst;
    }
    // Capture enclosing function/block scopes as closure scopes above fn_scope.
    // hops counts materialized envs above the function's captured outer env.
    var up = c.scopes[fn_scope].parent;
    var hops: i64 = 0;
    while up >= 0 && !c.scopes[up].script {
        let b0, bn, _catch = debug_bindings(c, es, up);
        if bn > 0 || c.scopes[up].over {
            let k = if c.scopes[up].over { 3 } else { 5 };
            es.debug_scopes.push(DebugScope { tmpl: tmpl as i32, parent: -1, kind: k as i32, pc_start: 0, pc_end: 0x7fffffff, b0: b0, bn: bn, hops: hops as i32, materialized: c.scopes[up].materialized });
        }
        if c.scopes[up].materialized { hops += 1; }
        up = c.scopes[up].parent;
    }
    let sn = es.debug_scopes.len - s0;
    if sn > 0 { es.debug_tmpl_scopes.insert(tmpl, (s0 << 20) | sn); }
}

// Find binding in a single scope.
fn scope_find(c: const Cs&, s: i64, name: i64) -> i64 {
    let nb = c.scopes[s].nbind;
    if nb == 0 { return -1; }
    if nb <= 12 {
        var bi = c.scopes[s].first_bind;
        while bi >= 0 {
            if c.binds[bi].name == name { return bi; }
            bi = c.binds[bi].next_bind;
        }
        return -1;
    }
    let hit = c.bind_map.get(pkey(s, name));
    if hit { return hit; }
    return -1;
}
fn bind_map_note(c: Cs&, s: i64, name: i64, id: i64) {
    let nb = c.scopes[s].nbind;
    if nb <= 12 { return; }
    if nb == 13 {
        var bi = c.scopes[s].first_bind;
        while bi >= 0 {
            c.bind_map.insert(pkey(s, c.binds[bi].name), bi);
            bi = c.binds[bi].next_bind;
        }
        return;
    }
    c.bind_map.insert(pkey(s, name), id);
}
fn declare(c: Cs&, s: i64, name: i64, kind: i64) -> i64 {
    let ex = scope_find(c, s, name);
    if ex >= 0 {
        if c.binds[ex].resource { cs_error(c, "Identifier has already been declared"); }
        if c.binds[ex].soft == BS_SELF && kind != BK_PSEUDO {
            // The program's own binding hides it.
            let host = if c.scopes[s].slot_host >= 0 { c.scopes[s].slot_host } else { s };
            c.binds[ex].slot = c.scopes[host].nslots;
            c.scopes[host].nslots += 1;
            c.binds[ex].kind = kind;
            c.binds[ex].soft = BS_HARD;
            c.scopes[s].debug_start = -1;
            return ex;
        }
        if kind == BK_VAR || kind == BK_FUNC || kind == BK_PARAM { c.binds[ex].soft = BS_HARD; }
        if kind == BK_FUNC && c.binds[ex].kind != BK_PSEUDO && c.binds[ex].kind != BK_FUNC {
            c.binds[ex].kind = BK_FUNC;
            c.scopes[s].debug_start = -1;
        }
        return ex;
    }
    let host = if c.scopes[s].slot_host >= 0 { c.scopes[s].slot_host } else { s };
    let slot = c.scopes[host].nslots;
    c.scopes[host].nslots += 1;
    let id = add_bind(c, s, Binding { name: name, slot: slot, kind: kind, scope: s });
    bind_map_note(c, s, name, id);
    return id;
}
fn already(c: Cs&, es: const Es&, name: i64) {
    if c.err { return; }
    var b: u8[>..] = [];
    b.append("Identifier '");
    str_utf8(es, name, b);
    b.append("' has already been declared");
    cs_error(c, b[..]);
}
fn strict_here(c: const Cs&, es: const Es&) -> bool {
    return c.fctx.len > 0 && (es.tmpls[c.fctx[c.fctx.len - 1].tmpl].flags & TF_STRICT) != 0;
}
// A name that strict code can't bind.
fn check_name(c: Cs&, es: const Es&, name: i64) {
    if (name == A_ARGUMENTS || name == A_EVAL) && strict_here(c, es) { cs_error(c, "Unexpected eval or arguments in strict mode"); }
}
// Declare a let, const or class. Nothing else in the scope can have its name.
fn declare_lexical(c: Cs&, es: const Es&, s: i64, name: i64, kind: i64) {
    check_name(c, es, name);
    if name == c.let_atom { cs_error(c, "let is disallowed as a lexically bound name"); }
    let ex = scope_find(c, s, name);
    if ex >= 0 {
        let soft = c.binds[ex].soft;
        if soft == BS_HARD || soft == BS_CATCH { already(c, es, name); return; }
        c.binds[ex].soft = BS_SELF; // a slot of its own
    }
    let b = declare(c, s, name, kind);
    c.binds[b].tdz = TDZ_BEFORE;
}
// Declare a function in a block or function. In a block of sloppy code two
// ordinary functions can have the same name.
fn declare_function(c: Cs&, es: const Es&, s: i64, name: i64, flags: i64) {
    let ex = scope_find(c, s, name);
    if ex >= 0 {
        let k = c.binds[ex].kind;
        if k == BK_LET || k == BK_CONST || k == BK_CLASS || k == BK_IMPORT { already(c, es, name); return; }
        if !c.scopes[s].is_fn && c.binds[ex].soft != BS_ANNEX {
            if (flags & (FN_ASYNC | FN_GEN)) != 0 || strict_here(c, es) || !c.binds[ex].plain { already(c, es, name); return; }
        }
    }
    let b = declare(c, s, name, BK_FUNC);
    c.binds[b].plain = (flags & (FN_ASYNC | FN_GEN)) == 0;
}
// A var belongs to the function, but can't pass a lexical binding of its name
// on the way there.
recursive fn check_var(c: Cs&, p: const Ps&, es: const Es&, id: i64) {
    if id < 0 { return; }
    let n = p.nodes[id];
    match n.k {
        N_IDENT => {
            check_name(c, es, n.a);
            var s = c.cur_scope;
            while s >= 0 && !c.scopes[s].is_fn {
                let b = scope_find(c, s, n.a);
                if b >= 0 && c.binds[b].soft != BS_CATCH { already(c, es, n.a); return; }
                s = c.scopes[s].parent;
            }
        },
        N_ASSIGN_PAT, N_REST => { check_var(c, p, es, n.a); },
        N_ARRAY_PAT => { for i in n.b { check_var(c, p, es, p.lists[n.a + i]); } },
        N_OBJ_PAT => { for i in n.b { check_var(c, p, es, p.nodes[p.lists[n.a + i]].b); } },
        _ => {},
    }
}
// Reads of a binding of this scope can come before its declaration has run.
// Reserve the code that marks them; tdz_end turns it on when there are any.
fn tdz_begin(c: Cs&, es: Es&, s: i64) {
    if c.trusted || !c.scopes[s].materialized || c.scopes[s].flat_ok { return; }
    var b = c.scopes[s].first_bind;
    while b >= 0 {
        if c.binds[b].tdz == TDZ_BEFORE {
            if c.tdz_const < 0 { c.tdz_const = es.consts.len; es.consts.push(PV_TDZ); }
            if c.scopes[s].tdz_at < 0 { let at = emit_jump(c, OP_JMP); c.scopes[s].tdz_at = at as i32; }
            emit1(c, OP_CONST, c.tdz_const);
            emit1(c, OP_SET_LOCAL_POP, c.binds[b].slot);
        }
        b = c.binds[b].next_bind;
    }
    if c.scopes[s].tdz_at >= 0 { patch(c, c.scopes[s].tdz_at as i64); }
}
fn tdz_end(c: Cs&, s: i64) {
    let at = c.scopes[s].tdz_at as i64;
    if at >= 0 && c.scopes[s].tdz_used { c.code[at] = at + 1 - fn_start(c); }
}
// What a use of binding `b` has to do here: TDZ_DONE nothing, TDZ_BEFORE throw,
// TDZ_MAYBE look at the mark.
fn tdz_here(c: Cs&, b: i64) -> u8 {
    let t = c.binds[b].tdz;
    if t == TDZ_DONE || c.trusted { return TDZ_DONE; }
    if t == TDZ_NEVER { return TDZ_BEFORE; }
    let s = c.binds[b].scope;
    if t == TDZ_BEFORE && c.scopes[s].fctx == c.scopes[c.cur_scope].fctx { return t; }
    if c.scopes[s].tdz_at < 0 { return TDZ_DONE; }
    c.scopes[s].tdz_used = true;
    return TDZ_MAYBE;
}
// Default values of parameters don't see the names that the body declares.
fn hide_body(c: Cs&, s: i64, first: i64, on: bool) {
    var b = c.scopes[s].first_bind;
    while b >= 0 {
        c.binds[b].hidden = on && b >= first;
        b = c.binds[b].next_bind;
    }
}
fn tdz_params_done(c: Cs&, s: i64) {
    var b = c.scopes[s].first_bind;
    while b >= 0 { if c.binds[b].kind == BK_PARAM { c.binds[b].tdz = TDZ_DONE; } b = c.binds[b].next_bind; }
}
fn tdz_set(c: Cs&, s: i64, from: u8, to: u8) {
    var b = c.scopes[s].first_bind;
    while b >= 0 {
        if c.binds[b].tdz == from && !c.binds[b].resource && (c.binds[b].kind == BK_LET || c.binds[b].kind == BK_CONST || c.binds[b].kind == BK_CLASS) { c.binds[b].tdz = to; }
        b = c.binds[b].next_bind;
    }
}
// Nearest materialized enclosing scope that owns no closures and can host
// flattened lexical bindings without extending their lifetime.
fn flat_host(c: const Cs&) -> i64 {
    var s = c.cur_scope;
    while s >= 0 {
        if c.scopes[s].materialized {
            if c.scopes[s].flat_ok { return s; }
            return -1;
        }
        s = c.scopes[s].parent;
    }
    return -1;
}
fn emit_get_var(c: Cs&, hops: i64, slot: i64) {
    if hops == 0 { emit1(c, OP_GET_LOCAL, slot); }
    else { emit2(c, OP_GET_VAR, hops, slot); }
}
fn emit_set_var(c: Cs&, hops: i64, slot: i64) {
    if hops == 0 { emit1(c, OP_SET_LOCAL, slot); }
    else { emit2(c, OP_SET_VAR, hops, slot); }
}
recursive fn node_captures(p: const Ps&, id: i64) -> bool {
    if id < 0 { return false; }
    let n = p.nodes[id];
    match n.k {
        N_NUM, N_STR, N_REGEX, N_THIS, N_SUPER, N_NEW_TARGET, N_NULL, N_TRUE, N_FALSE,
        N_UNDEF_LIT, N_IMPORT_META, N_EMPTY, N_DEBUGGER, N_BREAK, N_CONTINUE => { return false; },
        N_IDENT => { return n.a == A_EVAL; }, // the text can make functions
        N_FUNC, N_FUNC_DECL, N_CLASS, N_CLASS_DECL, N_WITH, N_AWAIT, N_YIELD => { return true; },
        N_TEMPLATE => {
            for i in n.d { if node_captures(p, p.lists[n.c + i]) { return true; } }
            return false;
        },
        N_TAGGED, N_WHILE, N_DO, N_INDEX, N_ASSIGN_PAT, N_DECL => {
            return node_captures(p, n.a) || node_captures(p, n.b);
        },
        N_ARRAY, N_ARRAY_PAT, N_SEQ, N_OBJECT, N_OBJ_PAT, N_BLOCK => {
            for i in n.b { if node_captures(p, p.lists[n.a + i]) { return true; } }
            return false;
        },
        N_PROP => {
            return node_captures(p, n.a) || node_captures(p, n.b) ||
                (n.c == PK_SHORTHAND_INIT && node_captures(p, n.d));
        },
        N_CALL, N_NEW => {
            if node_captures(p, n.a) { return true; }
            for i in n.c { if node_captures(p, p.lists[n.b + i]) { return true; } }
            return false;
        },
        N_VAR => {
            for i in n.c { if node_captures(p, p.lists[n.b + i]) { return true; } }
            return false;
        },
        N_SWITCH, N_CASE => {
            if node_captures(p, n.a) { return true; }
            for i in n.c { if node_captures(p, p.lists[n.b + i]) { return true; } }
            return false;
        },
        N_UNARY, N_UPDATE, N_LABELED => { return node_captures(p, n.b); },
        N_BINARY, N_LOGICAL, N_ASSIGN => { return node_captures(p, n.b) || node_captures(p, n.c); },
        N_DOT, N_CHAIN, N_PAREN, N_SPREAD, N_REST, N_RETURN, N_THROW, N_EXPR => {
            return node_captures(p, n.a);
        },
        N_IF, N_COND, N_FOR_IN, N_FOR_OF => {
            return node_captures(p, n.a) || node_captures(p, n.b) || node_captures(p, n.c);
        },
        N_FOR, N_TRY => {
            return node_captures(p, n.a) || node_captures(p, n.b) || node_captures(p, n.c) || node_captures(p, n.d);
        },
        _ => { return true; },
    }
}
fn fn_captures(p: const Ps&, fi: i64) -> bool {
    let fr = p.funcs[fi];
    for i in fr.nparams { if node_captures(p, p.lists[fr.params + i]) { return true; } }
    if fr.expr >= 0 { return node_captures(p, fr.expr); }
    for i in fr.nbody { if node_captures(p, p.lists[fr.body + i]) { return true; } }
    return false;
}
// Nearest function scope (including arrows) from s.
fn fn_scope(c: const Cs&, s: i64) -> i64 {
    var x = s;
    while x >= 0 && !c.scopes[x].is_fn { x = c.scopes[x].parent; }
    return x;
}
// Resolve: returns hops, slot, binding (binding -1 => global).
fn resolve(c: const Cs&, name: i64) -> i64, i64, i64 {
    var s = c.cur_scope;
    var hops = 0;
    while s >= 0 {
        let b = scope_find(c, s, name);
        if b >= 0 && !c.binds[b].hidden {
            if c.scopes[s].script { return 0, 0, -1; }
            return hops, c.binds[b].slot, b;
        }
        if c.scopes[s].materialized { hops += 1; }
        s = c.scopes[s].parent;
    }
    return 0, 0, -1;
}

fn name_blocks(c: const Cs&, name: i64) -> i64 {
    let hit = c.block_names.get(name);
    if hit { return hit; }
    return 0;
}
// Lexical names of the blocks around the one that collect_vars is in. A
// function in a block has no second binding when one of them has its name,
// unless that is a function too: Chromium allows it.
fn blocks_annex(c: const Cs&, name: i64) -> bool {
    return name_blocks(c, name) > 0;
}
fn enter_name(c: Cs&, name: i64) {
    if name < 0 { return; }
    c.block_list.push(name);
    c.block_names.insert(name, name_blocks(c, name) + 1);
}
recursive fn enter_pattern(c: Cs&, p: const Ps&, id: i64) {
    if id < 0 { return; }
    let n = p.nodes[id];
    match n.k {
        N_IDENT => { enter_name(c, n.a); },
        N_ASSIGN_PAT, N_REST => { enter_pattern(c, p, n.a); },
        N_ARRAY_PAT => { for i in n.b { enter_pattern(c, p, p.lists[n.a + i]); } },
        N_OBJ_PAT => { for i in n.b { enter_pattern(c, p, p.nodes[p.lists[n.a + i]].b); } },
        _ => {},
    }
}
fn enter_statement(c: Cs&, p: const Ps&, id: i64) {
    if id < 0 { return; }
    let n = p.nodes[id];
    match n.k {
        N_VAR => { if n.a != 0 { for i in n.c { enter_pattern(c, p, p.nodes[p.lists[n.b + i]].a); } } },
        N_CLASS_DECL => { enter_name(c, p.nodes[n.a].a); },
        _ => {},
    }
}
fn leave_names(c: Cs&, mark: i64) {
    while c.block_list.len > mark {
        let name = c.block_list.pop();
        c.block_names.insert(name, name_blocks(c, name) - 1);
    }
}
// Annex B gives only ordinary functions in non-strict code a second
// binding outside their block. Collection and assignment must agree.
fn annex_block_function(c: const Cs&, es: const Es&, flags: i64) -> bool {
    let enclosing = c.fctx[c.fctx.len - 1].tmpl;
    return (flags & (FN_ASYNC | FN_GEN)) == 0 && (es.tmpls[enclosing].flags & TF_STRICT) == 0;
}
fn declare_annex(c: Cs&, s: i64, name: i64) {
    if name < 0 || blocks_annex(c, name) { return; }
    let ex = scope_find(c, s, name);
    if ex >= 0 && c.binds[ex].soft != BS_SELF { return; }
    let b = declare(c, s, name, BK_VAR);
    c.binds[b].soft = BS_ANNEX;
}
// A function directly in a block is also a var of the function around it.
fn block_function(c: Cs&, p: const Ps&, es: const Es&, id: i64, s: i64) {
    let st = unlabel(p, id);
    if p.nodes[st].k != N_FUNC_DECL { return; }
    let fr = p.funcs[p.nodes[st].a];
    if annex_block_function(c, es, fr.flags) { declare_annex(c, s, fr.name); }
}
// Collect var-declared names (and function declarations at nested blocks
// for Annex B) in a statement list without entering nested functions.
recursive fn collect_vars(c: Cs&, p: const Ps&, es: Es&, id: i64, s: i64) {
    if id < 0 { return; }
    let n = p.nodes[id];
    match n.k {
        N_VAR => {
            if n.a == 0 {
                for i in n.c {
                    let d = p.lists[n.b + i];
                    collect_pattern_names(c, p, es, p.nodes[d].a, s, BK_VAR);
                }
            }
        },
        N_IF => { collect_vars(c, p, es, n.b, s); collect_vars(c, p, es, n.c, s); },
        N_FOR => {
            collect_vars(c, p, es, n.a, s);
            let mark = c.block_list.len;
            enter_statement(c, p, n.a);
            collect_vars(c, p, es, n.d, s);
            leave_names(c, mark);
        },
        N_FOR_IN, N_FOR_OF => {
            collect_vars(c, p, es, n.a, s);
            let mark = c.block_list.len;
            enter_statement(c, p, n.a);
            collect_vars(c, p, es, n.c, s);
            leave_names(c, mark);
        },
        N_WHILE, N_WITH => { collect_vars(c, p, es, n.b, s); },
        N_DO => { collect_vars(c, p, es, n.a, s); },
        N_BLOCK => {
            let mark = c.block_list.len;
            for i in n.b { block_function(c, p, es, p.lists[n.a + i], s); }
            for i in n.b { enter_statement(c, p, unlabel(p, p.lists[n.a + i])); }
            for i in n.b { collect_vars(c, p, es, unlabel(p, p.lists[n.a + i]), s); }
            leave_names(c, mark);
        },
        N_TRY => {
            collect_vars(c, p, es, n.a, s);
            let mark = c.block_list.len;
            if n.b >= 0 && p.nodes[n.b].k != N_IDENT { enter_pattern(c, p, n.b); }
            collect_vars(c, p, es, n.c, s);
            leave_names(c, mark);
            collect_vars(c, p, es, n.d, s);
        },
        N_SWITCH => {
            let mark = c.block_list.len;
            for step in 3 { for i in n.c {
                let cn = p.nodes[p.lists[n.b + i]];
                for j in cn.c {
                    let st = p.lists[cn.b + j];
                    if step == 0 { block_function(c, p, es, st, s); }
                    if step == 1 { enter_statement(c, p, unlabel(p, st)); }
                    if step == 2 { collect_vars(c, p, es, unlabel(p, st), s); }
                }
            } }
            leave_names(c, mark);
        },
        N_LABELED => { collect_vars(c, p, es, n.b, s); },
        _ => {},
    }
}
recursive fn collect_pattern_names(c: Cs&, p: const Ps&, es: const Es&, id: i64, s: i64, kind: i64) {
    if id < 0 { return; }
    let n = p.nodes[id];
    match n.k {
        N_IDENT => {
            if kind == BK_LET || kind == BK_CONST { declare_lexical(c, es, s, n.a, kind); }
            else {
                if kind == BK_CATCH {
                    check_name(c, es, n.a);
                    if scope_find(c, s, n.a) >= 0 { already(c, es, n.a); }
                }
                declare(c, s, n.a, kind);
            }
        },
        N_ASSIGN_PAT => { collect_pattern_names(c, p, es, n.a, s, kind); },
        N_REST => { collect_pattern_names(c, p, es, n.a, s, kind); },
        N_ARRAY_PAT => { for i in n.b { collect_pattern_names(c, p, es, p.lists[n.a + i], s, kind); } },
        N_OBJ_PAT => {
            for i in n.b {
                let pr = p.lists[n.a + i];
                collect_pattern_names(c, p, es, p.nodes[pr].b, s, kind);
            }
        },
        _ => {},
    }
}
// A resource is immutable and starts in the temporal dead zone. Its
// disposer stack belongs to the scope, but a closure may keep the slot
// alive after the scope exits.
fn declare_resource(c: Cs&, s: i64, name: i64) {
    if scope_find(c, s, name) >= 0 { cs_error(c, "Identifier has already been declared"); return; }
    let b = declare(c, s, name, BK_CONST);
    c.binds[b].resource = true;
    c.has_resources = true;
}
fn init_resources(c: Cs&, es: Es&, s: i64) {
    var b = c.scopes[s].first_bind;
    var tdz = -1;
    while b >= 0 {
        if c.binds[b].resource {
            if tdz < 0 { tdz = es.consts.len; es.consts.push(PV_TDZ); }
            emit1(c, OP_CONST, tdz);
            emit_set_var(c, 0, c.binds[b].slot);
            emit(c, OP_POP);
        }
        b = c.binds[b].next_bind;
    }
}
// Lexical declarations directly in a statement list.
fn collect_lexical(c: Cs&, p: const Ps&, es: const Es&, start: i64, count: i64, s: i64, include_funcs: bool) {
    for i in count {
        let st = unlabel(p, p.lists[start + i]);
        let n = p.nodes[st];
        if n.k == N_VAR && n.a != 0 {
            var kind = BK_LET;
            if n.a == 2 { kind = BK_CONST; }
            for j in n.c {
                let d = p.lists[n.b + j];
                if n.a == 3 || n.a == 4 { declare_resource(c, s, p.nodes[p.nodes[d].a].a); }
                else { collect_pattern_names(c, p, es, p.nodes[d].a, s, kind); }
            }
        } else if n.k == N_CLASS_DECL {
            let cn = p.nodes[n.a];
            if cn.a >= 0 { declare_lexical(c, es, s, cn.a, BK_CLASS); }
        } else if n.k == N_FUNC_DECL && include_funcs {
            let fr = p.funcs[n.a];
            if fr.name >= 0 { declare_function(c, es, s, fr.name, fr.flags); }
        }
    }
}
// A function declaration can have labels. They mean nothing.
fn unlabel(p: const Ps&, id: i64) -> i64 {
    if id < 0 || p.nodes[id].k != N_LABELED { return id; }
    var x = id;
    while p.nodes[x].k == N_LABELED { x = p.nodes[x].b as i64; }
    return if p.nodes[x].k == N_FUNC_DECL { x } else { id };
}
fn has_let(p: const Ps&, start: i64, count: i64) -> bool {
    for i in count {
        let n = p.nodes[p.lists[start + i]];
        if (n.k == N_VAR && n.a != 0) || n.k == N_CLASS_DECL { return true; }
    }
    return false;
}
fn has_lexical(p: const Ps&, start: i64, count: i64) -> bool {
    for i in count {
        let n = p.nodes[unlabel(p, p.lists[start + i])];
        if (n.k == N_VAR && n.a != 0) || n.k == N_CLASS_DECL || n.k == N_FUNC_DECL { return true; }
    }
    return false;
}
fn using_info(p: const Ps&, start: i64, count: i64) -> bool, bool {
    var has_u = false;
    var has_async = false;
    for i in count {
        let n = p.nodes[p.lists[start + i]];
        if n.k == N_VAR && (n.a == 3 || n.a == 4) {
            has_u = true;
            if n.a == 4 { has_async = true; }
        }
    }
    return has_u, has_async;
}
fn find_dispose(c: const Cs&) -> i64, i64 {
    var hops = 0;
    var s = c.cur_scope;
    while s >= 0 {
        if c.scopes[s].disp_slot >= 0 { return hops, c.scopes[s].disp_slot; }
        if c.scopes[s].materialized { hops += 1; }
        s = c.scopes[s].parent;
    }
    return 0, -1;
}
// Instantiate function declarations of a statement list into scope s.
recursive fn hoist_functions(c: Cs&, p: const Ps&, es: Es&, start: i64, count: i64) {
    for i in count {
        let st = unlabel(p, p.lists[start + i]);
        if p.nodes[st].k != N_FUNC_DECL { continue; }
        let fi = p.nodes[st].a;
        let name = p.funcs[fi].name;
        if name < 0 { continue; }
        let t = compile_function(c, p, es, fi);
        emit1(c, OP_CLOSURE, t);
        emit_store_name(c, es, name, true);
        emit(c, OP_POP);
    }
}
// Where a function stands in a block, the var of its name gets its value.
fn assign_annex(c: Cs&, es: const Es&, name: i64, flags: i64) {
    let s = c.cur_scope;
    if name < 0 || c.scopes[s].is_fn || c.scopes[s].script || !annex_block_function(c, es, flags) { return; }
    let fs = fn_scope(c, c.scopes[s].parent);
    if fs < 0 { return; }
    let own = scope_find(c, s, name);
    if own < 0 { return; }
    var hops = if c.scopes[s].materialized { 1 } else { 0 };
    var up = c.scopes[s].parent;
    while up != fs {
        let o = scope_find(c, up, name);
        if o >= 0 && c.binds[o].kind != BK_FUNC && c.binds[o].soft != BS_CATCH { return; }
        if c.scopes[up].materialized { hops += 1; }
        up = c.scopes[up].parent;
    }
    let b = scope_find(c, fs, name);
    if b >= 0 && b < c.scopes[fs].body_binds && c.binds[b].soft != BS_ARGS { return; }
    if b >= 0 && (c.binds[b].kind == BK_VAR || c.binds[b].kind == BK_FUNC) && c.binds[b].soft != BS_SELF {
        emit_get_var(c, 0, c.binds[own].slot);
        emit_set_var(c, hops, c.binds[b].slot);
        emit(c, OP_POP);
    } else if b < 0 && c.scopes[fs].script && (c.lex_scope < 0 || scope_find(c, c.lex_scope, name) < 0) {
        emit_get_var(c, 0, c.binds[own].slot);
        emit2(c, OP_SET_GLOBAL, name, 0);
        emit(c, OP_POP);
    }
}

// Inside with statements a name may be a property of their objects: try each.
// Returns a mark for with_end, once the name itself is dealt with.
const WITH_LOAD: i64 = 0;
const WITH_CALL: i64 = 1;
const WITH_STORE: i64 = 2;
const WITH_DELETE: i64 = 3;
fn with_try(c: Cs&, name: i64, what: i64) -> i64 {
    let mark = c.with_jumps.len;
    if c.withs == 0 || name == A_THIS_PSEUDO || name == A_NEWTARGET_PSEUDO || name == A_HOME_PSEUDO || name == A_FN_PSEUDO { return mark; }
    var s = c.cur_scope;
    var hops = 0;
    while s >= 0 {
        if c.scopes[s].over {
            emit2(c, OP_GET_VAR, hops, 0);
            emit1(c, OP_WITH_HAS, name);
            let no = emit_jump(c, OP_JF);
            emit2(c, OP_GET_VAR, hops, 0);
            if what == WITH_LOAD { emit1(c, OP_GET_PROP, name); }
            if what == WITH_CALL { emit1(c, OP_GET_PROP_KEEP, name); emit(c, OP_SWAP); }
            if what == WITH_STORE { emit(c, OP_SWAP); emit1(c, OP_SET_PROP, name); }
            if what == WITH_DELETE { emit1(c, OP_DEL_PROP, name); }
            let j = emit_jump(c, OP_JMP);
            c.with_jumps.push(j);
            patch(c, no);
        } else if scope_find(c, s, name) >= 0 { break; }
        if c.scopes[s].materialized { hops += 1; }
        s = c.scopes[s].parent;
    }
    return mark;
}
fn with_end(c: Cs&, mark: i64) {
    for i in mark..c.with_jumps.len { patch(c, c.with_jumps[i]); }
    c.with_jumps.resize(mark, 0);
}

// Store top of stack into identifier `name` (keeps value).
fn emit_store_name(c: Cs&, es: Es&, name: i64, init: bool) {
    if c.withs > 0 && !init {
        let mark = with_try(c, name, WITH_STORE);
        store_plain(c, es, name, init);
        with_end(c, mark);
        return;
    }
    store_plain(c, es, name, init);
}
fn store_plain(c: Cs&, es: const Es&, name: i64, init: bool) {
    let hops, slot, b = resolve(c, name);
    if b < 0 {
        emit2(c, OP_SET_GLOBAL, name, if init { 1 } else { 0 });
        return;
    }
    if init { c.binds[b].tdz = TDZ_DONE; }
    else {
        let t = tdz_here(c, b);
        if t == TDZ_BEFORE { emit1(c, OP_THROW_TDZ, name); return; }
        if t == TDZ_MAYBE { emit3(c, OP_GET_VAR_CHK, hops, slot, name); emit(c, OP_POP); }
    }
    if !init && (c.binds[b].kind == BK_CONST || c.binds[b].kind == BK_IMPORT) {
        // An assignment before initialization must throw ReferenceError
        // before reporting that a resource is immutable.
        if c.binds[b].resource { emit3(c, OP_GET_VAR_CHK, hops, slot, name); emit(c, OP_POP); }
        emit1(c, OP_THROW_CONST, name);
        return;
    }
    if !init && c.binds[b].soft == BS_SELF {
        // Assigning to a function expression's own name does nothing.
        if strict_here(c, es) { emit1(c, OP_THROW_CONST, name); }
        return;
    }
    emit_set_var(c, hops, slot);
    if c.binds[b].arg >= 0 { emit3(c, OP_ARG_SYNC, hops, c.scopes[c.binds[b].scope].arg_slot as i64, c.binds[b].arg as i64); }
}
fn emit_load_name(c: Cs&, es: Es&, name: i64) {
    if c.withs > 0 {
        let mark = with_try(c, name, WITH_LOAD);
        load_plain(c, name);
        with_end(c, mark);
        return;
    }
    load_plain(c, name);
}
fn load_private(c: Cs&, name: i64) {
    let hops, slot, b = resolve(c, name);
    if b < 0 { cs_error(c, "Private name must be declared in an enclosing class"); return; }
    emit_get_var(c, hops, slot);
}

fn load_plain(c: Cs&, name: i64) {
    let hops, slot, b = resolve(c, name);
    if b < 0 {
        emit1(c, OP_GET_GLOBAL, name);
        return;
    }
    let k = c.binds[b].kind;
    let t = tdz_here(c, b);
    if t == TDZ_BEFORE { emit1(c, OP_THROW_TDZ, name); emit(c, OP_UNDEF); return; }
    if t == TDZ_MAYBE || c.binds[b].resource || (k == BK_PSEUDO && name == A_THIS_PSEUDO) {
        emit3(c, OP_GET_VAR_CHK, hops, slot, name);
        return;
    }
    emit_get_var(c, hops, slot);
    let s = c.binds[b].scope;
    if c.binds[b].arg >= 0 && c.scopes[s].arg_load { emit3(c, OP_ARG_LOAD, hops, c.scopes[s].arg_slot as i64, c.binds[b].arg as i64); }
    if k == BK_IMPORT && c.binds[b].imported >= 0 { emit1(c, OP_GET_PROP, c.binds[b].imported); }
}

var A_THIS_PSEUDO: i64 = -1;
var A_NEWTARGET_PSEUDO: i64 = -1;
var A_HOME_PSEUDO: i64 = -1;
var A_FN_PSEUDO: i64 = -1;

fn init_checks(c: Cs&, es: Es&) {
    c.trusted = es.loading_prelude || es.gc_floor == 0;
    c.let_atom = atom(es, "let");
    }
fn init_compiler_atoms(es: Es&) {
    if A_THIS_PSEUDO >= 0 { return; }
    A_THIS_PSEUDO = atom(es, "this");
    A_NEWTARGET_PSEUDO = atom(es, "%newtarget");
    A_HOME_PSEUDO = atom(es, "%home");
    A_FN_PSEUDO = atom(es, "%fn");
}

fn emit_this(c: Cs&, es: Es&) {
    let hops, slot, b = resolve(c, A_THIS_PSEUDO);
    if b < 0 { emit(c, OP_THIS_GLOBAL); return; }
    if hops == 0 && c.fctx.len > 0 && (c.fctx[c.fctx.len - 1].flags & FN_DERIVED) == 0 {
        emit1(c, OP_GET_LOCAL, slot);
        return;
    }
    emit3(c, OP_GET_VAR_CHK, hops, slot, A_THIS_PSEUDO);
}

fn direct_local_slot(c: const Cs&, p: const Ps&, id: i64) -> i64 {
    if c.withs != 0 || id < 0 { return -1; }
    let x = unparen(p, id);
    let n = p.nodes[x];
    if n.k == N_IDENT {
        if n.a == A_UNDEFINED { return -1; }
        let hops, slot, b = resolve(c, n.a);
        if b < 0 || hops != 0 { return -1; }
        let k = c.binds[b].kind;
        if c.binds[b].resource || c.binds[b].tdz != TDZ_DONE || (c.binds[b].arg >= 0 && c.scopes[c.binds[b].scope].arg_load) || k == BK_IMPORT || (k == BK_PSEUDO && n.a == A_THIS_PSEUDO) { return -1; }
        return slot;
    }
    if n.k == N_THIS {
        if c.fctx.len == 0 || (c.fctx[c.fctx.len - 1].flags & FN_DERIVED) != 0 { return -1; }
        let hops, slot, b = resolve(c, A_THIS_PSEUDO);
        if b >= 0 && hops == 0 { return slot; }
    }
    return -1;
}
fn direct_mut_local_slot(c: const Cs&, p: const Ps&, id: i64) -> i64 {
    if c.withs != 0 || id < 0 { return -1; }
    let x = unparen(p, id);
    let n = p.nodes[x];
    if n.k != N_IDENT || n.a == A_UNDEFINED { return -1; }
    let hops, slot, b = resolve(c, n.a);
    if b < 0 || hops != 0 { return -1; }
    let k = c.binds[b].kind;
    if k == BK_CONST || k == BK_IMPORT || k == BK_PSEUDO || c.binds[b].tdz != TDZ_DONE || c.binds[b].arg >= 0 || c.binds[b].soft == BS_SELF { return -1; }
    return slot;
}

// ---------------------------------------------------------------------------
// Expressions

fn binop(code: i64) -> i64 {
    match code {
        P_PLUS => OP_ADD, P_MINUS => OP_SUB, P_STAR => OP_MUL, P_SLASH => OP_DIV, P_PERCENT => OP_MOD,
        P_STARSTAR => OP_EXP, P_SHL => OP_SHL, P_SAR => OP_SAR, P_SHR => OP_SHR, P_AMP => OP_BAND,
        P_PIPE => OP_BOR, P_CARET => OP_BXOR, P_EQ => OP_EQ, P_NE => OP_NE, P_SEQ => OP_SEQ, P_SNE => OP_SNE,
        P_LT => OP_LT, P_GT => OP_GT, P_LE => OP_LE, P_GE => OP_GE, BOP_INSTANCEOF => OP_INSTANCEOF, BOP_IN => OP_IN,
        _ => OP_NOP,
    }
}

fn unparen(p: const Ps&, id: i64) -> i64 {
    var x = id;
    while x >= 0 && p.nodes[x].k == N_PAREN { x = p.nodes[x].a; }
    return x;
}

// Is this an anonymous function/class definition (for name inference)?
fn anon_fn(p: const Ps&, id: i64) -> bool {
    let x = unparen(p, id);
    if x < 0 { return false; }
    let n = p.nodes[x];
    if n.k == N_FUNC { return p.funcs[n.a].name < 0; }
    if n.k == N_CLASS { return n.a < 0; }
    return false;
}

// Compile expression with an inferred name for anonymous functions.
recursive fn compile_named(c: Cs&, p: const Ps&, es: Es&, id: i64, name: i64) {
    if name >= 0 && anon_fn(p, id) {
        let x = unparen(p, id);
        if p.nodes[x].k == N_FUNC {
            let t = compile_function(c, p, es, p.nodes[x].a);
            es.tmpls[t].name = name as i32;
            emit1(c, OP_CLOSURE, t);
            return;
        }
        compile_class(c, p, es, x, name);
        return;
    }
    compile_expr(c, p, es, id);
}

recursive fn compile_args(c: Cs&, p: const Ps&, es: Es&, start: i64, count: i64) -> bool {
    // returns true when spread used (args packed in an array)
    var spread = false;
    for i in count { if p.nodes[p.lists[start + i]].k == N_SPREAD { spread = true; } }
    if !spread {
        for i in count { compile_expr(c, p, es, p.lists[start + i]); }
        return false;
    }
    emit(c, OP_NEW_ARRAY);
    for i in count {
        let a = p.lists[start + i];
        if p.nodes[a].k == N_SPREAD {
            compile_expr(c, p, es, p.nodes[a].a);
            emit(c, OP_ARRAY_SPREAD);
        } else {
            compile_expr(c, p, es, a);
            emit(c, OP_ARRAY_PUSH);
        }
    }
    return true;
}

// Compile a callee leaving [fn, this] on the stack.
recursive fn compile_callee(c: Cs&, p: const Ps&, es: Es&, callee: i64) {
    let x = unparen(p, callee);
    let n = p.nodes[x];
    if n.k == N_DOT {
        if p.nodes[n.a].k == N_SUPER {
            emit_load_name(c, es, A_HOME_PSEUDO);
            emit_this(c, es);
            emit1(c, OP_STR, n.b);
            emit(c, OP_GET_SUPER);
            emit_this(c, es);
            return;
        }
        if n.f == 0 {
            let ls = direct_local_slot(c, p, n.a);
            if ls >= 0 {
                mark_at(c, n.end - es.strs[n.b].len);
                emit2(c, OP_GET_LOCAL_METHOD, ls, n.b);
                return;
            }
        }
        compile_expr(c, p, es, n.a);
        if n.f == 1 { record_chain(c, emit_jnullish(c, 0)); }
        mark_at(c, n.end - es.strs[n.b].len);
        emit1(c, OP_GET_METHOD, n.b);
        return;
    }
    if n.k == N_INDEX {
        if p.nodes[n.a].k == N_SUPER {
            emit_load_name(c, es, A_HOME_PSEUDO);
            emit_this(c, es);
            compile_expr(c, p, es, n.b);
            emit(c, OP_GET_SUPER);
            emit_this(c, es);
            return;
        }
        compile_expr(c, p, es, n.a);
        if n.f == 1 { record_chain(c, emit_jnullish(c, 0)); }
        compile_expr(c, p, es, n.b);
        emit(c, OP_GET_ELEM_KEEP);
        emit(c, OP_SWAP);
        return;
    }
    if n.k == N_IDENT && c.withs > 0 {
        let mark = with_try(c, n.a, WITH_CALL);
        load_plain(c, n.a);
        emit(c, OP_UNDEF);
        with_end(c, mark);
        return;
    }
    if n.k == N_IDENT && c.withs == 0 && n.a != A_UNDEFINED {
        let _, _, b = resolve(c, n.a);
        if b < 0 { mark_at(c, n.pos); emit1(c, OP_GET_GLOBAL_CALL, n.a); return; }
    }
    compile_expr(c, p, es, callee);
    emit(c, OP_UNDEF);
}

fn record_chain(c: Cs&, at: i64) {
    c.chain_lists.push(at);
}

recursive fn compile_call(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    let callee = unparen(p, n.a);
    if p.nodes[callee].k == N_SUPER {
        // super(...args)
        emit_load_name(c, es, A_FN_PSEUDO);
        emit_load_name(c, es, A_NEWTARGET_PSEUDO);
        if compile_args(c, p, es, n.b, n.c) { emit(c, OP_SUPER_CALL_SPREAD); }
        else { emit1(c, OP_SUPER_CALL, n.c); }
        // bind this
        let hops, slot, b = resolve(c, A_THIS_PSEUDO);
        if b >= 0 { emit2(c, OP_INIT_THIS, hops, slot); }
        // run field initializers
        emit(c, OP_DUP);
        emit_load_name(c, es, A_FN_PSEUDO);
        emit(c, OP_SWAP);
        emit(c, OP_INIT_FIELDS);
        return;
    }
    compile_callee(c, p, es, n.a);
    // stack: fn this
    if n.f == 1 {
        // optional call: check fn (below this)
        emit(c, OP_SWAP);
        record_chain(c, emit_jnullish(c, 1));
        emit(c, OP_SWAP);
    }
    let spread = compile_args(c, p, es, n.b, n.c);
    if p.nodes[callee].k == N_DOT { mark_at(c, p.nodes[callee].end - es.strs[p.nodes[callee].b].len); } else { mark_at(c, n.pos); }
    if !spread && n.f == 0 && p.nodes[callee].k == N_IDENT && str_eq_ascii(es, p.nodes[callee].a, "eval") {
        let site = record_eval_site(c, es, n.d == FN_STRICT);
        c.nfns += 1; // the text can make functions that keep the scopes around it
        emit2(c, OP_DIRECT_EVAL, n.c, site);
        return;
    }
    if spread { emit(c, OP_CALL_SPREAD); } else { emit1(c, OP_CALL, n.c); }
}

// Capture the visible lexical bindings at a direct eval() call site.
fn record_eval_site(c: Cs&, es: Es&, strict: bool) -> i64 {
    let start = es.eval_binds.len;
    var max_hops: i64 = -1;
    var hops: i64 = 0;
    var seen = dictionary<i64, bool> {};
    var s = c.cur_scope;
    while s >= 0 && !c.scopes[s].script {
        for bi in c.binds.len {
            let b = c.binds[bi];
            if b.scope != s || b.hidden { continue; }
            if seen.contains(b.name) { continue; }
            seen.insert(b.name, true);
            var early = false;
            if b.tdz != TDZ_DONE && c.scopes[s].tdz_at >= 0 && !c.trusted { early = true; c.scopes[s].tdz_used = true; }
            es.eval_binds.push(EvalBind {
                name: b.name as i32, hops: hops as i32, slot: b.slot as i32,
                kind: b.kind as i32, imported: b.imported as i32, tdz: early,
                arg: if b.arg >= 0 { b.arg } else { -1 }, arg_slot: c.scopes[s].arg_slot, arg_load: c.scopes[s].arg_load,
                never: b.tdz == TDZ_NEVER && !c.trusted,
            });
            if hops > max_hops { max_hops = hops; }
        }
        if c.scopes[s].materialized {
            if hops > max_hops { max_hops = hops; }
            hops += 1;
        }
        s = c.scopes[s].parent;
    }
    let id = es.eval_sites.len;
    es.eval_sites.push(EvalSite { start: start as i32, count: (es.eval_binds.len - start) as i32, max_hops: max_hops as i32, strict: strict });
    return id;
}

recursive fn compile_template(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    // quasis a..a+b, exprs c..c+d
    let q0 = p.lists[n.a];
    if n.d == 0 {
        emit1(c, OP_STR, p.nodes[q0].a);
        return;
    }
    var parts: i64 = 0;
    if es.strs[p.nodes[q0].a].len > 0 {
        emit1(c, OP_STR, p.nodes[q0].a);
        parts += 1;
    }
    for i in n.d {
        compile_expr(c, p, es, p.lists[n.c + i]);
        emit(c, OP_TO_STRING);
        parts += 1;
        let q = p.lists[n.a + i + 1];
        if es.strs[p.nodes[q].a].len > 0 {
            emit1(c, OP_STR, p.nodes[q].a);
            parts += 1;
        }
    }
    if parts == 0 { emit1(c, OP_STR, A_EMPTY); }
    else if parts > 1 { emit1(c, OP_CONCAT, parts); }
}

recursive fn compile_expr(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    if id < 0 { emit(c, OP_UNDEF); return; }
    let n = p.nodes[id];
    match n.k {
        N_NUM => { if n.a >= 0 { emit1(c, OP_CONST, const_big(es, n.a)); } else { emit1(c, OP_CONST, const_num(c, es, p.numbers[n.b])); } },
        N_STR => { emit1(c, OP_STR, n.a); },
        N_NULL => { emit(c, OP_NULL); },
        N_TRUE => { emit(c, OP_TRUE); },
        N_FALSE => { emit(c, OP_FALSE); },
        N_UNDEF_LIT => { emit(c, OP_UNDEF); },
        N_PAREN => { compile_expr(c, p, es, n.a); },
        N_TEMPLATE => { compile_template(c, p, es, id); },
        N_TAGGED => {
            compile_callee(c, p, es, n.a);
            let t = p.nodes[n.b];
            // first argument: template object
            // encode strings: push cooked/raw atoms list via template object op
            emit(c, OP_NEW_ARRAY);
            for i in t.b {
                let q = p.lists[t.a + i];
                if p.nodes[q].f == 1 { emit(c, OP_UNDEF); } else { emit1(c, OP_STR, p.nodes[q].a); }
                emit(c, OP_ARRAY_PUSH);
            }
            emit(c, OP_NEW_ARRAY);
            for i in t.b {
                let q = p.lists[t.a + i];
                emit1(c, OP_STR, p.nodes[q].b);
                emit(c, OP_ARRAY_PUSH);
            }
            c.has_template_site = true;
            emit(c, OP_TEMPLATE_OBJ);
            for i in t.d { compile_expr(c, p, es, p.lists[t.c + i]); }
            emit1(c, OP_CALL, t.d + 1);
        },
        N_REGEX => { emit2(c, OP_REGEX, n.a, n.b); },
        N_IDENT => {
            if n.a == A_UNDEFINED && c.withs == 0 {
                let hops, slot, b = resolve(c, n.a);
                if b < 0 { emit(c, OP_UNDEF); return; }
            }
            mark_at(c, n.pos);
            if (n.f & IDENT_PRIVATE) != 0 { load_private(c, n.a); }
            else { emit_load_name(c, es, n.a); }
        },
        N_THIS => { emit_this(c, es); },
        N_NEW_TARGET => { emit_load_name(c, es, A_NEWTARGET_PSEUDO); },
        N_SUPER => { cs_error(c, "'super' keyword unexpected here"); emit(c, OP_UNDEF); },
        N_ARRAY => {
            emit(c, OP_NEW_ARRAY);
            for i in n.b {
                let e = p.lists[n.a + i];
                if e < 0 { emit(c, OP_ARRAY_HOLE); continue; }
                if p.nodes[e].k == N_SPREAD {
                    compile_expr(c, p, es, p.nodes[e].a);
                    emit(c, OP_ARRAY_SPREAD);
                } else {
                    compile_expr(c, p, es, e);
                    emit(c, OP_ARRAY_PUSH);
                }
            }
        },
        N_OBJECT => { compile_object(c, p, es, id); },
        N_FUNC => {
            let t = compile_function(c, p, es, n.a);
            emit1(c, OP_CLOSURE, t);
        },
        N_CLASS => { compile_class(c, p, es, id, -1); },
        N_UNARY => { compile_unary(c, p, es, id); },
        N_UPDATE => { compile_update(c, p, es, id); },
        N_BINARY => {
            if n.a == BOP_IN && p.nodes[n.b].k == N_IDENT && (p.nodes[n.b].f & IDENT_PRIVATE) != 0 {
                // #priv in obj
                load_private(c, p.nodes[n.b].a);
                compile_expr(c, p, es, n.c);
                emit(c, OP_HAS_PRIVATE);
                return;
            }
            compile_expr(c, p, es, n.b);
            compile_expr(c, p, es, n.c);
            emit(c, binop(n.a));
        },
        N_LOGICAL => {
            compile_expr(c, p, es, n.b);
            var op = OP_JF_KEEP;
            if n.a == P_OROR { op = OP_JT_KEEP; }
            if n.a == P_QQ { op = OP_JNN_KEEP; }
            let j = emit_jump(c, op);
            compile_expr(c, p, es, n.c);
            patch(c, j);
        },
        N_ASSIGN => { compile_assign(c, p, es, id); },
        N_COND => {
            compile_expr(c, p, es, n.a);
            let jf = emit_jump(c, OP_JF);
            compile_expr(c, p, es, n.b);
            let je = emit_jump(c, OP_JMP);
            patch(c, jf);
            compile_expr(c, p, es, n.c);
            patch(c, je);
        },
        N_CALL => { compile_call(c, p, es, id); },
        N_NEW => {
            compile_expr(c, p, es, n.a);
            let spread = compile_args(c, p, es, n.b, n.c);
            mark_at(c, n.pos);
            if spread { emit(c, OP_NEW_SPREAD); } else { emit1(c, OP_NEW, n.c); }
        },
        N_DOT => {
            if p.nodes[n.a].k == N_SUPER {
                emit_load_name(c, es, A_HOME_PSEUDO);
                emit_this(c, es);
                emit1(c, OP_STR, n.b);
                emit(c, OP_GET_SUPER);
                return;
            }
            if n.f == 0 {
                let ls = direct_local_slot(c, p, n.a);
                if ls >= 0 {
                    mark_at(c, n.end - es.strs[n.b].len);
                    emit2(c, OP_GET_LOCAL_PROP, ls, n.b);
                    return;
                }
            }
            compile_expr(c, p, es, n.a);
            if n.f == 1 { record_chain(c, emit_jnullish(c, 0)); }
            mark_at(c, n.end - es.strs[n.b].len);
            emit1(c, OP_GET_PROP, n.b);
        },
        N_INDEX => {
            if p.nodes[n.a].k == N_SUPER {
                emit_load_name(c, es, A_HOME_PSEUDO);
                emit_this(c, es);
                compile_expr(c, p, es, n.b);
                emit(c, OP_GET_SUPER);
                return;
            }
            if n.f == 0 {
                let s1 = direct_local_slot(c, p, n.a);
                if s1 >= 0 {
                    let s2 = direct_local_slot(c, p, n.b);
                    if s2 >= 0 { emit2(c, OP_GET_LOCAL_ELEM, s1, s2); return; }
                }
            }
            compile_expr(c, p, es, n.a);
            if n.f == 1 { record_chain(c, emit_jnullish(c, 0)); }
            compile_expr(c, p, es, n.b);
            emit(c, OP_GET_ELEM);
        },
        N_CHAIN => {
            let mark = c.chain_lists.len;
            compile_expr(c, p, es, n.a);
            let target = here(c);
            for i in mark..c.chain_lists.len { patch_to(c, c.chain_lists[i], target); }
            c.chain_lists.resize(mark, 0);
        },
        N_SEQ => {
            for i in n.b {
                if i > 0 { emit(c, OP_POP); }
                compile_expr(c, p, es, p.lists[n.a + i]);
            }
        },
        N_AWAIT => {
            compile_expr(c, p, es, n.a);
            emit(c, OP_AWAIT);
        },
        N_YIELD => {
            if n.f == 1 { compile_yield_star(c, p, es, n.a); }
            else {
                compile_expr(c, p, es, n.a);
                if (c.fctx[c.fctx.len - 1].flags & FN_ASYNC) != 0 { emit(c, OP_AWAIT); }
                emit(c, OP_YIELD);
            }
        },
        N_SPREAD => { cs_error(c, "Unexpected spread"); emit(c, OP_UNDEF); },
        _ => { cs_error(c, "Unsupported expression"); emit(c, OP_UNDEF); },
    }
}

recursive fn compile_yield_star(c: Cs&, p: const Ps&, es: Es&, x: i64) {
    // iter = GetIterator(x); received = undefined;
    // loop { r = iter.next(received); if r.done break r.value; received = yield r.value }
    let async_gen = (c.fctx[c.fctx.len - 1].flags & FN_ASYNC) != 0;
    compile_expr(c, p, es, x);
    if async_gen { emit(c, OP_GET_ASYNC_ITER); } else { emit(c, OP_GET_ITER); }
    emit(c, OP_UNDEF);
    let top = here(c);
    // stack: iter next received -> iter next result
    emit(c, OP_DELEGATE_YIELD);
    if async_gen { emit(c, OP_AWAIT); }
    emit(c, OP_CHECK_OBJ);
    emit(c, OP_DUP);
    emit1(c, OP_GET_PROP, A_DONE);
    let jdone = emit_jump(c, OP_JT);
    emit1(c, OP_GET_PROP, A_VALUE);
    emit(c, OP_YIELD);
    // stack: iter next received
    emit1(c, OP_JMP, top);
    patch(c, jdone);
    emit1(c, OP_GET_PROP, A_VALUE);
    emit(c, OP_ROT3);
    emit(c, OP_POP);
    emit(c, OP_POP);
}

recursive fn compile_object(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    emit(c, OP_NEW_OBJECT);
    for i in n.b {
        let pr = p.lists[n.a + i];
        let pn = p.nodes[pr];
        if pn.c == PK_SPREAD {
            compile_expr(c, p, es, pn.b);
            emit(c, OP_SPREAD_OBJ);
            continue;
        }
        let computed = (pn.f & PF_COMPUTED) != 0;
        let key = pn.a;
        if pn.c == PK_GET || pn.c == PK_SET {
            compile_key(c, p, es, key, computed);
            let t = compile_function(c, p, es, p.nodes[pn.b].a);
            emit1(c, OP_CLOSURE, t);
            emit(c, OP_SET_HOME_OBJ_K);
            var kind = 1;
            if pn.c == PK_SET { kind = 2; }
            emit2(c, OP_DEFINE_ACCESSOR, kind, 1);
            continue;
        }
        if !computed && p.nodes[key].k == N_STR && str_eq_ascii(es, p.nodes[key].a, "__proto__") && pn.d != 1 && (pn.f & PF_SHORTHAND) == 0 {
            compile_expr(c, p, es, pn.b);
            emit(c, OP_SET_PROTO_LIT);
            continue;
        }
        if !computed && p.nodes[key].k == N_STR {
            if pn.d == 1 {
                let t = compile_function(c, p, es, p.nodes[pn.b].a);
                emit1(c, OP_CLOSURE, t);
                emit(c, OP_SET_HOME_OBJ);
            } else {
                compile_named(c, p, es, pn.b, p.nodes[key].a);
            }
            emit1(c, OP_DEFINE_FIELD, p.nodes[key].a);
            continue;
        }
        compile_key(c, p, es, key, computed);
        if pn.d == 1 {
            let t = compile_function(c, p, es, p.nodes[pn.b].a);
            emit1(c, OP_CLOSURE, t);
            emit(c, OP_SET_HOME_OBJ_K);
        } else {
            compile_expr(c, p, es, pn.b);
            if anon_fn(p, pn.b) { emit(c, OP_SET_FN_NAME); }
        }
        emit(c, OP_DEFINE_ELEM);
    }
}


recursive fn compile_key(c: Cs&, p: const Ps&, es: Es&, key: i64, computed: bool) {
    if computed {
        compile_expr(c, p, es, key);
        emit(c, OP_TO_KEY);
        return;
    }
    let k = p.nodes[key];
    if k.k == N_NUM {
        var s: i64 = 0;
        if k.a >= 0 { let b = big_parse(es, k.a); s = big_text(es, b, 10); } else { s = num_to_str(es, p.numbers[k.b]); }
        emit1(c, OP_STR, intern(es, s));
        return;
    }
    emit1(c, OP_STR, k.a);
}

recursive fn compile_unary(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    let op = n.a;
    if op == 200 {
        // typeof: undeclared identifiers do not throw
        let x = unparen(p, n.b);
        if p.nodes[x].k == N_IDENT {
            let hops, slot, b = resolve(c, p.nodes[x].a);
            if b < 0 {
                let mark = with_try(c, p.nodes[x].a, WITH_LOAD);
                if c.with_jumps.len == mark { emit1(c, OP_TYPEOF_GLOBAL, p.nodes[x].a); return; }
                // a name of no with object: its type is there already
                emit1(c, OP_TYPEOF_GLOBAL, p.nodes[x].a);
                let j = emit_jump(c, OP_JMP);
                with_end(c, mark);
                emit(c, OP_TYPEOF);
                patch(c, j);
                return;
            }
        }
        compile_expr(c, p, es, n.b);
        emit(c, OP_TYPEOF);
        return;
    }
    if op == 202 {
        let x = unparen(p, n.b);
        let xn = p.nodes[x];
        if xn.k == N_DOT {
            compile_expr(c, p, es, xn.a);
            emit1(c, OP_DEL_PROP, xn.b);
            return;
        }
        if xn.k == N_INDEX {
            compile_expr(c, p, es, xn.a);
            compile_expr(c, p, es, xn.b);
            emit(c, OP_DEL_ELEM);
            return;
        }
        if xn.k == N_IDENT {
            let hops, slot, b = resolve(c, xn.a);
            let mark = with_try(c, xn.a, WITH_DELETE);
            if b < 0 { emit1(c, OP_DEL_VAR, xn.a); } else { emit(c, OP_FALSE); }
            with_end(c, mark);
            return;
        }
        if xn.k == N_CHAIN {
            compile_expr(c, p, es, n.b);
            emit(c, OP_POP);
            emit(c, OP_TRUE);
            return;
        }
        compile_expr(c, p, es, n.b);
        emit(c, OP_POP);
        emit(c, OP_TRUE);
        return;
    }
    compile_expr(c, p, es, n.b);
    match op {
        P_MINUS => emit(c, OP_NEG),
        P_PLUS => emit(c, OP_PLUS),
        P_BANG => emit(c, OP_NOT),
        P_TILDE => emit(c, OP_BNOT),
        201 => { emit(c, OP_POP); emit(c, OP_UNDEF); },
        _ => {},
    }
}

// Reference handling for assignment targets.
// kind 0 ident, 1 dot, 2 index, 3 super dot/index
recursive fn compile_ref_prepare(c: Cs&, p: const Ps&, es: Es&, target: i64) -> i64 {
    let x = unparen(p, target);
    let n = p.nodes[x];
    if n.k == N_IDENT { return 0; }
    if n.k == N_DOT {
        if p.nodes[n.a].k == N_SUPER {
            emit_load_name(c, es, A_HOME_PSEUDO);
            emit_this(c, es);
            emit1(c, OP_STR, n.b);
            return 3;
        }
        compile_expr(c, p, es, n.a);
        return 1;
    }
    if n.k == N_INDEX {
        if p.nodes[n.a].k == N_SUPER {
            emit_load_name(c, es, A_HOME_PSEUDO);
            emit_this(c, es);
            compile_expr(c, p, es, n.b);
            emit(c, OP_TO_KEY);
            return 3;
        }
        compile_expr(c, p, es, n.a);
        compile_expr(c, p, es, n.b);
        emit(c, OP_TO_KEY);
        return 2;
    }
    cs_error(c, "Invalid assignment target");
    return 0;
}
// Read current value keeping the reference parts on the stack.
fn compile_ref_get(c: Cs&, p: const Ps&, es: Es&, target: i64, kind: i64) {
    let x = unparen(p, target);
    let n = p.nodes[x];
    if kind == 0 { emit_load_name(c, es, n.a); return; }
    if kind == 1 { emit(c, OP_DUP); emit1(c, OP_GET_PROP, n.b); return; }
    if kind == 2 { emit(c, OP_DUP2); emit(c, OP_GET_ELEM); return; }
    // super: home this key
    emit(c, OP_DUP3);
    emit(c, OP_GET_SUPER);
}

// Store top value into reference (consuming reference parts), leaving value.
fn compile_ref_set(c: Cs&, p: const Ps&, es: Es&, target: i64, kind: i64) {
    let x = unparen(p, target);
    let n = p.nodes[x];
    if kind == 0 { emit_store_name(c, es, n.a, false); return; }
    if kind == 1 { emit1(c, OP_SET_PROP, n.b); return; }
    if kind == 2 { emit(c, OP_SET_ELEM); return; }
    emit(c, OP_SET_SUPER);
}

recursive fn compile_update(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    let prefix = n.f == 1;
    var op = OP_INC;
    if n.a == P_DEC { op = OP_DEC; }
    let kind = compile_ref_prepare(c, p, es, n.b);
    compile_ref_get(c, p, es, n.b, kind);
    emit(c, OP_TO_NUMERIC);
    if prefix {
        emit(c, op);
        compile_ref_set(c, p, es, n.b, kind);
        return;
    }
    // postfix: keep old value below the reference
    // stack: ref... old
    if kind == 0 {
        emit(c, OP_DUP);
        emit(c, op);
        compile_ref_set(c, p, es, n.b, kind);
        emit(c, OP_POP);
        return;
    }
    if kind == 1 {
        // obj old -> old obj old+1
        emit(c, OP_DUP);      // obj old old
        emit(c, OP_ROT3);     // old obj old
        emit(c, op);          // old obj new
        compile_ref_set(c, p, es, n.b, kind); // old new
        emit(c, OP_POP);
        return;
    }
    if kind == 2 {
        // obj key old -> old obj key new
        emit(c, OP_DUP);      // obj key old old
        emit(c, OP_ROT4);     // old obj key old
        emit(c, op);
        compile_ref_set(c, p, es, n.b, kind);
        emit(c, OP_POP);
        return;
    }
    // super: home this key old
    emit(c, OP_DUP);
    emit(c, OP_ROT5);
    emit(c, op);
    compile_ref_set(c, p, es, n.b, kind);
    emit(c, OP_POP);
}


recursive fn compile_assign(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    let op = n.a;
    let target = n.b;
    let tk = p.nodes[unparen(p, target)].k;
    if op == 0 && (tk == N_ARRAY_PAT || tk == N_OBJ_PAT) {
        compile_expr(c, p, es, n.c);
        emit(c, OP_DUP);
        compile_pattern(c, p, es, target, 0);
        return;
    }
    let kind = compile_ref_prepare(c, p, es, target);
    if op == 0 {
        var name: i64 = -1;
        if kind == 0 { name = p.nodes[unparen(p, target)].a; }
        compile_named(c, p, es, n.c, name);
        compile_ref_set(c, p, es, target, kind);
        return;
    }
    compile_ref_get(c, p, es, target, kind);
    if op == P_ANDAND || op == P_OROR || op == P_QQ {
        var jop = OP_JF_KEEP;
        if op == P_OROR { jop = OP_JT_KEEP; }
        if op == P_QQ { jop = OP_JNN_KEEP; }
        let j = emit_jump(c, jop);
        var name: i64 = -1;
        if kind == 0 { name = p.nodes[unparen(p, target)].a; }
        compile_named(c, p, es, n.c, name);
        compile_ref_set(c, p, es, target, kind);
        let je = emit_jump(c, OP_JMP);
        patch(c, j);
        // short-circuit: drop reference parts under value
        if kind == 1 { emit(c, OP_SWAP); emit(c, OP_POP); }
        if kind == 2 { emit(c, OP_ROT3); emit(c, OP_POP); emit(c, OP_POP); }
        if kind == 3 { emit(c, OP_ROT4); emit(c, OP_POP); emit(c, OP_POP); emit(c, OP_POP); }
        patch(c, je);
        return;
    }
    compile_expr(c, p, es, n.c);
    emit(c, binop(op));
    compile_ref_set(c, p, es, target, kind);
}

// Destructure the value on top of stack into pattern; mode 0 assign,
// 1 declare var/let (init), 2 const (init). Consumes the value.
recursive fn compile_pattern(c: Cs&, p: const Ps&, es: Es&, pat: i64, mode: i64) {
    let x = unparen(p, pat);
    let n = p.nodes[x];
    if n.k == N_IDENT {
        if c.withs == 0 {
            let hops, slot, b = resolve(c, n.a);
            if b >= 0 && hops == 0 && c.binds[b].arg < 0 && (mode != 0 || (c.binds[b].soft != BS_SELF && (c.binds[b].kind != BK_CONST && c.binds[b].kind != BK_IMPORT && c.binds[b].tdz == TDZ_DONE))) {
                c.binds[b].tdz = TDZ_DONE;
                emit1(c, OP_SET_LOCAL_POP, slot);
                return;
            }
        }
        if mode == 0 { emit_store_name(c, es, n.a, false); }
        else { emit_store_name(c, es, n.a, true); }
        emit(c, OP_POP);
        return;
    }
    if n.k == N_ASSIGN_PAT {
        // value; if undefined use default
        emit(c, OP_DUP);
        emit(c, OP_UNDEF);
        emit(c, OP_SEQ);
        let j = emit_jump(c, OP_JF);
        emit(c, OP_POP);
        var name: i64 = -1;
        if p.nodes[unparen(p, n.a)].k == N_IDENT { name = p.nodes[unparen(p, n.a)].a; }
        compile_named(c, p, es, n.b, name);
        patch(c, j);
        compile_pattern(c, p, es, n.a, mode);
        return;
    }
    if n.k == N_ARRAY_PAT {
        emit(c, OP_GET_ITER);
        // stack: iter next
        for i in n.b {
            let e = p.lists[n.a + i];
            if e < 0 {
                emit(c, OP_ITER_VALUE);
                emit(c, OP_POP);
                continue;
            }
            if p.nodes[e].k == N_REST {
                emit(c, OP_ITER_REST);
                compile_pattern_target(c, p, es, p.nodes[e].a, mode);
                continue;
            }
            emit(c, OP_ITER_VALUE);
            compile_pattern_target(c, p, es, e, mode);
        }
        emit(c, OP_ITER_CLOSE);
        return;
    }
    if n.k == N_OBJ_PAT {
        emit(c, OP_CHECK_OBJ);
        var nkeys = 0;
        let has_rest = n.b > 0 && p.nodes[p.lists[n.a + n.b - 1]].c == PK_SPREAD;
        for i in n.b {
            let pr = p.lists[n.a + i];
            let pn = p.nodes[pr];
            if pn.c == PK_SPREAD {
                // stack: src k1..kn
                emit1(c, OP_COPY_REST, nkeys);
                compile_pattern_target(c, p, es, pn.b, mode);
                return;
            }
            let computed = (pn.f & PF_COMPUTED) != 0;
            if has_rest {
                // keep keys on stack under the source: src k... -> we need src on top
                compile_key(c, p, es, pn.a, computed);
                // stack: src k1..ki ; bring src up
                emit1(c, OP_PICK, nkeys + 1);
                emit1(c, OP_PICK, 1);
                emit(c, OP_GET_ELEM);
                compile_pattern_target(c, p, es, pn.b, mode);
                nkeys += 1;
            } else {
                emit(c, OP_DUP);
                if !computed && p.nodes[pn.a].k == N_STR {
                    emit1(c, OP_GET_PROP, p.nodes[pn.a].a);
                } else {
                    compile_key(c, p, es, pn.a, computed);
                    emit(c, OP_GET_ELEM);
                }
                compile_pattern_target(c, p, es, pn.b, mode);
            }
        }
        emit(c, OP_POP);
        return;
    }
    if n.k == N_DOT || n.k == N_INDEX {
        // assignment target member: value on stack
        let kind = compile_ref_prepare(c, p, es, x);
        // stack: value ref... -> rotate value to top
        if kind == 1 { emit(c, OP_SWAP); }
        else if kind == 2 { emit(c, OP_ROT3); emit(c, OP_ROT3); }
        else if kind == 3 { emit(c, OP_ROT4); emit(c, OP_ROT4); emit(c, OP_ROT4); }
        compile_ref_set(c, p, es, x, kind);
        emit(c, OP_POP);
        return;
    }
    cs_error(c, "Invalid destructuring target");
    emit(c, OP_POP);
}


recursive fn compile_pattern_target(c: Cs&, p: const Ps&, es: Es&, t: i64, mode: i64) {
    compile_pattern(c, p, es, t, mode);
}

// ---------------------------------------------------------------------------
// Statements

fn push_target(c: Cs&, label: i64, kind: i64, is_loop: bool) -> i64 {
    let id = c.targets.len;
    c.targets.push(Target { label: label, kind: kind, brk: -1, cont: -1, cont_pc: -1, fin_node: -1, is_loop: is_loop, scope: c.cur_scope });
    return id;
}

// Emit cleanup for leaving targets above index `to` (exclusive).
recursive fn emit_unwind(c: Cs&, p: const Ps&, es: Es&, to: i64, keep_iter: bool) {
    var i = c.targets.len - 1;
    let fmark = c.fctx[c.fctx.len - 1].targets_mark;
    while i > to && i >= fmark {
        let t = c.targets[i];
        if t.kind == 3 {
            emit(c, OP_TRY_POP);
            if t.fin_node >= 0 {
                // compile finally inline with targets truncated so nested
                // jumps inside finally don't re-run it
                // in the scope of the try statement: inner ones are popped by now
                let inner = c.cur_scope;
                c.cur_scope = t.scope;
                compile_finally_inline(c, p, es, t.fin_node, i);
                c.cur_scope = inner;
            }
        } else if t.kind == 8 {
            emit(c, OP_TRY_POP);
        } else if t.kind == 4 {
            emit(c, OP_POP_ENV);
        } else if t.kind == 5 {
            emit(c, OP_TRY_POP);
            emit(c, OP_ITER_CLOSE);
        } else if t.kind == 9 {
            emit(c, OP_TRY_POP);
            emit_async_close(c);
        } else if t.kind == 10 || t.kind == 11 {
            emit(c, OP_TRY_POP);
            emit_dispose_code(c, 0, t.fin_node, t.kind == 11, false);
        } else if t.kind == 6 || t.kind == 7 {
            emit(c, OP_POP);
        }
        i -= 1;
    }
}
fn emit_dispose_code(c: Cs&, hops: i64, dslot: i64, is_async: bool, has_err: bool) {
    emit_get_var(c, hops, dslot);
    if !is_async {
        emit1(c, OP_DISPOSE_SYNC, if has_err { 1 } else { 0 });
        return;
    }
    emit1(c, OP_DISPOSE_START, if has_err { 1 } else { 0 });
    let loop_top = here(c);
    let jcatch = emit_jump(c, OP_CATCH_PUSH);
    let jdone = emit_jump(c, OP_DISPOSE_POP);
    emit(c, OP_DISPOSE_CALL);
    let jskip = emit_jump(c, OP_JF);
    emit(c, OP_AWAIT);
    patch(c, jskip);
    emit(c, OP_POP);
    emit(c, OP_TRY_POP);
    emit1(c, OP_JMP, loop_top);
    patch(c, jcatch);
    emit(c, OP_DISPOSE_SUPPRESS);
    emit1(c, OP_JMP, loop_top);
    patch(c, jdone);
    emit(c, OP_TRY_POP);
    emit(c, OP_DISPOSE_FINISH);
}
fn begin_dispose(c: Cs&, es: Es&, s: i64) {
    init_resources(c, es, s);
    emit(c, OP_NEW_ARRAY);
    emit_set_var(c, 0, c.scopes[s].disp_slot);
    emit(c, OP_POP);
    let jerr = emit_jump(c, OP_TRY_PUSH);
    c.scopes[s].disp_err = jerr;
    let tid = push_target(c, -1, if c.scopes[s].disp_async { 11 } else { 10 }, false);
    c.targets[tid].fin_node = c.scopes[s].disp_slot;
}
fn end_dispose(c: Cs&, s: i64) {
    c.targets.pop();
    emit(c, OP_TRY_POP);
    emit_dispose_code(c, 0, c.scopes[s].disp_slot, c.scopes[s].disp_async, false);
    let jend = emit_jump(c, OP_JMP);
    patch(c, c.scopes[s].disp_err);
    emit_dispose_code(c, 0, c.scopes[s].disp_slot, c.scopes[s].disp_async, true);
    patch(c, jend);
}
fn emit_async_close(c: Cs&) {
    emit(c, OP_ASYNC_CLOSE);
    emit(c, OP_AWAIT);
    emit(c, OP_POP);
}
// Only a normally completed finally restores the value from try or catch.
// Mark the saved value for removal if break or continue exits the finalizer.
recursive fn compile_finally(c: Cs&, p: const Ps&, es: Es&, fin: i64) {
    let save = c.result_depth == c.fctx.len;
    if save {
        emit(c, OP_SAVE_COMPLETION);
        push_target(c, -1, 7, false);
    }
    compile_stmt(c, p, es, fin);
    if save {
        c.targets.pop();
        emit(c, OP_COMPLETION);
    }
}
recursive fn compile_finally_inline(c: Cs&, p: const Ps&, es: Es&, fin: i64, at: i64) {
    // Temporarily hide targets at and above `at` while compiling finally.
    let mark = c.targets.len;
    let hb = c.hidden.len;
    for j in at..mark { c.hidden.push(c.targets[j]); }
    c.targets.resize(at, Target { label: -1, kind: 0, brk: -1, cont: -1, cont_pc: -1, fin_node: -1, is_loop: false });
    compile_finally(c, p, es, fin);
    for j in hb..c.hidden.len { c.targets.push(c.hidden[j]); }
    c.hidden.resize(hb, Target { label: -1, kind: 0, brk: -1, cont: -1, cont_pc: -1, fin_node: -1, is_loop: false });
}

fn find_break(c: const Cs&, label: i64) -> i64 {
    var i = c.targets.len - 1;
    let fmark = c.fctx[c.fctx.len - 1].targets_mark;
    while i >= fmark {
        let t = c.targets[i];
        if label < 0 {
            if t.kind == 0 || t.kind == 1 { return i; }
        } else if t.label == label && (t.kind == 0 || t.kind == 1 || t.kind == 2) { return i; }
        i -= 1;
    }
    return -1;
}
fn find_continue(c: const Cs&, label: i64) -> i64 {
    var i = c.targets.len - 1;
    let fmark = c.fctx[c.fctx.len - 1].targets_mark;
    while i >= fmark {
        let t = c.targets[i];
        if t.kind == 0 && (label < 0 || t.label == label) { return i; }
        i -= 1;
    }
    return -1;
}

recursive fn compile_block_list(c: Cs&, p: const Ps&, es: Es&, start: i64, count: i64) {
    for i in count {
        let st = p.lists[start + i];
        compile_stmt(c, p, es, st);
    }
}

// The handler of a try statement can't declare the names of its parameter.
fn check_catch(c: Cs&, es: const Es&, outer: i64, s: i64) {
    if outer < 0 { return; }
    var b = c.scopes[s].first_bind;
    while b >= 0 {
        if scope_find(c, outer, c.binds[b].name) >= 0 { already(c, es, c.binds[b].name); return; }
        b = c.binds[b].next_bind;
    }
}
// Enter a block scope for a statement list; returns true if env pushed.
recursive fn enter_block(c: Cs&, p: const Ps&, es: Es&, start: i64, count: i64) -> bool {
    let catch_scope = c.catch_scope;
    c.catch_scope = -1;
    if !has_lexical(p, start, count) {
        push_scope(c, false, false);
        return false;
    }
    let has_u, async_u = using_info(p, start, count);
    let host = if has_u { -1 } else { flat_host(c) };
    if host >= 0 {
        let s = push_scope(c, false, false);
        c.scopes[s].slot_host = host;
        collect_lexical(c, p, es, start, count, s, true);
        check_catch(c, es, catch_scope, s);
        return false;
    }
    let s = push_scope(c, false, true);
    collect_lexical(c, p, es, start, count, s, true);
    check_catch(c, es, catch_scope, s);
    if has_u {
        let dslot = c.scopes[s].nslots;
        c.scopes[s].nslots += 1;
        c.scopes[s].disp_slot = dslot;
        c.scopes[s].disp_async = async_u;
    }
    emit1(c, OP_PUSH_ENV, 0);
    let at = c.code.len - 1;
    push_target(c, -1, 4, false);
    // patch env size after (scope may grow)
    c.names.push(c.nfns);
    c.names.push(at);
    c.names.push(s);
    tdz_begin(c, es, s);
    hoist_functions(c, p, es, start, count);
    if has_u { begin_dispose(c, es, s); }
    return true;
}
fn leave_block(c: Cs&, pushed: bool) {
    if pushed {
        if c.scopes[c.cur_scope].disp_slot >= 0 { end_dispose(c, c.cur_scope); }
        c.targets.pop();
        // patch PUSH_ENV size
        let s = c.names.pop();
        let at = c.names.pop();
        // without functions in the block nothing can hold on to its variables
        if c.names.pop() == c.nfns { emit(c, OP_DROP_ENV); } else { emit(c, OP_POP_ENV); }
        c.code[at] = c.scopes[s].nslots;
        tdz_end(c, s);
    }
    pop_scope(c);
}

// A declaration or an empty block leaves the last value alone. A conditional,
// loop, switch or try statement has its own initially undefined result.
fn begin_result(c: Cs&, kind: i64) {
    if c.result_depth != c.fctx.len { return; }
    match kind {
        N_IF, N_WHILE, N_DO, N_FOR, N_FOR_IN, N_FOR_OF, N_SWITCH, N_TRY, N_WITH => {
            emit(c, OP_UNDEF);
            emit(c, OP_COMPLETION);
        },
        _ => {},
    }
}
fn is_literal_node(p: const Ps&, id: i64) -> bool {
    if id < 0 { return false; }
    let n = p.nodes[unparen(p, id)];
    return (n.k == N_NUM && n.a < 0) || n.k == N_STR || n.k == N_TRUE || n.k == N_FALSE || n.k == N_NULL || n.k == N_UNDEF_LIT;
}
fn is_pure_val(c: const Cs&, p: const Ps&, id: i64) -> bool {
    return is_literal_node(p, id) || direct_local_slot(c, p, id) >= 0;
}
fn small_imm_int(p: const Ps&, id: i64) -> i64 {
    if id < 0 { return -1; }
    let n = p.nodes[unparen(p, id)];
    if n.k == N_NUM && n.a < 0 {
        let v = p.numbers[n.b];
        if v >= 0.0 && v <= 65000.0 {
            let iv = v as! i64;
            if (iv as f64) == v { return iv; }
        }
    }
    return -1;
}
recursive fn compile_cond_jf(c: Cs&, p: const Ps&, es: Es&, id: i64) -> i64 {
    let x = unparen(p, id);
    let n = p.nodes[x];
    if n.k == N_BINARY && (n.a == P_LT || n.a == P_LE || n.a == P_GT) {
        let s1 = direct_local_slot(c, p, n.b);
        if s1 >= 0 {
            if n.a == P_LT || n.a == P_LE {
                let s2 = direct_local_slot(c, p, n.c);
                if s2 >= 0 {
                    emit3(c, if n.a == P_LT { OP_LT_LOCAL_JF } else { OP_LE_LOCAL_JF }, s1, s2, -1);
                    return c.code.len - 1;
                }
            }
            if n.a == P_LT || n.a == P_GT {
                let imm = small_imm_int(p, n.c);
                if imm >= 0 {
                    emit3(c, if n.a == P_LT { OP_LT_IMM_JF } else { OP_GT_IMM_JF }, s1, imm, -1);
                    return c.code.len - 1;
                }
            }
            if n.a == P_LT {
                let rhs = unparen(p, n.c);
                let rn = p.nodes[rhs];
                if rn.k == N_DOT && rn.f == 0 && rn.b == A_LENGTH {
                    let sa = direct_local_slot(c, p, rn.a);
                    if sa >= 0 {
                        emit3(c, OP_LT_LEN_JF, s1, sa, -1);
                        return c.code.len - 1;
                    }
                }
            }
        }
    }
    compile_expr(c, p, es, id);
    return emit_jump(c, OP_JF);
}
// With an unused expression result, branch directly on each operand.
// A short circuit either joins the outer branch or skips the right side.
recursive fn compile_condition(c: Cs&, p: const Ps&, es: Es&, id: i64, list: i64, on_true: bool) -> i64 {
    let n = p.nodes[unparen(p, id)];
    if n.k == N_UNARY && n.a == P_BANG {
        return compile_condition(c, p, es, n.b, list, !on_true);
    }
    if n.k == N_LOGICAL && (n.a == P_ANDAND || n.a == P_OROR) {
        let join = (n.a == P_OROR) == on_true;
        let left = compile_condition(c, p, es, n.b, if join { list } else { -1 }, n.a == P_OROR);
        let right = compile_condition(c, p, es, n.c, if join { left } else { list }, on_true);
        if !join { plist_patch(c, left, here(c)); }
        return right;
    }
    if !on_true { return plist_add(c, list, compile_cond_jf(c, p, es, id)); }
    compile_expr(c, p, es, id);
    return plist_add(c, list, emit_jump(c, OP_JT));
}
recursive fn compile_expr_discard(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let ex = unparen(p, id);
    let en = p.nodes[ex];
    if en.k == N_UPDATE {
        let s = direct_mut_local_slot(c, p, en.b);
        if s >= 0 {
            emit1(c, if en.a == P_DEC { OP_DEC_LOCAL } else { OP_INC_LOCAL }, s);
            return;
        }
    } else if en.k == N_ASSIGN && en.a != P_ANDAND && en.a != P_OROR && en.a != P_QQ {
        let tgt = unparen(p, en.b);
        let tn = p.nodes[tgt];
        if tn.k == N_IDENT {
            let s = direct_mut_local_slot(c, p, tgt);
            if s >= 0 {
                if en.a == 0 {
                    compile_named(c, p, es, en.c, tn.a);
                    emit1(c, OP_SET_LOCAL_POP, s);
                    return;
                }
                if en.a == P_PLUS || en.a == P_MINUS {
                    let s2 = direct_local_slot(c, p, en.c);
                    if s2 >= 0 {
                        emit2(c, if en.a == P_PLUS { OP_ADD_LOCAL_LOCAL } else { OP_SUB_LOCAL_LOCAL }, s, s2);
                        return;
                    }
                }
                emit1(c, OP_GET_LOCAL, s);
                compile_expr(c, p, es, en.c);
                emit(c, binop(en.a));
                emit1(c, OP_SET_LOCAL_POP, s);
                return;
            }
        } else if tn.k == N_DOT && p.nodes[tn.a].k != N_SUPER {
            if en.a == P_PLUS && is_literal_node(p, en.c) {
                let ls = direct_local_slot(c, p, tn.a);
                if ls >= 0 {
                    compile_expr(c, p, es, en.c);
                    emit2(c, OP_ADD_PROP_POP, ls, tn.b);
                    return;
                }
            }
            let kind = compile_ref_prepare(c, p, es, en.b);
            if en.a == 0 {
                compile_expr(c, p, es, en.c);
            } else {
                compile_ref_get(c, p, es, en.b, kind);
                compile_expr(c, p, es, en.c);
                emit(c, binop(en.a));
            }
            emit1(c, OP_SET_PROP_POP, tn.b);
            return;
        } else if tn.k == N_INDEX && p.nodes[tn.a].k != N_SUPER {
            if en.a == 0 && is_pure_val(c, p, en.c) {
                let s1 = direct_local_slot(c, p, tn.a);
                if s1 >= 0 {
                    let s2 = direct_local_slot(c, p, tn.b);
                    if s2 >= 0 {
                        compile_expr(c, p, es, en.c);
                        emit2(c, OP_SET_LOCAL_ELEM_POP, s1, s2);
                        return;
                    }
                }
            }
            let kind = compile_ref_prepare(c, p, es, en.b);
            if en.a == 0 {
                compile_expr(c, p, es, en.c);
            } else {
                compile_ref_get(c, p, es, en.b, kind);
                compile_expr(c, p, es, en.c);
                emit(c, binop(en.a));
            }
            emit(c, OP_SET_ELEM_POP);
            return;
        }
    }
    compile_expr(c, p, es, id);
    emit(c, OP_POP);
}
recursive fn compile_stmt(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    if id < 0 { return; }
    let n = p.nodes[id];
    if !es.loading_prelude && n.pos >= 0 && n.k != N_BLOCK && n.k != N_EMPTY && n.k != N_FUNC_DECL { mark_at(c, n.pos); }
    begin_result(c, n.k);
    match n.k {
        N_EXPR => {
            if c.result_depth != c.fctx.len {
                compile_expr_discard(c, p, es, n.a);
                return;
            }
            compile_expr(c, p, es, n.a);
            emit(c, OP_COMPLETION);
        },
        N_VAR => { compile_var(c, p, es, id); },
        N_FUNC_DECL => { assign_annex(c, es, p.funcs[n.a].name, p.funcs[n.a].flags); }, // made on entry
        N_CLASS_DECL => {
            let cn = p.nodes[n.a];
            compile_class(c, p, es, n.a, cn.a);
            emit_store_name(c, es, cn.a, true);
            emit(c, OP_POP);
        },
        N_RETURN => {
            let fl = c.fctx[c.fctx.len - 1].flags;
            if n.a >= 0 { compile_expr(c, p, es, n.a); } else { emit(c, OP_UNDEF); }
            if (fl & FN_ASYNC) != 0 && (fl & FN_GEN) != 0 && n.a >= 0 { emit(c, OP_AWAIT); }
            if needs_unwind(c) {
                emit(c, OP_SET_RET);
                emit_unwind(c, p, es, c.fctx[c.fctx.len - 1].targets_mark - 1, false);
                emit(c, OP_RETURN_RET);
            } else {
                emit(c, OP_RETURN);
            }
        },
        N_IF => {
            let jfs = compile_condition(c, p, es, n.a, -1, false);
            compile_stmt(c, p, es, n.b);
            if n.c >= 0 {
                let je = emit_jump(c, OP_JMP);
                plist_patch(c, jfs, here(c));
                compile_stmt(c, p, es, n.c);
                patch(c, je);
            } else {
                plist_patch(c, jfs, here(c));
            }
        },
        N_BLOCK => {
            let pushed = enter_block(c, p, es, n.a, n.b);
            compile_block_list(c, p, es, n.a, n.b);
            leave_block(c, pushed);
        },
        N_EMPTY => {},
        N_DEBUGGER => { mark_at(c, n.pos); emit(c, OP_DEBUGGER); },
        N_THROW => {
            compile_expr(c, p, es, n.a);
            mark_at(c, n.pos);
            emit(c, OP_THROW);
        },
        N_WITH => {
            compile_expr(c, p, es, n.a);
            emit(c, OP_TO_OBJECT);
            let s = push_scope(c, false, true);
            c.scopes[s].over = true;
            c.scopes[s].nslots = 1;
            emit1(c, OP_PUSH_ENV, 1);
            push_target(c, -1, 4, false);
            emit2(c, OP_SET_VAR, 0, 0);
            emit(c, OP_POP);
            c.withs += 1;
            compile_stmt(c, p, es, n.b);
            c.withs -= 1;
            c.targets.pop();
            emit(c, OP_POP_ENV);
            pop_scope(c);
        },
        N_WHILE => { compile_while(c, p, es, id, -1); },
        N_DO => { compile_do(c, p, es, id, -1); },
        N_FOR => { compile_for(c, p, es, id, -1); },
        N_FOR_IN, N_FOR_OF => { compile_for_in_of(c, p, es, id, -1); },
        N_LABELED => { compile_labeled(c, p, es, id); },
        N_BREAK => {
            let t = find_break(c, n.a);
            if t < 0 { cs_error(c, "Illegal break statement"); return; }
            emit_unwind(c, p, es, t, false);
            let j = emit_jump(c, OP_JMP);
            c.targets[t].brk = plist_add(c, c.targets[t].brk, j);
        },
        N_CONTINUE => {
            let t = find_continue(c, n.a);
            if t < 0 { cs_error(c, "Illegal continue statement"); return; }
            emit_unwind(c, p, es, t, true);
            let j = emit_jump(c, OP_JMP);
            c.targets[t].cont = plist_add(c, c.targets[t].cont, j);
        },
        N_TRY => { compile_try(c, p, es, id); },
        N_SWITCH => { compile_switch(c, p, es, id, -1); },
        _ => { cs_error(c, "Unsupported statement"); },
    }
}

fn needs_unwind(c: const Cs&) -> bool {
    let fmark = c.fctx[c.fctx.len - 1].targets_mark;
    for i in fmark..c.targets.len {
        let k = c.targets[i].kind;
        if k == 3 || (k >= 5 && k <= 11) { return true; }
    }
    return false;
}

recursive fn compile_var(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    let is_using = n.a == 3 || n.a == 4;
    var dhops: i64 = 0;
    var dslot: i64 = -1;
    if is_using {
        let h, sl = find_dispose(c);
        dhops = h;
        dslot = sl;
    }
    for i in n.c {
        let d = p.lists[n.b + i];
        let dn = p.nodes[d];
        if c.has_resources && n.a == 0 && p.nodes[dn.a].k == N_IDENT {
            let _h, _sl, b = resolve(c, p.nodes[dn.a].a);
            if b >= 0 && c.binds[b].resource && c.scopes[c.binds[b].scope].fctx == c.scopes[c.cur_scope].fctx {
                cs_error(c, "Identifier has already been declared");
            }
        }
        if n.a == 0 { check_var(c, p, es, dn.a); }
        if dn.b < 0 {
            if n.a == 2 || p.nodes[dn.a].k != N_IDENT { cs_error(c, "Missing initializer in declaration"); }
            if n.a == 0 { continue; } // var x;
            emit(c, OP_UNDEF);
        } else {
            var name: i64 = -1;
            if p.nodes[dn.a].k == N_IDENT { name = p.nodes[dn.a].a; }
            compile_named(c, p, es, dn.b, name);
        }
        if is_using && dslot >= 0 {
            emit_get_var(c, dhops, dslot);
            emit1(c, OP_USING_ADD, if n.a == 4 { 1 } else { 0 });
        }
        var mode: i64 = 1;
        if n.a == 2 || is_using { mode = 2; }
        compile_pattern(c, p, es, dn.a, mode);
    }
}

recursive fn compile_labeled(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    let body = n.b;
    let bk = p.nodes[body].k;
    for i in c.fctx[c.fctx.len - 1].targets_mark..c.targets.len {
        if c.targets[i].label == n.a { cs_error(c, "Label has already been declared"); }
    }
    if bk == N_WHILE || bk == N_DO || bk == N_FOR || bk == N_FOR_IN || bk == N_FOR_OF || bk == N_SWITCH {
        begin_result(c, bk);
    }
    if bk == N_WHILE { compile_while(c, p, es, body, n.a); return; }
    if bk == N_DO { compile_do(c, p, es, body, n.a); return; }
    if bk == N_FOR { compile_for(c, p, es, body, n.a); return; }
    if bk == N_FOR_IN || bk == N_FOR_OF { compile_for_in_of(c, p, es, body, n.a); return; }
    if bk == N_SWITCH { compile_switch(c, p, es, body, n.a); return; }
    let t = push_target(c, n.a, 2, false);
    compile_stmt(c, p, es, body);
    plist_patch(c, c.targets[t].brk, here(c));
    c.targets.pop();
}

recursive fn compile_while(c: Cs&, p: const Ps&, es: Es&, id: i64, label: i64) {
    let n = p.nodes[id];
    let t = push_target(c, label, 0, true);
    let top = here(c);
    let jf = compile_cond_jf(c, p, es, n.a);
    compile_stmt(c, p, es, n.b);
    plist_patch(c, c.targets[t].cont, top);
    emit1(c, OP_JMP, top);
    patch(c, jf);
    plist_patch(c, c.targets[t].brk, here(c));
    c.targets.pop();
}

recursive fn compile_do(c: Cs&, p: const Ps&, es: Es&, id: i64, label: i64) {
    let n = p.nodes[id];
    let t = push_target(c, label, 0, true);
    let top = here(c);
    compile_stmt(c, p, es, n.a);
    plist_patch(c, c.targets[t].cont, here(c));
    compile_expr(c, p, es, n.b);
    emit1(c, OP_JT, top);
    plist_patch(c, c.targets[t].brk, here(c));
    c.targets.pop();
}

// Recognize a reduction only when the entire emitted test and body are
// accounted for. The original code stays available for every side exit.
fn is_get_var_op(op: i64) -> bool { return op == OP_GET_LOCAL || op == OP_GET_VAR; }
fn is_set_var_op(op: i64) -> bool { return op == OP_SET_LOCAL || op == OP_SET_VAR; }
fn var_op_len(op: i64) -> i64 {
    if op == OP_GET_LOCAL || op == OP_SET_LOCAL { return 2; }
    if op == OP_GET_VAR || op == OP_SET_VAR { return 3; }
    return 0;
}
fn var_op_info(code: const i64[:], i: i64) -> i64, i64 {
    if code[i] == OP_GET_LOCAL || code[i] == OP_SET_LOCAL { return 0, code[i + 1]; }
    return code[i + 1], code[i + 2];
}
fn same_var(code: const i64[:], a: i64, b: i64) -> bool {
    let ha, sa = var_op_info(code, a);
    let hb, sb = var_op_info(code, b);
    return ha == hb && sa == sb;
}
// A term is a literal, a local or an array indexed by the loop variable, optionally
// followed by an own-field read. Return the next opcode, or -1 on mismatch.
fn reduction_term(code: const i64[:], i: i64, acc: i64, h0: i64, s0: i64) -> i64 {
    if i + 2 <= code.len && code[i] == OP_CONST { return i + 2; }
    if i + 3 <= code.len && code[i] == OP_GET_LOCAL_ELEM {
        if h0 != 0 || code[i + 2] != s0 || code[i + 1] == s0 { return -1; }
        let ha, sa = var_op_info(code, acc);
        if ha == 0 && code[i + 1] == sa { return -1; }
        let after = i + 3;
        if after + 2 <= code.len && code[after] == OP_GET_PROP { return after + 2; }
        return after;
    }
    if i >= code.len || !is_get_var_op(code[i]) { return -1; }
    let l1 = var_op_len(code[i]);
    if i + l1 > code.len { return -1; }
    if same_var(code, i, acc) { return -1; }
    let next = i + l1;
    if next < code.len && is_get_var_op(code[next]) {
        let l2 = var_op_len(code[next]);
        if next + l2 < code.len && code[next + l2] == OP_GET_ELEM {
            let hi, si = var_op_info(code, i);
            let hn, sn = var_op_info(code, next);
            if (hi == h0 && si == s0) || hn != h0 || sn != s0 { return -1; }
            let after = next + l2 + 1;
            if after + 2 <= code.len && code[after] == OP_GET_PROP { return after + 2; }
            return after;
        }
    }
    return next;
}
// Quick AST pre-check to avoid reserving an entry jump on ordinary loops.
fn could_be_scan(p: const Ps&, n: AN) -> bool {
    if n.b < 0 || n.c < 0 || n.d < 0 { return false; }
    let cond = p.nodes[n.b];
    if cond.k != N_BINARY || (cond.a != P_LT && cond.a != P_LE) { return false; }
    let upd = p.nodes[n.c];
    if upd.k != N_UPDATE || upd.a != P_INC { return false; }
    var st: i64 = n.d;
    if p.nodes[st].k == N_BLOCK && p.nodes[st].b >= 1 { st = p.lists[p.nodes[st].a]; }
    let sn = p.nodes[st];
    if sn.k != N_IF || sn.c >= 0 { return false; }
    let test = p.nodes[unparen(p, sn.a)];
    if test.k == N_BINARY && test.a == P_SEQ { return cond.a == P_LT && p.nodes[cond.c].k == N_DOT; }
    if test.k == N_INDEX { return true; }
    return test.k == N_UNARY && test.a == P_BANG && p.nodes[unparen(p, test.b)].k == N_INDEX;
}
// A failed strict comparison must go directly to the single increment.
// The matching branch stays ordinary bytecode: it can run arbitrary JS,
// including changing the list or index before the next iteration.
// Returns (needle_offset, body_offset), or (-1, -1) on mismatch.
fn scan_operand(c: const Cs&, top: i64, jf: i64, hops: i64, slot: i64) -> i64, i64 {
    let code = c.code[fn_start(c) + top..];
    var arr_h: i64 = 0;
    var arr_s: i64 = 0;
    var body_test: i64 = 0;
    if code.len >= 10 && code[0] == OP_LT_LEN_JF {
        if hops != 0 || code[1] != slot || code[2] == slot || jf != fn_start(c) + top + 3 { return -1, -1; }
        arr_h = 0;
        arr_s = code[2];
        body_test = 4;
    } else {
        if code.len < 14 || !is_get_var_op(code[0]) { return -1, -1; }
        let h0, s0 = var_op_info(code, 0);
        if h0 != hops || s0 != slot { return -1, -1; }
        let arr = var_op_len(code[0]);
        if arr + 3 <= code.len && code[arr] == OP_GET_LOCAL_PROP && code[arr + 2] == A_LENGTH {
            if hops == 0 && code[arr + 1] == slot { return -1, -1; }
            arr_h = 0;
            arr_s = code[arr + 1];
            let p = arr + 3;
            if p + 2 >= code.len || jf != fn_start(c) + top + p + 2 || code[p] != OP_LT || code[p + 1] != OP_JF { return -1, -1; }
            body_test = p + 3;
        } else {
            if arr >= code.len || !is_get_var_op(code[arr]) || same_var(code, 0, arr) { return -1, -1; }
            let ah, as_ = var_op_info(code, arr);
            arr_h = ah; arr_s = as_;
            let p = arr + var_op_len(code[arr]);
            if p + 4 >= code.len || jf != fn_start(c) + top + p + 4 ||
               code[p] != OP_GET_PROP || code[p + 1] != A_LENGTH || code[p + 2] != OP_LT || code[p + 3] != OP_JF { return -1, -1; }
            body_test = p + 5;
        }
    }
    if c.result_depth == c.fctx.len {
        if body_test + 2 >= code.len || code[body_test] != OP_UNDEF || code[body_test + 1] != OP_COMPLETION { return -1, -1; }
        body_test += 2;
    }
    var a = body_test;
    var needle: i64 = -1;
    var matched_first = false;
    if a + 3 <= code.len && code[a] == OP_GET_LOCAL_ELEM && hops == 0 && arr_h == 0 && code[a + 1] == arr_s && code[a + 2] == slot {
        matched_first = true;
        needle = a + 3;
    } else if a < code.len && is_get_var_op(code[a]) {
        let ha, sa = var_op_info(code, a);
        if ha == arr_h && sa == arr_s {
            let a2 = a + var_op_len(code[a]);
            if a2 < code.len && is_get_var_op(code[a2]) {
                let h2, s2 = var_op_info(code, a2);
                if h2 == hops && s2 == slot {
                    let elem = a2 + var_op_len(code[a2]);
                    if elem < code.len && code[elem] == OP_GET_ELEM {
                        matched_first = true;
                        needle = elem + 1;
                    }
                }
            }
        }
    }
    var test: i64 = -1;
    if matched_first {
        if needle >= code.len { return -1, -1; }
        if code[needle] == OP_CONST { test = needle + 2; }
        else if is_get_var_op(code[needle]) {
            let hn, sn = var_op_info(code, needle);
            if hn == hops && sn == slot { return -1, -1; }
            test = needle + var_op_len(code[needle]);
        } else { return -1, -1; }
    } else {
        needle = body_test;
        if needle >= code.len { return -1, -1; }
        if code[needle] == OP_CONST { a = needle + 2; }
        else if is_get_var_op(code[needle]) {
            let hn, sn = var_op_info(code, needle);
            if hn == hops && sn == slot { return -1, -1; }
            a = needle + var_op_len(code[needle]);
        } else { return -1, -1; }
        if a + 3 <= code.len && code[a] == OP_GET_LOCAL_ELEM && hops == 0 && arr_h == 0 && code[a + 1] == arr_s && code[a + 2] == slot {
            test = a + 3;
        } else {
            if a >= code.len || !is_get_var_op(code[a]) { return -1, -1; }
            let ha, sa = var_op_info(code, a);
            if ha != arr_h || sa != arr_s { return -1, -1; }
            let a2 = a + var_op_len(code[a]);
            if a2 >= code.len || !is_get_var_op(code[a2]) { return -1, -1; }
            let h2, s2 = var_op_info(code, a2);
            if h2 != hops || s2 != slot { return -1, -1; }
            let elem = a2 + var_op_len(code[a2]);
            if elem >= code.len || code[elem] != OP_GET_ELEM { return -1, -1; }
            test = elem + 1;
        }
    }
    if test + 3 > code.len || code[test] != OP_SEQ || code[test + 1] != OP_JF || code[test + 2] != here(c) { return -1, -1; }
    return top + needle, top + test + 3;
}
// Recognize a truthy-skip scan: `if (a[i]) { ... }` or `if (!a[i]) continue; ...`
// Return the first instruction after the guard, or -1 on mismatch.
fn truthy_scan_body(c: const Cs&, top: i64, jf: i64, hops: i64, slot: i64) -> i64 {
    if hops != 0 || c.result_depth == c.fctx.len || jf != fn_start(c) + top + 3 { return -1; }
    let code = c.code[fn_start(c) + top..];
    if code.len < 9 { return -1; }
    let op0 = code[0];
    if op0 != OP_LT_LEN_JF && op0 != OP_LT_LOCAL_JF && op0 != OP_LE_LOCAL_JF && op0 != OP_LT_IMM_JF { return -1; }
    if code[1] != slot { return -1; }
    if op0 != OP_LT_IMM_JF && code[2] == slot { return -1; }
    if code[4] != OP_GET_LOCAL_ELEM || code[6] != slot || code[5] == slot { return -1; }
    if code[7] == OP_JF && code[8] == here(c) { return top + 9; }
    if code.len >= 11 && code[7] == OP_JT && code[8] == top + 11 && code[9] == OP_JMP && code[10] == here(c) { return top + 11; }
    return -1;
}
// Offset of the update after the four-word header and eleven-word
// indexed remainder store. Shared with fill_strided_loop.
const FILL_MOD_UPDATE: i64 = 15;
// Recognize a dense strided element-store loop:
// `for (...; j < / <= lim; j += step / j++) arr[j] = val;`
// Returns the function-relative offset of the update instruction, or -1 on mismatch.
fn strided_fill_upd(c: const Cs&, top: i64, jf: i64, upd_off: i64) -> i64 {
    if c.result_depth == c.fctx.len || jf != fn_start(c) + top + 3 { return -1; }
    let code = c.code[fn_start(c) + top..];
    if code.len < 11 { return -1; }
    let op0 = code[0];
    if op0 != OP_LT_LEN_JF && op0 != OP_LT_LOCAL_JF && op0 != OP_LE_LOCAL_JF && op0 != OP_LT_IMM_JF { return -1; }
    let j_slot = code[1];
    if op0 != OP_LT_IMM_JF && code[2] == j_slot { return -1; }
    let upd = upd_off - top;
    if upd == FILL_MOD_UPDATE {
        // arr[j] = j % constant. The general store evaluates the reference first.
        if code[4] != OP_GET_LOCAL || code[5] == j_slot || code[6] != OP_GET_LOCAL || code[7] != j_slot || code[8] != OP_TO_KEY { return -1; }
        if code[9] != OP_GET_LOCAL || code[10] != j_slot || code[11] != OP_CONST || code[13] != OP_MOD || code[14] != OP_SET_ELEM_POP { return -1; }
    } else {
        let vop = code[4];
        if upd == 9 {
            if vop != OP_CONST && vop != OP_STR && !(vop == OP_GET_LOCAL && code[5] != j_slot) { return -1; }
        } else if upd == 8 {
            if vop != OP_UNDEF && vop != OP_NULL && vop != OP_TRUE && vop != OP_FALSE { return -1; }
        } else { return -1; }
        if code[upd - 3] != OP_SET_LOCAL_ELEM_POP || code[upd - 2] == j_slot || code[upd - 1] != j_slot { return -1; }
    }
    if upd + 3 == code.len && code[upd] == OP_ADD_LOCAL_LOCAL && code[upd + 1] == j_slot && code[upd + 2] != j_slot {
        return upd_off;
    }
    if upd + 4 < code.len && code[upd] == OP_STEP && code[upd + 1] == 0 && code[upd + 2] == j_slot && code[upd + 3] == code.len - upd - 4 {
        return upd_off;
    }
    return -1;
}
// Recognize a local-bound (optionally conditional) plain-record reduction loop.
// Full body lowering happens lazily in es_tier.goose on first warmup.
fn lower_cond_reduction(c: const Cs&, es: Es&, top: i64, jf: i64, hops: i64, slot: i64) -> i64 {
    if hops != 0 || c.result_depth == c.fctx.len || jf != fn_start(c) + top + 3 { return -1; }
    let code = c.code[fn_start(c) + top..];
    if code.len < 11 || code.len > 80 { return -1; }
    let op0 = code[0];
    if op0 != OP_LT_LEN_JF && op0 != OP_LT_LOCAL_JF && op0 != OP_LE_LOCAL_JF && op0 != OP_LT_IMM_JF { return -1; }
    if code[1] != slot { return -1; }
    if op0 != OP_LT_IMM_JF && code[2] == slot { return -1; }
    if code[4] != OP_GET_LOCAL_ELEM || code[6] != slot || code[5] == slot { return -1; }
    if code[7] != OP_SET_LOCAL_POP { return -1; }
    let elem = code[8];
    if elem == slot || elem == code[5] { return -1; }
    if op0 != OP_LT_IMM_JF && elem == code[2] { return -1; }
    let last_op = code[code.len - 2];
    if last_op != OP_SET_LOCAL_POP && last_op != OP_INC_LOCAL && last_op != OP_DEC_LOCAL { return -1; }
    let op9 = code[9];
    if op9 != OP_GET_LOCAL_PROP && op9 != OP_GET_LOCAL && op9 != OP_INC_LOCAL && op9 != OP_DEC_LOCAL { return -1; }
    let plan = es.reductions.len;
    es.reductions.push(Reduction { top: top, limit: top, acc: elem,
        left: top + 4, right: top + code.len, exit: top + 3,
        term_op: -1, acc_op: code[5], warmup: 2 });
    return plan;
}
fn lower_reduction(c: const Cs&, es: Es&, top: i64, jf: i64, hops: i64, slot: i64) -> i64 {
    let code = c.code[fn_start(c) + top..];
    var limit: i64 = 0;
    var acc: i64 = 0;
    var lim_h: i64 = -1;
    var lim_s: i64 = -1;
    if code.len >= 10 && (code[0] == OP_LT_LOCAL_JF || code[0] == OP_LT_LEN_JF || code[0] == OP_LT_IMM_JF) {
        if hops != 0 || code[1] != slot || fn_start(c) + top + 3 != jf { return -1; }
        if code[0] != OP_LT_IMM_JF {
            if code[2] == slot { return -1; }
            lim_h = 0;
            lim_s = code[2];
        }
        limit = 0;
        acc = 4;
    } else {
        if code.len < 12 || !is_get_var_op(code[0]) { return -1; }
        let h0, s0 = var_op_info(code, 0);
        if h0 != hops || s0 != slot { return -1; }
        limit = var_op_len(code[0]);
        var i = limit;
        if i >= code.len { return -1; }
        if code[i] == OP_CONST { i += 2; }
        else if i + 3 <= code.len && code[i] == OP_GET_LOCAL_PROP && code[i + 2] == A_LENGTH {
            if hops == 0 && code[i + 1] == slot { return -1; }
            lim_h = 0; lim_s = code[i + 1];
            i += 3;
        } else if is_get_var_op(code[i]) {
            if same_var(code, i, 0) { return -1; }
            let lh, ls = var_op_info(code, i);
            lim_h = lh; lim_s = ls;
            i += var_op_len(code[i]);
            if i + 2 <= code.len && code[i] == OP_GET_PROP && code[i + 1] == A_LENGTH { i += 2; }
        } else { return -1; }
        if i + 2 >= code.len || fn_start(c) + top + i + 2 != jf || code[i] != OP_LT || code[i + 1] != OP_JF { return -1; }
        acc = i + 3;
    }
    if acc >= code.len || !is_get_var_op(code[acc]) { return -1; }
    let ha, sa = var_op_info(code, acc);
    if ha == hops && sa == slot { return -1; }
    if lim_h >= 0 && ha == lim_h && sa == lim_s { return -1; }
    let left = acc + var_op_len(code[acc]);
    var right: i64 = -1;
    var term_op: i64 = 0;
    var i = reduction_term(code, left, acc, hops, slot);
    if i < 0 || i >= code.len { return -1; }
    if is_get_var_op(code[i]) || code[i] == OP_CONST || code[i] == OP_GET_LOCAL_ELEM {
        right = top + i;
        i = reduction_term(code, i, acc, hops, slot);
        if i < 0 || i >= code.len || code[i] < OP_ADD || code[i] > OP_DIV { return -1; }
        term_op = code[i];
        i += 1;
    }
    if i + 2 >= code.len || code[i] < OP_ADD || code[i] > OP_DIV { return -1; }
    if c.result_depth != c.fctx.len && code[i + 1] == OP_SET_LOCAL_POP {
        if i + 3 != code.len || ha != 0 || code[i + 2] != sa { return -1; }
    } else {
        if !is_set_var_op(code[i + 1]) || !same_var(code, i + 1, acc) { return -1; }
        let sl = var_op_len(code[i + 1]);
        let result_op = if c.result_depth == c.fctx.len { OP_COMPLETION } else { OP_POP };
        if i + 1 + sl + 1 != code.len || code[i + 1 + sl] != result_op { return -1; }
    }
    let plan = es.reductions.len;
    es.reductions.push(Reduction { top: top, limit: top + limit, acc: top + acc,
        left: top + left, right: right, exit: top + acc - 1, term_op: term_op, acc_op: code[i] });
    return plan;
}

recursive fn compile_for(c: Cs&, p: const Ps&, es: Es&, id: i64, label: i64) {
    let n = p.nodes[id];
    var pushed = false;
    var scoped = false;
    var env_at: i64 = -1;
    var for_scope: i64 = -1;
    let init = n.a;
    var lexical = false;
    var is_using = false;
    let fns = c.nfns;
    if init >= 0 && p.nodes[init].k == N_VAR && p.nodes[init].a != 0 {
        lexical = true;
        let in_ = p.nodes[init];
        is_using = in_.a == 3 || in_.a == 4;
        let host = if is_using { -1 } else { flat_host(c) };
        if host >= 0 {
            let s = push_scope(c, false, false);
            c.scopes[s].slot_host = host;
            for i in in_.c {
                var kind = BK_LET;
                if in_.a == 2 { kind = BK_CONST; }
                collect_pattern_names(c, p, es, p.nodes[p.lists[in_.b + i]].a, s, kind);
            }
            scoped = true;
        } else {
            let s = push_scope(c, false, true);
            for_scope = s;
            if !is_using && !node_captures(p, id) { c.scopes[s].flat_ok = true; }
            for i in in_.c {
                var kind = BK_LET;
                if in_.a == 2 { kind = BK_CONST; }
                let target = p.nodes[p.lists[in_.b + i]].a;
                if is_using { declare_resource(c, s, p.nodes[target].a); }
                else { collect_pattern_names(c, p, es, target, s, kind); }
            }
            if is_using {
                let dslot = c.scopes[s].nslots;
                c.scopes[s].nslots += 1;
                c.scopes[s].disp_slot = dslot;
                c.scopes[s].disp_async = in_.a == 4;
            }
            emit1(c, OP_PUSH_ENV, 0);
            env_at = c.code.len - 1;
            push_target(c, -1, 4, false);
            if is_using { begin_dispose(c, es, s); }
            tdz_begin(c, es, s);
            pushed = true;
            scoped = true;
        }
    }
    if init >= 0 {
        if p.nodes[init].k == N_VAR { compile_var(c, p, es, init); }
        else { compile_expr(c, p, es, init); emit(c, OP_POP); }
    }
    let t = push_target(c, label, 0, true);
    var enter_scan: i64 = -1;
    if could_be_scan(p, n) && c.withs == 0 { enter_scan = emit_jump(c, OP_JMP); }
    let top = here(c);
    var jf: i64 = -1;
    if n.b >= 0 {
        jf = compile_cond_jf(c, p, es, n.b);
    }
    compile_stmt(c, p, es, n.d);
    plist_patch(c, c.targets[t].cont, here(c));
    // A closure can retain the old binding. Keep the environment copy in
    // that case and never batch across it.
    var step: i64 = -1;
    var plan: i64 = -1;
    var needle: i64 = -1;
    var scan_body: i64 = -1;
    var down = false;
    let upd_start = here(c);
    let copy = c.code.len;
    if n.c >= 0 {
        let update = p.nodes[n.c];
        if update.k == N_UPDATE && c.withs == 0 && fns == c.nfns {
            let ref = p.nodes[unparen(p, update.b)];
            if ref.k == N_IDENT {
                let hops, slot, binding = resolve(c, ref.a);
                if binding >= 0 && c.binds[binding].tdz == TDZ_DONE && c.binds[binding].arg < 0 && c.binds[binding].soft != BS_SELF && c.binds[binding].kind != BK_CONST && c.binds[binding].kind != BK_IMPORT {
                    down = update.a == P_DEC;
                    if !down && jf >= 0 {
                        plan = lower_reduction(c, es, top, jf, hops, slot);
                        if plan < 0 && c.targets[t].brk < 0 && c.targets[t].cont < 0 {
                            plan = lower_cond_reduction(c, es, top, jf, hops, slot);
                        }
                        if plan < 0 {
                            let nd, bd = scan_operand(c, top, jf, hops, slot);
                            needle = nd;
                            scan_body = bd;
                            if scan_body < 0 {
                                let tb = truthy_scan_body(c, top, jf, hops, slot);
                                if tb >= 0 { needle = SCAN_TRUTHY; scan_body = tb; }
                            }
                        }
                    }
                    step = c.code.len;
                    emit3(c, OP_STEP, hops, slot, 0);
                }
            }
        }
        // An update expression can itself create a closure.
        if pushed && !is_using && step < 0 { emit(c, OP_COPY_ENV); }
        if step < 0 {
            compile_expr_discard(c, p, es, n.c);
            if pushed && !is_using && fns == c.nfns { c.code[copy] = OP_NOP; }
        } else {
            compile_expr(c, p, es, n.c);
            emit(c, OP_POP);
            let skip = c.code.len - step - 4;
            c.code[step + 3] = if down { -skip } else { skip };
        }
    }
    if n.c < 0 && pushed && !is_using && fns != c.nfns { emit(c, OP_COPY_ENV); }
    var fill_upd: i64 = -1;
    if plan < 0 && scan_body < 0 && jf >= 0 && c.withs == 0 && fns == c.nfns && c.targets[t].brk < 0 && c.targets[t].cont < 0 {
        fill_upd = strided_fill_upd(c, top, jf, upd_start);
    }
    var scan_exit_at: i64 = -1;
    if plan >= 0 {
        if enter_scan >= 0 { c.code[enter_scan - 1] = OP_NOP; c.code[enter_scan] = OP_NOP; }
        emit1(c, if c.result_depth == c.fctx.len { OP_REDUCE_RESULT } else { OP_REDUCE }, plan);
    } else if scan_body >= 0 {
        if enter_scan >= 0 { patch(c, enter_scan); }
        c.code.push(if c.result_depth == c.fctx.len { OP_SCAN_RESULT } else { OP_SCAN });
        c.code.push(top);
        c.code.push(needle);
        c.code.push(scan_body);
        c.code.push(-1);
        scan_exit_at = c.code.len - 1;
    } else if fill_upd >= 0 {
        if enter_scan >= 0 { c.code[enter_scan - 1] = OP_NOP; c.code[enter_scan] = OP_NOP; }
        c.code.push(OP_SCAN);
        c.code.push(top);
        c.code.push(SCAN_FILL);
        c.code.push(fill_upd);
        c.code.push(-1);
        scan_exit_at = c.code.len - 1;
    } else {
        if enter_scan >= 0 { c.code[enter_scan - 1] = OP_NOP; c.code[enter_scan] = OP_NOP; }
        emit1(c, OP_JMP, top);
    }
    if jf >= 0 { patch(c, jf); }
    if scan_exit_at >= 0 { patch(c, scan_exit_at); }
    plist_patch(c, c.targets[t].brk, here(c));
    c.targets.pop();
    if pushed {
        if is_using { end_dispose(c, for_scope); }
        c.code[env_at] = c.scopes[for_scope].nslots;
        if fns == c.nfns { emit(c, OP_DROP_ENV); } else { emit(c, OP_POP_ENV); }
        c.targets.pop();
    }
    if scoped { pop_scope(c); }
}

recursive fn compile_for_in_of(c: Cs&, p: const Ps&, es: Es&, id: i64, label: i64) {
    let n = p.nodes[id];
    let is_of = n.k == N_FOR_OF;
    let is_await = n.f == 1;
    let left = n.a;
    var lexical = false;
    var decl_kind: i64 = -1;
    if p.nodes[left].k == N_VAR {
        decl_kind = p.nodes[left].a;
        if decl_kind != 0 { lexical = true; }
    }
    // The iterable sees the uninitialized name in a separate scope.
    // Closures created here must never see a later iteration's value.
    if decl_kind == 3 || decl_kind == 4 {
        let head = push_scope(c, false, true);
        let target = p.nodes[p.lists[p.nodes[left].b]].a;
        declare_resource(c, head, p.nodes[target].a);
        emit1(c, OP_PUSH_ENV, c.scopes[head].nslots);
        init_resources(c, es, head);
        compile_expr(c, p, es, n.b);
        emit(c, OP_POP_ENV);
        pop_scope(c);
    } else if lexical && !c.trusted {
        let head = push_scope(c, false, false);
        collect_pattern_names(c, p, es, p.nodes[p.lists[p.nodes[left].b]].a, head, BK_LET);
        tdz_set(c, head, TDZ_BEFORE, TDZ_NEVER);
        compile_expr(c, p, es, n.b);
        pop_scope(c);
    } else { compile_expr(c, p, es, n.b); }
    if is_of {
        if is_await { emit(c, OP_GET_ASYNC_ITER); } else { emit(c, OP_GET_ITER); }
    } else { emit(c, OP_FOR_IN); }
    var kind = 6;
    if is_of { kind = if is_await { 9 } else { 5 }; }
    var jcatch: i64 = -1;
    if is_of { jcatch = emit_jump(c, OP_TRY_PUSH); }
    push_target(c, -1, kind, false);
    let t = push_target(c, label, 0, true);
    let top = here(c);
    var jdone: i64 = -1;
    if is_of {
        if is_await {
            emit(c, OP_ASYNC_ITER_STEP);
            emit(c, OP_AWAIT);
            // stack: iter next result
            emit(c, OP_DUP);
            emit1(c, OP_GET_PROP, A_DONE);
            let jnd = emit_jump(c, OP_JF);
            emit(c, OP_POP);
            jdone = emit_jump(c, OP_JMP);
            patch(c, jnd);
            emit1(c, OP_GET_PROP, A_VALUE);
            emit(c, OP_AWAIT_PROMISE);
        } else {
            jdone = emit_jump(c, OP_ITER_STEP);
        }
    } else {
        jdone = emit_jump(c, OP_FOR_IN_NEXT);
    }
    // stack: ... value
    let body_pc = here(c);
    var pushed = false;
    var scoped = false;
    let is_using = decl_kind == 3 || decl_kind == 4;
    if lexical {
        let host = if is_using { -1 } else { flat_host(c) };
        let ln = p.nodes[left];
        var bk = BK_LET;
        if decl_kind == 2 || is_using { bk = BK_CONST; }
        if host >= 0 {
            let s = push_scope(c, false, false);
            c.scopes[s].slot_host = host;
            collect_pattern_names(c, p, es, p.nodes[p.lists[ln.b]].a, s, bk);
            scoped = true;
        } else {
            let s = push_scope(c, false, true);
            let target = p.nodes[p.lists[ln.b]].a;
            if is_using { declare_resource(c, s, p.nodes[target].a); }
            else { collect_pattern_names(c, p, es, target, s, bk); }
            if is_using {
                let dslot = c.scopes[s].nslots;
                c.scopes[s].nslots += 1;
                c.scopes[s].disp_slot = dslot;
                c.scopes[s].disp_async = decl_kind == 4;
            }
            emit1(c, OP_PUSH_ENV, c.scopes[s].nslots);
            push_target(c, -1, 4, false);
            if is_using {
                emit(c, OP_NEW_ARRAY);
                emit_set_var(c, 0, c.scopes[s].disp_slot);
                emit(c, OP_POP);
            }
            pushed = true;
            scoped = true;
        }
    }
    if p.nodes[left].k == N_VAR {
        let ln = p.nodes[left];
        let d = p.lists[ln.b];
        if decl_kind == 0 { check_var(c, p, es, p.nodes[d].a); }
        if is_using {
            emit_get_var(c, 0, c.scopes[c.cur_scope].disp_slot);
            emit1(c, OP_USING_ADD, if decl_kind == 4 { 1 } else { 0 });
        }
        var mode: i64 = 1;
        if decl_kind == 2 || is_using { mode = 2; }
        compile_pattern(c, p, es, p.nodes[d].a, mode);
        if is_using {
            let s = c.cur_scope;
            let jerr = emit_jump(c, OP_TRY_PUSH);
            c.scopes[s].disp_err = jerr;
            let tid = push_target(c, -1, if c.scopes[s].disp_async { 11 } else { 10 }, false);
            c.targets[tid].fin_node = c.scopes[s].disp_slot;
        }
    } else {
        compile_pattern(c, p, es, left, 0);
    }
    compile_stmt(c, p, es, n.c);
    if pushed {
        if is_using { end_dispose(c, c.cur_scope); }
        emit(c, OP_POP_ENV);
        c.targets.pop();
    }
    if scoped { pop_scope(c); }
    let cont_pc = here(c);
    emit1(c, OP_JMP, top);
    plist_patch(c, c.targets[t].cont, cont_pc);
    // iteration finished: iterator exhausted, just drop it
    patch(c, jdone);
    if is_of { emit(c, OP_TRY_POP); emit(c, OP_POP); emit(c, OP_POP); } else { emit(c, OP_POP); }
    let jend = emit_jump(c, OP_JMP);
    // break: close the iterator
    plist_patch(c, c.targets[t].brk, here(c));
    if is_of {
        emit(c, OP_TRY_POP);
        if is_await { emit_async_close(c); } else { emit(c, OP_ITER_CLOSE); }
        let jover = emit_jump(c, OP_JMP);
        // an error in the body: close the iterator too
        patch(c, jcatch);
        emit1(c, OP_LOOP_CATCH, body_pc);
        if is_await {
            let jfailed = emit_jump(c, OP_CATCH_PUSH);
            emit1(c, OP_PICK, 2);
            emit1(c, OP_PICK, 2);
            emit_async_close(c);
            emit(c, OP_TRY_POP);
            let jthrow = emit_jump(c, OP_JMP);
            patch(c, jfailed);
            emit(c, OP_POP);
            patch(c, jthrow);
            emit(c, OP_RETHROW);
        } else { emit(c, OP_CLOSE_THROW); }
        patch(c, jover);
    } else { emit(c, OP_POP); }
    patch(c, jend);
    c.targets.pop();
    c.targets.pop();
}

recursive fn compile_switch(c: Cs&, p: const Ps&, es: Es&, id: i64, label: i64) {
    let n = p.nodes[id];
    compile_expr(c, p, es, n.a);
    // lexical scope across all case bodies
    let mark = p.stk.len;
    var has_lex = false;
    var has_u = false;
    var async_u = false;
    for i in n.c {
        let cn = p.nodes[p.lists[n.b + i]];
        if has_lexical(p, cn.b, cn.c) { has_lex = true; }
        let hu, au = using_info(p, cn.b, cn.c);
        if hu { has_u = true; }
        if au { async_u = true; }
    }
    var pushed = false;
    if has_lex {
        let s = push_scope(c, false, true);
        for i in n.c {
            let cn = p.nodes[p.lists[n.b + i]];
            collect_lexical(c, p, es, cn.b, cn.c, s, true);
        }
        if has_u {
            let dslot = c.scopes[s].nslots;
            c.scopes[s].nslots += 1;
            c.scopes[s].disp_slot = dslot;
            c.scopes[s].disp_async = async_u;
        }
        emit1(c, OP_PUSH_ENV, c.scopes[s].nslots);
        push_target(c, -1, 4, false);
        pushed = true;
        tdz_begin(c, es, s);
        for i in n.c {
            let cn = p.nodes[p.lists[n.b + i]];
            hoist_functions(c, p, es, cn.b, cn.c);
        }
        if has_u { begin_dispose(c, es, s); }
    } else {
        push_scope(c, false, false);
        for i in n.c {
            let cn = p.nodes[p.lists[n.b + i]];
            hoist_functions(c, p, es, cn.b, cn.c);
        }
    }
    push_target(c, -1, 7, false); // discriminant on stack
    let t = push_target(c, label, 1, false);
    // dispatch
    let jb = c.jstack.len;
    var default_idx: i64 = -1;
    for i in n.c {
        let cn = p.nodes[p.lists[n.b + i]];
        if cn.a < 0 { default_idx = i; c.jstack.push(-1); continue; }
        emit(c, OP_DUP);
        compile_expr(c, p, es, cn.a);
        emit(c, OP_SEQ);
        let j = emit_jump(c, OP_JT);
        c.jstack.push(j);
    }
    let jdefault = emit_jump(c, OP_JMP);
    for i in n.c {
        let cn = p.nodes[p.lists[n.b + i]];
        if c.jstack[jb + i] >= 0 { let j = c.jstack[jb + i]; patch(c, j); }
        if i == default_idx { patch(c, jdefault); }
        if i > 0 && pushed { tdz_set(c, c.cur_scope, TDZ_DONE, TDZ_MAYBE); }
        compile_block_list(c, p, es, cn.b, cn.c);
    }
    if pushed { tdz_end(c, c.cur_scope); }
    if default_idx < 0 { patch(c, jdefault); }
    c.jstack.resize(jb);
    plist_patch(c, c.targets[t].brk, here(c));
    c.targets.pop();
    c.targets.pop();
    emit(c, OP_POP);
    if pushed {
        if has_u { end_dispose(c, c.cur_scope); }
        emit(c, OP_POP_ENV);
        c.targets.pop();
    }
    pop_scope(c);
    let _m = mark;
}

recursive fn compile_try(c: Cs&, p: const Ps&, es: Es&, id: i64) {
    let n = p.nodes[id];
    let blk_node = n.a;
    let param = n.b;
    let handler = n.c;
    let fin = n.d;
    var jfin_handler: i64 = -1;
    var tfin: i64 = -1;
    if fin >= 0 {
        jfin_handler = emit_jump(c, OP_TRY_PUSH);
        tfin = push_target(c, -1, 3, false);
        c.targets[tfin].fin_node = fin;
    }
    if handler >= 0 {
        let jcatch = emit_jump(c, OP_CATCH_PUSH);
        push_target(c, -1, 8, false);
        compile_stmt(c, p, es, blk_node);
        c.targets.pop();
        emit(c, OP_TRY_POP);
        let jover = emit_jump(c, OP_JMP);
        patch(c, jcatch);
        // The handler starts with a fresh result and the exception on the stack.
        begin_result(c, N_TRY);
        if param >= 0 {
            let s = push_scope(c, false, true);
            collect_pattern_names(c, p, es, param, s, BK_CATCH);
            emit1(c, OP_PUSH_ENV, c.scopes[s].nslots);
            push_target(c, -1, 4, false);
            compile_pattern(c, p, es, param, 1);
            if p.nodes[param].k == N_IDENT { c.binds[c.scopes[s].first_bind].soft = BS_CATCH; }
            c.catch_scope = s;
            compile_stmt(c, p, es, handler);
            c.catch_scope = -1;
            emit(c, OP_POP_ENV);
            c.targets.pop();
            pop_scope(c);
        } else {
            emit(c, OP_POP);
            compile_stmt(c, p, es, handler);
        }
        patch(c, jover);
    } else {
        compile_stmt(c, p, es, blk_node);
    }
    if fin >= 0 {
        c.targets.pop();
        emit(c, OP_TRY_POP);
        compile_finally(c, p, es, fin);
        let jend = emit_jump(c, OP_JMP);
        patch(c, jfin_handler);
        // An abrupt exit discards the pending exception as well.
        push_target(c, -1, 7, false);
        begin_result(c, N_TRY);
        compile_stmt(c, p, es, fin);
        c.targets.pop();
        emit(c, OP_RETHROW);
        patch(c, jend);
    }
}

// ---------------------------------------------------------------------------
// Functions and classes

// Does the function (excluding nested non-arrow functions) reference a name?
recursive fn uses_name(p: const Ps&, es: const Es&, id: i64, name: i64) -> bool {
    if id < 0 { return false; }
    let n = p.nodes[id];
    if n.k == N_IDENT { return n.a == name; }
    if n.k == N_FUNC || n.k == N_FUNC_DECL {
        let fr = p.funcs[n.a];
        if (fr.flags & FN_ARROW) == 0 { return false; }
        for i in fr.nparams { if uses_name(p, es, p.lists[fr.params + i], name) { return true; } }
        if fr.expr >= 0 { return uses_name(p, es, fr.expr, name); }
        for i in fr.nbody { if uses_name(p, es, p.lists[fr.body + i], name) { return true; } }
        return false;
    }
    if n.k == N_CLASS {
        if uses_name(p, es, n.b, name) { return true; }
        // computed keys evaluated in outer scope
        for i in n.d {
            let m = p.nodes[p.lists[n.c + i]];
            if (m.f & 2) != 0 && uses_name(p, es, m.a, name) { return true; }
        }
        return false;
    }
    // generic traversal over child fields by kind
    match n.k {
        N_NUM, N_STR, N_REGEX, N_THIS, N_SUPER, N_NEW_TARGET, N_NULL, N_TRUE, N_FALSE, N_UNDEF_LIT, N_EMPTY, N_DEBUGGER, N_BREAK, N_CONTINUE => { return false; },
        N_TEMPLATE => {
            for i in n.d { if uses_name(p, es, p.lists[n.c + i], name) { return true; } }
            return false;
        },
        N_TAGGED => { return uses_name(p, es, n.a, name) || uses_name(p, es, n.b, name); },
        N_ARRAY, N_ARRAY_PAT, N_SEQ, N_OBJECT, N_OBJ_PAT, N_BLOCK => {
            for i in n.b { if uses_name(p, es, p.lists[n.a + i], name) { return true; } }
            return false;
        },
        N_PROP => { return uses_name(p, es, n.a, name) || uses_name(p, es, n.b, name) || (n.c == PK_SHORTHAND_INIT && uses_name(p, es, n.d, name)); },
        N_CALL, N_NEW => {
            if uses_name(p, es, n.a, name) { return true; }
            for i in n.c { if uses_name(p, es, p.lists[n.b + i], name) { return true; } }
            return false;
        },
        N_VAR => {
            for i in n.c { if uses_name(p, es, p.lists[n.b + i], name) { return true; } }
            return false;
        },
        N_SWITCH => {
            if uses_name(p, es, n.a, name) { return true; }
            for i in n.c { if uses_name(p, es, p.lists[n.b + i], name) { return true; } }
            return false;
        },
        N_CASE => {
            if uses_name(p, es, n.a, name) { return true; }
            for i in n.c { if uses_name(p, es, p.lists[n.b + i], name) { return true; } }
            return false;
        },
        N_UNARY, N_UPDATE => { return uses_name(p, es, n.b, name); },
        N_BINARY, N_LOGICAL, N_ASSIGN => { return uses_name(p, es, n.b, name) || uses_name(p, es, n.c, name); },
        N_DOT => { return uses_name(p, es, n.a, name); },
        N_LABELED => { return uses_name(p, es, n.b, name); },
        N_FOR => { return uses_name(p, es, n.a, name) || uses_name(p, es, n.b, name) || uses_name(p, es, n.c, name) || uses_name(p, es, n.d, name); },
        N_TRY => { return uses_name(p, es, n.a, name) || uses_name(p, es, n.b, name) || uses_name(p, es, n.c, name) || uses_name(p, es, n.d, name); },
        _ => { return uses_name(p, es, n.a, name) || uses_name(p, es, n.b, name) || uses_name(p, es, n.c, name); },
    }
}

recursive fn uses_kind(p: const Ps&, id: i64, kind: i64) -> bool {
    if id < 0 { return false; }
    let n = p.nodes[id];
    if n.k == kind { return true; }
    if n.k == N_FUNC || n.k == N_FUNC_DECL {
        let fr = p.funcs[n.a];
        if (fr.flags & FN_ARROW) == 0 { return false; }
        for i in fr.nparams { if uses_kind(p, p.lists[fr.params + i], kind) { return true; } }
        if fr.expr >= 0 { return uses_kind(p, fr.expr, kind); }
        for i in fr.nbody { if uses_kind(p, p.lists[fr.body + i], kind) { return true; } }
        return false;
    }
    if n.k == N_CLASS {
        if uses_kind(p, n.b, kind) { return true; }
        for i in n.d {
            let m = p.nodes[p.lists[n.c + i]];
            if (m.f & 2) != 0 && uses_kind(p, m.a, kind) { return true; }
        }
        return false;
    }
    match n.k {
        N_NUM, N_STR, N_REGEX, N_IDENT, N_NULL, N_TRUE, N_FALSE, N_UNDEF_LIT, N_EMPTY, N_DEBUGGER, N_BREAK, N_CONTINUE => { return false; },
        N_TEMPLATE => {
            for i in n.d { if uses_kind(p, p.lists[n.c + i], kind) { return true; } }
            return false;
        },
        N_TAGGED => { return uses_kind(p, n.a, kind) || uses_kind(p, n.b, kind); },
        N_ARRAY, N_ARRAY_PAT, N_SEQ, N_OBJECT, N_OBJ_PAT, N_BLOCK => {
            for i in n.b { if uses_kind(p, p.lists[n.a + i], kind) { return true; } }
            return false;
        },
        N_PROP => { return uses_kind(p, n.a, kind) || uses_kind(p, n.b, kind) || (n.c == PK_SHORTHAND_INIT && uses_kind(p, n.d, kind)); },
        N_CALL, N_NEW => {
            if uses_kind(p, n.a, kind) { return true; }
            for i in n.c { if uses_kind(p, p.lists[n.b + i], kind) { return true; } }
            return false;
        },
        N_VAR, N_SWITCH, N_CASE => {
            if n.k != N_VAR && uses_kind(p, n.a, kind) { return true; }
            for i in n.c { if uses_kind(p, p.lists[n.b + i], kind) { return true; } }
            return false;
        },
        N_UNARY, N_UPDATE => { return uses_kind(p, n.b, kind); },
        N_BINARY, N_LOGICAL, N_ASSIGN => { return uses_kind(p, n.b, kind) || uses_kind(p, n.c, kind); },
        N_DOT => { return uses_kind(p, n.a, kind); },
        N_LABELED => { return uses_kind(p, n.b, kind); },
        N_FOR, N_TRY => { return uses_kind(p, n.a, kind) || uses_kind(p, n.b, kind) || uses_kind(p, n.c, kind) || uses_kind(p, n.d, kind); },
        _ => { return uses_kind(p, n.a, kind) || uses_kind(p, n.b, kind) || uses_kind(p, n.c, kind); },
    }
}

fn fn_uses(p: const Ps&, es: const Es&, fi: i64, kind: i64, name: i64) -> bool {
    let fr = p.funcs[fi];
    for i in fr.nparams {
        let x = p.lists[fr.params + i];
        if kind > 0 && uses_kind(p, x, kind) { return true; }
        if name >= 0 && uses_name(p, es, x, name) { return true; }
    }
    if fr.expr >= 0 {
        if kind > 0 && uses_kind(p, fr.expr, kind) { return true; }
        if name >= 0 && uses_name(p, es, fr.expr, name) { return true; }
    }
    for i in fr.nbody {
        let x = p.lists[fr.body + i];
        if kind > 0 && uses_kind(p, x, kind) { return true; }
        if name >= 0 && uses_name(p, es, x, name) { return true; }
    }
    return false;
}

// Combined single-pass scan over a function AST collecting:
// bit 0: may capture (nested func/class/with/await/yield)
// bit 1: references `arg_name` (A_ARGUMENTS)
// bit 2: contains var or function decl (needs collect_vars)
recursive fn scan_fn_node(p: const Ps&, id: i64, arg_name: i64, want: i64, acc: i64) -> i64 {
    if id < 0 || (acc & want) == want { return acc; }
    let n = p.nodes[id];
    var m = acc;
    if n.k == N_IDENT {
        if (want & 2) != 0 && n.a == arg_name { m = m | 2; }
        if n.a == A_EVAL { m = m | (want & 3); }
        return m;
    }
    if n.k == N_FUNC || n.k == N_FUNC_DECL {
        m = m | 1;
        if n.k == N_FUNC_DECL { m = m | 4; }
        if (want & 2) != 0 && (m & 2) == 0 {
            let fr = p.funcs[n.a];
            if (fr.flags & FN_ARROW) != 0 {
                for i in fr.nparams { m = scan_fn_node(p, p.lists[fr.params + i], arg_name, 2, m); if (m & 2) != 0 { break; } }
                if (m & 2) == 0 && fr.expr >= 0 { m = scan_fn_node(p, fr.expr, arg_name, 2, m); }
                if (m & 2) == 0 { for i in fr.nbody { m = scan_fn_node(p, p.lists[fr.body + i], arg_name, 2, m); if (m & 2) != 0 { break; } } }
            }
        }
        return m;
    }
    if n.k == N_CLASS || n.k == N_CLASS_DECL {
        m = m | 1;
        if (want & 2) != 0 && (m & 2) == 0 {
            m = scan_fn_node(p, n.b, arg_name, 2, m);
            if (m & 2) == 0 {
                for i in n.d {
                    let cm = p.nodes[p.lists[n.c + i]];
                    if (cm.f & 2) != 0 { m = scan_fn_node(p, cm.a, arg_name, 2, m); if (m & 2) != 0 { break; } }
                }
            }
        }
        return m;
    }
    match n.k {
        N_NUM, N_STR, N_REGEX, N_THIS, N_SUPER, N_NEW_TARGET, N_NULL, N_TRUE, N_FALSE,
        N_UNDEF_LIT, N_IMPORT_META, N_EMPTY, N_DEBUGGER, N_BREAK, N_CONTINUE => { return m; },
        N_WITH => {
            m = m | 1;
            m = scan_fn_node(p, n.a, arg_name, want, m);
            return scan_fn_node(p, n.b, arg_name, want, m);
        },
        N_AWAIT, N_YIELD => {
            m = m | 1;
            return scan_fn_node(p, n.a, arg_name, want, m);
        },
        N_TEMPLATE => {
            for i in n.d { m = scan_fn_node(p, p.lists[n.c + i], arg_name, want, m); if (m & want) == want { return m; } }
            return m;
        },
        N_TAGGED, N_WHILE, N_DO, N_INDEX, N_ASSIGN_PAT, N_DECL => {
            m = scan_fn_node(p, n.a, arg_name, want, m);
            return scan_fn_node(p, n.b, arg_name, want, m);
        },
        N_ARRAY, N_ARRAY_PAT, N_SEQ, N_OBJECT, N_OBJ_PAT, N_BLOCK => {
            for i in n.b { m = scan_fn_node(p, p.lists[n.a + i], arg_name, want, m); if (m & want) == want { return m; } }
            return m;
        },
        N_PROP => {
            m = scan_fn_node(p, n.a, arg_name, want, m);
            m = scan_fn_node(p, n.b, arg_name, want, m);
            if n.c == PK_SHORTHAND_INIT { m = scan_fn_node(p, n.d, arg_name, want, m); }
            return m;
        },
        N_CALL, N_NEW => {
            m = scan_fn_node(p, n.a, arg_name, want, m);
            for i in n.c { m = scan_fn_node(p, p.lists[n.b + i], arg_name, want, m); if (m & want) == want { return m; } }
            return m;
        },
        N_VAR => {
            if n.a == 0 { m = m | 4; }
            for i in n.c { m = scan_fn_node(p, p.lists[n.b + i], arg_name, want, m); if (m & want) == want { return m; } }
            return m;
        },
        N_SWITCH, N_CASE => {
            m = scan_fn_node(p, n.a, arg_name, want, m);
            for i in n.c { m = scan_fn_node(p, p.lists[n.b + i], arg_name, want, m); if (m & want) == want { return m; } }
            return m;
        },
        N_UNARY, N_UPDATE, N_LABELED => { return scan_fn_node(p, n.b, arg_name, want, m); },
        N_BINARY, N_LOGICAL, N_ASSIGN => {
            m = scan_fn_node(p, n.b, arg_name, want, m);
            return scan_fn_node(p, n.c, arg_name, want, m);
        },
        N_DOT, N_CHAIN, N_PAREN, N_SPREAD, N_REST, N_RETURN, N_THROW, N_EXPR => {
            return scan_fn_node(p, n.a, arg_name, want, m);
        },
        N_IF, N_COND, N_FOR_IN, N_FOR_OF => {
            m = scan_fn_node(p, n.a, arg_name, want, m);
            m = scan_fn_node(p, n.b, arg_name, want, m);
            return scan_fn_node(p, n.c, arg_name, want, m);
        },
        N_FOR, N_TRY => {
            m = scan_fn_node(p, n.a, arg_name, want, m);
            m = scan_fn_node(p, n.b, arg_name, want, m);
            m = scan_fn_node(p, n.c, arg_name, want, m);
            return scan_fn_node(p, n.d, arg_name, want, m);
        },
        _ => { return m | 1 | 4; },
    }
}

fn fn_scan_info(p: const Ps&, fi: i64, arg_name: i64, want: i64) -> i64 {
    let fr = p.funcs[fi];
    var m: i64 = 0;
    for i in fr.nparams { m = scan_fn_node(p, p.lists[fr.params + i], arg_name, want, m); if (m & want) == want { return m; } }
    if fr.expr >= 0 { m = scan_fn_node(p, fr.expr, arg_name, want, m); }
    else {
        for i in fr.nbody { m = scan_fn_node(p, p.lists[fr.body + i], arg_name, want, m); if (m & want) == want { return m; } }
    }
    return m;
}

recursive fn declare_params(c: Cs&, p: const Ps&, es: const Es&, id: i64, s: i64, once: bool) {
    if id < 0 { return; }
    let n = p.nodes[id];
    match n.k {
        N_IDENT => {
            check_name(c, es, n.a);
            let ex = scope_find(c, s, n.a);
            if once && ex >= 0 && c.binds[ex].kind == BK_PARAM { cs_error(c, "Duplicate parameter name not allowed in this context"); }
            let b = declare(c, s, n.a, BK_PARAM);
            c.binds[b].kind = BK_PARAM;
            if once { c.binds[b].tdz = TDZ_BEFORE; }
        },
        N_ASSIGN_PAT, N_REST => { declare_params(c, p, es, n.a, s, once); },
        N_ARRAY_PAT => { for i in n.b { declare_params(c, p, es, p.lists[n.a + i], s, once); } },
        N_OBJ_PAT => { for i in n.b { declare_params(c, p, es, p.nodes[p.lists[n.a + i]].b, s, once); } },
        _ => {},
    }
}
// What a function does with its arguments object and its parameters, `names`:
const AU_PARAM: i64 = 1; // assigns to a parameter
const AU_READ: i64 = 2;  // reads elements
const AU_WRITE: i64 = 4; // writes them, or hands the object to code that could
recursive fn arg_uses(p: const Ps&, es: const Es&, id: i64, names: const dictionary<i64, bool>&, inner: bool) -> i64 {
    if id < 0 { return 0; }
    let n = p.nodes[id];
    var m: i64 = 0;
    match n.k {
        N_IDENT => { return if n.a == A_ARGUMENTS && !inner { AU_WRITE } else { 0 }; },
        N_NUM, N_STR, N_REGEX, N_THIS, N_SUPER, N_NEW_TARGET, N_NULL, N_TRUE, N_FALSE, N_UNDEF_LIT, N_IMPORT_META, N_EMPTY, N_DEBUGGER, N_BREAK, N_CONTINUE => { return 0; },
        N_FUNC, N_FUNC_DECL => {
            let fr = p.funcs[n.a];
            if n.k == N_FUNC_DECL && names.contains(fr.name) { m = AU_PARAM; }
            let own = inner || (fr.flags & FN_ARROW) == 0;
            for i in fr.nparams { m = m | arg_uses(p, es, p.lists[fr.params + i], names, own); }
            m = m | arg_uses(p, es, fr.expr, names, own);
            for i in fr.nbody { m = m | arg_uses(p, es, p.lists[fr.body + i], names, own); }
            return m;
        },
        N_CLASS, N_CLASS_DECL => {
            let cn = if n.k == N_CLASS { n } else { p.nodes[n.a] };
            m = arg_uses(p, es, cn.b, names, inner);
            for i in cn.d {
                let cm = p.nodes[p.lists[cn.c + i]];
                m = m | arg_uses(p, es, cm.a, names, inner) | arg_uses(p, es, cm.b, names, true);
            }
            return m;
        },
        N_DOT => {
            if !inner && n.b == A_LENGTH && p.nodes[n.a].k == N_IDENT { return 0; }
            return arg_uses(p, es, n.a, names, inner);
        },
        N_INDEX => {
            m = arg_uses(p, es, n.b, names, inner);
            if !inner && p.nodes[n.a].k == N_IDENT && p.nodes[n.a].a == A_ARGUMENTS { return m | AU_READ; }
            return m | arg_uses(p, es, n.a, names, inner);
        },
        N_SPREAD => {
            if !inner && p.nodes[n.a].k == N_IDENT && p.nodes[n.a].a == A_ARGUMENTS { return AU_READ; }
            return arg_uses(p, es, n.a, names, inner);
        },
        N_CALL, N_NEW => {
            m = arg_uses(p, es, n.a, names, inner);
            let f = p.nodes[n.a];
            // f.apply(x, arguments) and a.slice.call(arguments) only read it.
            var reads: i64 = -1;
            if n.k == N_CALL && f.k == N_DOT {
                if str_eq_ascii(es, f.b, "apply") { reads = 1; }
                let g = p.nodes[f.a];
                if str_eq_ascii(es, f.b, "call") && g.k == N_DOT && str_eq_ascii(es, g.b, "slice") { reads = 0; }
            }
            if f.k == N_IDENT && f.a == A_EVAL { m = m | AU_PARAM | AU_WRITE; }
            for i in n.c {
                let u = arg_uses(p, es, p.lists[n.b + i], names, inner);
                m = m | (if i == reads && p.nodes[p.lists[n.b + i]].k == N_IDENT && u != 0 { AU_READ } else { u });
            }
            return m;
        },
        N_ASSIGN => { return arg_target(p, es, n.b, names, inner) | arg_uses(p, es, n.c, names, inner); },
        N_UPDATE => { return arg_target(p, es, n.b, names, inner); },
        N_UNARY => { return if n.a == 202 { arg_target(p, es, n.b, names, inner) } else { arg_uses(p, es, n.b, names, inner) }; },
        N_DECL => { return (if n.b >= 0 || p.nodes[n.a].k != N_IDENT { arg_target(p, es, n.a, names, inner) } else { 0 }) | arg_uses(p, es, n.b, names, inner); },
        N_FOR_IN, N_FOR_OF => {
            if p.nodes[n.a].k == N_VAR {
                let v = p.nodes[n.a];
                for i in v.c { m = m | arg_target(p, es, p.nodes[p.lists[v.b + i]].a, names, inner); }
            } else { m = arg_target(p, es, n.a, names, inner); }
            return m | arg_uses(p, es, n.b, names, inner) | arg_uses(p, es, n.c, names, inner);
        },
        N_TEMPLATE => { for i in n.d { m = m | arg_uses(p, es, p.lists[n.c + i], names, inner); } return m; },
        N_ARRAY, N_SEQ, N_OBJECT, N_BLOCK => { for i in n.b { m = m | arg_uses(p, es, p.lists[n.a + i], names, inner); } return m; },
        N_ARRAY_PAT, N_OBJ_PAT => { return arg_target(p, es, id, names, inner); },
        N_PROP => { return arg_uses(p, es, n.a, names, inner) | arg_uses(p, es, n.b, names, inner) | (if n.c == PK_SHORTHAND_INIT { arg_uses(p, es, n.d, names, inner) } else { 0 }); },
        N_VAR => { for i in n.c { m = m | arg_uses(p, es, p.lists[n.b + i], names, inner); } return m; },
        N_SWITCH, N_CASE => {
            m = arg_uses(p, es, n.a, names, inner);
            for i in n.c { m = m | arg_uses(p, es, p.lists[n.b + i], names, inner); }
            return m;
        },
        N_LABELED => { return arg_uses(p, es, n.b, names, inner); },
        N_BINARY, N_LOGICAL => { return arg_uses(p, es, n.b, names, inner) | arg_uses(p, es, n.c, names, inner); },
        N_TAGGED, N_WHILE, N_DO, N_ASSIGN_PAT => { return arg_uses(p, es, n.a, names, inner) | arg_uses(p, es, n.b, names, inner); },
        N_CHAIN, N_PAREN, N_REST, N_RETURN, N_THROW, N_EXPR, N_AWAIT, N_YIELD => { return arg_uses(p, es, n.a, names, inner); },
        N_IF, N_COND => { return arg_uses(p, es, n.a, names, inner) | arg_uses(p, es, n.b, names, inner) | arg_uses(p, es, n.c, names, inner); },
        N_FOR, N_TRY => {
            return arg_uses(p, es, n.a, names, inner) | arg_uses(p, es, n.b, names, inner) | arg_uses(p, es, n.c, names, inner) | arg_uses(p, es, n.d, names, inner);
        },
        // with, and anything else: the names in it can be anything.
        _ => { return AU_PARAM | AU_WRITE; },
    }
}
// The same for something that is assigned to.
recursive fn arg_target(p: const Ps&, es: const Es&, id: i64, names: const dictionary<i64, bool>&, inner: bool) -> i64 {
    if id < 0 { return 0; }
    let n = p.nodes[id];
    var m: i64 = 0;
    match n.k {
        N_IDENT => { return (if names.contains(n.a) { AU_PARAM } else { 0 }) | (if n.a == A_ARGUMENTS && !inner { AU_WRITE } else { 0 }); },
        N_PAREN, N_REST, N_SPREAD => { return arg_target(p, es, n.a, names, inner); },
        N_ASSIGN_PAT => { return arg_target(p, es, n.a, names, inner) | arg_uses(p, es, n.b, names, inner); },
        N_ARRAY_PAT => { for i in n.b { m = m | arg_target(p, es, p.lists[n.a + i], names, inner); } return m; },
        N_OBJ_PAT => {
            for i in n.b {
                let pr = p.nodes[p.lists[n.a + i]];
                m = m | arg_uses(p, es, pr.a, names, inner) | arg_target(p, es, pr.b, names, inner);
            }
            return m;
        },
        N_DOT => { return arg_uses(p, es, n.a, names, inner); },
        N_INDEX => { return arg_uses(p, es, n.a, names, inner) | arg_uses(p, es, n.b, names, inner); },
        _ => { return AU_PARAM | AU_WRITE; },
    }
}
// Share the parameters of a sloppy function with its arguments object. An
// assignment to a parameter also goes to its element, and where the elements
// can change, they are what the parameters read.
fn share_args(c: Cs&, p: const Ps&, es: Es&, fi: i64, t: i64, s: i64) {
    let fr = p.funcs[fi];
    if fr.nparams == 0 || fr.nparams > 30 { return; }
    var names = dictionary<i64, bool> {};
    for i in fr.nparams { names.insert(p.nodes[p.lists[fr.params + i]].a, true); }
    var m: i64 = 0;
    for i in fr.nbody { m = m | arg_uses(p, es, p.lists[fr.body + i], names, false); }
    if (m & AU_WRITE) == 0 && (m & (AU_PARAM | AU_READ)) != (AU_PARAM | AU_READ) { return; }
    let slot = c.scopes[s].nslots;
    c.scopes[s].nslots += 1;
    c.scopes[s].arg_slot = slot as i32;
    c.scopes[s].arg_load = (m & AU_WRITE) != 0;
    var mask: i64 = 0;
    for i in fr.nparams {
        // Of two parameters with one name, the last is the variable.
        let b = scope_find(c, s, p.nodes[p.lists[fr.params + i]].a);
        if b < 0 || c.binds[b].soft != BS_HARD { continue; }
        if c.binds[b].arg >= 0 { mask = mask & ~((1 as i64) << c.binds[b].arg); }
        c.binds[b].arg = i as i32;
        mask = mask | ((1 as i64) << i);
    }
    emit3(c, OP_ARG_MAP, es.tmpls[t].args_slot as i64, slot, mask);
}
// Compile a function record into a template; returns template id.
recursive fn compile_function(c: Cs&, p: const Ps&, es: Es&, fi: i64) -> i64 {
    let fr = p.funcs[fi];
    let t = es.tmpls.len;
    es.tmpls.push(Tmpl { world: es.compile_world as i32 });
    es.tmpl_tier.push(0);
    var tf: i64 = 0;
    if (fr.flags & FN_ARROW) != 0 { tf = tf | TF_ARROW; }
    if (fr.flags & FN_ASYNC) != 0 { tf = tf | TF_ASYNC; }
    if (fr.flags & FN_GEN) != 0 { tf = tf | TF_GEN; }
    if (fr.flags & FN_CTOR) != 0 { tf = tf | TF_CTOR; }
    if (fr.flags & FN_DERIVED) != 0 { tf = tf | TF_DERIVED; }
    if (fr.flags & FN_GETTER) != 0 { tf = tf | TF_GETTER; }
    if (fr.flags & FN_SETTER) != 0 { tf = tf | TF_SETTER; }
    if (fr.flags & (FN_METHOD | FN_GETTER | FN_SETTER)) != 0 && (fr.flags & FN_CTOR) == 0 { tf = tf | TF_METHOD; }
    let parent_strict = c.fctx.len > 0 && (es.tmpls[c.fctx[c.fctx.len - 1].tmpl].flags & TF_STRICT) != 0;
    if (fr.flags & FN_STRICT) != 0 || parent_strict || (fr.flags & (FN_METHOD | FN_CTOR)) != 0 { tf = tf | TF_STRICT; }
    let mark = c.code.len;
    let marks = c.mark_pc.len;
    c.nfns += 1;
    c.fctx.push(FnCtx { fi: fi, code_mark: mark, scope: -1, targets_mark: c.targets.len, tmpl: t, flags: fr.flags, inner: c.nfns });
    es.tmpls[t].flags = tf as u16;
    let arrow = (fr.flags & FN_ARROW) != 0;
    let mod_body = (fr.flags & FN_MODULE_BODY) != 0;
    var want: i64 = 0;
    if (fr.flags & (FN_ASYNC | FN_GEN)) == 0 { want = want | 1; }
    if !arrow { want = want | 2; }
    if !mod_body && fr.expr < 0 { want = want | 4; }
    let finfo: i64 = (fr.scan as i64) & want;
    let s = push_scope(c, true, true);
    c.scopes[s].arrow = arrow;
    if (fr.flags & (FN_ASYNC | FN_GEN)) == 0 && (finfo & 1) == 0 { c.scopes[s].flat_ok = true; }
    c.fctx[c.fctx.len - 1].scope = s;
    // pseudo bindings
    if !arrow {
        let b_this = declare(c, s, A_THIS_PSEUDO, BK_PSEUDO);
        es.tmpls[t].this_slot = c.binds[b_this].slot as i16;
        let b_nt = declare(c, s, A_NEWTARGET_PSEUDO, BK_PSEUDO);
        es.tmpls[t].newtarget_slot = c.binds[b_nt].slot as i16;
        let b_home = declare(c, s, A_HOME_PSEUDO, BK_PSEUDO);
        es.tmpls[t].home_slot = c.binds[b_home].slot as i16;
        let b_fn = declare(c, s, A_FN_PSEUDO, BK_PSEUDO);
        es.tmpls[t].func_slot = c.binds[b_fn].slot as i16;
        if (finfo & 2) != 0 {
            let b_args = declare(c, s, A_ARGUMENTS, BK_VAR);
            c.binds[b_args].soft = BS_ARGS;
            es.tmpls[t].args_slot = c.binds[b_args].slot as i32;
        }
    }
    // self-name for named function expressions
    if (fr.flags & FN_EXPR) != 0 && fr.name >= 0 {
        let b_self = declare(c, s, fr.name, BK_FUNC);
        c.binds[b_self].soft = BS_SELF;
        es.tmpls[t].self_slot = c.binds[b_self].slot as i16;
    }
    // Distinct simple parameters occupy a consecutive range. A duplicate
    // name or a collision with a pseudo binding must keep the normal prologue.
    let first_param = c.scopes[s].nslots;
    var direct = fr.nparams == fr.length;
    var params_once = arrow || (tf & (TF_STRICT | TF_METHOD)) != 0;
    for i in fr.nparams { if p.nodes[p.lists[fr.params + i]].k != N_IDENT { params_once = true; } }
    for i in fr.nparams {
        let x = p.lists[fr.params + i];
        if p.nodes[x].k != N_IDENT { direct = false; }
        declare_params(c, p, es, x, s, params_once);
    }
    // The arguments object's callee descriptor depends on the parameter
    // syntax even when duplicate bindings need the bytecode prologue.
    if direct { es.tmpls[t].flags = es.tmpls[t].flags | TF_SIMPLE_PARAMS as u16; }
    if c.scopes[s].nslots - first_param != fr.nparams { direct = false; }
    if direct { es.tmpls[t].param_start = first_param as i16; }
    // vars & function-level lexicals
    let body_binds = c.binds.len;
    c.scopes[s].body_binds = body_binds as i32;
    if !mod_body {
        if (finfo & 4) != 0 {
            for i in fr.nbody { collect_vars(c, p, es, p.lists[fr.body + i], s); }
        }
        collect_lexical(c, p, es, fr.body, fr.nbody, s, true);
    }
    // Destructuring, defaults, rest or aliased slots need bytecode.
    if !direct { hide_body(c, s, body_binds, true); }
    if !direct { for i in fr.nparams {
        let x = p.lists[fr.params + i];
        if p.nodes[x].k == N_REST {
            emit1(c, OP_REST_ARGS, i);
            compile_pattern(c, p, es, p.nodes[x].a, 1);
        } else {
            emit1(c, OP_ARG, i);
            compile_pattern(c, p, es, x, 1);
        }
    } }
    if (es.tmpls[t].flags & TF_SIMPLE_PARAMS) != 0 && !arrow && (finfo & 2) != 0 && !strict_here(c, es) { share_args(c, p, es, fi, t, s); }
    if (fr.flags & FN_CTOR) != 0 && (fr.flags & FN_DERIVED) == 0 && c.fctx.len >= 1 {
        // base constructor: initialize fields
        emit_load_name(c, es, A_FN_PSEUDO);
        emit_this(c, es);
        emit(c, OP_INIT_FIELDS);
    }
    if !direct { hide_body(c, s, body_binds, false); }
    tdz_params_done(c, s);
    if (fr.flags & FN_GEN) != 0 { emit(c, OP_GEN_START); }
    tdz_begin(c, es, s);
    if !mod_body && (finfo & 4) != 0 { hoist_functions(c, p, es, fr.body, fr.nbody); }
    if fr.expr >= 0 {
        compile_expr(c, p, es, fr.expr);
        emit(c, OP_RETURN);
    } else {
        let has_u, async_u = using_info(p, fr.body, fr.nbody);
        if has_u {
            let dslot = c.scopes[s].nslots;
            c.scopes[s].nslots += 1;
            c.scopes[s].disp_slot = dslot;
            c.scopes[s].disp_async = async_u;
            begin_dispose(c, es, s);
        }
        compile_block_list(c, p, es, fr.body, fr.nbody);
        if has_u { end_dispose(c, s); }
        emit(c, OP_RET_UNDEF);
    }
    tdz_end(c, s);
    record_debug_scopes(c, es, t, s);
    pop_scope(c);
    // move code into es.code
    let start = code_done(c, es, mark, marks);
    if c.fctx[c.fctx.len - 1].inner == c.nfns && (tf & (TF_ASYNC | TF_GEN)) == 0 { es.tmpls[t].flags = es.tmpls[t].flags | TF_CLOSED as u16; }
    c.fctx.pop();
    es.tmpls[t].code_start = start as i32;
    es.tmpls[t].code_len = (es.code.len - start) as i32;
    es.tmpls[t].nparams = fr.length as i32;
    es.tmpls[t].nslots = c.scopes[s].nslots as i32;
    es.tmpls[t].name = fr.name as i32;
    es.tmpls[t].src_start = fr.src_start as i32;
    es.tmpls[t].src_end = fr.src_end as i32;
    return t;
}

// Class: leaves constructor on the stack.
recursive fn compile_class(c: Cs&, p: const Ps&, es: Es&, id: i64, name: i64) {
    let n = p.nodes[id];
    // class scope with inner name binding
    let s = push_scope(c, false, true);
    var inner_name: i64 = -1;
    if n.a >= 0 { inner_name = declare(c, s, n.a, BK_CONST); }
    emit1(c, OP_PUSH_ENV, 0);
    let slots = c.code.len - 1;
    push_target(c, -1, 4, false);
    // The heritage expression can still see an enclosing class's names.
    if n.b >= 0 {
        if inner_name >= 0 { c.binds[inner_name].tdz = TDZ_BEFORE; }
        compile_expr(c, p, es, n.b);
        if inner_name >= 0 { c.binds[inner_name].tdz = TDZ_DONE; }
    }
    // Reserve all slots before compiling any member, including forward
    // references. A getter and its setter use the same private name.
    for i in n.d {
        let m = p.nodes[p.lists[n.c + i]];
        if (m.f & 4) != 0 { declare(c, s, p.nodes[m.a].a, BK_CONST); }
    }
    c.code[slots] = c.scopes[s].nslots;
    var next_slot = if inner_name >= 0 { 1 } else { 0 };
    for i in n.d {
        let m = p.nodes[p.lists[n.c + i]];
        if (m.f & 4) == 0 { continue; }
        let spelling = p.nodes[m.a].a;
        let slot = c.binds[scope_find(c, s, spelling)].slot;
        if slot < next_slot { continue; }
        next_slot = slot + 1;
        emit2(c, OP_PRIVATE_NAME, spelling, if m.c == CM_FIELD { 1 } else { 2 });
        emit2(c, OP_SET_VAR, 0, slot);
        emit(c, OP_POP);
    }
    var has_fields = false;
    var ctor_m: i64 = -1;
    for i in n.d {
        let m = p.nodes[p.lists[n.c + i]];
        if (m.c == CM_FIELD || (m.f & 4) != 0) && (m.f & 1) == 0 { has_fields = true; }
        if m.d == 1 { ctor_m = p.lists[n.c + i]; }
    }
    var ctor_t: i64 = -1;
    if ctor_m >= 0 {
        ctor_t = compile_function(c, p, es, p.nodes[p.nodes[ctor_m].b].a);
    } else {
        ctor_t = default_ctor(c, es, n.b >= 0, has_fields);
        c.nfns += 1;
    }
    var nm = name;
    if n.a >= 0 { nm = n.a; }
    if nm < 0 { nm = A_EMPTY; }
    es.tmpls[ctor_t].name = nm as i32;
    es.tmpls[ctor_t].src_start = (p.base + n.pos) as i32;
    es.tmpls[ctor_t].src_end = (p.nodes[id].end + p.base) as i32;
    var has_super: i64 = 0;
    if n.b >= 0 { has_super = 1; }
    emit3(c, OP_CLASS, ctor_t, has_super, nm);
    // stack: ctor proto
    if inner_name >= 0 {
        emit(c, OP_SWAP);
        emit2(c, OP_SET_VAR, 0, c.binds[inner_name].slot);
        emit(c, OP_SWAP);
    }
    // Install private methods before running any field initializers.
    for pass in 2 { for i in n.d {
        let mi = p.lists[n.c + i];
        let m = p.nodes[mi];
        if m.d == 1 { continue; }
        if (pass == 0) != ((m.f & 4) != 0 && m.c != CM_FIELD) { continue; }
        let is_static = (m.f & 1) != 0;
        let computed = (m.f & 2) != 0;
        var st: i64 = 0;
        if is_static { st = 1; }
        if m.c == CM_STATIC_BLOCK {
            compile_expr(c, p, es, m.b);
            emit(c, OP_CLASS_STATIC_BLOCK);
            continue;
        }
        if (m.f & 4) != 0 { load_plain(c, p.nodes[m.a].a); }
        else {
            if computed && inner_name >= 0 { c.binds[inner_name].tdz = TDZ_BEFORE; }
            compile_key(c, p, es, m.a, computed);
            if inner_name >= 0 { c.binds[inner_name].tdz = TDZ_DONE; }
        }
        if m.c == CM_FIELD {
            if m.b >= 0 {
                let t = compile_function(c, p, es, p.nodes[m.b].a);
                emit1(c, OP_CLOSURE, t);
            } else {
                emit(c, OP_UNDEF);
            }
            emit1(c, OP_CLASS_FIELD, st);
            continue;
        }
        let t = compile_function(c, p, es, p.nodes[m.b].a);
        emit1(c, OP_CLOSURE, t);
        emit2(c, OP_CLASS_METHOD, m.c, st);
    } }
    emit(c, OP_POP); // proto
    emit(c, OP_POP_ENV);
    c.targets.pop();
    pop_scope(c);
}


fn default_ctor(c: Cs&, es: Es&, derived: bool, has_fields: bool) -> i64 {
    let t = es.tmpls.len;
    var flags = TF_CTOR | TF_STRICT;
    if derived { flags = flags | TF_DERIVED; }
    es.tmpls.push(Tmpl { flags: flags as u16 });
    es.tmpl_tier.push(0);
    let start = es.code.len;
    // slots: this, newtarget, home, fn
    es.tmpls[t].this_slot = 0;
    es.tmpls[t].newtarget_slot = 1;
    es.tmpls[t].home_slot = 2;
    es.tmpls[t].func_slot = 3;
    es.tmpls[t].nslots = 4;
    if derived {
        code_push(es, OP_DEFAULT_SUPER);
    } else {
        code_push(es, OP_GET_VAR); code_push(es, 0); code_push(es, 3);
        code_push(es, OP_GET_VAR); code_push(es, 0); code_push(es, 0);
        code_push(es, OP_INIT_FIELDS);
    }
    code_push(es, OP_RET_UNDEF);
    es.tmpls[t].code_start = start as i32;
    es.tmpls[t].code_len = (es.code.len - start) as i32;
    return t;
}


// Compile a whole script (global code). Returns template id.
fn fixed_global(es: Es&, world: i64, name: i64) -> bool {
    let owner = if world_off(world) != 0 { world_iso(es, world) } else { realm_global(es, world) };
    let pr = if owner < 0 { -1 } else { own(es, owner, name) };
    return pr >= 0 && (es.props[pr].flags & PF_CONF) == 0;
}
// Whether the script of template `t`, compiled for another world, can declare
// its names in this one. They are at the start of its code.
fn script_fits(es: Es&, t: i64, world: i64) -> bool {
    var pc: i64 = es.tmpls[t].code_start;
    loop {
        match es.code[pc] as i64 {
            OP_DECL_GVAR => {
                if es.global_lex.contains(lex_key(world, code_operand(es, pc + 1))) { return false; }
                pc += 2;
            },
            OP_CONST => {
                if es.code[pc + 2] as i64 != OP_DECL_GLEX { return true; }
                let name = code_operand(es, pc + 3) >> 1;
                if es.global_lex.contains(lex_key(world, name)) || fixed_global(es, world, name) { return false; }
                pc += 4;
            },
            OP_CLOSURE => {
                if es.code[pc + 2] as i64 != OP_SET_GLOBAL || code_operand(es, pc + 4) != 2 { return true; }
                if es.global_lex.contains(lex_key(world, code_operand(es, pc + 3))) { return false; }
                pc += 6;
            },
            _ => { return true; },
        }
    }
    return true;
}
// Whether eval of the same text would keep some of its names to itself.
fn script_owns_names(es: const Es&, t: i64) -> bool {
    if (es.tmpls[t].flags & TF_STRICT) != 0 { return true; }
    var pc: i64 = es.tmpls[t].code_start;
    while es.code[pc] as i64 == OP_DECL_GVAR { pc += 2; }
    return es.code[pc] as i64 == OP_CONST && es.code[pc + 2] as i64 == OP_DECL_GLEX;
}
fn compile_script(c: Cs&, p: const Ps&, es: Es&, fi: i64, eval_mode: bool) -> i64 {
    c.base = p.base;
    init_compiler_atoms(es);
    init_checks(c, es);
    let fr = p.funcs[fi];
    let t = es.tmpls.len;
    es.tmpls.push(Tmpl { world: es.compile_world as i32 });
    es.tmpl_tier.push(0);
    var tf: i64 = 0;
    if (fr.flags & FN_STRICT) != 0 { tf = TF_STRICT; }
    if (fr.flags & FN_ASYNC) != 0 { tf = tf | TF_ASYNC; }
    es.tmpls[t].flags = tf as u16;
    let mark = c.code.len;
    let marks = c.mark_pc.len;
    c.fctx.push(FnCtx { fi: fi, code_mark: mark, scope: -1, targets_mark: c.targets.len, tmpl: t, flags: fr.flags });
    // script scope: names resolve globally
    let s = push_scope(c, true, false);
    c.scopes[s].script = true;
    c.fctx[c.fctx.len - 1].scope = s;
    // declare globals
    let tmp_s = push_scope(c, true, false);
    for i in fr.nbody { collect_vars(c, p, es, p.lists[fr.body + i], tmp_s); }
    let gmark = c.names.len;
    var bi = c.scopes[tmp_s].first_bind;
    // lexical top-level declarations become global lexical bindings
    let lex_s = push_scope(c, true, false);
    collect_lexical(c, p, es, fr.body, fr.nbody, lex_s, true);
    c.lex_scope = lex_s;
    let world = es.compile_world;
    while bi >= 0 {
        let b = c.binds[bi];
        bi = b.next_bind;
        let x = scope_find(c, lex_s, b.name);
        if x >= 0 && c.binds[x].kind != BK_FUNC {
            if b.soft != BS_ANNEX { already(c, es, b.name); }
            continue;
        }
        if !es.redeclare && es.global_lex.contains(lex_key(world, b.name)) {
            if b.soft != BS_ANNEX { already(c, es, b.name); }
            c.once = true;
            continue;
        }
        c.names.push(b.name);
    }
    for gi in gmark..c.names.len { emit1(c, OP_DECL_GVAR, c.names[gi]); }
    c.names.resize(gmark, 0);
    bi = c.scopes[lex_s].first_bind;
    while bi >= 0 {
        let b = c.binds[bi];
        bi = b.next_bind;
        if !es.redeclare && es.global_lex.contains(lex_key(world, b.name)) { already(c, es, b.name); }
        if b.kind == BK_FUNC { continue; }
        if !c.trusted && fixed_global(es, world, b.name) { already(c, es, b.name); }
        if c.trusted { emit(c, OP_UNDEF); }
        else {
            if c.tdz_const < 0 { c.tdz_const = es.consts.len; es.consts.push(PV_TDZ); }
            emit1(c, OP_CONST, c.tdz_const);
        }
        emit1(c, OP_DECL_GLEX, b.name * 2 + (if b.kind == BK_CONST && !c.trusted { 1 } else { 0 }));
    }
    pop_scope(c);
    pop_scope(c);
    // function declarations
    for i in fr.nbody {
        let st = unlabel(p, p.lists[fr.body + i]);
        if p.nodes[st].k != N_FUNC_DECL { continue; }
        let f = p.nodes[st].a;
        let tt = compile_function(c, p, es, f);
        emit1(c, OP_CLOSURE, tt);
        emit2(c, OP_SET_GLOBAL, p.funcs[f].name, 2);
        emit(c, OP_POP);
    }
    // Reserve the first operand slot for the result of the statement list.
    c.result_depth = c.fctx.len;
    emit(c, OP_UNDEF);
    for i in fr.nbody {
        let st = p.lists[fr.body + i];
        let k = p.nodes[st].k;
        if k == N_FUNC_DECL { continue; }
        if k == N_EXPR {
            if !es.loading_prelude && p.nodes[st].pos >= 0 { mark_at(c, p.nodes[st].pos); }
            emit(c, OP_POP);
            compile_expr(c, p, es, p.nodes[st].a);
        } else {
            compile_stmt(c, p, es, st);
        }
    }
    emit(c, OP_RETURN);
    record_debug_scopes(c, es, t, s);
    pop_scope(c);
    let start = code_done(c, es, mark, marks);
    c.fctx.pop();
    es.tmpls[t].code_start = start as i32;
    es.tmpls[t].code_len = (es.code.len - start) as i32;
    es.tmpls[t].src_start = fr.src_start as i32;
    es.tmpls[t].src_end = fr.src_end as i32;
    c.result_depth = -1;
    let _e = eval_mode;
    return t;
}

// Compile direct eval() source with synthetic scopes matching the caller's live Env chain.
fn compile_eval_script(c: Cs&, p: const Ps&, es: Es&, fi: i64, site_id: i64) -> i64 {
    c.base = p.base;
    init_compiler_atoms(es);
    init_checks(c, es);
    let site = if site_id < 0 { EvalSite { start: 0, count: 0, max_hops: -1, strict: false } } else { es.eval_sites[site_id] };
    let fr = p.funcs[fi];
    let strict = site.strict || (fr.flags & FN_STRICT) != 0;
    let t = es.tmpls.len;
    es.tmpls.push(Tmpl { world: es.compile_world as i32 });
    es.tmpl_tier.push(0);
    var tf: i64 = 0;
    if strict { tf = TF_STRICT; }
    es.tmpls[t].flags = tf as u16;
    let mark = c.code.len;
    let marks = c.mark_pc.len;
    c.fctx.push(FnCtx { fi: fi, code_mark: mark, scope: -1, targets_mark: c.targets.len, tmpl: t, flags: fr.flags | (if strict { FN_STRICT } else { 0 }) });
    let ss = push_scope(c, true, false);
    c.scopes[ss].script = true;
    let nhops: i64 = site.max_hops + 1;
    if nhops > 0 {
        let base_s = c.scopes.len;
        for _h in nhops { let _ = push_scope(c, false, true); }
        for k in site.start..(site.start + site.count) {
            let eb = es.eval_binds[k];
            let target_s = base_s + (site.max_hops - eb.hops);
            let bid = add_bind(c, target_s, Binding { name: eb.name, slot: eb.slot, kind: eb.kind, scope: target_s, imported: eb.imported, tdz: if eb.tdz { TDZ_MAYBE } else { TDZ_DONE } });
            if eb.tdz { c.scopes[target_s].tdz_at = 0; }
            if eb.never { c.binds[bid].tdz = TDZ_NEVER; }
            if eb.arg >= 0 {
                c.binds[bid].arg = eb.arg;
                c.scopes[target_s].arg_slot = eb.arg_slot;
                c.scopes[target_s].arg_load = eb.arg_load;
            }
            bind_map_note(c, target_s, eb.name, bid);
        }
    }
    let frame_s = push_scope(c, strict, true);
    if strict {
        for i in fr.nbody { collect_vars(c, p, es, p.lists[fr.body + i], frame_s); }
        collect_lexical(c, p, es, fr.body, fr.nbody, frame_s, true);
    } else {
        collect_lexical(c, p, es, fr.body, fr.nbody, frame_s, false);
    }
    c.fctx[c.fctx.len - 1].scope = frame_s;
    tdz_begin(c, es, frame_s);
    if !strict {
        let tmp_s = push_scope(c, true, false);
        for i in fr.nbody { collect_vars(c, p, es, p.lists[fr.body + i], tmp_s); }
        var gnames: i64[>..] = [];
        for b in c.binds { if b.scope == tmp_s { gnames.push(b.name); } }
        pop_scope(c);
        for g in gnames {
            let _h, _sl, ex = resolve(c, g);
            if ex < 0 { emit1(c, OP_DECL_GVAR, g); }
            else if c.binds[ex].kind == BK_LET || c.binds[ex].kind == BK_CONST || c.binds[ex].kind == BK_CLASS { already(c, es, g); }
        }
    }
    if strict {
        hoist_functions(c, p, es, fr.body, fr.nbody);
    } else {
        for i in fr.nbody {
            let st = unlabel(p, p.lists[fr.body + i]);
            if p.nodes[st].k != N_FUNC_DECL { continue; }
            let f = p.nodes[st].a;
            let tt = compile_function(c, p, es, f);
            emit1(c, OP_CLOSURE, tt);
            emit2(c, OP_SET_GLOBAL, p.funcs[f].name, 2);
            emit(c, OP_POP);
        }
    }
    c.result_depth = c.fctx.len;
    emit(c, OP_UNDEF);
    for i in fr.nbody {
        let st = p.lists[fr.body + i];
        let k = p.nodes[st].k;
        if k == N_FUNC_DECL { continue; }
        if k == N_EXPR {
            emit(c, OP_POP);
            compile_expr(c, p, es, p.nodes[st].a);
        } else {
            compile_stmt(c, p, es, st);
        }
    }
    emit(c, OP_RETURN);
    es.tmpls[t].nslots = c.scopes[frame_s].nslots as i32;
    tdz_end(c, frame_s);
    pop_scope(c);
    for _h in nhops { pop_scope(c); }
    pop_scope(c);
    let start = code_done(c, es, mark, marks);
    c.fctx.pop();
    es.tmpls[t].code_start = start as i32;
    es.tmpls[t].code_len = (es.code.len - start) as i32;
    es.tmpls[t].src_start = fr.src_start as i32;
    es.tmpls[t].src_end = fr.src_end as i32;
    c.result_depth = -1;
    return t;
}

// A module becomes a function of (import.meta, import(), namespaces of its
// requests...) that sets up its scope and returns [body, export getters...]:
// the getters work before the body has run, as cyclic imports need.
fn compile_module(c: Cs&, p: const Ps&, es: Es&, fi: i64) -> i64 {
    c.base = p.base;
    init_compiler_atoms(es);
    init_checks(c, es);
    let fr = p.funcs[fi];
    let t = es.tmpls.len;
    es.tmpls.push(Tmpl { world: es.compile_world as i32 });
    es.tmpl_tier.push(0);
    es.tmpls[t].flags = TF_STRICT as u16;
    let mark = c.code.len;
    let marks = c.mark_pc.len;
    c.fctx.push(FnCtx { fi: fi, code_mark: mark, scope: -1, targets_mark: c.targets.len, tmpl: t, flags: FN_STRICT });
    let s = push_scope(c, true, true);
    c.fctx[c.fctx.len - 1].scope = s;
    let b_this = declare(c, s, A_THIS_PSEUDO, BK_PSEUDO);
    es.tmpls[t].this_slot = c.binds[b_this].slot as i16;
    let b_nt = declare(c, s, A_NEWTARGET_PSEUDO, BK_PSEUDO);
    es.tmpls[t].newtarget_slot = c.binds[b_nt].slot as i16;
    let b_home = declare(c, s, A_HOME_PSEUDO, BK_PSEUDO);
    es.tmpls[t].home_slot = c.binds[b_home].slot as i16;
    let b_fn = declare(c, s, A_FN_PSEUDO, BK_PSEUDO);
    es.tmpls[t].func_slot = c.binds[b_fn].slot as i16;
    let b_meta = declare(c, s, atom(es, "%meta"), BK_CONST);
    let b_import = declare(c, s, atom(es, "%import"), BK_CONST);
    let b_import_source = declare(c, s, atom(es, "%import_source"), BK_CONST);
    module_arg(c, 0, c.binds[b_meta].slot);
    module_arg(c, 1, c.binds[b_import].slot);
    module_arg(c, 2, c.binds[b_import_source].slot);
    let ndeps = p.reqs.len / 2;
    let first = c.scopes[s].nslots;
    c.scopes[s].nslots += ndeps;
    for i in ndeps { module_arg(c, 3 + i, first + i); }
    for m in p.imps {
        let id = add_bind(c, s, Binding { name: m.local, slot: first + m.dep, kind: BK_IMPORT, scope: s, imported: m.name });
        bind_map_note(c, s, m.local, id);
    }
    for i in fr.nbody { collect_vars(c, p, es, p.lists[fr.body + i], s); }
    collect_lexical(c, p, es, fr.body, fr.nbody, s, true);
    init_resources(c, es, s);
    tdz_begin(c, es, s);
    hoist_functions(c, p, es, fr.body, fr.nbody);
    emit(c, OP_NEW_ARRAY);
    let body = compile_function(c, p, es, p.funcs.len - 1);
    emit1(c, OP_CLOSURE, body);
    emit(c, OP_ARRAY_PUSH);
    // Another module can read an export before the body has run.
    tdz_set(c, s, TDZ_DONE, TDZ_MAYBE);
    for x in p.exps {
        if x.get < 0 { continue; }
        let g = compile_function(c, p, es, x.get);
        emit1(c, OP_CLOSURE, g);
        emit(c, OP_ARRAY_PUSH);
    }
    emit(c, OP_RETURN);
    tdz_end(c, s);
    pop_scope(c);
    let start = code_done(c, es, mark, marks);
    c.fctx.pop();
    es.tmpls[t].code_start = start as i32;
    es.tmpls[t].code_len = (es.code.len - start) as i32;
    es.tmpls[t].nslots = c.scopes[s].nslots as i32;
    es.tmpls[t].src_start = fr.src_start as i32;
    es.tmpls[t].src_end = fr.src_end as i32;
    return t;
}
fn module_arg(c: Cs&, i: i64, slot: i64) {
    emit1(c, OP_ARG, i);
    emit2(c, OP_SET_VAR, 0, slot);
    emit(c, OP_POP);
}
