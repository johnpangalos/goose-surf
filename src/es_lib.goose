// Built-in objects: setup and the native function dispatcher.
import es_vm;

// Native ids used by the VM directly.
const NATIVE_RESOLVE_FN: i64 = 920;
const NATIVE_REJECT_FN: i64 = 921;

fn a_(es: Es&, s: const u8[:]) -> i64 { return atom(es, s); }

fn def_fn(es: Es&, obj: i64, name: const u8[:], id: i64, len: i64) -> i64 {
    let f = make_native(es, id, name, len);
    put_prop(es, obj, atom(es, name), v_obj(f), PF_HIDDEN);
    return f;
}
fn def_sym_fn(es: Es&, obj: i64, sym: i64, name: const u8[:], id: i64, len: i64) -> i64 {
    let f = make_native(es, id, name, len);
    put_prop(es, obj, key_sym(sym), v_obj(f), PF_HIDDEN);
    return f;
}
fn def_getter(es: Es&, obj: i64, name: const u8[:], id: i64) -> i64 {
    var b: u8[>..] = [];
    b.append("get ");
    b.append(name);
    let f = make_native(es, id, b[..], 0);
    put_accessor(es, obj, atom(es, name), f, -1, PF_CONF);
    return f;
}
fn def_ctor(es: Es&, name: const u8[:], id: i64, len: i64, proto: i64) -> i64 {
    let f = make_native(es, id, name, len);
    es.objs[f].ctor = true;
    if proto >= 0 {
        put_prop(es, f, A_PROTOTYPE, v_obj(proto), 0);
        put_prop(es, proto, A_CONSTRUCTOR, v_obj(f), PF_HIDDEN);
    }
    put_prop(es, es.global, atom(es, name), v_obj(f), PF_HIDDEN);
    return f;
}
fn def_value(es: Es&, obj: i64, name: const u8[:], v: Val) { put_prop(es, obj, atom(es, name), v, 0); }

fn wk_symbol(es: Es&, name: const u8[:]) -> i64 {
    var b: u8[>..] = [];
    b.append("Symbol.");
    b.append(name);
    let s = sym_new(es, atom(es, b[..]));
    return s;
}

// A distinct builtin for each typed-array method keeps borrowing
// Array.prototype methods generic. The loops share their callback and
// short-circuit logic. Typed views use internal lengths and visit every
// index from the initial range, including after a resize in a callback.
const TYPED_METHOD_OFFSET: i64 = 40;
fn sequence_methods(es: Es&, proto: i64, view: bool) {
    let offset = if view { TYPED_METHOD_OFFSET } else { 0 };
    def_fn(es, proto, "join", 317 + offset, 1);
    def_fn(es, proto, "reverse", 318 + offset, 0);
    def_fn(es, proto, "indexOf", 319 + offset, 1);
    def_fn(es, proto, "lastIndexOf", 320 + offset, 1);
    def_fn(es, proto, "includes", 321 + offset, 1);
    def_fn(es, proto, "find", 322 + offset, 1);
    def_fn(es, proto, "findIndex", 323 + offset, 1);
    def_fn(es, proto, "findLast", 324 + offset, 1);
    def_fn(es, proto, "findLastIndex", 325 + offset, 1);
    if !view {
        def_fn(es, proto, "filter", 326, 1);
        def_fn(es, proto, "map", 327, 1);
    }
    def_fn(es, proto, "forEach", 328 + offset, 1);
    def_fn(es, proto, "reduce", 329 + offset, 1);
    def_fn(es, proto, "reduceRight", 330 + offset, 1);
    def_fn(es, proto, "some", 331 + offset, 1);
    def_fn(es, proto, "every", 332 + offset, 1);
    if view {
        def_fn(es, proto, "keys", 337 + offset, 0);
        def_fn(es, proto, "values", 338 + offset, 0);
        def_fn(es, proto, "entries", 339 + offset, 0);
    }
}

fn es_init(es: Es&) {
    es.accessors.push(Accessor {});
    es.field_ic.clear();
    es.proto_ic.clear();
    es.global_ic.clear();
    es.cond_plans.clear();
    es.dom_map_size_ver = -1;
    es.dom_doc_ver = -1;
    es.dom_doc_prop = -1;
    if es.zero_chunk.len == 0 { es.zero_chunk.resize(32768, 0); }
    A_EMPTY = atom(es, "");
    A_LENGTH = atom(es, "length");
    A_PROTOTYPE = atom(es, "prototype");
    A_CONSTRUCTOR = atom(es, "constructor");
    A_NAME = atom(es, "name");
    A_MESSAGE = atom(es, "message");
    A_STACK = atom(es, "stack");
    A_CAUSE = atom(es, "cause");
    A_VALUE = atom(es, "value");
    A_DONE = atom(es, "done");
    A_NEXT = atom(es, "next");
    A_THEN = atom(es, "then");
    A_TO_STRING = atom(es, "toString");
    A_VALUE_OF = atom(es, "valueOf");
    A_GET = atom(es, "get");
    A_SET = atom(es, "set");
    A_WRITABLE = atom(es, "writable");
    A_ENUMERABLE = atom(es, "enumerable");
    A_CONFIGURABLE = atom(es, "configurable");
    A_UNDEFINED = atom(es, "undefined");
    A_NULL = atom(es, "null");
    A_TRUE = atom(es, "true");
    A_FALSE = atom(es, "false");
    A_OBJECT = atom(es, "object");
    A_FUNCTION = atom(es, "function");
    A_NUMBER = atom(es, "number");
    A_STRING = atom(es, "string");
    A_BOOLEAN = atom(es, "boolean");
    A_SYMBOL = atom(es, "symbol");
    A_BIGINT = atom(es, "bigint");
    A_ARGUMENTS = atom(es, "arguments");
    A_CALLEE = atom(es, "callee");
    A_INDEX = atom(es, "index");
    A_INPUT = atom(es, "input");
    A_GROUPS = atom(es, "groups");
    A_LAST_INDEX = atom(es, "lastIndex");
    A_RETURN = atom(es, "return");
    A_THROW = atom(es, "throw");
    A_NAN = atom(es, "NaN");
    A_INFINITY = atom(es, "Infinity");
    A_NEG_INFINITY = atom(es, "-Infinity");
    A_TO_JSON = atom(es, "toJSON");
    A_RAW = atom(es, "raw");
    A_DEFAULT = atom(es, "default");
    A_ERRORS = atom(es, "errors");
    A_STATUS = atom(es, "status");
    A_REASON = atom(es, "reason");
    A_FULFILLED = atom(es, "fulfilled");
    A_REJECTED = atom(es, "rejected");
    A_FLAGS = atom(es, "flags");
    A_SOURCE = atom(es, "source");
    A_GLOBAL = atom(es, "global");
    A_ANONYMOUS = atom(es, "anonymous");
    A_RESOLVE_KEY = atom(es, "resolve");
    A_REJECT_KEY = atom(es, "reject");
    init_compiler_atoms(es);

    SYM_ITERATOR = wk_symbol(es, "iterator");
    SYM_ASYNC_ITERATOR = wk_symbol(es, "asyncIterator");
    SYM_HAS_INSTANCE = wk_symbol(es, "hasInstance");
    SYM_TO_PRIMITIVE = wk_symbol(es, "toPrimitive");
    SYM_TO_STRING_TAG = wk_symbol(es, "toStringTag");
    SYM_SPECIES = wk_symbol(es, "species");
    SYM_UNSCOPABLES = wk_symbol(es, "unscopables");
    SYM_MATCH = wk_symbol(es, "match");
    SYM_MATCH_ALL = wk_symbol(es, "matchAll");
    SYM_REPLACE = wk_symbol(es, "replace");
    SYM_SEARCH = wk_symbol(es, "search");
    SYM_SPLIT = wk_symbol(es, "split");
    SYM_IS_CONCAT_SPREADABLE = wk_symbol(es, "isConcatSpreadable");
    SYM_DISPOSE = wk_symbol(es, "dispose");
    SYM_ASYNC_DISPOSE = wk_symbol(es, "asyncDispose");

    init_intrinsics(es, -1);
    host_init(es);
}

// These constructors are reached via a function's prototype, not by
// installing global bindings.
fn function_family(es: Es&, name: const u8[:], id: i64, proto: i64, instances: i64) {
    let c = make_native(es, id, name, 1);
    es.objs[c].ctor = true;
    es.objs[c].proto = C_FUNCTION as i32;
    put_prop(es, c, A_PROTOTYPE, v_obj(proto), 0);
    put_prop(es, proto, A_CONSTRUCTOR, v_obj(c), PF_CONF);
    put_prop(es, proto, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, name)), PF_CONF);
    if instances >= 0 {
        put_prop(es, proto, A_PROTOTYPE, v_obj(instances), PF_CONF);
        put_prop(es, instances, A_CONSTRUCTOR, v_obj(proto), PF_CONF);
    }
}

fn intrinsic_roots() -> i64[INTRINSICS] {
    return [
        P_OBJECT, P_FUNCTION, P_ARRAY, P_STRING,
        P_NUMBER, P_BOOLEAN, P_SYMBOL, P_BIGINT,
        P_ERROR, P_AGGREGATE_ERROR, P_WEAKREF, P_FINALIZATION,
        P_ASYNC_GENERATOR_FUNCTION, P_THROW_TYPE_ERROR, P_ARRAY_VALUES, P_TYPE_ERROR,
        P_RANGE_ERROR, P_SYNTAX_ERROR, P_REFERENCE_ERROR, P_EVAL_ERROR,
        P_URI_ERROR, P_MAP, P_SET, P_WEAKMAP,
        P_WEAKSET, P_REGEXP, P_DATE, P_PROMISE,
        P_GENERATOR, P_ASYNC_GENERATOR, P_ARRAY_ITER, P_MAP_ITER,
        P_SET_ITER, P_STRING_ITER, P_REGEXP_ITER, P_ITERATOR,
        P_ASYNC_FUNCTION, P_GENERATOR_FUNCTION, C_OBJECT, C_FUNCTION,
        C_ARRAY, C_PROMISE, P_SUPPRESSED_ERROR, C_REGEXP
    ];
}
fn restore_intrinsics(roots: i64[INTRINSICS]) {
    P_OBJECT = roots[0]; P_FUNCTION = roots[1]; P_ARRAY = roots[2];
    P_STRING = roots[3]; P_NUMBER = roots[4]; P_BOOLEAN = roots[5];
    P_SYMBOL = roots[6]; P_BIGINT = roots[7]; P_ERROR = roots[8];
    P_AGGREGATE_ERROR = roots[9]; P_WEAKREF = roots[10]; P_FINALIZATION = roots[11];
    P_ASYNC_GENERATOR_FUNCTION = roots[12]; P_THROW_TYPE_ERROR = roots[13]; P_ARRAY_VALUES = roots[14];
    P_TYPE_ERROR = roots[15]; P_RANGE_ERROR = roots[16]; P_SYNTAX_ERROR = roots[17];
    P_REFERENCE_ERROR = roots[18]; P_EVAL_ERROR = roots[19]; P_URI_ERROR = roots[20];
    P_MAP = roots[21]; P_SET = roots[22]; P_WEAKMAP = roots[23];
    P_WEAKSET = roots[24]; P_REGEXP = roots[25]; P_DATE = roots[26];
    P_PROMISE = roots[27]; P_GENERATOR = roots[28]; P_ASYNC_GENERATOR = roots[29];
    P_ARRAY_ITER = roots[30]; P_MAP_ITER = roots[31]; P_SET_ITER = roots[32];
    P_STRING_ITER = roots[33]; P_REGEXP_ITER = roots[34]; P_ITERATOR = roots[35];
    P_ASYNC_FUNCTION = roots[36]; P_GENERATOR_FUNCTION = roots[37]; C_OBJECT = roots[38];
    C_FUNCTION = roots[39]; C_ARRAY = roots[40]; C_PROMISE = roots[41];
    P_SUPPRESSED_ERROR = roots[42]; C_REGEXP = roots[43];
}
// Initialize the reverse lookup table from primary-realm intrinsic IDs to
// slot indices. Required before any child realm uses intrinsic_in(), even
// when a pre-recorded seed skips install_language().
fn ensure_intrinsic_slots(es: Es&) {
    if es.intrinsic_slot.len != 0 { return; }
    let saved = intrinsic_roots();
    var top: i64 = 0;
    for id in saved { top = max(top, id); }
    es.intrinsic_slot.resize(top + 1, -1);
    for id, i in saved { es.intrinsic_slot[id] = i as i32; }
}
// The installer only defines native properties. No script runs until
// the process-wide root IDs and the main global have been restored.
recursive fn install_language(es: Es&, r: i64, g: i64) {
    let saved = intrinsic_roots();
    ensure_intrinsic_slots(es);
    let main = es.global;
    es.installing_realm = r;
    init_intrinsics(es, g);
    es.installing_realm = 0;
    let local = intrinsic_roots();
    for obj, i in local { es.realms[r].intrinsics[i] = obj as i32; }
    restore_intrinsics(saved);
    es.global = main;
}

recursive fn init_intrinsics(es: Es&, target: i64) {
    // Core prototypes.
    P_OBJECT = obj_new(es, -1, OC_PLAIN);
    P_FUNCTION = obj_new(es, P_OBJECT, OC_NATIVE);
    es.objs[P_FUNCTION].a = 206;
    es.objs[P_FUNCTION].callable = true;
    es.objs[P_FUNCTION].pv = pv_tag(1, world_make(es.installing_realm, 0) as i32);
    P_ARRAY = obj_new(es, P_OBJECT, OC_ARRAY);
    P_STRING = obj_new(es, P_OBJECT, OC_STRING);
    es.objs[P_STRING].pv = pv_tag(VK_STR, A_EMPTY as i32);
    P_NUMBER = obj_new(es, P_OBJECT, OC_NUMBER);
    es.objs[P_NUMBER].pv = val_pack_num(0.0);
    P_BOOLEAN = obj_new(es, P_OBJECT, OC_BOOLEAN);
    es.objs[P_BOOLEAN].pv = PV_FALSE;
    P_SYMBOL = obj_new(es, P_OBJECT, OC_PLAIN);
    P_ERROR = obj_new(es, P_OBJECT, OC_PLAIN);
    P_ITERATOR = obj_new(es, P_OBJECT, OC_PLAIN);
    P_ARRAY_ITER = obj_new(es, P_ITERATOR, OC_PLAIN);
    P_MAP_ITER = obj_new(es, P_ITERATOR, OC_PLAIN);
    P_SET_ITER = obj_new(es, P_ITERATOR, OC_PLAIN);
    P_STRING_ITER = obj_new(es, P_ITERATOR, OC_PLAIN);
    P_REGEXP_ITER = obj_new(es, P_ITERATOR, OC_PLAIN);
    P_GENERATOR = obj_new(es, P_ITERATOR, OC_PLAIN);
    let async_iter_proto = obj_new(es, P_OBJECT, OC_PLAIN);
    P_ASYNC_GENERATOR = obj_new(es, async_iter_proto, OC_PLAIN);
    P_MAP = obj_new(es, P_OBJECT, OC_PLAIN);
    P_SET = obj_new(es, P_OBJECT, OC_PLAIN);
    P_WEAKMAP = obj_new(es, P_OBJECT, OC_PLAIN);
    P_WEAKSET = obj_new(es, P_OBJECT, OC_PLAIN);
    P_REGEXP = obj_new(es, P_OBJECT, OC_PLAIN);
    P_DATE = obj_new(es, P_OBJECT, OC_PLAIN);
    P_PROMISE = obj_new(es, P_OBJECT, OC_PLAIN);
    P_ASYNC_FUNCTION = obj_new(es, P_FUNCTION, OC_PLAIN);
    P_GENERATOR_FUNCTION = obj_new(es, P_FUNCTION, OC_PLAIN);
    P_ASYNC_GENERATOR_FUNCTION = obj_new(es, P_FUNCTION, OC_PLAIN);

    if target < 0 {
        es.global = obj_new(es, P_OBJECT, OC_PLAIN);
        es.realms.push(Realm { global: es.global });
        es.slots.push(0);
    } else {
        es.global = target;
        es.objs[target].proto = P_OBJECT as i32;
    }
    let g = es.global;
    put_prop(es, g, atom(es, "globalThis"), v_obj(g), PF_HIDDEN);
    def_value(es, g, "undefined", v_undef());
    def_value(es, g, "NaN", v_num(0.0 / 0.0));
    def_value(es, g, "Infinity", v_num(1.0 / 0.0));

    // Object
    let c_object = def_ctor(es, "Object", 100, 1, P_OBJECT);
    C_OBJECT = c_object;
    def_fn(es, c_object, "keys", 101, 1);
    def_fn(es, c_object, "values", 102, 1);
    def_fn(es, c_object, "entries", 103, 1);
    def_fn(es, c_object, "assign", 104, 2);
    def_fn(es, c_object, "create", 105, 2);
    def_fn(es, c_object, "defineProperty", 106, 3);
    def_fn(es, c_object, "defineProperties", 107, 2);
    def_fn(es, c_object, "getOwnPropertyNames", 108, 1);
    def_fn(es, c_object, "getOwnPropertyDescriptor", 109, 2);
    def_fn(es, c_object, "getPrototypeOf", 110, 1);
    def_fn(es, c_object, "setPrototypeOf", 111, 2);
    def_fn(es, c_object, "freeze", 112, 1);
    def_fn(es, c_object, "isFrozen", 113, 1);
    def_fn(es, c_object, "seal", 114, 1);
    def_fn(es, c_object, "isSealed", 115, 1);
    def_fn(es, c_object, "preventExtensions", 116, 1);
    def_fn(es, c_object, "isExtensible", 117, 1);
    def_fn(es, c_object, "fromEntries", 118, 1);
    def_fn(es, c_object, "getOwnPropertySymbols", 119, 1);
    def_fn(es, c_object, "is", 120, 2);
    def_fn(es, c_object, "getOwnPropertyDescriptors", 121, 1);
    def_fn(es, c_object, "groupBy", 122, 2);
    def_fn(es, c_object, "hasOwn", 123, 2);
    def_fn(es, P_OBJECT, "hasOwnProperty", 130, 1);
    def_fn(es, P_OBJECT, "isPrototypeOf", 131, 1);
    def_fn(es, P_OBJECT, "propertyIsEnumerable", 132, 1);
    def_fn(es, P_OBJECT, "toString", 133, 0);
    def_fn(es, P_OBJECT, "toLocaleString", 134, 0);
    def_fn(es, P_OBJECT, "valueOf", 135, 0);
    let pg = make_native(es, 136, "get __proto__", 0);
    let ps = make_native(es, 137, "set __proto__", 1);
    put_accessor(es, P_OBJECT, atom(es, "__proto__"), pg, ps, PF_CONF);
    def_fn(es, P_OBJECT, "__lookupGetter__", 138, 1);
    def_fn(es, P_OBJECT, "__defineGetter__", 139, 2);

    // Function
    let c_function = def_ctor(es, "Function", 200, 1, P_FUNCTION);
    C_FUNCTION = c_function;
    let poison = make_native(es, 207, "", 0);
    P_THROW_TYPE_ERROR = poison;
    es.objs[poison].extensible = false;
    let length_prop = own_prop(es, poison, A_LENGTH);
    es.props[length_prop].flags = 0;
    let name_prop = own_prop(es, poison, A_NAME);
    es.props[name_prop].flags = 0;
    put_accessor(es, P_FUNCTION, A_ARGUMENTS, poison, poison, PF_CONF);
    put_accessor(es, P_FUNCTION, atom(es, "caller"), poison, poison, PF_CONF);
    put_prop(es, P_FUNCTION, A_LENGTH, v_int(0), PF_CONF);
    put_prop(es, P_FUNCTION, A_NAME, v_str(A_EMPTY), PF_CONF);
    def_fn(es, P_FUNCTION, "call", 201, 1);
    def_fn(es, P_FUNCTION, "apply", 202, 2);
    def_fn(es, P_FUNCTION, "bind", 203, 1);
    def_fn(es, P_FUNCTION, "toString", 204, 0);
    let hi = make_native(es, 205, "[Symbol.hasInstance]", 1);
    put_prop(es, P_FUNCTION, key_sym(SYM_HAS_INSTANCE), v_obj(hi), 0);
    if es.installing_realm == 0 { FN_HAS_INSTANCE_OBJ = hi; }

    // Array
    let c_array = def_ctor(es, "Array", 300, 1, P_ARRAY);
    C_ARRAY = c_array;
    def_fn(es, c_array, "isArray", 301, 1);
    def_fn(es, c_array, "from", 302, 1);
    def_fn(es, c_array, "of", 303, 0);
    let species_get = make_native(es, 870, "get [Symbol.species]", 0);
    put_accessor(es, c_array, key_sym(SYM_SPECIES), species_get, -1, PF_CONF);
    def_fn(es, P_ARRAY, "push", 310, 1);
    def_fn(es, P_ARRAY, "pop", 311, 0);
    def_fn(es, P_ARRAY, "shift", 312, 0);
    def_fn(es, P_ARRAY, "unshift", 313, 1);
    def_fn(es, P_ARRAY, "slice", 314, 2);
    def_fn(es, P_ARRAY, "splice", 315, 2);
    def_fn(es, P_ARRAY, "concat", 316, 1);
    sequence_methods(es, P_ARRAY, false);
    def_fn(es, P_ARRAY, "sort", 333, 1);
    def_fn(es, P_ARRAY, "flat", 334, 0);
    def_fn(es, P_ARRAY, "flatMap", 335, 1);
    def_fn(es, P_ARRAY, "fill", 336, 1);
    def_fn(es, P_ARRAY, "keys", 337, 0);
    let values_fn = def_fn(es, P_ARRAY, "values", 338, 0);
    P_ARRAY_VALUES = values_fn;
    if es.installing_realm == 0 { ARRAY_VALUES_FN = values_fn; }
    put_prop(es, P_ARRAY, key_sym(SYM_ITERATOR), v_obj(values_fn), PF_HIDDEN);
    def_fn(es, P_ARRAY, "entries", 339, 0);
    def_fn(es, P_ARRAY, "at", 340, 1);
    def_fn(es, P_ARRAY, "toString", 341, 0);
    def_fn(es, P_ARRAY, "copyWithin", 342, 2);
    def_fn(es, P_ARRAY, "toReversed", 343, 0);
    def_fn(es, P_ARRAY, "toSorted", 344, 1);
    def_fn(es, P_ARRAY, "toSpliced", 345, 2);
    def_fn(es, P_ARRAY, "with", 346, 2);
    def_fn(es, P_ARRAY, "toLocaleString", 347, 0);

    let excluded = obj_new(es, -1, OC_PLAIN);
    let list = "at copyWithin entries fill find findIndex findLast findLastIndex flat flatMap includes keys toReversed toSorted toSpliced values";
    var left = 0;
    for i in list.len + 1 {
        if i == list.len || list[i] == ' ' {
            put_prop(es, excluded, atom(es, list[left..i]), v_bool(true), PF_DEFAULT);
            left = i + 1;
        }
    }
    put_prop(es, P_ARRAY, key_sym(SYM_UNSCOPABLES), v_obj(excluded), PF_CONF);

    // String
    let c_string = def_ctor(es, "String", 400, 1, P_STRING);
    def_fn(es, c_string, "fromCharCode", 401, 1);
    def_fn(es, c_string, "fromCodePoint", 402, 1);
    def_fn(es, c_string, "raw", 403, 1);
    def_fn(es, P_STRING, "charAt", 410, 1);
    def_fn(es, P_STRING, "charCodeAt", 411, 1);
    def_fn(es, P_STRING, "codePointAt", 412, 1);
    def_fn(es, P_STRING, "indexOf", 413, 1);
    def_fn(es, P_STRING, "lastIndexOf", 414, 1);
    def_fn(es, P_STRING, "includes", 415, 1);
    def_fn(es, P_STRING, "startsWith", 416, 1);
    def_fn(es, P_STRING, "endsWith", 417, 1);
    def_fn(es, P_STRING, "slice", 418, 2);
    def_fn(es, P_STRING, "substring", 419, 2);
    def_fn(es, P_STRING, "substr", 420, 2);
    def_fn(es, P_STRING, "toLowerCase", 421, 0);
    def_fn(es, P_STRING, "toUpperCase", 422, 0);
    def_fn(es, P_STRING, "trim", 423, 0);
    def_fn(es, P_STRING, "trimStart", 424, 0);
    def_fn(es, P_STRING, "trimEnd", 425, 0);
    def_fn(es, P_STRING, "split", 426, 2);
    def_fn(es, P_STRING, "replace", 427, 2);
    def_fn(es, P_STRING, "replaceAll", 428, 2);
    def_fn(es, P_STRING, "match", 429, 1);
    def_fn(es, P_STRING, "matchAll", 430, 1);
    def_fn(es, P_STRING, "search", 431, 1);
    def_fn(es, P_STRING, "padStart", 432, 1);
    def_fn(es, P_STRING, "padEnd", 433, 1);
    def_fn(es, P_STRING, "repeat", 434, 1);
    def_fn(es, P_STRING, "concat", 435, 1);
    def_fn(es, P_STRING, "at", 436, 1);
    def_fn(es, P_STRING, "localeCompare", 437, 1);
    def_fn(es, P_STRING, "normalize", 438, 0);
    def_sym_fn(es, P_STRING, SYM_ITERATOR, "[Symbol.iterator]", 439, 0);
    def_fn(es, P_STRING, "toString", 440, 0);
    def_fn(es, P_STRING, "valueOf", 441, 0);
    def_fn(es, P_STRING, "toLocaleLowerCase", 421, 0);
    def_fn(es, P_STRING, "toLocaleUpperCase", 422, 0);
    def_fn(es, P_STRING, "isWellFormed", 444, 0);
    def_fn(es, P_STRING, "toWellFormed", 445, 0);
    put_prop(es, P_STRING, atom(es, "trimLeft"), get_from(es, P_STRING, atom(es, "trimStart"), v_undef()), PF_HIDDEN);
    put_prop(es, P_STRING, atom(es, "trimRight"), get_from(es, P_STRING, atom(es, "trimEnd"), v_undef()), PF_HIDDEN);

    // Number / Boolean / Symbol
    let c_number = def_ctor(es, "Number", 500, 1, P_NUMBER);
    def_fn(es, c_number, "isNaN", 501, 1);
    def_fn(es, c_number, "isFinite", 502, 1);
    def_fn(es, c_number, "isInteger", 503, 1);
    def_fn(es, c_number, "isSafeInteger", 504, 1);
    def_value(es, c_number, "MAX_SAFE_INTEGER", v_num(9007199254740991.0));
    def_value(es, c_number, "MIN_SAFE_INTEGER", v_num(-9007199254740991.0));
    def_value(es, c_number, "MAX_VALUE", v_num(1.7976931348623157e308));
    def_value(es, c_number, "MIN_VALUE", v_num(5e-324));
    def_value(es, c_number, "EPSILON", v_num(2.220446049250313e-16));
    def_value(es, c_number, "POSITIVE_INFINITY", v_num(1.0 / 0.0));
    def_value(es, c_number, "NEGATIVE_INFINITY", v_num(-1.0 / 0.0));
    def_value(es, c_number, "NaN", v_num(0.0 / 0.0));
    def_fn(es, P_NUMBER, "toString", 510, 1);
    def_fn(es, P_NUMBER, "toFixed", 511, 1);
    def_fn(es, P_NUMBER, "valueOf", 512, 0);
    def_fn(es, P_NUMBER, "toPrecision", 513, 1);
    def_fn(es, P_NUMBER, "toLocaleString", 514, 0);
    def_fn(es, P_NUMBER, "toExponential", 515, 1);
    let c_boolean = def_ctor(es, "Boolean", 520, 1, P_BOOLEAN);
    def_fn(es, P_BOOLEAN, "toString", 521, 0);
    def_fn(es, P_BOOLEAN, "valueOf", 522, 0);
    let c_symbol = def_ctor(es, "Symbol", 530, 0, P_SYMBOL);
    es.objs[c_symbol].ctor = false;
    def_fn(es, c_symbol, "for", 531, 1);
    def_fn(es, c_symbol, "keyFor", 532, 1);
    def_fn(es, P_SYMBOL, "toString", 533, 0);
    def_fn(es, P_SYMBOL, "valueOf", 534, 0);
    def_getter(es, P_SYMBOL, "description", 535);
    put_prop(es, P_SYMBOL, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Symbol")), PF_CONF);
    def_sym_fn(es, P_SYMBOL, SYM_TO_PRIMITIVE, "[Symbol.toPrimitive]", 534, 1);
    def_value(es, c_symbol, "iterator", v_sym(SYM_ITERATOR));
    def_value(es, c_symbol, "asyncIterator", v_sym(SYM_ASYNC_ITERATOR));
    def_value(es, c_symbol, "hasInstance", v_sym(SYM_HAS_INSTANCE));
    def_value(es, c_symbol, "toPrimitive", v_sym(SYM_TO_PRIMITIVE));
    def_value(es, c_symbol, "toStringTag", v_sym(SYM_TO_STRING_TAG));
    def_value(es, c_symbol, "species", v_sym(SYM_SPECIES));
    def_value(es, c_symbol, "unscopables", v_sym(SYM_UNSCOPABLES));
    def_value(es, c_symbol, "match", v_sym(SYM_MATCH));
    def_value(es, c_symbol, "matchAll", v_sym(SYM_MATCH_ALL));
    def_value(es, c_symbol, "replace", v_sym(SYM_REPLACE));
    def_value(es, c_symbol, "search", v_sym(SYM_SEARCH));
    def_value(es, c_symbol, "split", v_sym(SYM_SPLIT));
    def_value(es, c_symbol, "isConcatSpreadable", v_sym(SYM_IS_CONCAT_SPREADABLE));
    def_value(es, c_symbol, "dispose", v_sym(SYM_DISPOSE));
    def_value(es, c_symbol, "asyncDispose", v_sym(SYM_ASYNC_DISPOSE));

    // Math
    let math = plain_obj(es);
    put_prop(es, g, atom(es, "Math"), v_obj(math), PF_HIDDEN);
    put_prop(es, math, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Math")), PF_CONF);
    def_fn(es, math, "abs", 600, 1);
    def_fn(es, math, "floor", 601, 1);
    def_fn(es, math, "ceil", 602, 1);
    def_fn(es, math, "round", 603, 1);
    def_fn(es, math, "trunc", 604, 1);
    def_fn(es, math, "sign", 605, 1);
    def_fn(es, math, "sqrt", 606, 1);
    def_fn(es, math, "cbrt", 607, 1);
    def_fn(es, math, "pow", 608, 2);
    def_fn(es, math, "exp", 609, 1);
    def_fn(es, math, "expm1", 610, 1);
    def_fn(es, math, "log", 611, 1);
    def_fn(es, math, "log2", 612, 1);
    def_fn(es, math, "log10", 613, 1);
    def_fn(es, math, "log1p", 614, 1);
    def_fn(es, math, "sin", 615, 1);
    def_fn(es, math, "cos", 616, 1);
    def_fn(es, math, "tan", 617, 1);
    def_fn(es, math, "asin", 618, 1);
    def_fn(es, math, "acos", 619, 1);
    def_fn(es, math, "atan", 620, 1);
    def_fn(es, math, "atan2", 621, 2);
    def_fn(es, math, "sinh", 622, 1);
    def_fn(es, math, "cosh", 623, 1);
    def_fn(es, math, "tanh", 624, 1);
    def_fn(es, math, "asinh", 625, 1);
    def_fn(es, math, "acosh", 626, 1);
    def_fn(es, math, "atanh", 627, 1);
    def_fn(es, math, "min", 628, 2);
    def_fn(es, math, "max", 629, 2);
    def_fn(es, math, "random", 630, 0);
    def_fn(es, math, "hypot", 631, 2);
    def_fn(es, math, "fround", 632, 1);
    def_fn(es, math, "imul", 633, 2);
    def_fn(es, math, "clz32", 634, 1);
    def_value(es, math, "PI", v_num(3.141592653589793));
    def_value(es, math, "E", v_num(2.718281828459045));
    def_value(es, math, "LN2", v_num(0.6931471805599453));
    def_value(es, math, "LN10", v_num(2.302585092994046));
    def_value(es, math, "LOG2E", v_num(1.4426950408889634));
    def_value(es, math, "LOG10E", v_num(0.4342944819032518));
    def_value(es, math, "SQRT2", v_num(1.4142135623730951));
    def_value(es, math, "SQRT1_2", v_num(0.7071067811865476));

    // JSON
    let json = plain_obj(es);
    put_prop(es, g, atom(es, "JSON"), v_obj(json), PF_HIDDEN);
    put_prop(es, json, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "JSON")), PF_CONF);
    def_fn(es, json, "parse", 650, 2);
    def_fn(es, json, "stringify", 651, 3);
    def_fn(es, json, "rawJSON", 652, 1);
    def_fn(es, json, "isRawJSON", 653, 1);

    // Globals
    let pi = def_fn(es, g, "parseInt", 700, 2);
    let pf = def_fn(es, g, "parseFloat", 701, 1);
    put_prop(es, c_number, atom(es, "parseInt"), v_obj(pi), PF_HIDDEN);
    put_prop(es, c_number, atom(es, "parseFloat"), v_obj(pf), PF_HIDDEN);
    def_fn(es, g, "isNaN", 702, 1);
    def_fn(es, g, "isFinite", 703, 1);
    def_fn(es, g, "encodeURIComponent", 704, 1);
    def_fn(es, g, "decodeURIComponent", 705, 1);
    def_fn(es, g, "encodeURI", 706, 1);
    def_fn(es, g, "decodeURI", 707, 1);
    def_fn(es, g, "escape", 708, 1);
    def_fn(es, g, "unescape", 709, 1);
    def_fn(es, g, "queueMicrotask", 710, 1);
    def_fn(es, g, "setTimeout", 711, 2);
    def_fn(es, g, "clearTimeout", 712, 1);
    def_fn(es, g, "setInterval", 713, 2);
    def_fn(es, g, "clearInterval", 714, 1);
    def_fn(es, g, "atob", 716, 1);
    def_fn(es, g, "btoa", 717, 1);
    def_fn(es, g, "eval", 718, 1);
    def_fn(es, g, "requestAnimationFrame", 719, 1);
    def_fn(es, g, "cancelAnimationFrame", 712, 1);
    def_fn(es, g, "setImmediate", 720, 1);

    // Errors
    let c_error = def_ctor(es, "Error", 750, 1, P_ERROR);
    put_prop(es, P_ERROR, A_NAME, v_str(atom(es, "Error")), PF_HIDDEN);
    put_prop(es, P_ERROR, A_MESSAGE, v_str(A_EMPTY), PF_HIDDEN);
    def_fn(es, P_ERROR, "toString", 760, 0);
    let get_stack = make_native(es, 762, "get stack", 0);
    let set_stack = make_native(es, 763, "set stack", 1);
    put_accessor(es, P_ERROR, A_STACK, get_stack, set_stack, PF_CONF);
    def_fn(es, c_error, "captureStackTrace", 761, 1);
    put_prop(es, c_error, atom(es, "stackTraceLimit"), v_int(10), PF_DEFAULT);
    P_TYPE_ERROR = error_subclass(es, "TypeError", 751, c_error);
    P_RANGE_ERROR = error_subclass(es, "RangeError", 752, c_error);
    P_SYNTAX_ERROR = error_subclass(es, "SyntaxError", 753, c_error);
    P_REFERENCE_ERROR = error_subclass(es, "ReferenceError", 754, c_error);
    P_EVAL_ERROR = error_subclass(es, "EvalError", 755, c_error);
    P_URI_ERROR = error_subclass(es, "URIError", 756, c_error);
    P_AGGREGATE_ERROR = error_subclass(es, "AggregateError", 757, c_error);
    def_fn(es, c_error, "isError", 758, 1);
    P_SUPPRESSED_ERROR = error_subclass(es, "SuppressedError", 759, c_error);

    // Iterators
    def_sym_fn(es, P_ITERATOR, SYM_ITERATOR, "[Symbol.iterator]", 871, 0);
    let itnext = make_native(es, 872, "next", 0);
    if es.installing_realm == 0 { NATIVE_ITER_NEXT_OBJ = itnext; }
    put_prop(es, P_ARRAY_ITER, A_NEXT, v_obj(itnext), PF_HIDDEN);
    put_prop(es, P_MAP_ITER, A_NEXT, v_obj(itnext), PF_HIDDEN);
    put_prop(es, P_SET_ITER, A_NEXT, v_obj(itnext), PF_HIDDEN);
    put_prop(es, P_STRING_ITER, A_NEXT, v_obj(itnext), PF_HIDDEN);
    put_prop(es, P_REGEXP_ITER, A_NEXT, v_obj(itnext), PF_HIDDEN);
    put_prop(es, P_ARRAY_ITER, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Array Iterator")), PF_CONF);
    put_prop(es, P_MAP_ITER, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Map Iterator")), PF_CONF);
    put_prop(es, P_SET_ITER, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Set Iterator")), PF_CONF);
    put_prop(es, P_STRING_ITER, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "String Iterator")), PF_CONF);
    let gnext = def_fn(es, P_GENERATOR, "next", 873, 1);
    if es.installing_realm == 0 { NATIVE_GEN_NEXT_OBJ = gnext; }
    def_fn(es, P_GENERATOR, "return", 874, 1);
    def_fn(es, P_GENERATOR, "throw", 875, 1);
    put_prop(es, P_GENERATOR, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "Generator")), PF_CONF);
    def_sym_fn(es, async_iter_proto, SYM_ASYNC_ITERATOR, "[Symbol.asyncIterator]", 871, 0);
    def_fn(es, P_ASYNC_GENERATOR, "next", 876, 1);
    def_fn(es, P_ASYNC_GENERATOR, "return", 877, 1);
    def_fn(es, P_ASYNC_GENERATOR, "throw", 878, 1);
    function_family(es, "GeneratorFunction", 208, P_GENERATOR_FUNCTION, P_GENERATOR);
    function_family(es, "AsyncFunction", 209, P_ASYNC_FUNCTION, -1);
    function_family(es, "AsyncGeneratorFunction", 210, P_ASYNC_GENERATOR_FUNCTION, P_ASYNC_GENERATOR);
    put_prop(es, P_ASYNC_GENERATOR, key_sym(SYM_TO_STRING_TAG), v_str(atom(es, "AsyncGenerator")), PF_CONF);
    let iter_ctor = def_ctor(es, "Iterator", 879, 0, P_ITERATOR);
    let _ic = iter_ctor;

    init_collections(es);
    init_promise(es);
    init_regexp(es);
    init_date(es);
    init_reflect(es);
    init_console(es);
    init_bigint(es);
}

fn error_subclass(es: Es&, name: const u8[:], id: i64, parent: i64) -> i64 {
    let proto = obj_new(es, P_ERROR, OC_PLAIN);
    let c = def_ctor(es, name, id, if id == 759 { 3 } else if id == 757 { 2 } else { 1 }, proto);
    es.objs[c].proto = parent as i32;
    put_prop(es, proto, A_NAME, v_str(atom(es, name)), PF_HIDDEN);
    put_prop(es, proto, A_MESSAGE, v_str(A_EMPTY), PF_HIDDEN);
    return proto;
}

// ---------------------------------------------------------------------------
// Helpers for natives

recursive fn len_of(es: Es&, o: Val) -> i64, bool {
    if o.k == VK_OBJ && es.objs[o.r].cls == OC_ARRAY { return es.objs[o.r].el_len, true; }
    let lv, ok = get(es, o, A_LENGTH);
    if !ok { return 0, false; }
    let n, ok2 = to_number(es, lv);
    if !ok2 { return 0, false; }
    let i = to_integer_f(n);
    if i <= 0.0 { return 0, true; }
    if i > 9007199254740991.0 { return 9007199254740991, true; }
    return i as! i64, true;
}
recursive fn arg_num(es: Es&, ab: i64, argc: i64, i: i64) -> f64, bool {
    return to_number(es, arg(es, ab, argc, i));
}
// Relative index helper: clamp to [0, len].
fn rel_index(n: f64, len: i64) -> i64 {
    let x = to_integer_f(n);
    if x < 0.0 {
        let r = (len as f64) + x;
        if r < 0.0 { return 0; }
        return r as! i64;
    }
    if x > (len as f64) { return len; }
    return x as! i64;
}
recursive fn this_string(es: Es&, this: Val, name: const u8[:]) -> i64, bool {
    if this.k == VK_STR { return this.r, true; }
    if is_nullish(this) {
        var b: u8[>..] = [];
        b.append("String.prototype.");
        b.append(name);
        b.append(" called on null or undefined");
        throw_type(es, b[..]);
        return A_EMPTY, false;
    }
    return to_string(es, this);
}
recursive fn arg_string(es: Es&, ab: i64, argc: i64, i: i64) -> i64, bool {
    return to_string(es, arg(es, ab, argc, i));
}
fn new_str_units(es: Es&, u: const u16[:]) -> Val { return v_str(str_new_units(es, u)); }

fn obj_class_name(es: Es&, o: i64) -> const u8[:] {
    let cls = es.objs[o].cls;
    if cls == OC_ARRAY { return "Array"; }
    if es.objs[o].callable { return "Function"; }
    if cls == OC_ERROR { return "Error"; }
    if cls == OC_BOOLEAN { return "Boolean"; }
    if cls == OC_NUMBER { return "Number"; }
    if cls == OC_STRING { return "String"; }
    if cls == OC_DATE { return "Date"; }
    if cls == OC_REGEXP { return "RegExp"; }
    if cls == OC_ARGUMENTS { return "Arguments"; }
    return "Object";
}

recursive fn from_property_descriptor(es: Es&, o: i64, key: i64) -> Val, bool {
    let cls = es.objs[o].cls;
    if (cls == OC_ARRAY || cls == OC_ARGUMENTS) && !key_is_sym(key) {
        let idx = str_index(es, key);
        if idx >= 0 && el_get(es, o, idx).k != VK_HOLE {
            let v = el_get(es, o, idx);
            let d = plain_obj(es);
            add_prop(es, d, A_VALUE, v, PF_DEFAULT);
            let frozen = pv_k(es.objs[o].pv) == VK_BOOL;
            add_prop(es, d, A_WRITABLE, v_bool(!frozen), PF_DEFAULT);
            add_prop(es, d, A_ENUMERABLE, v_bool(true), PF_DEFAULT);
            add_prop(es, d, A_CONFIGURABLE, v_bool(!frozen), PF_DEFAULT);
            return v_obj(d), true;
        }
        if key == A_LENGTH && cls == OC_ARRAY {
            let d = plain_obj(es);
            add_prop(es, d, A_VALUE, v_int(es.objs[o].el_len), PF_DEFAULT);
            add_prop(es, d, A_WRITABLE, v_bool(pv_k(es.objs[o].pv) != VK_BOOL && pv_r(es.objs[o].pv) == 0), PF_DEFAULT);
            add_prop(es, d, A_ENUMERABLE, v_bool(false), PF_DEFAULT);
            add_prop(es, d, A_CONFIGURABLE, v_bool(false), PF_DEFAULT);
            return v_obj(d), true;
        }
    }
    if cls == OC_STRING && !key_is_sym(key) {
        let s: i64 = pv_r(es.objs[o].pv);
        let idx = str_index(es, key);
        if idx >= 0 && idx < es.strs[s].len || key == A_LENGTH {
            let d = plain_obj(es);
            var v = v_int(es.strs[s].len);
            if key != A_LENGTH { v = v_str(str_slice(es, s, idx, idx + 1)); }
            add_prop(es, d, A_VALUE, v, PF_DEFAULT);
            add_prop(es, d, A_WRITABLE, v_bool(false), PF_DEFAULT);
            add_prop(es, d, A_ENUMERABLE, v_bool(key != A_LENGTH), PF_DEFAULT);
            add_prop(es, d, A_CONFIGURABLE, v_bool(false), PF_DEFAULT);
            return v_obj(d), true;
        }
    }
    if cls == OC_HOST && host_has_own(es, o, key) {
        let v, ok = get_from(es, o, key, v_obj(o));
        if !ok { return v_undef(), false; }
        let d = plain_obj(es);
        add_prop(es, d, A_VALUE, v, PF_DEFAULT);
        add_prop(es, d, A_WRITABLE, v_bool(true), PF_DEFAULT);
        add_prop(es, d, A_ENUMERABLE, v_bool(true), PF_DEFAULT);
        add_prop(es, d, A_CONFIGURABLE, v_bool(true), PF_DEFAULT);
        return v_obj(d), true;
    }
    if cls == OC_PROXY { return proxy_get_own_descriptor(es, o, key); }
    if cls == OC_NODE && es.objs[o].b > 0 {
        let v, has, ok = node_named(es, o, key);
        if !ok { return v_undef(), false; }
        if has {
            let d = plain_obj(es);
            let at = str_index(es, key) >= 0;
            add_prop(es, d, A_VALUE, v, PF_DEFAULT);
            add_prop(es, d, A_WRITABLE, v_bool(at && es.objs[o].b == NODE_SELECT), PF_DEFAULT);
            add_prop(es, d, A_ENUMERABLE, v_bool(at), PF_DEFAULT);
            add_prop(es, d, A_CONFIGURABLE, v_bool(true), PF_DEFAULT);
            return v_obj(d), true;
        }
    }
    let p = own(es, o, key);
    if p < 0 { return v_undef(), true; }
    let pr = es.props[p];
    let d = plain_obj(es);
    if (pr.flags & PF_ACCESSOR) != 0 {
        var gv = v_undef();
        var sv = v_undef();
        let acc = prop_access(pr);
        if es.accessors[acc].getter >= 0 { gv = v_obj(es.accessors[acc].getter); }
        if es.accessors[acc].setter >= 0 { sv = v_obj(es.accessors[acc].setter); }
        add_prop(es, d, A_GET, gv, PF_DEFAULT);
        add_prop(es, d, A_SET, sv, PF_DEFAULT);
    } else {
        add_prop(es, d, A_VALUE, val_unpack(pr.v), PF_DEFAULT);
        add_prop(es, d, A_WRITABLE, v_bool((pr.flags & PF_WRITE) != 0), PF_DEFAULT);
    }
    add_prop(es, d, A_ENUMERABLE, v_bool((pr.flags & PF_ENUM) != 0), PF_DEFAULT);
    add_prop(es, d, A_CONFIGURABLE, v_bool((pr.flags & PF_CONF) != 0), PF_DEFAULT);
    return v_obj(d), true;
}

recursive fn owns(es: Es&, o: i64, key: i64) -> Val, bool {
    if es.objs[o].cls == OC_PROXY {
        let d, ok = proxy_get_own_descriptor(es, o, key);
        return v_bool(d.k == VK_OBJ), ok;
    }
    return v_bool(has_own(es, o, key)), true;
}

recursive fn define_from_descriptor(es: Es&, o: i64, key: i64, desc: Val) -> bool {
    let accepted, ok = define_result(es, o, key, desc);
    if !ok { return false; }
    if !accepted {
        var b: u8[>..] = [];
        b.append("Cannot redefine property: ");
        if !key_is_sym(key) { str_utf8(es, key, b); }
        return throw_type(es, b[..]);
    }
    return true;
}
// Convert exactly once, in observable order, before invoking a proxy or
// looking up the target property. A hole distinguishes absent from undefined.
// The second result separates a JS exception from a rejected definition.
recursive fn define_result(es: Es&, o: i64, key: i64, desc: Val) -> bool, bool {
    var d: Val[6] = [v_hole(); 6];
    if !read_descriptor(es, desc, d) { return false, false; }
    return apply_descriptor(es, o, key, d);
}
recursive fn read_descriptor(es: Es&, desc: Val, d: Val[6]&) -> bool {
    if desc.k != VK_OBJ { return throw_type(es, "Property description must be an object"); }
    let names: i64[6] = [A_ENUMERABLE, A_CONFIGURABLE, A_VALUE, A_WRITABLE, A_GET, A_SET];
    for i in 6 {
        let has, ok = has_property(es, desc.r, names[i]);
        if !ok { return false; }
        if !has { continue; }
        let v, read = get(es, desc, names[i]);
        if !read { return false; }
        if i >= 4 && v.k != VK_UNDEF && !is_callable(es, v) {
            return throw_type(es, "Accessor must be a function");
        }
        d[i] = if i < 2 || i == 3 { v_bool(truthy(es, v)) } else { v };
    }
    if (d[4].k != VK_HOLE || d[5].k != VK_HOLE) && (d[2].k != VK_HOLE || d[3].k != VK_HOLE) {
        return throw_type(es, "Invalid property descriptor");
    }
    return true;
}
fn descriptor_object(es: Es&, d: Val[6]) -> i64 {
    let copy = plain_obj(es);
    let names: i64[6] = [A_ENUMERABLE, A_CONFIGURABLE, A_VALUE, A_WRITABLE, A_GET, A_SET];
    let order: i64[6] = [2,3,4,5,0,1];
    for i in order {
        if d[i].k != VK_HOLE { add_prop(es, copy, names[i], d[i], PF_DEFAULT); }
    }
    return copy;
}

// Read only fields created by FromPropertyDescriptor. Inherited properties
// on Object.prototype have no part in checking internal descriptors.
fn descriptor_field(es: Es&, descriptor: Val, field: i64) -> Val {
    let p = own_prop(es, descriptor.r, field);
    if p < 0 { return v_hole(); }
    return val_unpack(es.props[p].v);
}

// Both proxy property traps must respect the target after the trap has
// run. A non-configurable or non-writable transition must really occur.
fn proxy_compatible(es: Es&, current: Val, d: Val[6], ext: bool) -> bool {
    let fixed = d[1].k != VK_HOLE && !truthy(es, d[1]);
    if current.k == VK_UNDEF {
        if ext && !fixed { return true; }
        return throw_type(es, "Proxy reported an incompatible new property");
    }
    if truthy(es, descriptor_field(es, current, A_CONFIGURABLE)) {
        if fixed { return throw_type(es, "Proxy reported a configurable property as non-configurable"); }
        return true;
    }
    if (d[1].k != VK_HOLE && !fixed) ||
       (d[0].k != VK_HOLE && !same_value(es, d[0], descriptor_field(es, current, A_ENUMERABLE))) {
        return throw_type(es, "Proxy changed a non-configurable property");
    }
    let old = descriptor_field(es, current, A_WRITABLE);
    if old.k == VK_HOLE {
        if d[2].k != VK_HOLE || d[3].k != VK_HOLE ||
           (d[4].k != VK_HOLE && !same_value(es, d[4], descriptor_field(es, current, A_GET))) ||
           (d[5].k != VK_HOLE && !same_value(es, d[5], descriptor_field(es, current, A_SET))) {
            return throw_type(es, "Proxy changed a non-configurable accessor");
        }
    } else if d[4].k != VK_HOLE || d[5].k != VK_HOLE ||
              (d[3].k != VK_HOLE && !same_value(es, old, d[3])) ||
              (!truthy(es, old) && d[2].k != VK_HOLE && !same_value(es, d[2], descriptor_field(es, current, A_VALUE))) {
        return throw_type(es, "Proxy changed a protected data property");
    }
    return true;
}

recursive fn apply_descriptor(es: Es&, o: i64, key: i64, d: Val[6]) -> bool, bool {
    if isolated_node_key(es, o, key) {
        return apply_descriptor(es, node_properties(es, o, true), key, d);
    }
    if es.objs[o].cls == OC_PROXY {
        let target = es.objs[o].a;
        let handler = es.objs[o].b;
        let trap, ok = proxy_trap(es, o, atom(es, "defineProperty"));
        if !ok { return false, false; }
        if trap.k == VK_UNDEF { return apply_descriptor(es, target, key, d); }
        let copy = descriptor_object(es, d);
        let r, called = call3(es, trap, v_obj(handler), v_obj(target), key_to_val(es, key), v_obj(copy));
        if !called || !truthy(es, r) { return false, called; }
        if es.objs[o].c == -2 { return true, true; }
        let current, got = from_property_descriptor(es, target, key);
        if !got { return false, false; }
        let ext, checked = is_extensible(es, target);
        if !checked { return false, false; }
        let valid = proxy_compatible(es, current, d, ext);
        return valid, valid;
    }
    let has_e = d[0].k != VK_HOLE;
    let has_c = d[1].k != VK_HOLE;
    let has_value = d[2].k != VK_HOLE;
    let has_w = d[3].k != VK_HOLE;
    let has_get = d[4].k != VK_HOLE;
    let has_set = d[5].k != VK_HOLE;
    // existing property flags
    var flags: i64 = 0;
    let cls = es.objs[o].cls;
    if cls == OC_HOST {
        let index = view_index(es, key);
        if index >= 0 {
            // Integer-indexed properties always keep the view's standard
            // attributes. A value change goes through element conversion.
            if index >= typed_len(es, o) || has_get || has_set ||
                has_e && !truthy(es, d[0]) || has_c && !truthy(es, d[1]) || has_w && !truthy(es, d[3]) {
                return false, true;
            }
            if has_value {
                let handled, ok = host_set(es, o, key, d[2], v_obj(o));
                return ok, ok;
            }
            return true, true;
        }
    }
    if cls == OC_STRING && !key_is_sym(key) {
        let index = str_index(es, key);
        let text = pv_r(es.objs[o].pv);
        if key == A_LENGTH || (index >= 0 && index < es.strs[text].len) {
            if has_get || has_set || (has_c && truthy(es, d[1])) || (has_w && truthy(es, d[3])) ||
               (has_e && truthy(es, d[0]) != (key != A_LENGTH)) { return false, true; }
            if !has_value { return true, true; }
            var value = v_int(es.strs[text].len);
            if key != A_LENGTH { value = v_str(str_slice(es, text, index, index + 1)); }
            return same_value(es, d[2], value), true;
        }
    }
    if cls == OC_NODE && es.objs[o].b > 0 && !key_is_sym(key) {
        let idx = str_index(es, key);
        if idx >= 0 {
            if es.objs[o].b == NODE_SELECT {
                if has_get || has_set { return false, true; }
                let _h, ok = node_named_set(es, o, key, if has_value { d[2] } else { v_undef() });
                return ok, ok;
            }
            if es.objs[o].b == NODE_FORM { return false, true; }
        } else if node_could(es, o, key) {
            let _v, has, ok = node_named(es, o, key);
            if !ok { return false, false; }
            if has { return false, true; }
        }
    }
    // A read-only length prevents extensions but leaves existing elements writable.
    if cls == OC_ARRAY && key == A_LENGTH {
        var len = 0;
        if has_value {
            let value, converted = array_length_value(es, d[2]);
            if !converted { return false, false; }
            len = value;
        }
        if has_get || has_set || (has_c && truthy(es, d[1])) || (has_e && truthy(es, d[0])) { return false, true; }
        if pv_k(es.objs[o].pv) == VK_BOOL || pv_r(es.objs[o].pv) != 0 {
            if has_w && truthy(es, d[3]) { return false, true; }
            if !has_value { return true, true; }
            return len == es.objs[o].el_len, true;
        }
        var accepted = true;
        if has_value {
            es.set_failed = false;
            if !set_length(es, o, v_int(len)) { return false, false; }
            accepted = !es.set_failed;
            es.set_failed = false;
        }
        if has_w && !truthy(es, d[3]) { es.objs[o].pv = pv_tag(pv_k(es.objs[o].pv), 1); }
        return accepted, true;
    }
    var existing = -1;
    let index = if (cls == OC_ARRAY || cls == OC_ARGUMENTS) && !key_is_sym(key) { str_index(es, key) } else { -1 };
    let el_existing = index >= 0 && el_get(es, o, index).k != VK_HOLE;
    if el_existing {
        if pv_k(es.objs[o].pv) == VK_BOOL {
            return !(has_get || has_set || (has_w && truthy(es,d[3])) || (has_c && truthy(es,d[1])) ||
                (has_e && !truthy(es,d[0])) || (has_value && !same_value(es,el_get(es,o,index),d[2]))), true;
        }
        flags = PF_DEFAULT;
    } else {
        existing = own(es, o, key);
        if existing >= 0 {
            flags = es.props[existing].flags & (PF_ENUM | PF_WRITE | PF_CONF | PF_ACCESSOR);
            if (flags & PF_CONF) == 0 {
                if (has_c && truthy(es, d[1])) || (has_e && truthy(es, d[0]) != ((flags & PF_ENUM) != 0)) { return false, true; }
                if (flags & PF_ACCESSOR) != 0 {
                    let old = es.accessors[prop_access(es.props[existing])];
                    if has_value || has_w ||
                        (has_get && old.getter != (if d[4].k == VK_OBJ { d[4].r } else { -1 })) ||
                        (has_set && old.setter != (if d[5].k == VK_OBJ { d[5].r } else { -1 })) { return false, true; }
                } else {
                    if has_get || has_set { return false, true; }
                    if (flags & PF_WRITE) == 0 && ((has_w && truthy(es, d[3])) ||
                        (has_value && !same_value(es, val_unpack(es.props[existing].v), d[2]))) { return false, true; }
                }
            }
        } else if !es.objs[o].extensible { return false, true; }
    }
    if index >= 0 && index >= es.objs[o].el_len && cls == OC_ARRAY {
        if pv_r(es.objs[o].pv) != 0 { return false, true; }
        if !set_length(es, o, v_int(index + 1)) { return false, false; }
    }
    if has_e {
        if truthy(es, d[0]) { flags = flags | PF_ENUM; } else { flags = flags & ~PF_ENUM; }
    }
    if has_c {
        if truthy(es, d[1]) { flags = flags | PF_CONF; } else { flags = flags & ~PF_CONF; }
    }
    if has_get || has_set {
        var gf: i64 = if d[4].k == VK_OBJ { d[4].r } else { -1 };
        var sf: i64 = if d[5].k == VK_OBJ { d[5].r } else { -1 };
        if el_existing {
            // convert element into a named accessor: rare; store as named prop
            el_set(es, o, str_index(es, key), v_hole());
        }
        var p = own(es, o, key);
        if p < 0 { p = add_prop(es, o, key, v_undef(), flags | PF_ACCESSOR); }
        let old = es.props[p];
        if (old.flags & PF_ACCESSOR) != 0 {
            let old_a = prop_access(old);
            if !has_get { gf = es.accessors[old_a].getter; }
            if !has_set { sf = es.accessors[old_a].setter; }
        }
        proto_touch(es, o);
        set_access(es, p, gf, sf);
        es.props[p].flags = ((flags | PF_ACCESSOR) & ~PF_WRITE) as u8;
        return true, true;
    }
    var v = if has_value { d[2] } else { v_undef() };
    if has_w {
        if truthy(es, d[3]) { flags = flags | PF_WRITE; } else { flags = flags & ~PF_WRITE; }
    }
    if index >= 0 {
        if !has_value && el_existing { v = el_get(es, o, index); }
        if (flags & PF_DEFAULT) == PF_DEFAULT {
            if !has_value && el_existing { return true, true; }
            if existing >= 0 {
                if !has_value { v = val_unpack(es.props[existing].v); }
                remove_prop(es, o, existing);
            }
            el_set(es, o, index, v);
            return true, true;
        }
        if el_existing { el_set(es, o, index, v_hole()); }
    }
    let p = own(es, o, key);
    if p >= 0 {
        proto_touch(es, o);
        if (es.props[p].flags & PF_ACCESSOR) != 0 && !has_value && !has_w {
            // a generic descriptor keeps the accessor, changing only its flags
            es.props[p].flags = ((flags | PF_ACCESSOR) & ~PF_WRITE) as u8;
            return true, true;
        }
        if (es.props[p].flags & PF_ACCESSOR) != 0 {
            clear_access(es, p);
            flags = flags & ~PF_ACCESSOR;
            es.props[p].v = val_pack(v);
        } else if has_value { es.props[p].v = val_pack(v); }
        es.props[p].flags = (flags & ~PF_ACCESSOR) as u8;
        return true, true;
    }
    add_prop(es, o, key, v, flags & ~PF_ACCESSOR);
    return true, true;
}

// Make array-like elements frozen/sealed etc.
fn freeze_obj(es: Es&, o: i64, freeze: bool) {
    proto_touch(es, o);
    if es.objs[o].seed_idx >= 0 { seed_materialize_all_props(es, o); }
    if es.objs[o].callable { materialize(es, o); }
    es.objs[o].extensible = false;
    var p = es.objs[o].first;
    while p >= 0 {
        if private_key(es, es.props[p].key) { p = es.props[p].next; continue; }
        var fl = es.props[p].flags & ~PF_CONF;
        if freeze && (fl & PF_ACCESSOR) == 0 { fl = fl & ~PF_WRITE; }
        es.props[p].flags = fl as u8;
        p = es.props[p].next;
    }
    if freeze && has_elements(es, o) { es.objs[o].pv = pv_tag(VK_BOOL, 0); }
}
fn is_frozen(es: Es&, o: i64, check_write: bool) -> bool {
    if es.objs[o].extensible { return false; }
    if es.objs[o].seed_idx >= 0 { seed_materialize_all_props(es, o); }
    if has_elements(es, o) && es.objs[o].el_len > 0 && check_write && pv_k(es.objs[o].pv) != VK_BOOL { return false; }
    var p = es.objs[o].first;
    while p >= 0 {
        if private_key(es, es.props[p].key) { p = es.props[p].next; continue; }
        let fl = es.props[p].flags;
        if (fl & PF_CONF) != 0 { return false; }
        if check_write && (fl & PF_ACCESSOR) == 0 && (fl & PF_WRITE) != 0 { return false; }
        p = es.props[p].next;
    }
    return true;
}

// ---------------------------------------------------------------------------
// Native dispatcher

recursive fn native_call(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    if es.realms.len < 2 || id >= 1400 || f < 0 || pv_k(es.objs[f].pv) != VK_NULL {
        return native_dispatch(es, id, f, this, ab, argc, construct, nt);
    }
    let old_r = es.builtin_realm;
    let old_fp = es.builtin_fp;
    es.builtin_realm = world_realm(pv_r(es.objs[f].pv));
    es.builtin_fp = es.fp;
    let result, ok = native_dispatch(es, id, f, this, ab, argc, construct, nt);
    es.builtin_fp = old_fp;
    es.builtin_realm = old_r;
    return result, ok;
}
recursive fn native_dispatch(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    if id < 200 { return native_object(es, id, f, this, ab, argc, construct, nt); }
    if id < 300 { return native_function(es, id, f, this, ab, argc, construct, nt); }
    if id < 400 { return native_array(es, id, f, this, ab, argc, construct, nt); }
    if id < 500 { return native_string(es, id, f, this, ab, argc, construct, nt); }
    if id < 600 { return native_number(es, id, f, this, ab, argc, construct, nt); }
    if id < 650 { return native_math(es, id, this, ab, argc); }
    if id < 700 { return native_json(es, id, this, ab, argc); }
    if id < 750 { return native_global(es, id, f, this, ab, argc); }
    if id < 800 { return native_error(es, id, f, this, ab, argc, construct, nt); }
    if id < 870 { return native_collection(es, id, f, this, ab, argc, construct, nt); }
    if id < 900 { return native_iter(es, id, f, this, ab, argc, construct, nt); }
    if id < 950 { return native_promise(es, id, f, this, ab, argc, construct, nt); }
    if id < 1000 { return native_regexp(es, id, f, this, ab, argc, construct, nt); }
    if id < 1100 { return native_date(es, id, f, this, ab, argc, construct, nt); }
    if id < 1200 { return native_reflect(es, id, f, this, ab, argc, construct, nt); }
    if id < 1300 { return native_console(es, id, this, ab, argc); }
    if id == 1301 {
        if construct { throw_type(es, "BigInt is not a constructor"); return v_undef(), false; }
        let p, ok = to_primitive(es, arg(es, ab, argc, 0), 1);
        if !ok { return v_undef(), false; }
        if p.k == VK_NUM {
            if !num_is_finite(p.n) || floor(p.n) != p.n {
                var m: u8[>..] = [];
                m.append("The number ");
                units_to_utf8(m, str_units(es, num_to_str(es, p.n)));
                m.append(" cannot be converted to a BigInt because it is not an integer");
                throw_range(es, m[..]);
                return v_undef(), false;
            }
            return big_of_num(es, p.n), true;
        }
        let b, ok2 = to_bigint(es, p);
        return v_big(b), ok2;
    }
    if id >= 1302 && id <= 1304 { // toString, toLocaleString, valueOf
        var b = this;
        if this.k == VK_OBJ && pv_k(es.objs[this.r].pv) == VK_BIG { b = val_unpack(es.objs[this.r].pv); }
        if b.k != VK_BIG { throw_type(es, "BigInt.prototype method called on a value that is not a BigInt"); return v_undef(), false; }
        if id == 1304 { return b, true; }
        var radix = 10.0;
        let a0 = arg(es, ab, argc, 0);
        if id == 1302 && a0.k != VK_UNDEF {
            let n, ok = to_number(es, a0);
            if !ok { return v_undef(), false; }
            radix = trunc_f(n);
            if !(radix >= 2.0 && radix <= 36.0) { throw_range(es, "toString() radix must be between 2 and 36"); return v_undef(), false; }
        }
        let s = big_text(es, b.r, radix as! i64);
        if id == 1302 || radix != 10.0 { return v_str(s), true; }
        // thousands, as en-US groups them
        let st = es.strs[s];
        let u0 = es.units.len;
        for i in st.len {
            let c = es.units[st.start + i];
            if i > 0 && (st.len - i) % 3 == 0 && es.units[st.start + i - 1] as i64 != '-' { es.units.push(','); }
            es.units.push(c);
        }
        return v_str(str_from_tail(es, u0)), true;
    }
    if id == 1305 || id == 1306 { // asIntN, asUintN
        let n, ok = to_number(es, arg(es, ab, argc, 0));
        if !ok { return v_undef(), false; }
        if n < 0.0 || n > 9007199254740991.0 { throw_range(es, "Invalid value: not (convertible to) a safe integer"); return v_undef(), false; }
        let b, ok2 = to_bigint(es, arg(es, ab, argc, 1));
        if !ok2 { return v_undef(), false; }
        return big_wrap(es, b, n as! i64, id == 1305), true;
    }
    return native_host(es, id, f, this, ab, argc, construct, nt);
}

recursive fn native_object(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    match id {
        100 => {
            if construct && nt.k == VK_OBJ && nt.r != f {
                let o, ok = ordinary_create_from(es, nt, P_OBJECT, OC_PLAIN);
                return v_obj(o), ok;
            }
            if is_nullish(a0) { return v_obj(plain_obj(es)), true; }
            let o, ok = to_object(es, a0);
            return v_obj(o), ok;
        },
        101, 102, 103 => {
            let o, ok = to_object(es, a0);
            if !ok { return v_undef(), false; }
            let kmark = es.ktmp.len;
            if !own_keys(es, o, true, false, true) { es.ktmp.resize(kmark); return v_undef(), false; }
            let kend = es.ktmp.len;
            let out = array_new(es);
            for kix in kmark..kend {
                let k = es.ktmp[kix];
                if id == 101 { el_push(es, out, v_str(k)); continue; }
                let v, ok2 = get_from(es, o, k, v_obj(o));
                if !ok2 { return v_undef(), false; }
                if id == 102 { el_push(es, out, v); }
                else {
                    let pair = array_new(es);
                    el_push(es, pair, v_str(k));
                    el_push(es, pair, v);
                    el_push(es, out, v_obj(pair));
                }
            }
            es.ktmp.resize(kmark);
            return v_obj(out), true;
        },
        104 => {
            let t, ok = to_object(es, a0);
            if !ok { return v_undef(), false; }
            for i in 1..argc {
                let src = arg(es, ab, argc, i);
                if is_nullish(src) { continue; }
                let so, ok2 = to_object(es, src);
                if !ok2 { return v_undef(), false; }
                let kmark = es.ktmp.len;
                if !own_keys(es, so, true, true, true) { es.ktmp.resize(kmark); return v_undef(), false; }
                let kend = es.ktmp.len;
                for kix in kmark..kend {
                    let k = es.ktmp[kix];
                    let v, ok3 = get_from(es, so, k, v_obj(so));
                    if !ok3 { return v_undef(), false; }
                    if !set_on(es, t, k, v, v_obj(t)) { return v_undef(), false; }
                }
                es.ktmp.resize(kmark);
            }
            return v_obj(t), true;
        },
        105 => {
            var proto: i64 = -1;
            if a0.k == VK_OBJ { proto = a0.r; }
            else if a0.k != VK_NULL { throw_type(es, "Object prototype may only be an Object or null"); return v_undef(), false; }
            let o = obj_new(es, proto, OC_PLAIN);
            let props = arg(es, ab, argc, 1);
            if props.k == VK_OBJ {
                if !define_properties(es, o, props) { return v_undef(), false; }
            }
            return v_obj(o), true;
        },
        106 => {
            if a0.k != VK_OBJ { throw_type(es, "Object.defineProperty called on non-object"); return v_undef(), false; }
            let key, ok = to_key(es, arg(es, ab, argc, 1));
            if !ok { return v_undef(), false; }
            if !define_from_descriptor(es, a0.r, key, arg(es, ab, argc, 2)) { return v_undef(), false; }
            return a0, true;
        },
        107 => {
            if a0.k != VK_OBJ { throw_type(es, "Object.defineProperties called on non-object"); return v_undef(), false; }
            if !define_properties(es, a0.r, arg(es, ab, argc, 1)) { return v_undef(), false; }
            return a0, true;
        },
        108, 119 => {
            let o, ok = to_object(es, a0);
            if !ok { return v_undef(), false; }
            let kmark = es.ktmp.len;
            if !own_keys(es, o, id == 108, id == 119, false) { es.ktmp.resize(kmark); return v_undef(), false; }
            let kend = es.ktmp.len;
            let out = array_new(es);
            for kix in kmark..kend {
                let k = es.ktmp[kix]; el_push(es, out, key_to_val(es, k)); }
            es.ktmp.resize(kmark);
            return v_obj(out), true;
        },
        109 => {
            let o, ok = to_object(es, a0);
            if !ok { return v_undef(), false; }
            let key, ok2 = to_key(es, arg(es, ab, argc, 1));
            if !ok2 { return v_undef(), false; }
            return from_property_descriptor(es, o, key);
        },
        121 => {
            let o, ok = to_object(es, a0);
            if !ok { return v_undef(), false; }
            let kmark = es.ktmp.len;
            if !own_keys(es, o, true, true, false) { es.ktmp.resize(kmark); return v_undef(), false; }
            let kend = es.ktmp.len;
            let out = plain_obj(es);
            for kix in kmark..kend {
                let k = es.ktmp[kix];
                let d, ok2 = from_property_descriptor(es, o, k);
                if !ok2 { return v_undef(), false; }
                add_prop(es, out, k, d, PF_DEFAULT);
            }
            es.ktmp.resize(kmark);
            return v_obj(out), true;
        },
        110 => {
            let o, ok = to_object(es, a0);
            if !ok { return v_undef(), false; }
            return object_prototype(es, o);
        },
        111 => {
            let p = arg(es, ab, argc, 1);
            if is_nullish(a0) { return v_undef(), throw_type(es, "Cannot change prototype of null or undefined"); }
            if p.k != VK_OBJ && p.k != VK_NULL { return v_undef(), throw_type(es, "Object prototype may only be an object or null"); }
            if a0.k != VK_OBJ { return a0, true; }
            return a0, set_prototype_or_throw(es, a0.r, p);
        },
        112, 114 => {
            if a0.k == VK_OBJ {
                if es.objs[a0.r].cls == OC_WASM_OBJ { return v_undef(), throw_type(es, "Cannot prevent extensions"); }
                freeze_obj(es, a0.r, id == 112);
            }
            return a0, true;
        },
        113, 115 => {
            if a0.k != VK_OBJ { return v_bool(true), true; }
            return v_bool(is_frozen(es, a0.r, id == 113)), true;
        },
        116 => {
            if a0.k != VK_OBJ { return a0, true; }
            let accepted, ok = prevent_extensions(es, a0.r);
            if !ok { return v_undef(), false; }
            if !accepted { return v_undef(), throw_type(es, "Cannot prevent extensions"); }
            return a0, true;
        },
        117 => {
            if a0.k != VK_OBJ { return v_bool(false), true; }
            let r, ok = is_extensible(es, a0.r);
            return v_bool(r), ok;
        },
        118 => {
            let o = plain_obj(es);
            let it, nx, ok = get_iterator(es, a0);
            if !ok { return v_undef(), false; }
            loop {
                let e, done, ok2 = iter_step(es, it, nx);
                if !ok2 { return v_undef(), false; }
                if done { break; }
                let k, ok3 = get_index(es, e, 0.0);
                if !ok3 { return v_undef(), false; }
                let v, ok4 = get_index(es, e, 1.0);
                if !ok4 { return v_undef(), false; }
                let key, ok5 = to_key(es, k);
                if !ok5 { return v_undef(), false; }
                define_own(es, o, key, v, PF_DEFAULT);
            }
            return v_obj(o), true;
        },
        120 => { return v_bool(same_value(es, a0, arg(es, ab, argc, 1))), true; },
        122 => {
            let out = obj_new(es, -1, OC_PLAIN);
            let cb = arg(es, ab, argc, 1);
            let it, nx, ok = get_iterator(es, a0);
            if !ok { return v_undef(), false; }
            var i: i64 = 0;
            loop {
                let e, done, ok2 = iter_step(es, it, nx);
                if !ok2 { return v_undef(), false; }
                if done { break; }
                let k, ok3 = call2(es, cb, v_undef(), e, v_int(i));
                if !ok3 { return v_undef(), false; }
                let key, ok4 = to_key(es, k);
                if !ok4 { return v_undef(), false; }
                var p = own(es, out, key);
                if p < 0 { p = add_prop(es, out, key, v_obj(array_new(es)), PF_DEFAULT); }
                el_push(es, pv_r(es.props[p].v), e);
                i += 1;
            }
            return v_obj(out), true;
        },
        123 => {
            let o, ok = to_object(es, a0);
            if !ok { return v_undef(), false; }
            let key, ok2 = to_key(es, arg(es, ab, argc, 1));
            if !ok2 { return v_undef(), false; }
            return owns(es, o, key);
        },
        130 => {
            let key, ok2 = to_key(es, a0);
            if !ok2 { return v_undef(), false; }
            let o, ok = to_object(es, this);
            if !ok { return v_undef(), false; }
            return owns(es, o, key);
        },
        131 => {
            if a0.k != VK_OBJ { return v_bool(false), true; }
            let o, ok = to_object(es, this);
            if !ok { return v_undef(), false; }
            let r, found = has_prototype(es, a0.r, o);
            return v_bool(r), found;
        },
        132 => {
            let key, ok2 = to_key(es, a0);
            if !ok2 { return v_undef(), false; }
            let o, ok = to_object(es, this);
            if !ok { return v_undef(), false; }
            if es.objs[o].cls == OC_PROXY {
                let d, ok3 = proxy_get_own_descriptor(es, o, key);
                if !ok3 { return v_undef(), false; }
                if d.k != VK_OBJ { return v_bool(false), true; }
                let e, ok4 = get(es, d, A_ENUMERABLE);
                return v_bool(ok4 && truthy(es, e)), ok4;
            }
            if !has_own(es, o, key) { return v_bool(false), true; }
            return v_bool(own_enumerable(es, o, key)), true;
        },
        134 => {
            let method, read = get(es, this, A_TO_STRING);
            if !read { return v_undef(), false; }
            return call0(es, method, this);
        },
        133 => {
            if this.k == VK_UNDEF { return v_str(atom(es, "[object Undefined]")), true; }
            if this.k == VK_NULL { return v_str(atom(es, "[object Null]")), true; }
            let o, ok = to_object(es, this);
            if !ok { return v_undef(), false; }
            // IsArray unwraps proxies before the observable @@toStringTag lookup.
            let is_array, valid = array_receiver(es, v_obj(o));
            if !valid { return v_undef(), false; }
            let tag, ok2 = get(es, v_obj(o), key_sym(SYM_TO_STRING_TAG));
            if !ok2 { return v_undef(), false; }
            var b: u8[>..] = [];
            b.append("[object ");
            if tag.k == VK_STR { str_utf8(es, tag.r, b); }
            else if is_array { b.append("Array"); }
            else { b.append(obj_class_name(es, o)); }
            b.push(']');
            return v_str(atom(es, b[..])), true;
        },
        135 => {
            let o, ok = to_object(es, this);
            return v_obj(o), ok;
        },
        136 => {
            let o, ok = to_object(es, this);
            if !ok { return v_undef(), false; }
            return object_prototype(es, o);
        },
        137 => {
            if is_nullish(this) { return v_undef(), throw_type(es, "Cannot change prototype of null or undefined"); }
            if this.k == VK_OBJ && (a0.k == VK_OBJ || a0.k == VK_NULL) {
                return v_undef(), set_prototype_or_throw(es, this.r, a0);
            }
            return v_undef(), true;
        },
        138 => {
            let key, ok = to_key(es, a0);
            if !ok || this.k != VK_OBJ { return v_undef(), ok; }
            var o: i64 = this.r;
            while o >= 0 {
                let p = own(es, o, key);
                if p >= 0 {
                    let acc = prop_access(es.props[p]);
                    if (es.props[p].flags & PF_ACCESSOR) != 0 && es.accessors[acc].getter >= 0 { return v_obj(es.accessors[acc].getter), true; }
                    return v_undef(), true;
                }
                o = es.objs[o].proto;
            }
            return v_undef(), true;
        },
        139 => {
            let key, ok = to_key(es, a0);
            if !ok || this.k != VK_OBJ { return v_undef(), ok; }
            let fv = arg(es, ab, argc, 1);
            if fv.k == VK_OBJ { put_accessor(es, this.r, key, fv.r, -1, PF_ENUM | PF_CONF); }
            return v_undef(), true;
        },
        _ => { return v_undef(), true; },
    }
}

recursive fn define_properties(es: Es&, o: i64, props: Val) -> bool {
    let po, ok = to_object(es, props);
    if !ok { return false; }
    let kmark = es.ktmp.len;
    if !own_keys(es, po, true, true, true) { es.ktmp.resize(kmark); return false; }
    let kend = es.ktmp.len;
    for kix in kmark..kend {
        let k = es.ktmp[kix];
        let d, ok2 = get_from(es, po, k, v_obj(po));
        if !ok2 { return false; }
        if !define_from_descriptor(es, o, k, d) { return false; }
    }
    es.ktmp.resize(kmark);
    return true;
}

fn append_str_utf8_src(es: Es&, s: i64) {
    let st = es.strs[s];
    var i: i64 = 0;
    while i < st.len {
        var c = es.units[st.start + i] as i64;
        if c >= 0xD800 && c < 0xDC00 && i + 1 < st.len {
            let d = es.units[st.start + i + 1] as i64;
            if d >= 0xDC00 && d < 0xE000 { c = ((c - 0xD800) << 10) + (d - 0xDC00) + 0x10000; i += 1; }
        }
        push_utf8_cp(es.src, c);
        i += 1;
    }
}

// Function.prototype.toString source text.
fn function_source(es: Es&, f: i64) -> i64 {
    let cls = es.objs[f].cls;
    if cls == OC_FUNC {
        let t = es.tmpls[es.objs[f].a];
        if !is_prelude(es, es.objs[f].a) && t.src_end > t.src_start && t.src_end <= es.src.len {
            return str_new(es, es.src[t.src_start..t.src_end]);
        }
    }
    es.buf.clear();
    es.buf.append("function ");
    let nv, ok = get_from(es, f, A_NAME, v_obj(f));
    if ok && nv.k == VK_STR { str_utf8(es, nv.r, es.buf); }
    es.buf.append("() { [native code] }");
    return str_new(es, es.buf[..]);
}

// What the prelude says to compile in its own world (Trusted Types). Its
// answer to "trusted" is a TrustedScript's data; to "eval" and "Function",
// the source, or an exception. An isolated world is not held to the page's
// policy.
recursive fn codegen_hook(es: Es&, world: i64, kind: const u8[:], value: Val, skip: bool) -> Val, bool {
    let hooks = es.realms[world_realm(world)].hooks;
    if hooks < 0 || world_off(world) != 0 { return value, true; }
    let hook, ok = get(es, v_obj(hooks), atom(es, "codegen"));
    if !ok { return v_undef(), false; }
    if !is_callable(es, hook) { return value, true; }
    let answer, ok2 = call3(es, hook, v_undef(), v_str(atom(es, kind)), value, v_bool(skip));
    return answer, ok2;
}

recursive fn native_function(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    match id {
        200, 208, 209, 210 => {
            // Dynamic function bodies execute against the constructor's global.
            let mark = es.ktmp.len;
            let world_of = pv_r(es.objs[f].pv);
            var all_trusted = true;
            for i in argc {
                var a = arg(es, ab, argc, i);
                if a.k == VK_OBJ {
                    let data, found = codegen_hook(es, world_of, "trusted", a, false);
                    if !found { es.ktmp.resize(mark); return v_undef(), false; }
                    if data.k == VK_STR { a = data; } else { all_trusted = false; }
                } else {
                    all_trusted = false;
                }
                let s, ok = to_string(es, a);
                if !ok { es.ktmp.resize(mark); return v_undef(), false; }
                es.ktmp.push(s);
            }
            let start = es.src.len;
            var fallback = P_FUNCTION;
            if id == 208 { fallback = P_GENERATOR_FUNCTION; es.src.append("(function* anonymous("); }
            else if id == 209 { fallback = P_ASYNC_FUNCTION; es.src.append("(async function anonymous("); }
            else if id == 210 { fallback = P_ASYNC_GENERATOR_FUNCTION; es.src.append("(async function* anonymous("); }
            else { es.src.append("(function anonymous("); }
            for i in 0..argc - 1 {
                if i > 0 { es.src.push(','); }
                let s = es.ktmp[mark + i];
                append_str_utf8_src(es, s);
            }
            es.src.append("\n) {\n");
            if argc > 0 { let s = es.ktmp[mark + argc - 1]; append_str_utf8_src(es, s); }
            es.src.append("\n})");
            es.ktmp.resize(mark);
            // The source without its parentheses is what a policy is shown.
            let source = v_str(str_new(es, es.src[start + 1..es.src.len - 1]));
            let base = es.sp;
            push(es, source);
            let end = es.src.len;
            let _checked, may = codegen_hook(es, world_of, "Function", source, all_trusted || es.codegen_exempt > 0);
            es.sp = base;
            if !may { return v_undef(), false; }
            let file = es.srcs.len;
            let script, world = compile_global_in(es, start, end, world_of);
            if (es.realms[world_realm(world)].debug_mask & 8) != 0 && !es.in_pause_loop && es.srcs.len > file {
                host_script_event(es, file, world, script < 0);
            }
            if script < 0 { return v_undef(), false; }
            let fnv, ok = call0(es, v_obj(script), v_obj(realm_this(es, world)));
            if ok && construct && nt.k == VK_OBJ && nt.r != f {
                let proto, valid = constructor_proto(es, nt, fallback);
                if !valid { return v_undef(), false; }
                es.objs[fnv.r].proto = proto as i32;
            }
            return fnv, ok;
        },
        201 => {
            if !is_callable(es, this) { throw_type(es, "Function.prototype.call called on non-function"); return v_undef(), false; }
            let base = es.sp;
            push(es, this);
            push(es, arg(es, ab, argc, 0));
            for i in 1..argc { push(es, es.stack[ab + i]); }
            return call_at(es, base + 2, max(argc - 1, 0));
        },
        202 => {
            if !is_callable(es, this) { throw_type(es, "Function.prototype.apply was called on a non-function"); return v_undef(), false; }
            let arr = arg(es, ab, argc, 1);
            let base = es.sp;
            push(es, this);
            push(es, arg(es, ab, argc, 0));
            var n: i64 = 0;
            if !is_nullish(arr) {
                if arr.k != VK_OBJ { throw_type(es, "CreateListFromArrayLike called on non-object"); return v_undef(), false; }
                let len, ok = len_of(es, arr);
                if !ok { return v_undef(), false; }
                for i in len {
                    let v, ok2 = get_index(es, arr, i as f64);
                    if !ok2 { return v_undef(), false; }
                    push(es, v);
                }
                n = len;
            }
            return call_at(es, base + 2, n);
        },
        203 => {
            if !is_callable(es, this) { throw_type(es, "Bind must be called on a function"); return v_undef(), false; }
            let b = obj_new(es, es.objs[this.r].proto, OC_BOUND);
            es.objs[b].a = this.r;
            es.objs[b].callable = true;
            es.objs[b].ctor = es.objs[this.r].ctor;
            el_push(es, b, arg(es, ab, argc, 0));
            for i in 1..argc { el_push(es, b, es.stack[ab + i]); }
            es.objs[b].pv = pv_tag(1, 0);
            let lv, ok = get(es, this, A_LENGTH);
            var len = 0.0;
            if ok && lv.k == VK_NUM { len = lv.n - ((max(argc - 1, 0)) as f64); if len < 0.0 { len = 0.0; } }
            add_prop(es, b, A_LENGTH, v_num(len), PF_CONF);
            let nv, ok2 = get(es, this, A_NAME);
            es.ubuf.clear();
            push_ascii(es.ubuf, "bound ");
            if ok2 && nv.k == VK_STR { for u in str_units(es, nv.r) { es.ubuf.push(u); } }
            add_prop(es, b, A_NAME, v_str(atom_units(es, es.ubuf[..])), PF_CONF);
            return v_obj(b), true;
        },
        204 => {
            if !is_callable(es, this) { throw_type(es, "Function.prototype.toString requires that 'this' be a Function"); return v_undef(), false; }
            return v_str(function_source(es, this.r)), true;
        },
        205 => {
            let r, ok = ordinary_has_instance(es, this, arg(es, ab, argc, 0));
            return v_bool(r), ok;
        },
        206 => { return v_undef(), true; },
        207 => { return v_undef(), throw_type(es, "Cannot access caller, callee or arguments in strict mode"); },
        _ => { return v_undef(), true; },
    }
}

// ---------------------------------------------------------------------------
// Array natives

// IsArray follows proxies without invoking any property traps.
fn array_receiver(es: Es&, value: Val) -> bool, bool {
    if value.k != VK_OBJ { return false, true; }
    var obj: i64 = value.r;
    while es.objs[obj].cls == OC_PROXY {
        if es.objs[obj].b < 0 { return false, throw_type(es, "Cannot perform IsArray on a revoked proxy"); }
        obj = es.objs[obj].a;
    }
    return es.objs[obj].cls == OC_ARRAY, true;
}

// Do not invoke the intrinsic species getter on the usual path. A
// replacement constructor or accessor must still observe every lookup.
fn intrinsic_array_species(es: Es&, obj: i64) -> bool {
    if es.objs[obj].proto != P_ARRAY || es.objs[obj].count != 0 || es.objs[obj].seed_idx >= 0 { return false; }
    let cp = own(es, P_ARRAY, A_CONSTRUCTOR);
    if cp < 0 || (es.props[cp].flags & PF_ACCESSOR) != 0 || es.props[cp].v != val_pack(v_obj(C_ARRAY)) { return false; }
    let ap = own(es, C_ARRAY, key_sym(SYM_SPECIES));
    if ap < 0 || (es.props[ap].flags & PF_ACCESSOR) == 0 { return false; }
    let getter = es.accessors[prop_access(es.props[ap])].getter;
    return getter >= 0 && es.objs[getter].cls == OC_NATIVE && es.objs[getter].a == 870;
}

// The second result identifies a fresh intrinsic Array. Only that case
// can fill the backing store directly, without observable definitions.
recursive fn array_species_create(es: Es&, orig: Val, n: i64) -> i64, bool, bool {
    let arr, checked = array_receiver(es, orig);
    if !checked { return -1, false, false; }
    if arr && !(is_array(es, orig) && intrinsic_array_species(es, orig.r)) {
        var ctor, ok = get(es, orig, A_CONSTRUCTOR);
        if !ok { return -1, false, false; }
        if ctor.k == VK_OBJ {
            if ctor.r != js_intrinsic(es, C_ARRAY) && es.objs[ctor.r].cls == OC_NATIVE && es.objs[ctor.r].a == 300 {
                // A foreign realm's intrinsic Array selects our own.
                ctor = v_undef();
            } else {
                ctor, ok = get(es, ctor, key_sym(SYM_SPECIES));
                if !ok { return -1, false, false; }
                if ctor.k == VK_NULL { ctor = v_undef(); }
            }
        }
        if ctor.k != VK_UNDEF && !(ctor.k == VK_OBJ && ctor.r == js_intrinsic(es, C_ARRAY)) {
            if !is_ctor(es, ctor) { return -1, false, throw_type(es, "Array species is not a constructor"); }
            let base = es.sp;
            push(es, ctor); push(es, v_undef()); push(es, v_int(n));
            let out, made = construct_at(es, base + 2, 1, ctor);
            if !made { return -1, false, false; }
            return out.r, false, true;
        }
    }
    if n > 4294967295 { return -1, false, throw_range(es, "Invalid array length"); }
    return array_new(es), true, true;
}

// Array.from and Array.of use the constructor supplied as this. When
// consuming an iterator the number of items is unknown at construction.
recursive fn array_factory(es: Es&, ctor: Val, n: i64) -> i64, bool, bool {
    if !is_ctor(es, ctor) || ctor.r == js_intrinsic(es, C_ARRAY) {
        if n > 4294967295 { return -1, false, throw_range(es, "Invalid array length"); }
        return array_new(es), true, true;
    }
    let base = es.sp;
    push(es, ctor); push(es, v_undef());
    if n >= 0 { push(es, v_int(n)); }
    let result, made = construct_at(es, base + 2, if n >= 0 { 1 } else { 0 }, ctor);
    return result.r, false, made;
}
recursive fn array_from_fail(es: Es&, it: Val) -> Val, bool {
    let err = es.exc;
    let m, got = get(es, it, A_RETURN);
    if got && is_callable(es, m) { let _r, _closed = call0(es, m, it); }
    es.exc = err;
    return v_undef(), false;
}
recursive fn array_result_write(es: Es&, out: i64, fresh: bool, at: i64, value: Val) -> bool {
    if value.k == VK_HOLE { return true; }
    if fresh && at < 4294967295 { el_set(es, out, at, value); return true; }
    let key, ok = to_key(es, v_int(at));
    if !ok { return false; }
    let yes = v_bool(true);
    let defined, applied = apply_descriptor(es, out, key, [yes,yes,value,yes,v_hole(),v_hole()]);
    if !applied { return false; }
    if !defined { return throw_type(es, "Cannot define array result property"); }
    return true;
}

recursive fn array_result_length(es: Es&, out: i64, fresh: bool, n: i64) -> bool {
    if fresh {
        if es.objs[out].el_len == n { return true; }
        return set_length(es, out, v_int(n));
    }
    if !set(es, v_obj(out), A_LENGTH, v_int(n)) { return false; }
    if es.set_failed { return throw_type(es, "Cannot set array result length"); }
    return true;
}

// A hole means HasProperty returned false. An inherited undefined value
// still contributes a property to the result and runs the callback.
recursive fn array_item(es: Es&, obj: i64, at: i64) -> Val, bool {
    if has_elements(es, obj) {
        let v = el_get(es, obj, at);
        if v.k != VK_HOLE { return v, true; }
        if es.objs[obj].count == 0 && es.objs[obj].seed_idx < 0 && es.objs[obj].proto == P_ARRAY && plain_array_prototypes(es) { return v, true; }
    }
    return splice_read(es, obj, at);
}

recursive fn throw_not_fn(es: Es&, v: Val) {
    var b: u8[>..] = [];
    describe_for_error(es, v, b);
    b.append(" is not a function");
    throw_type(es, b[..]);
}
// For an intrinsic NumberFormat function, every dense primitive input
// can be formatted together. Leave holes, accessors, custom species and
// observable coercions to the general callback loop.
recursive fn map_numbers(es: Es&, src: i64, cb: i64, out: i64, n: i64) -> bool, bool {
    if n < 8 || n > 2048 || es.objs[src].cls != OC_ARRAY || es.objs[src].el_len != n ||
        es.objs[out].el_cap < n || es.objs[cb].cls != OC_FUNC { return false, true; }
    let p = own_prop(es, cb, es.number_map_key);
    if p < 0 { return false, true; }
    for i in n { if el_get(es, src, i).k != VK_NUM { return false, true; } }

    let values = array_new(es);
    el_reserve(es, values, n);
    for i in n {
        let v = el_get(es, src, i).n;
        let s = if is_neg_zero(v) { atom(es, "-0") } else { num_to_str(es, v) };
        el_push(es, values, v_str(s));
    }
    let base = es.sp;
    push(es, val_unpack(es.props[p].v)); push(es, v_undef()); push(es, v_obj(values));
    let result, ok = call_at(es, base + 2, 1);
    es.sp = base;
    if !ok { return false, false; }
    if result.k != VK_OBJ || es.objs[result.r].cls != OC_ARRAY || es.objs[result.r].el_len != n { return false, true; }
    for i in n { if el_get(es, result.r, i).k != VK_STR { return false, true; } }
    let start = es.objs[out].el_start as i64;
    for i in n { es.els[start + i] = val_pack(el_get(es, result.r, i)); }
    return true, true;
}

// Merge sort helper with JS comparator. Returns false on exception.
// A built-in collator on primitive strings can cross the host boundary
// once. Objects need individual comparisons for their observable coercions.
recursive fn sort_strings(es: Es&, cmp: Val, vb: i64, tb: i64, n: i64) -> bool, bool {
    if n < 8 || n > 8192 || es.sort_key == 0 || cmp.k != VK_OBJ || es.objs[cmp.r].cls != OC_FUNC { return false, true; }
    let p = own_prop(es, cmp.r, es.sort_key);
    if p < 0 { return false, true; }
    var units: i64 = 0;
    for i in n {
        let v = es.stack[vb + i];
        if v.k != VK_STR { return false, true; }
        units += str_len(es, v.r);
        if units > 131072 { return false, true; }
    }
    let items = array_new(es);
    for i in n { el_push(es, items, es.stack[vb + i]); }
    let ab = es.sp;
    push(es, val_unpack(es.props[p].v)); push(es, v_undef()); push(es, v_obj(items));
    let order, ok = call_at(es, ab + 2, 1);
    es.sp = ab;
    if !ok { return false, false; }
    if order.k != VK_OBJ || es.objs[order.r].cls != OC_ARRAY || es.objs[order.r].el_len != n { return false, true; }
    for i in n {
        let at = el_get(es, order.r, i);
        if at.k != VK_NUM || !(at.n >= 0.0 && at.n < (n as f64)) || floor(at.n) != at.n { return false, true; }
        let j = at.n as! i64;
        if es.stack[tb + j].k == VK_HOLE { return false, true; }
        es.stack[tb + j] = v_hole();
    }
    for i in n { es.stack[tb + i] = es.stack[vb + (el_get(es, order.r, i).n as! i64)]; }
    for i in n { es.stack[vb + i] = es.stack[tb + i]; }
    return true, true;
}

recursive fn sort_compare(es: Es&, cmp: Val, a: Val, b: Val) -> i64, bool {
    if a.k == VK_UNDEF && b.k == VK_UNDEF { return 0, true; }
    if a.k == VK_UNDEF { return 1, true; }
    if b.k == VK_UNDEF { return -1, true; }
    if cmp.k != VK_UNDEF {
        var r = v_undef();
        var ok = true;
        if cmp.k == VK_OBJ && es.objs[cmp.r].cls == OC_FUNC {
            let t = es.objs[cmp.r].a;
            if (es.tmpls[t].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0 {
                let base = es.sp;
                push(es, cmp); push(es, v_undef()); push(es, a); push(es, b);
                if try_leaf(es, t, base + 2, 2) {
                    r = pop(es);
                } else {
                    let rv, okc = call_at(es, base + 2, 2);
                    r = rv; ok = okc;
                }
            } else {
                let rv, okc = call2(es, cmp, v_undef(), a, b);
                r = rv; ok = okc;
            }
        } else {
            let rv, okc = call2(es, cmp, v_undef(), a, b);
            r = rv; ok = okc;
        }
        if !ok { return 0, false; }
        if r.k == VK_NUM {
            if r.n < 0.0 { return -1, true; }
            if r.n > 0.0 { return 1, true; }
            return 0, true;
        }
        let n, ok2 = to_number(es, r);
        if !ok2 { return 0, false; }
        if n < 0.0 { return -1, true; }
        if n > 0.0 { return 1, true; }
        return 0, true;
    }
    let sa, ok1 = to_string(es, a);
    if !ok1 { return 0, false; }
    let sb, ok2 = to_string(es, b);
    if !ok2 { return 0, false; }
    return str_cmp(es, sa, sb), true;
}
// Merge sort of es.stack[vb+lo..vb+hi) using es.stack[tb..] as scratch.
recursive fn merge_sort(es: Es&, vb: i64, tb: i64, lo: i64, hi: i64, cmp: Val) -> bool {
    if hi - lo < 2 { return true; }
    if hi - lo <= 8 {
        var i = lo + 1;
        while i < hi {
            let x = es.stack[vb + i];
            var j = i - 1;
            while j >= lo {
                let c, ok = sort_compare(es, cmp, es.stack[vb + j], x);
                if !ok { return false; }
                if c <= 0 { break; }
                es.stack[vb + j + 1] = es.stack[vb + j];
                j -= 1;
            }
            es.stack[vb + j + 1] = x;
            i += 1;
        }
        return true;
    }
    let mid = (lo + hi) / 2;
    if !merge_sort(es, vb, tb, lo, mid, cmp) { return false; }
    if !merge_sort(es, vb, tb, mid, hi, cmp) { return false; }
    var i = lo;
    var j = mid;
    var k = lo;
    while i < mid && j < hi {
        let c, ok = sort_compare(es, cmp, es.stack[vb + i], es.stack[vb + j]);
        if !ok { return false; }
        if c <= 0 { es.stack[tb + k] = es.stack[vb + i]; i += 1; } else { es.stack[tb + k] = es.stack[vb + j]; j += 1; }
        k += 1;
    }
    while i < mid { es.stack[tb + k] = es.stack[vb + i]; i += 1; k += 1; }
    while j < hi { es.stack[tb + k] = es.stack[vb + j]; j += 1; k += 1; }
    for x in lo..hi { es.stack[vb + x] = es.stack[tb + x]; }
    return true;
}

// A compact array containing only holes produces one separator per gap.
// Share the allocation limit and copy loop with String.prototype.repeat.
fn repeat_text(es: Es&, s: i64, count: f64) -> Val, bool {
    let text = es.strs[s];
    if text.len == 0 || count == 0.0 { return v_str(A_EMPTY), true; }
    if count * (text.len as f64) > 200000000.0 { throw_range(es, "Invalid string length"); return v_undef(), false; }
    let size = (count as! i64) * text.len;
    let start = es.units.len;
    es.units.resize(start + size, 0);
    es.units[start..start + text.len].copy_from(es.units[text.start..text.start + text.len]);
    var used = text.len;
    while used < size {
        let n = if used < size - used { used } else { size - used };
        es.units[start + used..start + used + n].copy_from(es.units[start..start + n]);
        used += n;
    }
    return v_str(js_tail(es, start)), true;
}

recursive fn join_array(es: Es&, o: Val, sep: i64, len: i64, locale: bool, locales: Val, options: Val) -> Val, bool {
    if len > 1 && o.k == VK_OBJ && es.objs[o.r].cls == OC_ARRAY && el_uniform(es, o.r) &&
        es.els[es.objs[o.r].el_start] == PV_HOLE && es.objs[o.r].count == 0 && es.objs[o.r].seed_idx < 0 &&
        es.objs[o.r].proto == P_ARRAY && plain_array_prototypes(es) {
        return repeat_text(es, sep, (len - 1) as f64);
    }
    let mark = es.ktmp.len;
    var dense = !locale && o.k == VK_OBJ && es.objs[o.r].cls == OC_ARRAY && es.objs[o.r].el_len <= es.objs[o.r].el_cap &&
        es.objs[o.r].count == 0 && es.objs[o.r].proto == P_ARRAY && plain_array_prototypes(es);
    for i in len {
        var v = v_undef();
        if dense && i < es.objs[o.r].el_len {
            let u = es.els[(es.objs[o.r].el_start as i64) + i];
            if u != PV_HOLE { v = val_unpack(u); }
        } else {
            let gv, ok2 = get_index(es, o, i as f64);
            if !ok2 { es.ktmp.resize(mark); return v_undef(), false; }
            v = gv;
        }
        if is_nullish(v) { es.ktmp.push(A_EMPTY); continue; }
        if locale {
            let method, read = get(es, v, atom(es, "toLocaleString"));
            if !read { es.ktmp.resize(mark); return v_undef(), false; }
            // The browser installs Intl with its web bindings. Standalone
            // Array.toLocaleString calls each method without arguments.
            if es.web_methods >= 0 {
                let value, called = call2(es, method, v, locales, options);
                if !called { es.ktmp.resize(mark); return v_undef(), false; }
                v = value;
            } else {
                let value, called = call0(es, method, v);
                if !called { es.ktmp.resize(mark); return v_undef(), false; }
                v = value;
            }
        }
        if v.k == VK_STR { es.ktmp.push(v.r); continue; }
        // Conversion can install an indexed getter or change the backing store.
        if v.k == VK_OBJ { dense = false; }
        let s, ok3 = to_string(es, v);
        if !ok3 { es.ktmp.resize(mark); return v_undef(), false; }
        es.ktmp.push(s);
    }
    let sep_len = es.strs[sep].len;
    let sep_start = es.strs[sep].start;
    var total_len: i64 = if len > 1 { sep_len * (len - 1) } else { 0 };
    for i in len { total_len += es.strs[es.ktmp[mark + i]].len; }
    let st = es.units.len;
    es.units.resize(st + total_len, 0);
    var pos = st;
    for i in len {
        if i > 0 && sep_len > 0 {
            es.units[pos..pos + sep_len].copy_from(es.units[sep_start..sep_start + sep_len]);
            pos += sep_len;
        }
        let sid = es.ktmp[mark + i];
        let plen = es.strs[sid].len;
        if plen > 0 {
            let pstart = es.strs[sid].start;
            es.units[pos..pos + plen].copy_from(es.units[pstart..pstart + plen]);
            pos += plen;
        }
    }
    es.ktmp.resize(mark);
    return fresh_text_result(es, str_from_tail(es, st)), true;
}

var JOIN_DEPTH: i64 = 0;

recursive fn is_concat_spreadable(es: Es&, v: Val) -> bool, bool {
    if v.k != VK_OBJ { return false, true; }
    let s, ok = get(es, v, key_sym(SYM_IS_CONCAT_SPREADABLE));
    if !ok { return false, false; }
    if s.k != VK_UNDEF { return truthy(es, s), true; }
    return array_receiver(es, v);
}

recursive fn flatten_into(es: Es&, out: i64, fresh: bool, start: i64, src: Val, len: i64, depth: f64, mapper: Val, this_arg: Val) -> i64, bool {
    var next = start;
    for i in len {
        var v, read = array_item(es, src.r, i);
        if !read { return 0, false; }
        if v.k == VK_HOLE { continue; }
        if mapper.k != VK_UNDEF {
            let r, called = call3(es, mapper, this_arg, v, v_int(i), src);
            if !called { return 0, false; }
            v = r;
        }
        if depth > 0.0 && v.k == VK_OBJ {
            let nested, checked = array_receiver(es, v);
            if !checked { return 0, false; }
            if nested {
                let count, got = len_of(es, v);
                if !got { return 0, false; }
                next, read = flatten_into(es, out, fresh, next, v, count, depth - 1.0, v_undef(), v_undef());
                if !read { return 0, false; }
                continue;
            }
        }
        if next >= 9007199254740991 { return 0, throw_type(es, "Invalid array-like length"); }
        if !array_result_write(es, out, fresh, next, v) { return 0, false; }
        next += 1;
    }
    return next, true;
}

// Array-like receivers (including proxies) must observe the changes in
// order. Read only the removed range and the tail that actually moves.
recursive fn splice_read(es: Es&, o: i64, i: i64) -> Val, bool {
    let key, ok = to_key(es, v_int(i));
    if !ok { return v_undef(), false; }
    let present, checked = has_property(es, o, key);
    if !checked || !present { return v_hole(), checked; }
    return get(es, v_obj(o), key);
}
recursive fn splice_write(es: Es&, o: i64, i: i64, v: Val) -> bool {
    if v.k == VK_HOLE {
        let key, ok = to_key(es, v_int(i));
        if !ok { return false; }
        let removed, deleted = delete_result(es, o, key);
        if !deleted { return false; }
        if removed { return true; }
        throw_type(es, "Cannot delete array element");
        return false;
    }
    if !set_index(es, v_obj(o), i as f64, v) { return false; }
    if es.set_failed { throw_type(es, "Cannot set array element"); return false; }
    return true;
}
recursive fn splice_generic(es: Es&, receiver: Val, len: i64, start: i64, del: i64, items: i64, ab: i64, removed: i64, fresh: bool) -> Val, bool {
    let o, ok = to_object(es, receiver);
    if !ok { return v_undef(), false; }
    for i in del {
        let elem, read = splice_read(es, o, start + i);
        if !read { return v_undef(), false; }
        if !array_result_write(es, removed, fresh, i, elem) { return v_undef(), false; }
    }
    if !array_result_length(es, removed, fresh, del) { return v_undef(), false; }
    let tail = len - start - del;
    if items != del {
        for j in tail {
            let at = start + (if items < del { j } else { tail - 1 - j });
            let elem, read = splice_read(es, o, at + del);
            if !read || !splice_write(es, o, at + items, elem) { return v_undef(), false; }
        }
        for j in max(0, del - items) {
            if !splice_write(es, o, len - 1 - j, v_hole()) { return v_undef(), false; }
        }
    }
    for j in items {
        if !splice_write(es, o, start + j, es.stack[ab + 2 + j]) { return v_undef(), false; }
    }
    if !set(es, v_obj(o), A_LENGTH, v_int(len - del + items)) { return v_undef(), false; }
    return v_obj(removed), true;
}
recursive fn native_array(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    es.set_failed = false;
    let v, ok = native_array_impl(es, id, f, this, ab, argc, construct, nt);
    if ok && es.set_failed {
        es.set_failed = false;
        throw_type(es, "Cannot modify a frozen or read-only array");
        return v_undef(), false;
    }
    return v, ok;
}
// Out-of-line numeric-leaf loops keep native_array_impl compact and hold
// NumLeaf by value plus local buffer slices so byte stores cannot alias them.
fn array_from_num_leaf(es: Es&, out_start: i64, start_i: i64, len: i64, nl: NumLeaf) {
    let out_els = es.els[out_start..out_start + len];
    var i = start_i;
    if !nl.right_assoc && nl.second == 0 && nl.combine == OP_BAND && nl.first == OP_ADD && nl.sc == 0 &&
        ((nl.sa == 2 && nl.sb == 0) || (nl.sa == 0 && nl.sb == 2)) {
        let seed_f = if nl.sa == 0 { nl.va } else { nl.vb };
        if seed_f == floor(seed_f) && seed_f >= -2147483648.0 && seed_f <= 2147483647.0 && len <= 2147483647 {
            let s = seed_f as! i64;
            let mask = to_int32(nl.vc) as! i32;
            while i < len {
                out_els[i] = binary::bits_of_f64(((((i + s) as! i32) & mask) as i64) as f64);
                i += 1;
            }
            return;
        }
    }
    if num_leaf_is_bool(nl) {
        while i < len {
            out_els[i] = if eval_num_leaf_bool(nl, 0.0, i as f64, 0.0) { PV_TRUE } else { PV_FALSE };
            i += 1;
        }
    } else {
        while i < len {
            out_els[i] = val_pack_num(eval_num_leaf_f64(nl, 0.0, i as f64, 0.0));
            i += 1;
        }
    }
}
fn typed_map_num_leaf(es: Es&, src_base: i64, dst_base: i64, src_kind: i64, dst_kind: i64, src_size: i64, dst_size: i64, start_i: i64, bound: i64, nl: NumLeaf) {
    var i = start_i;
    if num_leaf_is_bool(nl) {
        while i < bound {
            let x = typed_read_num(es, src_base + i * src_size, src_kind);
            typed_write_num(es, dst_base + i * dst_size, dst_kind, if eval_num_leaf_bool(nl, x, i as f64, 0.0) { 1.0 } else { 0.0 });
            i += 1;
        }
        return;
    }
    if src_kind == dst_kind {
        let bytes = es.bytes[..];
        var sat = src_base + i * src_size;
        var dat = dst_base + i * dst_size;
        match src_kind {
            TK_U8 => {
                while i < bound {
                    bytes[dat] = ((eval_num_leaf_f64(nl, bytes[sat] as f64, i as f64, 0.0) as! i64) & 255) as! u8;
                    sat += 1; dat += 1; i += 1;
                }
                return;
            },
            TK_I8 => {
                while i < bound {
                    bytes[dat] = ((eval_num_leaf_f64(nl, ((bytes[sat] as! i8) as i64) as f64, i as f64, 0.0) as! i64) & 255) as! u8;
                    sat += 1; dat += 1; i += 1;
                }
                return;
            },
            TK_U16 => {
                if nl.right_assoc && nl.combine == OP_ADD && nl.first == OP_MUL && nl.sa == 1 &&
                    ((nl.sb == 2 && nl.sc == 0) || (nl.sb == 0 && nl.sc == 2)) {
                    let kf = if nl.sb == 0 { nl.vb } else { nl.vc };
                    if kf == floor(kf) && kf >= -1048576.0 && kf <= 1048576.0 && bound <= 16777216 {
                        let k = kf as! i64;
                        var delta = i * k;
                        while i < bound {
                            let x = (bytes[sat] as i64) | ((bytes[sat + 1] as i64) << 8);
                            let u = x + delta;
                            bytes[dat] = (u & 255) as! u8;
                            bytes[dat + 1] = ((u >> 8) & 255) as! u8;
                            sat += 2; dat += 2; delta += k; i += 1;
                        }
                        return;
                    }
                }
                while i < bound {
                    let x = ((bytes[sat] as i64) | ((bytes[sat + 1] as i64) << 8)) as f64;
                    let u = eval_num_leaf_f64(nl, x, i as f64, 0.0) as! i64;
                    bytes[dat] = (u & 255) as! u8;
                    bytes[dat + 1] = ((u >> 8) & 255) as! u8;
                    sat += 2; dat += 2; i += 1;
                }
                return;
            },
            TK_I16 => {
                while i < bound {
                    let rv = (bytes[sat] as i64) | ((bytes[sat + 1] as i64) << 8);
                    let x = (if rv >= 32768 { rv - 65536 } else { rv }) as f64;
                    let u = eval_num_leaf_f64(nl, x, i as f64, 0.0) as! i64;
                    bytes[dat] = (u & 255) as! u8;
                    bytes[dat + 1] = ((u >> 8) & 255) as! u8;
                    sat += 2; dat += 2; i += 1;
                }
                return;
            },
            TK_U32, TK_I32 => {
                while i < bound {
                    let raw = (bytes[sat] as u64) | ((bytes[sat + 1] as u64) << 8) |
                        ((bytes[sat + 2] as u64) << 16) | ((bytes[sat + 3] as u64) << 24);
                    let x = if src_kind == TK_I32 { ((raw as! i32) as i64) as f64 } else { raw as f64 };
                    let u = eval_num_leaf_f64(nl, x, i as f64, 0.0) as! i64;
                    bytes[dat] = (u & 255) as! u8;
                    bytes[dat + 1] = ((u >> 8) & 255) as! u8;
                    bytes[dat + 2] = ((u >> 16) & 255) as! u8;
                    bytes[dat + 3] = ((u >> 24) & 255) as! u8;
                    sat += 4; dat += 4; i += 1;
                }
                return;
            },
            TK_F32 => {
                while i < bound {
                    let rb = (bytes[sat] as u32) | ((bytes[sat + 1] as u32) << 8) |
                        ((bytes[sat + 2] as u32) << 16) | ((bytes[sat + 3] as u32) << 24);
                    let u = binary::bits_of_f32(eval_num_leaf_f64(nl, binary::f32_of_bits(rb) as f64, i as f64, 0.0) as! f32);
                    bytes[dat] = (u & 255) as! u8;
                    bytes[dat + 1] = ((u >> 8) & 255) as! u8;
                    bytes[dat + 2] = ((u >> 16) & 255) as! u8;
                    bytes[dat + 3] = ((u >> 24) & 255) as! u8;
                    sat += 4; dat += 4; i += 1;
                }
                return;
            },
            TK_F64 => {
                while i < bound {
                    let rb = (bytes[sat] as u64) | ((bytes[sat + 1] as u64) << 8) |
                        ((bytes[sat + 2] as u64) << 16) | ((bytes[sat + 3] as u64) << 24) |
                        ((bytes[sat + 4] as u64) << 32) | ((bytes[sat + 5] as u64) << 40) |
                        ((bytes[sat + 6] as u64) << 48) | ((bytes[sat + 7] as u64) << 56);
                    let u = f64_bits(eval_num_leaf_f64(nl, f64_from(rb), i as f64, 0.0));
                    bytes[dat] = (u & 255) as! u8;
                    bytes[dat + 1] = ((u >> 8) & 255) as! u8;
                    bytes[dat + 2] = ((u >> 16) & 255) as! u8;
                    bytes[dat + 3] = ((u >> 24) & 255) as! u8;
                    bytes[dat + 4] = ((u >> 32) & 255) as! u8;
                    bytes[dat + 5] = ((u >> 40) & 255) as! u8;
                    bytes[dat + 6] = ((u >> 48) & 255) as! u8;
                    bytes[dat + 7] = ((u >> 56) & 255) as! u8;
                    sat += 8; dat += 8; i += 1;
                }
                return;
            },
            _ => {},
        }
    }
    while i < bound {
        let x = typed_read_num(es, src_base + i * src_size, src_kind);
        typed_write_num(es, dst_base + i * dst_size, dst_kind, eval_num_leaf_f64(nl, x, i as f64, 0.0));
        i += 1;
    }
}
fn typed_filter_chunk(es: Es&, src_base: i64, buf_start: i64, src_kind: i64, src_size: i64, start_i: i64, chunk_end: i64, kept_in: i64, nl: NumLeaf) -> i64 {
    let bytes = es.bytes[..];
    var i = start_i;
    var kept = kept_in;
    var sat = src_base + i * src_size;
    var dat = buf_start + kept * src_size;
    let raw_int = src_kind != TK_F32 && src_kind != TK_F64 && src_kind != TK_F16;
    if raw_int && src_size == 2 {
        if !nl.right_assoc && nl.second == 0 && nl.first == OP_BAND &&
            (nl.combine == OP_SEQ || nl.combine == OP_SNE || nl.combine == OP_EQ || nl.combine == OP_NE) &&
            ((nl.sa == 1 && nl.sb == 0) || (nl.sa == 0 && nl.sb == 1)) && nl.sc == 0 &&
            nl.vc == floor(nl.vc) && nl.vc >= -2147483648.0 && nl.vc <= 2147483647.0 {
            let mask = to_int32(if nl.sa == 0 { nl.va } else { nl.vb }) as! i32;
            let cmp = nl.vc as! i32;
            let want = nl.combine == OP_SEQ || nl.combine == OP_EQ;
            let is_signed = src_kind == TK_I16;
            while i < chunk_end {
                let b0 = bytes[sat];
                let b1 = bytes[sat + 1];
                let u = (b0 as i64) | ((b1 as i64) << 8);
                let xi = (if is_signed && u >= 32768 { u - 65536 } else { u }) as! i32;
                if ((xi & mask) == cmp) == want {
                    bytes[dat] = b0;
                    bytes[dat + 1] = b1;
                    dat += 2;
                    kept += 1;
                }
                sat += 2;
                i += 1;
            }
            return kept;
        }
        while i < chunk_end {
            let b0 = bytes[sat];
            let b1 = bytes[sat + 1];
            let u = (b0 as i64) | ((b1 as i64) << 8);
            let x = (if src_kind == TK_I16 && u >= 32768 { u - 65536 } else { u }) as f64;
            if eval_num_leaf_bool(nl, x, i as f64, 0.0) {
                bytes[dat] = b0;
                bytes[dat + 1] = b1;
                dat += 2;
                kept += 1;
            }
            sat += 2;
            i += 1;
        }
    } else if raw_int && src_size == 1 {
        while i < chunk_end {
            let b0 = bytes[sat];
            let x = if src_kind == TK_I8 { ((b0 as! i8) as i64) as f64 } else { b0 as f64 };
            if eval_num_leaf_bool(nl, x, i as f64, 0.0) {
                bytes[dat] = b0;
                dat += 1;
                kept += 1;
            }
            sat += 1;
            i += 1;
        }
    } else if raw_int && src_size == 4 {
        while i < chunk_end {
            let b0 = bytes[sat];
            let b1 = bytes[sat + 1];
            let b2 = bytes[sat + 2];
            let b3 = bytes[sat + 3];
            let raw = (b0 as u64) | ((b1 as u64) << 8) | ((b2 as u64) << 16) | ((b3 as u64) << 24);
            let x = if src_kind == TK_I32 { ((raw as! i32) as i64) as f64 } else { raw as f64 };
            if eval_num_leaf_bool(nl, x, i as f64, 0.0) {
                bytes[dat] = b0;
                bytes[dat + 1] = b1;
                bytes[dat + 2] = b2;
                bytes[dat + 3] = b3;
                dat += 4;
                kept += 1;
            }
            sat += 4;
            i += 1;
        }
    } else {
        while i < chunk_end {
            let x = typed_read_num(es, sat, src_kind);
            if eval_num_leaf_bool(nl, x, i as f64, 0.0) {
                typed_write_num(es, dat, src_kind, x);
                dat += src_size;
                kept += 1;
            }
            sat += src_size;
            i += 1;
        }
    }
    return kept;
}
fn typed_reduce_num_leaf(es: const Es&, src_base: i64, src_kind: i64, src_size: i64, len: i64, rev: bool, start_k: i64, bound: i64, acc_in: f64, nl: NumLeaf) -> f64 {
    let bytes = es.bytes[..];
    var acc_n = acc_in;
    var k = start_k;
    if !rev && src_kind == TK_U16 {
        var sat = src_base + k * 2;
        if nl.combine == 0 && nl.first == OP_ADD &&
            ((nl.sa == 1 && nl.sb == 2) || (nl.sa == 2 && nl.sb == 1)) &&
            acc_n == floor(acc_n) && acc_n >= -1000000000000.0 && acc_n <= 1000000000000.0 && (bound - k) <= 100000000 {
            var sum_i: i64 = acc_n as! i64;
            while k < bound {
                sum_i += (bytes[sat] as i64) | ((bytes[sat + 1] as i64) << 8);
                sat += 2;
                k += 1;
            }
            return sum_i as f64;
        }
        while k < bound {
            let x = ((bytes[sat] as i64) | ((bytes[sat + 1] as i64) << 8)) as f64;
            acc_n = eval_num_leaf_f64(nl, acc_n, x, k as f64);
            sat += 2;
            k += 1;
        }
        return acc_n;
    }
    if !rev && (src_kind == TK_U8 || src_kind == TK_U8C) {
        var sat = src_base + k;
        while k < bound {
            acc_n = eval_num_leaf_f64(nl, acc_n, bytes[sat] as f64, k as f64);
            sat += 1;
            k += 1;
        }
        return acc_n;
    }
    while k < bound {
        let idx = if rev { len - 1 - k } else { k };
        let x = typed_read_num(es, src_base + idx * src_size, src_kind);
        acc_n = eval_num_leaf_f64(nl, acc_n, x, idx as f64);
        k += 1;
    }
    return acc_n;
}
recursive fn sequence_length(es: Es&, o: Val, view: bool) -> i64, bool {
    if view { return typed_len(es, o.r), true; }
    return len_of(es, o);
}
recursive fn native_array_impl(es: Es&, code: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    let view = code >= 317 + TYPED_METHOD_OFFSET;
    let id = if view { code - TYPED_METHOD_OFFSET } else { code };
    if view && (this.k != VK_OBJ || es.objs[this.r].cls != OC_HOST || (id != 327 && typed_lost(es, this.r))) {
        return v_undef(), throw_type(es, "Invalid or out-of-bounds typed array");
    }
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    if id == 300 {
        var a = array_new(es);
        if construct && nt.k == VK_OBJ && nt.r != f {
            let o, ok = ordinary_create_from(es, nt, P_ARRAY, OC_ARRAY);
            if !ok { return v_undef(), false; }
            a = o;
        }
        if argc == 1 && a0.k == VK_NUM {
            if a0.n < 0.0 || a0.n != floor(a0.n) || a0.n > 4294967295.0 { throw_range(es, "Invalid array length"); return v_undef(), false; }
            if !set_length(es, a, a0) { return v_undef(), false; }
            return v_obj(a), true;
        }
        for i in argc { el_push(es, a, es.stack[ab + i]); }
        return v_obj(a), true;
    }
    if id == 301 {
        let arr, checked = array_receiver(es, a0);
        return v_bool(arr), checked;
    }
    if id == 302 {
        let mapper = a1;
        if mapper.k != VK_UNDEF && !is_callable(es, mapper) { return v_undef(), throw_type(es, "Array.from mapper is not callable"); }
        let this_arg = arg(es, ab, argc, 2);
        if is_nullish(a0) { return v_undef(), throw_type(es, "Array.from requires an array-like object"); }
        let im, ok = get(es, a0, key_sym(SYM_ITERATOR));
        if !ok { return v_undef(), false; }
        if !is_nullish(im) {
            if !is_callable(es, im) { return v_undef(), throw_type(es, "Symbol.iterator is not callable"); }
            let out, fresh, made = array_factory(es, this, -1);
            if !made { return v_undef(), false; }
            // Fast path for unmapped Array.from(typedArray) with pristine built-in iterator.
            if fresh && mapper.k == VK_UNDEF && a0.k == VK_OBJ && es.objs[a0.r].cls == OC_HOST &&
                im.k == VK_OBJ && es.objs[im.r].cls == OC_NATIVE && es.objs[im.r].a == 338 + TYPED_METHOD_OFFSET &&
                !typed_lost(es, a0.r) {
                let nextp = own_prop(es, P_ARRAY_ITER, A_NEXT);
                let src_base, src_len, src_kind, src_size = typed_span(es, a0.r);
                if nextp >= 0 && es.props[nextp].v == pv_tag(VK_OBJ, NATIVE_ITER_NEXT_OBJ as i32) &&
                    src_kind != TK_I64 && src_kind != TK_U64 && src_len <= 10000000 {
                    el_reserve(es, out, src_len);
                    let out_start: i64 = es.objs[out].el_start;
                    for i in src_len {
                        es.els[out_start + i] = val_pack_num(typed_read_num(es, src_base + i * src_size, src_kind));
                    }
                    es.objs[out].el_len = src_len as u32;
                    return v_obj(out), true;
                }
            }
            let it, nx, ok2 = iterator_from_method(es, a0, im);
            if !ok2 { return v_undef(), false; }
            var i: i64 = 0;
            loop {
                if i >= 9007199254740991 {
                    throw_type(es, "Invalid array-like length");
                    return array_from_fail(es, it);
                }
                let v, done, ok3 = iter_step(es, it, nx);
                if !ok3 { return v_undef(), false; }
                if done { break; }
                var x = v;
                if mapper.k != VK_UNDEF {
                    let r, ok4 = call2(es, mapper, this_arg, v, v_int(i));
                    if !ok4 { return array_from_fail(es, it); }
                    x = r;
                }
                if !array_result_write(es, out, fresh, i, x) { return array_from_fail(es, it); }
                i += 1;
            }
            if !array_result_length(es, out, fresh, i) { return v_undef(), false; }
            return v_obj(out), true;
        }
        let len, ok5 = len_of(es, a0);
        if !ok5 { return v_undef(), false; }
        let out, fresh, made = array_factory(es, this, len);
        if !made { return v_undef(), false; }
        if fresh && len <= 10000000 { el_reserve(es, out, len); }
        // A plain array-like object with no indexed own or inherited properties
        // (such as {length: n}) reads undefined at every array index without
        // interning numeric keys. Re-verify the snapshot if a callback can mutate it.
        var plain_empty = a0.k == VK_OBJ && es.objs[a0.r].cls == OC_PLAIN && es.objs[a0.r].seed_idx < 0 &&
            es.objs[a0.r].count <= 16 &&
            (es.objs[a0.r].proto < 0 || (es.objs[a0.r].proto == P_OBJECT && plain_array_prototypes(es))) &&
            !indexed_properties(es, a0.r);
        let a0_last: i64 = if plain_empty { es.objs[a0.r].last } else { -1 };
        let a0_count: i64 = if plain_empty { es.objs[a0.r].count } else { -1 };
        let a0_proto: i64 = if plain_empty { es.objs[a0.r].proto } else { -1 };
        let pver = es.proto_ver;
        if mapper.k == VK_UNDEF && plain_empty && fresh && len <= 10000000 && es.objs[out].el_cap >= len {
            let out_start: i64 = es.objs[out].el_start;
            for i in len { es.els[out_start + i] = PV_UNDEF; }
            es.objs[out].el_len = len as u32;
            return v_obj(out), true;
        }
        let cb_plain_fn = mapper.k == VK_OBJ && es.objs[mapper.r].cls == OC_FUNC &&
            (es.tmpls[es.objs[mapper.r].a].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0;
        var leaf_fast = true;
        var i: i64 = 0;
        while i < len {
            if plain_empty && (i >= 4294967295 || es.objs[a0.r].count != a0_count || es.objs[a0.r].last != a0_last ||
                es.objs[a0.r].proto != a0_proto || es.proto_ver != pver) {
                plain_empty = false;
            }
            if plain_empty && fresh && cb_plain_fn && leaf_fast && es.objs[out].el_cap >= len && len <= 4294967295 {
                let tier: i64 = es.tmpl_tier[es.objs[mapper.r].a];
                if tier >= HOT_CALLS && leaf_is_pure(es, tier - HOT_CALLS) {
                    let leaf_id = tier - HOT_CALLS;
                    let out_start: i64 = es.objs[out].el_start;
                    let nl, nl_ok = prepare_num_leaf(es, leaf_id, mapper.r, LEAF_INDEX);
                    if nl_ok {
                        array_from_num_leaf(es, out_start, i, len, nl);
                        es.objs[out].el_len = len as u32;
                        break;
                    }
                    let base = es.sp;
                    push(es, mapper); push(es, this_arg); push(es, v_undef()); push(es, v_int(0));
                    while i < len {
                        es.stack[base] = mapper;
                        es.stack[base + 3] = v_int(i);
                        es.sp = base + 4;
                        if !run_leaf(es, leaf_id, base + 2, 2) { leaf_fast = false; break; }
                        es.els[out_start + i] = val_pack(es.stack[base]);
                        i += 1;
                    }
                    es.sp = base;
                    es.objs[out].el_len = i as u32;
                    if i >= len { break; }
                }
            }
            var v = v_undef();
            if !plain_empty {
                let gv, ok6 = get_index(es, a0, i as f64);
                if !ok6 { return v_undef(), false; }
                v = gv;
            }
            var x = v;
            if mapper.k != VK_UNDEF {
                if cb_plain_fn {
                    let base = es.sp;
                    push(es, mapper); push(es, this_arg); push(es, v); push(es, v_int(i));
                    if try_leaf(es, es.objs[mapper.r].a, base + 2, 2) {
                        x = pop(es);
                    } else {
                        let r, ok7 = call_at(es, base + 2, 2);
                        if !ok7 { return v_undef(), false; }
                        x = r;
                    }
                } else {
                    let r, ok7 = call2(es, mapper, this_arg, v, v_int(i));
                    if !ok7 { return v_undef(), false; }
                    x = r;
                }
            }
            if fresh && i < 4294967295 && es.objs[out].el_cap >= len {
                es.els[(es.objs[out].el_start as i64) + i] = val_pack(x);
                es.objs[out].el_len = (i + 1) as u32;
            } else if !array_result_write(es, out, fresh, i, x) { return v_undef(), false; }
            i += 1;
        }
        if !array_result_length(es, out, fresh, len) { return v_undef(), false; }
        return v_obj(out), true;
    }
    if id == 303 {
        let out, fresh, made = array_factory(es, this, argc);
        if !made { return v_undef(), false; }
        for i in argc { if !array_result_write(es, out, fresh, i, es.stack[ab + i]) { return v_undef(), false; } }
        if !array_result_length(es, out, fresh, argc) { return v_undef(), false; }
        return v_obj(out), true;
    }
    // prototype methods
    if is_nullish(this) { throw_type(es, "Array.prototype method called on null or undefined"); return v_undef(), false; }
    var o = this;
    if o.k != VK_OBJ {
        let obj, boxed = to_object(es, o);
        if !boxed { return v_undef(), false; }
        o = v_obj(obj);
    }
    let fast = o.k == VK_OBJ && es.objs[o.r].cls == OC_ARRAY && es.objs[o.r].extensible &&
        pv_r(es.objs[o.r].pv) == 0 && es.objs[o.r].proto == P_ARRAY && plain_array_prototypes(es) &&
        (es.objs[o.r].count == 0 && es.objs[o.r].seed_idx < 0 || !indexed_properties(es, o.r));
    match id {
        310 => {
            // At the array length limit, push must still set any ordinary
            // property beyond the last index before the length write fails.
            if fast && pv_k(es.objs[o.r].pv) != VK_BOOL && (es.objs[o.r].el_len as i64) + argc <= 4294967295 {
                for i in argc { el_push(es, o.r, es.stack[ab + i]); }
                return v_int(es.objs[o.r].el_len), true;
            }
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            if len + argc > 9007199254740991 { throw_type(es, "Invalid array-like length"); return v_undef(), false; }
            for i in argc {
                if !splice_write(es, o.r, len + i, es.stack[ab + i]) { return v_undef(), false; }
            }
            let grew = array_result_length(es, o.r, false, len + argc);
            return v_int(len + argc), grew;
        },
        311 => {
            if fast {
                let n: i64 = es.objs[o.r].el_len;
                if n == 0 { return v_undef(), true; }
                var v = el_get(es, o.r, n - 1);
                if v.k == VK_HOLE {
                    let x, ok = get_index(es, o, (n - 1) as f64);
                    v = x;
                }
                el_truncate(es, o.r, n - 1);
                return v, true;
            }
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            if len == 0 {
                let set_ok = array_result_length(es, o.r, false, 0);
                return v_undef(), set_ok;
            }
            let v, read = get_index(es, o, (len - 1) as f64);
            if !read || !splice_write(es, o.r, len - 1, v_hole()) { return v_undef(), false; }
            let shrank = array_result_length(es, o.r, false, len - 1);
            return v, shrank;
        },
        312 => {
            if fast {
                let n: i64 = es.objs[o.r].el_len;
                if n == 0 { return v_undef(), true; }
                if n - 1 > es.objs[o.r].el_cap {
                    let first = el_get(es, o.r, 0);
                    el_move_patches(es, o.r, n - 1, -1, false);
                    es.objs[o.r].el_len = (n - 1) as u32;
                    return if first.k == VK_HOLE { v_undef() } else { first }, true;
                }
                if el_compact(es, o.r) && !el_uniform(es, o.r) { el_reserve(es, o.r, n); }
                let s: i64 = es.objs[o.r].el_start;
                var v = val_unpack(es.els[s]);
                if v.k == VK_HOLE { v = v_undef(); }
                if !el_uniform(es, o.r) {
                    for i in 1..n { es.els[s + i - 1] = es.els[s + i]; }
                }
                el_truncate(es, o.r, n - 1);
                return v, true;
            }
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            if len == 0 {
                let set_ok = array_result_length(es, o.r, false, 0);
                return v_undef(), set_ok;
            }
            let first, got = get_index(es, o, 0.0);
            if !got { return v_undef(), false; }
            for i in 1..len {
                let value, read = splice_read(es, o.r, i);
                if !read || !splice_write(es, o.r, i - 1, value) { return v_undef(), false; }
            }
            if !splice_write(es, o.r, len - 1, v_hole()) { return v_undef(), false; }
            let shrank = array_result_length(es, o.r, false, len - 1);
            return first, shrank;
        },
        313 => {
            if fast {
                let n: i64 = es.objs[o.r].el_len;
                if n + argc > 4294967295 { throw_range(es, "Invalid array length"); return v_undef(), false; }
                if el_compact(es, o.r) {
                    el_move_patches(es, o.r, n + argc, argc, false);
                    es.objs[o.r].el_len = (n + argc) as u32;
                    for j in argc { el_set(es, o.r, j, es.stack[ab + j]); }
                    return v_int(n + argc), true;
                }
                el_reserve(es, o.r, n + argc);
                let s: i64 = es.objs[o.r].el_start;
                var i = n - 1;
                while i >= 0 { es.els[s + i + argc] = es.els[s + i]; i -= 1; }
                for j in argc { es.els[s + j] = val_pack(es.stack[ab + j]); }
                es.objs[o.r].el_len = (n + argc) as u32;
                return v_int(n + argc), true;
            }
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            if len + argc > 9007199254740991 { throw_type(es, "Invalid array-like length"); return v_undef(), false; }
            if argc > 0 {
                for j in len {
                    let i = len - j - 1;
                    let value, read = splice_read(es, o.r, i);
                    if !read || !splice_write(es, o.r, i + argc, value) { return v_undef(), false; }
                }
                for j in argc {
                    if !splice_write(es, o.r, j, es.stack[ab + j]) { return v_undef(), false; }
                }
            }
            let grew = array_result_length(es, o.r, false, len + argc);
            return v_int(len + argc), grew;
        },
        314 => {
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            var start: i64 = 0;
            var end = len;
            if a0.k != VK_UNDEF {
                let n, converted = to_number(es, a0);
                if !converted { return v_undef(), false; }
                start = rel_index(n, len);
            }
            if a1.k != VK_UNDEF {
                let n, converted = to_number(es, a1);
                if !converted { return v_undef(), false; }
                end = rel_index(n, len);
            }
            let cnt = max(0, end - start);
            let out, fresh, made = array_species_create(es, o, cnt);
            if !made { return v_undef(), false; }
            if fresh && fast && cnt > 0 && es.objs[o.r].el_len <= es.objs[o.r].el_cap && end <= es.objs[o.r].el_len &&
                !indexed_properties(es, o.r) && es.objs[o.r].proto == P_ARRAY && plain_array_prototypes(es) {
                el_reserve(es, out, cnt);
                let ds: i64 = es.objs[out].el_start;
                let ss: i64 = es.objs[o.r].el_start;
                es.els[ds..ds + cnt].copy_from(es.els[ss + start..ss + end]);
                es.objs[out].el_len = cnt as u32;
                return v_obj(out), true;
            }
            for i in cnt {
                let v, read = array_item(es, o.r, start + i);
                if !read || !array_result_write(es, out, fresh, i, v) { return v_undef(), false; }
            }
            if !array_result_length(es, out, fresh, cnt) { return v_undef(), false; }
            return v_obj(out), true;
        },
        315, 345 => {
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            let n0, ok1 = to_number(es, a0);
            if !ok1 { return v_undef(), false; }
            let start = rel_index(n0, len);
            var del: i64 = 0;
            if argc == 0 { del = 0; }
            else if argc == 1 { del = len - start; }
            else {
                let n1, ok2 = to_number(es, a1);
                if !ok2 { return v_undef(), false; }
                var d = to_integer_f(n1);
                if d < 0.0 { d = 0.0; }
                del = min(d, (len - start) as f64) as! i64;
            }
            let items = max(argc - 2, 0);
            if len - del + items > 9007199254740991 { throw_type(es, "Invalid array-like length"); return v_undef(), false; }
            if id == 345 && len - del + items > 4294967295 { throw_range(es, "Invalid array length"); return v_undef(), false; }
            var removed: i64 = -1;
            if id == 315 {
                let result, fresh, made = array_species_create(es, o, del);
                if !made { return v_undef(), false; }
                if !fast || !fresh || es.objs[o.r].el_len != len || !es.objs[o.r].extensible ||
                    es.objs[o.r].proto != P_ARRAY || indexed_properties(es, o.r) || !plain_array_prototypes(es) ||
                    pv_r(es.objs[o.r].pv) != 0 || pv_k(es.objs[o.r].pv) == VK_BOOL {
                    return splice_generic(es, o, len, start, del, items, ab, result, fresh);
                }
                removed = result;
            }
            if id == 345 {
                // Skipped properties must never be read. In particular a
                // deleted segment can span a huge array-like receiver.
                let out = array_new(es);
                for i in start {
                    let v, read = get_index(es, o, i as f64);
                    if !read { return v_undef(), false; }
                    el_push(es, out, v);
                }
                for j in items { el_push(es, out, es.stack[ab + 2 + j]); }
                for i in start + del..len {
                    let v, read = get_index(es, o, i as f64);
                    if !read { return v_undef(), false; }
                    el_push(es, out, v);
                }
                return v_obj(out), true;
            }
            let vb = es.sp;
            for i in len { push(es, el_get(es, o.r, i)); }
            for i in start..start + del { el_push(es, removed, es.stack[vb + i]); }
            es.objs[o.r].el_len = 0;
            for i in start { el_push(es, o.r, es.stack[vb + i]); }
            for j in items { el_push(es, o.r, es.stack[ab + 2 + j]); }
            for i in start + del..len { el_push(es, o.r, es.stack[vb + i]); }
            es.sp = vb;
            return v_obj(removed), true;
        },
        316 => {
            let out, fresh, made = array_species_create(es, o, 0);
            if !made { return v_undef(), false; }
            var next: i64 = 0;
            for i in argc + 1 {
                let item = if i == 0 { o } else { es.stack[ab + i - 1] };
                let spread, ok = is_concat_spreadable(es, item);
                if !ok { return v_undef(), false; }
                if spread {
                    let len, got = len_of(es, item);
                    if !got { return v_undef(), false; }
                    if next + len > 9007199254740991 { return v_undef(), throw_type(es, "Invalid array-like length"); }
                    for j in len {
                        let value, read = array_item(es, item.r, j);
                        if !read || !array_result_write(es, out, fresh, next + j, value) { return v_undef(), false; }
                    }
                    next += len;
                } else {
                    if next >= 9007199254740991 { return v_undef(), throw_type(es, "Invalid array-like length"); }
                    if !array_result_write(es, out, fresh, next, item) { return v_undef(), false; }
                    next += 1;
                }
            }
            if !array_result_length(es, out, fresh, next) { return v_undef(), false; }
            return v_obj(out), true;
        },
        317, 341, 347 => {
            if id == 341 {
                let j, ok = get(es, o, atom(es, "join"));
                if !ok { return v_undef(), false; }
                if !is_callable(es, j) { return native_object(es, 133, f, o, ab, 0, false, v_undef()); }
                if es.objs[j.r].cls != OC_NATIVE || es.objs[j.r].a != 317 { return call0(es, j, o); }
            }
            var sep = atom(es, ",");
            let jlen, jok = sequence_length(es, o, view);
            if !jok { return v_undef(), false; }
            if id == 317 && a0.k != VK_UNDEF {
                let s, ok = to_string(es, a0);
                if !ok { return v_undef(), false; }
                sep = s;
            }
            if JOIN_DEPTH > 100 { return v_str(A_EMPTY), true; }
            // cycle guard
            if o.k == VK_OBJ && es.host_obj_cache.contains((o.r as i64) + 9000000000000) { return v_str(A_EMPTY), true; }
            if o.k == VK_OBJ { es.host_obj_cache.insert((o.r as i64) + 9000000000000, 1); }
            JOIN_DEPTH += 1;
            let r, ok = join_array(es, o, sep, jlen, id == 347, a0, a1);
            JOIN_DEPTH -= 1;
            if o.k == VK_OBJ { es.host_obj_cache.remove((o.r as i64) + 9000000000000); }
            return r, ok;
        },
        318 => {
            let len, ok = sequence_length(es, o, view);
            if !ok { return v_undef(), false; }
            if fast {
                if el_compact(es, o.r) {
                    el_move_patches(es, o.r, len, 0, true);
                    return o, true;
                }
                el_reserve(es, o.r, len);
                let s = es.objs[o.r].el_start;
                var i = 0;
                var j = len - 1;
                while i < j { let t = es.els[s + i]; es.els[s + i] = es.els[s + j]; es.els[s + j] = t; i += 1; j -= 1; }
                return o, true;
            }
            var i: i64 = 0;
            var j = len - 1;
            while i < j {
                let x, got_x = array_item(es, o.r, i);
                if !got_x { return v_undef(), false; }
                let y, got_y = array_item(es, o.r, j);
                if !got_y { return v_undef(), false; }
                if x.k != VK_HOLE || y.k != VK_HOLE {
                    if !splice_write(es, o.r, i, y) || !splice_write(es, o.r, j, x) { return v_undef(), false; }
                }
                i += 1; j -= 1;
            }
            return o, true;
        },
        343 => {
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            if len > 4294967295 { throw_range(es, "Invalid array length"); return v_undef(), false; }
            let out = array_new(es);
            var i = len - 1;
            while i >= 0 {
                let v, read = get_index(es, o, i as f64);
                if !read { return v_undef(), false; }
                el_push(es, out, v);
                i -= 1;
            }
            return v_obj(out), true;
        },
        319, 320, 321 => {
            let len, ok = sequence_length(es, o, view);
            if !ok { return v_undef(), false; }
            if len == 0 { if id == 321 { return v_bool(false), true; } return v_int(-1), true; }
            if id == 320 {
                var i = len - 1;
                if argc > 1 {
                    let n, converted = to_number(es, a1);
                    if !converted { return v_undef(), false; }
                    let x = to_integer_f(n);
                    if x < -(len as f64) { return v_int(-1), true; }
                    if x < 0.0 { i = ((len as f64) + x) as! i64; }
                    else if x < (len as f64) { i = x as! i64; }
                }
                if view {
                    let sbase, slen, skind, ssize = typed_span(es, o.r);
                    i = min(i, slen - 1);
                    if a0.k == VK_NUM && skind != TK_I64 && skind != TK_U64 {
                        let target = a0.n;
                        if target != target { return v_int(-1), true; }
                        while i >= 0 {
                            if typed_read_num(es, sbase + i * ssize, skind) == target { return v_int(i), true; }
                            i -= 1;
                        }
                        return v_int(-1), true;
                    }
                }
                while i >= 0 {
                    if view {
                        if strict_eq(es, typed_get(es, o.r, i), a0) { return v_int(i), true; }
                    } else {
                        let v, read = array_item(es, o.r, i);
                        if !read { return v_undef(), false; }
                        if v.k != VK_HOLE && strict_eq(es, v, a0) { return v_int(i), true; }
                    }
                    i -= 1;
                }
                return v_int(-1), true;
            }
            var i: i64 = 0;
            if argc > 1 {
                let n, converted = to_number(es, a1);
                if !converted { return v_undef(), false; }
                i = rel_index(n, len);
            }
            if view && a0.k == VK_NUM {
                let sbase, slen, skind, ssize = typed_span(es, o.r);
                if skind != TK_I64 && skind != TK_U64 {
                    let bound = min(len, slen);
                    let target = a0.n;
                    if target != target {
                        if id == 319 { return v_int(-1), true; }
                        while i < bound {
                            let x = typed_read_num(es, sbase + i * ssize, skind);
                            if x != x { return v_bool(true), true; }
                            i += 1;
                        }
                        return v_bool(false), true;
                    }
                    while i < bound {
                        if typed_read_num(es, sbase + i * ssize, skind) == target {
                            if id == 321 { return v_bool(true), true; }
                            return v_int(i), true;
                        }
                        i += 1;
                    }
                    if id == 321 { return v_bool(false), true; }
                    return v_int(-1), true;
                }
            }
            // indexOf skips indices lost during conversion. includes
            // reads those positions as undefined.
            let stop = if view && id == 319 { min(len, typed_len(es, o.r)) } else { len };
            while i < stop {
                var v = v_undef();
                if view { v = typed_get(es, o.r, i); }
                else if id == 319 {
                    let elem, read = array_item(es, o.r, i);
                    if !read { return v_undef(), false; }
                    if elem.k == VK_HOLE { i += 1; continue; }
                    v = elem;
                } else {
                    let x, read = get_index(es, o, i as f64);
                    if !read { return v_undef(), false; }
                    v = x;
                }
                if id == 321 { if same_value_zero(es, v, a0) { return v_bool(true), true; } }
                else if strict_eq(es, v, a0) { return v_int(i), true; }
                i += 1;
            }
            if id == 321 { return v_bool(false), true; }
            return v_int(-1), true;
        },
        322, 323, 324, 325 => {
            let len, ok = sequence_length(es, o, view);
            if !ok { return v_undef(), false; }
            if !is_callable(es, a0) { throw_type(es, "predicate is not a function"); return v_undef(), false; }
            let rev = id == 324 || id == 325;
            let cb_plain_fn = a0.k == VK_OBJ && es.objs[a0.r].cls == OC_FUNC &&
                (es.tmpls[es.objs[a0.r].a].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0;
            for k in len {
                var i = k;
                if rev { i = len - 1 - k; }
                var v = v_undef();
                if view { v = typed_get(es, o.r, i); }
                else {
                    let gv, ok2 = get_index(es, o, i as f64);
                    if !ok2 { return v_undef(), false; }
                    v = gv;
                }
                var r = v_undef();
                var ok3 = true;
                if cb_plain_fn {
                    let base = es.sp;
                    push(es, a0); push(es, a1); push(es, v); push(es, v_int(i)); push(es, o);
                    if try_leaf(es, es.objs[a0.r].a, base + 2, 3) { r = pop(es); }
                    else { let rv, okc = call_at(es, base + 2, 3); r = rv; ok3 = okc; }
                } else {
                    let rv, okc = call3(es, a0, a1, v, v_int(i), o);
                    r = rv; ok3 = okc;
                }
                if !ok3 { return v_undef(), false; }
                if truthy(es, r) {
                    if id == 322 || id == 324 { return v, true; }
                    return v_int(i), true;
                }
            }
            if id == 322 || id == 324 { return v_undef(), true; }
            return v_int(-1), true;
        },
        326, 327, 328, 331, 332 => {
            // The typed map wrapper validates and takes the length before
            // allocating the result. A species constructor can then change
            // the source. Keep visiting the original indices in that case.
            let mapping = view && id == 327;
            let size, ok = sequence_length(es, o, view);
            if !ok { return v_undef(), false; }
            let len = if mapping { arg(es, ab, argc, 3).n as! i64 } else { size };
            if !is_callable(es, a0) {
                throw_not_fn(es, a0);
                return v_undef(), false;
            }
            var out: i64 = -1;
            var fresh = true;
            var kept: i64 = 0;
            if mapping {
                out = arg(es, ab, argc, 2).r;
                fresh = false;
            } else if id == 326 || id == 327 {
                let result, direct, made = array_species_create(es, o, if id == 327 { len } else { 0 });
                if !made { return v_undef(), false; }
                out = result;
                fresh = direct;
                if id == 327 && direct && len <= 10000000 {
                    el_reserve(es, out, len);
                    if es.objs[out].el_cap >= len { es.objs[out].el_len = len as u32; }
                }
            }
            let is_arr = o.k == VK_OBJ && has_elements(es, o.r);
            if id == 327 && fresh && is_arr && es.number_map_key != 0 && a0.k == VK_OBJ {
                let formatted, valid = map_numbers(es, o.r, a0.r, out, len);
                if !valid { return v_undef(), false; }
                if formatted { return v_obj(out), true; }
            }
            let cb_plain_fn = a0.k == VK_OBJ && es.objs[a0.r].cls == OC_FUNC &&
                (es.tmpls[es.objs[a0.r].a].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0;
            var leaf_fast = true;
            var i: i64 = 0;
            while i < len {
                if view && leaf_fast && cb_plain_fn {
                    let tier: i64 = es.tmpl_tier[es.objs[a0.r].a];
                    if tier >= HOT_CALLS && leaf_is_pure(es, tier - HOT_CALLS) {
                        let src_base, src_len, src_kind, src_size = typed_span(es, o.r);
                        if src_kind != TK_I64 && src_kind != TK_U64 && i < src_len {
                            let leaf_id = tier - HOT_CALLS;
                            if mapping && es.objs[out].cls == OC_HOST {
                                let dst_base, dst_len, dst_kind, dst_size = typed_span(es, out);
                                if dst_kind != TK_I64 && dst_kind != TK_U64 && i < dst_len {
                                    let bound = min(len, min(src_len, dst_len));
                                    let nl, nl_ok = prepare_num_leaf(es, leaf_id, a0.r, LEAF_ITEM_INDEX);
                                    if nl_ok {
                                        typed_map_num_leaf(es, src_base, dst_base, src_kind, dst_kind, src_size, dst_size, i, bound, nl);
                                        i = bound;
                                        if i >= len { break; }
                                        continue;
                                    }
                                    let base = es.sp;
                                    push(es, a0); push(es, a1); push(es, v_undef()); push(es, v_int(0)); push(es, o);
                                    var wrote_non_num = false;
                                    while i < bound {
                                        let x = typed_read_num(es, src_base + i * src_size, src_kind);
                                        es.stack[base] = a0;
                                        es.stack[base + 2] = v_num(x);
                                        es.stack[base + 3] = v_int(i);
                                        es.sp = base + 5;
                                        if !run_leaf(es, leaf_id, base + 2, 3) { leaf_fast = false; break; }
                                        let r = es.stack[base];
                                        if r.k != VK_NUM {
                                            es.sp = base;
                                            leaf_fast = false;
                                            if !set_index(es, v_obj(out), i as f64, r) { return v_undef(), false; }
                                            i += 1;
                                            wrote_non_num = true;
                                            break;
                                        }
                                        typed_write_num(es, dst_base + i * dst_size, dst_kind, r.n);
                                        i += 1;
                                    }
                                    if !wrote_non_num { es.sp = base; }
                                    if i >= len { break; }
                                    if wrote_non_num { continue; }
                                }
                            } else if id == 326 && fresh {
                                let bound = min(len, src_len);
                                let nl, nl_ok = prepare_num_leaf(es, leaf_id, a0.r, LEAF_ITEM_INDEX);
                                if nl_ok {
                                    // If the filter wrapper passed view and buffer prototypes and all
                                    // elements are in bounds, collect directly into a packed buffer so
                                    // standard species needs neither an intermediate JS array nor a copy.
                                    let view_proto = arg(es, ab, argc, 2);
                                    let buf_proto = arg(es, ab, argc, 3);
                                    if bound == len && argc >= 4 && view_proto.k == VK_OBJ && buf_proto.k == VK_OBJ &&
                                        es.objs[out].el_len <= es.objs[out].el_cap && kept <= (es.objs[out].el_len as i64) {
                                        let init_start: i64 = es.objs[out].el_start;
                                        var init_ok = true;
                                        for k0 in kept { if es.els[init_start + k0] >= PV_TAG { init_ok = false; break; } }
                                        if init_ok {
                                            let buf_start = es.bytes.len;
                                            var buf_cap = min(len, max(kept + 64, 1024));
                                            bytes_grow_zero(es, buf_cap * src_size);
                                            if kept > 0 { let _ = typed_write_els_checked(es, buf_start, src_kind, init_start, kept); }
                                            if init_start + (es.objs[out].el_cap as i64) == els_len(es) {
                                                if es.jit_live_els >= 0 { es.jit_live_els = init_start; }
                                                else { es.els.resize(init_start); }
                                                es.objs[out].el_len = 0;
                                                es.objs[out].el_cap = 0;
                                            }
                                            while i < bound {
                                                if kept >= buf_cap {
                                                    buf_cap = min(len, max(buf_cap * 2, kept + 64));
                                                    bytes_grow_zero(es, buf_start + buf_cap * src_size - es.bytes.len);
                                                }
                                                let chunk_end = min(bound, i + (buf_cap - kept));
                                                kept = typed_filter_chunk(es, src_base, buf_start, src_kind, src_size, i, chunk_end, kept, nl);
                                                i = chunk_end;
                                            }
                                            let final_bytes = kept * src_size;
                                            es.bytes.resize(buf_start + final_bytes);
                                            let buf = obj_new(es, buf_proto.r, OC_BUFFER);
                                            es.objs[buf].a = buf_start;
                                            es.objs[buf].b = final_bytes;
                                            return v_obj(typed_new(es, src_kind, buf, 0, kept, view_proto.r)), true;
                                        }
                                    }
                                    if es.objs[out].el_cap < min(bound, 1024) {
                                        es.objs[out].el_len = kept as u32;
                                        el_reserve(es, out, min(bound, 1024));
                                    }
                                    var out_start: i64 = es.objs[out].el_start;
                                    var out_cap: i64 = es.objs[out].el_cap;
                                    while i < bound {
                                        let x = typed_read_num(es, src_base + i * src_size, src_kind);
                                        if eval_num_leaf_bool(nl, x, i as f64, 0.0) {
                                            if kept >= out_cap {
                                                es.objs[out].el_len = kept as u32;
                                                el_reserve(es, out, min(len, max(kept * 2, 64)));
                                                out_start = es.objs[out].el_start;
                                                out_cap = es.objs[out].el_cap;
                                            }
                                            es.els[out_start + kept] = val_pack_num(x);
                                            kept += 1;
                                        }
                                        i += 1;
                                    }
                                    es.objs[out].el_len = kept as u32;
                                    if i >= len { break; }
                                    continue;
                                }
                                if es.objs[out].el_cap < min(bound, 1024) {
                                    es.objs[out].el_len = kept as u32;
                                    el_reserve(es, out, min(bound, 1024));
                                }
                                var out_start: i64 = es.objs[out].el_start;
                                var out_cap: i64 = es.objs[out].el_cap;
                                let base = es.sp;
                                push(es, a0); push(es, a1); push(es, v_undef()); push(es, v_int(0)); push(es, o);
                                while i < bound {
                                    let x = typed_read_num(es, src_base + i * src_size, src_kind);
                                    es.stack[base] = a0;
                                    es.stack[base + 2] = v_num(x);
                                    es.stack[base + 3] = v_int(i);
                                    es.sp = base + 5;
                                    if !run_leaf(es, leaf_id, base + 2, 3) { leaf_fast = false; break; }
                                    if truthy(es, es.stack[base]) {
                                        if kept >= out_cap {
                                            es.objs[out].el_len = kept as u32;
                                            el_reserve(es, out, min(len, max(kept * 2, 64)));
                                            out_start = es.objs[out].el_start;
                                            out_cap = es.objs[out].el_cap;
                                        }
                                        es.els[out_start + kept] = val_pack_num(x);
                                        kept += 1;
                                    }
                                    i += 1;
                                }
                                es.sp = base;
                                es.objs[out].el_len = kept as u32;
                                if i >= len { break; }
                            } else if id == 331 || id == 332 {
                                let bound = min(len, src_len);
                                let nl, nl_ok = prepare_num_leaf(es, leaf_id, a0.r, LEAF_ITEM_INDEX);
                                if nl_ok {
                                    while i < bound {
                                        let x = typed_read_num(es, src_base + i * src_size, src_kind);
                                        let tr = eval_num_leaf_bool(nl, x, i as f64, 0.0);
                                        if id == 331 && tr { return v_bool(true), true; }
                                        if id == 332 && !tr { return v_bool(false), true; }
                                        i += 1;
                                    }
                                    if i >= len { break; }
                                    continue;
                                }
                                let base = es.sp;
                                push(es, a0); push(es, a1); push(es, v_undef()); push(es, v_int(0)); push(es, o);
                                while i < bound {
                                    let x = typed_read_num(es, src_base + i * src_size, src_kind);
                                    es.stack[base] = a0;
                                    es.stack[base + 2] = v_num(x);
                                    es.stack[base + 3] = v_int(i);
                                    es.sp = base + 5;
                                    if !run_leaf(es, leaf_id, base + 2, 3) { leaf_fast = false; break; }
                                    let tr = truthy(es, es.stack[base]);
                                    if id == 331 && tr { es.sp = base; return v_bool(true), true; }
                                    if id == 332 && !tr { es.sp = base; return v_bool(false), true; }
                                    i += 1;
                                }
                                es.sp = base;
                                if i >= len { break; }
                            }
                        }
                    }
                }
                var v = v_undef();
                if is_arr {
                    v = el_get(es, o.r, i);
                    if v.k == VK_HOLE && es.objs[o.r].count == 0 && es.objs[o.r].seed_idx < 0 &&
                        es.objs[o.r].proto == P_ARRAY && plain_array_prototypes(es) { i += 1; continue; }
                }
                if view { v = typed_get(es, o.r, i); }
                else if !is_arr || v.k == VK_HOLE {
                    if o.k == VK_OBJ {
                        let gv, read = splice_read(es, o.r, i);
                        if !read { return v_undef(), false; }
                        if gv.k == VK_HOLE { i += 1; continue; }
                        v = gv;
                    } else {
                        let gv, read = get_index(es, o, i as f64);
                        if !read { return v_undef(), false; }
                        v = gv;
                    }
                }
                var r = v_undef();
                var ok3 = true;
                if cb_plain_fn {
                    let base = es.sp;
                    push(es, a0); push(es, a1); push(es, v); push(es, v_int(i)); push(es, o);
                    if try_leaf(es, es.objs[a0.r].a, base + 2, 3) {
                        r = pop(es);
                    } else {
                        let rv, okc = call_at(es, base + 2, 3);
                        r = rv; ok3 = okc;
                    }
                } else {
                    let rv, okc = call3(es, a0, a1, v, v_int(i), o);
                    r = rv; ok3 = okc;
                }
                if !ok3 { return v_undef(), false; }
                if id == 326 {
                    if truthy(es, r) {
                        if !array_result_write(es, out, fresh, kept, v) { return v_undef(), false; }
                        kept += 1;
                    }
                }
                else if id == 327 {
                    if mapping {
                        if r.k == VK_NUM && es.objs[out].cls == OC_HOST && es.objs[out].a != TK_I64 && es.objs[out].a != TK_U64 {
                            typed_put(es, out, i, r.n);
                        } else if !set_index(es, v_obj(out), i as f64, r) { return v_undef(), false; }
                    } else if !fresh {
                        if !array_result_write(es, out, false, i, r) { return v_undef(), false; }
                    } else if es.objs[out].el_cap >= len {
                        es.els[(es.objs[out].el_start as i64) + i] = val_pack(r);
                    } else {
                        el_set(es, out, i, r);
                    }
                }
                else if id == 331 { if truthy(es, r) { return v_bool(true), true; } }
                else if id == 332 { if !truthy(es, r) { return v_bool(false), true; } }
                i += 1;
            }
            if id == 327 && fresh && es.objs[out].el_len < len { set_length(es, out, v_int(len)); }
            if id == 326 || id == 327 { return v_obj(out), true; }
            if id == 331 { return v_bool(false), true; }
            if id == 332 { return v_bool(true), true; }
            return v_undef(), true;
        },
        329, 330 => {
            let len, ok = sequence_length(es, o, view);
            if !ok { return v_undef(), false; }
            if !is_callable(es, a0) { throw_type(es, "reducer is not a function"); return v_undef(), false; }
            let rev = id == 330;
            var k: i64 = 0;
            var acc = v_undef();
            var have = argc > 1;
            if have { acc = a1; }
            let cb_plain_fn = a0.k == VK_OBJ && es.objs[a0.r].cls == OC_FUNC &&
                (es.tmpls[es.objs[a0.r].a].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0;
            var leaf_fast = true;
            while k < len {
                if view && have && leaf_fast && cb_plain_fn {
                    let tier: i64 = es.tmpl_tier[es.objs[a0.r].a];
                    if tier >= HOT_CALLS && leaf_is_pure(es, tier - HOT_CALLS) {
                        let src_base, src_len, src_kind, src_size = typed_span(es, o.r);
                        if src_kind != TK_I64 && src_kind != TK_U64 {
                            let bound = if !rev { min(len, src_len) } else if src_len >= len { len } else { 0 };
                            if k < bound {
                                let leaf_id = tier - HOT_CALLS;
                                if acc.k == VK_NUM {
                                    let nl, nl_ok = prepare_num_leaf(es, leaf_id, a0.r, LEAF_ACC_ITEM_INDEX);
                                    if nl_ok && !num_leaf_is_bool(nl) {
                                        acc = v_num(typed_reduce_num_leaf(es, src_base, src_kind, src_size, len, rev, k, bound, acc.n, nl));
                                        k = bound;
                                        if k >= len { break; }
                                        continue;
                                    }
                                }
                                let base = es.sp;
                                push(es, a0); push(es, v_undef()); push(es, acc); push(es, v_undef()); push(es, v_int(0)); push(es, o);
                                while k < bound {
                                    let idx = if rev { len - 1 - k } else { k };
                                    let x = typed_read_num(es, src_base + idx * src_size, src_kind);
                                    es.stack[base] = a0;
                                    es.stack[base + 2] = acc;
                                    es.stack[base + 3] = v_num(x);
                                    es.stack[base + 4] = v_int(idx);
                                    es.sp = base + 6;
                                    if !run_leaf(es, leaf_id, base + 2, 4) { leaf_fast = false; break; }
                                    acc = es.stack[base];
                                    k += 1;
                                }
                                es.sp = base;
                                if k >= len { break; }
                            }
                        }
                    }
                }
                var i = k;
                if rev { i = len - 1 - k; }
                k += 1;
                var v = v_undef();
                if view { v = typed_get(es, o.r, i); }
                else {
                    // Callbacks can add or remove inherited properties at
                    // any time. A hole in the dense storage can be present.
                    let elem, read = array_item(es, o.r, i);
                    if !read { return v_undef(), false; }
                    if elem.k == VK_HOLE { continue; }
                    v = elem;
                }
                if !have { acc = v; have = true; continue; }
                let base = es.sp;
                push(es, a0); push(es, v_undef()); push(es, acc); push(es, v); push(es, v_int(i)); push(es, o);
                if cb_plain_fn && try_leaf(es, es.objs[a0.r].a, base + 2, 4) {
                    acc = pop(es);
                } else {
                    let r, ok3 = call_at(es, base + 2, 4);
                    if !ok3 { return v_undef(), false; }
                    acc = r;
                }
            }
            if !have { throw_type(es, "Reduce of empty array with no initial value"); return v_undef(), false; }
            return acc, true;
        },
        333, 344 => {
            if a0.k != VK_UNDEF && !is_callable(es, a0) { throw_type(es, "The comparison function must be either a function or undefined"); return v_undef(), false; }
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            if id == 344 && len > 4294967295 { throw_range(es, "Invalid array length"); return v_undef(), false; }
            let vb = es.sp;
            // Sort reads only present properties. Its copying variant
            // reads through holes and always creates a dense result.
            for i in len {
                if fast {
                    let elem = el_get(es, o.r, i);
                    if elem.k != VK_HOLE { push(es, elem); }
                    else if id == 344 { push(es, v_undef()); }
                } else if id == 344 {
                    let elem, read = get_index(es, o, i as f64);
                    if !read { es.sp = vb; return v_undef(), false; }
                    push(es, elem);
                } else {
                    let elem, read = array_item(es, o.r, i);
                    if !read { es.sp = vb; return v_undef(), false; }
                    if elem.k != VK_HOLE { push(es, elem); }
                }
            }
            let n = es.sp - vb;
            let tb = es.sp;
            for i in n { push(es, es.stack[vb + i]); }
            let sorted, valid = sort_strings(es, a0, vb, tb, n);
            if !valid || (!sorted && !merge_sort(es, vb, tb, 0, n, a0)) { es.sp = vb; return v_undef(), false; }
            if id == 344 {
                let out = array_new(es);
                el_reserve(es, out, n);
                for i in n { el_push(es, out, es.stack[vb + i]); }
                es.sp = vb;
                return v_obj(out), true;
            }
            // User comparators can change the receiver and its prototypes.
            // Perform observable writes and delete the remaining indices.
            for i in n {
                if !splice_write(es, o.r, i, es.stack[vb + i]) { es.sp = vb; return v_undef(), false; }
            }
            for i in n..len {
                if !splice_write(es, o.r, i, v_hole()) { es.sp = vb; return v_undef(), false; }
            }
            es.sp = vb;
            return o, true;
        },
        334, 335 => {
            let len, got = len_of(es, o);
            if !got { return v_undef(), false; }
            var depth = 1.0;
            if id == 334 && a0.k != VK_UNDEF {
                let n, ok = to_number(es, a0);
                if !ok { return v_undef(), false; }
                depth = to_integer_f(n);
            }
            if id == 335 && !is_callable(es, a0) { return v_undef(), throw_type(es, "flatMap mapper function is not callable"); }
            let out, fresh, made = array_species_create(es, o, 0);
            if !made { return v_undef(), false; }
            let _count, flattened = flatten_into(es, out, fresh, 0, o, len, depth, if id == 335 { a0 } else { v_undef() }, a1);
            if !flattened { return v_undef(), false; }
            return v_obj(out), true;
        },
        336 => {
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            var start: i64 = 0;
            var end = len;
            if argc > 1 { let n, ok2 = to_number(es, a1); if !ok2 { return v_undef(), false; } start = rel_index(n, len); }
            if argc > 2 && arg(es, ab, argc, 2).k != VK_UNDEF { let n, ok2 = to_number(es, arg(es, ab, argc, 2)); if !ok2 { return v_undef(), false; } end = rel_index(n, len); }
            if fast && len >= EL_REPEAT_MIN && start == 0 && end == len && es.objs[o.r].el_len == len &&
                es.objs[o.r].extensible && pv_k(es.objs[o.r].pv) != VK_BOOL {
                el_repeat(es, o.r, len, a0);
                return o, true;
            }
            if fast && start < end && es.objs[o.r].el_len == len && es.objs[o.r].el_len <= es.objs[o.r].el_cap &&
                pv_k(es.objs[o.r].pv) != VK_BOOL {
                let s: i64 = es.objs[o.r].el_start;
                let pv = val_pack(a0);
                for i in start..end { es.els[s + i] = pv; }
                return o, true;
            }
            for i in start..end { if !splice_write(es, o.r, i, a0) { return v_undef(), false; } }
            return o, true;
        },
        337, 338, 339 => {
            let ob, ok = to_object(es, o);
            if !ok { return v_undef(), false; }
            let it = obj_new(es, js_intrinsic(es, P_ARRAY_ITER), OC_ITER);
            es.objs[it].a = ITK_ARRAY_VALUES;
            if id == 337 { es.objs[it].a = ITK_ARRAY_KEYS; }
            if id == 339 { es.objs[it].a = ITK_ARRAY_ENTRIES; }
            es.objs[it].b = ob;
            es.objs[it].c = 0;
            return v_obj(it), true;
        },
        340 => {
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            let n, ok2 = to_number(es, a0);
            if !ok2 { return v_undef(), false; }
            var i = to_integer_f(n);
            if i < 0.0 { i = i + (len as f64); }
            if i < 0.0 || i >= (len as f64) { return v_undef(), true; }
            return get_index(es, o, i);
        },
        342 => {
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            let n0, ok0 = to_number(es, a0);
            if !ok0 { return v_undef(), false; }
            let target = rel_index(n0, len);
            let n1, ok1 = to_number(es, a1);
            if !ok1 { return v_undef(), false; }
            let start = rel_index(n1, len);
            var end = len;
            let a2 = arg(es, ab, argc, 2);
            if a2.k != VK_UNDEF {
                let n2, ok2 = to_number(es, a2);
                if !ok2 { return v_undef(), false; }
                end = rel_index(n2, len);
            }
            let count = min(max(end - start, 0), len - target);
            let backward = start < target && target < start + count;
            for step in count {
                let i = if backward { count - step - 1 } else { step };
                let elem, read = array_item(es, o.r, start + i);
                if !read || !splice_write(es, o.r, target + i, elem) { return v_undef(), false; }
            }
            return o, true;
        },
        346 => {
            let len, ok = len_of(es, o);
            if !ok { return v_undef(), false; }
            let n, ok2 = to_number(es, a0);
            if !ok2 { return v_undef(), false; }
            var i = to_integer_f(n);
            if i < 0.0 { i = i + (len as f64); }
            if len > 4294967295 || i < 0.0 || i >= (len as f64) { throw_range(es, "Invalid index"); return v_undef(), false; }
            let out = array_new(es);
            for j in len {
                if j == (i as! i64) { el_push(es, out, a1); }
                else { let v, okv = get_index(es, o, j as f64); if !okv { return v_undef(), false; } el_push(es, out, v); }
            }
            return v_obj(out), true;
        },
        _ => { return v_undef(), true; },
    }
}
