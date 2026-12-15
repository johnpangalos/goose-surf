// WebAssembly modules: reading, checking and translating them to code for the
// machine in es_wasm_run. The interfaces are in web/5-wasm.js.
//
// The machine's stack is of 64-bit slots; a v128 takes two. A function's
// locals start at its base and its operands come after them. Code is numbers:
// an operation and what goes with it. Operations of one byte keep the number
// they have in modules, those after 0xFC, 0xFB and 0xFD get 256, 512 and 1024
// more. A branch target is three numbers: where to, how many slots go along,
// and at which height from the base they land.
import es_typed;

const T_I32: i64 = 1;
const T_I64: i64 = 2;
const T_F32: i64 = 3;
const T_F64: i64 = 4;
const T_V128: i64 = 5;
const T_I8: i64 = 6;
const T_I16: i64 = 7;
const T_FUNCREF: i64 = 17;
const T_EXTERNREF: i64 = 21;
const T_ANYREF: i64 = 25;
const T_EQREF: i64 = 27;
const T_I31: i64 = 28;       // (ref i31)
const T_EXNREF: i64 = 37;
const HT_FUNC: i64 = 0;
const HT_NOFUNC: i64 = 1;
const HT_EXTERN: i64 = 2;
const HT_NOEXTERN: i64 = 3;
const HT_ANY: i64 = 4;
const HT_EQ: i64 = 5;
const HT_I31: i64 = 6;
const HT_STRUCT: i64 = 7;
const HT_ARRAY: i64 = 8;
const HT_NONE: i64 = 9;
const HT_EXN: i64 = 10;
const HT_NOEXN: i64 = 11;
const HT_BOT: i64 = 12;

const WO_UNLESS: i64 = 0xE0;  // jump when zero
const WO_JUMP: i64 = 0xE1;
const WO_LGET2: i64 = 0xE3;
const WO_LSET2: i64 = 0xE4;
const WO_LTEE2: i64 = 0xE5;
const WO_DROP2: i64 = 0xE6;
const WO_SELECT2: i64 = 0xE7;
const WO_GGET2: i64 = 0xE8;
const WO_GSET2: i64 = 0xE9;
const WO_CONST2: i64 = 0xEA;

// Register-VM packed u64 opcodes: [op:8 | a:8 | b:8 | c:8 | imm:32]
// The first 64 instructions share a primary dispatch table.
const ROP_MOV: i64 = 0;
const ROP_MOV_I32: i64 = 1;
const ROP_MOV2: i64 = 2;
const ROP_LD32_ADD: i64 = 3;
const ROP_JMP: i64 = 4;
const ROP_BR_NZ: i64 = 5;
const ROP_BR_Z: i64 = 6;
const ROP_BR_TABLE: i64 = 7;
const ROP_RET0: i64 = 8;
const ROP_RET1: i64 = 9;
const ROP_CALL: i64 = 10;
const ROP_SELECT_KK: i64 = 11;
const ROP_STEP_BR_GT_U_I: i64 = 12;
const ROP_SELECT: i64 = 13;
const ROP_BR_LT_S: i64 = 14;
const ROP_STEP_BR_LT_U: i64 = 15;
const ROP_STEP_BR_NE: i64 = 16;
const ROP_BR_LE_S_I: i64 = 17;
const ROP_BR_LE_U: i64 = 18;
const ROP_BR_EQ: i64 = 19;
const ROP_BR_NE: i64 = 20;
const ROP_BR_LT_U: i64 = 21;
const ROP_BR_GT_U: i64 = 22;
const ROP_BR_LE_S: i64 = 23;
const ROP_BR_GE_S: i64 = 24;
const ROP_BR_GE_U: i64 = 25;
const ROP_BR_EQ_I: i64 = 26;
const ROP_BR_NE_I: i64 = 27;
const ROP_BR_LT_U_I: i64 = 28;
const ROP_BR_GT_U_I: i64 = 29;
const ROP_LD32: i64 = 30;
const ROP_LD32_2: i64 = 31;
const ROP_LD32_CHASE: i64 = 32;
const ROP_LD32_DEREF_IDX2: i64 = 33;
const ROP_LD32_IDX0: i64 = 34;
const ROP_LD32_IDX2: i64 = 35;
const ROP_LD8U: i64 = 36;
const ROP_ST32: i64 = 37;
const ROP_ST32_2: i64 = 38;
const ROP_LD32_ADD_ST32: i64 = 39;
const ROP_ST32_IDX2: i64 = 40;
const ROP_CPY32: i64 = 41;
const ROP_I32_XOR_MUL_I: i64 = 42;
const ROP_ST64: i64 = 43;
const ROP_I32_ADD: i64 = 44;
const ROP_I32_SUB: i64 = 45;
const ROP_I32_MUL: i64 = 46;
const ROP_I32_OR: i64 = 47;
const ROP_I32_XOR: i64 = 48;
const ROP_I32_ADD_I: i64 = 49;
const ROP_I32_SUB_I: i64 = 50;
const ROP_I32_RSUB_I: i64 = 51;
const ROP_I32_MUL_I: i64 = 52;
const ROP_I32_AND_I: i64 = 53;
const ROP_I32_OR_I: i64 = 54;
const ROP_I32_SHL_I: i64 = 55;
const ROP_I32_SHR_U_I: i64 = 56;
const ROP_I32_ADD_SHL: i64 = 57;
const ROP_I32_ADD_SHR_U: i64 = 58;
const ROP_I32_SHL_OR: i64 = 59;
const ROP_I32_SHR_U_AND1: i64 = 60;
const ROP_I32_SHR_U_I_AND_I: i64 = 61;
const ROP_I32_REM_U_M: i64 = 62;
const ROP_I32_DIV_U_M: i64 = 63;

// Warm tier (64..127): single 64-entry secondary jump table (call-free)
const ROP_I32_EQ: i64 = 64;
const ROP_I32_NE: i64 = 65;
const ROP_I32_LT_S: i64 = 66;
const ROP_I32_LT_U: i64 = 67;
const ROP_I32_GT_S: i64 = 68;
const ROP_I32_GT_U: i64 = 69;
const ROP_I32_LE_S: i64 = 70;
const ROP_I32_LE_U: i64 = 71;
const ROP_I32_GE_S: i64 = 72;
const ROP_I32_GE_U: i64 = 73;
const ROP_I32_EQ_I: i64 = 74;
const ROP_I32_NE_I: i64 = 75;
const ROP_I32_LT_S_I: i64 = 76;
const ROP_I32_LT_U_I: i64 = 77;
const ROP_I32_GT_S_I: i64 = 78;
const ROP_I32_GT_U_I: i64 = 79;
const ROP_I32_LE_S_I: i64 = 80;
const ROP_I32_LE_U_I: i64 = 81;
const ROP_I32_GE_S_I: i64 = 82;
const ROP_I32_GE_U_I: i64 = 83;
const ROP_I32_EQZ: i64 = 84;
const ROP_I32_AND: i64 = 85;
const ROP_I32_SHL: i64 = 86;
const ROP_I32_SHR_S: i64 = 87;
const ROP_I32_SHR_U: i64 = 88;
const ROP_I32_XOR_I: i64 = 89;
const ROP_I32_SHR_S_I: i64 = 90;
const ROP_LD32_SHL2: i64 = 91;
const ROP_ST32_SHL2: i64 = 92;
const ROP_I32_DIV_S: i64 = 93;
const ROP_I32_DIV_U: i64 = 94;
const ROP_I32_REM_S: i64 = 95;
const ROP_I32_REM_U: i64 = 96;
const ROP_FP_FAST: i64 = 97;
const ROP_CONV_FAST: i64 = 98;
const ROP_I32_CLZ: i64 = 99;
const ROP_I32_CTZ: i64 = 100;
const ROP_I32_POPCNT: i64 = 101;
const ROP_BR_F64_GT: i64 = 102;
const ROP_BR_F64_LT: i64 = 103;
const ROP_I64_ADD: i64 = 104;
const ROP_I64_SUB: i64 = 105;
const ROP_I64_MUL: i64 = 106;
const ROP_I64_AND: i64 = 107;
const ROP_I64_OR: i64 = 108;
const ROP_I64_XOR: i64 = 109;
const ROP_I64_SHL: i64 = 110;
const ROP_I64_SHR_S: i64 = 111;
const ROP_I64_SHR_U: i64 = 112;
const ROP_I64_ADD_I: i64 = 113;
const ROP_I64_SHL_I: i64 = 114;
const ROP_I64_SHR_S_I: i64 = 115;
const ROP_I64_SHR_U_I: i64 = 116;
const ROP_F32_ADD: i64 = 117;
const ROP_F32_SUB: i64 = 118;
const ROP_F32_MUL: i64 = 119;
const ROP_F32_DIV: i64 = 120;
const ROP_F64_ADD: i64 = 121;
const ROP_F64_SUB: i64 = 122;
const ROP_F64_MUL: i64 = 123;
const ROP_F64_DIV: i64 = 124;
const ROP_GGET: i64 = 125;
const ROP_GSET: i64 = 126;
const ROP_MOV_K64: i64 = 127;

// Cold-inline tier (128..181): inline in w_exec (call-free)
const ROP_SELECT_K1: i64 = 128;
const ROP_BR_GT_S: i64 = 129;
const ROP_ST32_IDX0: i64 = 130;
const ROP_BR_LT_S_I: i64 = 131;
const ROP_BR_GT_S_I: i64 = 132;
const ROP_BR_TEST_Z: i64 = 133;
const ROP_BR_LE_U_I: i64 = 134;
const ROP_BR_GE_S_I: i64 = 135;
const ROP_BR_GE_U_I: i64 = 136;
const ROP_SELECT_K2: i64 = 137;
const ROP_CALL_IND: i64 = 138;
const ROP_LD64: i64 = 139;
const ROP_LD16U: i64 = 140;
const ROP_ST8: i64 = 141;
const ROP_LD32_IDX3: i64 = 142;
const ROP_I32_DIV_U_I: i64 = 143;
const ROP_LD8U_IDX0: i64 = 144;
const ROP_I32_REM_U_I: i64 = 145;
const ROP_ST32_I: i64 = 146;
const ROP_I32_EXT8_S: i64 = 147;
const ROP_I32_EXT16_S: i64 = 148;
const ROP_MOV_I64_S: i64 = 149;
const ROP_RETN: i64 = 150;
const ROP_TAIL_CALL: i64 = 151;
const ROP_UNREACH: i64 = 152;
const ROP_LD8S_32: i64 = 153;
const ROP_LD16S_32: i64 = 154;
const ROP_LD8S_64: i64 = 155;
const ROP_LD16S_64: i64 = 156;
const ROP_LD32S_64: i64 = 157;
const ROP_ST16: i64 = 158;
const ROP_ST64_Z: i64 = 159;
const ROP_MEM_SIZE: i64 = 160;
const ROP_MEM_GROW: i64 = 161;
const ROP_I64_DIV_S: i64 = 162;
const ROP_I64_DIV_U: i64 = 163;
const ROP_I64_REM_S: i64 = 164;
const ROP_I64_REM_U: i64 = 165;
const ROP_I64_ROTL: i64 = 166;
const ROP_I64_ROTR: i64 = 167;
const ROP_I64_EQZ: i64 = 168;
const ROP_I64_CMP: i64 = 169;
const ROP_F32_CMP: i64 = 170;
const ROP_F64_EQ: i64 = 171;
const ROP_F64_NE: i64 = 172;
const ROP_F64_LT: i64 = 173;
const ROP_F64_GT: i64 = 174;
const ROP_F64_LE: i64 = 175;
const ROP_F64_GE: i64 = 176;
const ROP_I32_WRAP: i64 = 177;
const ROP_I64_EXT_S: i64 = 178;
const ROP_BR_TEST_NZ: i64 = 179;
const ROP_I32_ROTL: i64 = 180;
const ROP_I32_ROTR: i64 = 181;
const ROP_ZERO2: i64 = 182;
const ROP_ST64_2: i64 = 183;
const ROP_ADD_I_ST32: i64 = 184;

// The WE_COLD exit dispatches less frequent operations outside w_exec.
const ROP_COLD_BASE: i64 = 185;
const ROP_MEM_COPY: i64 = 185;
const ROP_MEM_FILL: i64 = 186;
const ROP_I64_UN: i64 = 187;
const ROP_FP_LIBM: i64 = 188;
const ROP_CONV_SAT: i64 = 189;

fn w_wide(t: i64) -> i64 { if t == T_V128 { return 2; } return 1; }
fn w_slots(es: const Es&, s: i64, n: i64) -> i64 {
    var r = n;
    for i in n { if es.w_pool[s + i] == T_V128 { r += 1; } }
    return r;
}

// ------------------------------------------------------------------ reading
fn w_fail(es: Es&, msg: const u8[:]) {
    if !es.w_bad { es.w_bad = true; es.w_msg.clear(); es.w_msg.append(msg); }
    es.w_pos = es.w_end;
}
fn w_u8(es: Es&) -> i64 {
    if es.w_pos >= es.w_end { w_fail(es, "unexpected end"); return 0; }
    es.w_pos += 1;
    return es.w_src[es.w_pos - 1] as i64;
}
fn w_uleb(es: Es&, bits: i64) -> u64 {
    if es.w_pos < es.w_end {
        let b0 = es.w_src[es.w_pos] as u64;
        if b0 < 128 { es.w_pos += 1; return b0; }
    }
    var r: u64 = 0;
    var sh: i64 = 0;
    loop {
        if es.w_pos >= es.w_end { w_fail(es, "unexpected end"); return 0; }
        let b = es.w_src[es.w_pos] as u64;
        es.w_pos += 1;
        if sh + 7 > bits {
            if (b & 128) != 0 { w_fail(es, "integer representation too long"); return 0; }
            if (b >> ((bits - sh) as! u64)) != 0 { w_fail(es, "integer too large"); return 0; }
        }
        r = r | ((b & 127) << (sh as! u64));
        if b < 128 { return r; }
        sh += 7;
    }
    return r;
}
fn w_sleb(es: Es&, bits: i64) -> i64 {
    if es.w_pos < es.w_end {
        let b0 = es.w_src[es.w_pos] as i64;
        if b0 < 128 {
            es.w_pos += 1;
            if (b0 & 64) != 0 { return b0 - 128; }
            return b0;
        }
    }
    var r: u64 = 0;
    var sh: i64 = 0;
    loop {
        if es.w_pos >= es.w_end { w_fail(es, "unexpected end"); return 0; }
        let b = es.w_src[es.w_pos] as u64;
        es.w_pos += 1;
        if sh + 7 >= bits {
            if (b & 128) != 0 { w_fail(es, "integer representation too long"); return 0; }
            let rest = (b & 127) >> ((bits - sh - 1) as! u64);
            if rest != 0 && rest != (127 as u64) >> ((bits - sh - 1) as! u64) { w_fail(es, "integer too large"); return 0; }
        }
        r = r | ((b & 127) << (sh as! u64));
        sh += 7;
        if b < 128 {
            if (b & 64) != 0 && sh < 64 { r = r | ((18446744073709551615 as u64) << (sh as! u64)); }
            return r as! i64;
        }
    }
    return 0;
}
fn w_u32(es: Es&) -> i64 { return w_uleb(es, 32) as! i64; }
// A count of things that take a byte or more each.
fn w_count(es: Es&) -> i64 {
    let n = w_u32(es);
    if n > es.w_end - es.w_pos { w_fail(es, "unexpected end"); return 0; }
    return n;
}
fn w_utf8_ok(es: const Es&, at: i64, n: i64) -> bool {
    var i = at;
    let e = at + n;
    while i < e {
        let c = es.w_src[i] as i64;
        var more = 0;
        var least = 0;
        var cp = c;
        if c >= 0xF0 { more = 3; least = 0x10000; cp = c & 7; if c > 0xF4 { return false; } }
        else if c >= 0xE0 { more = 2; least = 0x800; cp = c & 15; }
        else if c >= 0xC0 { more = 1; least = 0x80; cp = c & 31; }
        else if c >= 0x80 { return false; }
        if i + more >= e { return false; }
        for k in more {
            let d = es.w_src[i + 1 + k] as i64;
            if (d & 0xC0) != 0x80 { return false; }
            cp = (cp << 6) | (d & 63);
        }
        if cp < least || cp > 0x10FFFF || (cp >= 0xD800 && cp < 0xE000) { return false; }
        i += more + 1;
    }
    return true;
}
fn w_name(es: Es&) -> i64 {
    let n = w_count(es);
    if es.w_bad { return A_EMPTY; }
    if !w_utf8_ok(es, es.w_pos, n) { w_fail(es, "malformed UTF-8 encoding"); return A_EMPTY; }
    es.w_key.clear();
    for i in n { es.w_key.push(es.w_src[es.w_pos + i]); }
    es.w_pos += n;
    let start = es.units.len;
    utf8_to_units(es.units, es.w_key[..]);
    return str_from_tail(es, start);
}

// -------------------------------------------------------------------- types
fn w_mod(es: const Es&) -> WMod { return es.w_mods[es.w_mods.len - 1]; }
fn w_ntypes(es: const Es&) -> i64 { return es.w_tix.len - w_mod(es).types; }
// A module can use legacy try/catch or exception references. The throw
// instruction and tag declarations are common to both encodings.
fn w_exception_mode(es: Es&, mode: i64) {
    if es.v_eh != 0 && es.v_eh != mode { w_fail(es, "mixed exception handling encodings"); }
    es.v_eh = mode;
}
fn w_heap_code(es: Es&, b: i64) -> i64 {
    match b {
        0x70 => { return HT_FUNC; },
        0x73 => { return HT_NOFUNC; },
        0x6F => { return HT_EXTERN; },
        0x72 => { return HT_NOEXTERN; },
        0x6E => { return HT_ANY; },
        0x6D => { return HT_EQ; },
        0x6C => { return HT_I31; },
        0x6B => { return HT_STRUCT; },
        0x6A => { return HT_ARRAY; },
        0x71 => { return HT_NONE; },
        0x69 => { w_exception_mode(es, 2); return HT_EXN; },
        0x74 => { w_exception_mode(es, 2); return HT_NOEXN; },
        _ => { return -1; },
    }
    return -1;
}
fn w_heap(es: Es&) -> i64 {
    let v = w_sleb(es, 33);
    if es.w_bad { return HT_FUNC; }
    if v >= 0 {
        if v >= w_ntypes(es) { w_fail(es, "unknown type"); return HT_FUNC; }
        return 16 + es.w_tix[w_mod(es).types + v];
    }
    let h = w_heap_code(es, v + 128);
    if h < 0 { w_fail(es, "malformed heap type"); return HT_FUNC; }
    return h;
}
fn w_valtype(es: Es&) -> i64 {
    let b = w_u8(es);
    match b {
        0x7F => { return T_I32; },
        0x7E => { return T_I64; },
        0x7D => { return T_F32; },
        0x7C => { return T_F64; },
        0x7B => { return T_V128; },
        0x63 => { let h = w_heap(es); return 17 + 2 * h; },
        0x64 => { let h = w_heap(es); return 16 + 2 * h; },
        _ => {},
    }
    let h = w_heap_code(es, b);
    if h < 0 { w_fail(es, "malformed value type"); return T_I32; }
    return 17 + 2 * h;
}
fn w_reftype(es: Es&) -> i64 {
    let t = w_valtype(es);
    if t < 16 { w_fail(es, "malformed reference type"); return T_FUNCREF; }
    return t;
}
fn w_heap_of(t: i64) -> i64 { return (t - 16) >> 1; }
fn w_null_ok(t: i64) -> bool { return t >= 16 && (t & 1) == 1; }
// A value there is before any is given.
fn w_has_default(t: i64) -> bool { return t < 16 || (t & 1) == 1; }
fn w_type_under(es: const Es&, a: i64, b: i64) -> bool {
    var t = a;
    while t >= 0 { if t == b { return true; } t = es.w_types[t].sup; }
    return false;
}
fn w_heap_under(es: const Es&, a: i64, b: i64) -> bool {
    if a == b || a == HT_BOT { return true; }
    if a >= 16 {
        if b >= 16 { return w_type_under(es, a - 16, b - 16); }
        let k = es.w_types[a - 16].kind;
        if k == 0 { return b == HT_FUNC; }
        if b == HT_ANY || b == HT_EQ { return true; }
        return (k == 1 && b == HT_STRUCT) || (k == 2 && b == HT_ARRAY);
    }
    match a {
        HT_NOFUNC => { return b == HT_FUNC || (b >= 16 && es.w_types[b - 16].kind == 0); },
        HT_NOEXTERN => { return b == HT_EXTERN; },
        HT_NOEXN => { return b == HT_EXN; },
        HT_NONE => { return (b >= HT_ANY && b <= HT_ARRAY) || (b >= 16 && es.w_types[b - 16].kind != 0); },
        HT_I31, HT_STRUCT, HT_ARRAY => { return b == HT_EQ || b == HT_ANY; },
        HT_EQ => { return b == HT_ANY; },
        _ => { return false; },
    }
    return false;
}
fn w_under(es: const Es&, a: i64, b: i64) -> bool {
    if a == b || a == 0 { return true; }
    if a < 16 || b < 16 { return false; }
    if (a & 1) == 1 && (b & 1) == 0 { return false; }
    return w_heap_under(es, w_heap_of(a), w_heap_of(b));
}
fn w_field_type(es: Es&) -> i64 {
    var t: i64 = 0;
    if es.w_pos < es.w_end && es.w_src[es.w_pos] as i64 == 0x78 { es.w_pos += 1; t = T_I8; }
    else if es.w_pos < es.w_end && es.w_src[es.w_pos] as i64 == 0x77 { es.w_pos += 1; t = T_I16; }
    else { t = w_valtype(es); }
    return t;
}
fn w_field(es: Es&, slot: i64) -> i64 {
    let t = w_field_type(es);
    let m = w_u8(es);
    if m > 1 { w_fail(es, "malformed mutability"); }
    es.v_lt.push(t); es.v_lt.push(m); es.v_lt.push(slot);
    return w_wide(t);
}
// Reads a type; its lists go through v_lt, as reading may add to w_pool.
fn w_comp(es: Es&, form: i64, fin: bool, sup: i64) {
    let start = es.w_pool.len;
    es.v_lt.clear();
    if form == 0x60 {
        let np = w_count(es);
        for i in np { if es.w_bad { break; } let t = w_valtype(es); es.v_lt.push(t); }
        let nr = w_count(es);
        for i in nr { if es.w_bad { break; } let t = w_valtype(es); es.v_lt.push(t); }
        es.w_pool.append(es.v_lt[..]);
        es.w_types.push(WType { kind: 0, fin: fin, sup: sup, start: start, np: np, nr: nr });
    } else if form == 0x5F {
        let n = w_count(es);
        var at: i64 = 0;
        for i in n { if es.w_bad { break; } let k = w_field(es, at); at += k; }
        es.w_pool.append(es.v_lt[..]);
        es.w_types.push(WType { kind: 1, fin: fin, sup: sup, start: start, np: n, nr: at });
    } else if form == 0x5E {
        let k = w_field(es, 0);
        es.w_pool.append(es.v_lt[..]);
        es.w_types.push(WType { kind: 2, fin: fin, sup: sup, start: start, np: 1, nr: k });
    } else { w_fail(es, "malformed type form"); }
}
fn w_subtype(es: Es&) {
    var form = w_u8(es);
    var fin = true;
    var sup: i64 = -1;
    if form == 0x50 || form == 0x4F {
        fin = form == 0x4F;
        let n = w_count(es);
        if n > 1 { w_fail(es, "multiple supertypes"); }
        if n == 1 && !es.w_bad {
            let x = w_u32(es);
            if x >= w_ntypes(es) { w_fail(es, "unknown type"); }
            else { sup = es.w_tix[w_mod(es).types + x]; if sup >= es.w_types.len { w_fail(es, "forward use of a supertype"); } }
        }
        form = w_u8(es);
    }
    if es.w_bad { return; }
    w_comp(es, form, fin, sup);
}
fn w_fields_under(es: const Es&, a: i64, b: i64) -> bool {
    if es.w_pool[a + 1] != es.w_pool[b + 1] { return false; }
    if es.w_pool[a + 1] == 1 { return es.w_pool[a] == es.w_pool[b]; }
    return w_under(es, es.w_pool[a], es.w_pool[b]);
}
// May type t say that it is a subtype of its supertype?
fn w_super_ok(es: const Es&, t: i64) -> bool {
    let a = es.w_types[t];
    if a.sup < 0 { return true; }
    let b = es.w_types[a.sup];
    if b.fin || a.kind != b.kind { return false; }
    if a.kind == 0 {
        if a.np != b.np || a.nr != b.nr { return false; }
        for i in a.np { if !w_under(es, es.w_pool[b.start + i], es.w_pool[a.start + i]) { return false; } }
        for i in a.nr { if !w_under(es, es.w_pool[a.start + a.np + i], es.w_pool[b.start + b.np + i]) { return false; } }
        return true;
    }
    if a.np < b.np { return false; }
    for i in b.np { if !w_fields_under(es, a.start + i * 3, b.start + i * 3) { return false; } }
    return true;
}
fn w_key_num(es: Es&, n: i64) { var b: u8[..24] = ""; format_int(b, n); es.w_key.append(b[..]); es.w_key.push(','); }
fn w_key_type(es: Es&, t: i64, base: i64) {
    if t >= 48 && w_heap_of(t) - 16 >= base { es.w_key.push('r'); w_key_num(es, t - 48 - base * 2); }
    else { w_key_num(es, t); }
}
// A group of types that may name each other. Groups that read the same are the
// same types.
fn w_group(es: Es&) {
    var n: i64 = 1;
    if es.w_pos < es.w_end && es.w_src[es.w_pos] as i64 == 0x4E { es.w_pos += 1; n = w_count(es); }
    let pool = es.w_pool.len;
    let base = es.w_types.len;
    let first = es.w_tix.len;
    for i in n { es.w_tix.push(base + i); }
    for i in n { if es.w_bad { return; } w_subtype(es); }
    if es.w_bad { return; }
    for i in n { if !w_super_ok(es, base + i) { w_fail(es, "sub type does not match its super type"); return; } }
    es.w_key.clear();
    es.w_key.append("wasm types ");
    for i in n {
        let x = es.w_types[base + i];
        w_key_num(es, x.kind);
        if x.fin { es.w_key.push('f'); }
        if x.sup >= base { es.w_key.push('r'); w_key_num(es, x.sup - base); } else { w_key_num(es, x.sup); }
        w_key_num(es, x.np);
        w_key_num(es, x.nr);
        var m = x.np + x.nr;
        if x.kind != 0 { m = x.np * 3; }
        for k in m {
            let p = es.w_pool[x.start + k];
            if x.kind == 0 || k % 3 == 0 { w_key_type(es, p, base); } else { w_key_num(es, p); }
        }
    }
    let key = atom(es, es.w_key[..]);
    let hit = es.w_groups.get(key);
    if hit {
        let b0: i64 = hit;
        es.w_types.resize(base);
        es.w_pool.resize(pool);
        for i in n { es.w_tix[first + i] = b0 + i; }
        return;
    }
    es.w_groups.insert(key, base);
    es.w_group_keys.push(key);
}
// A function type by its lists, for what is made by scripts: v_lt holds the
// parameters and then the results.
fn w_make_type(es: Es&, np: i64) -> i64 {
    let base = es.w_types.len;
    let start = es.w_pool.len;
    es.w_pool.append(es.v_lt[..]);
    es.w_key.clear();
    es.w_key.append("wasm types ");
    w_key_num(es, 0);
    es.w_key.push('f');
    w_key_num(es, -1);
    w_key_num(es, np);
    w_key_num(es, es.v_lt.len - np);
    for i in es.v_lt.len { let t = es.v_lt[i]; w_key_type(es, t, base); }
    let key = atom(es, es.w_key[..]);
    let hit = es.w_groups.get(key);
    if hit { es.w_pool.resize(start); return hit; }
    es.w_types.push(WType { kind: 0, start: start, np: np, nr: es.v_lt.len - np });
    es.w_groups.insert(key, base);
    return base;
}
fn w_typeidx(es: Es&) -> i64 {
    let x = w_u32(es);
    if es.w_bad { return -1; }
    if x >= w_ntypes(es) { w_fail(es, "unknown type"); return -1; }
    return es.w_tix[w_mod(es).types + x];
}
fn w_kindidx(es: Es&, kind: i64) -> i64 {
    let t = w_typeidx(es);
    if es.w_bad { return -1; }
    if es.w_types[t].kind != kind { w_fail(es, "type mismatch"); return -1; }
    return t;
}
// The limits of a table (mem false) or memory.
fn w_limits(es: Es&, mem: bool, t: i64) -> WLim {
    let f = w_u8(es);
    if f > 7 || (!mem && (f & 2) != 0) { w_fail(es, "malformed limits flags"); }
    let big = (f & 4) != 0;
    var bits: i64 = 32;
    if big { bits = 64; }
    let lo = w_uleb(es, bits);
    var hi: u64 = 0;
    if (f & 1) != 0 { hi = w_uleb(es, bits); if hi < lo { w_fail(es, "size minimum must not be greater than maximum"); } }
    if mem {
        var most: u64 = 65536;
        if big { most = 281474976710656; }
        if lo > most || hi > most { w_fail(es, "memory size must be at most 65536 pages (4GiB)"); }
        if (f & 2) != 0 && (f & 1) == 0 { w_fail(es, "shared memory must have maximum"); }
    }
    return WLim { t: t, lo: lo, hi: hi, has: (f & 1) != 0, big: big, shared: (f & 2) != 0, init: -1 };
}
fn w_globaltype(es: Es&) -> WGlob {
    let t = w_valtype(es);
    let m = w_u8(es);
    if m > 1 { w_fail(es, "malformed mutability"); }
    return WGlob { t: t, mutable: m == 1 };
}
fn w_tagtype(es: Es&) -> i64 {
    if w_u8(es) != 0 { w_fail(es, "malformed tag attribute"); }
    let t = w_kindidx(es, 0);
    if !es.w_bad && es.w_types[t].nr != 0 { w_fail(es, "non-empty tag result type"); }
    return t;
}

// ----------------------------------------------------------------- sections
fn w_rank(id: i64) -> i64 {
    match id {
        1..6 => { return id; },
        13 => { return 6; },
        6..10 => { return id + 1; },
        12 => { return 11; },
        10 => { return 12; },
        11 => { return 13; },
        _ => { return 0; },
    }
    return 0;
}
// The module of the bytes w_src[from..]; -1 when they are none, and w_msg says why.
// A module number identifies immutable code. Instance state and the JS
// Module wrapper are always new. Compare bytes, including custom sections.
const W_CHECK_LIMIT: i64 = 524288;
fn w_same_source(es: const Es&, at: i64, data: const u8[:]) -> bool {
    return es.bytes[at..at + data.len] == data;
}
fn w_recent_module(es: const Es&, at: i64, n: i64) -> i64 {
    for i in min(es.w_mods.len, 4) {
        let id = es.w_mods.len - i - 1;
        let m = es.w_mods[id];
        if m.len == n && w_same_source(es, at, es.w_src[m.src..m.src + n]) { return id; }
    }
    return -1;
}
// Parsing is synchronous and cannot call JS. No entry made by a failed
// parse or a validation-only pass escapes, including its type groups.
// Rewind all arenas to their pre-parse lengths, retaining capacity.
fn w_read_module(es: Es&, from: i64, check: bool) -> i64 {
    let types = es.w_types.len;
    let pool = es.w_pool.len;
    let code = es.w_code.len;
    let rc = es.w_rc.len;
    let tries = es.w_tries.len;
    let inits = es.w_inits.len;
    es.w_group_keys.clear();
    es.w_checking = check;
    let result = w_module(es, from);
    es.w_checking = false;
    if !check && result >= 0 { return result; }
    let id = es.w_mods.len - 1;
    let m = es.w_mods[id];
    if check && m.len <= W_CHECK_LIMIT {
        es.w_checked.clear();
        es.w_checked.append(es.w_src[from..]);
        es.w_valid = result >= 0;
    }
    for key in es.w_group_keys { es.w_groups.remove(key); }
    es.w_types.resize(types); es.w_pool.resize(pool);
    es.w_code.resize(code); es.w_tries.resize(tries);
    es.w_rc.resize(rc);
    es.w_inits.resize(inits); es.w_tix.resize(m.types);
    es.w_imps.resize(m.imps); es.w_exps.resize(m.exps);
    es.w_ftypes.resize(m.funcs); es.w_refs.resize(m.refs);
    es.w_mtabs.resize(m.tabs); es.w_mmems.resize(m.mems);
    es.w_mglobs.resize(m.globs); es.w_mtags.resize(m.tags);
    es.w_melems.resize(m.elems); es.w_mdatas.resize(m.datas);
    es.w_codes.resize(m.codes); es.w_customs.resize(m.customs);
    es.w_mods.resize(id); es.w_src.resize(from);
    return result;
}
fn w_module(es: Es&, from: i64) -> i64 {
    let id = es.w_mods.len;
    let n = es.w_src.len - from;
    es.w_mods.push(WMod { types: es.w_tix.len, imps: es.w_imps.len, funcs: es.w_ftypes.len, tabs: es.w_mtabs.len, mems: es.w_mmems.len, globs: es.w_mglobs.len, tags: es.w_mtags.len, exps: es.w_exps.len, elems: es.w_melems.len, datas: es.w_mdatas.len, codes: es.w_codes.len, customs: es.w_customs.len, refs: es.w_refs.len, src: from, len: n });
    let fin = from + n;
    es.w_pos = from;
    es.w_end = fin;
    es.w_bad = false;
    es.v_eh = 0;
    let magic: u8[8] = [0, 'a', 's', 'm', 1, 0, 0, 0];
    for i in 8 { let b = w_u8(es); if b != magic[i] as i64 { w_fail(es, "expected magic word 00 61 73 6d and version 1"); } }
    var last: i64 = 0;
    var checked_code: i64 = 0;
    var reused = false;
    while es.w_pos < fin && !es.w_bad {
        let sec = w_u8(es);
        let size = w_count(es);
        if es.w_bad { break; }
        let stop = es.w_pos + size;
        es.w_end = stop;
        if sec == 0 {
            let nm = w_name(es);
            if !es.w_bad { es.w_customs.push(WName { m: es.w_pos, n: nm, idx: stop - es.w_pos }); es.w_pos = stop; }
        } else {
            let rank = w_rank(sec);
            if rank == 0 { w_fail(es, "malformed section id"); }
            else if rank <= last { w_fail(es, "unexpected content after last section"); }
            last = rank;
            // All declarations used to type-check code precede it. Reuse
            // validation only for an identical prefix including the entire
            // code section. Still parse data, custom sections and their
            // lengths, even if a previous input failed after the code.
            if !es.w_bad && sec == 10 && es.w_checking && es.w_checked_code == stop - from
                    && es.w_src[from..stop] == es.w_checked[..es.w_checked_code] {
                es.w_pos = stop;
                reused = true;
            } else if !es.w_bad { w_section(es, id, sec, stop); }
            if !es.w_bad && es.w_pos != stop { w_fail(es, "section size mismatch"); }
            if !es.w_bad && sec == 10 { checked_code = stop - from; }
        }
        if es.w_bad { break; }
        es.w_end = fin;
    }
    if es.w_checking && n <= W_CHECK_LIMIT { es.w_checked_code = checked_code; }
    if !es.w_bad {
        let m = es.w_mods[id];
        if !reused && es.w_codes.len - m.codes != es.w_ftypes.len - m.funcs - m.ifuncs { w_fail(es, "function and code section have inconsistent lengths"); }
        if m.count >= 0 && m.count != es.w_mdatas.len - m.datas { w_fail(es, "data count and data section have inconsistent lengths"); }
    }
    if es.w_bad { return -1; }
    // A validation request discards the module immediately. Allocate the
    // direct-call table only for modules that can actually be instantiated.
    if es.w_checking { return id; }
    let fc0 = es.w_fcalls.len;
    let nf = es.w_ftypes.len - es.w_mods[id].funcs;
    let ifn = es.w_mods[id].ifuncs;
    let c0 = es.w_mods[id].codes;
    es.w_fcalls.resize(fc0 + nf, WFastCall {});
    for k in nf - ifn {
        let cid = c0 + k;
        let c = es.w_codes[cid];
        if c.reg {
            es.w_fcalls[fc0 + ifn + k] = WFastCall { pc: c.pc, code: cid as! i32, ps: c.ps as! i16, ls: c.ls as! i16 };
        }
    }
    let m = &es.w_mods[id];
    m.ntypes = es.w_tix.len - m.types;
    m.nimps = es.w_imps.len - m.imps;
    m.nfuncs = nf;
    m.ntabs = es.w_mtabs.len - m.tabs;
    m.nmems = es.w_mmems.len - m.mems;
    m.nglobs = es.w_mglobs.len - m.globs;
    m.ntags = es.w_mtags.len - m.tags;
    m.nexps = es.w_exps.len - m.exps;
    m.nelems = es.w_melems.len - m.elems;
    m.ndatas = es.w_mdatas.len - m.datas;
    m.ncodes = es.w_codes.len - m.codes;
    m.fcalls = fc0;
    m.ncustoms = es.w_customs.len - m.customs;
    return id;
}
fn w_section(es: Es&, id: i64, sec: i64, stop: i64) {
    if sec == 8 {
        let x = w_u32(es);
        let m = es.w_mods[id];
        if x >= es.w_ftypes.len - m.funcs { w_fail(es, "unknown function"); return; }
        let t = es.w_types[es.w_ftypes[m.funcs + x]];
        if t.np != 0 || t.nr != 0 { w_fail(es, "start function"); }
        es.w_mods[id].start = x;
        return;
    }
    if sec == 12 { let c = w_u32(es); es.w_mods[id].count = c; return; }
    let n = w_count(es);
    if sec == 10 {
        if n != es.w_ftypes.len - es.w_mods[id].funcs - es.w_mods[id].ifuncs {
            w_fail(es, "function and code section have inconsistent lengths");
            return;
        }
        var previous: i64 = -1;
        for i in n {
            let at = es.w_pos;
            w_body(es, id, i, previous);
            if es.w_bad { return; }
            previous = at;
        }
        return;
    }
    for i in n {
        if es.w_bad { return; }
        match sec {
            1 => { w_group(es); },
            2 => { w_import(es, id); },
            3 => { let t = w_kindidx(es, 0); es.w_ftypes.push(t); es.w_refs.push(0); },
            4 => { w_table(es); },
            5 => { let l = w_limits(es, true, 0); es.w_mmems.push(l); },
            6 => { var g = w_globaltype(es); let at = w_const(es, g.t); g.init = at; es.w_mglobs.push(g); },
            7 => { w_export(es, id); },
            9 => { w_elem(es, id); },
            11 => { w_data(es, id); },
            13 => { let t = w_tagtype(es); es.w_mtags.push(t); },
            _ => {},
        }
    }
}
fn w_import(es: Es&, id: i64) {
    let m = w_name(es);
    let nm = w_name(es);
    let kind = w_u8(es);
    if es.w_bad { return; }
    var idx: i64 = 0;
    match kind {
        0 => { let t = w_kindidx(es, 0); idx = es.w_ftypes.len; es.w_ftypes.push(t); es.w_refs.push(0); es.w_mods[id].ifuncs += 1; },
        1 => { let t = w_reftype(es); let l = w_limits(es, false, t); idx = es.w_mtabs.len; es.w_mtabs.push(l); es.w_mods[id].itabs += 1; },
        2 => { let l = w_limits(es, true, 0); idx = es.w_mmems.len; es.w_mmems.push(l); es.w_mods[id].imems += 1; },
        3 => { let g = w_globaltype(es); idx = es.w_mglobs.len; es.w_mglobs.push(g); es.w_mods[id].iglobs += 1; },
        4 => { let t = w_tagtype(es); idx = es.w_mtags.len; es.w_mtags.push(t); es.w_mods[id].itags += 1; },
        _ => { w_fail(es, "malformed import kind"); },
    }
    es.w_imps.push(WName { m: m, n: nm, kind: kind, idx: idx });
}
fn w_table(es: Es&) {
    var init = false;
    if es.w_pos < es.w_end && es.w_src[es.w_pos] as i64 == 0x40 {
        es.w_pos += 1;
        if w_u8(es) != 0 { w_fail(es, "malformed table"); }
        init = true;
    }
    let t = w_reftype(es);
    var l = w_limits(es, false, t);
    if init { let at = w_const(es, t); l.init = at; }
    else if !w_has_default(t) { w_fail(es, "type mismatch"); }
    es.w_mtabs.push(l);
}
fn w_export(es: Es&, id: i64) {
    let nm = intern(es, w_name(es));
    let kind = w_u8(es);
    let x = w_u32(es);
    if es.w_bad { return; }
    let m = es.w_mods[id];
    var most: i64 = 0;
    match kind {
        0 => { most = es.w_ftypes.len - m.funcs; },
        1 => { most = es.w_mtabs.len - m.tabs; },
        2 => { most = es.w_mmems.len - m.mems; },
        3 => { most = es.w_mglobs.len - m.globs; },
        4 => { most = es.w_mtags.len - m.tags; },
        _ => { w_fail(es, "malformed export kind"); },
    }
    if x >= most { w_fail(es, "unknown index in an export"); return; }
    for i in m.exps..es.w_exps.len { if es.w_exps[i].n == nm { w_fail(es, "duplicate export name"); return; } }
    if kind == 0 { es.w_refs[m.refs + x] = 1; }
    es.w_exps.push(WName { n: nm, kind: kind, idx: x });
}
// An expression that says where in a table or memory something goes.
fn w_tab_type(es: const Es&, x: i64) -> i64 { if es.w_mtabs[w_mod(es).tabs + x].big { return T_I64; } return T_I32; }
fn w_mem_type(es: const Es&, x: i64) -> i64 { if es.w_mmems[w_mod(es).mems + x].big { return T_I64; } return T_I32; }
fn w_elem(es: Es&, id: i64) {
    let f = w_u32(es);
    if f > 7 { w_fail(es, "malformed elements segment kind"); return; }
    let m = es.w_mods[id];
    var mode: i64 = 1;
    if (f & 1) == 1 { mode = 0; if (f & 2) != 0 { mode = 2; } }
    var tab: i64 = 0;
    var at: i64 = -1;
    if mode == 1 {
        if (f & 2) != 0 { tab = w_u32(es); }
        if es.w_bad { return; }
        if tab >= es.w_mtabs.len - m.tabs { w_fail(es, "unknown table"); return; }
        at = w_const(es, w_tab_type(es, tab));
    }
    var t: i64 = T_FUNCREF;
    let exprs = (f & 4) != 0;
    if (f & 3) != 0 {
        if exprs { t = w_reftype(es); }
        else if w_u8(es) != 0 { w_fail(es, "malformed element kind"); }
    }
    if !exprs { t = 16; }   // (ref func)
    let n = w_count(es);
    let start = es.w_inits.len;
    for i in n {
        if es.w_bad { return; }
        if exprs { let c = w_const(es, t); es.w_inits.push(c); }
        else {
            let x = w_u32(es);
            if es.w_bad { return; }
            if x >= es.w_ftypes.len - m.funcs { w_fail(es, "unknown function"); return; }
            es.w_refs[m.refs + x] = 1;
            es.w_inits.push(es.w_code.len);
            w_emit2(es, 0xD2, x);
            w_emit2(es, 0x0F, 1);
        }
    }
    if es.w_bad { return; }
    if mode == 1 && !w_under(es, t, es.w_mtabs[m.tabs + tab].t) { w_fail(es, "type mismatch"); return; }
    es.w_melems.push(WElem { t: t, mode: mode, tab: tab, at: at, start: start, n: n });
}
fn w_data(es: Es&, id: i64) {
    let f = w_u32(es);
    if f > 2 { w_fail(es, "malformed data segment kind"); return; }
    var mem: i64 = 0;
    var at: i64 = -1;
    if f == 2 { mem = w_u32(es); }
    if f != 1 {
        if es.w_bad { return; }
        if mem >= es.w_mmems.len - es.w_mods[id].mems { w_fail(es, "unknown memory"); return; }
        at = w_const(es, w_mem_type(es, mem));
    }
    let n = w_count(es);
    if es.w_bad { return; }
    var mode: i64 = 1;
    if f == 1 { mode = 0; }
    es.w_mdatas.push(WData { mode: mode, mem: mem, at: at, start: es.w_pos, n: n });
    es.w_pos += n;
}

// ------------------------------------------------------ checking, translating
// The same type and control-flow checks apply to validate() and compilation.
// Validation does not need instructions or targets for the interpreter.
fn w_emit(es: Es&, x: i64) { if !es.w_checking { es.w_code.push(x); } }
fn w_emit2(es: Es&, x: i64, y: i64) { if !es.w_checking { es.w_code.push(x); es.w_code.push(y); } }
fn w_emit3(es: Es&, x: i64, y: i64, z: i64) { if !es.w_checking { es.w_code.push(x); es.w_code.push(y); es.w_code.push(z); } }
fn v_ctl(es: const Es&) -> WCtl { return es.v_c[es.v_c.len - 1]; }
fn v_push(es: Es&, t: i64) {
    es.v_t.push(t);
    es.v_h += w_wide(t);
    if es.v_h > es.v_max { es.v_max = es.v_h; }
}
// What is on top, taken; 0 where code cannot be reached and anything may be.
fn v_pop_any(es: Es&) -> i64 {
    let c = v_ctl(es);
    if es.v_t.len == c.h {
        if !c.dead { w_fail(es, "type mismatch: not enough arguments on the stack"); }
        return 0;
    }
    let t = es.v_t[es.v_t.len - 1];
    es.v_t.resize(es.v_t.len - 1);
    es.v_h -= w_wide(t);
    return t;
}
fn v_need(es: Es&, t: i64) -> i64 {
    let a = v_pop_any(es);
    if !w_under(es, a, t) { w_fail(es, "type mismatch"); }
    return a;
}
fn v_need_all(es: Es&, s: i64, n: i64) { for i in n { let t = es.w_pool[s + n - 1 - i]; v_need(es, t); } }
fn v_push_all(es: Es&, s: i64, n: i64) { for i in n { let t = es.w_pool[s + i]; v_push(es, t); } }
// Any reference, taken.
fn v_pop_ref(es: Es&) -> i64 {
    let t = v_pop_any(es);
    if t != 0 && t < 16 { w_fail(es, "type mismatch"); return 0; }
    return t;
}
fn v_dead(es: Es&) {
    let i = es.v_c.len - 1;
    let c = es.v_c[i];
    es.v_t.resize(c.h);
    es.v_h = c.sh;
    es.v_c[i].dead = true;
}
fn v_open(es: Es&, op: i64, ps: i64, pn: i64, rs: i64, rn: i64) {
    es.v_c.push(WCtl { op: op, ps: ps, pn: pn, rs: rs, rn: rn, h: es.v_t.len, sh: es.v_h, trail: es.v_lt.len, pc: es.w_code.len });
    v_push_all(es, ps, pn);
}
// The end of a block: its results are there and nothing else is.
fn v_close(es: Es&) -> WCtl {
    let c = v_ctl(es);
    v_need_all(es, c.rs, c.rn);
    if es.v_t.len != c.h { w_fail(es, "type mismatch: values remaining on stack at end of block"); }
    es.v_h = c.sh;
    while es.v_lt.len > c.trail { let x = es.v_lt[es.v_lt.len - 1]; es.v_li[x] = 0; es.v_lt.resize(es.v_lt.len - 1); }
    es.v_c.resize(es.v_c.len - 1);
    return c;
}
fn w_patch(es: Es&, chain: i64) {
    if es.w_checking { return; }
    var p = chain;
    while p >= 0 { let next = es.w_code[p]; es.w_code[p] = es.w_code.len; p = next; }
}
// The types a branch to the label takes along.
fn v_label(es: Es&, d: i64) -> i64, i64 {
    if d >= es.v_c.len { w_fail(es, "unknown label"); return 0, 0; }
    let c = es.v_c[es.v_c.len - 1 - d];
    if c.op == 3 { return c.ps, c.pn; }
    return c.rs, c.rn;
}
fn w_target(es: Es&, d: i64) {
    if es.w_bad || es.w_checking { return; }
    let i = es.v_c.len - 1 - d;
    let c = es.v_c[i];
    if c.op == 3 { w_emit(es, c.pc); w_emit2(es, w_slots(es, c.ps, c.pn), c.sh); return; }
    let at = es.w_code.len;
    w_emit(es, c.patch);
    es.v_c[i].patch = at;
    w_emit2(es, w_slots(es, c.rs, c.rn), c.sh);
}
// Are the types on top, leaving them?
fn v_top_is(es: Es&, s: i64, n: i64) {
    let c = v_ctl(es);
    for i in n {
        let at = es.v_t.len - 1 - i;
        if at < c.h { if !c.dead { w_fail(es, "type mismatch"); } return; }
        if !w_under(es, es.v_t[at], es.w_pool[s + n - 1 - i]) { w_fail(es, "type mismatch"); return; }
    }
}
fn w_blocktype(es: Es&) -> i64, i64, i64, i64 {
    if es.w_pos >= es.w_end { w_fail(es, "unexpected end"); return 0, 0, 0, 0; }
    let b = es.w_src[es.w_pos] as i64;
    if b == 0x40 { es.w_pos += 1; return 0, 0, 0, 0; }
    if (b & 0xC0) == 0x40 {
        let t = w_valtype(es);
        let at = es.w_pool.len;
        es.w_pool.push(t);
        return 0, 0, at, 1;
    }
    let v = w_sleb(es, 33);
    if es.w_bad { return 0, 0, 0, 0; }
    if v < 0 || v >= w_ntypes(es) { w_fail(es, "unknown type"); return 0, 0, 0, 0; }
    let t = es.w_types[es.w_tix[w_mod(es).types + v]];
    if t.kind != 0 { w_fail(es, "type mismatch"); return 0, 0, 0, 0; }
    return t.start, t.np, t.start + t.np, t.nr;
}
fn v_begin(es: Es&, rs: i64, rn: i64) {
    es.v_c.clear();
    es.v_t.clear();
    es.v_lt.clear();
    es.v_max = es.v_h;
    es.v_rs = rs;
    es.v_rn = rn;
    es.v_c.push(WCtl { op: 2, rs: rs, rn: rn, h: 0, sh: es.v_h, pc: es.w_code.len });
}
// A constant expression of a type; where its code is.
fn w_const(es: Es&, t: i64) -> i64 {
    let at = es.w_code.len;
    let rs = es.w_pool.len;
    es.w_pool.push(t);
    es.v_l.clear(); es.v_ls.clear(); es.v_li.clear();
    es.v_h = 0;
    v_begin(es, rs, 1);
    es.v_const = true;
    while es.v_c.len > 0 && !es.w_bad { w_op(es); }
    es.v_const = false;
    if es.v_max > es.w_cmax { es.w_cmax = es.v_max; }
    return at;
}
fn v_local(es: Es&, t: i64, set: i64) { es.v_l.push(t); es.v_ls.push(es.v_h); es.v_li.push(set); es.v_h += w_wide(t); }
// Function i of those the module has itself.
fn w_body(es: Es&, id: i64, i: i64, previous: i64) {
    let start = es.w_pos;
    let size = w_count(es);
    if es.w_bad { return; }
    let outer = es.w_end;
    let stop = es.w_pos + size;
    es.w_end = stop;
    let m = es.w_mods[id];
    let ty = es.w_ftypes[m.funcs + m.ifuncs + i];
    // Adjacent generated functions in this module can share instructions
    // and exception tables. Each still gets its own code entry, function
    // reference, and call frame. Compare the locals and body byte for byte.
    if previous >= 0 && start - previous == stop - start {
        let c = es.w_codes[es.w_codes.len - 1];
        if c.ty == ty && es.w_src[previous..start] == es.w_src[start..stop] {
            es.w_codes.push(c);
            es.w_pos = stop;
            es.w_end = outer;
            return;
        }
    }
    let t = es.w_types[ty];
    es.v_l.clear(); es.v_ls.clear(); es.v_li.clear();
    es.v_h = 0;
    for k in t.np { let p = es.w_pool[t.start + k]; v_local(es, p, 1); }
    let ps = es.v_h;
    let groups = w_count(es);
    for k in groups {
        if es.w_bad { return; }
        let many = w_u32(es);
        let lt = w_valtype(es);
        if es.v_l.len + many > 50000 { w_fail(es, "too many locals"); return; }
        var set: i64 = 0;
        if w_has_default(lt) { set = 1; }
        for j in many { v_local(es, lt, set); }
    }
    if es.w_bad { return; }
    let ls = es.v_h;
    var can_reg = !es.w_checking && ls <= 240;
    if can_reg {
        for k in es.v_l.len { if es.v_l[k] > T_F64 { can_reg = false; break; } }
    }
    if can_reg {
        for k in t.nr { if es.w_pool[t.start + t.np + k] > T_F64 { can_reg = false; break; } }
    }
    if can_reg {
        let nm = es.w_mmems.len - m.mems;
        if nm > 0 && es.w_mmems[m.mems].big { can_reg = false; }
    }
    // Unsupported instructions and larger frames go back through the
    // stack compiler, including its type validation. Drop every tentative
    // instruction and restore the original input cursor before retrying.
    if can_reg {
        let body_pos = es.w_pos;
        let rc_start = es.w_rc.len;
        let pool_start = es.w_pool.len;
        let eh_start = es.v_eh;
        if w_body_reg(es, id, ty, ps, ls, t.start + t.np, t.nr, stop) {
            if es.w_bad { return; }
            es.w_end = outer;
            return;
        }
        if es.w_bad { return; }
        es.w_pos = body_pos;
        es.w_rc.resize(rc_start);
        es.w_pool.resize(pool_start);
        es.v_eh = eh_start;
        es.v_h = ls;
    }
    let pc = es.w_code.len;
    let t0 = es.w_tries.len;
    v_begin(es, t.start + t.np, t.nr);
    while es.v_c.len > 0 && !es.w_bad { w_op(es); }
    if es.w_bad { return; }
    if es.w_pos != stop { w_fail(es, "END opcode expected"); return; }
    es.w_end = outer;
    es.w_codes.push(WCode { pc: pc, ty: ty, ps: ps, rs: w_slots(es, t.start + t.np, t.nr), ls: ls, max: es.v_max + 8, t0: t0, t1: es.w_tries.len });
}
fn v_res_slots(es: const Es&) -> i64 { return w_slots(es, es.v_rs, es.v_rn); }
fn w_local_idx(es: Es&) -> i64 {
    let x = w_u32(es);
    if x >= es.v_l.len { w_fail(es, "unknown local"); return -1; }
    return x;
}
fn w_global_idx(es: Es&) -> i64 {
    let x = w_u32(es);
    if x >= es.w_mglobs.len - w_mod(es).globs { w_fail(es, "unknown global"); return -1; }
    return x;
}
fn w_tab_idx(es: Es&) -> i64 {
    let x = w_u32(es);
    if x >= es.w_mtabs.len - w_mod(es).tabs { w_fail(es, "unknown table"); return -1; }
    return x;
}
fn w_mem_idx(es: Es&) -> i64 {
    let x = w_u32(es);
    if x >= es.w_mmems.len - w_mod(es).mems { w_fail(es, "unknown memory"); return -1; }
    return x;
}
fn w_func_idx(es: Es&) -> i64 {
    let x = w_u32(es);
    if x >= es.w_ftypes.len - w_mod(es).funcs { w_fail(es, "unknown function"); return -1; }
    return x;
}
// What says where in memory: the memory and the offset. The address's type is
// that of the memory.
fn w_memarg(es: Es&, most: i64) -> i64, i64 {
    var a = w_u32(es);
    var x: i64 = 0;
    if a >= 128 { w_fail(es, "malformed memop flags"); return -1, 0; }
    if a >= 64 { a -= 64; x = w_u32(es); }
    if es.w_bad { return -1, 0; }
    if x >= es.w_mmems.len - w_mod(es).mems { w_fail(es, "unknown memory"); return -1, 0; }
    var bits: i64 = 32;
    if es.w_mmems[w_mod(es).mems + x].big { bits = 64; }
    let off = w_uleb(es, bits) as! i64;
    if a > 31 || (1 << a) > most { w_fail(es, "alignment must not be larger than natural"); return -1, 0; }
    return x, off;
}
fn v_call(es: Es&, ty: i64) {
    let t = es.w_types[ty];
    v_need_all(es, t.start, t.np);
    v_push_all(es, t.start + t.np, t.nr);
}
fn v_tail(es: Es&, ty: i64) {
    let t = es.w_types[ty];
    v_need_all(es, t.start, t.np);
    if t.nr != es.v_rn { w_fail(es, "type mismatch"); return; }
    for i in t.nr { if !w_under(es, es.w_pool[t.start + t.np + i], es.w_pool[es.v_rs + i]) { w_fail(es, "type mismatch"); return; } }
    v_dead(es);
}
// Operations that only take and give numbers: what they take (twice?) and give.
fn w_plain(op: i64) -> i64, i64, i64 {
    if op == 0x45 { return T_I32, 0, T_I32; }
    if op < 0x50 { return T_I32, T_I32, T_I32; }
    if op == 0x50 { return T_I64, 0, T_I32; }
    if op < 0x5B { return T_I64, T_I64, T_I32; }
    if op < 0x61 { return T_F32, T_F32, T_I32; }
    if op < 0x67 { return T_F64, T_F64, T_I32; }
    if op < 0x6A { return T_I32, 0, T_I32; }
    if op < 0x79 { return T_I32, T_I32, T_I32; }
    if op < 0x7C { return T_I64, 0, T_I64; }
    if op < 0x8B { return T_I64, T_I64, T_I64; }
    if op < 0x92 { return T_F32, 0, T_F32; }
    if op < 0x99 { return T_F32, T_F32, T_F32; }
    if op < 0xA0 { return T_F64, 0, T_F64; }
    if op < 0xA7 { return T_F64, T_F64, T_F64; }
    match op {
        0xA7 => { return T_I64, 0, T_I32; },
        0xA8, 0xA9, 0xBC => { return T_F32, 0, T_I32; },
        0xAA, 0xAB => { return T_F64, 0, T_I32; },
        0xAC, 0xAD => { return T_I32, 0, T_I64; },
        0xAE, 0xAF => { return T_F32, 0, T_I64; },
        0xB0, 0xB1, 0xBD => { return T_F64, 0, T_I64; },
        0xB2, 0xB3, 0xBE => { return T_I32, 0, T_F32; },
        0xB4, 0xB5 => { return T_I64, 0, T_F32; },
        0xB6 => { return T_F64, 0, T_F32; },
        0xB7, 0xB8 => { return T_I32, 0, T_F64; },
        0xB9, 0xBA, 0xBF => { return T_I64, 0, T_F64; },
        0xBB => { return T_F32, 0, T_F64; },
        0xC0, 0xC1 => { return T_I32, 0, T_I32; },
        _ => { return T_I64, 0, T_I64; },
    }
    return T_I64, 0, T_I64;
}
// How many bytes a load or store moves, and the type of its value.
fn w_access(op: i64) -> i64, i64 {
    match op {
        0x28, 0x36 => { return 4, T_I32; },
        0x29, 0x37 => { return 8, T_I64; },
        0x2A, 0x38 => { return 4, T_F32; },
        0x2B, 0x39 => { return 8, T_F64; },
        0x2C, 0x2D, 0x3A => { return 1, T_I32; },
        0x2E, 0x2F, 0x3B => { return 2, T_I32; },
        0x30, 0x31, 0x3C => { return 1, T_I64; },
        0x32, 0x33, 0x3D => { return 2, T_I64; },
        _ => { return 4, T_I64; },
    }
    return 4, T_I64;
}
fn w_const_ok(es: Es&, op: i64) -> bool {
    match op {
        0x0B, 0x41, 0x42, 0x43, 0x44, 0x23, 0xD0, 0xD2, 0x6A, 0x6B, 0x6C, 0x7C, 0x7D, 0x7E, 0xFB, 0xFD => { return true; },
        _ => { return false; },
    }
    return false;
}
// One operation of the function being read.
fn w_op(es: Es&) {
    let op = w_u8(es);
    if es.w_bad { return; }
    if es.v_const && !w_const_ok(es, op) { w_fail(es, "constant expression required"); return; }
    if op >= 0x45 && op <= 0xC4 {
        let a, b, r = w_plain(op);
        if b != 0 { v_need(es, b); }
        v_need(es, a);
        v_push(es, r);
        w_emit(es, op);
        return;
    }
    if op >= 0x28 && op <= 0x3E {
        let size, t = w_access(op);
        let x, off = w_memarg(es, size);
        if es.w_bad { return; }
        if op >= 0x36 { v_need(es, t); v_need(es, w_mem_type(es, x)); }
        else { v_need(es, w_mem_type(es, x)); v_push(es, t); }
        w_emit3(es, op, x, off);
        return;
    }
    if op == 0xFC { w_op_fc(es); return; }
    if op == 0xFB { w_op_gc(es); return; }
    if op == 0xFD { w_op_simd(es); return; }
    if op >= 0xD0 { w_op_ref(es, op); return; }
    if op < 0x1A { w_op_control(es, op); return; }
    match op {
        0x1A => { let t = v_pop_any(es); if t == T_V128 { w_emit(es, WO_DROP2); } else { w_emit(es, op); } },
        0x1B => {
            v_need(es, T_I32);
            let a = v_pop_any(es);
            let b = v_pop_any(es);
            if a >= 16 || b >= 16 || (a != 0 && b != 0 && a != b) { w_fail(es, "type mismatch"); return; }
            let t = max(a, b);
            v_push(es, t);
            if t == T_V128 { w_emit(es, WO_SELECT2); } else { w_emit(es, 0x1B); }
        },
        0x1C => {
            let n = w_count(es);
            if n != 1 { w_fail(es, "invalid result arity"); return; }
            let t = w_valtype(es);
            v_need(es, T_I32); v_need(es, t); v_need(es, t);
            v_push(es, t);
            if t == T_V128 { w_emit(es, WO_SELECT2); } else { w_emit(es, 0x1B); }
        },
        0x20 => {
            let x = w_local_idx(es);
            if es.w_bad { return; }
            if es.v_li[x] == 0 { w_fail(es, "uninitialized local"); return; }
            let t = es.v_l[x];
            v_push(es, t);
            if t == T_V128 { w_emit2(es, WO_LGET2, es.v_ls[x]); } else { w_emit2(es, op, es.v_ls[x]); }
        },
        0x21, 0x22 => {
            let x = w_local_idx(es);
            if es.w_bad { return; }
            let t = es.v_l[x];
            v_need(es, t);
            if es.v_li[x] == 0 { es.v_li[x] = 1; es.v_lt.push(x); }
            if op == 0x22 { v_push(es, t); }
            var o = op;
            if t == T_V128 { o = WO_LSET2; if op == 0x22 { o = WO_LTEE2; } }
            w_emit2(es, o, es.v_ls[x]);
        },
        0x23 => {
            let x = w_global_idx(es);
            if es.w_bad { return; }
            let g = es.w_mglobs[w_mod(es).globs + x];
            if es.v_const && g.mutable { w_fail(es, "constant expression required"); return; }
            v_push(es, g.t);
            if g.t == T_V128 { w_emit2(es, WO_GGET2, x); } else { w_emit2(es, op, x); }
        },
        0x24 => {
            let x = w_global_idx(es);
            if es.w_bad { return; }
            let g = es.w_mglobs[w_mod(es).globs + x];
            if !g.mutable { w_fail(es, "immutable global"); return; }
            v_need(es, g.t);
            if g.t == T_V128 { w_emit2(es, WO_GSET2, x); } else { w_emit2(es, op, x); }
        },
        0x25 => {
            let x = w_tab_idx(es);
            if es.w_bad { return; }
            v_need(es, w_tab_type(es, x));
            v_push(es, es.w_mtabs[w_mod(es).tabs + x].t);
            w_emit2(es, op, x);
        },
        0x26 => {
            let x = w_tab_idx(es);
            if es.w_bad { return; }
            v_need(es, es.w_mtabs[w_mod(es).tabs + x].t);
            v_need(es, w_tab_type(es, x));
            w_emit2(es, op, x);
        },
        0x3F, 0x40 => {
            let x = w_mem_idx(es);
            if es.w_bad { return; }
            let t = w_mem_type(es, x);
            if op == 0x40 { v_need(es, t); }
            v_push(es, t);
            w_emit2(es, op, x);
        },
        0x1F => { w_exception_mode(es, 2); if !es.w_bad { w_try(es); } },
        0x41 => { let v = w_sleb(es, 32); v_push(es, T_I32); w_emit2(es, 0x41, ((v as! u64) & 4294967295) as! i64); },
        0x42 => { let v = w_sleb(es, 64); v_push(es, T_I64); w_emit2(es, 0x41, v); },
        0x43, 0x44 => {
            var n: i64 = 4;
            if op == 0x44 { n = 8; }
            var v: u64 = 0;
            for i in n { let b = w_u8(es); v = v | ((b as! u64) << ((i * 8) as! u64)); }
            if op == 0x44 { v_push(es, T_F64); } else { v_push(es, T_F32); }
            w_emit2(es, 0x41, v as! i64);
        },
        _ => { w_fail(es, "illegal opcode"); },
    }
}
fn w_op_control(es: Es&, op: i64) {
    match op {
        0x00 => { v_dead(es); w_emit(es, op); },
        0x01 => {},
        0x02, 0x03, 0x04, 0x06 => {
            if op == 6 { w_exception_mode(es, 1); if es.w_bad { return; } }
            let ps, pn, rs, rn = w_blocktype(es);
            if es.w_bad { return; }
            if op == 4 { v_need(es, T_I32); }
            v_need_all(es, ps, pn);
            if es.w_bad { return; }
            v_open(es, op, ps, pn, rs, rn);
            // Give adjacent nested tries distinct start PCs for delegate.
            if op == 6 { w_emit(es, 0x01); }
            if op == 4 { w_emit(es, WO_UNLESS); es.v_c[es.v_c.len - 1].alt = es.w_code.len; w_emit(es, 0); }
        },
        0x05 => {
            if v_ctl(es).op != 4 { w_fail(es, "else must match an if"); return; }
            let c = v_close(es);
            if es.w_bad { return; }
            w_emit(es, WO_JUMP);
            let at = es.w_code.len;
            w_emit(es, c.patch);
            if !es.w_checking { es.w_code[c.alt] = es.w_code.len; }
            v_open(es, 5, c.ps, c.pn, c.rs, c.rn);
            es.v_c[es.v_c.len - 1].patch = at;
        },
        0x07, 0x19 => { w_legacy_catch(es, op); },
        0x08 => {
            let x = w_u32(es);
            if x >= es.w_mtags.len - w_mod(es).tags { w_fail(es, "unknown tag"); return; }
            let t = es.w_types[es.w_mtags[w_mod(es).tags + x]];
            v_need_all(es, t.start, t.np);
            v_dead(es);
            w_emit2(es, op, x);
        },
        0x09 => {
            let d = w_u32(es);
            if d >= es.v_c.len { w_fail(es, "unknown label"); return; }
            let c = es.v_c[es.v_c.len - 1 - d];
            if c.op != 7 && c.op != 0x19 { w_fail(es, "rethrow must target a catch"); return; }
            // Load the hidden reference, then use the regular throw_ref.
            w_emit2(es, 0x20, c.sh);
            w_emit(es, 0x0A);
            v_dead(es);
        },
        0x18 => { w_delegate(es); },
        0x0A => { w_exception_mode(es, 2); v_need(es, T_EXNREF); v_dead(es); w_emit(es, op); },
        0x0B => {
            let c = v_close(es);
            if es.w_bad { return; }
            if c.op == 4 {
                // without an else, what goes in comes out
                if c.pn != c.rn { w_fail(es, "type mismatch"); return; }
                for i in c.pn { if !w_under(es, es.w_pool[c.ps + i], es.w_pool[c.rs + i]) { w_fail(es, "type mismatch"); return; } }
                if !es.w_checking { es.w_code[c.alt] = es.w_code.len; }
            }
            if c.op == 0x1F { es.w_tries.push(WTry { from: c.pc, to: es.w_code.len + 1, at: c.clauses, n: c.nclauses }); w_emit(es, 0x01); }
            if c.op == 7 || c.op == 0x19 {
                // Fallthrough, like a branch to this label, drops the
                // exception reference below the visible result values.
                w_emit(es, 0x0C);
                w_emit3(es, es.w_code.len + 3, w_slots(es, c.rs, c.rn), c.sh);
            }
            if c.op != 3 { w_patch(es, c.patch); }
            if es.v_c.len == 0 { w_emit2(es, 0x0F, w_slots(es, c.rs, c.rn)); return; }
            v_push_all(es, c.rs, c.rn);
        },
        0x0C => {
            let d = w_u32(es);
            let s, n = v_label(es, d);
            if es.w_bad { return; }
            v_need_all(es, s, n);
            w_emit(es, op);
            w_target(es, d);
            v_dead(es);
        },
        0x0D => {
            let d = w_u32(es);
            v_need(es, T_I32);
            let s, n = v_label(es, d);
            if es.w_bad { return; }
            v_need_all(es, s, n);
            v_push_all(es, s, n);
            w_emit(es, op);
            w_target(es, d);
        },
        0x0E => {
            let many = w_count(es);
            v_need(es, T_I32);
            w_emit2(es, op, many);
            var arity: i64 = -1;
            for i in many + 1 {
                if es.w_bad { return; }
                let d = w_u32(es);
                let s, n = v_label(es, d);
                if es.w_bad { return; }
                if arity >= 0 && n != arity { w_fail(es, "type mismatch"); return; }
                arity = n;
                v_top_is(es, s, n);
                w_target(es, d);
            }
            v_dead(es);
        },
        0x0F => { v_need_all(es, es.v_rs, es.v_rn); w_emit2(es, op, v_res_slots(es)); v_dead(es); },
        0x10, 0x12 => {
            let x = w_func_idx(es);
            if es.w_bad { return; }
            let ty = es.w_ftypes[w_mod(es).funcs + x];
            w_emit2(es, op, x);
            if op == 0x12 { w_emit2(es, 0x0F, v_res_slots(es)); v_tail(es, ty); } else { v_call(es, ty); }
        },
        0x11, 0x13 => {
            let ty = w_kindidx(es, 0);
            let x = w_tab_idx(es);
            if es.w_bad { return; }
            if !w_under(es, es.w_mtabs[w_mod(es).tabs + x].t, T_FUNCREF) { w_fail(es, "type mismatch"); return; }
            v_need(es, w_tab_type(es, x));
            w_emit3(es, op, ty, x);
            if op == 0x13 { w_emit2(es, 0x0F, v_res_slots(es)); v_tail(es, ty); } else { v_call(es, ty); }
        },
        0x14, 0x15 => {
            let ty = w_kindidx(es, 0);
            if es.w_bad { return; }
            v_need(es, 17 + 2 * (16 + ty));
            w_emit(es, op);
            if op == 0x15 { w_emit2(es, 0x0F, v_res_slots(es)); v_tail(es, ty); } else { v_call(es, ty); }
        },
        _ => { w_fail(es, "illegal opcode"); },
    }
}
// In the older encoding, handlers follow the body they guard. Store each
// clause next to its handler in try_table's format. Only the original try
// body is protected, so a handler cannot catch its own exceptions.
fn w_legacy_catch(es: Es&, op: i64) {
    let prev = v_ctl(es).op;
    if prev != 6 && prev != 7 { w_fail(es, "catch must follow try or catch"); return; }
    let c = v_close(es);
    if es.w_bad { return; }
    var stop = c.alt;
    if prev == 6 { stop = es.w_code.len; }
    var tag: i64 = -1;
    if op == 7 {
        tag = w_u32(es);
        if tag >= es.w_mtags.len - w_mod(es).tags { w_fail(es, "unknown tag"); return; }
    }
    // Both the normal result and earlier handlers skip the next clause.
    w_emit(es, 0x0C);
    let patch = es.w_code.len;
    w_emit3(es, c.patch, w_slots(es, c.rs, c.rn), c.sh);
    let at = es.w_code.len;
    es.w_tries.push(WTry { from: c.pc, to: stop, at: at, n: 1 });
    // Kinds 4 and 6 put the caught reference below the payload. This
    // leaves it available to rethrow even after the payload is consumed.
    if op == 7 { w_emit2(es, 4, tag); } else { w_emit2(es, 6, -1); }
    w_emit3(es, at + 5, 0, c.sh);
    v_open(es, op, 0, 0, c.rs, c.rn);
    let i = es.v_c.len - 1;
    es.v_c[i].pc = c.pc;
    es.v_c[i].alt = stop;
    es.v_c[i].patch = patch;
    es.v_h += 1;
    es.v_max = max(es.v_max, es.v_h);
    if op == 7 {
        let t = es.w_types[es.w_mtags[w_mod(es).tags + tag]];
        v_push_all(es, t.start, t.np);
    }
}
// delegate closes the try. Its depth counts enclosing labels, including
// ordinary blocks. Find the first eligible enclosing try at that depth.
fn w_delegate(es: Es&) {
    let d = w_u32(es);
    if v_ctl(es).op != 6 || d >= es.v_c.len - 1 { w_fail(es, "invalid delegate target"); return; }
    let c = v_close(es);
    if es.w_bad { return; }
    var target: i64 = -1;
    var i = es.v_c.len - d;
    while i > 0 {
        i -= 1;
        let outer = es.v_c[i];
        if outer.op == 6 || outer.op == 0x1F { target = outer.pc; break; }
    }
    es.w_tries.push(WTry { from: c.pc, to: es.w_code.len, at: target, n: -1 });
    w_patch(es, c.patch);
    v_push_all(es, c.rs, c.rn);
}
// try_table: its clauses go before the code it guards, jumped over.
fn w_try(es: Es&) {
    let ps, pn, rs, rn = w_blocktype(es);
    if es.w_bad { return; }
    v_need_all(es, ps, pn);
    let n = w_count(es);
    w_emit(es, WO_JUMP);
    let over = es.w_code.len;
    w_emit(es, 0);
    let at = es.w_code.len;
    for i in n {
        if es.w_bad { return; }
        let kind = w_u8(es);
        var tag: i64 = -1;
        if kind > 3 { w_fail(es, "malformed catch clause"); return; }
        es.v_t.push(0);
        let mark = es.v_t.len;
        if kind < 2 {
            tag = w_u32(es);
            if tag >= es.w_mtags.len - w_mod(es).tags { w_fail(es, "unknown tag"); return; }
            let t = es.w_types[es.w_mtags[w_mod(es).tags + tag]];
            for k in t.np { let p = es.w_pool[t.start + k]; es.v_t.push(p); }
        }
        if kind == 1 || kind == 3 { es.v_t.push(T_EXNREF - 1); }
        let d = w_u32(es);
        let s, m = v_label(es, d);
        if es.w_bad { return; }
        if es.v_t.len - mark != m { w_fail(es, "type mismatch"); return; }
        for k in m { if !w_under(es, es.v_t[mark + k], es.w_pool[s + k]) { w_fail(es, "type mismatch"); return; } }
        es.v_t.resize(mark - 1);
        w_emit2(es, kind, tag);
        w_target(es, d);
    }
    if es.w_bad { return; }
    if !es.w_checking { es.w_code[over] = es.w_code.len; }
    v_open(es, 0x1F, ps, pn, rs, rn);
    let c = &es.v_c[es.v_c.len - 1];
    c.clauses = at;
    c.nclauses = n;
}
fn w_op_ref(es: Es&, op: i64) {
    match op {
        0xD0 => { let h = w_heap(es); if es.w_bad { return; } v_push(es, 17 + 2 * h); w_emit2(es, 0x41, 0); },
        0xD1 => { v_pop_ref(es); v_push(es, T_I32); w_emit(es, op); },
        0xD2 => {
            let x = w_func_idx(es);
            if es.w_bad { return; }
            let m = w_mod(es);
            if es.v_const { es.w_refs[m.refs + x] = 1; }
            else if es.w_refs[m.refs + x] == 0 { w_fail(es, "undeclared function reference"); return; }
            v_push(es, 16 + 2 * (16 + es.w_ftypes[m.funcs + x]));
            w_emit2(es, op, x);
        },
        0xD3 => { v_need(es, T_EQREF); v_need(es, T_EQREF); v_push(es, T_I32); w_emit(es, op); },
        0xD4 => { let t = v_pop_ref(es); if t == 0 { v_push(es, 16 + 2 * HT_BOT); } else { v_push(es, t & (-2)); } w_emit(es, op); },
        0xD5 => {
            let d = w_u32(es);
            let t = v_pop_ref(es);
            let s, n = v_label(es, d);
            if es.w_bad { return; }
            v_need_all(es, s, n);
            v_push_all(es, s, n);
            w_emit(es, op);
            w_target(es, d);
            if t == 0 { v_push(es, 16 + 2 * HT_BOT); } else { v_push(es, t & (-2)); }
        },
        0xD6 => {
            let d = w_u32(es);
            let s, n = v_label(es, d);
            if es.w_bad { return; }
            if n == 0 || es.w_pool[s + n - 1] < 16 { w_fail(es, "type mismatch"); return; }
            let t = v_pop_ref(es);
            if t != 0 && !w_under(es, t & (-2), es.w_pool[s + n - 1]) { w_fail(es, "type mismatch"); return; }
            v_need_all(es, s, n - 1);
            v_push_all(es, s, n - 1);
            w_emit(es, op);
            w_target(es, d);
        },
        _ => { w_fail(es, "illegal opcode"); },
    }
}
fn w_elem_idx(es: Es&) -> i64 {
    let x = w_u32(es);
    if x >= es.w_melems.len - w_mod(es).elems { w_fail(es, "unknown elem segment"); return -1; }
    return x;
}
fn w_data_idx(es: Es&) -> i64 {
    let x = w_u32(es);
    if w_mod(es).count < 0 { w_fail(es, "data count section required"); return -1; }
    if x >= w_mod(es).count { w_fail(es, "unknown data segment"); return -1; }
    return x;
}
fn w_least(a: i64, b: i64) -> i64 { if a == T_I32 || b == T_I32 { return T_I32; } return T_I64; }
fn w_op_fc(es: Es&) {
    let op = w_u32(es);
    if es.w_bad { return; }
    match op {
        0..8 => {
            if (op & 2) == 0 { v_need(es, T_F32); } else { v_need(es, T_F64); }
            if op < 4 { v_push(es, T_I32); } else { v_push(es, T_I64); }
            w_emit(es, 256 + op);
        },
        8 => {
            let x = w_data_idx(es);
            let m = w_mem_idx(es);
            if es.w_bad { return; }
            v_need(es, T_I32); v_need(es, T_I32); v_need(es, w_mem_type(es, m));
            w_emit3(es, 264, x, m);
        },
        9 => { let x = w_data_idx(es); w_emit2(es, 265, x); },
        10 => {
            let d = w_mem_idx(es);
            let s = w_mem_idx(es);
            if es.w_bad { return; }
            let td = w_mem_type(es, d);
            let ts = w_mem_type(es, s);
            v_need(es, w_least(td, ts)); v_need(es, ts); v_need(es, td);
            w_emit3(es, 266, d, s);
        },
        11 => {
            let m = w_mem_idx(es);
            if es.w_bad { return; }
            let t = w_mem_type(es, m);
            v_need(es, t); v_need(es, T_I32); v_need(es, t);
            w_emit2(es, 267, m);
        },
        12 => {
            let x = w_elem_idx(es);
            let b = w_tab_idx(es);
            if es.w_bad { return; }
            let m = w_mod(es);
            if !w_under(es, es.w_melems[m.elems + x].t, es.w_mtabs[m.tabs + b].t) { w_fail(es, "type mismatch"); return; }
            v_need(es, T_I32); v_need(es, T_I32); v_need(es, w_tab_type(es, b));
            w_emit3(es, 268, x, b);
        },
        13 => { let x = w_elem_idx(es); w_emit2(es, 269, x); },
        14 => {
            let d = w_tab_idx(es);
            let s = w_tab_idx(es);
            if es.w_bad { return; }
            let m = w_mod(es);
            if !w_under(es, es.w_mtabs[m.tabs + s].t, es.w_mtabs[m.tabs + d].t) { w_fail(es, "type mismatch"); return; }
            let td = w_tab_type(es, d);
            let ts = w_tab_type(es, s);
            v_need(es, w_least(td, ts)); v_need(es, ts); v_need(es, td);
            w_emit3(es, 270, d, s);
        },
        15, 16, 17 => {
            let b = w_tab_idx(es);
            if es.w_bad { return; }
            let t = w_tab_type(es, b);
            let et = es.w_mtabs[w_mod(es).tabs + b].t;
            if op == 15 { v_need(es, t); v_need(es, et); v_push(es, t); }
            if op == 16 { v_push(es, t); }
            if op == 17 { v_need(es, t); v_need(es, et); v_need(es, t); }
            w_emit2(es, 256 + op, b);
        },
        _ => { w_fail(es, "illegal opcode"); },
    }
}

// ----------------------------------------------------------- structs, arrays
fn w_unpacked(t: i64) -> i64 { if t == T_I8 || t == T_I16 { return T_I32; } return t; }
// How an element is read: 0 as it is, 1 to 4 packed, 5 two slots.
fn w_mode(t: i64, signed: bool) -> i64 {
    if t == T_V128 { return 5; }
    if t == T_I8 { if signed { return 1; } return 2; }
    if t == T_I16 { if signed { return 3; } return 4; }
    return 0;
}
fn w_packed(t: i64) -> bool { return t == T_I8 || t == T_I16; }
fn w_bytes(t: i64) -> i64 {
    match t {
        T_I8 => { return 1; },
        T_I16 => { return 2; },
        T_I32, T_F32 => { return 4; },
        T_V128 => { return 16; },
        _ => { return 8; },
    }
    return 8;
}
fn w_ref(ty: i64, nil: bool) -> i64 { if nil { return 17 + 2 * (16 + ty); } return 16 + 2 * (16 + ty); }
fn w_op_gc(es: Es&) {
    let op = w_u32(es);
    if es.w_bad { return; }
    if es.v_const && !(op <= 1 || (op >= 6 && op <= 8) || (op >= 26 && op <= 28)) { w_fail(es, "constant expression required"); return; }
    match op {
        0, 1 => {
            let ty = w_kindidx(es, 1);
            if es.w_bad { return; }
            let t = es.w_types[ty];
            if op == 0 { for i in t.np { let f = es.w_pool[t.start + 3 * (t.np - 1 - i)]; v_need(es, w_unpacked(f)); } }
            else { for i in t.np { if !w_has_default(es.w_pool[t.start + 3 * i]) { w_fail(es, "field type is not defaultable"); return; } } }
            v_push(es, w_ref(ty, false));
            w_emit3(es, 512 + op, ty, t.nr);
        },
        2..6 => {
            let ty = w_kindidx(es, 1);
            let x = w_u32(es);
            if es.w_bad { return; }
            let t = es.w_types[ty];
            if x >= t.np { w_fail(es, "unknown field"); return; }
            let f = es.w_pool[t.start + 3 * x];
            if op == 5 {
                if es.w_pool[t.start + 3 * x + 1] == 0 { w_fail(es, "immutable field"); return; }
                v_need(es, w_unpacked(f));
                v_need(es, w_ref(ty, true));
            } else {
                if w_packed(f) != (op != 2) { w_fail(es, "type mismatch"); return; }
                v_need(es, w_ref(ty, true));
                v_push(es, w_unpacked(f));
            }
            var o: i64 = 514;
            if op == 5 { o = 517; }
            w_emit3(es, o, es.w_pool[t.start + 3 * x + 2], w_mode(f, op == 3));
        },
        6, 7, 8 => {
            let ty = w_kindidx(es, 2);
            if es.w_bad { return; }
            let f = es.w_pool[es.w_types[ty].start];
            var n: i64 = 0;
            if op == 8 {
                n = w_u32(es);
                if n > 10000 { w_fail(es, "too many array elements"); return; }
                for i in n { if es.w_bad { return; } v_need(es, w_unpacked(f)); }
            } else {
                v_need(es, T_I32);
                if op == 6 { v_need(es, w_unpacked(f)); }
                else if !w_has_default(f) { w_fail(es, "element type is not defaultable"); return; }
            }
            v_push(es, w_ref(ty, false));
            w_emit3(es, 512 + op, ty, w_wide(f));
            if op == 8 { w_emit(es, n); }
        },
        9, 10 => {
            let ty = w_kindidx(es, 2);
            var x: i64 = 0;
            if op == 9 { x = w_data_idx(es); } else { x = w_elem_idx(es); }
            if es.w_bad { return; }
            let f = es.w_pool[es.w_types[ty].start];
            if op == 9 { if f >= 16 { w_fail(es, "array type is not numeric or vector"); return; } }
            else if !w_under(es, es.w_melems[w_mod(es).elems + x].t, f) { w_fail(es, "type mismatch"); return; }
            v_need(es, T_I32); v_need(es, T_I32);
            v_push(es, w_ref(ty, false));
            w_emit3(es, 512 + op, ty, x);
            w_emit(es, w_bytes(f));
        },
        11..15 => {
            let ty = w_kindidx(es, 2);
            if es.w_bad { return; }
            let at = es.w_types[ty].start;
            let f = es.w_pool[at];
            if op == 14 {
                if es.w_pool[at + 1] == 0 { w_fail(es, "immutable array"); return; }
                v_need(es, w_unpacked(f)); v_need(es, T_I32); v_need(es, w_ref(ty, true));
            } else {
                if w_packed(f) != (op != 11) { w_fail(es, "type mismatch"); return; }
                v_need(es, T_I32); v_need(es, w_ref(ty, true));
                v_push(es, w_unpacked(f));
            }
            var o: i64 = 523;
            if op == 14 { o = 526; }
            w_emit2(es, o, w_mode(f, op == 12));
        },
        15 => { v_need(es, 17 + 2 * HT_ARRAY); v_push(es, T_I32); w_emit(es, 527); },
        16 => {
            let ty = w_kindidx(es, 2);
            if es.w_bad { return; }
            let at = es.w_types[ty].start;
            if es.w_pool[at + 1] == 0 { w_fail(es, "immutable array"); return; }
            let f = es.w_pool[at];
            v_need(es, T_I32); v_need(es, w_unpacked(f)); v_need(es, T_I32); v_need(es, w_ref(ty, true));
            w_emit2(es, 528, w_mode(f, false));
        },
        17 => {
            let d = w_kindidx(es, 2);
            let s = w_kindidx(es, 2);
            if es.w_bad { return; }
            let at = es.w_types[d].start;
            let from = es.w_types[s].start;
            if es.w_pool[at + 1] == 0 { w_fail(es, "immutable array"); return; }
            let fd = es.w_pool[at];
            let fs = es.w_pool[from];
            if !w_under(es, fs, fd) { w_fail(es, "array types do not match"); return; }
            v_need(es, T_I32); v_need(es, T_I32); v_need(es, w_ref(s, true)); v_need(es, T_I32); v_need(es, w_ref(d, true));
            w_emit2(es, 529, w_wide(fd));
        },
        18, 19 => {
            let ty = w_kindidx(es, 2);
            var x: i64 = 0;
            if op == 18 { x = w_data_idx(es); } else { x = w_elem_idx(es); }
            if es.w_bad { return; }
            let at = es.w_types[ty].start;
            if es.w_pool[at + 1] == 0 { w_fail(es, "immutable array"); return; }
            let f = es.w_pool[at];
            if op == 18 { if f >= 16 { w_fail(es, "array type is not numeric or vector"); return; } }
            else if !w_under(es, es.w_melems[w_mod(es).elems + x].t, f) { w_fail(es, "type mismatch"); return; }
            v_need(es, T_I32); v_need(es, T_I32); v_need(es, T_I32); v_need(es, w_ref(ty, true));
            w_emit3(es, 512 + op, x, w_bytes(f));
        },
        20..24 => {
            let h = w_heap(es);
            if es.w_bad { return; }
            let t = v_pop_ref(es);
            if t != 0 && !w_heap_under(es, w_heap_of(t), w_top(es, h)) { w_fail(es, "type mismatch"); return; }
            if op < 22 { v_push(es, T_I32); } else { v_push(es, 16 + 2 * h + (op & 1)); }
            w_emit3(es, 512 + (op & (-2)), h, op & 1);
        },
        24, 25 => {
            let f = w_u8(es);
            if f > 3 { w_fail(es, "malformed br_on_cast flags"); return; }
            let d = w_u32(es);
            let h1 = w_heap(es);
            let h2 = w_heap(es);
            if es.w_bad { return; }
            let t1 = 16 + 2 * h1 + (f & 1);
            let t2 = 16 + 2 * h2 + (f >> 1);
            if !w_under(es, t2, t1) { w_fail(es, "type mismatch"); return; }
            var rest = t1;      // what is there when it is not t2
            if (t2 & 1) == 1 { rest = t1 & (-2); }
            let s, n = v_label(es, d);
            if es.w_bad { return; }
            if n == 0 { w_fail(es, "type mismatch"); return; }
            v_need(es, t1);
            let end = es.w_pool[s + n - 1];
            if op == 24 { if !w_under(es, t2, end) { w_fail(es, "type mismatch"); return; } }
            else if !w_under(es, rest, end) { w_fail(es, "type mismatch"); return; }
            v_need_all(es, s, n - 1);
            v_push_all(es, s, n - 1);
            w_emit3(es, 512 + op, h2, t2 & 1);
            w_target(es, d);
            if op == 24 { v_push(es, rest); } else { v_push(es, t2); }
        },
        26, 27 => {
            let t = v_pop_ref(es);
            var from = HT_EXTERN;
            var to = HT_ANY;
            if op == 27 { from = HT_ANY; to = HT_EXTERN; }
            if t != 0 && !w_heap_under(es, w_heap_of(t), from) { w_fail(es, "type mismatch"); return; }
            if t == 0 { v_push(es, 16 + 2 * HT_BOT); } else { v_push(es, 16 + 2 * to + (t & 1)); }
            w_emit(es, 512 + op);
        },
        28 => { v_need(es, T_I32); v_push(es, T_I31); w_emit(es, 540); },
        29, 30 => { v_need(es, T_I31 + 1); v_push(es, T_I32); w_emit(es, 512 + op); },
        _ => { w_fail(es, "illegal opcode"); },
    }
}
// The type everything that can be turned into h is under.
fn w_top(es: const Es&, h: i64) -> i64 {
    if h >= 16 { if es.w_types[h - 16].kind == 0 { return HT_FUNC; } return HT_ANY; }
    if h == HT_FUNC || h == HT_NOFUNC { return HT_FUNC; }
    if h == HT_EXTERN || h == HT_NOEXTERN { return HT_EXTERN; }
    if h == HT_EXN || h == HT_NOEXN { return HT_EXN; }
    return HT_ANY;
}

// ------------------------------------------------------------------ vectors
// How the operations after 0xFD are: 0 none, 1 one vector in, one out, 2 two,
// 3 three, 4 a vector and a count, 5 a vector to an i32.
fn w_simd_shape(op: i64) -> i64 {
    match op {
        14, 35..77, 78..82, 101, 102, 110..116, 118..122, 123, 130, 133, 134, 142..148, 149..154, 155..160, 174, 177, 181..187, 188..192, 206, 209, 213..224, 228..236, 240..248, 256, 269..275 => { return 2; },
        77, 94..99, 103..107, 116, 117, 122, 124..130, 135..139, 148, 160, 161, 167..171, 192, 193, 199..203, 224, 225, 227, 236, 237, 239, 248..256, 257..261 => { return 1; },
        82, 261..269, 275 => { return 3; },
        107..110, 139..142, 171..174, 203..206 => { return 4; },
        83, 99, 100, 131, 132, 163, 164, 195, 196 => { return 5; },
        _ => { return 0; },
    }
    return 0;
}
fn w_lane_type(op: i64) -> i64 {
    match op {
        21..29 => { return T_I32; },
        29, 30 => { return T_I64; },
        31, 32 => { return T_F32; },
        _ => { return T_F64; },
    }
    return T_F64;
}
fn w_lanes(op: i64) -> i64 {
    match op {
        21..24 => { return 16; },
        24..27 => { return 8; },
        27, 28, 31, 32 => { return 4; },
        _ => { return 2; },
    }
    return 2;
}
fn w_op_simd(es: Es&) {
    let op = w_u32(es);
    if es.w_bad { return; }
    if es.v_const && op != 12 { w_fail(es, "constant expression required"); return; }
    let o = 1024 + op;
    if op <= 11 || op == 92 || op == 93 {
        var most: i64 = 8;
        match op {
            0, 11 => { most = 16; },
            7 => { most = 1; },
            8 => { most = 2; },
            9, 92 => { most = 4; },
            _ => {},
        }
        let x, off = w_memarg(es, most);
        if es.w_bad { return; }
        if op == 11 { v_need(es, T_V128); }
        v_need(es, w_mem_type(es, x));
        if op != 11 { v_push(es, T_V128); }
        w_emit3(es, o, x, off);
        return;
    }
    if op >= 84 && op <= 91 {
        let size = (1 as i64) << ((op - 84) & 3);
        let x, off = w_memarg(es, size);
        let lane = w_u8(es);
        if es.w_bad { return; }
        if lane >= 16 / size { w_fail(es, "invalid lane index"); return; }
        v_need(es, T_V128);
        v_need(es, w_mem_type(es, x));
        if op < 88 { v_push(es, T_V128); }
        w_emit3(es, o, x, off);
        w_emit(es, lane);
        return;
    }
    if op == 12 || op == 13 {
        var lo: u64 = 0;
        var hi: u64 = 0;
        for i in 16 {
            let b = w_u8(es);
            if op == 13 && b >= 32 { w_fail(es, "invalid lane index"); return; }
            if i < 8 { lo = lo | ((b as! u64) << ((i * 8) as! u64)); } else { hi = hi | ((b as! u64) << (((i - 8) * 8) as! u64)); }
        }
        if op == 12 { v_push(es, T_V128); w_emit3(es, WO_CONST2, lo as! i64, hi as! i64); return; }
        v_need(es, T_V128); v_need(es, T_V128); v_push(es, T_V128);
        w_emit3(es, o, lo as! i64, hi as! i64);
        return;
    }
    if op >= 15 && op <= 20 {
        var t: i64 = T_I32;
        if op == 18 { t = T_I64; }
        if op == 19 { t = T_F32; }
        if op == 20 { t = T_F64; }
        v_need(es, t);
        v_push(es, T_V128);
        w_emit(es, o);
        return;
    }
    if op >= 21 && op <= 34 {
        let lane = w_u8(es);
        if lane >= w_lanes(op) { w_fail(es, "invalid lane index"); return; }
        let replace = op == 23 || op == 26 || op == 28 || op == 30 || op == 32 || op == 34;
        if replace { v_need(es, w_lane_type(op)); }
        v_need(es, T_V128);
        if replace { v_push(es, T_V128); } else { v_push(es, w_lane_type(op)); }
        w_emit2(es, o, lane);
        return;
    }
    let shape = w_simd_shape(op);
    match shape {
        1 => { v_need(es, T_V128); v_push(es, T_V128); },
        2 => { v_need(es, T_V128); v_need(es, T_V128); v_push(es, T_V128); },
        3 => { v_need(es, T_V128); v_need(es, T_V128); v_need(es, T_V128); v_push(es, T_V128); },
        4 => { v_need(es, T_I32); v_need(es, T_V128); v_push(es, T_V128); },
        5 => { v_need(es, T_V128); v_push(es, T_I32); },
        _ => { w_fail(es, "illegal opcode"); },
    }
    w_emit(es, o);
}

// Register bytecode for scalar functions. The low byte selects the
// operation. The next three bytes hold register indices or small operands.
// The high half carries a constant, an offset, or a code address. Before
// a branch target is known it links the list of branches awaiting patching.
// The compiler spills pending local reads before writes. A control-flow
// join prevents later instructions from folding across the target.
fn vr_ins(op: i64, a: i64, b: i64, c: i64, imm: i64) -> u64 {
    return ((op & 255) as! u64)
        | (((a & 255) as! u64) << 8)
        | (((b & 255) as! u64) << 16)
        | (((c & 255) as! u64) << 24)
        | (((imm as! u64) & 4294967295) << 32);
}
fn vr_ins_u16(op: i64, a: i64, imm16: i64, target: i64) -> u64 {
    return ((op & 255) as! u64)
        | (((a & 255) as! u64) << 8)
        | (((imm16 & 65535) as! u64) << 16)
        | (((target as! u64) & 4294967295) << 32);
}
fn vr_emit(es: Es&, ins: u64) -> i64 {
    let pc = es.w_rc.len;
    es.w_rc.push(ins);
    return pc;
}
fn vr_patch(es: Es&, chain: i64) {
    let dst = es.w_rc.len as! u64;
    var p = chain;
    while p >= 0 {
        let w = es.w_rc[p];
        let next = ((w >> 32) as! u32) as! i32;
        es.w_rc[p] = (w & 4294967295) | (dst << 32);
        p = next as i64;
    }
    if chain >= 0 { es.v_rbar = es.w_rc.len; }
}
fn vr_push(es: Es&, ty: i64, kind: i64, reg: i64, val: u64, pc: i64) {
    let slot = es.v_h;
    if slot >= 256 { es.v_rfall = true; return; }
    es.v_t.push(ty);
    es.v_vs.push(WVS { kind: kind as! i32, reg: reg as! i32, slot: slot as! i32, pc: pc as! i32, val: val });
    es.v_h += 1;
    if es.v_h > es.v_max { es.v_max = es.v_h; }
}
fn vr_pop(es: Es&) -> i64, WVS {
    let ci = es.v_c.len - 1;
    if es.v_t.len == es.v_c[ci].h {
        if !es.v_c[ci].dead { w_fail(es, "type mismatch: not enough arguments on the stack"); }
        return 0, WVS { kind: 0, reg: 0, slot: es.v_h as! i32, pc: -1, val: 0 };
    }
    let i = es.v_t.len - 1;
    let ty = es.v_t[i];
    let e = es.v_vs[i];
    es.v_t.resize(i);
    es.v_vs.resize(i);
    es.v_h -= 1;
    return ty, e;
}
fn vr_need(es: Es&, t: i64) -> WVS {
    let a, e = vr_pop(es);
    if a != t && !w_under(es, a, t) { w_fail(es, "type mismatch"); }
    return e;
}
fn vr_dead(es: Es&) {
    let i = es.v_c.len - 1;
    let c = es.v_c[i];
    es.v_t.resize(c.h);
    es.v_vs.resize(c.h);
    es.v_h = c.sh;
    es.v_c[i].dead = true;
}
fn vr_has_local(es: const Es&, loc: i64, count: i64) -> bool {
    for k in count {
        if es.v_vs[k].kind == 1 && es.v_vs[k].reg == loc { return true; }
    }
    return false;
}
fn vr_clear_pc(es: Es&, p: i64) {
    var k = es.v_vs.len - 1;
    while k >= 0 && es.v_vs[k].pc == p {
        es.v_vs[k].pc = -1;
        k -= 1;
    }
}
fn vr_emit_mov(es: Es&, dst: i64, src: i64) {
    if es.w_rc.len > es.v_rbar {
        let p = es.w_rc.len - 1;
        let w = es.w_rc[p];
        if ((w & 255) as! i64) == ROP_MOV {
            let d1 = ((w >> 8) & 255) as! i64;
            let s1 = ((w >> 16) & 255) as! i64;
            es.w_rc[p] = vr_ins(ROP_MOV2, d1, s1, dst, src);
            return;
        }
    }
    vr_emit(es, vr_ins(ROP_MOV, dst, src, 0, 0));
}
fn vr_spill_local(es: Es&, loc: i64) {
    for k in es.v_vs.len {
        if es.v_vs[k].kind == 1 && (es.v_vs[k].reg as i64) == loc {
            let sl: i64 = es.v_vs[k].slot;
            vr_emit_mov(es, sl, loc);
            es.v_vs[k] = WVS { kind: 0, reg: sl as! i32, slot: sl as! i32, pc: -1, val: 0 };
        }
    }
}
fn vr_spill_below(es: Es&, h: i64) {
    for k in h {
        if es.v_vs[k].kind == 1 {
            let sl: i64 = es.v_vs[k].slot;
            vr_emit_mov(es, sl, es.v_vs[k].reg);
            es.v_vs[k] = WVS { kind: 0, reg: sl as! i32, slot: sl as! i32, pc: -1, val: 0 };
        }
    }
}
fn vr_emit_const(es: Es&, dst: i64, kind: i64, val: u64) -> i64 {
    if kind == 2 {
        if val == 0 && es.w_rc.len > es.v_rbar {
            let p = es.w_rc.len - 1;
            let w = es.w_rc[p];
            let pop = (w & 255) as! i64;
            if pop == ROP_MOV_I32 && (w >> 32) == 0 {
                let r0 = ((w >> 8) & 255) as! i64;
                es.w_rc[p] = vr_ins(ROP_ZERO2, r0, dst, dst, 0);
                return p;
            }
            if pop == ROP_ZERO2 && (w >> 32) == 0 {
                let r0 = ((w >> 8) & 255) as! i64;
                let r1 = ((w >> 16) & 255) as! i64;
                es.w_rc[p] = vr_ins(ROP_ZERO2, r0, r1, dst, 1);
                return p;
            }
        }
        return vr_emit(es, vr_ins(ROP_MOV_I32, dst, 0, 0, val as! i64));
    }
    let sv = val as! i64;
    if ((sv as! i32) as i64) == sv { return vr_emit(es, vr_ins(ROP_MOV_I64_S, dst, 0, 0, sv)); }
    let p = vr_emit(es, vr_ins(ROP_MOV_K64, dst, 0, 0, 0));
    es.w_rc.push(val);
    es.v_rbar = es.w_rc.len;
    return p;
}
fn vr_to_reg(es: Es&, e: WVS) -> i64 {
    if e.kind == 0 || e.kind == 1 { return e.reg; }
    if e.slot >= 256 { es.v_rfall = true; return 0; }
    vr_emit_const(es, e.slot, e.kind, e.val);
    return e.slot;
}
fn vr_materialize_to(es: Es&, dst: i64, e: WVS) {
    if e.kind == 0 || e.kind == 1 {
        if e.reg != dst { vr_emit_mov(es, dst, e.reg); }
    } else {
        vr_emit_const(es, dst, e.kind, e.val);
    }
}
fn vr_materialize_top(es: Es&, n: i64, base_slot: i64) {
    let start = es.v_vs.len - n;
    for i in n {
        let idx = start + i;
        vr_materialize_to(es, base_slot + i, es.v_vs[idx]);
        let s32 = (base_slot + i) as! i32;
        es.v_vs[idx] = WVS { kind: 0, reg: s32, slot: s32, pc: -1, val: 0 };
    }
}
fn vr_copy_top(es: Es&, n: i64, base_slot: i64) {
    let start = es.v_vs.len - n;
    for i in n {
        vr_materialize_to(es, base_slot + i, es.v_vs[start + i]);
    }
}
fn vr_top_already_at(es: const Es&, n: i64, base_slot: i64) -> bool {
    let start = es.v_vs.len - n;
    for i in n {
        let e = es.v_vs[start + i];
        if e.kind != 0 || e.reg != base_slot + i { return false; }
    }
    return true;
}
fn vr_cmp_swap(k: i64) -> i64 {
    match k {
        2 => { return 4; },
        4 => { return 2; },
        3 => { return 5; },
        5 => { return 3; },
        6 => { return 8; },
        8 => { return 6; },
        7 => { return 9; },
        9 => { return 7; },
        _ => { return k; },
    }
    return k;
}
fn vr_cmp_inv(k: i64) -> i64 {
    if k < 2 { return k ^ 1; }
    return (k & 1) + 10 - (k & (-2));
}
fn vr_cmp_is_unsigned(k: i64) -> bool { return k == 3 || k == 5 || k == 7 || k == 9; }
fn vr_imm16_ok(k: i64, imm: u64) -> bool {
    if vr_cmp_is_unsigned(k) { return imm <= 65535; }
    let sv = ((imm as! u32) as! i32) as i64;
    return sv >= -32768 && sv <= 32767;
}
fn vr_br_op(k: i64) -> i64 {
    match k {
        0 => { return ROP_BR_EQ; },
        1 => { return ROP_BR_NE; },
        2 => { return ROP_BR_LT_S; },
        3 => { return ROP_BR_LT_U; },
        4 => { return ROP_BR_GT_S; },
        5 => { return ROP_BR_GT_U; },
        6 => { return ROP_BR_LE_S; },
        7 => { return ROP_BR_LE_U; },
        8 => { return ROP_BR_GE_S; },
        _ => { return ROP_BR_GE_U; },
    }
    return ROP_BR_GE_U;
}
fn vr_br_imm_op(k: i64) -> i64 {
    match k {
        0 => { return ROP_BR_EQ_I; },
        1 => { return ROP_BR_NE_I; },
        2 => { return ROP_BR_LT_S_I; },
        3 => { return ROP_BR_LT_U_I; },
        4 => { return ROP_BR_GT_S_I; },
        5 => { return ROP_BR_GT_U_I; },
        6 => { return ROP_BR_LE_S_I; },
        7 => { return ROP_BR_LE_U_I; },
        8 => { return ROP_BR_GE_S_I; },
        _ => { return ROP_BR_GE_U_I; },
    }
    return ROP_BR_GE_U_I;
}
fn vr_magic_u32(d: u64) -> bool, u64, i64 {
    if d < 3 || d >= 2147483648 || (d & (d - 1)) == 0 { return false, 0, 0; }
    let l = 63 - (clz(d) as i64);
    let sh = 32 + l;
    let p2 = (1 as u64) << (sh as! u64);
    let rem = p2 % d;
    let e = d - rem;
    let m = (p2 / d) + 1;
    if m <= 4294967295 && 4294967295 * e < p2 { return true, m, sh; }
    return false, 0, 0;
}
// Emit a conditional branch on `cond` (if invert==false: branch when !=0; if invert==true: branch when ==0).
// Fold an adjacent comparison or bit test only inside this basic block.
fn vr_emit_cond_br(es: Es&, cond: WVS, invert: bool, target: i64) -> i64 {
    if cond.kind == 0 && cond.pc >= es.v_rbar && cond.pc == es.w_rc.len - 1 {
        let p = cond.pc;
        let w = es.w_rc[p];
        let pop = (w & 255) as! i64;
        let pb = ((w >> 16) & 255) as! i64;
        let pc2 = ((w >> 24) & 255) as! i64;
        let pimm = w >> 32;
        if pop == ROP_I32_EQZ {
            if p > es.v_rbar && pb >= es.v_c[0].sh {
                let pw = es.w_rc[p - 1];
                if ((pw & 255) as! i64) == ROP_I32_AND_I && (((pw >> 8) & 255) as! i64) == pb && (pw >> 32) <= 65535 {
                    let bop = if invert { ROP_BR_TEST_NZ } else { ROP_BR_TEST_Z };
                    vr_clear_pc(es, p - 1);
                    es.w_rc[p - 1] = vr_ins_u16(bop, ((pw >> 16) & 255) as! i64, (pw >> 32) as! i64, target);
                    es.w_rc.resize(p);
                    return p - 1;
                }
            }
            let bop = if invert { ROP_BR_NZ } else { ROP_BR_Z };
            es.w_rc[p] = vr_ins(bop, pb, 0, 0, target);
            return p;
        }
        if pop == ROP_I32_AND_I && pimm <= 65535 {
            let bop = if invert { ROP_BR_TEST_Z } else { ROP_BR_TEST_NZ };
            es.w_rc[p] = vr_ins_u16(bop, pb, pimm as! i64, target);
            return p;
        }
        if pop >= ROP_I32_EQ && pop <= ROP_I32_GE_U {
            var k = pop - ROP_I32_EQ;
            if invert { k = vr_cmp_inv(k); }
            let bop = vr_br_op(k);
            // Fuse loop backedge: `a = a +/- s8; if (a <u b or a != b) goto target` (either operand order)
            if (bop == ROP_BR_LT_U || bop == ROP_BR_GT_U || bop == ROP_BR_NE) && pb != pc2 && p > es.v_rbar {
                let pw = es.w_rc[p - 1];
                let prev_op = (pw & 255) as! i64;
                let pa = ((pw >> 8) & 255) as! i64;
                let psrc = ((pw >> 16) & 255) as! i64;
                if (prev_op == ROP_I32_ADD_I || prev_op == ROP_I32_SUB_I) && pa == psrc {
                    var step = (((pw >> 32) as! u32) as! i32) as i64;
                    if prev_op == ROP_I32_SUB_I { step = 0 - step; }
                    if step >= -128 && step <= 127 {
                        if pa == pb && (bop == ROP_BR_LT_U || bop == ROP_BR_NE) {
                            let sop = if bop == ROP_BR_LT_U { ROP_STEP_BR_LT_U } else { ROP_STEP_BR_NE };
                            vr_clear_pc(es, p - 1);
                            es.w_rc[p - 1] = vr_ins(sop, pb, pc2, step & 255, target);
                            es.w_rc.resize(p);
                            return p - 1;
                        }
                        if pa == pc2 && (bop == ROP_BR_GT_U || bop == ROP_BR_NE) {
                            let sop = if bop == ROP_BR_GT_U { ROP_STEP_BR_LT_U } else { ROP_STEP_BR_NE };
                            vr_clear_pc(es, p - 1);
                            es.w_rc[p - 1] = vr_ins(sop, pc2, pb, step & 255, target);
                            es.w_rc.resize(p);
                            return p - 1;
                        }
                    }
                }
            }
            es.w_rc[p] = vr_ins(bop, pb, pc2, 0, target);
            return p;
        }
        if pop >= ROP_I32_EQ_I && pop <= ROP_I32_GE_U_I {
            var k = pop - ROP_I32_EQ_I;
            if invert { k = vr_cmp_inv(k); }
            let biop = vr_br_imm_op(k);
            // Fuse unrolled/countdown loop backedge: `a = a +/- s8; if (a >u u8) goto target`
            if biop == ROP_BR_GT_U_I && pimm <= 255 && p > es.v_rbar {
                let pw = es.w_rc[p - 1];
                let prev_op = (pw & 255) as! i64;
                let pa = ((pw >> 8) & 255) as! i64;
                let psrc = ((pw >> 16) & 255) as! i64;
                if pa == pb && psrc == pb && (prev_op == ROP_I32_ADD_I || prev_op == ROP_I32_SUB_I) {
                    var step = (((pw >> 32) as! u32) as! i32) as i64;
                    if prev_op == ROP_I32_SUB_I { step = 0 - step; }
                    if step >= -128 && step <= 127 {
                        vr_clear_pc(es, p - 1);
                        es.w_rc[p - 1] = vr_ins(ROP_STEP_BR_GT_U_I, pb, pimm as! i64, step & 255, target);
                        es.w_rc.resize(p);
                        return p - 1;
                    }
                }
            }
            if vr_imm16_ok(k, pimm) {
                es.w_rc[p] = vr_ins_u16(biop, pb, pimm as! i64, target);
                return p;
            }
        }
        if !invert && pop == ROP_F64_GT {
            es.w_rc[p] = vr_ins(ROP_BR_F64_GT, pb, pc2, 0, target);
            return p;
        }
        if !invert && pop == ROP_F64_LT {
            es.w_rc[p] = vr_ins(ROP_BR_F64_LT, pb, pc2, 0, target);
            return p;
        }
    }
    let cr = vr_to_reg(es, cond);
    // Fuse countdown loop backedge: `cr = cr +/- s8; br_if cr` -> `STEP_BR_GT_U_I(cr, 0, s8)`
    if !invert && es.w_rc.len > es.v_rbar {
        let p = es.w_rc.len - 1;
        let pw = es.w_rc[p];
        let prev_op = (pw & 255) as! i64;
        let pa = ((pw >> 8) & 255) as! i64;
        let psrc = ((pw >> 16) & 255) as! i64;
        if pa == cr && psrc == cr && (prev_op == ROP_I32_ADD_I || prev_op == ROP_I32_SUB_I) {
            var step = (((pw >> 32) as! u32) as! i32) as i64;
            if prev_op == ROP_I32_SUB_I { step = 0 - step; }
            if step >= -128 && step <= 127 {
                vr_clear_pc(es, p);
                es.w_rc[p] = vr_ins(ROP_STEP_BR_GT_U_I, cr, 0, step & 255, target);
                return p;
            }
        }
    }
    let bop = if invert { ROP_BR_Z } else { ROP_BR_NZ };
    return vr_emit(es, vr_ins(bop, cr, 0, 0, target));
}
fn vr_chain_target(es: Es&, d: i64, br_pc: i64) {
    let ci = es.v_c.len - 1 - d;
    let c = es.v_c[ci];
    if c.op == 3 {
        es.w_rc[br_pc] = (es.w_rc[br_pc] & 4294967295) | ((c.pc as! u64) << 32);
    } else {
        es.w_rc[br_pc] = (es.w_rc[br_pc] & 4294967295) | (((c.patch as! u32) as u64) << 32);
        es.v_c[ci].patch = br_pc;
    }
}
fn vr_check_types(es: Es&, s: i64, n: i64) -> bool {
    for i in n { if es.w_pool[s + i] > T_F64 { es.v_rfall = true; return false; } }
    return true;
}
fn vr_validate_pop_all(es: Es&, s: i64, n: i64) {
    for i in n { let t = es.w_pool[s + n - 1 - i]; vr_need(es, t); }
}
fn vr_open(es: Es&, op: i64, ps: i64, pn: i64, rs: i64, rn: i64, alt: i64) {
    let h = es.v_t.len;
    let sh = es.v_h;
    es.v_c.push(WCtl { op: op, ps: ps, pn: pn, rs: rs, rn: rn, h: h, sh: sh, alt: alt, pc: es.w_rc.len });
    for i in pn { vr_push(es, es.w_pool[ps + i], 0, es.v_h, 0, -1); }
}
fn vr_close(es: Es&) -> WCtl {
    let c = v_ctl(es);
    vr_validate_pop_all(es, c.rs, c.rn);
    if es.v_t.len != c.h { w_fail(es, "type mismatch: values remaining on stack at end of block"); }
    es.v_h = c.sh;
    es.v_c.resize(es.v_c.len - 1);
    return c;
}
fn w_body_reg(es: Es&, id: i64, ty: i64, ps: i64, ls: i64, rs: i64, rn: i64, stop: i64) -> bool {
    let rc_pc = es.w_rc.len;
    es.v_c.clear();
    es.v_t.clear();
    es.v_vs.clear();
    es.v_lt.clear();
    es.v_max = es.v_h;
    es.v_rs = rs;
    es.v_rn = rn;
    es.v_rbar = rc_pc;
    es.v_rfall = false;
    es.v_c.push(WCtl { op: 2, rs: rs, rn: rn, h: 0, sh: es.v_h, pc: rc_pc });
    while es.v_c.len > 0 && !es.w_bad && !es.v_rfall { wr_op(es); }
    if es.w_bad { return true; }
    if es.v_rfall { return false; }
    if es.w_pos != stop { w_fail(es, "END opcode expected"); return true; }
    if es.v_max > 256 { return false; }
    es.w_codes.push(WCode { pc: rc_pc, ty: ty, ps: ps, rs: rn, ls: ls, max: es.v_max, t0: 0, t1: 0, reg: true });
    return true;
}
fn wr_op(es: Es&) {
    let op = w_u8(es);
    if es.w_bad { return; }
    let dead = es.v_c[es.v_c.len - 1].dead;
    // Reachability and stack polymorphism are scoped to a control frame.
    // In particular, a nested block still requires its inputs and br_if
    // produces its declared label values even in dead code. Let the stack
    // compiler validate dead instructions other than the closing else/end.
    if dead && op != 0x05 && op != 0x0B { es.v_rfall = true; return; }
    // Constants
    if op == 0x41 {
        let v = w_sleb(es, 32);
        if !dead { vr_push(es, T_I32, 2, 0, (v as! u64) & 4294967295, -1); } else { vr_push(es, T_I32, 0, 0, 0, -1); }
        return;
    }
    if op == 0x42 {
        let v = w_sleb(es, 64);
        if !dead { vr_push(es, T_I64, 3, 0, v as! u64, -1); } else { vr_push(es, T_I64, 0, 0, 0, -1); }
        return;
    }
    if op == 0x43 || op == 0x44 {
        var n: i64 = 4;
        if op == 0x44 { n = 8; }
        var v: u64 = 0;
        for i in n { let b = w_u8(es); v = v | ((b as! u64) << ((i * 8) as! u64)); }
        if op == 0x43 {
            if !dead { vr_push(es, T_F32, 2, 0, v, -1); } else { vr_push(es, T_F32, 0, 0, 0, -1); }
        } else {
            if !dead { vr_push(es, T_F64, 3, 0, v, -1); } else { vr_push(es, T_F64, 0, 0, 0, -1); }
        }
        return;
    }
    // Locals
    if op == 0x20 {
        let x = w_local_idx(es);
        if es.w_bad { return; }
        let t = es.v_l[x];
        if !dead { vr_push(es, t, 1, x, 0, -1); } else { vr_push(es, t, 0, 0, 0, -1); }
        return;
    }
    if op == 0x21 || op == 0x22 {
        let x = w_local_idx(es);
        if es.w_bad { return; }
        let t = es.v_l[x];
        let e = vr_need(es, t);
        if es.w_bad { return; }
        if !dead {
            var retargeted = false;
            if e.kind == 0 && e.pc >= es.v_rbar && e.pc == es.w_rc.len - 1 && !vr_has_local(es, x, es.v_vs.len) {
                let w = es.w_rc[e.pc];
                es.w_rc[e.pc] = (w & 18446744073709486335) | (((x & 255) as! u64) << 8);
                retargeted = true;
            }
            if !retargeted {
                vr_spill_local(es, x);
                vr_materialize_to(es, x, e);
            }
        }
        if op == 0x22 {
            if !dead { vr_push(es, t, 1, x, 0, -1); } else { vr_push(es, t, 0, 0, 0, -1); }
        }
        return;
    }
    // Numeric ops (0x45..0xC4)
    if op >= 0x45 && op <= 0xC4 {
        wr_op_num(es, op, dead);
        return;
    }
    // Memory loads & stores (0x28..0x3E)
    if op >= 0x28 && op <= 0x3E {
        wr_op_mem(es, op, dead);
        return;
    }
    // Control ops (< 0x1A)
    if op < 0x1A {
        wr_op_control(es, op, dead);
        return;
    }
    // Parametric, globals, memory size/grow, 0xFC bulk/sat
    match op {
        0x1A => { vr_pop(es); },
        0x1B, 0x1C => {
            var ty: i64 = 0;
            if op == 0x1C {
                let n = w_count(es);
                if n != 1 { w_fail(es, "invalid result arity"); return; }
                ty = w_valtype(es);
                if ty > T_F64 { es.v_rfall = true; return; }
            }
            let cond = vr_need(es, T_I32);
            let tb, eb = vr_pop(es);
            let ta, ea = vr_pop(es);
            if op == 0x1C {
                if !w_under(es, tb, ty) || !w_under(es, ta, ty) { w_fail(es, "type mismatch"); return; }
            } else {
                if ta >= 16 || tb >= 16 || (ta != 0 && tb != 0 && ta != tb) { w_fail(es, "type mismatch"); return; }
                ty = max(ta, tb);
                if ty > T_F64 { es.v_rfall = true; return; }
            }
            if !dead {
                let dst = es.v_h;
                if dst >= 256 { es.v_rfall = true; return; }
                var p: i64 = -1;
                if ea.kind == 2 && eb.kind == 2 {
                    let va = ((ea.val as! u32) as! i32) as i64;
                    let vb = ((eb.val as! u32) as! i32) as i64;
                    if va >= -32768 && va <= 32767 && vb >= -32768 && vb <= 32767 {
                        let rc = vr_to_reg(es, cond);
                        p = vr_emit(es, vr_ins(ROP_SELECT_KK, dst, rc, 0, (va & 65535) | ((vb & 65535) << 16)));
                    } else {
                        let ra = vr_to_reg(es, ea);
                        let rb = vr_to_reg(es, eb);
                        let rc = vr_to_reg(es, cond);
                        p = vr_emit(es, vr_ins(ROP_SELECT, dst, ra, rb, rc));
                    }
                } else if ea.kind == 2 && eb.kind != 2 {
                    let rb = vr_to_reg(es, eb);
                    let rc = vr_to_reg(es, cond);
                    p = vr_emit(es, vr_ins(ROP_SELECT_K1, dst, rb, rc, ea.val as! i64));
                } else if eb.kind == 2 && ea.kind != 2 {
                    let ra = vr_to_reg(es, ea);
                    let rc = vr_to_reg(es, cond);
                    p = vr_emit(es, vr_ins(ROP_SELECT_K2, dst, ra, rc, eb.val as! i64));
                } else {
                    let ra = vr_to_reg(es, ea);
                    let rb = vr_to_reg(es, eb);
                    let rc = vr_to_reg(es, cond);
                    p = vr_emit(es, vr_ins(ROP_SELECT, dst, ra, rb, rc));
                }
                vr_push(es, ty, 0, dst, 0, p);
            } else { vr_push(es, ty, 0, 0, 0, -1); }
        },
        0x23 => {
            let x = w_global_idx(es);
            if es.w_bad { return; }
            let g = es.w_mglobs[w_mod(es).globs + x];
            if g.t > T_F64 { es.v_rfall = true; return; }
            if !dead {
                let dst = es.v_h;
                if dst >= 256 { es.v_rfall = true; return; }
                let p = vr_emit(es, vr_ins(ROP_GGET, dst, 0, 0, x));
                vr_push(es, g.t, 0, dst, 0, p);
            } else { vr_push(es, g.t, 0, 0, 0, -1); }
        },
        0x24 => {
            let x = w_global_idx(es);
            if es.w_bad { return; }
            let g = es.w_mglobs[w_mod(es).globs + x];
            if !g.mutable { w_fail(es, "immutable global"); return; }
            if g.t > T_F64 { es.v_rfall = true; return; }
            let e = vr_need(es, g.t);
            if !dead && !es.w_bad {
                let r = vr_to_reg(es, e);
                vr_emit(es, vr_ins(ROP_GSET, r, 0, 0, x));
            }
        },
        0x3F, 0x40 => {
            let x = w_mem_idx(es);
            if es.w_bad { return; }
            if x != 0 { es.v_rfall = true; return; }
            if op == 0x40 {
                let e = vr_need(es, T_I32);
                if !dead && !es.w_bad {
                    let dst = es.v_h;
                    if dst >= 256 { es.v_rfall = true; return; }
                    let r = vr_to_reg(es, e);
                    vr_emit(es, vr_ins(ROP_MEM_GROW, dst, r, 0, 0));
                    vr_push(es, T_I32, 0, dst, 0, -1);
                } else { vr_push(es, T_I32, 0, 0, 0, -1); }
            } else {
                if !dead {
                    let dst = es.v_h;
                    if dst >= 256 { es.v_rfall = true; return; }
                    let p = vr_emit(es, vr_ins(ROP_MEM_SIZE, dst, 0, 0, 0));
                    vr_push(es, T_I32, 0, dst, 0, p);
                } else { vr_push(es, T_I32, 0, 0, 0, -1); }
            }
        },
        0xFC => {
            let sub = w_u32(es);
            if es.w_bad { return; }
            if sub <= 7 {
                let src_t = if (sub & 2) == 0 { T_F32 } else { T_F64 };
                let dst_t = if sub < 4 { T_I32 } else { T_I64 };
                let e = vr_need(es, src_t);
                if !dead && !es.w_bad {
                    let dst = es.v_h;
                    if dst >= 256 { es.v_rfall = true; return; }
                    let r = vr_to_reg(es, e);
                    let p = vr_emit(es, vr_ins(ROP_CONV_SAT, dst, r, 0, 256 + sub));
                    vr_push(es, dst_t, 0, dst, 0, p);
                } else { vr_push(es, dst_t, 0, 0, 0, -1); }
            } else if sub == 10 {
                let d = w_mem_idx(es);
                let s = w_mem_idx(es);
                if es.w_bad { return; }
                if d != 0 || s != 0 { es.v_rfall = true; return; }
                let en = vr_need(es, T_I32);
                let esrc = vr_need(es, T_I32);
                let edst = vr_need(es, T_I32);
                if !dead && !es.w_bad {
                    let rd = vr_to_reg(es, edst);
                    let rs = vr_to_reg(es, esrc);
                    let rn = vr_to_reg(es, en);
                    vr_emit(es, vr_ins(ROP_MEM_COPY, rd, rs, rn, 0));
                }
            } else if sub == 11 {
                let m = w_mem_idx(es);
                if es.w_bad { return; }
                if m != 0 { es.v_rfall = true; return; }
                let en = vr_need(es, T_I32);
                let ev = vr_need(es, T_I32);
                let edst = vr_need(es, T_I32);
                if !dead && !es.w_bad {
                    let rd = vr_to_reg(es, edst);
                    let rv = vr_to_reg(es, ev);
                    let rn = vr_to_reg(es, en);
                    vr_emit(es, vr_ins(ROP_MEM_FILL, rd, rv, rn, 0));
                }
            } else { es.v_rfall = true; }
        },
        _ => { es.v_rfall = true; },
    }
}
fn wr_op_mem(es: Es&, op: i64, dead: bool) {
    let size, t = w_access(op);
    let x, off = w_memarg(es, size);
    if es.w_bad { return; }
    if x != 0 { es.v_rfall = true; return; }
    if op >= 0x36 {
        let ev = vr_need(es, t);
        let ea = vr_need(es, T_I32);
        if dead || es.w_bad { return; }
        var rop = ROP_ST32;
        match op {
            0x36, 0x38, 0x3E => { rop = ROP_ST32; },
            0x37, 0x39 => { rop = ROP_ST64; },
            0x3A, 0x3C => { rop = ROP_ST8; },
            _ => { rop = ROP_ST16; },
        }
        // Fuse constant 32-bit stores (s16 immediate) and zero 64-bit stores
        if rop == ROP_ST32 && ev.kind == 2 {
            let sv = ((ev.val as! u32) as! i32) as i64;
            if sv >= -32768 && sv <= 32767 {
                let ra = vr_to_reg(es, ea);
                vr_emit(es, vr_ins_u16(ROP_ST32_I, ra, sv & 65535, off));
                return;
            }
        }
        if rop == ROP_ST64 && ev.kind == 3 && ev.val == 0 {
            let ra = vr_to_reg(es, ea);
            vr_emit(es, vr_ins(ROP_ST64_Z, ra, 0, 0, off));
            return;
        }
        // Fuse LD32 + ST32 into ROP_CPY32 (both offsets <= 65535)
        if rop == ROP_ST32 && off <= 65535 && ev.kind == 0 && ev.pc >= es.v_rbar && ev.pc == es.w_rc.len - 1 && (ea.kind == 0 || ea.kind == 1) {
            let w = es.w_rc[ev.pc];
            let pimm = w >> 32;
            if ((w & 255) as! i64) == ROP_LD32 && pimm <= 65535 {
                let ld_src = ((w >> 16) & 255) as! i64;
                es.w_rc[ev.pc] = vr_ins(ROP_CPY32, ea.reg, ld_src, 0, (pimm as! i64) | ((off & 65535) << 16));
                return;
            }
        }
        // Fuse indexed address into i32.store when ev emitted no instructions after ea
        if rop == ROP_ST32 && ea.kind == 0 && ea.pc >= es.v_rbar && ea.pc == es.w_rc.len - 1 && (ev.kind == 0 || ev.kind == 1) {
            let w = es.w_rc[ea.pc];
            let pop = (w & 255) as! i64;
            let pb = ((w >> 16) & 255) as! i64;
            let pc2 = ((w >> 24) & 255) as! i64;
            let pimm = w >> 32;
            if pop == ROP_I32_ADD_SHL && (pimm & 31) == 2 {
                es.w_rc[ea.pc] = vr_ins(ROP_ST32_IDX2, pb, ev.reg, pc2, off);
                return;
            }
            if pop == ROP_I32_ADD {
                es.w_rc[ea.pc] = vr_ins(ROP_ST32_IDX0, pb, ev.reg, pc2, off);
                return;
            }
            if pop == ROP_I32_SHL_I && (pimm & 31) == 2 {
                es.w_rc[ea.pc] = vr_ins(ROP_ST32_SHL2, pb, ev.reg, 0, off);
                return;
            }
        }
        let ra = vr_to_reg(es, ea);
        let rv = vr_to_reg(es, ev);
        // Fuse LD32_ADD(dst, acc, ptr, 0) + ST32(ptr, dst, off) with any 32-bit off
        if rop == ROP_ST32 && es.w_rc.len > es.v_rbar {
            let p = es.w_rc.len - 1;
            let w = es.w_rc[p];
            let pop = (w & 255) as! i64;
            let pa = ((w >> 8) & 255) as! i64;
            let pb = ((w >> 16) & 255) as! i64;
            let pc2 = ((w >> 24) & 255) as! i64;
            let pimm = w >> 32;
            if pop == ROP_LD32_ADD && pa == rv && pc2 == ra && pimm == 0 && pa != ra {
                vr_clear_pc(es, p);
                es.w_rc[p] = vr_ins(ROP_LD32_ADD_ST32, pa, pb, ra, off);
                return;
            }
        }
        // Fuse twin ST32 (same base, both offsets <= 65535) and ADD_I/SUB_I + ST32
        if rop == ROP_ST32 && off <= 65535 && es.w_rc.len > es.v_rbar {
            let p = es.w_rc.len - 1;
            let w = es.w_rc[p];
            let pop = (w & 255) as! i64;
            let pa = ((w >> 8) & 255) as! i64;
            let pb = ((w >> 16) & 255) as! i64;
            let pimm = w >> 32;
            if pop == ROP_ST32 && pa == ra && pimm <= 65535 {
                es.w_rc[p] = vr_ins(ROP_ST32_2, ra, pb, rv, (pimm as! i64) | ((off & 65535) << 16));
                return;
            }
            if (pop == ROP_I32_ADD_I || pop == ROP_I32_SUB_I) && pa == rv && pa != ra {
                var step = ((pimm as! u32) as! i32) as i64;
                if pop == ROP_I32_SUB_I { step = 0 - step; }
                if step >= -32768 && step <= 32767 {
                    vr_clear_pc(es, p);
                    es.w_rc[p] = vr_ins(ROP_ADD_I_ST32, ra, pa, pb, (step & 65535) | ((off & 65535) << 16));
                    return;
                }
            }
        }
        // Fuse twin ST64 (same base, both offsets <= 65535)
        if rop == ROP_ST64 && off <= 65535 && es.w_rc.len > es.v_rbar {
            let p = es.w_rc.len - 1;
            let w = es.w_rc[p];
            if ((w & 255) as! i64) == ROP_ST64 && (((w >> 8) & 255) as! i64) == ra && (w >> 32) <= 65535 {
                let pb = ((w >> 16) & 255) as! i64;
                es.w_rc[p] = vr_ins(ROP_ST64_2, ra, pb, rv, ((w >> 32) as! i64) | ((off & 65535) << 16));
                return;
            }
        }
        vr_emit(es, vr_ins(rop, ra, rv, 0, off));
        return;
    }
    let ea = vr_need(es, T_I32);
    if dead || es.w_bad { vr_push(es, t, 0, 0, 0, -1); return; }
    let dst = es.v_h;
    if dst >= 256 { es.v_rfall = true; return; }
    var rop = ROP_LD32;
    match op {
        0x28, 0x2A, 0x35 => { rop = ROP_LD32; },
        0x29, 0x2B => { rop = ROP_LD64; },
        0x2C => { rop = ROP_LD8S_32; },
        0x2D, 0x31 => { rop = ROP_LD8U; },
        0x2E => { rop = ROP_LD16S_32; },
        0x2F, 0x33 => { rop = ROP_LD16U; },
        0x30 => { rop = ROP_LD8S_64; },
        0x32 => { rop = ROP_LD16S_64; },
        _ => { rop = ROP_LD32S_64; },
    }
    // Fuse scaled-indexed address into LD32 / LD8U (plus LD32 + LD32_IDX2 -> LD32_DEREF_IDX2)
    if ea.kind == 0 && ea.pc >= es.v_rbar && ea.pc == es.w_rc.len - 1 {
        let p = ea.pc;
        let w = es.w_rc[p];
        let pop = (w & 255) as! i64;
        let pb = ((w >> 16) & 255) as! i64;
        let pc2 = ((w >> 24) & 255) as! i64;
        let pimm = w >> 32;
        if rop == ROP_LD32 {
            if pop == ROP_I32_ADD_SHL {
                let sh = pimm & 31;
                if sh == 2 {
                    if off <= 65535 && p > es.v_rbar {
                        let pw = es.w_rc[p - 1];
                        if ((pw & 255) as! i64) == ROP_LD32 && (((pw >> 8) & 255) as! i64) == pb && pb == dst && pb != pc2 && (pw >> 32) <= 65535 {
                            let ld_base = ((pw >> 16) & 255) as! i64;
                            let off1 = (pw >> 32) as! i64;
                            vr_clear_pc(es, p - 1);
                            es.w_rc[p - 1] = vr_ins(ROP_LD32_DEREF_IDX2, dst, ld_base, pc2, (off1 & 65535) | ((off & 65535) << 16));
                            es.w_rc.resize(p);
                            vr_push(es, t, 0, dst, 0, p - 1);
                            return;
                        }
                    }
                    es.w_rc[p] = vr_ins(ROP_LD32_IDX2, dst, pb, pc2, off); vr_push(es, t, 0, dst, 0, p); return;
                }
                if sh == 3 { es.w_rc[p] = vr_ins(ROP_LD32_IDX3, dst, pb, pc2, off); vr_push(es, t, 0, dst, 0, p); return; }
            } else if pop == ROP_I32_ADD {
                es.w_rc[p] = vr_ins(ROP_LD32_IDX0, dst, pb, pc2, off); vr_push(es, t, 0, dst, 0, p); return;
            } else if pop == ROP_I32_SHL_I && (pimm & 31) == 2 {
                es.w_rc[p] = vr_ins(ROP_LD32_SHL2, dst, pb, 0, off); vr_push(es, t, 0, dst, 0, p); return;
            }
        } else if rop == ROP_LD8U && pop == ROP_I32_ADD {
            es.w_rc[p] = vr_ins(ROP_LD8U_IDX0, dst, pb, pc2, off); vr_push(es, t, 0, dst, 0, p); return;
        }
    }
    let ra = vr_to_reg(es, ea);
    // Fuse pointer chase (LD32 + LD32 via result) and twin struct load (LD32 + LD32 same base)
    if rop == ROP_LD32 && off <= 65535 && es.w_rc.len > es.v_rbar {
        let p = es.w_rc.len - 1;
        let w = es.w_rc[p];
        if ((w & 255) as! i64) == ROP_LD32 && (w >> 32) <= 65535 {
            let pa = ((w >> 8) & 255) as! i64;
            let pb = ((w >> 16) & 255) as! i64;
            let off1 = (w >> 32) as! i64;
            if pa == ra {
                vr_clear_pc(es, p);
                es.w_rc[p] = vr_ins(ROP_LD32_CHASE, dst, pb, pa, (off1 & 65535) | ((off & 65535) << 16));
                vr_push(es, t, 0, dst, 0, p);
                return;
            }
            if pb == ra && pa != pb {
                vr_clear_pc(es, p);
                es.w_rc[p] = vr_ins(ROP_LD32_2, dst, pb, pa, (off1 & 65535) | ((off & 65535) << 16));
                vr_push(es, t, 0, dst, 0, p);
                return;
            }
        }
    }
    let p = vr_emit(es, vr_ins(rop, dst, ra, 0, off));
    vr_push(es, t, 0, dst, 0, p);
}
fn vr_i32_binop(op: i64) -> i64 {
    match op {
        0x6A => { return ROP_I32_ADD; },
        0x6B => { return ROP_I32_SUB; },
        0x6C => { return ROP_I32_MUL; },
        0x6D => { return ROP_I32_DIV_S; },
        0x6E => { return ROP_I32_DIV_U; },
        0x6F => { return ROP_I32_REM_S; },
        0x70 => { return ROP_I32_REM_U; },
        0x71 => { return ROP_I32_AND; },
        0x72 => { return ROP_I32_OR; },
        0x73 => { return ROP_I32_XOR; },
        0x74 => { return ROP_I32_SHL; },
        0x75 => { return ROP_I32_SHR_S; },
        0x76 => { return ROP_I32_SHR_U; },
        0x77 => { return ROP_I32_ROTL; },
        _ => { return ROP_I32_ROTR; },
    }
    return ROP_I32_ROTR;
}
fn vr_i64_binop(op: i64) -> i64 {
    match op {
        0x7C => { return ROP_I64_ADD; },
        0x7D => { return ROP_I64_SUB; },
        0x7E => { return ROP_I64_MUL; },
        0x7F => { return ROP_I64_DIV_S; },
        0x80 => { return ROP_I64_DIV_U; },
        0x81 => { return ROP_I64_REM_S; },
        0x82 => { return ROP_I64_REM_U; },
        0x83 => { return ROP_I64_AND; },
        0x84 => { return ROP_I64_OR; },
        0x85 => { return ROP_I64_XOR; },
        0x86 => { return ROP_I64_SHL; },
        0x87 => { return ROP_I64_SHR_S; },
        0x88 => { return ROP_I64_SHR_U; },
        0x89 => { return ROP_I64_ROTL; },
        _ => { return ROP_I64_ROTR; },
    }
    return ROP_I64_ROTR;
}
fn wr_op_num(es: Es&, op: i64, dead: bool) {
    let ta, tb, tr = w_plain(op);
    var eb = WVS {};
    if tb != 0 { eb = vr_need(es, tb); }
    let ea = vr_need(es, ta);
    if dead || es.w_bad { vr_push(es, tr, 0, 0, 0, -1); return; }
    let dst = es.v_h;
    if dst >= 256 { es.v_rfall = true; return; }
    // --- Unary ops ---
    if tb == 0 {
        if op == 0xAD || op == 0xBC || op == 0xBD || op == 0xBE || op == 0xBF {
            // Zero-cost reinterpret / i64.extend_i32_u (i32 already has upper 32 bits zeroed!)
            vr_push(es, tr, ea.kind, ea.reg, ea.val, ea.pc);
            return;
        }
        if op == 0x45 {
            if ea.kind == 2 { vr_push(es, T_I32, 2, 0, if ea.val == 0 { 1 } else { 0 }, -1); return; }
            let ra = vr_to_reg(es, ea);
            let p = vr_emit(es, vr_ins(ROP_I32_EQZ, dst, ra, 0, 0));
            vr_push(es, T_I32, 0, dst, 0, p);
            return;
        }
        if op == 0x50 {
            let ra = vr_to_reg(es, ea);
            let p = vr_emit(es, vr_ins(ROP_I64_EQZ, dst, ra, 0, 0));
            vr_push(es, T_I32, 0, dst, 0, p);
            return;
        }
        let ra = vr_to_reg(es, ea);
        var p: i64 = -1;
        match op {
            0x67 => { p = vr_emit(es, vr_ins(ROP_I32_CLZ, dst, ra, 0, 0)); },
            0x68 => { p = vr_emit(es, vr_ins(ROP_I32_CTZ, dst, ra, 0, 0)); },
            0x69 => { p = vr_emit(es, vr_ins(ROP_I32_POPCNT, dst, ra, 0, 0)); },
            0xC0 => { p = vr_emit(es, vr_ins(ROP_I32_EXT8_S, dst, ra, 0, 0)); },
            0xC1 => { p = vr_emit(es, vr_ins(ROP_I32_EXT16_S, dst, ra, 0, 0)); },
            0x79, 0x7A, 0x7B, 0xC2, 0xC3, 0xC4 => { p = vr_emit(es, vr_ins(ROP_I64_UN, dst, ra, 0, op)); },
            0x8B, 0x8C, 0x99, 0x9A => { p = vr_emit(es, vr_ins(ROP_FP_FAST, dst, ra, 0, op)); },
            0x8D..0x92, 0x9B..0xA0 => { p = vr_emit(es, vr_ins(ROP_FP_LIBM, dst, ra, 0, op)); },
            0xA7 => { p = vr_emit(es, vr_ins(ROP_I32_WRAP, dst, ra, 0, 0)); },
            0xAC => { p = vr_emit(es, vr_ins(ROP_I64_EXT_S, dst, ra, 0, 0)); },
            _ => { p = vr_emit(es, vr_ins(ROP_CONV_FAST, dst, ra, 0, op)); },
        }
        vr_push(es, tr, 0, dst, 0, p);
        return;
    }
    // --- Binary i32 comparisons (0x46..0x4F) ---
    if op >= 0x46 && op <= 0x4F {
        let k = op - 0x46;
        if eb.kind == 2 && ea.kind != 2 {
            let ra = vr_to_reg(es, ea);
            let p = vr_emit(es, vr_ins(ROP_I32_EQ_I + k, dst, ra, 0, eb.val as! i64));
            vr_push(es, T_I32, 0, dst, 0, p);
            return;
        }
        if ea.kind == 2 && eb.kind != 2 {
            let rb = vr_to_reg(es, eb);
            let sk = vr_cmp_swap(k);
            let p = vr_emit(es, vr_ins(ROP_I32_EQ_I + sk, dst, rb, 0, ea.val as! i64));
            vr_push(es, T_I32, 0, dst, 0, p);
            return;
        }
        let ra = vr_to_reg(es, ea);
        let rb = vr_to_reg(es, eb);
        let p = vr_emit(es, vr_ins(ROP_I32_EQ + k, dst, ra, rb, 0));
        vr_push(es, T_I32, 0, dst, 0, p);
        return;
    }
    // --- Binary i32 arithmetic / bitwise / shifts (0x6A..0x78) ---
    if op >= 0x6A && op <= 0x78 {
        // Constant fold pure i32 binary ops when both are K32 (except div/rem which may trap)
        if ea.kind == 2 && eb.kind == 2 && !(op >= 0x6D && op <= 0x70) {
            let a = ea.val; let b = eb.val;
            var r: u64 = 0;
            var folded = true;
            match op {
                0x6A => { r = (a + b) & 4294967295; },
                0x6B => { r = (a - b) & 4294967295; },
                0x6C => { r = (a * b) & 4294967295; },
                0x71 => { r = a & b; },
                0x72 => { r = a | b; },
                0x73 => { r = a ^ b; },
                0x74 => { r = (a << (b & 31)) & 4294967295; },
                0x75 => { r = ((((a as! u32) as! i32) >> ((b & 31) as! i32)) as! u32) as u64; },
                0x76 => { r = a >> (b & 31); },
                _ => { folded = false; },
            }
            if folded { vr_push(es, T_I32, 2, 0, r, -1); return; }
        }
        // Fuse base + (idx << k), base + (idx >> k), and acc + i32.load(ptr + off)
        if op == 0x6A {
            if eb.kind == 0 && eb.pc >= es.v_rbar && eb.pc == es.w_rc.len - 1 && (ea.kind == 0 || ea.kind == 1) {
                let w = es.w_rc[eb.pc];
                let pop = (w & 255) as! i64;
                if pop == ROP_LD32 {
                    let ld_ptr = ((w >> 16) & 255) as! i64;
                    let ld_off = (w >> 32) as! i64;
                    es.w_rc[eb.pc] = vr_ins(ROP_LD32_ADD, dst, ea.reg, ld_ptr, ld_off);
                    vr_push(es, T_I32, 0, dst, 0, eb.pc);
                    return;
                }
                if pop == ROP_I32_SHL_I || pop == ROP_I32_SHR_U_I {
                    let sh_src = ((w >> 16) & 255) as! i64;
                    let sh_k = (w >> 32) as! i64;
                    let fop = if pop == ROP_I32_SHL_I { ROP_I32_ADD_SHL } else { ROP_I32_ADD_SHR_U };
                    es.w_rc[eb.pc] = vr_ins(fop, dst, ea.reg, sh_src, sh_k);
                    vr_push(es, T_I32, 0, dst, 0, eb.pc);
                    return;
                }
            }
            if ea.kind == 0 && ea.pc >= es.v_rbar && ea.pc == es.w_rc.len - 1 && (eb.kind == 0 || eb.kind == 1) {
                let w = es.w_rc[ea.pc];
                let pop = (w & 255) as! i64;
                if pop == ROP_LD32 {
                    let ld_ptr = ((w >> 16) & 255) as! i64;
                    let ld_off = (w >> 32) as! i64;
                    es.w_rc[ea.pc] = vr_ins(ROP_LD32_ADD, dst, eb.reg, ld_ptr, ld_off);
                    vr_push(es, T_I32, 0, dst, 0, ea.pc);
                    return;
                }
                if pop == ROP_I32_SHL_I || pop == ROP_I32_SHR_U_I {
                    let sh_src = ((w >> 16) & 255) as! i64;
                    let sh_k = (w >> 32) as! i64;
                    let fop = if pop == ROP_I32_SHL_I { ROP_I32_ADD_SHL } else { ROP_I32_ADD_SHR_U };
                    es.w_rc[ea.pc] = vr_ins(fop, dst, eb.reg, sh_src, sh_k);
                    vr_push(es, T_I32, 0, dst, 0, ea.pc);
                    return;
                }
            }
        }
        // Fuse (a << b) | c into ROP_I32_SHL_OR
        if op == 0x72 {
            if ea.kind == 0 && ea.pc >= es.v_rbar && ea.pc == es.w_rc.len - 1 && (eb.kind == 0 || eb.kind == 1) {
                let w = es.w_rc[ea.pc];
                if ((w & 255) as! i64) == ROP_I32_SHL {
                    es.w_rc[ea.pc] = vr_ins(ROP_I32_SHL_OR, dst, ((w >> 16) & 255) as! i64, ((w >> 24) & 255) as! i64, eb.reg);
                    vr_push(es, T_I32, 0, dst, 0, ea.pc);
                    return;
                }
            }
            if eb.kind == 0 && eb.pc >= es.v_rbar && eb.pc == es.w_rc.len - 1 && (ea.kind == 0 || ea.kind == 1) {
                let w = es.w_rc[eb.pc];
                if ((w & 255) as! i64) == ROP_I32_SHL {
                    es.w_rc[eb.pc] = vr_ins(ROP_I32_SHL_OR, dst, ((w >> 16) & 255) as! i64, ((w >> 24) & 255) as! i64, ea.reg);
                    vr_push(es, T_I32, 0, dst, 0, eb.pc);
                    return;
                }
            }
        }
        // Fuse bitfield extract: (x >> sh) & mask and (x >> (y & m)) & 1
        if op == 0x71 && (eb.kind == 2 || ea.kind == 2) {
            let ereg = if eb.kind == 2 { ea } else { eb };
            let mask = if eb.kind == 2 { eb.val } else { ea.val };
            if ereg.kind == 0 && ereg.pc >= es.v_rbar && ereg.pc == es.w_rc.len - 1 {
                let p = ereg.pc;
                let w = es.w_rc[p];
                let pop = (w & 255) as! i64;
                if pop == ROP_I32_SHR_U_I {
                    let src = ((w >> 16) & 255) as! i64;
                    let sh = ((w >> 32) & 31) as! i64;
                    es.w_rc[p] = vr_ins(ROP_I32_SHR_U_I_AND_I, dst, src, sh, mask as! i64);
                    vr_push(es, T_I32, 0, dst, 0, p);
                    return;
                }
                if pop == ROP_I32_SHR_U && mask == 1 {
                    let src = ((w >> 16) & 255) as! i64;
                    let sh_reg = ((w >> 24) & 255) as! i64;
                    if p > es.v_rbar && sh_reg >= es.v_c[0].sh && sh_reg != src {
                        let pw = es.w_rc[p - 1];
                        let pm = pw >> 32;
                        if ((pw & 255) as! i64) == ROP_I32_AND_I && (((pw >> 8) & 255) as! i64) == sh_reg && (pm & 31) == pm {
                            vr_clear_pc(es, p - 1);
                            es.w_rc[p - 1] = vr_ins(ROP_I32_SHR_U_AND1, dst, src, ((pw >> 16) & 255) as! i64, pm as! i64);
                            es.w_rc.resize(p);
                            vr_push(es, T_I32, 0, dst, 0, p - 1);
                            return;
                        }
                    }
                    es.w_rc[p] = vr_ins(ROP_I32_SHR_U_AND1, dst, src, sh_reg, 31);
                    vr_push(es, T_I32, 0, dst, 0, p);
                    return;
                }
            }
        }
        // Immediate operands, including unsigned division by a constant.
        if eb.kind == 2 {
            let imm = eb.val;
            if op == 0x6E && imm != 0 {
                if imm == 1 { vr_push(es, T_I32, ea.kind, ea.reg, ea.val, ea.pc); return; }
                let ra = vr_to_reg(es, ea);
                if (imm & (imm - 1)) == 0 {
                    let p = vr_emit(es, vr_ins(ROP_I32_SHR_U_I, dst, ra, 0, ctz(imm) as i64));
                    vr_push(es, T_I32, 0, dst, 0, p);
                    return;
                }
                let ok_m, mag, sh = vr_magic_u32(imm);
                if ok_m {
                    let p = vr_emit(es, vr_ins(ROP_I32_DIV_U_M, dst, ra, sh, mag as! i64));
                    vr_push(es, T_I32, 0, dst, 0, p);
                    return;
                }
                let p = vr_emit(es, vr_ins(ROP_I32_DIV_U_I, dst, ra, 0, imm as! i64));
                vr_push(es, T_I32, 0, dst, 0, p);
                return;
            }
            if op == 0x70 && imm != 0 {
                if imm == 1 { vr_push(es, T_I32, 2, 0, 0, -1); return; }
                let ra = vr_to_reg(es, ea);
                if (imm & (imm - 1)) == 0 {
                    let p = vr_emit(es, vr_ins(ROP_I32_AND_I, dst, ra, 0, (imm - 1) as! i64));
                    vr_push(es, T_I32, 0, dst, 0, p);
                    return;
                }
                if imm <= 255 {
                    let ok_m, mag, _sh = vr_magic_u32(imm);
                    if ok_m {
                        let p = vr_emit(es, vr_ins(ROP_I32_REM_U_M, dst, ra, imm as! i64, mag as! i64));
                        vr_push(es, T_I32, 0, dst, 0, p);
                        return;
                    }
                }
                let p = vr_emit(es, vr_ins(ROP_I32_REM_U_I, dst, ra, 0, imm as! i64));
                vr_push(es, T_I32, 0, dst, 0, p);
                return;
            }
            if op == 0x6C && ea.kind == 0 && ea.pc >= es.v_rbar && ea.pc == es.w_rc.len - 1 {
                let w = es.w_rc[ea.pc];
                if ((w & 255) as! i64) == ROP_I32_XOR {
                    es.w_rc[ea.pc] = vr_ins(ROP_I32_XOR_MUL_I, dst, ((w >> 16) & 255) as! i64, ((w >> 24) & 255) as! i64, imm as! i64);
                    vr_push(es, T_I32, 0, dst, 0, ea.pc);
                    return;
                }
            }
            var iop: i64 = -1;
            match op {
                0x6A => { iop = ROP_I32_ADD_I; },
                0x6B => { iop = ROP_I32_SUB_I; },
                0x6C => { iop = ROP_I32_MUL_I; },
                0x71 => { iop = ROP_I32_AND_I; },
                0x72 => { iop = ROP_I32_OR_I; },
                0x73 => { iop = ROP_I32_XOR_I; },
                0x74 => { iop = ROP_I32_SHL_I; },
                0x75 => { iop = ROP_I32_SHR_S_I; },
                0x76 => { iop = ROP_I32_SHR_U_I; },
                _ => {},
            }
            if iop >= 0 {
                let ra = vr_to_reg(es, ea);
                let p = vr_emit(es, vr_ins(iop, dst, ra, 0, imm as! i64));
                vr_push(es, T_I32, 0, dst, 0, p);
                return;
            }
        }
        // Immediate LHS forms (commutative ops + rsub)
        if ea.kind == 2 {
            let imm = ea.val;
            if op == 0x6C && eb.kind == 0 && eb.pc >= es.v_rbar && eb.pc == es.w_rc.len - 1 {
                let w = es.w_rc[eb.pc];
                if ((w & 255) as! i64) == ROP_I32_XOR {
                    es.w_rc[eb.pc] = vr_ins(ROP_I32_XOR_MUL_I, dst, ((w >> 16) & 255) as! i64, ((w >> 24) & 255) as! i64, imm as! i64);
                    vr_push(es, T_I32, 0, dst, 0, eb.pc);
                    return;
                }
            }
            var iop: i64 = -1;
            match op {
                0x6A => { iop = ROP_I32_ADD_I; },
                0x6B => { iop = ROP_I32_RSUB_I; },
                0x6C => { iop = ROP_I32_MUL_I; },
                0x71 => { iop = ROP_I32_AND_I; },
                0x72 => { iop = ROP_I32_OR_I; },
                0x73 => { iop = ROP_I32_XOR_I; },
                _ => {},
            }
            if iop >= 0 {
                let rb = vr_to_reg(es, eb);
                let p = vr_emit(es, vr_ins(iop, dst, rb, 0, imm as! i64));
                vr_push(es, T_I32, 0, dst, 0, p);
                return;
            }
        }
        let ra = vr_to_reg(es, ea);
        let rb = vr_to_reg(es, eb);
        let p = vr_emit(es, vr_ins(vr_i32_binop(op), dst, ra, rb, 0));
        vr_push(es, T_I32, 0, dst, 0, p);
        return;
    }
    // --- Binary i64 ops ---
    if op >= 0x51 && op <= 0x5A {
        let ra = vr_to_reg(es, ea);
        let rb = vr_to_reg(es, eb);
        let p = vr_emit(es, vr_ins(ROP_I64_CMP, dst, ra, rb, op - 0x51));
        vr_push(es, T_I32, 0, dst, 0, p);
        return;
    }
    if op >= 0x7C && op <= 0x8A {
        if eb.kind == 3 {
            let sv = eb.val as! i64;
            if op == 0x7C && ((sv as! i32) as i64) == sv {
                let ra = vr_to_reg(es, ea);
                let p = vr_emit(es, vr_ins(ROP_I64_ADD_I, dst, ra, 0, sv));
                vr_push(es, T_I64, 0, dst, 0, p);
                return;
            }
            if op == 0x86 || op == 0x87 || op == 0x88 {
                let ra = vr_to_reg(es, ea);
                let p = vr_emit(es, vr_ins(ROP_I64_SHL_I + (op - 0x86), dst, ra, 0, (eb.val & 63) as! i64));
                vr_push(es, T_I64, 0, dst, 0, p);
                return;
            }
        }
        let ra = vr_to_reg(es, ea);
        let rb = vr_to_reg(es, eb);
        let p = vr_emit(es, vr_ins(vr_i64_binop(op), dst, ra, rb, 0));
        vr_push(es, T_I64, 0, dst, 0, p);
        return;
    }
    // --- Binary f32 / f64 ops ---
    let ra = vr_to_reg(es, ea);
    let rb = vr_to_reg(es, eb);
    var p: i64 = -1;
    if op >= 0x5B && op <= 0x60 { p = vr_emit(es, vr_ins(ROP_F32_CMP, dst, ra, rb, op - 0x5B)); }
    else if op >= 0x61 && op <= 0x66 { p = vr_emit(es, vr_ins(ROP_F64_EQ + (op - 0x61), dst, ra, rb, 0)); }
    else if op >= 0x92 && op <= 0x95 { p = vr_emit(es, vr_ins(ROP_F32_ADD + (op - 0x92), dst, ra, rb, 0)); }
    else if op >= 0x96 && op <= 0x98 { p = vr_emit(es, vr_ins(ROP_FP_FAST, dst, ra, rb, op)); }
    else if op >= 0xA0 && op <= 0xA3 { p = vr_emit(es, vr_ins(ROP_F64_ADD + (op - 0xA0), dst, ra, rb, 0)); }
    else { p = vr_emit(es, vr_ins(ROP_FP_FAST, dst, ra, rb, op)); }
    vr_push(es, tr, 0, dst, 0, p);
}
fn wr_op_control(es: Es&, op: i64, dead: bool) {
    match op {
        0x00 => { if !dead { vr_emit(es, vr_ins(ROP_UNREACH, 0, 0, 0, 0)); } vr_dead(es); },
        0x01 => {},
        0x02, 0x03, 0x04 => {
            let ps, pn, rs, rn = w_blocktype(es);
            if es.w_bad { return; }
            if !vr_check_types(es, ps, pn) || !vr_check_types(es, rs, rn) { return; }
            var cond = WVS {};
            if op == 4 { cond = vr_need(es, T_I32); }
            if es.w_bad { return; }
            // Check block params types without popping yet so we can spill/materialize in place
            let ccur = v_ctl(es);
            let avail = es.v_t.len - ccur.h;
            if avail < pn { w_fail(es, "type mismatch: not enough arguments on the stack"); return; }
            for i in pn {
                if !w_under(es, es.v_t[es.v_t.len - pn + i], es.w_pool[ps + i]) { w_fail(es, "type mismatch"); return; }
            }
            let bh = es.v_t.len - pn;
            let bsh = es.v_h - pn;
            var alt: i64 = -1;
            vr_spill_below(es, bh);
            if pn > 0 { vr_materialize_top(es, pn, bsh); }
            if op == 4 { alt = vr_emit_cond_br(es, cond, true, -1); }
            es.v_t.resize(bh);
            es.v_vs.resize(bh);
            es.v_h = bsh;
            if op == 3 { es.v_rbar = es.w_rc.len; }
            vr_open(es, op, ps, pn, rs, rn, alt);
        },
        0x05 => {
            if v_ctl(es).op != 4 { w_fail(es, "else must match an if"); return; }
            let c0 = v_ctl(es);
            if !c0.dead && c0.rn > 0 && es.v_t.len == c0.h + c0.rn {
                vr_materialize_top(es, c0.rn, c0.sh);
            }
            let c = vr_close(es);
            if es.w_bad { return; }
            var patch = c.patch;
            if !c.dead {
                let jp = vr_emit(es, vr_ins(ROP_JMP, 0, 0, 0, patch));
                patch = jp;
            }
            if c.alt >= 0 {
                es.w_rc[c.alt] = (es.w_rc[c.alt] & 4294967295) | ((es.w_rc.len as! u64) << 32);
                es.v_rbar = es.w_rc.len;
            }
            vr_open(es, 5, c.ps, c.pn, c.rs, c.rn, -1);
            es.v_c[es.v_c.len - 1].patch = patch;
        },
        0x0B => {
            let c0 = v_ctl(es);
            let is_fn_end = es.v_c.len == 1;
            if !c0.dead {
                if is_fn_end {
                    if c0.rn == 0 {
                        vr_emit(es, vr_ins(ROP_RET0, 0, 0, 0, 0));
                    } else if c0.rn == 1 && es.v_vs.len == c0.h + 1 {
                        let rv = vr_to_reg(es, es.v_vs[c0.h]);
                        vr_emit(es, vr_ins(ROP_RET1, rv, 0, 0, 0));
                    } else if c0.rn > 1 && es.v_vs.len == c0.h + c0.rn {
                        vr_materialize_top(es, c0.rn, c0.sh);
                        vr_emit(es, vr_ins(ROP_RETN, c0.sh, 0, 0, c0.rn));
                    }
                } else if c0.rn > 0 && es.v_vs.len == c0.h + c0.rn {
                    vr_materialize_top(es, c0.rn, c0.sh);
                }
            }
            let c = vr_close(es);
            if es.w_bad { return; }
            if c.op == 4 {
                if c.pn != c.rn { w_fail(es, "type mismatch"); return; }
                for i in c.pn { if !w_under(es, es.w_pool[c.ps + i], es.w_pool[c.rs + i]) { w_fail(es, "type mismatch"); return; } }
                if c.alt >= 0 {
                    es.w_rc[c.alt] = (es.w_rc[c.alt] & 4294967295) | ((es.w_rc.len as! u64) << 32);
                    es.v_rbar = es.w_rc.len;
                }
            }
            if c.op != 3 { vr_patch(es, c.patch); }
            if es.v_c.len == 0 {
                // The function block itself can be a branch target.
                if c.patch >= 0 {
                    if c.rn == 0 { vr_emit(es, vr_ins(ROP_RET0, 0, 0, 0, 0)); }
                    else if c.rn == 1 { vr_emit(es, vr_ins(ROP_RET1, c.sh, 0, 0, 0)); }
                    else { vr_emit(es, vr_ins(ROP_RETN, c.sh, 0, 0, c.rn)); }
                }
                return;
            }
            for i in c.rn { vr_push(es, es.w_pool[c.rs + i], 0, es.v_h, 0, -1); }
        },
        0x0C => {
            let d = w_u32(es);
            let s, n = v_label(es, d);
            if es.w_bad { return; }
            let target = es.v_c[es.v_c.len - 1 - d];
            if !dead && n > 0 && es.v_vs.len >= v_ctl(es).h + n {
                vr_copy_top(es, n, target.sh);
            }
            vr_validate_pop_all(es, s, n);
            if es.w_bad { return; }
            if !dead {
                let bp = vr_emit(es, vr_ins(ROP_JMP, 0, 0, 0, -1));
                vr_chain_target(es, d, bp);
            }
            vr_dead(es);
        },
        0x0D => {
            let d = w_u32(es);
            let cond = vr_need(es, T_I32);
            let s, n = v_label(es, d);
            if es.w_bad { return; }
            let target = es.v_c[es.v_c.len - 1 - d];
            // Validate carried types without losing them
            v_top_is(es, s, n);
            if es.w_bad { return; }
            if !dead {
                if n == 0 || vr_top_already_at(es, n, target.sh) {
                    let bp = vr_emit_cond_br(es, cond, false, -1);
                    vr_chain_target(es, d, bp);
                } else {
                    let skip = vr_emit_cond_br(es, cond, true, -1);
                    vr_copy_top(es, n, target.sh);
                    let bp = vr_emit(es, vr_ins(ROP_JMP, 0, 0, 0, -1));
                    vr_chain_target(es, d, bp);
                    es.w_rc[skip] = (es.w_rc[skip] & 4294967295) | ((es.w_rc.len as! u64) << 32);
                    es.v_rbar = es.w_rc.len;
                }
            }
        },
        0x0E => {
            let many = w_count(es);
            let idx = vr_need(es, T_I32);
            if es.w_bad { return; }
            es.v_rbt.clear();
            var arity: i64 = -1;
            for i in many + 1 {
                if es.w_bad { return; }
                let d = w_u32(es);
                let s, n = v_label(es, d);
                if es.w_bad { return; }
                if arity >= 0 && n != arity { w_fail(es, "type mismatch"); return; }
                arity = n;
                v_top_is(es, s, n);
                es.v_rbt.push(d);
            }
            if es.w_bad { return; }
            if arity > 0 { es.v_rfall = true; return; }
            if !dead {
                let ri = vr_to_reg(es, idx);
                vr_emit(es, vr_ins(ROP_BR_TABLE, ri, 0, 0, many));
                for i in many + 1 {
                    let ep = vr_emit(es, 0);
                    vr_chain_target(es, es.v_rbt[i], ep);
                }
            }
            vr_dead(es);
        },
        0x0F => {
            let n = es.v_rn;
            if !dead && es.v_vs.len >= v_ctl(es).h + n {
                if n == 0 {
                    vr_emit(es, vr_ins(ROP_RET0, 0, 0, 0, 0));
                } else if n == 1 {
                    let rv = vr_to_reg(es, es.v_vs[es.v_vs.len - 1]);
                    vr_emit(es, vr_ins(ROP_RET1, rv, 0, 0, 0));
                } else {
                    let sb = es.v_vs[es.v_vs.len - n].slot;
                    vr_materialize_top(es, n, sb);
                    vr_emit(es, vr_ins(ROP_RETN, sb, 0, 0, n));
                }
            }
            vr_validate_pop_all(es, es.v_rs, n);
            vr_dead(es);
        },
        0x10, 0x12 => {
            let x = w_func_idx(es);
            if es.w_bad { return; }
            let ty = es.w_ftypes[w_mod(es).funcs + x];
            let t = es.w_types[ty];
            if !vr_check_types(es, t.start, t.np) || !vr_check_types(es, t.start + t.np, t.nr) { return; }
            if !dead && es.v_vs.len >= es.v_c[es.v_c.len - 1].h + t.np {
                let arg_base = if t.np > 0 { es.v_vs[es.v_vs.len - t.np].slot } else { es.v_h };
                if arg_base + max(t.np, t.nr) > 256 { es.v_rfall = true; return; }
                vr_materialize_top(es, t.np, arg_base);
                let rop = if op == 0x12 { ROP_TAIL_CALL } else { ROP_CALL };
                vr_emit(es, vr_ins(rop, arg_base, 0, 0, x));
            }
            vr_validate_pop_all(es, t.start, t.np);
            if es.w_bad { return; }
            if op == 0x12 {
                if t.nr != es.v_rn { w_fail(es, "type mismatch"); return; }
                for i in t.nr { if !w_under(es, es.w_pool[t.start + t.np + i], es.w_pool[es.v_rs + i]) { w_fail(es, "type mismatch"); return; } }
                vr_dead(es);
            } else {
                for i in t.nr { vr_push(es, es.w_pool[t.start + t.np + i], 0, es.v_h, 0, -1); }
            }
        },
        0x11 => {
            let ty = w_kindidx(es, 0);
            let x = w_tab_idx(es);
            if es.w_bad { return; }
            if !w_under(es, es.w_mtabs[w_mod(es).tabs + x].t, T_FUNCREF) { w_fail(es, "type mismatch"); return; }
            if x >= 256 || es.w_mtabs[w_mod(es).tabs + x].big { es.v_rfall = true; return; }
            let t = es.w_types[ty];
            if !vr_check_types(es, t.start, t.np) || !vr_check_types(es, t.start + t.np, t.nr) { return; }
            let idx = vr_need(es, T_I32);
            if es.w_bad { return; }
            if !dead && es.v_vs.len >= v_ctl(es).h + t.np {
                let arg_base = if t.np > 0 { es.v_vs[es.v_vs.len - t.np].slot } else { es.v_h };
                if arg_base + max(t.np, t.nr) > 256 { es.v_rfall = true; return; }
                vr_materialize_top(es, t.np, arg_base);
                let ri = vr_to_reg(es, idx);
                vr_emit(es, vr_ins(ROP_CALL_IND, arg_base, ri, x, ty));
            }
            vr_validate_pop_all(es, t.start, t.np);
            if es.w_bad { return; }
            for i in t.nr { vr_push(es, es.w_pool[t.start + t.np + i], 0, es.v_h, 0, -1); }
        },
        _ => { es.v_rfall = true; },
    }
}
