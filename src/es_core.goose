// ECMAScript runtime core: values, UTF-16 strings, atoms, objects and
// properties. Everything lives in flat arenas inside one `Es` root struct
// and is addressed by integer IDs.
import std;
import os;
import dictionary;
import binary;
import math;
import es_math;

// Value kinds.
const VK_UNDEF: i32 = 0;
const VK_NULL: i32 = 1;
const VK_BOOL: i32 = 2;
const VK_NUM: i32 = 3;
const VK_STR: i32 = 4;
const VK_SYM: i32 = 5;
const VK_OBJ: i32 = 6;
const VK_HOLE: i32 = 7;   // array hole / missing
const VK_RETSIG: i32 = 50;  // generator return() completion unwinding as es.exc
const VK_TDZ: i32 = 8;    // uninitialized lexical binding
const VK_BIG: i32 = 9;
const VK_SEED: i32 = 10;   // deferred seed object ref (only inside es.env_vals)

// A 16-byte value holds a tag, a checked arena index and a full JS Number.
// The VM keeps logical lengths and arithmetic on offsets in i64.
struct Val { k: i32 = 0, r: i32 = 0, n: f64 = 0.0 }
struct JsonSource { value: u64, start: i32, end: i32 }

fn v_undef() -> Val { return Val { k: VK_UNDEF, r: 0, n: 0.0 }; }
fn v_null() -> Val { return Val { k: VK_NULL, r: 0, n: 0.0 }; }
fn v_bool(b: bool) -> Val { if b { return Val { k: VK_BOOL, r: 1, n: 0.0 }; } return Val { k: VK_BOOL, r: 0, n: 0.0 }; }
fn v_num(n: f64) -> Val { return Val { k: VK_NUM, r: 0, n: n }; }
fn v_int(n: i64) -> Val { return Val { k: VK_NUM, r: 0, n: n as f64 }; }
fn v_str(id: i64) -> Val { return Val { k: VK_STR, r: id as i32, n: 0.0 }; }
fn v_sym(id: i64) -> Val { return Val { k: VK_SYM, r: id as i32, n: 0.0 }; }
fn v_obj(id: i64) -> Val { return Val { k: VK_OBJ, r: id as i32, n: 0.0 }; }
fn v_hole() -> Val { return Val { k: VK_HOLE, r: 0, n: 0.0 }; }
fn v_tdz() -> Val { return Val { k: VK_TDZ, r: 0, n: 0.0 }; }
fn is_obj(v: Val) -> bool { return v.k == VK_OBJ; }
fn is_nullish(v: Val) -> bool { return v.k == VK_UNDEF || v.k == VK_NULL; }

// Packed 8-byte NaN-boxed representation for VM storage arenas (Prop.v,
// Obj.pv, es.els, es.env_vals, es.consts, MapEnt). Any finite double,
// +/-0.0, +/-Inf, or canonical quiet NaN (0x7FF8000000000000) is < PV_TAG.
// All non-number kinds pack into negative quiet NaNs:
//   PV_TAG | ((k & 0xFFFF) << 32) | (r as u32).
const PV_TAG: u64 = 0xFFF8000000000000;
const PV_UNDEF: u64 = 0xFFF8000000000000;
const PV_NULL: u64 = 0xFFF8000100000000;
const PV_FALSE: u64 = 0xFFF8000200000000;
const PV_TRUE: u64 = 0xFFF8000200000001;
const PV_HOLE: u64 = 0xFFF8000700000000;
const PV_TDZ: u64 = 0xFFF8000800000000;
const PV_NAN: u64 = 0x7FF8000000000000;

fn val_pack_num(n: f64) -> u64 {
    if n != n { return PV_NAN; }
    return binary::bits_of_f64(n);
}
fn pv_tag(k: i32, r: i32) -> u64 {
    return PV_TAG | (((k as! u64) & 0xFFFF) << 32) | ((r as! u32) as u64);
}
fn val_pack(v: Val) -> u64 {
    if v.k == VK_NUM { return val_pack_num(v.n); }
    return pv_tag(v.k, v.r);
}
fn val_unpack(u: u64) -> Val {
    if u < PV_TAG { return Val { k: VK_NUM, r: 0, n: binary::f64_of_bits(u) }; }
    return Val { k: ((u >> 32) & 0xFFFF) as! i32, r: (u as! u32) as! i32, n: 0.0 };
}
fn pv_k(u: u64) -> i32 {
    if u < PV_TAG { return VK_NUM; }
    return ((u >> 32) & 0xFFFF) as! i32;
}
fn pv_r(u: u64) -> i32 { return (u as! u32) as! i32; }
fn pv_num(u: u64) -> f64 {
    if u < PV_TAG { return binary::f64_of_bits(u); }
    return 0.0;
}
// OC_FUNC packs (world: bits 0..30, materialized: bit 31, pending_name: i32 in bits 32..63) in Obj.pv.
fn fn_pv(world: i64, mat: bool, pending: i64) -> u64 {
    let lo = ((world as! u64) & 0x7FFFFFFF) | (if mat { 0x80000000 } else { 0 });
    let hi = ((pending as! i32) as! u32) as u64;
    return lo | (hi << 32);
}
fn fn_world(pv: u64) -> i64 { return (pv & 0x7FFFFFFF) as! i64; }
fn fn_mat(pv: u64) -> bool { return (pv & 0x80000000) != 0; }
fn fn_pending(pv: u64) -> i64 { return (((pv >> 32) as! u32) as! i32) as i64; }

// Object classes.
const OC_PLAIN: i64 = 0;
const OC_ARRAY: i64 = 1;
// Only for the prelude's private dense arrays of live DOM records.
// Ordinary arrays never carry this value in their c field.
const WEAK_RECORDS: i64 = -2;
const OC_FUNC: i64 = 2;      // a = template, b = env, c = home object, d = fields/class info
const OC_NATIVE: i64 = 3;    // a = native id, b/c/d = data
const OC_BOUND: i64 = 4;     // a = target, elements = [this, ...args]
const OC_ERROR: i64 = 5;    // pv = captured stack, a = 1 after successful stack deletion
const OC_BOOLEAN: i64 = 6;   // prim in pv
const OC_NUMBER: i64 = 7;
const OC_STRING: i64 = 8;
const OC_SYMBOL: i64 = 9;
const OC_MAP: i64 = 10;      // a = map table id
const OC_SET: i64 = 11;
const OC_REGEXP: i64 = 12;   // a = source str, b = flags bits, c = compiled program id
const OC_DATE: i64 = 13;     // pv number
const OC_PROMISE: i64 = 14;  // a = promise record
const OC_ARGUMENTS: i64 = 15;
const OC_GENERATOR: i64 = 16; // a = suspended frame record
const OC_ITER: i64 = 17;     // built-in iterator: a = kind, b = target, c = index
const OC_HOST: i64 = 18;     // a typed array, see es_typed
const OC_WEAKMAP: i64 = 19;
const OC_WEAKSET: i64 = 20;
const OC_PROXY: i64 = 21;
const OC_WEAKREF: i64 = 23; // pv holds a weak target, cleared before slot reuse
const OC_FINALIZATION: i64 = 24; // pv = callback, elements = triples of target, holdings and token
const OC_WASM_OBJ: i64 = 25;     // exported WebAssembly GC struct/array object
const OC_RAW_JSON: i64 = 26;    // pv = validated primitive JSON text
const OC_BUFFER: i64 = 22;   // a = start in es.bytes, b = length

struct Obj {
    proto: i32 = -1,
    cls: i8 = 0,
    extensible: bool = true,
    immutable_proto: bool = false,
    callable: bool = false,
    ctor: bool = false,
    indexed: bool = false, // named properties have entries in pmap
    first: i32 = -1,
    last: i32 = -1,
    count: i32 = 0,
    el_start: u32 = 0,
    shape: i32 = -1, // shared index of a contiguous set of built-in properties
    el_len: u32 = 0,
    el_cap: u32 = 0,
    seed_idx: i32 = -1,
    owner_realm: i32 = -1,     // seed owner or creation realm of an IDL callback object
    a: i64 = -1,
    b: i64 = -1,
    c: i64 = -1,
    d: i64 = -1,
    pv: u64 = PV_UNDEF,
}

// A bytecode site can see the same object or many consecutive records.
// An offset is only a hint. The live property key and flags decide each hit.
struct FieldCache { object: i32 = -1, prop: i32 = -1, offset: i32 = -1 }
const FIELD_SITES: i64 = 1024;
struct ProtoCache { ver: i32 = -1, proto: i32 = -1, holder: i32 = -1, key: i32 = -1, prop: i32 = -1 }
const PROTO_SITES: i64 = 512;
struct GlobalCache { ver: i32 = -1, world: i32 = -1, obj: i32 = -1, key: i32 = -1, kind: i32 = 0, idx: i32 = -1 }
const GLOBAL_SITES: i64 = 512;
struct PMapSlot { key: u64 = 0, prop: i32 = -1 }

// Property flags.
const PF_ENUM: i64 = 1;
const PF_WRITE: i64 = 2;
const PF_CONF: i64 = 4;
const PF_ACCESSOR: i64 = 8;
const PF_DELETED: i64 = 16;
const PF_DEFAULT: i64 = 7;
const PF_HIDDEN: i64 = 6; // writable + configurable, not enumerable

// Keep the common data-property record to 17 bytes. Only accessors
// need a getter/setter pair, owned by a single property and reused on
// redefinition. Accessor properties store their pair index in the packed
// payload (with kind VK_UNDEF); slot zero is the empty pair.
struct Accessor { getter: i32 = -1, setter: i32 = -1 }
struct Prop {
    key: i32,
    v: u64,
    flags: u8 = 7,
    next: i32 = -1,
}
fn prop_access(p: Prop) -> i64 {
    if (p.flags & PF_ACCESSOR) != 0 { return pv_r(p.v); }
    return 0;
}

struct Str {
    start: i64,
    len: i64,
    hash: u32 = 0,
    atom: i32 = -1,     // interned twin, -1 unknown
    chain: i32 = -1,    // next atom with the same hash bucket
    hashed: bool = false,
    managed: bool = false, // can be collected, including traced atoms
}
// Units from lo0 to hi0 that a string being added to grows into; lo..hi are taken.
struct Room { lo0: i32, lo: i32, hi: i32, hi0: i32 }

// A private name is a fresh, unobservable key on every class evaluation.
// Its private kind is 1 for a field, 2 for a method or accessor.
struct Sym { desc: i64 = -1, registered: bool = false, private_kind: u8 = 0 }
fn private_key(es: const Es&, k: i64) -> bool {
    return k < 0 && es.syms[key_sym_id(k)].private_kind != 0;
}

// parent <= -2 encodes a global lexical binding index (-2 - parent) in es.env_gkeys.
struct Env { parent: i32, start: i32, len: i32 }

// Bytecode offsets relative to the function, never pointers into an arena.
struct Reduction {
    top: i64, limit: i64, acc: i64, left: i64, right: i64, exit: i64,
    term_op: i64, acc_op: i64, warmup: i64 = 8,
}

// Runtime-only lazily lowered plans for generalized conditional/record reductions.
// Rebuilt on demand and cleared on GC / script compaction (not serialized in snapshots).
struct CondPred {
    kind: i8 = 0,          // 0=none, 1=truthy(prop), 2=falsy(prop), 3=seq, 4=sne, 5=num_cmp
    cmp_op: i8 = 0,        // OP_LT..OP_GE when kind==5
    key: i32 = -1,         // own property atom
    val_u: u64 = 0,        // constant comparison value (or local slot when val_is_local)
    val_is_local: bool = false,
}
struct CondExpr {
    op: i8 = 0,            // 0=none, OP_ADD..OP_DIV
    term_op: i8 = 0,       // 0=single term, OP_ADD..OP_DIV
    k1: i32 = -1,          // >=0: prop atom, -1: const c1, -2: loop index i, <= -4: local (-4 - k)
    k2: i32 = -1,
    c1: f64 = 0.0,
    c2: f64 = 0.0,
}
struct CondPlan {
    state: i8 = 0,         // 0=unparsed, 1=valid, -1=rejected
    combine: i8 = 0,       // 0=unconditional, 1=p1, 2=p1 && p2, 3=p1 || p2
    arr_slot: i32 = -1,
    idx_slot: i32 = -1,
    acc_slot: i32 = -1,
    elem_slot: i32 = -1,
    p1: CondPred = CondPred {},
    p2: CondPred = CondPred {},
    then_e: CondExpr = CondExpr {},
    else_e: CondExpr = CondExpr {},
}

struct Operand { arg: i32 = -1, constant: i32 = -1, key: i32 = -1, site: i32 = 0 }
struct Leaf {
    a: Operand = Operand {}, b: Operand = Operand {}, c: Operand = Operand {}, d: Operand = Operand {},
    first: i32 = 0, second: i32 = 0, combine: i32 = 0, store: bool = false, choose: bool = false,
    right_assoc: bool = false,
    chain_op: i16 = 0, next_leaf: i16 = -1,
}
const HOT_CALLS: i64 = 16;

// Function templates: compiled code for one function.
// Profiling tier state lives in Es.tmpl_tier so pre-fork templates stay read-only.
struct Tmpl {
    code_start: i32 = 0,
    code_len: i32 = 0,
    nslots: i32 = 0,      // env size
    name: i32 = -1,       // atom
    src_start: i32 = 0,
    src_end: i32 = 0,
    world: i32 = 0,       // whose globals it sees, see Es.realms
    nparams: i32 = 0,     // declared length
    flags: u16 = 0,
    param_start: i16 = -1, // consecutive argument slots bound at frame entry
    this_slot: i16 = -1,
    args_slot: i32 = -1,
    newtarget_slot: i16 = -1,
    func_slot: i16 = -1,
    self_slot: i16 = -1,   // self binding for named function expressions
    home_slot: i16 = -1,
}
const TF_ARROW: i64 = 1;
const TF_ASYNC: i64 = 2;
const TF_GEN: i64 = 4;
const TF_STRICT: i64 = 8;
const TF_CTOR: i64 = 16;      // class constructor
const TF_DERIVED: i64 = 32;   // derived class constructor
const TF_METHOD: i64 = 64;    // method (not constructible)
const TF_SIMPLE_PARAMS: i64 = 128;
const TF_HAS_FIELDS: i64 = 256;
const TF_GETTER: i64 = 1024;
const TF_SETTER: i64 = 2048;
const TF_CLOSED: i64 = 512;   // makes no closures: nothing outlives its environments

struct Source { start: i64, len: i64, name: i64 }

// Map/Set storage.
struct MapEnt { key: u64, v: u64, tab: i32 = -1, next: i32 = -1, chain: i32 = -1, live: bool = true }
struct WeakEdge { value: u64, next: i64 }
struct MapTab { first: i32 = -1, last: i32 = -1, size: i32 = 0 }

// Promise records.
struct PromiseRec { state: i64 = 0, value: Val = Val {}, first: i64 = -1, last: i64 = -1, handled: bool = false, realm: i32 = 0 }
// Keep a bounded history for debuggers. A job retains a sequence number,
// never a closure, lexical environment or whole chain of parent traces.
struct AsyncTrace { id: i32, parent: i32, realm: i64, kind: i64, text: i64 }
struct Reaction { kind: i32, trace: i32 = 0, cap: i64, handler: Val, next: i64 = -1 }
// Microtasks / jobs.
struct Job { kind: i32, trace: i32 = 0, a: Val, b: Val, c: Val, d: i64 = 0 }

// A script and its nested functions form one unit. All of its absolute
// operands refer to templates, constants and reductions in that same unit.
struct ScriptMark {
    // Each compilation owns its binding snapshots, including those shared
    // by sibling closures. These floors also cover holes after script packing.
    debug_scopes: i64, debug_binds: i64,
    literals: i64, tmpl: i64, code: i64, wide: i64, constants: i64,
    reductions: i64, marks: i64, src: i64, files: i64, refs: i64, entry: i64 = -1,
}
struct TemplateSite { pc: i64, obj: i64 }
struct EvalBind { name: i32, hops: i32, slot: i32, kind: i32, imported: i32, tdz: bool = false, arg: i32 = -1, arg_slot: i32 = -1, arg_load: bool = false, never: bool = false }
struct EvalSite { start: i32, count: i32, max_hops: i32, strict: bool }
// A script's text in Es.src, starting on `line` of its URL. l0 and ln
// index the line breaks in Es.src_nl, populated on demand.
struct Src { start: i64, end: i64, script_id: i64 = 0, host: i64 = 0, url: i64 = -1, line: i64 = 1, l0: i64 = -1, ln: i64 = 0 }
// Interpreter frames grow on demand. Leave room for JS serializers
// which use multiple calls per level before CDP applies its wire limit.
const MAX_JS_FRAMES: i64 = 4096;
struct Frame {
    world: i64 = 0,   // inherited from the executing closure
    fobj: i64,
    tmpl: i64,
    pc: i64,
    base: i64,        // stack index of first operand slot
    env: i64,
    entry_env: i64 = -1,  // environment at entry; `env` tracks the current block
    argc: i64,
    args: i64,        // stack index of first argument
    hbase: i64,       // handler stack height at entry
    construct: bool = false,
    newtarget: Val = Val {},
    thisv: Val = Val {},
    stop: bool = false,  // return to native caller when this frame returns
    gen: i64 = -1,       // generator/async object id driving this frame
    callsite: i64 = -1,
}

// A catch handler ignores a generator return() completion; finally does not.
struct Handler { frame: i64, pc: i64, sp: i64, env: i64, is_catch: bool = false }

// Suspended generator/async frame.
struct Suspended {
    frame: Frame,
    stack_start: i64,
    stack_len: i64,
    h_start: i64,
    h_len: i64,
    state: i64 = 0,  // 0 suspended-start, 1 suspended-yield, 2 executing, 3 done
    promise: i64 = -1,
    async_gen: bool = false,
    ret: Val = Val {},  // value carried by a pending return() completion
    queue_first: i64 = -1,
}

// DOM nodes. `wrap` is the JS object for the node, created on demand.
const NK_ELEMENT: i64 = 1;
const NK_TEXT: i64 = 3;
const NK_COMMENT: i64 = 8;
const NK_DOCUMENT: i64 = 9;
const NK_DOCTYPE: i64 = 10;
const NK_FRAGMENT: i64 = 11;
const OC_NODE: i64 = 40;     // a = DOM node id
// Motion is keyed by the generated box. Real elements retain their node
// id. Negative keys distinguish pseudo-elements on one node
// without inventing DOM nodes or exposing the private key to page script.
const MOTION_BACKDROP: i64 = 5;
const MOTION_GLYPH: i64 = 6; // an option's ::checkmark or a select's ::picker-icon
const MOTION_PARTS: i64 = 7;
fn motion_key(n: i64, part: i64) -> i64 {
    if part == 0 { return n; }
    return -(n * 8 + part);
}
fn motion_node(key: i64) -> i64 {
    if key >= 0 { return key; }
    return -key / 8;
}
fn motion_part(key: i64) -> i64 {
    if key >= 0 { return 0; }
    return -key & 7;
}
struct CssMove { node: i64, prop: i64, was: i64, now: i64 }
struct DomMut { kind: i32, realm: i32, parent: i32, node: i32, prev: i32, name: i32, val: i32 }
struct BackendNode { node: i32, realm: i32 }
struct RememberedSize {
    node: i64, doc: i64, axes: i64,
    inline_size: f64 = -1.0, block_size: f64 = -1.0,
    offscreen: bool = false, placed: bool = false,
    selected: bool = false, next_selected: bool = false,
    // Whether something is placed by an anchor in it, and at which placement.
    anchored: bool = false, anchor_tick: i64 = -1,
    // What the page was last told: 1 skipped, 0 not, -1 nothing.
    told: i64 = -1, tell: bool = false,
}
struct ParserForm { control: i64, owner: i64 }
struct DNodeExt {
    remembered: i32 = -1,
    creation_trace: i32 = -1,
    trace_epoch: i32 = 0,
    backend: u32 = 0, // CDP id within the process, never a reusable node index
    content: i32 = -1,   // template content fragment (or free-list link when freed)
    shadow: i32 = -1,    // attached shadow root fragment
    picker: i32 = -1,    // for a select: its ::picker(select), for a details: what it opens,
                         // and for that the summary it shows when it has none
    parts: i32 = -1,     // the first of an element's scroll markers and buttons; for one, the next
    side: i32 = 0,       // which button, or the marker of which column
    columns: i32 = 0,    // how many columns had a marker the last time, and
    columns_now: i32 = 0, // how many there are
    mark: i8 = 0,        // MARK_CURRENT and the like
    on: bool = false,    // is this part shown?
    after: bool = false, tabs: bool = false, // of a ::scroll-marker-group
    host: i32 = -1,      // for a shadow root fragment: its host element
    slot_node: i32 = -1, // for a slottable child: manual <slot> element it is assigned to
    slot_start: i32 = 0, // for a manual <slot> element: start in es.slot_pool
    slot_len: i32 = 0,   // for a manual <slot> element: count in es.slot_pool
    slot_manual: bool = false, // for a shadow root fragment: slotAssignment === "manual"
    shadow_closed: bool = false, // for a shadow root fragment: mode === "closed"
    scrolled: bool = false, // by the page or a person, so scroll-initial-target is over
    // A scroll container that temporarily loses overflow keeps its
    // stored position, but neither placement nor CSSOM sees it.
    suspend_x: bool = false,
    suspend_y: bool = false,
    value: i32 = -1,     // live control value (string id), -1 when pristine
    sx: f64 = 0.0,       // scroll offsets
    sy: f64 = 0.0,
}
struct DNode {
    kind: u8 = 0,
    sdirty: u8 = 0,      // 1: it and what's under it need styles again; 2: and have them
    state: u16 = 0,      // NS_* bits
    name: i32 = -1,      // atom: local name
    ns: i32 = 0,         // 0 HTML, 1 SVG, 2 MathML, 3 none
    parent: i32 = -1,
    first: i32 = -1,
    last: i32 = -1,
    next: i32 = -1,
    prev: i32 = -1,
    attr: i32 = -1,      // first attribute
    data: i32 = -1,      // string id of text/comment data
    wrap: i32 = -1,
    values_prev: i32 = -1, // offset of the previous computed values
    style_told: i32 = -1, // and when the page was last told what moves
    style: i32 = -1,     // computed style and principal box in the current pass
    box: i32 = -1,
    csrc: i32 = -1,      // the class attribute its class atoms are of
    c0: i32 = 0,         // and where they are in es.cls_pool
    cn: i32 = 0,
    child_ver: i32 = 0,  // bumped only when direct children change
    ext: i32 = -1,       // index into es.node_ext, -1 when rare fields are default
}
const NS_CHECKED: i64 = 1;
const NS_CHECK_DIRTY: i64 = 2;
const NS_SELECTED: i64 = 4;
const NS_SEL_DIRTY: i64 = 8;
const NS_SCRIPT_DONE: i64 = 16;
const NS_INDETERMINATE: i64 = 32;
const NS_FORM_ASSOC: i64 = 64;
const NS_DOM_IMAGE: i64 = 16384; // SVG image loaded by the DOM rather than the CSS image cache
const NS_XML_DOC: i64 = 32768; // document or detached subtree owned by an XML document
// ns: 0 none, else as a node's. local: the name without its prefix, -1 the same.
struct DAttr { name: i32, val: i32, resolved: i32 = -1, next: i32 = -1, ns: i32 = 0, local: i32 = -1 }
struct ParseChange { parent: i64, node: i64, prev: i64, next: i64, added: bool }
// An element that was given an id. It can have lost it since.
struct IdHolder { node: i32, next: i32 }
// Where the content of an open element goes, if not in it (ks_html).
struct Mark { node: i64, name: i64, point: bool }
struct Into { node: i64, parent: i64, start: i64 = -1, end: i64 = -1, kind: i64, ns: i64 = 0 }
// An HTML parse under way (ks_html).
struct Hs {
    base: i64 = 0, fbase: i64 = 0, tbase: i64 = 0, ibase: i64 = 0, // its parts of hp_stack, hp_fmt, hp_tmodes and hp_into
    root: i64 = -1,
    pos: i64 = 0, end: i64 = 0,   // the source left, in es.units
    final: bool = false,          // no more source follows
    frag: bool = false, whole: bool = false, srcdoc: bool = false, saw_p: bool = false,
    ctx: i64 = -1, ctx_ns: i64 = 0, ctx_point: bool = false, ctx_math: bool = false, // a fragment's context element
    mode: i64 = 0, omode: i64 = 0,
    head: i64 = -1, form: i64 = -1,
    frameset_ok: bool = true, foster: bool = false,
    selfclose: bool = false, skip_nl: bool = false,
    raw: i64 = 0, raw_name: i64 = -1,
    quirks: bool = false, scripting: bool = true,
    script: i64 = -1,             // a script ended: it runs before the rest
    live: bool = false,           // a stream's: what it makes is alive at once
    runs: bool = false,           // a stream's whose scripts run
    pending: i64 = -1,            // an open template that isn't inserted yet, as it can be a shadow root
    closed: i64 = -1,             // a declarative shadow root that ended
    lost: bool = false,           // the node that a stream goes before has moved
    patched: bool = false,        // a <template for> has old content that has to go
}

struct RealmRoot { realm: i64, key: i64, obj: i64, cdp: bool = false }

struct PngBand { at: i64, end: i64, sum: i64, crc: u32 = 0, b64_at: i32 = -1, b64_end: i32 = 0, b64_cap: i32 = 0 }
struct BandTileRow { at: i32 = 0, nbits: i32 = -2, s1: i32 = 0, s2: i64 = 0 }
struct InkRect { x: i64 = 0, y: i64 = 0, end: i64 = 0, bottom: i64 = 0 }
struct PaintSpan { ink: InkRect, color: i64 = 0, mask: i64 = -1, step: i64 = 0, image: i64 = -1 }
struct SpanImage { src: i64, serial: i64, x: f64, y: f64, kx: f64, ky: f64 }
struct FrameLayer {
    revision: i64 = 0,
    node: i64 = -1, key: f64[15] = [0.0;15],
    ink: InkRect = InkRect {}, tight: InkRect = InkRect {}, item: i64 = -1, kind: u8 = 0,
    clip_box: i32 = -1, clip_rbox: i32 = -1, clip_bounds: f64[4] = [0.0;4], bd_spread: bool = false,
    dl_len: i32 = 0, motion_rev: i64 = -2, img_id: i32 = -2, raster_slot: i32 = -1, blend_mode: i8 = 0,
}
struct PaintSample { mark: i64 = 0, signature: u64 = 0, changed: bool = false }
// One document of a process, with its own global object.
// SeedProp packs data values in v; for PF_ACCESSOR, v packs (getter as u32) | ((setter as u32) << 32).
struct SeedProp { key: i32, v: u64, flags: u8 }
struct SeedEntry { key: u64, v: u64 }
const INTRINSICS: i64 = 44;
struct Realm {
    embedded: bool = false,
    calm: i64 = -1,                // the version at which it had no more to do or tell, by `settled`
    calm_alone: bool = false,      // that version is its own, whatever other documents do
    frame_owner: i64 = -1, frame_ver: i64 = -1,
    trace_nodes: i32 = 0,
    dom_inspect: bool = false,
    async_depth: i32 = 0, debug_mask: i32 = 0,
    task_limit: f64 = -1.0,
    layout_limit: f64 = -1.0,
    timer_limit: f64 = -1.0,
    damage_mark: i64 = 0,
    layout_off: bool = false,
    // How often its boxes were placed.
    placings: i64 = 0,
    try_frame: i64 = 0,
    retired: bool = false, // removed or replaced, kept by live references only
    marked: bool = false,  // reachable in this collection
    global: i64 = -1,      // bindings of this document
    window_proxy: i64 = -1, // shared outer window after a replacement
    intrinsics: i32[INTRINSICS] = [-1; INTRINSICS],
    w_hooks: i64[4] = [-1; 4], // JS factories for Wasm traps, functions, exceptions and result lists
    alone: i64 = -1,       // globals of the isolated world, in front of the page's own
    hooks: i64 = -1,       // prelude hook object
    seed_dir: i32 = -1,    // base offset in es.seed_dirs for lazy realm materialization, or -1
    seed_slots: i32 = 0,   // slots lazily materialized for this realm
    seed_links: i32[SEED_LINKS] = [-1; SEED_LINKS], // shared parent data, see seed_links
    ctx: i64 = 1,          // id of its execution context
    slot: i64 = 0,
    parent: i64 = 0,       // the realm of the frame's element
    gone: bool = false,    // another document took its place
    render_ver: i64 = 0,   // last change to this document's connected tree
    styled_ver: i64 = -1,  // last render_ver/render_all styled for this document
    // the state of the document while another is shown
    doc: i64 = -1,
    focus: i64 = -1, focus_part: i64 = -1, hover: i64 = -1, adopted: i64 = -1,
    details_asked: i64 = -1, // the document, once a page asks for boxes in a closed details
    quirks: bool = true, doc_lang: i64 = -1, limited: bool = false,
    vw: f64 = 1280.0, vh: f64 = 720.0, dpr: f64 = 1.0, frame_zoom: f64 = 1.0, frame_hidden: bool = false, framed: bool = false,
    // The picture of the view that is shown for now: -1 none, -2 to be taken.
    vt_page: i64 = -1,
    mobile: bool = false, print: bool = false, dark: bool = false, reduced: bool = false,
    media_type: i64 = -1, contrast: i64 = 0, forced_colors: bool = false, reduced_transparency: bool = false, inverted_colors: bool = false,
    sx: f64 = 0.0, sy: f64 = 0.0,
    h: Hs = Hs {},
    h_at: i64 = 0, h_stack: i64 = 0, h_fmt: i64 = 0, h_options: i64 = 0, h_tmodes: i64 = 0, h_into: i64 = 0, // its parts of Es.parsers
}

// CSS value kinds.
const CV_NONE: u8 = 0;
const CV_KW: u8 = 1;      // s = keyword atom
const CV_LEN: u8 = 2;     // a px + b percent
const CV_DIM: u8 = 3;     // a with unit s (specified values only)
const CV_NUM: u8 = 4;     // a
const CV_COLOR: u8 = 5;   // s = 0xRRGGBBAA (stored as i32 bits, read via cv_rgba)
const CV_STR: u8 = 6;     // s = text
const CV_CALC: u8 = 7;    // s = text of a math function; a = font size it resolves against
const CV_VAR: u8 = 8;     // s = text holding var()
const CV_SIZE: u8 = 9;    // s = calc-size() text, b = innermost sizing basis
const HOST_HANDLER: i64 = -2;  // Es.src_host: a handler in an attribute
const HOST_FUNCTION: i64 = -3; // Es.src_host: made by Function
const CV_ANCHOR: u8 = 10; // s = anchor(...) function text

// X_COLOR only: s holds the inherited paint value. Its otherwise unused
// b field marks currentcolor for Typed OM without growing every CVal.
const COLOR_CURRENT: f64 = 1.0;

// CSS values, declarations, rules and computed styles (ks_css).
struct AxisStyles { at: i64, mode: CVal, up: bool }
struct CVal { k: u8 = 0, a: f64 = 0.0, b: f64 = 0.0, s: i32 = -1, source: i32 = -1 }
struct VTok { t: i64, a: f64 = 0.0, s: i64 = -1, lo: i64 = 0, hi: i64 = 0, part: i64 = -1 }
// flow: it names a side by the direction text flows in.
struct CssDecl { prop: i16, name: i32, v: CVal, imp: bool, flow: bool = false, base: i32 = -1 }
struct CssRule { sel: i32, spec: i32, pe: i32, d0: i32, dn: i32, media: i32, layer: i32, cont: i32 = -1, scope: i32 = -1, need: i64 = 0 }
struct CssLazyBody { text: i32, base: i32, lo: i32, hi: i32, d0: i32 = -1, dn: i32 = 0, quirks: bool = false }
// The condition of an @container rule, and the one it is in.
struct CssCont { text: i64, up: i64 }
// An @scope rule: optional start/end selector lists, enclosing scope and sheet owner node.
struct CssScope { start: i32, end: i32, up: i32, owner: i32 }
// How far each store reached when a script began to run. The native code that
// waits for it can only know what was there before. See gc_task.
struct HeapMark { objs: i64 = 0, props: i64 = 0, accessors: i64 = 0, els: i64 = 0, envs: i64 = 0, env_vals: i64 = 0, maptabs: i64 = 0, mapents: i64 = 0, strs: i64 = 0, units: i64 = 0, bytes: i64 = 0, pixels: i64 = 0, nodes: i64 = 0 }
struct TextRange { lo: i64, hi: i64 }
// A custom property registered by @property or by script (syntax and initial
// value are strings; -1 for none), and where in es.cvars its initial value is.
struct CssReg { name: i64, syntax: i64, inherits: bool, initial: i64, media: i64 = -1, layer: i64 = -1, slot: i64 = -1 }
struct CssFuncParam { name: i64, syntax: i64, def: i64 }
struct CssFunc { name: i64, p0: i64, pn: i64, ret_syntax: i64, body: i64, media: i64 = -1, layer: i64 = -1 }
struct CssFnLocal { name: i64, raw: i64, val: i64, syntax: i64, init_val: i64, state: u8 = 0, is_param: bool = false, has_local: bool = false, taint: bool = false, image_taint: bool = false, unit_deps: u8 = 0 }
struct CssFnFrame { func_idx: i64, def_root: i64, loc0: i64, locn: i64, parent_frame: i64 = -1, cyclic: bool = false, hyp_node: i64 = 0 }
struct CssDep { kind: u8, id: i64 }
struct CssFontRule { offset: i64, layer: i64, media: i64 }
struct CssSourceRange { lo: i64, hi: i64, base: i64 }
struct CssSheet { fonts: i64 = 0, nfonts: i64 = 0, first: i64, n: i64, uses: i64 = 0, nuses: i64 = 0, named: i64 = 0, nnamed: i64 = 0, regs: i64 = 0, nregs: i64 = 0, funcs: i64 = 0, nfuncs: i64 = 0, fparams: i64 = 0, nfparams: i64 = 0, vt_rule: bool = false }
struct ActRule { rule: i32, origin: i32, root: i32, flags: u8 = 0 }
// A custom property (or one only script asks for) of a style, linked to those
// before it and the inherited ones. how: 0 as written, 1 being worked out, 2 in
// a cycle, 3 known (val is -1 when there is none).
struct CssVar { name: i32, val: i32, next: i32, how: u8 = 0, taint: bool = false, unit_deps: u8 = 0, image_taint: bool = false, lev: i64 = 0, scope: i32 = -1 }
// A cascade layer inside another (or -1), where it is named, and its place in
// the order once sheets are collected.
struct CssLayer { up: i64, name: i64, seq: i64 = -1, at: i64 = 0 }
// A mention of a layer, under a media condition.
struct CssLayerUse { layer: i64, media: i64 }
struct CssNamedRule { name: i64, body: i64, media: i64, layer: i64, counter: bool = false, try_rule: bool = false, page: bool = false, font: i64 = 0 } // font: 1 for @font-feature-values, 2 for @font-palette-values
// A counter: its name and value, whether it counts down.
struct Counter { name: i64, n: i64, rev: bool, local: bool = false }
struct CssHint { prop: i64, v: CVal, name: i64 = -1 }
// fabs: its font size came from a length, not from a keyword
// Values are immutable once shared. Each node still owns its Style and pseudos.
struct MotionValue { previous: i32 = -1, prop: i32, value: CVal }
struct StyleExtra { alignment: i32 = -1, full: i32 = -1, underlying: i32 = -1, try_priority: i32 = 0, zoom: f64 = 1.0, before: i32 = -1, after: i32 = -1, marker: i32 = -1, first_line: i32 = -1, backdrop: i32 = -1, glyph: i32 = -1, bare_before: i32 = -1, bare_after: i32 = -1, destination: i32 = -1, leaving: bool = false }
// Bits of Style.math_flags: math-style: compact, and math-shift: compact.
const MATH_COMPACT: i64 = 1;
const MATH_LOW: i64 = 2;
struct Style { node: i32, parent: i32, values: i32 = -1, vars: i32 = -1, plain_vars: i32 = -2, extra: i32 = -1, feat_owner: i32 = -1, kept_mask: u64 = 0, parts: bool = false, cols: bool = false, broken: bool = false, deep: bool = false, fabs: bool = false, was_inline: bool = false, own_color: bool = false, ruby_flow: bool = false, has_intrinsic: bool = false, has_own_kept: bool = false, dressed: i32 = 0, math_depth: i16 = 0, math_flags: u8 = 0 }
struct MotionBase { style: i32 = -1, parent: i32 = -1, rule_gen: i32 = -1, imp_mask: u8 = 0, moving: bool = false, easing: bool = false }
struct SharedStyle { tag: i32, inherited: i32, parent_feat: i32 = -1, start: i32, count: i32, inl: i64 = 0, template: Style }

// Fonts and layout (ks_font, ks_layout).
// OpenType BASE coordinates are signed 16-bit values. Zero is a
// meaningful baseline, so reserve a value outside that range.
const NO_BASE: i32 = 32768;
struct BaseAxis {
    roman: i32 = 0, hang: i32 = NO_BASE, ideo: i32 = NO_BASE,
    idtp: i32 = NO_BASE, icfb: i32 = NO_BASE, icft: i32 = NO_BASE
}
struct Face {
    names: i64 = 0, names_len: i64 = 0,  // OpenType name table, including collection faces
    underline_pos: i64 = 0, underline_th: i64 = 0, has_underline_pos: bool = false,
    mvar: i64 = 0, mvar_len: i64 = 0, fvar_len: i64 = 0,
    em: f64 = 0.0,                    // how much of an em is above the baseline
    ok: bool = false, at: i64 = 0, upem: f64 = 2048.0, asc: f64 = 0.0, desc: f64 = 0.0, gap: f64 = 0.0,
    cmap: i64 = -1, loca: i64 = 0, glyf: i64 = 0, hmtx: i64 = 0, nhm: i64 = 0, vmtx: i64 = 0, nvm: i64 = 0, vert_at: i64 = 0, vert_n: i64 = 0, nglyphs: i64 = 0, long_loca: bool = false, xh: f64 = 0.0, cap: f64 = 0.0,
    avg: f64 = 0.0, span: f64 = 0.0, // in ems, the width of a character on average and of the box they all fit in
    cff: i64 = 0, cff_chars: i64 = 0, cff_global: i64 = 0, cff_own: i64 = -1, cff_fds: i64 = 0, cff_pick: i64 = 0,
    chain: i64 = -1, chain_n: i64 = 0,      // a list of faces: es.links from here
    vhal_at: i64 = 0, vhal_n: i64 = 0,
    ligs_at: i64 = 0, ligs_n: i64 = 0, kerns_at: i64 = 0, kerns_n: i64 = 0, // lookups on es.looks
    math: i64 = 0,                    // the MATH table
    fvar: i64 = 0, avar: i64 = 0, gvar: i64 = 0, hvar: i64 = 0, gpos: i64 = 0, gsub: i64 = 0,
    at_axes: i64 = -1,               // where each axis is, -1 to 1: es.var_coords from here, or -1 when all are at rest
    own_feats: i64 = -1,             // the features its @font-face asks for
    opsz_said: bool = false,         // its @font-face says where its optical axis is
    base: i64 = -1, bold: bool = false, slant: bool = false, // synthetic variants
    intrinsic_bold: bool = false,
    cblc: i64 = 0, cbdt: i64 = 0,     // pictures
    colr: i64 = 0, cpal: i64 = 0, palette: i64 = -1, // coloured layers, and which of es.font_palettes they use
    whole: bool = false,              // takes the text on by whole pixels
    nokern: bool = false, varied: bool = false, subs_at: i64 = 0, subs_n: i64 = 0, // as the features a style asks for have it
    cmap12: i64 = -1, back: i64 = -1, // back: the face for characters this one lacks (web fonts)
    horizontal: BaseAxis = BaseAxis {}, vertical: BaseAxis = BaseAxis {},
}
// A font of a page: what @font-face rules and FontFace objects declare.
struct WebFont { family: i64, lo: f64, hi: f64, slant: i64, face: i64, realm: i64, live: bool = true, ranges_at: i64 = 0, ranges_n: i64 = 0, wanted: bool = false, owner: i64 = -1, offset: i64 = -1, layer: i64 = -1, priority: i64 = 4000,
    wide_lo: f64 = 100.0, wide_hi: f64 = 100.0, lean_lo: f64 = 0.0, lean_hi: f64 = 0.0, // widths in percent and angles in degrees
    auto: i64 = 0,                  // 1: weight, 2: width, 4: style are left to the file
    asc: f64 = -1.0, desc: f64 = -1.0, gap: f64 = -1.0, scale: f64 = 1.0, // overrides, in ems
    axes: i64 = -1, feats: i64 = -1 } // its variation settings and features, as text
// What a style asks of a family.
struct FontAsk { weight: f64 = 400.0, slant: i64 = 0, lean: f64 = 0.0, width: f64 = 100.0, synthesis: i64 = 3 }
// A face made for one of those.
struct FaceInst { face: i64, web: i64 = -1, weight: f64 = 0.0, width: f64 = 100.0, lean: f64 = 0.0, ital: bool = false, bold: bool = false, slant: bool = false, id: i64 = -1 }
// The width and the axes a style asks for in properties layout has no row for.
struct FontAxes { width: f64 = 100.0, settings: i64 = -1, optical: bool = true, metric: i64 = 0, aspect: f64 = -1.0, own: bool = false }
// What a style makes of a face past choosing it: axis settings as text, the
// size for its optical axis or 0, and which of its metrics (0 for none) is to
// be how much of an em.
struct AxisAsk { settings: i64 = -1, size: f64 = 0.0, metric: i64 = 0, aspect: f64 = 0.0 }
// A font file of the system's, and a picture that stands for a character.
// One of a font's palettes, or -2 for one that's right on light and -3 on dark,
// or -4 for whatever font-palette value `over` comes to, with some of its colours given as text. at and n are where those are on
// es.palette_colors once they are known.
struct FontPalette { base: i64 = 0, over: i64 = -1, at: i64 = -1, n: i64 = 0 }
struct PaletteColor { index: i64, color: i64 }
struct FileFace { name: i64, index: i64, face: i64 }
struct Emoji { img: i64 = -1, left: f64 = 0.0, top: f64 = 0.0, ppem: f64 = 1.0 }
// One of a list of faces, and the characters it's for: pairs on es.font_ranges.
struct FaceLink { face: i64, at: i64, n: i64, priority: i64 = 4000 }
// A letter of a drawing's text.
struct SChar {
    u: i64 = 0, node: i64 = -1, off: i64 = 0, units: i64 = 1, el: i64 = -1, st: i64 = -1, path: i64 = -1, keep: bool = false, nth: i64 = 0,
    x: f64 = 1.0e300, y: f64 = 1.0e300, dx: f64 = 1.0e300, dy: f64 = 1.0e300, turn: f64 = 1.0e300, // as its elements say, or UNSET
    face: i64 = 0, g: i64 = 0, adv: f64 = 0.0, gap: f64 = 0.0, wide: f64 = 1.0, px: f64 = 0.0, py: f64 = 0.0, down: f64 = 0.0, held: f64 = 0.0, hid: bool = false,
}
// One box of the layout tree. x/y are relative to the parent box's border box
// (inline-level boxes: to the block container of their lines).
// Edges (when non-zero), block layout caches and rare feature fields live in
// parallel side arenas so common text/inline/block boxes stay compact.
struct BoxEdges {
    mt: f64 = 0.0, mr: f64 = 0.0, mb: f64 = 0.0, ml: f64 = 0.0,
    pt: f64 = 0.0, pr: f64 = 0.0, pb: f64 = 0.0, pl: f64 = 0.0,
    bt: f64 = 0.0, br: f64 = 0.0, bb: f64 = 0.0, bl: f64 = 0.0,
}
// What laying out a box whose lines cross those of its container came to,
// and all that it depended on. Each such box is measured before it is laid
// out, so without this the work would double with every level of nesting.
struct TurnMemo {
    prev: i32 = -1, known: u8 = 0, cross: bool = false, back: bool = false, up: bool = false, sideways: bool = false,
    bw: f64 = 0.0, bh: f64 = 0.0, cbh: f64 = 0.0, room: f64 = 0.0, ih: f64 = 0.0, stretch: f64 = -1e9, edges: BoxEdges = BoxEdges {},
    natural: f64 = 0.0, first: f64 = 0.0, last: f64 = 0.0,
    w: f64 = 0.0, h: f64 = 0.0, sw: f64 = 0.0, sh: f64 = 0.0, gutters: Gutters = Gutters {}, stack: bool = false,
}
// The outer results of an earlier layout of a box, and what they came from.
struct LayMemo {
    prev: i32 = -1, known: u8 = 0, turn: u8 = 0, pct: bool = false,
    bw: f64 = 0.0, bh: f64 = 0.0, cbh: f64 = 0.0, ih: f64 = 0.0, edges: BoxEdges = BoxEdges {},
    h: f64 = 0.0, b0: f64 = 0.0, b1: f64 = 0.0, mbo: f64 = 0.0, cdy: f64 = 0.0, cont: f64 = 0.0,
}
// The top margin of a box with those of its contents, or whether its margins
// meet, with what that depends on: the room and see top_key.
struct TopMemo { key: i64 = 0, room: f64 = 0.0, top: f64 = 0.0, meet: bool = false }
struct BoxLay {
    mbo: f64 = 0.0,           // bottom margin after collapsing through children
    b0: f64 = -1.0, b1: f64 = -1.0,   // first and last baseline from the border top
    line_fit: f64 = -1.0, // min border width for a single fixed run
    flow_cw: f64 = -1.0, // content width last used for block children
    lw: f64 = -1.0, lh: f64 = -2.0, lc: f64 = -2.0,  // arguments of the last layout
}
struct Gutters { l: u8 = 0, r: u8 = 0, t: u8 = 0, b: u8 = 0 }
struct BoxExt {
    inline_layer: i32 = -1,   // first collected layer of a split inline
    visible_frags: i32 = -1,  // legacy clamp keeps later lines for DOM geometry
    gutters: Gutters = Gutters {},
    top: i32 = 0,             // its place in the top layer, from 1
    t0: i32 = 0, t1: i32 = -1, part: i32 = -1, // the part of its text a box has, and the box of the next part
    imin: f64 = -1.0, imax: f64 = -1.0, imh: f64 = -1.0,
    sw: f64 = 0.0, sh: f64 = 0.0,     // scrollable overflow size
    sux: f64 = 0.0, suy: f64 = 0.0,   // static position of an out-of-flow box
    cdy: f64 = 0.0,           // vertical shift of the content
    alpha: f64 = 1.0,
    cspan: i32 = 1, rspan: i32 = 1,
    marker: i32 = -1, mkind: i32 = 0, mst: i32 = -1, // the mark of a list item, and its style
    grid: i32 = -1,           // of es.ginfo, for a grid
    garea: i32 = -1,          // of es.gabs, placement data for positioned boxes
    tf: i32 = -1,             // the innermost transform it sits in
    ln: i32 = 0, ln_n: i32 = 0,       // its lines on es.col_lines, in columns
    sl: i32 = 0, sl_n: i32 = 0,       // what it's cut into, on es.slices
    cr: i32 = 0, cr_n: i32 = 0,       // its columns, on es.col_runs
    copies: i32 = 0, copies_n: i32 = 0, // repeated table section offsets in slices
    moved: f64 = 0.0,         // how far down it is moved from its place in the flow
    column_used: f32 = -1.0, // height consumed before a spanner, -1 for the first piece
    column_tail: bool = false, parallel_columns: bool = false, // aligned cells with independent column overflow
    flex_before: bool = false, flex_after: bool = false, // item break at an outer flex edge
    col_skip: f32 = 0.0,         // deferred float occupying continuation fragments
    col_end: f32 = 0.0,          // last visible content beyond the box in column layout
    before_clip: i32 = -1,       // box starts and ends before this containing block
    col_static: i32 = 0,         // the column that the static position of an absolute box is in
    clone_h: f64 = -1.0,         // the height left of a border box that repeats its borders
    col_first: i32 = 0,          // first column occupied by a positioned containing block
    inline_anchor: i32 = -1, // resolved bidi direction of an inline static position
    tbl: i32 = -1, cap_t: f64 = 0.0, cap_b: f64 = 0.0, // of a table: its es.tinfo, and how tall its captions are
    m3: i32 = -1,                     // its transform, in es.form3
    marks: i32 = -1, marks_n: i32 = 0, marks_room: i32 = 0, // the glyphs and lines of a formula, on es.math_marks
    math_slant: f32 = 0.0,            // the italic correction of a shaped operator
    gaps: i32 = -1,                   // of es.gap_boxes, for a grid or flex container with lines in its gaps
    sub: i32 = -1,                    // of a grid whose tracks are those of the one it's in: es.subs
    flex_offset: f32 = 0.0,          // item border relative to its distributed row start
    flex_blank: f32 = 0.0,           // preceding stretch or fractional gap left at a forced break
    flex_carry: f32 = 0.0,           // space carried to a line after a row resumed in another column
    flex_margin_break: bool = false, // forced line starts before the border is pulled back by a negative margin
    legend_detached: bool = false, // measuring the remaining fieldset children
    leg: f64 = 0.0, leg_off: f64 = 0.0, // how much thicker a legend makes the top border, and how far down it puts it
    cont: f64 = 0.0,          // how tall what is in it is
    sdx: f64 = 0.0, sdy: f64 = 0.0,   // how far a sticky box has moved
    ostx: i32 = -1, osty: i32 = -1,   // what scrolls it along each axis
    stx: i32 = -1, sty: i32 = -1,     // what scrolls it along each axis
    fl_st: i32 = -1,                  // ::first-line style, or -1
    fl_edges: i32 = -1,               // inline edges resolved with that font
    overflow_line: bool = false,      // scrolling can move an ellipsis
    ruby_start: i32 = 0, ruby_count: i32 = 0,
    ruby_under: bool = false,         // annotation below a nested base
    mark_before: f32 = 0.0,           // emphasis outside the ruby annotation stack
    mark_after: f32 = 0.0,
    ruby_leading: f32 = 0.0,          // unused leading below the last line
    ruby_rise: f32 = 0.0,             // ascent already reserved for nested annotations
    ruby_tabs: bool = false,          // a preserved tab in this base or a nested base
    tab_origin: f32 = 0.0,            // inline distance from the outer line's start
}
struct LBox {
    node: i32 = -1, st: i32 = -1,
    parent: i32 = -1, first: i32 = -1, last: i32 = -1, next: i32 = -1,
    f0: i32 = 0, fn_: i32 = 0,
    paint_head: i32 = -1,     // first fragment in the active inline paint walk
    txt: i32 = -1,            // text of a text box
    clip: i32 = -1, iclip: i32 = -1,
    edges: i32 = -1,          // index into es.b_edges, -1 when all edges are zero
    lay: i32 = -1,            // index into es.b_lay, -1 before block layout
    ext: i32 = -1,            // index into es.b_ext, -1 when all rare fields are default
    kind: u8 = 0,
    out: u8 = 0,              // 0 in flow, 1 float left, 2 float right, 3 absolute, 4 fixed
    ctl: u8 = 0,              // form control or replaced element kind
    known: u8 = 0,            // 1 a height known before its contents, 2 not
    ruby: u8 = 0,             // 1 a base and what's written above it, 2 the base, 3 that text, 4 anonymous ruby
    back: u8 = 0,             // what it scrolls to is before its start: 1 to the left, 2 above
    lettered: bool = false,   // has a ::first-letter
    anon: bool = false,       // no style of its own; st supplies inherited values
    inl: bool = false,        // inline-level
    ifc: bool = false,        // children are lines of inline content
    quirk_h: bool = false,    // its height for percentages is of something further out
    vertical_stack: bool = false,
    pct: bool = false,        // has percentages of a height that is not known
    cut: bool = false, bare: bool = false, hid: bool = false,
    owed: bool = false,       // its size is known from an earlier layout, but what is in it isn't in place
    x: f64 = 0.0, y: f64 = 0.0, w: f64 = 0.0, h: f64 = 0.0,
    ax: f64 = 0.0, ay: f64 = 0.0,
}
// k: 1 text, 2 inline box. s/n is a range of es.ltext; d0/dn of the DOM text.
struct HighlightSpan { pe: i64, lo: i64, hi: i64, next: i64 }
struct HighlightStyle { st: i64 = -1, fg: bool = false, bg: bool = false, shadow: bool = false, recolor: bool = false }
// A hanging end contributes ink and selection geometry but no scroll
// range. Negative for a left overhang. Fits before the aligned coordinates.
struct Frag { k: u8, box: i32, st: i32 = -1, hang: f32 = 0.0, x: f64, y: f64, w: f64, h: f64, base: f64 = 0.0, s: i32 = 0, n: i32 = 0, d0: i32 = 0, dn: i32 = 0, rev: bool = false, lo: bool = false, ro: bool = false, trim_start: bool = false, cut: i32 = -1 }
// Frag.cut is -1 for uncut text, a TextCut index for shortened text,
// and -2 minus the corresponding cut index for a generated marker.
struct TextCut { n: i32, left: bool, w: f64, node: i32, pos: i32 }
// A line of a box in columns: es.frags from f0 to f1 and, of es.col_atoms, a0 to a1.
struct ColLine { baseline: f64, placed_y: f64 = 0.0, column: i32 = 0, slice: i32 = 0, y0: f64, y1: f64, f0: i64, f1: i64, a0: i64, a1: i64 }
struct TInfo { cells: i64 = 0, cells_n: i64 = 0, rows: i64 = 0, nr: i64 = 0, cols: i64 = 0, nc: i64 = 0, ev: i64 = 0, eh: i64 = 0, lines: i64 = -1, turn: i64 = 0, bt: f64 = 0.0, br: f64 = 0.0, bb: f64 = 0.0, bl: f64 = 0.0, endless: bool = false }
// A border between cells; shut: it is inside of one.
struct TEdge { w: f64 = 0.0, kind: i64 = -1, color: i64 = 0, rank: i64 = 0, shut: bool = false }
// A column: the least and the most it may be, its part of the whole and whether it's of a given width.
struct TCol { lo: f64 = 0.0, hi: f64 = 0.0, pct: f64 = 0.0, fixed: bool = false, w: f64 = 0.0, pos: f64 = 0.0, over: f64 = 0.0 }
// The part of a picture that tiles are of.
struct Cut { on: bool = false, x: f64 = 0.0, y: f64 = 0.0, w: f64 = 0.0, h: f64 = 0.0, iw: f64 = 0.0, ih: f64 = 0.0 }
// What a filter's of: an element (or -1), from its units to the layer's pixels, its box and the view it's in.
struct Flt { n: i64 = -1, kx: f64 = 1.0, ky: f64 = 1.0, tx: f64 = 0.0, ty: f64 = 0.0, bx: f64 = 0.0, by: f64 = 0.0, bw: f64 = 0.0, bh: f64 = 0.0, vw: f64 = 0.0, vh: f64 = 0.0, hot: bool = false }
// A picture in a filter: in es.fx from at, in linear colours or not, and where it shows.
struct FxR { name: i64, at: i64, lin: bool, hot: bool = false, x0: i64, y0: i64, x1: i64, y1: i64 }
struct ColUnit {
    y0: f64, y1: f64, trim_start: f32 = 0.0, trim_end: f32 = 0.0,
    avoid_before: bool = false, avoid_after: bool = false, column_top: bool = false, column_bottom: bool = false,
    forced: bool, row_start: bool = false, soft: bool, collapsed: bool = false, whole: bool = false,
    independent: bool = false, // counts toward balancing but does not advance following flex items
    monolith: bool = false, fit_end: f32 = 0.0, table: i32 = -1, clip_end: f32 = -1.0, widow_line: i32 = -1, before: i32 = 0, after: i32 = 0
}
// Each wrapped flex item points at the breaks for its own line.
struct FlexStack { box: i32, line: i32, forced: bool = false, cut: i32 = 0, count: i32 = 0 }
// The break point and the start of content after discarding leading margins.
struct ColCut {
    before_clip: i32 = -1, // no clipping fragment of this ancestor in this column
    forced: bool = false,
    at: f64, start: f64, trim: f64 = 0.0, whole_end: f64 = 0.0,
    head: f64 = 0.0, foot: f64 = 0.0, // repeated sections reserved in this column
    clone_head: f64 = 0.0, clone_foot: f64 = 0.0 // the part of those that boxes with cloned decorations take
}
struct ColRun {
    x: f64, y: f64, w: f64, pitch: f64, n: i64, h: f64, final_row: bool,
    gap: f64 = -1.0,         // the gap between it and the row of columns before, if there is one
    nested_flow: f64 = 0.0, // length of the continuous flex layout awaiting outer column breaks
}
// A piece of a box, from its corner: what is `off` down of the `all` there is.
struct Slice { x: f64 = 0.0, y: f64 = 0.0, w: f64 = 0.0, h: f64 = 0.0, off: f64 = 0.0, all: f64 = 0.0, columns: i32 = -1, before_clip: i32 = -1, whole: bool = false } // whole: with borders and padding of its own
// A box that repeats its borders and padding in each column.
struct ColClone { unit: i64, up: i64, y0: f64, y1: f64, before: f64, after: f64, sum_before: f64 = 0.0, sum_after: f64 = 0.0 }
struct RubyLine {
    f0: i32, end: i32, base: f64, a: f64, d: f64, w: f64, hang: f64,
    atom0: i32, atom_end: i32, rt_start: i32 = 0, rt_end: i32 = 0,
}
struct LItem { k: i64, box: i64, tab: f64 = 0.0, s: i64 = 0, n: i64 = 0, d0: i64 = 0, dn: i64 = 0, w: f64 = 0.0, m: f64 = 0.0, brk: bool = false, hyphen: bool = false, wrap: bool = true, emergency: bool = false, fallback_break: bool = false, word_head: bool = false, stuck: i64 = 0, lv: i64 = 0, pl: i64 = 0, rev: bool = false, trim_start: bool = false, rline: i32 = -1 }
struct LineClamp {
    left: i64 = -1, root: i64 = -1, box: i64 = -1, over: bool = false,
    f0: i64 = 0, f1: i64 = 0, x: f64 = 0.0,
    bottom: f64 = -1.0, tail: f64 = 0.0, dots: i64 = 0, shift: f64 = 0.0,
    rtl: bool = false, room: f64 = 0.0, overflow: i64 = -1
}
// from..end is its shape's outline in es.shape_edges, if it has one.
struct FloatB { left: bool, x0: f64, x1: f64, y0: f64, y1: f64, from: i64 = -1, end: i64 = -1, margin: f64 = 0.0 }
// Print-only data, indexed by layout box while composing a PDF.
// Sheet geometry is shared by the break pass and the vector PDF writer.
// top, w and h are in layout pixels. The paper and offsets use PDF points.
struct PrintFrame {
    layers: CVal[5] = [CVal {}; 5],
    // All distances in output points. The canvas extends over the padding.
    inset_x: f64 = 0.0, inset_y: f64 = 0.0, background: i64 = 0,
    padding: f64[4] = [0.0; 4], border: f64[4] = [0.0; 4], color: i64[4] = [0; 4],
    dotted: bool[4] = [false; 4], outline: f64 = 0.0, offset: f64 = 0.0, ink: i64 = 0,
}
struct PrintCounterStyle { reset: CVal = CVal {}, increment: CVal = CVal {}, assigned: CVal = CVal {} }
struct PrintSheet {
    counters: PrintCounterStyle = PrintCounterStyle {},
    // Same-side sheets can share a cascade, never the running page number.
    page_step: i64 = 1, page_restart: bool = false,
    frame: PrintFrame = PrintFrame {},
    name: i64, top: f64, w: f64, h: f64, pw: f64, ph: f64,
    ml: f64, mt: f64, mb: f64, k: f64, rotate: i64,
}
struct PrintSettings {
    width: f64 = 0.0, height: f64 = 0.0, scale: f64 = 1.0, prefer: bool = false,
    left: f64 = 0.0, right: f64 = 0.0, top: f64 = 0.0, bottom: f64 = 0.0,
    first_left: bool = false, invalid: bool = false, changed: bool = false,
}
// Information carried from break selection into the next layout pass.
struct PageConstraint { width_delta: f64 = 0.0, has_floats: bool = false, clear_floats: bool = false, float_floor: f64 = -1.0 }
struct PageBox {
    // End of preceding left floats, relative to this float's border top.
    left_exclusion_end: f64 = 0.0, float_owner: i64 = -1,
    fixed: bool = false, first_name: i64 = -1, last_name: i64 = -1,
    start: f64 = 0.0, end: f64 = 0.0, band: i64 = -1, group: i64 = -1,
    first_item: i64 = -1, next_item: i64 = -1, line: i64 = -1,
    force_before: bool = false, force_after: bool = false
}
struct PageBand {
    box: i64, clone: bool, sliced: bool = false,
    head: i64 = -1, foot: i64 = -1, before: f64 = 0.0, after: f64 = 0.0,
    // Source edge and sheet range for a continuous vertical block.
    strip: f64 = 0.0, first_top: f64 = -1.0, last_top: f64 = -1.0
}
struct FlexI { box: i64, strut: f64 = 0.0, base: f64, main: f64, cross: f64, lo: f64, hi: f64, grow: f64, shrink: f64, frozen: bool, column_group: bool = false, column_end: bool = false, column_line: f64 = 0.0, mm: f64, line: i64, order: f64 }
struct LaneSlot { start: f64 = 0.0, end: f64, previous: i64 = -1, next: i64 = -1 }
struct LaneTrack { tail: i64, candidate: f64 = 0.0 }
// A grid track: its sizing functions, size and place. fit: the argument of
// fit-content(), or -1; gb: the gap before it; afit, gone: from an auto-fit
// repetition, and collapsed. The rest is for sizing.
struct GTrack {
    overlap: f64 = 0.0,
    first_line: f64 = 0.0, last_line: f64 = 0.0,
    mink: i64, minv: f64, maxk: i64, maxv: f64, base: f64 = 0.0, limit: f64 = 0.0, pos: f64 = 0.0,
    fit: f64 = -1.0, gb: f64 = 0.0, afit: bool = false, gone: bool = false, grow: bool = false, on: bool = false, plan: f64 = 0.0, inc: f64 = 0.0,
}
struct GItem { projected_children: i64 = -1, projected_line: f64 = -1.0, known_h: f64 = -1.0, box: i64, c: i64, r: i64, cs: i64, rs: i64, locked: bool = false, lane_axis: u8 = 0, lo: f64 = 0.0, hi: f64 = 0.0, mn: f64 = 0.0, cap: f64 = 0.0, shim: f64 = 0.0, xshim: f64 = 0.0, group: i32 = -1, from_end: bool = false, from_right: bool = false, fit_baseline: bool = false, cbase_row: bool = false, cbase_col: bool = false, ghost: i64 = 0, hull: i64 = 0, xl: f64 = 0.0, xr: f64 = 0.0, yt: f64 = 0.0, yb: f64 = 0.0 }
// A grid with its parent's tracks: how many columns and rows of it (0: its own), where they
// start, the parent's names of them (es.gn from n0 up to n1), and the sizes, in es.sub_at, or -1.
struct SubGrid { projected: i64 = -1, cross: bool = false, back_c: bool = false, back_r: bool = false, cs: i64 = 0, rs: i64 = 0, c: i64 = 0, r: i64 = 0, n0: i64 = 0, n1: i64 = 0, ct: i64 = -1, rt: i64 = -1, cgap: f64 = 0.0, rgap: f64 = 0.0 }
struct GName { col: bool, line: i64, name: i64, area: bool = false }
struct GArea { name: i64, c0: i64, c1: i64, r0: i64, r1: i64 }
// A laid out grid's tracks: their sizes in es.gsz from `at` (rows from `rat`).
struct GInfo { sub_x: bool = false, sub_y: bool = false, track_w: f64 = 0.0, track_h: f64 = 0.0, lane_breaks: bool = false, fill_x: bool = false, fill_y: bool = false, reverse_x: bool = false, reverse_y: bool = false, at: i64, rat: i64, row_pos: i64 = -1, nc: i64, nr: i64, oc: i64, orw: i64, ac: i64, ar: i64 }
// A fallback is committed only at the rendering boundary, never by
// reading geometry from an intermediate style in the same frame.
struct TryResult { key: i64, doc: i64, frame: i64 = -1, list: i64, choice: i64, body: i64, order: i64 = 0, entry: i64 = -1 }
// The area of an absolutely positioned child: how far in from the padding
// edges; d is its bottom counted from the top, or -1e9.
// Where the tracks of a grid, or the lines and items of a flex container are,
// for the lines drawn between them. Edges count from the start of the content
// box, in the directions the container lays out in: for a grid the start and
// end of each column, then of each row; for a flex container the edges of each
// line, how many items it has, and the edges of those.
const GAP_GRID: i64 = 0;
const GAP_ROW: i64 = 1;    // a flex container, by the direction of its lines
const GAP_COLUMN: i64 = 2;
// What math layout draws beside its children: a glyph with its origin at (x, y),
// or, without a face, a line w wide and `size` thick.
struct MathMark { face: i32 = -1, g: i32 = 0, x: f64 = 0.0, y: f64 = 0.0, w: f64 = 0.0, size: f64 = 0.0 }
// What an operator is to be stretched to: 1 this far up and down, 2 this wide.
struct MathFit { on: i64 = 0, up: f64 = 0.0, down: f64 = 0.0 }
struct MathOp { flags: i64 = 0, before: f64 = 0.0, after: f64 = 0.0, c: i64 = -1 }
// A child being placed: its margin box, the space around it, and where it goes.
struct MathKid { box: i64, w: f64 = 0.0, up: f64 = 0.0, down: f64 = 0.0, before: f64 = 0.0, after: f64 = 0.0, x: f64 = 0.0, rise: f64 = 0.0 }
struct GapBox { kind: i64, x: f64, y: f64, w: f64, h: f64, turn: i64, rtl: bool, back: bool = false, up: bool = false, nc: i64 = 0, nr: i64 = 0, at: i64, cells: i64 }
struct PositionBefore { node: i64, area: GAbs }
struct GAbs {
    // Grid area offsets for absolute boxes. Relative items use r and d
    // for the area width and height in physical coordinates.
    l: f64 = 0.0, r: f64 = 0.0, t: f64 = 0.0, d: f64 = 0.0,
    col: bool = false, row: bool = false, box: i64 = -1,
    // Insets before transforms, resolved against the actual containing block.
    left: f64 = 0.0, right: f64 = 0.0, top: f64 = 0.0, bottom: f64 = 0.0,
    tried: bool = false, explicit_insets: u8 = 0, trial: i32 = -1,
    // How far a box went along with its anchor, and is it hidden by
    // position-visibility?
    follow_x: f64 = 0.0, follow_y: f64 = 0.0, unseen: bool = false
}
// A box with an anchor name, and the box with the same name before it.
struct AnchorName { b: i64 = -1, scope: i64 = -1, before: i64 = -1 }
struct AnchorTravel { x: f64 = 0.0, y: f64 = 0.0, x_by: i64 = -1, y_by: i64 = -1 }
// The default anchor of the box being placed, and how far it has travelled.
struct Anchoring {
    ab: i64 = -1, now: AnchorTravel = AnchorTravel {},
    follow_x: bool = false, follow_y: bool = false,
    missing: bool = false, // it is asked for, but isn't there
    over: bool = false     // the box doesn't fit its place
}
// What an anchor gave box c while boxes were being placed: a rectangle, or
// with a clip whether it is out of sight.
struct AnchorUse { ab: i64, c: i64, cb: i64 = -1, tf: i64 = -1, clip: i64 = -1, gone: bool = false, live: Rect = Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 }, x: f64 = 0.0, y: f64 = 0.0 }
// A transformed box: its matrix (page coordinates to its parent's), the clip
// it is seen through, and the transformed box around it.
struct TForm { parent: i64, clip: i64, a: f64 = 1.0, b: f64 = 0.0, c: f64 = 0.0, d: f64 = 1.0, e: f64 = 0.0, f: f64 = 0.0, g: f64 = 0.0, h: f64 = 0.0, w: f64 = 1.0 }
// A box's whole transform in three dimensions (by columns), from the outermost
// box that it's in one space with (up: its parent's, or -1). That is in what's
// seen through transform base and clip.
struct Form3 { up: i64, base: i64, clip: i64, box: i64, tf: i64 = -1, m: f64[16] = [0.0; 16] }
// r: the innermost rounded clip around here; box and up are a rounded one's
// box and the rounded one around it.
struct ScrollAnchor {
    doc: i64, owner: i64, node: i64 = -1, axis: i64,
    offset: f64, pos: f64 = 0.0, path: u64 = 0,
    focus: i64 = -1, version: i64, suppressed: bool = false,
    reported: f64 = 0.0, pending: bool = false,
}
// Scroll snapping, see ks_snap.goose. How an area asks to be placed on an
// axis (0 not at all), from where to where it is with its margins, and the
// scroll position that this gives.
struct SnapSide { mode: i64 = 0, lo: f64 = 0.0, hi: f64 = 0.0,
    raw: f64 = 0.0, at: f64 = 0.0 } // where it wants to be, and can be
struct SnapArea {
    node: i64 = -1, part: i64 = 0, // 1 its ::before, 2 its ::after, from 16 on its columns
    stop: bool = false, next: i64 = -1,
    x: SnapSide = SnapSide {}, y: SnapSide = SnapSide {}
}
// On an axis of a container: does it snap, the part inside its scroll-padding,
// the scroll positions it can have, and how near something must be.
struct SnapView { on: bool = false, lo: f64 = 0.0, hi: f64 = 0.0, min: f64 = 0.0, max: f64 = 0.0, near: f64 = 0.0 }
struct SnapPort {
    owner: i64 = -1, box: i64 = -1, first: i64 = -1, last: i64 = -1, sig: u64 = 0,
    down: bool = false, back: bool = false, rtl: bool = false, // its lines are vertical, run to the left, start at the other end
    strict: bool = false, pair: bool = false,
    x: SnapView = SnapView {}, y: SnapView = SnapView {}
}
// What a container shows to begin with, for scroll-initial-target.
struct SnapStart { doc: i64 = -1, owner: i64 = -1, node: i64 = -1, x: f64 = 0.0, y: f64 = 0.0, seen: bool = false, moved: bool = false }
// One of what a container rests at on an axis.
struct SnapTie { owner: i64 = -1, axis: i64 = 0, node: i64 = -1, part: i64 = 0 }
struct SnapTarget { node: i64 = -1, part: i64 = 0, short: bool = false } // short: it ends before the place asked for
// What a container is snapped to. Node ids are weak.
struct SnapState {
    doc: i64 = -1, owner: i64 = -1, sig: u64 = 0,
    x: SnapTarget = SnapTarget {}, y: SnapTarget = SnapTarget {},
    told_x: SnapTarget = SnapTarget {}, told_y: SnapTarget = SnapTarget {}, // what the page knows of
    at_x: f64 = 0.0, at_y: f64 = 0.0, // where it was when it took note of them
    to_x: f64 = 0.0, to_y: f64 = 0.0, asked: bool = false, // where it is to move to smoothly
    down: bool = false, seen: bool = false, moved: bool = false,
    ties: i64 = 0,
    held: bool = false // a gesture or an animation moves it
}
struct Rect { x: f64, y: f64, w: f64, h: f64 }
// The box an SVG transform goes by, found in a viewport of w by h.
struct SvgBox { box: Rect = Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 }, w: f64 = 0.0, h: f64 = 0.0, done: bool = false }
struct SvgPan { x: f64, y: f64, scale: f64 }
struct SvgContext { parent: i64, owner: i64, resource: i64, matrix: f64[6], bounds: Rect }
struct ScrollExtent { clip: i64, left: f64, top: f64, right: f64, bottom: f64 }
struct Clip { x0: f64, y0: f64, x1: f64, y1: f64, r: i64 = -1, box: i64 = -1, up: i64 = -1, in_: i64 = -1,
    // First x where a positioned continuation has no matching parent slice.
    unclipped_from: f64 = 1.0e9,
    own: Rect = Rect { x: -1.0e9, y: -1.0e9, w: 2.0e9, h: 2.0e9 } }
// A colour in its space. `none` has a bit for each component given as that,
// 8 for the alpha.
struct Col { ok: bool, sp: i64 = 0, a: f64 = 0.0, b: f64 = 0.0, c: f64 = 0.0, al: f64 = 1.0, none: i64 = 0 }
// The components of the colour another is made from.
struct Chan { on: bool, k: i64, a: f64, b: f64, c: f64, al: f64 }
// A colour of a mix, and its share.
struct ColShare { c: Col, w: f64 }
// An image a style mentions: how 0 not asked for, 1 asked for, 2 here, 3 broken, 4 free;
// either pixels or the root of an SVG.
struct RasterLayer {
    revision: i64 = 0,
    node: i64, x: f64, y: f64, scale: f64, w: i64, h: i64, at: i64, room: i64 = 0,
    tag_at: i64 = -1, kind: u8 = 0, clip_key: i64 = -1,
    ink: i64[4] = [0; 4], primary: u32 = 0,
    projection: f64[14] = [0.0; 14], patch: i64 = -1, capacity: i64 = 0, ready: bool = false,
}
struct FillMask { key: f64[31], at: i64, tag_at: i64 = -1 }
// Keep fractional dimensions until layout. The DOM rounds only when
// reporting naturalWidth and naturalHeight. Negative flags denote a raster.
struct ImageSize { w: f64, h: f64, ratio: f64 = 0.0, flags: i64 = -1, failed: bool = false }
struct CssImg { used: bool = true, filter: bool = false, affects_layout: bool = false, source: i32 = -1, next: i64 = -1, url: i64, doc: i64, how: i64 = 0, img: i64 = -1, node: i64 = -1, w: f64 = 0.0, h: f64 = 0.0 }
struct DItem { k: u8, box: i32, f: i32 = -1 }
// A tree of ::view-transition pseudo-elements, over the element it is in.
struct VtTree { root: i32, scope: i32, doc: i64, ghost: bool = false }
// What an old or new pseudo-element shows: a picture, the size of the border
// box it is of, and what of it the picture covers. src is on the page still.
struct VtSize { across: f64, down: f64 }
struct VtShot { node: i32, src: i32 = -1, doc: i64, img: i64 = -1, w: f64, h: f64, ink: Rect = Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 }, empty: bool = false, once: bool = false, whole: bool = false }
// The namespace of the elements that stand for those pseudo-elements.
const NS_VT: i32 = -7;
// The ::picker(select) of a select is a node of its own with this namespace.
// Its parent is the select, which doesn't list it among its children.
const NS_PICKER: i32 = -8;
// The nodes a details element has of its own: what it opens, which is its
// ::details-content, and the summary it shows when it has none.
const NS_DETAILS: i32 = -9;
const NS_LABEL: i32 = -10;
// What a scroll container shows of itself, and the marker of an element in
// one: a ::scroll-marker-group, ::scroll-button(), ::scroll-marker and
// ::column::scroll-marker. See ks_markers.goose.
const NS_MARKERS: i32 = -11;
const NS_BUTTON: i32 = -12;
const NS_MARKER: i32 = -13;
const NS_COLUMN: i32 = -14;
// Items up to f belong to an element that a transition captured.
const DL_CAPTURED: u8 = 7;
struct ZEnt { z: f64, box: i64, order: i32, sc: bool }
struct Img {
    orientation: i64 = 1, raw: i64 = -1,
    w: i64, h: i64, at: i64, room: i64, owner: i64 = -1,
    serial: i64 = 0, written: i64 = 0, dirty_start: i64 = 0, dirty_end: i64 = 0,
    previous_write: i64 = 0, write_y0: i64 = 0, write_y1: i64 = 0,
}
struct GImg { at: i64, w: i64, h: i64, left: i64, top: i64 }
struct GStop { p: f64, c: i64, color: i64 = -1, power: f64 = 1.0 }
struct OpenI { box: i64, x: f64, shift: f64, cont: bool = false }
// Where a line is: its box's content edges, its baseline and extent.
struct LineAt { x0: f64, y0: f64, y: f64, base: f64, a: f64, d: f64, xh: f64, asc: f64, desc: f64 }

struct DebugScope { tmpl: i32, parent: i32, kind: i32, pc_start: i32, pc_end: i32, b0: i32, bn: i32, hops: i32, materialized: bool = false }
struct DebugBind { name: i32, slot: i32, kind: i32, imported: i32 }
struct PausedScope { frame: i32, env: i32, scope_idx: i32, kind: i32, scope_num: i32 = 0, world: i64 = 0 }
struct PageTask { callback: i32, realm: i32, trace: i32 = 0 }
struct HostTimer { id: i64, due: i64, fn_v: Val, interval: i64, live: bool, trace: i32 = 0, realm: i64 = 0 }

root struct Es {
    units: u16[>..] = [],
    recent_text: i32[>..] = [],
    strs: Str[>..] = [], rooms: Room[>..] = [],
    base_atoms: i32[>..] = [], atom_buckets: i32[>..] = [], atom_count: i64 = 0,
    syms: Sym[>..] = [],
    objs: Obj[>..] = [],
    gc_nodes: bool[>..] = [], gc_tree: i64[>..] = [], gc_pixel_next: i64 = 0,
    collections: i64 = 0, heap_peak: i64 = 0, heap_initial: i64 = 0,
    gc_retired: i64 = 0, gc_finish: bool = false,
    gc_byte_next: i64 = 0, gc_floor: i64 = 0, gc_base_objs: i64 = 0,
    gc_base_props: i64 = 0, gc_base_accessors: i64 = 1, gc_base_els: i64 = 0, gc_base_envs: i64 = 0, gc_base_env_vals: i64 = 0,
    gc_base_maptabs: i64 = 0, gc_base_mapents: i64 = 0, map_rehashed: bool = false,
    gc_free: i64 = -1, gc_next: i64 = 0, gc_bytes_min: i64 = 0, gc_started: bool = false,
    gc_strings: bool[>..] = [], gc_str_min: i64 = 1, gc_str_max: i64 = 0, gc_text_size: i64 = 0,
    gc_units_at: i64 = 0, gc_left: TextRange[>..] = [], gc_spans: TextRange[>..] = [], gc_roomy: bool = false,
    gc_spare: i64 = 0, gc_pin: HeapMark = HeapMark {}, gc_pinned: bool = false, gc_tight: bool = false,
    // Strings from here on, and the recycled IDs in text_given from
    // text_given_at on, can come from compiled code. See text_adopt.
    text_seen: i64 = 0, text_given: i64[>..] = [], text_given_at: i64 = 0,
    gc_candidates: i64[>..] = [], gc_text_free: i64[>..] = [], gc_drop: u64[>..] = [],
    gc_host: bool = false,
    gc_susp: i64[>..] = [], gc_await: i64[>..] = [],
    gc_env: i64[>..] = [], gc_tables: i64[>..] = [],
    gc_weak: bool = false, gc_weak_tabs: i64[>..] = [], gc_weak_lists: i64[>..] = [],
    gc_registries: i64[>..] = [],
    gc_weak_heads: dictionary<i64, i64> = dictionary<i64, i64> {},
    gc_weak_edges: WeakEdge[>..] = [],
    gc_owned: RealmRoot[>..] = [],
    // The first same-origin frame can supply an immutable image of the
    // browser's built-in JS. Empty in workers and pages without frames.
    seed_custom: bool = false,
    seed_tried: bool = false, seed_valid: bool = false, seed_hooks: i64 = -1, seed_doc_idx: i64 = -1,
    seed_intrinsics: i32[INTRINSICS] = [-1; INTRINSICS],
    intrinsic_slot: i32[>..] = [],
    installing_realm: i64 = 0,
    builtin_fp: i64 = -1,
    builtin_realm: i64 = 0,
    seed_w_hooks: i64[4] = [-1; 4],
    seed_index: dictionary<u64, i32> = dictionary<u64, i32> {},
    seed_proto_map: dictionary<i64, i64> = dictionary<i64, i64> {},
    seed_objs: Obj[>..] = [], seed_props: SeedProp[>..] = [],
    seed_vals: u64[>..] = [], seed_envs: Env[>..] = [],
    seed_entries: SeedEntry[>..] = [],
    seed_refs: i64[>..] = [], seed_pins: i64[>..] = [],
    seed_obj_dir_len: i64 = 0, seed_env_dir_len: i64 = 0,
    seed_dirs: i32[>..] = [], seed_chunks: i32[>..] = [],
    free_seed_dir: i32 = -1, free_seed_chunk: i32 = -1,
    clean_json: i64 = -1, clean_math: i64 = -1, clean_reflect: i64 = -1,
    gc_templates: TemplateSite[>..] = [], gc_work: i64[>..] = [],
    gc_live: bool[>..] = [], gc_index: i64[>..] = [],
    props: Prop[>..] = [],
    accessors: Accessor[>..] = [],
    field_ic: FieldCache[>..] = [],
    proto_ver: i64 = 1,
    array_proto_ver: i64 = -1,
    regexp_proto_ver: i64 = -1,
    regexp_proto: i64 = -1,
    regexp_ctor_slot: i64 = -1,
    regexp_exec_slot: i64 = -1,
    proto_ic: ProtoCache[>..] = [],
    global_ic: GlobalCache[>..] = [],
    proto_bits: u64[>..] = [],
    scan_proto: i32 = -1,
    scan_proto_ver: i64 = -1,
    scan_proto_tier: i32 = 0,
    dom_map_size_ver: i64 = -1,
    jit_dom_atoms_done: bool = false,
    node_proto_mutated: bool = false,
    dom_doc_ver: i64 = -1,
    dom_doc_prop: i32 = -1,
    dom_doc_getter: i32 = -1,
    base_pmap: PMapSlot[>..] = [],
    pmap_slots: PMapSlot[>..] = [],
    pmap_count: i64 = 0,
    els: u64[>..] = [],
    envs: Env[>..] = [],
    env_gkeys: i64[>..] = [],
    env_vals: u64[>..] = [],
    tmpls: Tmpl[>..] = [],
    tmpl_tier: i16[>..] = [],
    script_literals: i64[>..] = [], // managed name and value operands of scripts
    scripts: ScriptMark[>..] = [], gc_script_next: i64 = 0,
    eval_sites: EvalSite[>..] = [],
    eval_binds: EvalBind[>..] = [],
    script_refs: i32[>..] = [], // word offsets of absolute bytecode operands
    gc_pack_at: i64 = 128,
    // Stable word offsets let the interpreter jump without decoding a stream.
    code: u16[>..] = [],
    wide_base: i32[>..] = [],
    wide_code: i32[>..] = [],
    reductions: Reduction[>..] = [],
    cond_plans: CondPlan[>..] = [],
    leaves: Leaf[>..] = [],
    consts: u64[>..] = [],
    sources: Source[>..] = [],
    src: u8[>..] = [],
    // Where code comes from: the scripts, in order, and the places in src of
    // some of their code, in order.
    srcs: Src[>..] = [],
    src_nl: i64[>..] = [],    // where lines end, of the scripts that has been asked for
    mark_pc: i64[>..] = [],
    mark_pos: i64[>..] = [],
    src_url: i64 = -1,        // of the script to be compiled next
    src_line: i64 = 1,
    syntax_error: i64 = -1,   // what was thrown over the last script that didn't parse
    thrown_pos: i64 = -1,     // of what was thrown last
    src_host: i64 = -1,       // which script the source compiled next belongs to, see script_host

    // Map/Set
    maptabs: MapTab[>..] = [],
    mapents: MapEnt[>..] = [],
    map_buckets: i32[>..] = [],
    map_live: i64 = 0,
    // Promises & jobs
    promises: PromiseRec[>..] = [],
    free_promise: i64 = -1, free_reaction: i64 = -1,
    reactions: Reaction[>..] = [],
    jobs: Job[>..] = [],
    debug_escape: i64 = 0, debug_resume_pc: i64 = -1,
    gesture_at: f64 = 0.0, // when CDP last ran code as if the user had asked for it
    debug_eval: bool = false, debug_silent: bool = false, debug_script: i64 = 0,
    debug_scopes: DebugScope[>..] = [],
    debug_binds: DebugBind[>..] = [],
    debug_tmpl_scopes: dictionary<i64, i64> = dictionary<i64, i64> {},
    debug_bps: dictionary<i64, i64> = dictionary<i64, i64> {},
    debug_step: i64 = 0,
    debug_step_fp: i64 = 0,
    debug_step_file: i64 = -1,
    debug_step_line: i64 = -1,
    debug_step_col: i64 = -1,
    debug_step_pc: i64 = -1,
    debug_skip_once_pc: i64 = -1,
    paused_scopes: PausedScope[>..] = [],
    paused_scope_handles: dictionary<i64, i64> = dictionary<i64, i64> {},
    in_pause_loop: bool = false,
    debug_dyn_seq: i64 = 1000000,
    async_traces: AsyncTrace[>..] = [], async_serial: i32 = 0, async_current: i32 = 0,
    bytes: u8[>..] = [],      // contents of all array buffers
    zero_chunk: u8[>..] = [], // shared zero block for bulk buffer allocation
    loading_prelude: bool = false,
    quiet_tmpls: i64 = 0,     // functions below this are left out of stack traces
    // The documents of one process. Code belongs to world 2r, the page's own,
    // or 2r+1, the isolated world, of realm r.
    realms: Realm[>..] = [],
    realm: i64 = 0,           // the realm that the host is dealing with
    shown: i64 = 0,           // the realm whose document's state is in `doc`, `vw` and so on
    // Place numbers cross the host boundary. Never recycle them, even
    // when an unreachable document releases its internal realm index.
    next_place: i64 = 1, slots: i64[>..] = [],
    place_realm: dictionary<i64, i64> = dictionary<i64, i64> {},
    free_realms: i64[>..] = [],
    out_slot: i64 = 0,        // the place that the last line of output was about
    doc_realm: dictionary<i64, i64> = dictionary<i64, i64> {}, // document node -> its realm
    number_map_key: i64 = 0, // private key for dense number formatting
    sort_key: i64 = 0, // private key for a built-in bulk comparison
    hidden_syms: dictionary<i64, i64> = dictionary<i64, i64> {}, // symbols of the prelude
    web_methods: i64 = -1,    // private stateless bindings shared by all page realms
    // Bound once by the trusted prelude before the first page command.
    dom_watch: i64 = -1, dom_document: i64 = -1,
    has_xml_docs: bool = false,
    prelude: i64 = -1,        // template of the prelude
    parsers: i64[>..] = [],   // stacks of the parsers of documents not shown
    compile_world: i64 = 0,
    world: i64 = 0,           // world of the CDP call under way
    handle_worlds: i64[>..] = [],
    mod_out: i64[>..] = [],   // see compile_module_source
    rejects: i64[>..] = [],   // promises rejected with nothing handling them yet
    rejects_noted: i64 = 0,   // so many of them were there a turn ago
    job_head: i64 = 0,
    // VM
    stack: Val[>..] = [],
    sp: i64 = 0,
    frames: Frame[>..] = [],
    fp: i64 = 0,
    handlers: Handler[>..] = [],
    hp: i64 = 0,
    susp: Suspended[>..] = [],
    saved_stack: Val[>..] = [],
    saved_handlers: Handler[>..] = [],
    exc: Val = Val {},
    // scratch
    tmp: i64[>..] = [],
    buf: u8[>..] = [],
    ubuf: u16[>..] = [],
    vtmp: Val[>..] = [],
    // well-known objects
    global: i64 = -1,
    iso_worlds: dictionary<i64, i64> = dictionary<i64, i64> {},
    iso_world_keys: i64[>..] = [],
    global_lex: dictionary<i64, i64> = dictionary<i64, i64> {},
    global_lex_env: i64 = -1,
    global_const: dictionary<i64, bool> = dictionary<i64, bool> {}, // the keys of consts in global_lex
    eval_code: bool = false, // the next script is the text of an indirect eval
    redeclare: bool = false, // a console can declare a lexical name again
    timers: HostTimer[>..] = [],
    page_tasks: PageTask[>..] = [],
    // At most one screencast capture may wait for a page animation frame.
    cast_params: i64 = -1, cast_id: i64 = -1, cast_due: i64 = -1,
    task_head: i64 = 0,
    timer_seq: i64 = 0,
    no_timers: bool = false,
    now_ms: i64 = 0,
    steps: i64 = 0,
    step_limit: i64 = 0,
    console: u8[>..] = [],
    depth: i64 = 0,
    // regex
    re_code: i32[>..] = [],
    re_progs: i32[>..] = [],
    re_caps: i64[>..] = [],
    re_stack: i64[>..] = [],
    re_s_start: i64 = 0,
    re_s_len: i64 = 0,
    re_end: i64 = -1,
    re_flags: i64 = 0,
    re_back: bool = false,
    re_mods: i64 = 0,    // the flags in force where a pattern is being read
    re_steps: i64 = 0,
    re_depth: i64 = 0,
    re_ncap: i64 = 0,
    re_prog_cache: dictionary<u64, i64> = dictionary<u64, i64> {},
    re_ends: i64[>..] = [],
    re_saved: i64[>..] = [],
    // scratch stacks used with marks across re-entrant calls
    ktmp: i64[>..] = [],
    set_failed: bool = false,
    in_jobs: bool = false,  // a microtask checkpoint is under way
    ba: i64[>..] = [],        // BigInt limbs, see es_bigint
    bb: i64[>..] = [],
    bc: i64[>..] = [],
    bd: i64[>..] = [],
    ibuf: u8[>..] = [],
    jout: u16[>..] = [],
    jind: u16[>..] = [],
    jstk: i64[>..] = [],
    // Revivers can parse more JSON before the outer walk resumes.
    jsources: dictionary<u64, JsonSource> = dictionary<u64, JsonSource> {},
    jkeys: u64[>..] = [],
    seen: dictionary<i64, i64> = dictionary<i64, i64> {},
    seen_gen: i64 = 0,
    // host hooks
    host_obj_cache: dictionary<i64, i64> = dictionary<i64, i64> {},
    random_state: u64 = 88172645463325252,
    // DOM
    nodes: DNode[>..] = [],
    node_ext: DNodeExt[>..] = [],
    free_node_ext: i32 = -1,
    backend_nodes: dictionary<i64, BackendNode> = dictionary<i64, BackendNode> {},
    next_backend: i64 = 1,
    any_dom_inspect: bool = false,
    dom_muts: DomMut[>..] = [],
    forced_pseudo: dictionary<i64, i64> = dictionary<i64, i64> {},
    free_node: i64 = -1, free_attr: i64 = -1, gc_node_next: i64 = 0,
    attrs: DAttr[>..] = [],
    doc: i64 = -1,
    trimmed_doc: i64 = -1,
    dom_ver: i64 = 0,
    doc_tags_bloom: u64 = 0,
    doc_attrs_bloom: u64 = 0,
    any_on_attr: bool = false,
    element_ver: i64 = 0, // element inserted or removed, including moves between parents
    render_all: i64 = 0,   // last change that may affect any document
    scroll_seq: i64 = 0,   // how often anything was scrolled
    render_tree: i64 = 0,  // last mutation in any connected document
    cls_pool: i64[>..] = [],       // elements' class names as atoms
    bl_nodes: i64[>..] = [],       // the elements above the one being styled, from the top
    bl_bits: i64[>..] = [],        // and per one, a filter of the names of it and those above
    bl_tmp: i64[>..] = [],
    bl_ver: i64 = -1,
    sd_full: bool = true,          // must every style be worked out again?
    sd_nodes: i64[>..] = [],       // if not, the elements whose subtrees must
    sd_inc: bool = false,
    sd_styles: i64 = 0,            // how many styles the last whole pass made          // a pass of only those is under way
    sd_cvals: i64 = 0,             // how many computed values the last whole pass made
    sx_struct: i64 = 0,            // what selectors so far look at: where elements are among their siblings
    sx_reverse: bool = false,      // :last-child and other indices counted from the end
    sx_nth_rev: bool = false,      // :nth-last-child / :nth-last-of-type beyond plain :last-child/:last-of-type
    sx_last_type: bool = false,    // :last-of-type / :only-of-type / :nth-last-of-type
    sx_empty: bool = false,        // a text edit can affect :empty
    sx_auto_dir: bool = false,     // a descendant can set an ancestor's direction
    sx_struct_up: bool = false,    // and that above the one they're of
    sx_sib: bool = false,          // siblings before
    sx_has: i64 = 0,               // what is under (:has()), and in what is said of it
    sx_in_has: i64 = 0,
    sx_feats: i64 = 0,
    sx_key: i64 = -1,              // the compound's name, class or id (or attribute) that says most
    sx_key_rank: i64 = 0,
    has_feat: dictionary<i64, bool> = dictionary<i64, bool> {},   // the names, classes and ids
    has_attr: dictionary<i64, bool> = dictionary<i64, bool> {},   // the attributes
    has_any: bool = false,         // anything, as far as can be told
    has_struct: bool = false,      // where elements are among their siblings
    has_gate_mask: i64 = 0,        // dynamic pseudo-state gates inside :has()
    has_rel_sib: bool = false,     // any :has() uses + or ~ relative combinator
    has_subj_feat: dictionary<i64, bool> = dictionary<i64, bool> {}, // tag/class/id on ungated :has() subject
    has_subj_attr: dictionary<i64, bool> = dictionary<i64, bool> {}, // attr on ungated :has() subject
    has_subj_any: bool = false,    // an ungated :has() subject has no tag/class/id/attr guard
    sx_has_ungated: i64 = 0,       // parser scratch: count of unconsumed ungated :has() in current compound
    sx_style_attr: bool = false,   // the style attribute
    sx_nth_of: bool = false,       // siblings' other traits
    focus: i64 = -1,
    focus_seen: bool = false, // is it :focus-visible?
    focus_line: dictionary<i64, i64> = dictionary<i64, i64> {}, // it and what it is shown in
    focus_line_of: i64 = -1, focus_line_ver: i64 = -1,
    // The scroll marker or button that has the focus, the pointer on it, or is
    // held down. The element it belongs to is in `focus` and so on.
    focus_part: i64 = -1, hover_part: i64 = -1, press_part: i64 = -1, hit_part: i64 = -1,
    part_list: i64[>..] = [],
    any_parts: bool = false, // may a page have scroll markers?
    any_column: bool = false, // does a page's rule name ::column?
    part_owner: i64 = -1, part_side: i64 = -1, part_now: i64 = -1, part_ask: bool = false, // which one is matched
    hover: i64 = -1,
    hover_end: i64 = -1,    // a select around what's hovered that isn't: that is in its picker
    pressed: i64 = -1,      // what a pointer is held down on, and the same for it
    pressed_end: i64 = -1,
    uses_active: bool = false,
    protos: dictionary<i64, i64> = dictionary<i64, i64> {},
    sel: i32[>..] = [],
    sel_cache: dictionary<i64, i64> = dictionary<i64, i64> {},
    sel_names: i64[>..] = [], // source and class tokens held by compiled selectors
    sel_out: i64[>..] = [],
    h: Hs = Hs {},
    hp_stack: i64[>..] = [],
    hp_fmt: i64[>..] = [],
    hp_fmt_tags: dictionary<i64, i64> = dictionary<i64, i64> {}, // their start tags' attributes, once a script may have changed them
    hp_tmodes: i64[>..] = [],
    hp_seen: i64[>..] = [],
    hp_into: Into[>..] = [],
    hp_moved: i64[>..] = [],
    hp_text: i64 = -1, // the text node that the source at hand goes on with
    hp_marks: Mark[>..] = [], hp_marked: i64 = -1, // the markers of <template for> inside this node
    hp_simple: bool = false, // nothing in the page is told of nodes that go
    hp_event: i64[2] = [-1; 2],     // the nodes that a paused parse is about
    hp_rules: i64 = -1,             // the sanitizer's list, during a parse (h_rule)
    hp_judged: bool = false, hp_keep: i64[>..] = [], hp_tag_ns: i64 = 0, // its answer for the start tag at hand
    hp_shadowmode: i64 = -1, hp_shadowregistry: i64 = -1, hp_for: i64 = -1,
    hp_options: i64[>..] = [],      // open <option>s, while a <selectedcontent> can show one
    any_content: bool = false,      // is there a <selectedcontent>?
    // Only the exceptional non-ancestor associations from full HTML parses.
    parser_form: dictionary<i64, i64> = dictionary<i64, i64> {},
    parser_opened: i64[>..] = [], // the open details elements that the parser made since a page last heard
    any_details: bool = false,
    parser_radios: dictionary<i64, i64> = dictionary<i64, i64> {}, // the checked button of each group
    parser_form_pairs: ParserForm[>..] = [],
    hp_observe: bool = false,
    hp_slots: bool = false,
    hp_custom: bool = false, // registered elements may run constructors during this feed
    hp_tag: i64 = -1,
    hp_prebuilt: i64 = -1,
    hp_changes: ParseChange[>..] = [],
    hp_lines: i64 = 0,
    hp_nb: u16[>..] = [],
    hp_vb: u16[>..] = [],
    hp_an: i64[>..] = [],
    hp_av: i64[>..] = [],
    hp_scripting: bool = true,
    hp_annotation: i64 = -1, hp_encoding: i64 = -1, hp_color: i64 = -1, hp_face: i64 = -1, hp_is: i64 = -1, hp_autofocus: i64 = -1,
    doc_quirks: bool = true,
    doc_lang: i64 = -1,
    slot_pool: i64[>..] = [],
    doc_limited: bool = false, // the document's doctype is nearly one for quirks mode
    tag_codes: dictionary<i64, i64> = dictionary<i64, i64> {},
    svg_tags: dictionary<i64, i64> = dictionary<i64, i64> {},
    svg_attrs: dictionary<i64, i64> = dictionary<i64, i64> {},
    ents: dictionary<i64, i64> = dictionary<i64, i64> {},
    ents_ready: bool = false,
    start_ticks: i64 = 0,
    // page
    out: u8[>..] = [],          // pending output lines
    wire_ids: i64[>..] = [], // recent long command strings
    wire_text: u16[>..] = [], // transient input for the command parser
    inq: u8[>..] = [],          // input lines that arrived during a dialog
    handles: Val[>..] = [],     // remote objects
    handle_group: i64[>..] = [],
    awaits: Await[>..] = [],
    collected_awaits: i64[>..] = [],
    cdp_scripts: dictionary<i64, i64> = dictionary<i64, i64> {}, // pending template -> execution context and world parity
    fn_cache: dictionary<i64, i64> = dictionary<i64, i64> {},
    exc_seq: i64 = 0,
    dialog_text: i64 = -1,
    shadow_sheets: dictionary<i64, i64> = dictionary<i64, i64> {}, // the same, by shadow root
    css_flow: bool = false,
    hbuf: u16[>..] = [], hint_tags: dictionary<i64, i64> = dictionary<i64, i64> {}, hint_known: dictionary<i64, i64> = dictionary<i64, i64> {}, hint_pool: CssHint[>..] = [],   // see ks_hints
    sub_node: i64 = -1, sub_taint: bool = false, sub_deep: i64 = 0,   // for attr()
    names_used: dictionary<i64, i64> = dictionary<i64, i64> {},   // every id and name an element has had, and its first IdHolder
    id_holders: IdHolder[>..] = [],
    keyframes: dictionary<i64, i64> = dictionary<i64, i64> {},   // @keyframes bodies by name
    try_values: CVal[>..] = [],
    try_last: dictionary<i64, TryResult> = dictionary<i64, TryResult> {},
    remembered_sizes: RememberedSize[>..] = [],
    try_pending: TryResult[>..] = [],
    // The fallbacks that anchored() containers had at the last layout.
    cq_tried: dictionary<i64, TryResult> = dictionary<i64, TryResult> {},
    position_before: PositionBefore[>..] = [],
    try_rules: dictionary<i64, i64> = dictionary<i64, i64> {},   // @position-try bodies by (root, name)
    css_discrete: bool = false,  // a transition may need the previous box
    css_motion: bool = false,  // some style animates or transitions
    layout_struct_dirty: bool = true, // DOM tree or layout-relevant HTML attr changed since layout_pass
    css_over: dictionary<i64, i64> = dictionary<i64, i64> {},    // motion key -> declarations of its running animations
    motion_base: dictionary<i64, MotionBase> = dictionary<i64, MotionBase> {}, // node -> pre-overlay base style for fast visual motion ticks
    jit_fl_pver: i64 = -1, jit_fl_realms: i64 = -1, jit_fl_bits: i64 = 0,
    jit_meta_gen: i64 = -1, jit_meta_world: i64 = -1, jit_meta_pver: i64 = -1, jit_meta_apver: i64 = -1,
    jit_meta_realms: i64 = -1, jit_meta_code: i64 = -1, jit_meta_tmpls: i64 = -1, jit_meta_names: i64 = -1,
    jit_meta_doc_wrap: i64 = -2, jit_meta_doc_prop: i64 = -2, jit_meta_doc_ver: i64 = -1, jit_meta_map_ver: i64 = -1,
    jit_meta_protos: i64 = -1, jit_meta_doc: i64 = -2, jit_meta_watch: i64 = -2, jit_meta_quiet: i64 = -1,
    jit_meta_floor: i64 = -1, jit_meta_dmg: i64 = -1, jit_meta_auto: i64 = -1, jit_meta_node_mut: bool = false,
    jit_live_objs: i64 = -1, jit_live_props: i64 = -1, jit_live_els: i64 = -1,
    jit_live_envs: i64 = -1, jit_live_env_vals: i64 = -1, jit_live_mapents: i64 = -1,
    jit_live_accessors: i64 = -1, jit_live_strs: i64 = -1,
    svg_boxes: dictionary<i64, SvgBox> = dictionary<i64, SvgBox> {}, svg_boxing: i64 = 0, // node * 2 + whether with strokes -> its box, while some are worked out
    svg_using: dictionary<i64, i64> = dictionary<i64, i64> {}, // elements shown through <use> at the moment
    svg_motion: dictionary<i64, i64> = dictionary<i64, i64> {}, // node -> sampled x, y, dx, dy, startOffset, class, motion matrix, points, gradient transform, viewBox and filter values
    pseudo_prev: dictionary<i64,i64> = dictionary<i64,i64> {}, // previous values for generated boxes
    pseudo_motion: bool = false,
    starting_rules: dictionary<i64,i64> = dictionary<i64,i64> {},
    include_starting: bool = false, matched_starting: bool = false,
    anim_watch: dictionary<i64,i64> = dictionary<i64,i64> {}, // dynamic keyframe targets: 0 clean, 1 queued
    anim_restyle: i64[>..] = [],
    css_moving: i64[>..] = [],              // elements with an animation-name
    css_slot: dictionary<i64, i64> = dictionary<i64, i64> {},    // node -> its place in css_base
    anim_slot: dictionary<i64, i64> = dictionary<i64, i64> {}, anim_base: CVal[>..] = [], anim_new: i64[>..] = [],   // what elements' animations were, and whose are not
    css_base: CVal[>..] = [],               // styles before animations, to see transitions by
    css_prev: CVal[>..] = [],               // every style of the last pass
    css_held: bool[>..] = [],               // whether a place holds a style
    css_moves: CssMove[>..] = [],           // values that changed under a transition
    quirk_top: bool = false,  // inside quirks mode's body top margin
    quirks: bool = false,     // the document has no doctype
    adopted: i64 = -1,          // text of the adopted style sheets
    img_size: dictionary<i64, ImageSize> = dictionary<i64, ImageSize> {},
    targets: dictionary<i64, i64> = dictionary<i64, i64> {}, // each realm's :target, an ID or -2 minus the indicated node
    ns_uris: i64[>..] = [], // namespaces from the seventh on, as atoms
    vw: f64 = 1280.0,
    vh: f64 = 720.0,
    dpr: f64 = 1.0,
    mobile: bool = false,
    print: bool = false,
    paginating: bool = false,
    page_min_h: f64 = 0.0,
    pdf_alpha: bool[256] = [false; 256],
    page_settings: PrintSettings = PrintSettings {},
    page_sheets: PrintSheet[>..] = [],
    page_constraints: PageConstraint[>..] = [],
    page_boxes: PageBox[>..] = [],
    page_bands: PageBand[>..] = [],
    dark: bool = false,
    reduced: bool = false,
    media_type: i64 = -1,
    contrast: i64 = 0,
    forced_colors: bool = false,
    reduced_transparency: bool = false,
    inverted_colors: bool = false,
    doc_sx: f64 = 0.0,
    // placing boxes: the scrollers along each axis, and sticky positioning
    stx: i64 = -1,
    sty: i64 = -1,
    unstuck: i64 = 0,
    pct_miss: i64 = 0,        // how many such percentages were met
    // what holds fixed boxes, if not the viewport, and its clip
    fcb: i64 = -1,
    fclip: i64 = 0,
    saw_sticky: bool = false,
    anchoring: Anchoring = Anchoring {},
    anchor_uses: AnchorUse[>..] = [],
    anchor_vals: bool = false,
    has_anchor_names: bool = false,
    anchor_names: AnchorName[>..] = [],
    anchor_last: dictionary<i64, i64> = dictionary<i64, i64> {}, // name -> its last entry
    anchor_names_kept: bool = false,  // boxes are being placed, so the list stays right
    anchor_names_listed: bool = false,
    doc_sy: f64 = 0.0,
    anchors: ScrollAnchor[>..] = [],
    snaps: SnapState[>..] = [],
    snap_ports: SnapPort[>..] = [], snap_areas: SnapArea[>..] = [], snap_ties: SnapTie[>..] = [], snap_last: i64 = 0, starts: SnapStart[>..] = [], has_scroll_start: bool = false,
    snap_ver: i64 = -1, snap_doc: i64 = -1,
    doc_w: f64 = 0.0, doc_back: bool = false, doc_up: bool = false,
    icb: Rect = Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 },
    ext_l: f64 = 0.0, ext_t: f64 = 0.0, ext_tf: i64 = -1,   // how far left and up what is being placed reaches, in that transform
    doc_h: f64 = 0.0,
    rect_flat: bool = false, // rectangles come as they are before transforms
    rect_out: f64[>..] = [],
    tforms: TForm[>..] = [],
    cur_tf: i64 = -1,
    form3: Form3[>..] = [], tm3: f64[16] = [0.0; 16], org_z: f64 = 0.0, tm_motion: bool = false,
    shape_from: bool = false, shape_x: f64 = 0.0, shape_y: f64 = 0.0,
    scene: i64 = -1, scene_now: i64 = -1, planes: i64[>..] = [], plane_z: f64[>..] = [], plane_at: i64[>..] = [], dl2: DItem[>..] = [],
    tm: f64[6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],   // the matrix last worked out
    // style
    css_ids: dictionary<i64, i64> = dictionary<i64, i64> {},     // property atom -> id
    css_short: dictionary<i64, i64> = dictionary<i64, i64> {},   // shorthand atom -> code
    css_colors: dictionary<i64, i64> = dictionary<i64, i64> {},
    css_names: i64[>..] = [],
    css_types: u8[>..] = [],
    css_worded: bool[>..] = [],       // properties whose keywords are in css_words
    css_words: dictionary<i64, i64> = dictionary<i64, i64> {},   // property << 32 | word
    css_inh: bool[>..] = [],
    css_inh_list: i32[>..] = [],
    css_init: CVal[>..] = [],
    vt: VTok[>..] = [],
    decls: CssDecl[>..] = [],
    rules: CssRule[>..] = [],
    lazy_decls: CssLazyBody[>..] = [],
    cur_sheet_text: i64 = -1,
    sheets: CssSheet[>..] = [],
    have_quirks_css: bool = false,
    sheet_by_str: dictionary<i64, i64> = dictionary<i64, i64> {},
    inline_count: i64 = 0, inline_next: i64 = 256, inline_units: i64 = 0,
    inline_by_str: dictionary<i64, i64> = dictionary<i64, i64> {},
    layers: CssLayer[>..] = [],
    css_fonts: CssFontRule[>..] = [],
    layer_uses: CssLayerUse[>..] = [],
    named_rules: CssNamedRule[>..] = [],
    // the rules in es.act by what they ask of an element: the first with a
    // key, and for each rule the next
    rule_first: dictionary<i64, i64> = dictionary<i64, i64> {}, rule_next: i64[>..] = [], rule_pes: dictionary<i64, i64> = dictionary<i64, i64> {},
    rule_stale: bool = true,
    // container queries: the one being read, the sizes of containers (node,
    // width, height) at the last layout, and the one being asked
    conts: CssCont[>..] = [], css_cont: i64 = -1, cq_used: bool = false, cq_self: bool = false, cq_again: bool = false, cq_list: f64[>..] = [], cq_at: dictionary<i64, i64> = dictionary<i64, i64> {},
    scopes: CssScope[>..] = [], css_scope: i64 = -1, cur_sheet_owner: i64 = -1,
    part_target_root: i64 = -1, part_matched_host: i32 = -1, quirks_color_prop: bool = false,
    font_vars: i64[>..] = [],
    over_d0: i64 = 0, over_dn: i64 = 0, mq_node: i64 = -1, css_moves_at: i64 = 0, css_base_was: CVal[>..] = [], css_held_was: bool[>..] = [],
    css_known: dictionary<i64, i64> = dictionary<i64, i64> {},    // properties only the prelude knows
    rule_cand: i64[>..] = [],
    pe_b_c_act: i32[>..] = [],
    pe_a_c_act: i32[>..] = [],
    named_use: i64[>..] = [],      // active keyframes, counter styles, page and position-try rules
    named_roots: i64[>..] = [],    // tree root of each active named rule
    css_seq: i64 = 0,
    named_at: dictionary<i64, i64> = dictionary<i64, i64> {},    // strength of each active named rule
    hints: CssHint[>..] = [],      // presentational hints of the element being styled
    sel_ns: i64[>..] = [],      // the prefixes declared in the sheet being read, and their namespaces
    sel_anchor: i64 = -1, sel_ns_any: i64 = -1, sel_ns_open: bool = false,
    imp_props: i64[>..] = [],      // properties an !important declaration sets on it
    cur_imp: bool = false,
    cur_at: i64 = 0, cur_key: i64 = 0, cur_root: i32 = -1, cur_host: i32 = -1,   // the place in mlist of the rule being applied, its key, tree root and ::part host
    ilist: i64[>..] = [], ikeys: i64[>..] = [],     // places in mlist, in order for !important
    ua_sheet: i64 = -1, ua_quirks: i64 = -1, ua_math: i64 = -1,
    has_math: bool = false,      // some element is MathML
    ua_selectors: i64 = 0, ua_layers: i64 = 0, ua_conts: i64 = 0, ua_scopes: i64 = 0,
    sheet_limit: i64 = 256, selector_limit: i64 = 65536,
    sheet_units: i64 = 0, sheet_unit_limit: i64 = 524288,
    act: ActRule[>..] = [],
    mlist: i64[>..] = [],       // matched rules of the element being styled
    mkeys: i64[>..] = [],
    mroots: i32[>..] = [],
    mhosts: i32[>..] = [],
    styles: Style[>..] = [],
    style_ext: StyleExtra[>..] = [],
    motion_values: MotionValue[>..] = [],
    motion_inherits: bool[>..] = [], track_inheritance: bool = false,
    cvals: CVal[>..] = [],
    axis_styles: AxisStyles[>..] = [], axis_box: i64 = -1, horizontal_root: i64 = -1, span_lo: f64 = 0.0, span_hi: f64 = 0.0, top_floats: i64 = 0, axis_lr: bool = false, axis_sideways: bool = false,
    shared_at: dictionary<i64, i64> = dictionary<i64, i64> {},
    shared_styles: SharedStyle[>..] = [],
    shared_rules: i64[>..] = [],
    sh_cache_gen: i64 = 1,
    node_dependent: bool = false,
    cvars: CssVar[>..] = [],
    root_vars: i64 = -1,
    root_var_at: dictionary<i64, i64> = dictionary<i64, i64> {},
    told_vars: CssVar[>..] = [], told_styles: Style[>..] = [], told_pseudo: dictionary<i64, i64> = dictionary<i64, i64> {}, css_told: bool = true, told_same_arena: bool = false, told_changed: i32[>..] = [], kept_seen: i64[>..] = [], css_easing: i64[>..] = [],  // the styles when motion() was last asked; elements with transitions
    // styles of pseudo-elements only script asks for, by 65536 * style + name
    // Generated boxes share their DOM node but have independent sizes and insets.
    pseudo_boxes: dictionary<i64, i64> = dictionary<i64, i64> {},
    style_pes: dictionary<i64, i64> = dictionary<i64, i64> {},
    // registered custom properties: those read, the places of those in effect,
    // those script registers, and what counts
    css_regs: CssReg[>..] = [], reg_use: i64[>..] = [], reg_js: CssReg[>..] = [], regs: CssReg[>..] = [], reg_at: dictionary<i64, i64> = dictionary<i64, i64> {}, reg_st: i64 = -1,
    css_funcs: CssFunc[>..] = [], css_fparams: CssFuncParam[>..] = [], func_use: i64[>..] = [], func_roots: i64[>..] = [], funcs: dictionary<i64, i64> = dictionary<i64, i64> {},
    fn_frames: CssFnFrame[>..] = [], fn_locals: CssFnLocal[>..] = [], fn_frame: i64 = -1, fn_scope: i64 = -1, re_resolving_font_vars: bool = false,
    rand_cache: dictionary<i64, f64> = dictionary<i64, f64> {},
    rand_fn_seq: i64 = 0, rand_hyp_node: i64 = 0, rand_prop: i64 = -1, rand_idx: i64 = 0, rand_early_idx: i64 = 0, rand_item_idx: i64 = 0, rand_pe: i64 = 0,
    dep_stack: CssDep[>..] = [],
    attr_chain: i64[>..] = [], attr_cycle: i64 = -1,
    sub_units: u8 = 0, sub_image: bool = false,
    cvup: i64 = -1,
    style_ver: i64 = -1,
    root_fs: f64 = 16.0, root_st: i64 = -1, root_custom_scrollbar: bool = false, font_unit_used: bool = false,
    // whose fonts, line height and siblings units and functions speak of
    cx_st: i64 = -1, cx_lh: i64 = -1, cx_node: i64 = -1,
    fs_base: f64 = 16.0, cx_zoom: f64 = 1.0, // cx_zoom: how much bigger than they say lengths are to be
    cx_size: f64 = 0.0, // size in the current calc-size() calculation
    // fonts
    faces: Face[>..] = [],
    fdata: u8[>..] = [],
    gids: dictionary<i64, i64> = dictionary<i64, i64> {},
    advs: dictionary<i64, f64> = dictionary<i64, f64> {},
    kerns: dictionary<i64, i64> = dictionary<i64, i64> {},   // face, left, right glyph -> font units
    generic_standard: i64 = 1, generic_cursive: i64 = 1, generic_fantasy: i64 = 1, generic_math: i64 = 1,
    generic_fixed: i64 = 2, generic_serif: i64 = 1, generic_sans: i64 = 0,
    face_of: dictionary<i64, i64> = dictionary<i64, i64> {}, // of a font-family list, weight and style
    web_fonts: WebFont[>..] = [],
    links: FaceLink[>..] = [],
    font_ranges: i64[>..] = [],
    shown_by: dictionary<i64, i64> = dictionary<i64, i64> {},
    face_insts: FaceInst[>..] = [], var_coords: f64[>..] = [], axis_asks: AxisAsk[>..] = [], axis_faces: dictionary<i64, i64> = dictionary<i64, i64> {},
    font_axes: dictionary<i64, FontAxes> = dictionary<i64, FontAxes> {}, font_asks: FontAsk[>..] = [], has_opsz: bool = false, has_axis_subs: bool = false,
    looks: i64[>..] = [],
    wpix: i64[>..] = [], whuf: i64[>..] = [], wtab: i64[>..] = [], wcache: i64[>..] = [], ypix: u8[>..] = [], vpc: i64[>..] = [], vpp: i64[>..] = [], // reading WebP images
    gv_x: f64[>..] = [], gv_y: f64[>..] = [], gv_t: f64[>..] = [],
    // layout
    layout_ver: i64 = -1,
    flow_inline: bool = false,
    box_inherited: bool = false,
    flow_ver: i64 = -1, flow_node: i64 = -1, // candidate for retaining the box tree
    flow_base: i64 = -1, // layout version before the edit
    flow_edit: i64 = 0, // -1 after a removal, 1 for a text edit or replacement
    flow_reuse: bool = false, flow_checked: bool = false,
    placement_pending: bool = false,
    placed_absolute: bool = false,
    anchor_frags: i64[>..] = [],
    flow_frags: i64 = 0, flow_text: i64 = 0,
    layout_seq: i64 = 0,        // counts layouts
    dl_ver: i64 = -1,
    // What's selected, to be painted as that: which of a text's or a text
    // control's units, by node.
    // what is in the top layer, the lowest first; those of it that would show
    top_sources: dictionary<i64, i64> = dictionary<i64, i64> {},
    tops: i64[>..] = [], tops_shown: dictionary<i64, i64> = dictionary<i64, i64> {},
    inner_sel: bool = false,
    // the lines left before a box is cut short, and the last of those
    clamp: LineClamp = LineClamp {},
    hi_at: dictionary<i64, i64> = dictionary<i64, i64> {}, hi_spans: HighlightSpan[>..] = [],
    hi_measured: i64 = -1, hi_walk: i64[>..] = [], hi_pe: i64 = -1, hi_used: bool = false, hi_recolor: bool = false,
    hi_cached: dictionary<i64, i64> = dictionary<i64, i64> {}, hi_styles: HighlightStyle[>..] = [],
    sel_at: dictionary<i64, i64> = dictionary<i64, i64> {}, sel_lo: i64[>..] = [], sel_hi: i64[>..] = [],
    damage_clock: i64 = 0, damage_samples: PaintSample[>..] = [],
    rough_rects: Rect[>..] = [], rough_order: i64[>..] = [],
    boxes: LBox[>..] = [],
    b_edges: BoxEdges[>..] = [],
    b_lay: BoxLay[>..] = [], turn_memos: TurnMemo[>..] = [], turn_last: i32[>..] = [], lay_memos: LayMemo[>..] = [], lay_last: i32[>..] = [], lay_debt: i32[>..] = [], lay_depth: i64 = 0, lay_owed: bool = false, lay_paying: i64 = -1,
    b_ext: BoxExt[>..] = [],
    frags: Frag[>..] = [],
    ruby_lines: RubyLine[>..] = [],
    ruby_atoms: i32[>..] = [],
    overflow_cuts: TextCut[>..] = [],
    flt: Flt = Flt {}, fpx: f32[>..] = [], fx_hot: bool = false, fxr: FxR[>..] = [], fxn: f64[>..] = [], fx_lin: f64[>..] = [], fx_gam: f64[>..] = [], fx_perm: i64[>..] = [], fx_grid: f64[>..] = [],
    tile_cut: Cut = Cut {},
    grid_lines: f64[>..] = [],
    lane_slots: LaneSlot[>..] = [], lane_tracks: LaneTrack[>..] = [],
    subs: SubGrid[>..] = [], sub_at: f64[>..] = [], gn_sub: i64 = -1,
    tinfo: TInfo[>..] = [], tcells: GItem[>..] = [], trows: i64[>..] = [], tcols: i64[>..] = [], tedge: TEdge[>..] = [], tlines: f64[>..] = [], tc: TCol[>..] = [],
    col_deep: i64 = 0, col_lines: ColLine[>..] = [], col_atoms: i64[>..] = [], col_runs: ColRun[>..] = [], slices: Slice[>..] = [],
    flex_stacks: FlexStack[>..] = [], stack_base: i64 = 0,
    lane_h: f64 = 0.0, grid_cap: f64 = -1.0, lane_root: i64 = -1,
    cut_units: ColUnit[>..] = [], cut_clones: ColClone[>..] = [], clone_path: ColClone[>..] = [], clone_base: i64 = 0, cut_next: bool = false, cuts: ColCut[>..] = [], cut_m: i64 = 0, cut_n: i64 = 0, cut_per_page: i64 = 0, cut_stride: f64 = -1.0, cut_lead: f64 = 0.0, cut_first: f64 = 0.0, cut_last: f64 = 0.0, cut_pitch: f64 = 0.0, cut_top: f64 = 0.0, cut_h: f64 = 0.0,
    has_text_trim: bool = false, has_deco_clone: bool = false, clone_up: i64 = -1, clone_extra: f64 = 0.0, clone_from: f64 = 0.0, clone_edge: f64 = 0.0, clone_foot: f64 = 0.0, has_gap_rules: bool = false,
    math_names: dictionary<i64, i64> = dictionary<i64, i64> {}, math_fit: MathFit = MathFit {}, math_fits: dictionary<i64, MathFit> = dictionary<i64, MathFit> {}, // box -> how it was last stretched
    math_cores: dictionary<i64, i64> = dictionary<i64, i64> {}, math_ops: dictionary<i64, MathOp> = dictionary<i64, MathOp> {}, // box -> what math_core and math_op said
    math_dom: i64 = -1, math_style: i64 = -1, // the versions those are of
   
    math_kids: MathKid[>..] = [], math_marks: MathMark[>..] = [], math_tmp: MathMark[>..] = [],
    gap_boxes: GapBox[>..] = [], gap_edges: f64[>..] = [], gap_cells: u8[>..] = [], gap_lines: f64[>..] = [],
    has_emphasis: bool = false,
    has_scroll_snap: bool = false,
    has_interactivity: bool = false,   // a page's styles say what is inert
    has_vt_rule: bool = false,
    w_base_select: i64 = -1, // the word `base-select`
    vt_rules_read: i64 = 0,
    framed_sizes: bool = false,     // does a document size the frame it is in?
    keep_bits: dictionary<i64, i64> = dictionary<i64, i64> {},
    ltext: u16[>..] = [],
    // The last long wrapped textarea. No references into the JS heap.
    area_text: u16[>..] = [], area_breaks: i32[>..] = [],
    area_font: i64 = -1, area_gen: i64 = -1,
    area_size: f64 = 0.0, area_spacing: f64 = 0.0, area_width: f64 = 0.0,
    items: LItem[>..] = [],
    // see ks_bidi
    bd_c: i64[>..] = [], bd_t: i64[>..] = [], bd_w: i64[>..] = [], bd_l: i64[>..] = [], bd_m: i64[>..] = [], bd_i: i64[>..] = [],
    bd_s: i64[>..] = [], bd_k: i64[>..] = [], bd_p: i64[>..] = [], bd_x: i64[>..] = [], bd_v: i64[>..] = [], bd_open: i64[>..] = [], bd_out: LItem[>..] = [],
    floats: FloatB[>..] = [],
    shape_edges: f64[>..] = [],      // x0, y0, x1, y1 of each edge, downwards
    fl_mark: i64 = 0,
    bfc_x: f64 = 0.0,
    bfc_y: f64 = 0.0,
    ruby_clearance: f64 = 0.0, // room above the first line within this formatting context
    fx: FlexI[>..] = [],
    gt: GTrack[>..] = [],
    gi: GItem[>..] = [],
    gn: GName[>..] = [], gn_at: i64 = -1, gn_col: bool = false,
    gar: GArea[>..] = [],
    gstack: i64[>..] = [], ih: f64 = -1.0, gap_px: u8[>..] = [], free_box: i64 = -1, grid_of: i64 = -1, grid_in: f64 = -1.0, stretch_box: i64 = -1, stretch_h: f64 = 0.0, band_deep: i64 = 0, fill_box: i64 = -1, fill_w: f64 = 0.0, fill_h: f64 = 0.0, pad_shim_box: i64 = -1, pad_shim_top: f64 = 0.0, pad_shim_bot: f64 = 0.0, ginfo: GInfo[>..] = [], gsz: f64[>..] = [], gabs: GAbs[>..] = [], gt_total: f64 = 0.0,
    gocc: i64[>..] = [],
    clips: Clip[>..] = [],
    escaped_extents: ScrollExtent[>..] = [],
    dl: DItem[>..] = [],
    paint_next: i32[>..] = [], // fragment links for the current inline paint walk
    zl: ZEnt[>..] = [],
    opens: OpenI[>..] = [],
    il_ws: bool = true,
    // painting
    segs: f64[>..] = [],
    gl_flag: i64[>..] = [],
    gl_x: f64[>..] = [],
    gl_y: f64[>..] = [],
    acc: f64[>..] = [],
    // WebGL ownership is weak. Only the page engine drains the release queue.
    gl_owners: i64[>..] = [], gl_release: i64[>..] = [],
    cv_num: f64[>..] = [], cv_cov: f64[>..] = [], cv_run: f64[>..] = [], cv_pts: f64[>..] = [], // canvas
    gcache: dictionary<i64, i64> = dictionary<i64, i64> {},
    gimgs: GImg[>..] = [],
    gcov: u8[>..] = [],
    sh_on: bool = false,   // glyphs go to sh_buf, for a shadow
    sh_x: i64 = 0, sh_y: i64 = 0, sh_w: i64 = 0, sh_h: i64 = 0,
    sh_buf: f64[>..] = [],
    sh_tmp: f64[>..] = [],
    gaps: f64[>..] = [],   // where an underline makes room for letters, in pairs
    gstops: GStop[>..] = [],
    gcolors: Col[>..] = [],
    capture_peak: i64 = 0, // RGB bytes since the last screenshot trim
    fb: u8[>..] = [],
    fb_at: i64 = 0,    // start of the active layer in the RGB stack
    fb_clean_bg: i64 = -1, // solid opaque bg color when es.fb[0..] is still untouched, else -1
    la: u8[>..] = [],         // alpha of the layer; the framebuffer itself is opaque
    la_at: i64 = 0,    // start of the active layer in the alpha stack
    scan_row: u8[>..] = [], scan_row_bg: i64 = -1,
    bg_stripe: u8[>..] = [], bg_stripe_color: i64 = -1,
    alpha_op: f64 = -1.0, alpha_lut: u8[256] = [0; 256],
    fill_ink: i64[4] = [0; 4],
    fill_tag_at: i64 = -1,
    frame_ready: bool = false, frame_allow: bool = false, frame_partial: bool = false,
    frame_direct: bool = false, frame_item_clip: bool = false,
    frame_bounds_item: i64 = -1, frame_lb: f64[4] = [0.0; 4],
    frame_layer_idx: i64 = -1, frame_rev: i64 = -1, frame_rslot: i64 = -1,
    profile_canvas_paint: bool = false, profile_canvas_parts: i64[6] = [0; 6],
    frame_key: f64[6] = [0.0;6], frame_layers: FrameLayer[>..] = [],
    frame_clip: InkRect = InkRect {}, frame_damage: InkRect[>..] = [],
    record_spans: bool = false, span_failed: bool = false, span_ready: bool = false,
    span_count: i64 = 0, span_change: i64 = -1, spans: PaintSpan[>..] = [],
    span_image_count: i64 = 0, span_images: SpanImage[>..] = [],
    span_bg: i64 = 0, span_width: i64 = 0, span_height: i64 = 0,
    scene_capture: i64 = -1, // which capture owns the saved PNG bands
    scene_rows: u8[>..] = [], // one bounded opaque surface for negotiated scroll strips
    idat_crc: i64 = -1,
    png_bands: PngBand[>..] = [], png_saved: u8[>..] = [],
    png_b64: u8[>..] = [], png_b64_ok: bool = false,
    band_ready: bool = false, band_allow: bool = false, band_has_prev: bool = false, band_prev_ok: bool = false,
    band_reach: f64 = 0.0, band_line_serial: i64 = 0,
    band_w: i64 = 0, band_h: i64 = 0, band_bg: i64 = 0, band_count: i64 = 0,
    band_px: f64 = 0.0, band_py: f64 = 0.0,
    band_sig: u64[128] = [0; 128], band_prev_sig: u64[128] = [0; 128], band_dirty: bool[128] = [false; 128],
    band_dl_lo: i32[128] = [0; 128], band_dl_hi: i32[128] = [0; 128],
    band_ranges: u32[>..] = [], strip_cur: i64 = -1, strip_allow: bool = false, strip_done: bool = false,
    tile_band_slot: i32[>..] = [], tile_rows: BandTileRow[>..] = [], tile_bits: u8[>..] = [],
    // A transform or group opacity can change without altering a layer's
    // own pixels. Record the last change inside each such group on the same
    // clock as image allocations and canvas writes.
    raster_ver: i64 = -1, in_replace: i64 = 0, in_promote: i64 = 0, raster_motion: dictionary<i64, i64> = dictionary<i64, i64> {},
    raster_layers: RasterLayer[>..] = [], raster_rgba: u8[>..] = [], raster_tags: u8[>..] = [], raster_patches: u8[>..] = [],
    tmp_tags: u8[>..] = [],
    fill_mask: u8[>..] = [], fill_tags: u8[>..] = [], fill_cache: FillMask[>..] = [], fill_at: i64 = 0,
    lay: u8[>..] = [],        // a finished layer, 4 bytes a pixel
    in_layer: bool = false,
    pw: i64 = 0, ph: i64 = 0,
    p_x: f64 = 0.0, p_y: f64 = 0.0, p_s: f64 = 1.0,
    cx0: i64 = 0, cy0: i64 = 0, cx1: i64 = 0, cy1: i64 = 0,
    canvas_box: i64 = -1,
    top_memos: dictionary<i64, TopMemo> = dictionary<i64, TopMemo> {}, // by box * 2, and one more for whether they meet
    vts: VtTree[>..] = [], vt_shots: VtShot[>..] = [], vt_now: i64 = -1, vt_wanted: bool = false, vt_ghost: bool = false, vt_types: dictionary<i64, i64> = dictionary<i64, i64> {}, vt_sized: dictionary<i64, VtSize> = dictionary<i64, VtSize> {},
    vt_whole: bool = false, vt_tight: bool = false,
    vt_shot_at: dictionary<i64, i64> = dictionary<i64, i64> {}, vt_caps: dictionary<i64, i64> = dictionary<i64, i64> {},
    cmask: u8[>..] = [],      // what the rounded clips let through (tight bbox cm_x0..cm_x1 x cm_y0..cm_y1)
    clip_base: i64 = -1, p_exact: bool = false, cm_on: bool = false, cm_for: i64 = -1, clip_now: i64 = 0,
    cm_rb: i64 = -1, cm_convex: bool = false, cm_x0: i64 = 0, cm_y0: i64 = 0, cm_x1: i64 = 0, cm_y1: i64 = 0,
    cm_px: f64 = 0.0, cm_py: f64 = 0.0, cm_ps: f64 = 0.0, cm_pw: i64 = 0, cm_ph: i64 = 0,
    any_blend: bool = false,
    css_decode_bytes: dictionary<i64, i64> = dictionary<i64, i64> {},
    css_free: i64[>..] = [],
    cssi: CssImg[>..] = [], css_imgs: dictionary<i64, i64> = dictionary<i64, i64> {}, css_img_seen: dictionary<i64, i64> = dictionary<i64, i64> {},
    // colours: what relative ones' letters are, the current colour, is it dark
    chan: Chan = Chan { on: false, k: 0, a: 0.0, b: 0.0, c: 0.0, al: 0.0 }, col_cur: i64 = 255, col_night: bool = false, col_any: bool = false,
    col_names: i64[>..] = [], col_light: dictionary<i64, i64> = dictionary<i64, i64> {}, col_dark: dictionary<i64, i64> = dictionary<i64, i64> {},
    col_memo: dictionary<i64, i64> = dictionary<i64, i64> {}, col_stack: ColShare[>..] = [], calc_turn: bool = false,
    pmi: f64[6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], cv_out: f64[>..] = [], act_held: ActRule[>..] = [],
    cnt_buf: u16[>..] = [], cnts: Counter[>..] = [], cnt_mark: i64 = 0, cnt_wall: i64 = 0, cnt_item: i64 = -1, cnt_sum: i64 = 0, cnt_last: i64 = 0, cnt_done: bool = false, mark_kind: i64 = 0, quote_at: i64 = 0,
    cstyles: dictionary<i64, i64> = dictionary<i64, i64> {}, any_marker: bool = false, has_intrinsic_sizes: bool = false, has_position_tries: bool = false, has_reading_flow: bool = false, any_letter: bool = false, inh_used0: u64 = 0, inh_used1: u64 = 0, inh_used2: u64 = 0, inh_used3: u64 = 0, sh_track_impure: bool = false, sh_impure_hit: bool = false, hosted: bool = false, fallen: bool = false, emoji_is: i64 = -2,
    ascii1_atom: i32[128] = [-1; 128], kw_atom: i32[52] = [-1; 52],
    parse_id_gen: u32 = 0,
    parse_id_g: u32[1024] = [0; 1024],
    parse_id_hash: u64[1024] = [0; 1024],
    parse_id_start: i32[1024] = [0; 1024],
    parse_id_len: i32[1024] = [0; 1024],
    parse_id_atom: i32[1024] = [-1; 1024],
    parse_id_kw: u8[1024] = [0; 1024],
    falls: dictionary<i64, i64> = dictionary<i64, i64> {}, falls_asked: dictionary<i64, i64> = dictionary<i64, i64> {}, fall_list: FileFace[>..] = [], file_faces: FileFace[>..] = [], emojis: Emoji[>..] = [], emoji_at: dictionary<i64, i64> = dictionary<i64, i64> {}, feats_used: bool = false,
    feats_lang: bool = false,
    font_values: dictionary<i64, i64> = dictionary<i64, i64> {}, // @font-feature-values numbers and @font-palette-values palettes
    font_palettes: FontPalette[>..] = [], palette_colors: PaletteColor[>..] = [], layer_colors: dictionary<i64, i64> = dictionary<i64, i64> {},
    feat_of: dictionary<i64, i64> = dictionary<i64, i64> {}, feat_faces: dictionary<i64, i64> = dictionary<i64, i64> {}, caps_st: dictionary<i64, i64> = dictionary<i64, i64> {},
    group_caption_styles: dictionary<i64, i64> = dictionary<i64, i64> {},
    svg_lent: i64[>..] = [], line_blank: bool = false, svg_w: f64 = 0.0, svg_h: f64 = 0.0, schars: SChar[>..] = [], slist: f64[>..] = [], sspans: i64[>..] = [], svg_sp: bool = false, svg_names: i64[>..] = [],
    node_svg: dictionary<i64, i64> = dictionary<i64, i64> {}, // the SVG an <img> shows
    node_svg_frag: dictionary<i64, i64> = dictionary<i64, i64> {},
    svg_view_node: i64 = -1,
    svg_patterns: i64[>..] = [],
    svg_context: i64 = -1,
    svg_image_zoom: f64 = 1.0,
    svg_contexts: SvgContext[>..] = [],
    svg_pan: dictionary<i64, SvgPan> = dictionary<i64, SvgPan> {},
    svg_has_foreign: bool = false,
    svg_has_blend: bool = false,
    svg_foreign_depth: i64 = 0,
    svg_arc_joins: i64[>..] = [],
    svg_images: i64[>..] = [],
    sheet_base: dictionary<i64, i64> = dictionary<i64, i64> {},
    sheet_sources: dictionary<i64, CssSourceRange> = dictionary<i64, CssSourceRange> {},
    cur_sheet_start: i64 = 0, cur_sheet_base: i64 = -1,
    pm: f64[6] = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], // path points through this
    // images
    imgs: Img[>..] = [], paint_serial: i64 = 0,
    // Pixel allocation order is independent of reusable descriptor IDs.
    img_order: i64[>..] = [], img_free: i64[>..] = [],
    ipix: u8[>..] = [],       // RGBA pixels of all of them
    node_img: dictionary<i64, i64> = dictionary<i64, i64> {}, // image shown by an element
    // Legacy text tables are loaded only for pages that request them.
    charset_index: u32[>..] = [], charset_reverse: u16[>..] = [],
    charset_last: i64 = -1,
    isrc: u8[>..] = [], idat: u8[>..] = [], itmp: u8[>..] = [], ipal: i64[>..] = [],
    huf: i64[>..] = [], hlen: i64[>..] = [], hlen2: i64[>..] = [],
    lz_pre: i64[>..] = [], lz_byte: i64[>..] = [], lz_stack: i64[>..] = [],
    jcoef: i32[>..] = [], jcodes: i64[>..] = [], icos: f64[>..] = [],
    vpix: i64[>..] = [], vtok: i64[>..] = [], vcount: i64[>..] = [], vcode: i64[>..] = [], vweight: i64[>..] = [], vparent: i64[>..] = [],
    under: i64 = 255,         // 0 or 255: the grey under a page without a background
    clear_back: bool = false, // screenshots keep the page's transparency
    fa: u8[>..] = [],         // alpha of the framebuffer, when it has any
    zin: u8[>..] = [],
    zout: u8[>..] = [],
    // 8,192 entries for PNG bands, 65,536 for small images, WebP or zlib.
    zhash: i32[>..] = [],
    zhash_base: i64 = 1,
    // Persistent CompressionStream / DecompressionStream codec handles.
    codecs: CodecStream[>..] = [],
    codec_win: u8[>..] = [],
    codec_tail: u8[>..] = [],
    codec_huf: i64[>..] = [],
    codec_hash: i32[>..] = [],
    root_box: i64 = -1,
    // WebAssembly: what the modules say
    w_src: u8[>..] = [],
    w_group_keys: i64[>..] = [], // canonical types inserted by this parse
    w_checked: u8[>..] = [], // last validated input, bounded independently of compiled modules
    w_checked_code: i64 = 0, // length of the validated prefix through the code section
    w_valid: bool = false,
    w_checking: bool = false, // validate without emitting code
    w_pos: i64 = 0,
    w_end: i64 = 0,
    w_bad: bool = false,
    w_msg: u8[>..] = [],
    w_types: WType[>..] = [],
    w_pool: i64[>..] = [],
    w_groups: dictionary<i64, i64> = dictionary<i64, i64> {},
    w_key: u8[>..] = [],
    w_mods: WMod[>..] = [],
    w_tix: i64[>..] = [],
    w_imps: WName[>..] = [],
    w_exps: WName[>..] = [],
    w_ftypes: i64[>..] = [],
    w_refs: i64[>..] = [],
    w_mtabs: WLim[>..] = [],
    w_mmems: WLim[>..] = [],
    w_mglobs: WGlob[>..] = [],
    w_mtags: i64[>..] = [],
    w_melems: WElem[>..] = [],
    w_inits: i64[>..] = [],
    w_mdatas: WData[>..] = [],
    w_customs: WName[>..] = [],
    w_codes: WCode[>..] = [],
    w_code: i64[>..] = [],
    w_rc: u64[>..] = [],
    w_tries: WTry[>..] = [],
    w_cmax: i64 = 64,
    // the function being read
    v_t: i64[>..] = [],
    v_c: WCtl[>..] = [],
    v_l: i64[>..] = [],
    v_ls: i64[>..] = [],
    v_li: i64[>..] = [],
    v_lt: i64[>..] = [],
    v_vs: WVS[>..] = [],
    v_rbt: i64[>..] = [],
    v_rbar: i64 = 0,
    v_rfall: bool = false,
    v_h: i64 = 0,
    v_max: i64 = 0,
    v_const: bool = false,
    v_eh: i64 = 0, // exception encoding for the module being read
    v_rs: i64 = 0,
    v_rn: i64 = 0,
    // what there is while they run
    w_insts: WInst[>..] = [],
    w_links: i64[>..] = [],
    w_fcalls: WFastCall[>..] = [],
    w_fns: WFn[>..] = [],
    w_fn_of: dictionary<i64, i64> = dictionary<i64, i64> {},
    w_tabs: WTab[>..] = [],
    w_te: u64[>..] = [],
    w_mems: WMem[>..] = [],
    w_shared_views: WSharedView[>..] = [],
    w_globs: WGlo[>..] = [],
    w_tags: i64[>..] = [],
    w_objs: WObj[>..] = [],
    w_od: u64[>..] = [],
    w_obj_of: dictionary<i64, i64> = dictionary<i64, i64> {},
    w_exns: WExn[>..] = [],
    w_exn_of: dictionary<i64, i64> = dictionary<i64, i64> {},
    w_hosts: Val[>..] = [],
    w_host_of: dictionary<u64, i64> = dictionary<u64, i64> {},
    w_st: u64[>..] = [],
    w_sp: i64 = 0,
    w_fr: WFrame[>..] = [],
    w_fp: i64 = 0,
    w_thrown: i64 = -1,
    w_can_suspend: bool = false,
    w_suspended: bool = false,
    w_susp_val: Val = Val {},
    w_susp_id: i64 = -1,
    w_susps: WSusp[>..] = [],
    w_susp_st: u64[>..] = [],
    w_susp_fr: WFrame[>..] = [],
    scene_ink: InkRect = InkRect { x: -1 }, // optional bounds of changed spans for a scene patch
}
// WebAssembly, see es_wasm. Types of values are numbers: 1 i32, 2 i64, 3 f32,
// 4 f64, 5 v128, 6 and 7 the packed i8 and i16, and 16 + 2 * heap type + (1
// when null may be one) for references; heap types from 16 on are numbers of
// w_types, plus 16. Types are the same exactly when their numbers are.
struct WType { kind: i64 = 0, fin: bool = true, sup: i64 = -1, start: i64 = 0, np: i64 = 0, nr: i64 = 0 }
struct WLim { t: i64 = 0, lo: u64 = 0, hi: u64 = 0, has: bool = false, big: bool = false, shared: bool = false, init: i64 = -1 }
struct WGlob { t: i64 = 0, mutable: bool = false, init: i64 = -1 }
struct WElem { t: i64 = 0, mode: i64 = 0, tab: i64 = 0, at: i64 = -1, start: i64 = 0, n: i64 = 0 }
struct WData { mode: i64 = 0, mem: i64 = 0, at: i64 = -1, start: i64 = 0, n: i64 = 0 }
struct WName { m: i64 = -1, n: i64 = -1, kind: i64 = 0, idx: i64 = 0 }
struct WCode { pc: i64 = 0, ty: i64 = 0, ps: i64 = 0, rs: i64 = 0, ls: i64 = 0, max: i64 = 0, t0: i64 = 0, t1: i64 = 0, reg: bool = false }
// A value on the compiler's operand stack. Kind 0 has a computed
// register, 1 refers to a local until its next write, 2 holds a constant.
// slot is its canonical stack location at control-flow boundaries.
struct WVS { kind: i32 = 0, reg: i32 = 0, slot: i32 = 0, pc: i32 = -1, val: u64 = 0 }
struct WFastCall { pc: i64 = -1, code: i32 = -1, ps: i16 = 0, ls: i16 = 0 }
struct WTry { from: i64 = 0, to: i64 = 0, at: i64 = 0, n: i64 = 0 }
struct WMod {
    types: i64 = 0, ntypes: i64 = 0, imps: i64 = 0, nimps: i64 = 0, funcs: i64 = 0, nfuncs: i64 = 0, ifuncs: i64 = 0,
    tabs: i64 = 0, ntabs: i64 = 0, itabs: i64 = 0, mems: i64 = 0, nmems: i64 = 0, imems: i64 = 0, globs: i64 = 0, nglobs: i64 = 0, iglobs: i64 = 0,
    tags: i64 = 0, ntags: i64 = 0, itags: i64 = 0, exps: i64 = 0, nexps: i64 = 0, start: i64 = -1, elems: i64 = 0, nelems: i64 = 0,
    datas: i64 = 0, ndatas: i64 = 0, count: i64 = -1, codes: i64 = 0, ncodes: i64 = 0, fcalls: i64 = 0, customs: i64 = 0, ncustoms: i64 = 0, refs: i64 = 0, src: i64 = 0, len: i64 = 0,
}
struct WInst { owner: i64 = -1, mod: i64 = 0, funcs: i64 = 0, tabs: i64 = 0, mems: i64 = 0, globs: i64 = 0, tags: i64 = 0, elems: i64 = 0, datas: i64 = 0 }
const CODEC_WIN: i64 = 32768;
const CODEC_TAIL: i64 = 65536;
const CODEC_HUF: i64 = 912; // 3 * (16 + 288)
const CODEC_HASH: i64 = 8192;
struct CodecStream {
    br_handle: i64 = 0,
    live: bool = false,
    decode: bool = false,
    fmt: u8 = 0,          // 0=deflate, 1=deflate-raw, 2=gzip
    phase: u8 = 0,
    bfinal: bool = false,
    header_sent: bool = false,
    acc: u64 = 0,
    nbits: i64 = 0,
    check: i64 = 0,
    total: i64 = 0,
    total_all: i64 = 0,
    stored_rem: i64 = 0,
    win_len: i64 = 0,
    win_origin: i64 = 1,
    tail_len: i64 = 0,
}
struct WFn { escaped: bool = false, suspending: bool = false, ty: i64 = 0, inst: i64 = -1, code: i64 = -1, idx: i64 = 0, ps: i64 = 0, rs: i64 = 0, host: Val = Val {}, js: i64 = -1 }
struct WSusp { active: bool = false, fid: i64 = -1, outer_fid: i64 = -1, tail: bool = false, from_reg: bool = false, call_sp_rel: i64 = 0, st0: i64 = 0, st_len: i64 = 0, fr0: i64 = 0, fr_len: i64 = 0 }
struct WTab { t: i64 = 0, start: i64 = 0, len: i64 = 0, cap: i64 = 0, hi: u64 = 0, has: bool = false, big: bool = false }
struct WSharedView { memory: i64, buffer: i64 }
struct WMem { instance: i64 = -1, owner: i64 = -1, pinned: bool = false, start: i64 = 0, len: i64 = 0, cap: i64 = 0, hi: u64 = 0, has: bool = false, big: bool = false, shared: bool = false, buf: i64 = -1 }
struct WGlo { t: i64 = 0, mutable: bool = false, lo: u64 = 0, hi: u64 = 0 }
struct WObj { t: i64 = 0, start: i64 = 0, n: i64 = 0, js: i64 = -1 }
struct WExn { tag: i64 = 0, start: i64 = 0, n: i64 = 0, js: Val = Val {}, has: bool = false }
struct WFrame { pc: i64 = 0, base: i64 = 0, inst: i64 = 0, code: i64 = 0 }
struct WCtl { op: i64 = 0, ps: i64 = 0, pn: i64 = 0, rs: i64 = 0, rn: i64 = 0, h: i64 = 0, sh: i64 = 0, dead: bool = false, patch: i64 = -1, alt: i64 = -1, pc: i64 = 0, trail: i64 = 0, clauses: i64 = 0, nclauses: i64 = 0 }

// A CDP call waiting for a promise.
struct Await { id: i64, by_value: bool, group: i64, world: i64 = 0, preview: bool = false }

// Well-known atoms and prototypes are registered into this table.
var P_OBJECT: i64 = -1;
var P_FUNCTION: i64 = -1;
var P_ARRAY: i64 = -1;
var P_STRING: i64 = -1;
var P_NUMBER: i64 = -1;
var P_BOOLEAN: i64 = -1;
var P_SYMBOL: i64 = -1;
var P_BIGINT: i64 = -1;
var P_ERROR: i64 = -1;
var P_AGGREGATE_ERROR: i64 = -1;
var P_WEAKREF: i64 = -1;
var P_FINALIZATION: i64 = -1;
var P_ASYNC_GENERATOR_FUNCTION: i64 = -1;
var P_THROW_TYPE_ERROR: i64 = -1;
var P_ARRAY_VALUES: i64 = -1;
var P_TYPE_ERROR: i64 = -1;
var P_RANGE_ERROR: i64 = -1;
var P_SYNTAX_ERROR: i64 = -1;
var P_REFERENCE_ERROR: i64 = -1;
var P_EVAL_ERROR: i64 = -1;
var P_URI_ERROR: i64 = -1;
var P_MAP: i64 = -1;
var P_SET: i64 = -1;
var P_WEAKMAP: i64 = -1;
var P_WEAKSET: i64 = -1;
var P_REGEXP: i64 = -1;
var P_DATE: i64 = -1;
var P_PROMISE: i64 = -1;
var P_GENERATOR: i64 = -1;
var P_ASYNC_GENERATOR: i64 = -1;
var P_ARRAY_ITER: i64 = -1;
var P_MAP_ITER: i64 = -1;
var P_SET_ITER: i64 = -1;
var P_STRING_ITER: i64 = -1;
var P_REGEXP_ITER: i64 = -1;
var P_ITERATOR: i64 = -1;
var P_ASYNC_FUNCTION: i64 = -1;
var P_GENERATOR_FUNCTION: i64 = -1;
var C_OBJECT: i64 = -1;
var C_FUNCTION: i64 = -1;
var C_ARRAY: i64 = -1;
var C_PROMISE: i64 = -1;
var P_SUPPRESSED_ERROR: i64 = -1;
var C_REGEXP: i64 = -1;

// Well-known symbols.
var SYM_ITERATOR: i64 = -1;
var SYM_ASYNC_ITERATOR: i64 = -1;
var SYM_HAS_INSTANCE: i64 = -1;
var SYM_TO_PRIMITIVE: i64 = -1;
var SYM_TO_STRING_TAG: i64 = -1;
var SYM_SPECIES: i64 = -1;
var SYM_UNSCOPABLES: i64 = -1;
var SYM_MATCH: i64 = -1;
var SYM_MATCH_ALL: i64 = -1;
var SYM_REPLACE: i64 = -1;
var SYM_SEARCH: i64 = -1;
var SYM_SPLIT: i64 = -1;
var SYM_IS_CONCAT_SPREADABLE: i64 = -1;
var SYM_DISPOSE: i64 = -1;
var SYM_ASYNC_DISPOSE: i64 = -1;

// Common atoms.
var A_EMPTY: i64 = -1;
var A_LENGTH: i64 = -1;
var A_PROTOTYPE: i64 = -1;
var A_CONSTRUCTOR: i64 = -1;
var A_NAME: i64 = -1;
var A_MESSAGE: i64 = -1;
var A_STACK: i64 = -1;
var A_CAUSE: i64 = -1;
var A_VALUE: i64 = -1;
var A_DONE: i64 = -1;
var A_NEXT: i64 = -1;
var A_THEN: i64 = -1;
var A_TO_STRING: i64 = -1;
var A_VALUE_OF: i64 = -1;
var A_GET: i64 = -1;
var A_SET: i64 = -1;
var A_WRITABLE: i64 = -1;
var A_ENUMERABLE: i64 = -1;
var A_CONFIGURABLE: i64 = -1;
var A_UNDEFINED: i64 = -1;
var A_NULL: i64 = -1;
var A_TRUE: i64 = -1;
var A_FALSE: i64 = -1;
var A_OBJECT: i64 = -1;
var A_FUNCTION: i64 = -1;
var A_NUMBER: i64 = -1;
var A_STRING: i64 = -1;
var A_BOOLEAN: i64 = -1;
var A_SYMBOL: i64 = -1;
var A_BIGINT: i64 = -1;
var A_ARGUMENTS: i64 = -1;
var A_EVAL: i64 = -1;
var A_CALLEE: i64 = -1;
var A_INDEX: i64 = -1;
var A_INPUT: i64 = -1;
var A_GROUPS: i64 = -1;
var A_LAST_INDEX: i64 = -1;
var A_RETURN: i64 = -1;
var A_THROW: i64 = -1;
var A_NAN: i64 = -1;
var A_INFINITY: i64 = -1;
var A_NEG_INFINITY: i64 = -1;
var A_TO_JSON: i64 = -1;
var A_RAW: i64 = -1;
var A_DEFAULT: i64 = -1;
var A_ERRORS: i64 = -1;
var A_STATUS: i64 = -1;
var A_REASON: i64 = -1;
var A_FULFILLED: i64 = -1;
var A_REJECTED: i64 = -1;
var A_FLAGS: i64 = -1;
var A_SOURCE: i64 = -1;
var A_GLOBAL: i64 = -1;
var A_ANONYMOUS: i64 = -1;
var A_DEFAULT_CTOR: i64 = -1;

// ---------------------------------------------------------------------------
// Strings

fn str_units(es: const Es&, id: i64) -> const u16[:] {
    let s = es.strs[id];
    return es.units[s.start..s.start + s.len];
}
fn str_len(es: const Es&, id: i64) -> i64 { return es.strs[id].len; }

fn str_hash_units(u: const u16[:]) -> u64 {
    var h: u64 = 14695981039346656037;
    for c in u {
        h = h ^ (c as u64);
        h = h * 1099511628211;
    }
    return h;
}
fn str_hash32(h: u64) -> u32 { return (h ^ (h >> 32)) as! u32; }
fn str_hash(es: Es&, id: i64) -> u64 {
    if es.strs[id].hashed { return es.strs[id].hash as u64; }
    let s = es.strs[id];
    let h = str_hash32(str_hash_units(es.units[s.start..s.start + s.len]));
    es.strs[id].hash = h;
    es.strs[id].hashed = true;
    return h as u64;
}

// Only opt in freshly allocated JS results. Native records can store raw
// string IDs outside the VM graph, so native strings stay unmanaged.
fn js_text(es: Es&, id: i64) -> i64 {
    if es.strs[id].len < (if es.gc_host { 129 } else { 512 }) || es.strs[id].managed { return id; }
    return manage_result(es, id);
}
// A fresh result can move to a free slot before publication. Shared
// inputs returned unchanged must keep their original identity.
fn fresh_text_result(es: Es&, id: i64) -> Val {
    if es.gc_floor > 0 { return v_str(js_text(es, id)); }
    return v_str(id);
}
// Reuse a dead slot before publishing a freshly created JS string.
fn manage_result(es: Es&, id: i64) -> i64 {
    if es.strs[id].atom == id { return id; }
    var slot = id;
    if id == strs_len(es) - 1 && es.gc_text_free.len > 0 {
        slot = es.gc_text_free[es.gc_text_free.len - 1];
        es.gc_text_free.pop();
        es.strs[slot] = es.strs[id];
        str_pop(es);
        if es.strs[slot].len <= 128 && es.recent_text.len > 0 {
            let at = (es.strs[slot].hash & 8191) as! i64;
            if es.recent_text[at] == id { es.recent_text[at] = slot as i32; }
        }
    }
    es.strs[slot].managed = true;
    es.gc_candidates.push(slot);
    es.gc_text_size += es.strs[slot].len + 32;
    return slot;
}
fn text_escape(es: Es&, v: Val) {
    if v.k == VK_STR { if es.strs[v.r].managed { es.strs[v.r].managed = false; } }
    else if v.k == VK_OBJ {
        // A composite argument can expose any earlier string to the DOM.
        es.gc_candidates.clear();
        es.gc_text_size = 0;
        es.text_seen = strs_len(es);
        if es.text_given.len > 0 { es.text_given_at = es.text_given.len - jit_free_strs(); }
    }
}
fn text_untracked(es: const Es&) -> bool {
    return es.gc_candidates.len == 0 && es.text_given.len == 0 && es.text_seen >= strs_len(es);
}
// Compiled code makes strings without telling the collector. Take them
// over before a trace that also looks at text.
fn text_adopt(es: Es&) {
    if es.gc_floor == 0 { return; }
    let n = strs_len(es);
    for id in es.text_seen..n {
        if es.strs[id].chain != -2 { continue; }
        es.strs[id].chain = -1;
        if es.strs[id].managed { es.gc_candidates.push(id); }
    }
    es.text_seen = n;
    if es.text_given.len == 0 { return; }
    let used = es.text_given.len - jit_free_strs();
    for i in es.text_given_at..used {
        let id = es.text_given[i];
        if es.strs[id].chain != -2 { continue; }
        es.strs[id].chain = -1;
        if es.strs[id].managed { es.gc_candidates.push(id); }
    }
    let left = es.text_given.len - used;
    for i in left { es.text_given[i] = es.text_given[used + i]; }
    es.text_given.resize(left);
    es.text_given_at = 0;
}
// Bytes of new text the collector may be able to free.
fn text_pending(es: const Es&) -> i64 {
    return es.gc_text_size + (max(0, strs_len(es) - es.text_seen) + es.text_given.len) * 32;
}
// New string from UTF-16 units already appended at es.units[start..].
fn str_from_tail(es: Es&, start: i64) -> i64 {
    return str_appended(es, start, start, false);
}
// A JS result may hit a cached native string. Never take ownership of
// an existing entry, and do not promote a JS-only hit into a native root.
fn js_tail(es: Es&, start: i64) -> i64 {
    let before = strs_len(es);
    let id = str_appended(es, start, start, true);
    if id < before { return id; }
    if es.gc_floor == 0 { return js_text(es, id); }
    return manage_result(es, id);
}
fn js_new(es: Es&, b: const u8[:]) -> i64 {
    let start = es.units.len;
    utf8_to_units(es.units, b);
    return js_tail(es, start);
}
fn js_units(es: Es&, u: const u16[:]) -> i64 {
    let start = es.units.len;
    es.units.append(u);
    return js_tail(es, start);
}
// Short repeated text (property names, CSS units and animation values)
// would otherwise keep another Str and UTF-16 range after every frame.
// Only discard units owned by this append. Concatenation can share a prefix.
fn str_appended(es: Es&, start: i64, discard: i64, js: bool) -> i64 {
    let len = es.units.len - start;
    if len <= 128 && (es.gc_floor > 0 || es.tmpls.len > 0) {
        let id = strs_len(es);
        let result = short_text(es, start, len, js);
        if result != id { es.units.resize(discard); }
        return result;
    }
    return str_push(es, Str { start: start, len: len });
}
// String indexing, splitting and regexp captures also produce short
// strings. Reuse their records without copying or discarding source units.
fn short_text(es: Es&, start: i64, len: i64, js: bool) -> i64 {
    if es.recent_text.len == 0 { es.recent_text.resize(8192, -1); }
    let text = es.units[start..start + len];
    let hash64 = str_hash_units(text);
    let hash = str_hash32(hash64);
    let slot = (hash & 8191) as! i64;
    let old: i64 = es.recent_text[slot];
    if old >= 0 && es.strs[old].hash == hash && es.strs[old].len == len {
        let t_start = es.strs[old].start;
        if es.units[t_start..t_start+len] == text {
            // A cache hit can pass a JS result to a native caller.
            if es.strs[old].managed && !js { es.strs[old].managed = false; }
            return old;
        }
    }
    // The prelude builds identical names for every child document and during boot.
    // Use the canonical lookup even when a short-cache entry collided.
    if es.loading_prelude || es.gc_floor == 0 {
        let shared = existing_atom(es, text, hash64);
        if shared >= 0 { es.recent_text[slot] = shared as i32; return permanent_atom(es, shared); }
    }
    let id = str_push(es, Str { start: start, len: len, hash: hash, hashed: true });
    es.recent_text[slot] = id as i32;
    if es.loading_prelude { return intern(es, id); }
    return id;
}
fn str_new_units(es: Es&, u: const u16[:]) -> i64 {
    let start = es.units.len;
    es.units.append(u);
    return str_from_tail(es, start);
}
// Slice of an existing string, sharing units.
fn str_slice(es: Es&, id: i64, lo: i64, hi: i64) -> i64 {
    let s = es.strs[id];
    if lo == 0 && hi == s.len { return id; }
    if hi - lo <= 128 && !es.loading_prelude && !es.gc_host && (es.gc_floor > 0 || es.tmpls.len > 0) {
        let before = strs_len(es);
        let part = short_text(es, s.start + lo, hi - lo, true);
        if part < before { return part; }
        if es.gc_floor > 0 { return manage_result(es, part); }
        return part;
    }
    let nid = str_push(es, Str { start: s.start + lo, len: hi - lo });
    // Every child realm splits the same built-in CSS and DOM tables.
    // Reuse equal slices of that fixed data without interning page input.
    if es.loading_prelude {
        let shared = intern(es, nid);
        if shared != nid { str_pop(es); }
        return shared;
    }
    if es.gc_floor > 0 { return manage_result(es, nid); }
    return nid;
}
fn utf8_to_units(out: u16[>..]&, b: const u8[:]) {
    let blen = b.len;
    if blen == 0 { return; }
    let base = out.len;
    out.resize(base + blen, 0);
    let dst = out[base..base + blen];
    var i: i64 = 0;
    var w: i64 = 0;
    while i < blen {
        while i + 8 <= blen {
            let b0 = b[i]; let b1 = b[i + 1]; let b2 = b[i + 2]; let b3 = b[i + 3];
            let b4 = b[i + 4]; let b5 = b[i + 5]; let b6 = b[i + 6]; let b7 = b[i + 7];
            if ((b0 | b1 | b2 | b3 | b4 | b5 | b6 | b7) & 0x80) != 0 { break; }
            dst[w] = b0 as u16; dst[w + 1] = b1 as u16; dst[w + 2] = b2 as u16; dst[w + 3] = b3 as u16;
            dst[w + 4] = b4 as u16; dst[w + 5] = b5 as u16; dst[w + 6] = b6 as u16; dst[w + 7] = b7 as u16;
            i += 8;
            w += 8;
        }
        if i >= blen { break; }
        let c: i64 = b[i];
        if c < 0x80 {
            dst[w] = c as u16;
            w += 1;
            i += 1;
            continue;
        }
        var cp: i64 = 0xFFFD;
        var n: i64 = 1;
        if c >= 0xC2 && c < 0xE0 && i + 1 < blen && (b[i + 1] & 0xC0) == 0x80 {
            cp = ((c & 0x1F) << 6) | ((b[i + 1] as i64) & 0x3F); n = 2;
        } else if c >= 0xE0 && c < 0xF0 && i + 2 < blen && (b[i + 1] & 0xC0) == 0x80 && (b[i + 2] & 0xC0) == 0x80 {
            cp = ((c & 0x0F) << 12) | (((b[i + 1] as i64) & 0x3F) << 6) | ((b[i + 2] as i64) & 0x3F); n = 3;
            if cp < 0x800 { cp = 0xFFFD; }
        } else if c >= 0xF0 && c < 0xF5 && i + 3 < blen && (b[i + 1] & 0xC0) == 0x80 && (b[i + 2] & 0xC0) == 0x80 && (b[i + 3] & 0xC0) == 0x80 {
            cp = ((c & 0x07) << 18) | (((b[i + 1] as i64) & 0x3F) << 12) | (((b[i + 2] as i64) & 0x3F) << 6) | ((b[i + 3] as i64) & 0x3F); n = 4;
            if cp < 0x10000 || cp > 0x10FFFF { cp = 0xFFFD; }
        }
        if cp >= 0x10000 {
            let v = cp - 0x10000;
            dst[w] = (0xD800 + (v >> 10)) as u16;
            dst[w + 1] = (0xDC00 + (v & 0x3FF)) as u16;
            w += 2;
        } else {
            dst[w] = cp as u16;
            w += 1;
        }
        i += n;
    }
    if w < blen { out.resize(base + w); }
}
fn push_cp(out: u16[>..]&, cp: i64) {
    if cp >= 0x10000 {
        let v = cp - 0x10000;
        out.push((0xD800 + (v >> 10)) as u16);
        out.push((0xDC00 + (v & 0x3FF)) as u16);
    } else {
        out.push(cp as u16);
    }
}
fn str_new(es: Es&, b: const u8[:]) -> i64 {
    let start = es.units.len;
    utf8_to_units(es.units, b);
    return str_from_tail(es, start);
}
// Read one Unicode scalar and report its width in UTF-16 code units.
fn utf16_scalar(u: const u16[:], i: i64) -> i64, i64 {
    let c = u[i] as i64;
    if c < 0xD800 || c >= 0xE000 { return c, 1; }
    if c < 0xDC00 && i + 1 < u.len && u[i + 1] >= 0xDC00 && u[i + 1] < 0xE000 {
        return 0x10000 + ((c - 0xD800) << 10) + (u[i + 1] - 0xDC00), 2;
    }
    return 0xFFFD, 1;
}
fn units_to_utf8(out: u8[>..]&, u: const u16[:]) {
    let ulen = u.len;
    if ulen == 0 { return; }
    let base = out.len;
    out.resize(base + ulen, 0);
    let dst = out[base..base + ulen];
    var i: i64 = 0;
    while i + 8 <= ulen {
        let u0 = u[i]; let u1 = u[i + 1]; let u2 = u[i + 2]; let u3 = u[i + 3];
        let u4 = u[i + 4]; let u5 = u[i + 5]; let u6 = u[i + 6]; let u7 = u[i + 7];
        if ((u0 | u1 | u2 | u3 | u4 | u5 | u6 | u7) & 0xFF80) != 0 { break; }
        dst[i] = u0 as! u8; dst[i + 1] = u1 as! u8; dst[i + 2] = u2 as! u8; dst[i + 3] = u3 as! u8;
        dst[i + 4] = u4 as! u8; dst[i + 5] = u5 as! u8; dst[i + 6] = u6 as! u8; dst[i + 7] = u7 as! u8;
        i += 8;
    }
    while i < ulen && u[i] < 0x80 {
        dst[i] = u[i] as! u8;
        i += 1;
    }
    if i >= ulen { return; }
    // Count the bytes of the rest, so that they can be put in place.
    var size = i;
    for k in i..ulen { let c = u[k]; size += if c < 0x80 { 1 } else if c < 0x800 { 2 } else { 3 }; }
    out.resize(base + size, 0);
    var at = base + i;
    while i < ulen {
        let c = u[i];
        if c < 0x80 { out[at] = c as! u8; at += 1; i += 1; continue; }
        if c < 0x800 { out[at] = (0xC0 | (c >> 6)) as! u8; out[at + 1] = (0x80 | (c & 0x3F)) as! u8; at += 2; i += 1; continue; }
        let cp, n = utf16_scalar(u, i);
        if n == 2 {
            out[at] = (0xF0 | (cp >> 18)) as! u8;
            out[at + 1] = (0x80 | ((cp >> 12) & 0x3F)) as! u8;
            at += 2;
        } else {
            out[at] = (0xE0 | (cp >> 12)) as! u8;
            at += 1;
        }
        out[at] = (0x80 | ((cp >> 6) & 0x3F)) as! u8;
        out[at + 1] = (0x80 | (cp & 0x3F)) as! u8;
        at += 2;
        i += n;
    }
    // A pair of surrogates takes four bytes, not six.
    out.resize(at);
}
fn push_utf8_cp(out: u8[>..]&, cp: i64) {
    if cp < 0x80 { out.push(cp as u8); }
    else if cp < 0x800 { out.push((0xC0 | (cp >> 6)) as u8); out.push((0x80 | (cp & 0x3F)) as u8); }
    else if cp < 0x10000 {
        out.push((0xE0 | (cp >> 12)) as u8); out.push((0x80 | ((cp >> 6) & 0x3F)) as u8); out.push((0x80 | (cp & 0x3F)) as u8);
    } else {
        out.push((0xF0 | (cp >> 18)) as u8); out.push((0x80 | ((cp >> 12) & 0x3F)) as u8);
        out.push((0x80 | ((cp >> 6) & 0x3F)) as u8); out.push((0x80 | (cp & 0x3F)) as u8);
    }
}
fn str_utf8(es: const Es&, id: i64, out: u8[>..]&) {
    let s = es.strs[id];
    units_to_utf8(out, es.units[s.start..s.start + s.len]);
}
fn str_eq(es: Es&, a: i64, b: i64) -> bool {
    if a == b { return true; }
    let sa = es.strs[a];
    let sb = es.strs[b];
    if sa.len != sb.len { return false; }
    if sa.atom >= 0 && sa.atom == sb.atom { return true; }
    if sa.atom >= 0 && sb.atom >= 0 && sa.atom != sb.atom { return false; }
    return es.units[sa.start..sa.start + sa.len] == es.units[sb.start..sb.start + sb.len];
}
fn str_eq_ascii(es: const Es&, a: i64, b: const u8[:]) -> bool {
    let s = es.strs[a];
    if s.len != b.len { return false; }
    for i in b.len { if es.units[s.start + i] != (b[i] as u16) { return false; } }
    return true;
}
fn str_cmp(es: const Es&, a: i64, b: i64) -> i64 {
    let sa = es.strs[a];
    let sb = es.strs[b];
    let n = min(sa.len, sb.len);
    for i in n {
        let x = es.units[sa.start + i];
        let y = es.units[sb.start + i];
        if x < y { return -1; }
        if x > y { return 1; }
    }
    if sa.len < sb.len { return -1; }
    if sa.len > sb.len { return 1; }
    return 0;
}
fn str_concat(es: Es&, a: i64, b: i64) -> i64 {
    // concat_units may return either input or a cached short string.
    // Only the newly allocated result belongs to this JS addition.
    let before = strs_len(es);
    let v = concat_units(es, a, b);
    if v >= before && es.gc_floor > 0 { return manage_result(es, v); }
    return v;
}
fn str_concat_num(es: Es&, a: i64, n: f64) -> i64 {
    let alen = es.strs[a].len;
    if alen == 0 { return number_text(es, n, es.gc_floor != 0); }
    let iv = if n == 0.0 { 0 } else { f64_to_pos_uint52(n) };
    // A long text grows in place, see concat_units.
    if iv >= 0 && alen < 64 {
        var dig: u16[20] = [0; 20];
        var ndig: i64 = 0;
        if iv == 0 {
            dig[0] = 48;
            ndig = 1;
        } else {
            var x = iv;
            while x > 0 {
                dig[ndig] = (48 + (x % 10)) as! u16;
                x /= 10;
                ndig += 1;
            }
        }
        let astart = es.strs[a].start;
        let out = es.units.len;
        es.units.resize(out + alen + ndig, 0);
        es.units[out..out + alen].copy_from(es.units[astart..astart + alen]);
        for i in ndig {
            es.units[out + alen + i] = dig[ndig - 1 - i];
        }
        let before = strs_len(es);
        let v = str_appended(es, out, out, true);
        if v >= before && es.gc_floor > 0 { return manage_result(es, v); }
        return v;
    }
    let sb = number_text(es, n, es.gc_floor != 0);
    return str_concat(es, a, sb);
}
// Rooms occupy disjoint monotonic spans in es.units, so locate by binary search.
fn room_for(es: const Es&, at: i64) -> i64 {
    let n = es.rooms.len;
    if n == 0 { return -1; }
    let last = es.rooms[n - 1];
    if at >= last.lo0 && at <= last.hi0 { return n - 1; }
    var lo: i64 = 0;
    var hi = n - 1;
    while lo < hi {
        let m = (lo + hi) / 2;
        let r = es.rooms[m];
        if at < r.lo0 { hi = m; }
        else if at > r.hi0 { lo = m + 1; }
        else { return m; }
    }
    return -1;
}
fn concat_units(es: Es&, a: i64, b: i64) -> i64 {
    let alen = es.strs[a].len;
    if alen == 0 { return b; }
    let blen = es.strs[b].len;
    if blen == 0 { return a; }
    let astart = es.strs[a].start;
    let bstart = es.strs[b].start;
    // Extend in place when a ends the arena, unless it is only a little text
    // for the front of a long one.
    if astart + alen == es.units.len && blen <= max(alen, 64) {
        let old_len = es.units.len;
        es.units.resize(old_len + blen, 0);
        es.units[old_len..old_len + blen].copy_from(es.units[bstart..bstart + blen]);
        let id = str_appended(es, astart, old_len, true);
        // The last room can end here, and still have some in front.
        let last = es.rooms.len - 1;
        if last >= 0 && es.rooms[last].hi as i64 == old_len && es.units.len > old_len {
            es.rooms[last].hi = es.units.len as i32;
            es.rooms[last].hi0 = es.units.len as i32;
        }
        return id;
    }
    let n: i64 = alen + blen;
    if n < 64 {
        let start = es.units.len;
        es.units.resize(start + n, 0);
        es.units[start..start + alen].copy_from(es.units[astart..astart + alen]);
        es.units[start + alen..start + n].copy_from(es.units[bstart..bstart + blen]);
        return str_appended(es, start, start, true);
    }
    // One that keeps being added to has room on that side for as much again,
    // and shares what it has with what it becomes.
    if es.rooms.len > 0 {
        let ra = room_for(es, astart + alen);
        if ra >= 0 {
            let r = es.rooms[ra];
            if r.hi == astart + alen && astart >= r.lo && r.hi + blen <= r.hi0 {
                es.units[r.hi..r.hi + blen].copy_from(es.units[bstart..bstart + blen]);
                es.rooms[ra].hi = (r.hi + blen) as i32;
                return str_push(es, Str { start: astart, len: n });
            }
        }
        let rb = room_for(es, bstart);
        if rb >= 0 {
            let r = es.rooms[rb];
            if r.lo == bstart && bstart + blen <= r.hi && r.lo - alen >= r.lo0 {
                es.units[r.lo - alen..r.lo].copy_from(es.units[astart..astart + alen]);
                es.rooms[rb].lo = (r.lo - alen) as i32;
                return str_push(es, Str { start: r.lo - alen, len: n });
            }
        }
    }
    let lo0 = es.units.len;
    // Room on the other side too, once it has grown there.
    var grown = false;
    let at = room_for(es, if blen > alen { bstart } else { astart });
    if at >= 0 {
        let r = es.rooms[at];
        grown = if blen > alen { r.lo == bstart && (r.hi < r.hi0 || r.lo == r.lo0) }
            else { r.hi == astart + alen && (r.lo > r.lo0 || r.hi == r.hi0) };
    }
    let before = if blen > alen || grown { n } else { 0 };
    let after = if blen > alen && !grown { 0 } else { n };
    let lo = lo0 + before;
    es.units.resize(lo + n + after, 0);
    es.units[lo..lo + alen].copy_from(es.units[astart..astart + alen]);
    es.units[lo + alen..lo + n].copy_from(es.units[bstart..bstart + blen]);
    es.rooms.push(Room { lo0: lo0 as i32, lo: lo as i32, hi: (lo + n) as i32, hi0: (lo + n + after) as i32 });
    return str_push(es, Str { start: lo, len: n });
}

// Interning: atoms are canonical string IDs used as property keys.
// Plain native consumers can retain an untraced ID or cache a twin.
// Promote on those paths so no alias ever points to a recycled atom.
fn permanent_atom(es: Es&, id: i64) -> i64 {
    if es.strs[id].managed { es.strs[id].managed = false; }
    return id;
}
fn atom_rehash(es: Es&, cap: i64) {
    let old = es.atom_buckets.len;
    var tmp: i32[>..] = [];
    tmp.resize(cap, -1);
    let mask = (cap - 1) as u32;
    for i in old {
        var cur: i64 = es.atom_buckets[i];
        while cur >= 0 {
            let next = es.strs[cur].chain;
            let slot = (es.strs[cur].hash & mask) as! i64;
            es.strs[cur].chain = tmp[slot];
            tmp[slot] = cur as i32;
            cur = next;
        }
    }
    es.atom_buckets.clear();
    es.atom_buckets.append(tmp[..]);
}
fn atom_insert_bucket(es: Es&, id: i64, h: u32) {
    if es.atom_buckets.len == 0 { es.atom_buckets.resize(256, -1); }
    else if es.atom_count >= es.atom_buckets.len { atom_rehash(es, es.atom_buckets.len * 2); }
    let slot = (h & ((es.atom_buckets.len - 1) as u32)) as! i64;
    es.strs[id].chain = es.atom_buckets[slot];
    es.atom_buckets[slot] = id as i32;
    es.atom_count += 1;
}
fn atom_base_slot(h: u32, n: i64) -> i64 {
    return (((h as u64) * (n as u64)) >> 32) as! i64;
}
fn atom_freeze(es: Es&) {
    if es.atom_buckets.len == 0 || es.base_atoms.len > 0 { return; }
    let n = max(64, es.atom_count);
    es.base_atoms.resize(n, -1);
    for i in es.atom_buckets.len {
        var cur: i64 = es.atom_buckets[i];
        while cur >= 0 {
            let next = es.strs[cur].chain;
            let slot = atom_base_slot(es.strs[cur].hash, n);
            es.strs[cur].chain = es.base_atoms[slot];
            es.base_atoms[slot] = cur as i32;
            cur = next;
        }
    }
    es.atom_buckets.clear();
    es.atom_count = 0;
}
fn intern(es: Es&, id: i64) -> i64 {
    let a = es.strs[id].atom;
    if a >= 0 { return permanent_atom(es, a); }
    let h = str_hash(es, id) as! u32;
    if es.base_atoms.len > 0 {
        var cur: i64 = es.base_atoms[atom_base_slot(h, es.base_atoms.len)];
        while cur >= 0 {
            if es.strs[cur].hash == h && str_eq(es, cur, id) {
                es.strs[id].atom = cur as i32;
                return permanent_atom(es, cur);
            }
            cur = es.strs[cur].chain;
        }
    }
    if es.atom_buckets.len > 0 {
        var cur: i64 = es.atom_buckets[(h & ((es.atom_buckets.len - 1) as u32)) as! i64];
        while cur >= 0 {
            if es.strs[cur].hash == h && str_eq(es, cur, id) {
                es.strs[id].atom = cur as i32;
                return permanent_atom(es, cur);
            }
            cur = es.strs[cur].chain;
        }
    }
    es.strs[id].managed = false;
    es.strs[id].atom = id as i32;
    atom_insert_bucket(es, id, h);
    return id;
}
fn atom(es: Es&, b: const u8[:]) -> i64 {
    // Fast path: look up without allocating when ASCII.
    var h64: u64 = 14695981039346656037;
    var ascii = true;
    for c in b {
        if c >= 0x80 { ascii = false; }
        h64 = h64 ^ (c as u64);
        h64 = h64 * 1099511628211;
    }
    if ascii {
        let h = str_hash32(h64);
        if es.base_atoms.len > 0 {
            var cur: i64 = es.base_atoms[atom_base_slot(h, es.base_atoms.len)];
            while cur >= 0 {
                if es.strs[cur].hash == h && str_eq_ascii(es, cur, b) { return permanent_atom(es, cur); }
                cur = es.strs[cur].chain;
            }
        }
        if es.atom_buckets.len > 0 {
            var cur: i64 = es.atom_buckets[(h & ((es.atom_buckets.len - 1) as u32)) as! i64];
            while cur >= 0 {
                if es.strs[cur].hash == h && str_eq_ascii(es, cur, b) { return permanent_atom(es, cur); }
                cur = es.strs[cur].chain;
            }
        }
    }
    return intern(es, str_new(es, b));
}
fn existing_atom_h32(es: const Es&, u: const u16[:], h: u32) -> i64 {
    if es.base_atoms.len > 0 {
        var cur: i64 = es.base_atoms[atom_base_slot(h, es.base_atoms.len)];
        while cur >= 0 {
            if es.strs[cur].hash == h && es.strs[cur].len == u.len {
                let s = es.strs[cur];
                if es.units[s.start..s.start + s.len] == u { return cur; }
            }
            cur = es.strs[cur].chain;
        }
    }
    if es.atom_buckets.len > 0 {
        var cur: i64 = es.atom_buckets[(h & ((es.atom_buckets.len - 1) as u32)) as! i64];
        while cur >= 0 {
            if es.strs[cur].hash == h && es.strs[cur].len == u.len {
                let s = es.strs[cur];
                if es.units[s.start..s.start + s.len] == u { return cur; }
            }
            cur = es.strs[cur].chain;
        }
    }
    return -1;
}
fn existing_atom(es: const Es&, u: const u16[:], h: u64) -> i64 {
    return existing_atom_h32(es, u, str_hash32(h));
}
fn atom_units(es: Es&, u: const u16[:]) -> i64 {
    let id = existing_atom(es, u, str_hash_units(u));
    if id >= 0 { return permanent_atom(es, id); }
    return intern(es, str_new_units(es, u));
}

// Only traced owners (bytecode, class attributes, selectors and class
// spans) use this lookup. Never turn a pre-existing native name weak.
fn traced_atom(es: Es&, u: const u16[:]) -> i64 {
    let hash = str_hash_units(u);
    let known = existing_atom(es, u, hash);
    let traced = es.gc_floor > 0 && !es.gc_host && !es.loading_prelude;
    if known >= 0 {
        if traced { return known; }
        return permanent_atom(es, known);
    }
    let at = es.units.len;
    es.units.append(u);
    let sid = str_push(es, Str { start: at, len: u.len, hash: str_hash32(hash), hashed: true });
    if !traced { return intern(es, sid); }
    let slot = manage_result(es, sid);
    let id = intern(es, slot);
    es.strs[id].managed = true;
    return id;
}
fn traced_atom_ascii(es: Es&, b: const u8[:]) -> i64 {
    var h64: u64 = 14695981039346656037;
    for c in b {
        h64 = (h64 ^ (c as u64)) * 1099511628211;
    }
    let h = str_hash32(h64);
    let traced = es.gc_floor > 0 && !es.gc_host && !es.loading_prelude;
    if es.base_atoms.len > 0 {
        var cur: i64 = es.base_atoms[atom_base_slot(h, es.base_atoms.len)];
        while cur >= 0 {
            if es.strs[cur].hash == h && str_eq_ascii(es, cur, b) {
                if traced { return cur; }
                return permanent_atom(es, cur);
            }
            cur = es.strs[cur].chain;
        }
    }
    if es.atom_buckets.len > 0 {
        var cur: i64 = es.atom_buckets[(h & ((es.atom_buckets.len - 1) as u32)) as! i64];
        while cur >= 0 {
            if es.strs[cur].hash == h && str_eq_ascii(es, cur, b) {
                if traced { return cur; }
                return permanent_atom(es, cur);
            }
            cur = es.strs[cur].chain;
        }
    }
    let at = es.units.len;
    es.units.resize(at + b.len, 0);
    for i in b.len { es.units[at + i] = b[i] as u16; }
    let sid = str_push(es, Str { start: at, len: b.len, hash: h, hashed: true });
    if !traced { return intern(es, sid); }
    let slot = manage_result(es, sid);
    let id = intern(es, slot);
    es.strs[id].managed = true;
    return id;
}

// Canonical array index of a string, or -1. Never mutates es.strs so
// pre-fork string pages stay copy-on-write shared across pages.
fn str_index(es: const Es&, id: i64) -> i64 {
    let s = es.strs[id];
    if s.len <= 0 || s.len > 10 { return -1; }
    let c0: i64 = es.units[s.start];
    if c0 < 48 || c0 > 57 { return -1; }
    if s.len == 1 { return c0 - 48; }
    if c0 == 48 { return -1; }
    var v: i64 = c0 - 48;
    for i in 1..s.len {
        let c: i64 = es.units[s.start + i];
        if c < 48 || c > 57 { return -1; }
        v = v * 10 + (c - 48);
    }
    if v < 4294967295 { return v; }
    return -1;
}

fn sym_new(es: Es&, desc: i64) -> i64 {
    let id = es.syms.len;
    es.syms.push(Sym { desc: desc });
    return id;
}

// Property keys: atom id >= 0, symbol -> -(id + 1).
fn key_sym(sym: i64) -> i64 { return -(sym + 1); }
fn key_is_sym(key: i64) -> bool { return key < 0; }
fn key_sym_id(key: i64) -> i64 { return -key - 1; }

// ---------------------------------------------------------------------------
// Number formatting

fn num_is_nan(n: f64) -> bool { return n != n; }
fn num_is_finite(n: f64) -> bool { return n == n && n - n == 0.0; }

fn num_to_units(out: u16[>..]&, n: f64, scratch: u8[>..]&) {
    if n != n { push_ascii(out, "NaN"); return; }
    if n == 0.0 { out.push('0' as u16); return; }
    if n - n != 0.0 {
        if n < 0.0 { push_ascii(out, "-Infinity"); } else { push_ascii(out, "Infinity"); }
        return;
    }
    var x = n;
    if x < 0.0 { out.push('-' as u16); x = -x; }
    if x < 9007199254740992.0 && x == floor(x) {
        let iv = x as! i64;
        scratch.clear();
        format(scratch, iv);
        for c in scratch { out.push(c as u16); }
        return;
    }
    // Shortest round-trip digits via the runtime formatter, then reshape
    // into ECMAScript Number::toString form.
    scratch.clear();
    format(scratch, x);
    // Extract digits and exponent.
    var digits: u8[..32] = [];
    var exp: i64 = 0;
    var seen_point = false;
    var i = 0;
    var point_pos: i64 = -1;
    var leading = true;
    var lead_zero_after_point: i64 = 0;
    while i < scratch.len {
        let c = scratch[i];
        if c == '.' { seen_point = true; point_pos = digits.len; i += 1; continue; }
        if c == 'e' || c == 'E' {
            i += 1;
            var neg = false;
            if i < scratch.len && (scratch[i] == '-' || scratch[i] == '+') { neg = scratch[i] == '-'; i += 1; }
            var e: i64 = 0;
            while i < scratch.len { e = e * 10 + (scratch[i] - '0'); i += 1; }
            if neg { exp = -e; } else { exp = e; }
            break;
        }
        if c >= '0' && c <= '9' {
            if leading && c == '0' {
                if seen_point { lead_zero_after_point += 1; }
                i += 1; continue;
            }
            leading = false;
            if digits.len < 32 { digits.push(c); }
            if !seen_point { }
        }
        i += 1;
    }
    // Count integer digits before the point (excluding leading zeros).
    var int_digits: i64 = 0;
    {
        var j = 0;
        var lz = true;
        while j < scratch.len && scratch[j] != '.' && scratch[j] != 'e' && scratch[j] != 'E' {
            if !(lz && scratch[j] == '0') { lz = false; int_digits += 1; }
            j += 1;
        }
    }
    // Strip trailing zeros.
    while digits.len > 1 && digits[digits.len - 1] == '0' { digits.pop(); }
    let k = digits.len;
    // decimal point position n: value = 0.d1d2... * 10^npos
    var npos: i64 = 0;
    if int_digits > 0 { npos = int_digits + exp; }
    else { npos = -lead_zero_after_point + exp; }
    if k <= npos && npos <= 21 {
        for d in digits { out.push(d as u16); }
        for z in npos - k { out.push('0' as u16); }
    } else if 0 < npos && npos <= 21 {
        for j in npos { out.push(digits[j] as u16); }
        out.push('.' as u16);
        for j in npos..k { out.push(digits[j] as u16); }
    } else if -6 < npos && npos <= 0 {
        out.push('0' as u16); out.push('.' as u16);
        for z in -npos { out.push('0' as u16); }
        for d in digits { out.push(d as u16); }
    } else {
        out.push(digits[0] as u16);
        if k > 1 {
            out.push('.' as u16);
            for j in 1..k { out.push(digits[j] as u16); }
        }
        out.push('e' as u16);
        let e = npos - 1;
        if e >= 0 { out.push('+' as u16); } else { out.push('-' as u16); }
        scratch.clear();
        format(scratch, abs(e));
        for c in scratch { out.push(c as u16); }
    }
}
fn push_ascii(out: u16[>..]&, s: const u8[:]) { for c in s { out.push(c as u16); } }

fn num_to_str(es: Es&, n: f64) -> i64 { return number_text(es, n, false); }
fn number_text(es: Es&, n: f64, js: bool) -> i64 {
    if n == 0.0 { return atom(es, "0"); }
    let iv = f64_to_pos_uint52(n);
    if iv > 0 {
        if iv < 1000 {
            var d: u8[3] = [0; 3];
            var len: i64 = 0;
            if iv < 10 {
                d[0] = (48 + iv) as! u8;
                len = 1;
            } else if iv < 100 {
                d[0] = (48 + iv / 10) as! u8;
                d[1] = (48 + iv % 10) as! u8;
                len = 2;
            } else {
                d[0] = (48 + iv / 100) as! u8;
                d[1] = (48 + (iv / 10) % 10) as! u8;
                d[2] = (48 + iv % 10) as! u8;
                len = 3;
            }
            return atom(es, d[0..len]);
        }
        var rev: u16[20] = [0; 20];
        var v = iv;
        var k: i64 = 0;
        while v > 0 {
            rev[k] = (48 + v % 10) as! u16;
            v = v / 10;
            k += 1;
        }
        let start = es.units.len;
        es.units.resize(start + k, 0);
        for i in k { es.units[start + i] = rev[k - 1 - i]; }
        if js { return js_tail(es, start); }
        return str_from_tail(es, start);
    }
    let start = es.units.len;
    num_to_units(es.units, n, es.buf);
    if js { return js_tail(es, start); }
    return str_from_tail(es, start);
}

fn is_ws_unit(c: i64) -> bool {
    return c == 9 || c == 10 || c == 11 || c == 12 || c == 13 || c == 32 || c == 0xA0 || c == 0x1680
        || (c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F
        || c == 0x3000 || c == 0xFEFF;
}

// StringToNumber.
fn units_to_num(u: const u16[:]) -> f64 {
    var lo = 0;
    var hi = u.len;
    while lo < hi && is_ws_unit(u[lo]) { lo += 1; }
    while hi > lo && is_ws_unit(u[hi - 1]) { hi -= 1; }
    if lo == hi { return 0.0; }
    var b: u8[>..] = [];
    for i in lo..hi {
        let c = u[i];
        if c > 127 { return 0.0 / 0.0; }
        b.push(c as u8);
    }
    if b.len > 2 && b[0] == '0' && (b[1] == 'x' || b[1] == 'X' || b[1] == 'o' || b[1] == 'O' || b[1] == 'b' || b[1] == 'B') {
        var radix: i64 = 16;
        if b[1] == 'o' || b[1] == 'O' { radix = 8; }
        if b[1] == 'b' || b[1] == 'B' { radix = 2; }
        var v: f64 = 0.0;
        for i in 2..b.len {
            let d = digit_val(b[i]);
            if d < 0 || d >= radix { return 0.0 / 0.0; }
            v = v * (radix as f64) + (d as f64);
        }
        return v;
    }
    var s = 0;
    var neg = false;
    if b[0] == '+' || b[0] == '-' { neg = b[0] == '-'; s = 1; }
    if b[s..] == "Infinity" { if neg { return -1.0 / 0.0; } return 1.0 / 0.0; }
    // validate decimal literal
    var i = s;
    var digits = 0;
    while i < b.len && b[i] >= '0' && b[i] <= '9' { i += 1; digits += 1; }
    if i < b.len && b[i] == '.' { i += 1; while i < b.len && b[i] >= '0' && b[i] <= '9' { i += 1; digits += 1; } }
    if digits == 0 { return 0.0 / 0.0; }
    if i < b.len && (b[i] == 'e' || b[i] == 'E') {
        i += 1;
        if i < b.len && (b[i] == '+' || b[i] == '-') { i += 1; }
        var ed = 0;
        while i < b.len && b[i] >= '0' && b[i] <= '9' { i += 1; ed += 1; }
        if ed == 0 { return 0.0 / 0.0; }
    }
    if i != b.len { return 0.0 / 0.0; }
    return parse_decimal(b[s..], neg);
}
fn parse_decimal(b: const u8[:], neg: bool) -> f64 {
    var t: u8[>..] = [];
    // runtime parser rejects forms like ".5" or "5." ; normalize
    if b.len > 0 && b[0] == '.' { t.push('0'); }
    var i = 0;
    while i < b.len {
        t.push(b[i]);
        if b[i] == '.' && (i + 1 >= b.len || !(b[i + 1] >= '0' && b[i + 1] <= '9')) { t.push('0'); }
        i += 1;
    }
    let v, ok = parse_flt(t[..]);
    if !ok { return 0.0 / 0.0; }
    if neg { return -v; }
    return v;
}
fn digit_val(c: i64) -> i64 {
    if c >= '0' && c <= '9' { return c - '0'; }
    if c >= 'a' && c <= 'z' { return c - 'a' + 10; }
    if c >= 'A' && c <= 'Z' { return c - 'A' + 10; }
    return -1;
}

fn f64_bits(x: f64) -> u64 { return binary::bits_of_f64(x); }
fn f64_from(b: u64) -> f64 { return binary::f64_of_bits(b); }

// Fast exact IEEE-754 float-to-integer extraction without libm floor/trunc/fmod.
// Accepts +0.0 and -0.0 as 0, and exact integers in [1, 2^32 - 2]; returns -1 otherwise.
fn f64_to_index(n: f64) -> i64 {
    if n >= 0.0 && n < 4294967295.0 {
        let i = n as! i64;
        if (i as f64) == n { return i; }
    }
    return -1;
}
// Exact non-negative integer in [0, 2^52) with positive sign bit (rejects -0.0); -1 otherwise.
fn f64_to_pos_uint52(n: f64) -> i64 {
    if n > 0.0 && n < 4503599627370496.0 {
        let i = n as! i64;
        if (i as f64) == n { return i; }
        return -1;
    }
    if n == 0.0 && binary::bits_of_f64(n) == 0 { return 0; }
    return -1;
}

// ToInt32 / ToUint32: Goose's `as! i64` truncates toward zero, maps NaN/±Inf
// to 0, and wraps modulo 2^64, whose low 32 bits match ECMAScript modulo 2^32.
fn to_int32(n: f64) -> i64 { return ((n as! i64) as! i32) as i64; }
fn to_uint32(n: f64) -> i64 { return ((n as! i64) as! u32) as i64; }
fn trunc_f(n: f64) -> f64 { if n < 0.0 { return -floor(-n); } return floor(n); }
fn to_integer_f(n: f64) -> f64 {
    if n != n { return 0.0; }
    if n - n != 0.0 { return n; }
    return trunc_f(n);
}

// ---------------------------------------------------------------------------
// Objects and properties

inline fn objs_len(es: const Es&) -> i64 { return if es.jit_live_objs >= 0 { es.jit_live_objs } else { es.objs.len }; }
inline fn props_len(es: const Es&) -> i64 { return if es.jit_live_props >= 0 { es.jit_live_props } else { es.props.len }; }
inline fn els_len(es: const Es&) -> i64 { return if es.jit_live_els >= 0 { es.jit_live_els } else { es.els.len }; }
inline fn envs_len(es: const Es&) -> i64 { return if es.jit_live_envs >= 0 { es.jit_live_envs } else { es.envs.len }; }
inline fn env_vals_len(es: const Es&) -> i64 { return if es.jit_live_env_vals >= 0 { es.jit_live_env_vals } else { es.env_vals.len }; }
inline fn mapents_len(es: const Es&) -> i64 { return if es.jit_live_mapents >= 0 { es.jit_live_mapents } else { es.mapents.len }; }
inline fn accessors_len(es: const Es&) -> i64 { return if es.jit_live_accessors >= 0 { es.jit_live_accessors } else { es.accessors.len }; }
inline fn strs_len(es: const Es&) -> i64 { return if es.jit_live_strs >= 0 { es.jit_live_strs } else { es.strs.len }; }
inline fn str_push(es: Es&, s: Str) -> i64 {
    if es.jit_live_strs >= 0 {
        let id = es.jit_live_strs;
        if id < es.strs.len {
            es.strs[id] = s;
            es.jit_live_strs = id + 1;
            return id;
        }
        es.jit_live_strs = -1;
    }
    es.strs.push(s);
    return es.strs.len - 1;
}
inline fn str_pop(es: Es&) {
    if es.jit_live_strs >= 0 { es.jit_live_strs -= 1; }
    else { es.strs.pop(); }
}
inline fn str_truncate(es: Es&, n: i64) {
    if es.jit_live_strs >= 0 { es.jit_live_strs = n; }
    else { es.strs.resize(n); }
}

fn jit_flush_spares(es: Es&) {
    if es.jit_live_objs >= 0 { if es.jit_live_objs < es.objs.len { es.objs.resize(es.jit_live_objs); } es.jit_live_objs = -1; }
    if es.jit_live_props >= 0 { if es.jit_live_props < es.props.len { es.props.resize(es.jit_live_props); } es.jit_live_props = -1; }
    if es.jit_live_els >= 0 { if es.jit_live_els < es.els.len { es.els.resize(es.jit_live_els); } es.jit_live_els = -1; }
    if es.jit_live_envs >= 0 { if es.jit_live_envs < es.envs.len { es.envs.resize(es.jit_live_envs); } es.jit_live_envs = -1; }
    if es.jit_live_env_vals >= 0 { if es.jit_live_env_vals < es.env_vals.len { es.env_vals.resize(es.jit_live_env_vals); } es.jit_live_env_vals = -1; }
    if es.jit_live_mapents >= 0 { if es.jit_live_mapents < es.mapents.len { es.mapents.resize(es.jit_live_mapents); } es.jit_live_mapents = -1; }
    if es.jit_live_accessors >= 0 { if es.jit_live_accessors < es.accessors.len { es.accessors.resize(es.jit_live_accessors); } es.jit_live_accessors = -1; }
    if es.jit_live_strs >= 0 { if es.jit_live_strs < es.strs.len { es.strs.resize(es.jit_live_strs); } es.jit_live_strs = -1; }
}

fn obj_new(es: Es&, proto: i64, cls: i64) -> i64 {
    // IDL callback interfaces use the creating realm even when their
    // prototype changes or a proxy has been revoked. Keep the seed's
    // realm slot after materialization, without growing ordinary objects.
    var owner: i32 = -1;
    if es.realms.len > 1 && (cls == OC_PLAIN || cls == OC_PROXY || cls == OC_ARRAY || cls == OC_BOUND) {
        owner = builtin_world(es) as i32;
    }
    if es.gc_free >= 0 {
        let id = es.gc_free;
        es.gc_free = es.objs[id].a;
        es.objs[id] = Obj { proto: proto as i32, cls: cls as! i8, owner_realm: owner };
        return id;
    }
    if es.jit_live_objs >= 0 {
        let id = es.jit_live_objs;
        if id < es.objs.len {
            es.jit_live_objs = id + 1;
            es.objs[id] = Obj { proto: proto as i32, cls: cls as! i8, owner_realm: owner };
            return id;
        }
        es.jit_live_objs = -1;
    }
    let id = es.objs.len;
    es.objs.push(Obj { proto: proto as i32, cls: cls as! i8, owner_realm: owner });
    return id;
}
fn plain_obj(es: Es&) -> i64 { return obj_new(es, js_intrinsic(es, P_OBJECT), OC_PLAIN); }

fn pkey(obj: i64, key: i64) -> u64 {
    return ((obj as! u64) << 32) ^ ((key as! u64) & 0xFFFFFFFF);
}
// Keep short names as atoms. Large URLs belong to the image record,
// so eviction can release the text. Negative keys index hash chains.
// Both document and full text must match, even on a hash collision.
fn css_image_key(es: const Es&, doc: i64, id: i64) -> i64 {
    let s = es.strs[id];
    if s.len < 512 { return (doc << 32) | id; }
    return -1 - ((str_hash_units(es.units[s.start..s.start+s.len]) >> 1) as! i64);
}
fn css_release_image(es: Es&, i: i64) {
    let c = es.cssi[i];
    es.cssi[i] = CssImg { url: -1, doc: -1, how: 4 };
    es.css_free.push(i);
    let key = css_image_key(es, c.doc, c.url);
    var at: i64 = -1;
    let head = es.css_imgs.get(key);
    if head { at = head; }
    if at == i {
        es.css_imgs.remove(key);
        if c.next >= 0 { es.css_imgs.insert(key, c.next); }
        return;
    }
    while at >= 0 {
        if es.cssi[at].next == i { es.cssi[at].next = c.next; return; }
        at = es.cssi[at].next;
    }
}
fn slot_realm(es: const Es&, slot: i64) -> i64 {
    if slot == 0 { return 0; }
    let hit = es.place_realm.get(slot);
    if hit { return hit; }
    return -1;
}
// The realm of a node: its document's, or that of who is asking.
fn node_realm(es: const Es&, n: i64) -> i64 {
    if es.realms.len == 1 { return 0; }
    var r = n;
    loop {
        while es.nodes[r].parent >= 0 { r = es.nodes[r].parent; }
        if nd_host(es, r) < 0 { break; }
        r = nd_host(es, r);
    }
    let hit = es.doc_realm.get(r);
    if hit { return hit; }
    return realm_now(es);
}

// The realm of the code that is running.
fn realm_now(es: const Es&) -> i64 {
    if es.fp > 0 { return world_realm(es.frames[es.fp - 1].world); }
    return es.realm;
}
// Native operations use their callee's realm. A callback above that
// invocation uses its own lexical world until it returns.
fn builtin_world(es: const Es&) -> i64 {
    if es.builtin_fp == es.fp { return es.builtin_realm; }
    return realm_now(es);
}
var proto_cache_gen: i64 = 1;
fn realm_proto(es: Es&, r: i64, rel_key: i64) -> i64 {
    let key = rel_key + (r << 40);
    let hit = es.protos.get(key);
    if hit { return hit; }
    if r > 0 && es.realms[r].seed_dir >= 0 {
        let sref = es.seed_proto_map.get(rel_key);
        if sref {
            let obj = seed_obj_for(es, r, sref);
            es.gc_owned.push(RealmRoot { realm: r, key: key, obj: obj });
            es.protos.insert(key, obj);
            proto_cache_gen += 1;
            return obj;
        }
    }
    return -1;
}

fn intrinsic_in(es: const Es&, r: i64, root: i64) -> i64 {
    if r <= 0 || root < 0 || root >= es.intrinsic_slot.len { return root; }
    let slot = es.intrinsic_slot[root];
    if slot < 0 { return root; }
    let obj = es.realms[r].intrinsics[slot];
    return if obj < 0 { root } else { obj };
}
fn js_intrinsic(es: const Es&, root: i64) -> i64 {
    if es.realms.len < 2 || es.installing_realm > 0 { return root; }
    return intrinsic_in(es, builtin_world(es), root);
}
// Ordinary language built-ins store the defining world in pv, as eval
// does. Native callbacks which store a tagged payload do not use it.
fn child_builtin(o: Obj) -> bool {
    return o.cls == OC_NATIVE && o.a < 1400 && pv_k(o.pv) == VK_NULL && pv_r(o.pv) > 0;
}
fn dict_or(d: const dictionary<i64, i64>&, k: i64, other: i64) -> i64 {
    let hit = d.get(k);
    if hit { return hit; }
    return other;
}
fn world_make(r: i64, off: i64) -> i64 { return (r << 8) | (off & 255); }
fn world_realm(w: i64) -> i64 { return w >> 8; }
fn world_off(w: i64) -> i64 { return w & 255; }
fn world_iso(es: const Es&, w: i64) -> i64 {
    let off = w & 255;
    if off == 0 { return -1; }
    if off == 1 { return es.realms[w >> 8].alone; }
    return dict_or(es.iso_worlds, w, -1);
}
fn realm_this(es: const Es&, world: i64) -> i64 {
    if world_off(world) != 0 { return world_iso(es, world); }
    let proxy = es.realms[world_realm(world)].window_proxy;
    if proxy >= 0 { return proxy; }
    return es.realms[world_realm(world)].global;
}
fn realm_global(es: const Es&, world: i64) -> i64 { return es.realms[world_realm(world)].global; }
// Is the function part of the prelude?
fn is_prelude(es: const Es&, t: i64) -> bool { return t < es.quiet_tmpls; }
fn pmap_hash(k: u64) -> u64 {
    var x = k ^ (k >> 30);
    x = x * 0xBF58476D1CE4E5B9;
    return x ^ (x >> 27);
}
fn pmap_get_base(es: const Es&, key: u64) -> i64 {
    let n = es.base_pmap.len;
    if n == 0 { return -1; }
    var i = (((pmap_hash(key) >> 32) * (n as u64)) >> 32) as! i64;
    loop {
        let s = es.base_pmap[i];
        if s.prop < 0 { return -1; }
        if s.key == key { return s.prop; }
        i += 1;
        if i == n { i = 0; }
    }
}
fn pmap_get(es: const Es&, key: u64) -> i64 {
    let n = es.pmap_slots.len;
    if n == 0 { return -1; }
    let mask = n - 1;
    var i = (pmap_hash(key) & (mask as u64)) as! i64;
    loop {
        let s = es.pmap_slots[i];
        if s.prop < 0 { return -1; }
        if s.key == key { return s.prop; }
        i = (i + 1) & mask;
    }
}
fn pmap_grow(es: Es&, cap: i64) {
    // Keep only live entries in scratch space. The doubled table belongs
    // in the larger pmap_slots region.
    var old: PMapSlot[>..] = [];
    for s in es.pmap_slots { if s.prop >= 0 { old.push(s); } }
    es.pmap_slots.clear();
    es.pmap_slots.resize(cap, PMapSlot {});
    let mask = cap - 1;
    for s in old {
        var j = (pmap_hash(s.key) & (mask as u64)) as! i64;
        while es.pmap_slots[j].prop >= 0 { j = (j + 1) & mask; }
        es.pmap_slots[j] = s;
    }
}
fn pmap_insert(es: Es&, key: u64, prop: i64) {
    if es.pmap_slots.len == 0 { es.pmap_slots.resize(64, PMapSlot {}); }
    else if (es.pmap_count + 1) * 3 > es.pmap_slots.len * 2 { pmap_grow(es, es.pmap_slots.len * 2); }
    let mask = es.pmap_slots.len - 1;
    var i = (pmap_hash(key) & (mask as u64)) as! i64;
    loop {
        let p = es.pmap_slots[i].prop;
        if p < 0 {
            es.pmap_slots[i] = PMapSlot { key: key, prop: prop as i32 };
            es.pmap_count += 1;
            return;
        }
        if es.pmap_slots[i].key == key {
            es.pmap_slots[i].prop = prop as i32;
            return;
        }
        i = (i + 1) & mask;
    }
}
fn pmap_remove(es: Es&, key: u64) {
    let n = es.pmap_slots.len;
    if n == 0 { return; }
    let mask = n - 1;
    var i = (pmap_hash(key) & (mask as u64)) as! i64;
    loop {
        let p = es.pmap_slots[i].prop;
        if p < 0 { return; }
        if es.pmap_slots[i].key == key { break; }
        i = (i + 1) & mask;
    }
    var j = i;
    loop {
        j = (j + 1) & mask;
        if es.pmap_slots[j].prop < 0 { break; }
        let h = (pmap_hash(es.pmap_slots[j].key) & (mask as u64)) as! i64;
        if ((j - h) & mask) >= ((j - i) & mask) {
            es.pmap_slots[i] = es.pmap_slots[j];
            i = j;
        }
    }
    es.pmap_slots[i] = PMapSlot {};
    es.pmap_count -= 1;
}
fn pmap_detach(es: Es&, obj: i64) {
    es.objs[obj].shape = -1;
    es.objs[obj].indexed = true;
    var p: i64 = es.objs[obj].first;
    while p >= 0 {
        pmap_insert(es, pkey(obj, es.props[p].key), p);
        p = es.props[p].next;
    }
}
// A restored window can build this immutable table directly, without
// allocating and subsequently discarding a mutable property index.
fn pmap_base_init(es: Es&, count: i64) {
    es.base_pmap.resize(max(8, (count * 3 + 1) / 2), PMapSlot {});
}
fn pmap_base_add(es: Es&, slot: PMapSlot) {
    let n = es.base_pmap.len;
    var j = (((pmap_hash(slot.key) >> 32) * (n as u64)) >> 32) as! i64;
    while es.base_pmap[j].prop >= 0 {
        j += 1;
        if j == n { j = 0; }
    }
    es.base_pmap[j] = slot;
}
fn pmap_freeze(es: Es&) {
    jit_flush_spares(es);
    if es.pmap_count == 0 || es.base_pmap.len > 0 { return; }
    pmap_base_init(es, es.pmap_count);
    for i in es.pmap_slots.len {
        let s = es.pmap_slots[i];
        if s.prop >= 0 { pmap_base_add(es, s); }
    }
    for i in es.objs.len {
        if es.objs[i].cls >= 0 && es.objs[i].indexed {
            es.objs[i].indexed = false;
            es.objs[i].shape = -2;
        }
    }
    es.pmap_slots.clear();
    es.pmap_count = 0;
}
// ---------------------------------------------------------------------------
// Shared Map/Set hash helpers and lazy per-realm seed materialization

fn map_key_hash_pv(es: Es&, u: u64) -> u64 {
    if u < PV_TAG {
        if u == PV_NAN { return 0x7FF8000000000001; }
        if (u << 1) == 0 { return 0x51; }
        // The low mantissa bits of most integers are zero. Fold in the
        // exponent and high mantissa before masking to a bucket index.
        return pmap_hash(u);
    }
    let k = ((u >> 32) & 0xFFFF) as! i64;
    let r: i64 = pv_r(u);
    if k == VK_STR { return str_hash(es, r) ^ 0x5BD1E9955BD1E995; }
    return ((k as u64) << 48) ^ ((r as u64) * 0x9E3779B97F4A7C15) ^ 0xABCDEF;
}
fn map_slot(tab: i64, h: u64) -> u64 { return h ^ ((tab as u64) * 0xC2B2AE3D27D4EB4F); }
fn map_new_tab(es: Es&) -> i64 {
    let t = es.maptabs.len;
    es.maptabs.push(MapTab {});
    return t;
}
fn map_rehash(es: Es&, cap: i64) {
    es.map_rehashed = true;
    es.map_buckets.clear();
    es.map_buckets.resize(cap, -1);
    let mask = (cap - 1) as u64;
    let mlen = mapents_len(es);
    for i in mlen {
        let ent = es.mapents[i];
        if !ent.live { continue; }
        let slot = (map_slot(ent.tab, map_key_hash_pv(es, ent.key)) & mask) as! i64;
        es.mapents[i].chain = es.map_buckets[slot];
        es.map_buckets[slot] = i as i32;
    }
}
fn seed_map_put_pv(es: Es&, tab: i64, pk_in: u64, pv: u64) {
    var pk = pk_in;
    if pk < PV_TAG && (pk << 1) == 0 { pk = 0; }
    if es.map_buckets.len == 0 { es.map_buckets.resize(64, -1); }
    else if es.map_live >= es.map_buckets.len { map_rehash(es, es.map_buckets.len * 2); }
    let slot = (map_slot(tab, map_key_hash_pv(es, pk)) & ((es.map_buckets.len - 1) as u64)) as! i64;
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

const SEED_LINKS: i64 = 11;
const SEED_CHUNK: i64 = 64;

fn seed_map_alloc(es: Es&, r: i64) {
    let stride = es.seed_obj_dir_len + es.seed_env_dir_len;
    var base: i64 = 0;
    if es.free_seed_dir >= 0 {
        base = es.free_seed_dir;
        es.free_seed_dir = es.seed_dirs[base];
        for i in stride { es.seed_dirs[base + i] = -1; }
    } else {
        base = es.seed_dirs.len;
        for _ in stride { es.seed_dirs.push(-1); }
    }
    es.realms[r].seed_dir = base as i32;
}
fn seed_map_free(es: Es&, r: i64) {
    let base: i64 = es.realms[r].seed_dir;
    if base < 0 { return; }
    let stride = es.seed_obj_dir_len + es.seed_env_dir_len;
    for i in stride {
        let ch: i64 = es.seed_dirs[base + i];
        if ch >= 0 {
            es.seed_chunks[ch] = es.free_seed_chunk;
            es.free_seed_chunk = ch as i32;
            es.seed_dirs[base + i] = -1;
        }
    }
    es.seed_dirs[base] = es.free_seed_dir;
    es.free_seed_dir = base as i32;
    es.realms[r].seed_dir = -1;
}
fn seed_chunk_alloc(es: Es&) -> i64 {
    if es.free_seed_chunk >= 0 {
        let ch: i64 = es.free_seed_chunk;
        es.free_seed_chunk = es.seed_chunks[ch];
        for i in SEED_CHUNK { es.seed_chunks[ch + i] = -1; }
        return ch;
    }
    let ch = es.seed_chunks.len;
    for _ in SEED_CHUNK { es.seed_chunks.push(-1); }
    return ch;
}
fn seed_obj_get(es: const Es&, r: i64, j: i64) -> i64 {
    let dir: i64 = es.realms[r].seed_dir;
    let ch: i64 = es.seed_dirs[dir + (j >> 6)];
    if ch < 0 { return -1; }
    return es.seed_chunks[ch + (j & 63)];
}
fn seed_obj_set(es: Es&, r: i64, j: i64, id: i64) {
    let slot: i64 = (es.realms[r].seed_dir as i64) + (j >> 6);
    var ch: i64 = es.seed_dirs[slot];
    if ch < 0 {
        ch = seed_chunk_alloc(es);
        es.seed_dirs[slot] = ch as i32;
    }
    es.seed_chunks[ch + (j & 63)] = id as i32;
}
fn seed_env_get(es: const Es&, r: i64, e: i64) -> i64 {
    let dir: i64 = (es.realms[r].seed_dir as i64) + es.seed_obj_dir_len;
    let ch: i64 = es.seed_dirs[dir + (e >> 6)];
    if ch < 0 { return -1; }
    return es.seed_chunks[ch + (e & 63)];
}
fn seed_env_set(es: Es&, r: i64, e: i64, id: i64) {
    let slot: i64 = (es.realms[r].seed_dir as i64) + es.seed_obj_dir_len + (e >> 6);
    var ch: i64 = es.seed_dirs[slot];
    if ch < 0 {
        ch = seed_chunk_alloc(es);
        es.seed_dirs[slot] = ch as i32;
    }
    es.seed_chunks[ch + (e & 63)] = id as i32;
}
recursive fn seed_pv_for(es: Es&, r: i64, u: u64) -> u64 {
    if pv_k(u) == VK_OBJ {
        let ref: i64 = pv_r(u);
        if ref < -1 { return pv_tag(VK_OBJ, seed_obj_for(es, r, ref) as i32); }
    }
    return u;
}
recursive fn seed_obj_for(es: Es&, r: i64, ref: i64) -> i64 {
    if ref >= -1 { return ref; }
    let local = -2 - ref;
    if local < SEED_LINKS { return es.realms[r].seed_links[local]; }
    let j = local - SEED_LINKS;
    let existing = seed_obj_get(es, r, j);
    if existing >= 0 { return existing; }
    let id = obj_new(es, -1, OC_PLAIN);
    seed_obj_set(es, r, j, id);
    let so = es.seed_objs[j];
    var o = so;
    o.first = -1;
    o.last = -1;
    o.count = 0;
    o.shape = -1;
    o.indexed = false;
    o.el_start = 0;
    o.el_len = 0;
    o.el_cap = 0;
    o.seed_idx = if so.count > 0 { j as i32 } else { -1 };
    o.owner_realm = r as i32;
    if o.cls == OC_FUNC {
        o.b = if so.b >= 0 { -2 - so.b } else { -1 };
        o.c = -1;
        o.d = -1;
        o.pv = fn_pv(world_make(r, 0), fn_mat(so.pv), fn_pending(so.pv));
    } else if o.cls == OC_NATIVE {
        o.pv = pv_tag(1, world_make(r, 0) as i32);
    } else if o.cls == OC_NODE {
        o.a = es.realms[r].doc;
        es.nodes[es.realms[r].doc].wrap = id as i32;
    } else if o.cls == OC_PROXY || o.cls == OC_MAP || o.cls == OC_SET || o.cls == OC_WEAKMAP || o.cls == OC_WEAKSET {
        o.a = -1;
        o.b = -1;
    } else if o.cls == OC_PLAIN || o.cls == OC_ARRAY {
        o.pv = PV_UNDEF;
    }
    es.objs[id] = o;
    es.realms[r].seed_slots += 1;

    let proto = seed_obj_for(es, r, so.proto);
    es.objs[id].proto = proto as i32;
    if so.cls == OC_FUNC {
        let c = seed_obj_for(es, r, so.c);
        let d = seed_obj_for(es, r, so.d);
        es.objs[id].c = c;
        es.objs[id].d = d;
    } else if so.cls == OC_BOUND {
        let target = seed_obj_for(es, r, so.a);
        es.objs[id].a = target;
    } else if so.cls == OC_PROXY {
        let a = seed_obj_for(es, r, so.a);
        let b = seed_obj_for(es, r, so.b);
        es.objs[id].a = a;
        es.objs[id].b = b;
    } else if so.cls == OC_MAP || so.cls == OC_SET || so.cls == OC_WEAKMAP || so.cls == OC_WEAKSET {
        let tab = map_new_tab(es);
        es.objs[id].a = tab;
        for k in so.a..so.b {
            let item = es.seed_entries[k];
            let mk = seed_pv_for(es, r, item.key);
            let mv = seed_pv_for(es, r, item.v);
            seed_map_put_pv(es, tab, mk, mv);
        }
        es.realms[r].seed_slots += (so.b - so.a + 1) as i32;
    } else if so.cls == OC_PLAIN || so.cls == OC_ARRAY {
        let pv = seed_pv_for(es, r, so.pv);
        es.objs[id].pv = pv;
    }
    if so.el_len > 0 {
        let n: i64 = so.el_len;
        let dst = els_len(es);
        if es.jit_live_els >= 0 {
            if dst + n <= es.els.len {
                for i in n { es.els[dst + i] = PV_UNDEF; }
                es.jit_live_els = dst + n;
            } else {
                let old = es.els.len;
                for i in dst..old { es.els[i] = PV_UNDEF; }
                for _ in old..(dst + n) { es.els.push(PV_UNDEF); }
                es.jit_live_els = -1;
            }
        } else {
            for _ in n { es.els.push(PV_UNDEF); }
        }
        es.objs[id].el_start = dst as u32;
        es.objs[id].el_len = so.el_len;
        es.objs[id].el_cap = so.el_len;
        let src: i64 = so.el_start;
        for i in n {
            let v = seed_pv_for(es, r, es.seed_vals[src + i]);
            es.els[dst + i] = v;
        }
        es.realms[r].seed_slots += n as i32;
    }
    return id;
}
recursive fn seed_env_for(es: Es&, r: i64, e_idx: i64) -> i64 {
    if e_idx < 0 { return -1; }
    let existing = seed_env_get(es, r, e_idx);
    if existing >= 0 { return existing; }
    let se = es.seed_envs[e_idx];
    // Materialize parent first so parents precede children in es.envs (required by gc_scopes).
    var parent: i64 = -1;
    if se.parent >= 0 { parent = seed_env_for(es, r, se.parent); }
    let id = envs_len(es);
    let start = env_vals_len(es);
    let src: i64 = se.start;
    let n: i64 = se.len;
    if es.jit_live_env_vals >= 0 {
        let old = es.env_vals.len;
        for j in n {
            let u = es.seed_vals[src + j];
            let v = if pv_k(u) == VK_OBJ && pv_r(u) < -1 { pv_tag(VK_SEED, pv_r(u)) } else { u };
            if start + j < old { es.env_vals[start + j] = v; }
            else { es.env_vals.push(v); }
        }
        es.jit_live_env_vals = if start + n < es.env_vals.len { start + n } else { -1 };
    } else {
        for j in n {
            let u = es.seed_vals[src + j];
            if pv_k(u) == VK_OBJ && pv_r(u) < -1 {
                es.env_vals.push(pv_tag(VK_SEED, pv_r(u)));
            } else {
                es.env_vals.push(u);
            }
        }
    }
    let env_item = Env { parent: parent as i32, start: start as i32, len: se.len };
    if es.jit_live_envs >= 0 && id < es.envs.len {
        es.envs[id] = env_item;
        es.jit_live_envs = id + 1;
    } else {
        if es.jit_live_envs >= 0 { es.jit_live_envs = -1; }
        es.envs.push(env_item);
    }
    seed_env_set(es, r, e_idx, id);
    es.realms[r].seed_slots += (1 + n) as i32;
    return id;
}
fn seed_find_prop(es: const Es&, sidx: i64, key: i64) -> i64 {
    let so = es.seed_objs[sidx];
    if so.shape >= 0 {
        let at = es.seed_index.get(pkey(so.shape, key));
        if at { return (so.first as i64) + (at as i64); }
        return -1;
    }
    let first: i64 = so.first;
    let n: i64 = so.count;
    for i in n {
        if es.seed_props[first + i].key == key { return first + i; }
    }
    return -1;
}
fn seed_materialize_one_prop(es: Es&, obj: i64, key: i64) -> i64 {
    let sidx: i64 = es.objs[obj].seed_idx;
    let sp_idx = seed_find_prop(es, sidx, key);
    if sp_idx < 0 { return -1; }
    let r: i64 = es.objs[obj].owner_realm;
    let sp = es.seed_props[sp_idx];
    if (sp.flags & PF_ACCESSOR) != 0 {
        let gref = ((sp.v as! u32) as! i32) as i64;
        let sref = (((sp.v >> 32) as! u32) as! i32) as i64;
        let g = seed_obj_for(es, r, gref);
        let s = seed_obj_for(es, r, sref);
        let id = add_prop(es, obj, key, v_undef(), (sp.flags as i64) | PF_ACCESSOR);
        set_access(es, id, g, s);
        es.realms[r].seed_slots += 2;
        return id;
    }
    let pv = seed_pv_for(es, r, sp.v);
    let id = add_prop(es, obj, key, val_unpack(pv), sp.flags as i64);
    es.realms[r].seed_slots += 1;
    return id;
}
fn seed_materialize_all_props(es: Es&, obj: i64) {
    let sidx: i64 = es.objs[obj].seed_idx;
    if sidx < 0 { return; }
    let r: i64 = es.objs[obj].owner_realm;
    es.objs[obj].seed_idx = -1;
    proto_touch(es, obj);

    let so = es.seed_objs[sidx];
    let sfirst: i64 = so.first;
    let scount: i64 = so.count;
    var reuse: i32[>..] = [];
    var extras: i32[>..] = [];
    var p: i64 = es.objs[obj].first;
    if p >= 0 {
        reuse.resize(scount, -1);
        let was_idx = es.objs[obj].indexed;
        while p >= 0 {
            let pr = es.props[p];
            if was_idx { pmap_remove(es, pkey(obj, pr.key)); }
            let sp_idx = seed_find_prop(es, sidx, pr.key);
            if sp_idx >= 0 { reuse[sp_idx - sfirst] = p as i32; }
            else { extras.push(p as i32); }
            p = pr.next;
        }
    }
    es.objs[obj].first = -1;
    es.objs[obj].last = -1;
    es.objs[obj].count = 0;
    es.objs[obj].shape = -1;
    es.objs[obj].indexed = false;

    var out_props: Prop[>..] = [];
    var added: i64 = 0;
    for i in scount {
        let existing: i64 = if reuse.len > 0 { reuse[i] } else { -1 };
        if existing >= 0 {
            let pr = es.props[existing];
            out_props.push(Prop { key: pr.key, v: pr.v, flags: pr.flags, next: -1 });
            es.props[existing].flags = PF_DELETED as u8;
            es.props[existing].next = -1;
        } else {
            let sp = es.seed_props[sfirst + i];
            var v: u64 = PV_UNDEF;
            if (sp.flags & PF_ACCESSOR) != 0 {
                let gref = ((sp.v as! u32) as! i32) as i64;
                let sref = (((sp.v >> 32) as! u32) as! i32) as i64;
                let g = seed_obj_for(es, r, gref);
                let s = seed_obj_for(es, r, sref);
                var acc: i32 = 0;
                if es.jit_live_accessors >= 0 && es.jit_live_accessors < es.accessors.len {
                    let aid = es.jit_live_accessors;
                    es.jit_live_accessors = aid + 1;
                    acc = aid as i32;
                    es.accessors[aid] = Accessor { getter: g as i32, setter: s as i32 };
                } else {
                    if es.jit_live_accessors >= 0 { es.jit_live_accessors = -1; }
                    acc = es.accessors.len as i32;
                    es.accessors.push(Accessor { getter: g as i32, setter: s as i32 });
                }
                v = pv_tag(VK_UNDEF, acc);
                added += 2;
            } else {
                v = seed_pv_for(es, r, sp.v);
                added += 1;
            }
            out_props.push(Prop { key: sp.key, v: v, flags: sp.flags, next: -1 });
        }
    }
    for ep in extras {
        let pr = es.props[ep];
        out_props.push(Prop { key: pr.key, v: pr.v, flags: pr.flags, next: -1 });
        es.props[ep].flags = PF_DELETED as u8;
        es.props[ep].next = -1;
    }
    es.realms[r].seed_slots += added as i32;

    let n = out_props.len;
    if n > 0 {
        let first_i = props_len(es);
        let first = first_i as i32;
        let last = (first_i + n - 1) as i32;
        if es.jit_live_props >= 0 {
            let old = es.props.len;
            for i in n {
                var pr = out_props[i];
                pr.next = if i + 1 == n { -1 } else { first + (i as i32) + 1 };
                if first_i + i < old { es.props[first_i + i] = pr; }
                else { es.props.push(pr); }
            }
            es.jit_live_props = if first_i + n < es.props.len { first_i + n } else { -1 };
        } else {
            for i in n {
                var pr = out_props[i];
                pr.next = if i + 1 == n { -1 } else { first + (i as i32) + 1 };
                es.props.push(pr);
            }
        }
        es.objs[obj].first = first;
        es.objs[obj].last = last;
        es.objs[obj].count = n as i32;
        if extras.len == 0 && so.shape >= 0 {
            es.objs[obj].shape = so.shape;
        } else if n > SMALL_PROPS {
            pmap_detach(es, obj);
        }
    }
}

// Small objects already have an ordered list. Avoid allocating a second
// index for each short-lived descriptor, result or function. Once promoted,
// keep the index even after deletions so repeated edits never rebuild it.
// shape == -2 marks a pre-fork indexed object backed by read-only base_pmap.
const SMALL_PROPS: i64 = 24;
fn own_prop(es: Es&, obj: i64, key: i64) -> i64 {
    var hit: i64 = -1;
    if !es.objs[obj].indexed {
        let sh = es.objs[obj].shape;
        if sh == -2 { return pmap_get_base(es, pkey(obj, key)); }
        // Fresh frame prototypes have identical key offsets. The first
        // change to the key set detaches the object from this index.
        if sh >= 0 {
            let at = es.seed_index.get(pkey(sh, key));
            if at { return es.objs[obj].first + at; }
            return -1;
        }
        let first: i64 = es.objs[obj].first;
        if first >= 0 {
            let last: i64 = es.objs[obj].last;
            if last - first + 1 == (es.objs[obj].count as i64) {
                for p in first..last + 1 {
                    if es.props[p].key == key { return p; }
                }
            } else {
                var p: i64 = first;
                while p >= 0 {
                    if es.props[p].key == key { return p; }
                    p = es.props[p].next;
                }
            }
        }
    } else {
        hit = pmap_get(es, pkey(obj, key));
        if hit >= 0 { return hit; }
    }
    if es.objs[obj].seed_idx >= 0 { return seed_materialize_one_prop(es, obj, key); }
    return -1;
}
// Only for ordinary objects. Props append in order, and removal leaves
// a tombstone. An unbroken range therefore belongs entirely to this object.
fn cached_field_miss(es: Es&, at: i64, o: i64, key: i64) -> i64 {
    if es.field_ic.len == 0 { es.field_ic.resize(FIELD_SITES, FieldCache {}); }
    let p = own_prop(es, o, key);
    if p >= 0 { es.field_ic[at] = FieldCache { object: o as i32, prop: p as i32, offset: (p - es.objs[o].first) as i32 }; }
    return p;
}
fn cached_field(es: Es&, site: i64, o: i64, key: i64) -> i64 {
    let at = site & (FIELD_SITES - 1);
    if es.field_ic.len > 0 {
        let ic = es.field_ic[at];
        if ic.object == o {
            let p: i64 = ic.prop;
            if p >= es.objs[o].first && p <= es.objs[o].last && es.props[p].key == key && (es.props[p].flags & PF_DELETED) == 0 { return p; }
        } else {
            let first: i64 = es.objs[o].first;
            if first < 0 && es.objs[o].seed_idx < 0 { return -1; }
            let off: i64 = ic.offset;
            if off >= 0 && first >= 0 {
                let last: i64 = es.objs[o].last;
                if last - first + 1 == es.objs[o].count {
                    let p = first + off;
                    if p <= last && es.props[p].key == key && (es.props[p].flags & PF_DELETED) == 0 { return p; }
                }
            }
        }
    }
    return cached_field_miss(es, at, o, key);
}
fn mark_proto(es: Es&, o: i64) {
    let w = o >> 6;
    if w >= es.proto_bits.len { es.proto_bits.resize(w + 1, 0); }
    es.proto_bits[w] = es.proto_bits[w] | ((1 as u64) << ((o & 63) as u64));
}
fn proto_touch(es: Es&, o: i64) {
    if o >= 0 {
        let w = o >> 6;
        if w < es.proto_bits.len && ((es.proto_bits[w] >> ((o & 63) as u64)) & 1) != 0 {
            es.proto_ver += 1;
        }
    }
}
// Cache prototype-chain property lookups keyed by (site, start_proto, key, proto_ver).
// Only caches chains of ordinary objects (OC_PLAIN, or OC_ARRAY for non-index non-length keys).
recursive fn cached_proto_walk(es: Es&, at: i64, start_proto: i64, key: i64) -> i64 {
    if es.proto_ic.len == 0 { es.proto_ic.resize(PROTO_SITES, ProtoCache {}); }
    var o = start_proto;
    var depth = 0;
    let non_index = key_is_sym(key) || (key != A_LENGTH && str_index(es, key) < 0);
    while o >= 0 {
        let cls = es.objs[o].cls;
        if cls != OC_PLAIN && !(cls == OC_ARRAY && non_index) { return -2; }
        mark_proto(es, o);
        let p = own_prop(es, o, key);
        if p >= 0 {
            es.proto_ic[at] = ProtoCache { ver: es.proto_ver as! i32, proto: start_proto as i32, holder: o as i32, key: key as i32, prop: p as i32 };
            return p;
        }
        o = es.objs[o].proto;
        depth += 1;
        if depth > 64 { return -2; }
    }
    return -2;
}
fn cached_proto_prop(es: Es&, site: i64, start_proto: i64, key: i64) -> i64 {
    if start_proto < 0 { return -2; }
    let at = site & (PROTO_SITES - 1);
    if es.proto_ic.len > 0 {
        if es.proto_ic[at].ver == (es.proto_ver as! i32) && es.proto_ic[at].proto == start_proto && es.proto_ic[at].key == key {
            let h: i64 = es.proto_ic[at].holder;
            let p: i64 = es.proto_ic[at].prop;
            if h >= 0 && es.objs[h].count > 0 && p >= es.objs[h].first && p <= es.objs[h].last {
                return p;
            }
        }
    }
    return cached_proto_walk(es, at, start_proto, key);
}
fn add_prop(es: Es&, obj: i64, key: i64, v: Val, flags: i64) -> i64 {
    proto_touch(es, obj);
    var id: i32 = 0;
    let last = es.objs[obj].last;
    if es.jit_live_props >= 0 && es.jit_live_props < es.props.len {
        let lid = es.jit_live_props;
        es.jit_live_props = lid + 1;
        id = lid as i32;
        es.props[lid] = Prop { key: key as i32, v: val_pack(v), flags: flags as u8 };
    } else {
        if es.jit_live_props >= 0 { es.jit_live_props = -1; }
        id = es.props.len as i32;
        es.props.push(Prop { key: key as i32, v: val_pack(v), flags: flags as u8 });
    }
    if last >= 0 { es.props[last].next = id; } else { es.objs[obj].first = id; }
    es.objs[obj].last = id;
    es.objs[obj].count += 1;
    if es.objs[obj].indexed {
        pmap_insert(es, pkey(obj, key), id);
    } else if es.objs[obj].count > SMALL_PROPS || es.objs[obj].shape != -1 {
        pmap_detach(es, obj);
    }
    return id;
}
fn remove_prop(es: Es&, obj: i64, p_in: i64) {
    var p = p_in;
    if es.objs[obj].seed_idx >= 0 {
        let key: i64 = es.props[p].key;
        seed_materialize_all_props(es, obj);
        p = own_prop(es, obj, key);
        if p < 0 { return; }
    }
    proto_touch(es, obj);
    let was_base = es.objs[obj].shape == -2;
    if !was_base { es.objs[obj].shape = -1; }
    let pr = es.props[p];
    let first: i64 = es.objs[obj].first;
    var prev: i64 = -1;
    if p != first {
        if p > first && (es.props[p - 1].flags & PF_DELETED) == 0 && es.props[p - 1].next == p {
            prev = p - 1;
        } else {
            var cur = first;
            while cur >= 0 && es.props[cur].next != p { cur = es.props[cur].next; }
            prev = cur;
        }
    }
    if prev >= 0 { es.props[prev].next = pr.next; } else { es.objs[obj].first = pr.next; }
    if pr.next < 0 { es.objs[obj].last = prev as i32; }
    es.props[p].flags = PF_DELETED as u8;
    es.props[p].next = -1;
    es.objs[obj].count -= 1;
    if was_base { pmap_detach(es, obj); }
    else if es.objs[obj].indexed { pmap_remove(es, pkey(obj, pr.key)); }
}
// Define or overwrite a data property (no checks).
fn put_prop(es: Es&, obj: i64, key: i64, v: Val, flags: i64) {
    let p = own_prop(es, obj, key);
    if p >= 0 {
        proto_touch(es, obj);
        clear_access(es, p);
        es.props[p].v = val_pack(v);
        es.props[p].flags = flags as u8;
        return;
    }
    add_prop(es, obj, key, v, flags);
}
fn clear_access(es: Es&, p: i64) {
    let a = prop_access(es.props[p]);
    if a != 0 { es.accessors[a] = Accessor {}; }
}
fn set_access(es: Es&, p: i64, getter: i64, setter: i64) {
    let a = prop_access(es.props[p]);
    let pair = Accessor { getter: getter as i32, setter: setter as i32 };
    if a != 0 { es.accessors[a] = pair; }
    else if es.jit_live_accessors >= 0 && es.jit_live_accessors < es.accessors.len {
        let aid = es.jit_live_accessors;
        es.jit_live_accessors = aid + 1;
        es.props[p].v = pv_tag(VK_UNDEF, aid as i32);
        es.accessors[aid] = pair;
    } else {
        if es.jit_live_accessors >= 0 { es.jit_live_accessors = -1; }
        es.props[p].v = pv_tag(VK_UNDEF, es.accessors.len as i32);
        es.accessors.push(pair);
    }
}
fn put_accessor(es: Es&, obj: i64, key: i64, getter: i64, setter: i64, flags: i64) {
    proto_touch(es, obj);
    var p = own_prop(es, obj, key);
    if p < 0 { p = add_prop(es, obj, key, v_undef(), flags | PF_ACCESSOR); }
    let old = es.props[p];
    var g = getter;
    var s = setter;
    if (old.flags & PF_ACCESSOR) != 0 {
        let old_a = prop_access(old);
        if g < 0 { g = es.accessors[old_a].getter; }
        if s < 0 { s = es.accessors[old_a].setter; }
    }
    set_access(es, p, g, s);
    es.props[p].flags = ((flags | PF_ACCESSOR) & ~PF_WRITE) as u8;
}
fn put_named(es: Es&, obj: i64, name: const u8[:], v: Val) {
    put_prop(es, obj, atom(es, name), v, PF_HIDDEN);
}

// Large arrays of holes or one repeated value store a shared entry.
// When length exceeds capacity the arena holds the default at slot 0,
// optionally followed by an override count at slot 1 and an open-addressed
// hash table of (key_tag, value) pairs in slots 2..el_cap.
// Key slots keep k = VK_UNDEF (ignored by GC and spread) and store
// r = (index + 1) as i32 (0 = empty). Load factor stays <= 50%.
// Everything stays relative to el_start so GC compaction can move the span.
const EL_REPEAT_MIN: i64 = 4096;
const EL_HASH_INIT: i64 = 16;
fn el_hash(i: i64, mask: i64) -> i64 {
    let u = i as! u64;
    let h = (u * 2654435761) >> 16;
    return ((h ^ u) as! i64) & mask;
}
fn el_repeat(es: Es&, obj: i64, n: i64, v: Val) {
    let pv = val_pack(v);
    if es.objs[obj].el_cap == 0 {
        if es.jit_live_els >= 0 && es.jit_live_els < es.els.len {
            let at = es.jit_live_els;
            es.jit_live_els = at + 1;
            es.objs[obj].el_start = at as u32;
            es.els[at] = pv;
        } else {
            if es.jit_live_els >= 0 { es.jit_live_els = -1; }
            es.objs[obj].el_start = es.els.len as u32;
            es.els.push(pv);
        }
    } else {
        es.els[es.objs[obj].el_start] = pv;
    }
    es.objs[obj].el_cap = 1;
    es.objs[obj].el_len = n as u32;
}
fn el_compact(es: const Es&, obj: i64) -> bool {
    return es.objs[obj].el_len > es.objs[obj].el_cap;
}
fn el_uniform(es: const Es&, obj: i64) -> bool {
    return es.objs[obj].el_cap == 1 && es.objs[obj].el_len > 1;
}
fn el_get(es: const Es&, obj: i64, i: i64) -> Val {
    let el_len: i64 = es.objs[obj].el_len;
    if i < 0 || i >= el_len { return v_hole(); }
    let el_cap: i64 = es.objs[obj].el_cap;
    let start: i64 = es.objs[obj].el_start;
    if el_len <= el_cap { return val_unpack(es.els[start + i]); }
    if el_cap > 1 {
        let mask = ((el_cap - 2) >> 1) - 1;
        let tag = (i + 1) as! i32;
        var slot = el_hash(i, mask);
        loop {
            let at = start + 2 + (slot << 1);
            let k = pv_r(es.els[at]);
            if k == 0 { return val_unpack(es.els[start]); }
            if k == tag { return val_unpack(es.els[at + 1]); }
            slot = (slot + 1) & mask;
        }
    }
    return val_unpack(es.els[start]);
}
// A growing run of writes eventually becomes cheaper as a dense array.
// Keep compact override tables to at most a quarter of dense storage.
fn el_patch(es: Es&, obj: i64, i: i64, v: Val) -> bool {
    let el_cap: i64 = es.objs[obj].el_cap;
    let el_len: i64 = es.objs[obj].el_len;
    let start: i64 = es.objs[obj].el_start;
    let tag = (i + 1) as! i32;
    let pv = val_pack(v);
    var count: i64 = 0;
    var new_buckets = EL_HASH_INIT;
    if el_cap > 1 {
        let buckets = (el_cap - 2) >> 1;
        let mask = buckets - 1;
        count = pv_r(es.els[start + 1]);
        var slot = el_hash(i, mask);
        loop {
            let at = start + 2 + (slot << 1);
            let k = pv_r(es.els[at]);
            if k == tag {
                es.els[at + 1] = pv;
                return true;
            }
            if k == 0 {
                if (count + 1) * 2 <= buckets {
                    es.els[at] = pv_tag(VK_UNDEF, tag);
                    es.els[at + 1] = pv;
                    es.els[start + 1] = pv_tag(VK_UNDEF, (count + 1) as i32);
                    return true;
                }
                break;
            }
            slot = (slot + 1) & mask;
        }
        new_buckets = buckets * 2;
    }
    let new_cap = 2 + (new_buckets << 1);
    if new_cap >= el_len || new_cap > el_len / 4 { return false; }
    let fill = es.els[start];
    let nmask = new_buckets - 1;
    let cur_els = els_len(es);
    var nstart = cur_els;
    let in_place = el_cap == 1 && start + 1 == cur_els;
    if in_place { nstart = start; }
    let new_end = nstart + new_cap;
    if es.jit_live_els >= 0 && new_end <= es.els.len {
        for k in cur_els..new_end { es.els[k] = PV_UNDEF; }
        es.jit_live_els = new_end;
    } else {
        if es.jit_live_els >= 0 {
            for k in cur_els..es.els.len { es.els[k] = PV_UNDEF; }
            es.jit_live_els = -1;
        }
        es.els.resize(new_end, PV_UNDEF);
    }
    if !in_place {
        es.els[nstart] = fill;
        if el_cap > 1 {
            let old_buckets = (el_cap - 2) >> 1;
            for b in old_buckets {
                let oat = start + 2 + (b << 1);
                let ok = pv_r(es.els[oat]);
                if ok == 0 { continue; }
                let oidx = ((ok as! u32) as i64) - 1;
                var slot = el_hash(oidx, nmask);
                while pv_r(es.els[nstart + 2 + (slot << 1)]) != 0 { slot = (slot + 1) & nmask; }
                let nat = nstart + 2 + (slot << 1);
                es.els[nat] = pv_tag(VK_UNDEF, ok);
                es.els[nat + 1] = es.els[oat + 1];
            }
        }
        es.objs[obj].el_start = nstart as u32;
    }
    var slot = el_hash(i, nmask);
    while pv_r(es.els[nstart + 2 + (slot << 1)]) != 0 { slot = (slot + 1) & nmask; }
    let nat = nstart + 2 + (slot << 1);
    es.els[nat] = pv_tag(VK_UNDEF, tag);
    es.els[nat + 1] = pv;
    es.els[nstart + 1] = pv_tag(VK_UNDEF, (count + 1) as i32);
    es.objs[obj].el_cap = new_cap as u32;
    return true;
}
fn el_expand(es: Es&, obj: i64, n: i64) {
    let o = es.objs[obj];
    let at = els_len(es);
    let fill = es.els[o.el_start];
    let new_end = at + n;
    if es.jit_live_els >= 0 && new_end <= es.els.len {
        for k in at..new_end { es.els[k] = fill; }
        es.jit_live_els = new_end;
    } else {
        if es.jit_live_els >= 0 {
            for k in at..es.els.len { es.els[k] = fill; }
            es.jit_live_els = -1;
        }
        es.els.resize(new_end, fill);
    }
    if o.el_cap > 1 {
        let keep = min(o.el_len as i64, n);
        let buckets = ((o.el_cap as i64) - 2) >> 1;
        let start: i64 = o.el_start;
        for b in buckets {
            let oat = start + 2 + (b << 1);
            let k = pv_r(es.els[oat]);
            if k == 0 { continue; }
            let idx = ((k as! u32) as i64) - 1;
            if idx < keep { es.els[at + idx] = es.els[oat + 1]; }
        }
    }
    es.objs[obj].el_start = at as u32;
    es.objs[obj].el_cap = n as u32;
}
fn el_reserve(es: Es&, obj: i64, n: i64) {
    let el_len: i64 = es.objs[obj].el_len;
    let el_cap: i64 = es.objs[obj].el_cap;
    if el_len > el_cap {
        el_expand(es, obj, max(el_len, n));
        return;
    }
    if n <= el_cap { return; }
    var cap = max(el_cap * 2, 4);
    while cap < n { cap *= 2; }
    let el_start: i64 = es.objs[obj].el_start;
    let cur_els = els_len(es);
    // Extend in place if at the end of the arena.
    if el_start + el_cap == cur_els && el_cap > 0 {
        let new_end = el_start + cap;
        if es.jit_live_els >= 0 && new_end <= es.els.len {
            for k in cur_els..new_end { es.els[k] = PV_HOLE; }
            es.jit_live_els = new_end;
        } else {
            if es.jit_live_els >= 0 {
                for k in cur_els..es.els.len { es.els[k] = PV_HOLE; }
                es.jit_live_els = -1;
            }
            es.els.resize(new_end, PV_HOLE);
        }
        es.objs[obj].el_cap = cap as u32;
        return;
    }
    let start = cur_els;
    let new_end = start + cap;
    if es.jit_live_els >= 0 && new_end <= es.els.len {
        for k in start..new_end { es.els[k] = PV_HOLE; }
        es.jit_live_els = new_end;
    } else {
        if es.jit_live_els >= 0 {
            for k in start..es.els.len { es.els[k] = PV_HOLE; }
            es.jit_live_els = -1;
        }
        es.els.resize(new_end, PV_HOLE);
    }
    if el_len > 0 { es.els[start..start + el_len].copy_from(es.els[el_start..el_start + el_len]); }
    es.objs[obj].el_start = start as u32;
    es.objs[obj].el_cap = cap as u32;
}
// A gap in an array of holes needs no storage. For a dense array,
// leave room for every old element and a new one, even after rounding
// the table up to a power of two and enforcing the dense cutoff.
fn el_can_grow_sparse(es: const Es&, obj: i64, n: i64) -> bool {
    let o = es.objs[obj];
    if o.el_len > o.el_cap { return es.els[o.el_start] == PV_HOLE; }
    let len: i64 = o.el_len;
    if n < EL_REPEAT_MIN || n < len + len / 2 { return false; }
    let limit = (n - 8) / 32 - 1;
    if len <= limit { return true; }
    // A series of exponential jumps can already have many dense holes.
    // Count live entries only for large gaps, stopping as soon as the
    // table would cost too much. Sequential appends do not scan.
    var count = 0;
    for i in len {
        if es.els[o.el_start + i] != PV_HOLE {
            count += 1;
            if count > limit { return false; }
        }
    }
    return true;
}
fn el_grow_sparse(es: Es&, obj: i64, n: i64) -> bool {
    if !el_can_grow_sparse(es, obj, n) { return false; }
    let o = es.objs[obj];
    if o.el_len > o.el_cap {
        es.objs[obj].el_len = n as u32;
        return true;
    }
    es.objs[obj].el_cap = 0;
    el_repeat(es, obj, n, v_hole());
    for i in o.el_len {
        let u = es.els[o.el_start + i];
        if u != PV_HOLE { el_patch(es, obj, i, val_unpack(u)); }
    }
    return true;
}
fn el_set(es: Es&, obj: i64, i: i64, v: Val) {
    let el_len: i64 = es.objs[obj].el_len;
    let el_cap: i64 = es.objs[obj].el_cap;
    if i < el_len {
        if el_len <= el_cap {
            es.els[(es.objs[obj].el_start as i64) + i] = val_pack(v);
            return;
        }
        if el_patch(es, obj, i, v) { return; }
        el_expand(es, obj, el_len);
    } else {
        if i == el_len && el_len < el_cap {
            es.els[(es.objs[obj].el_start as i64) + i] = val_pack(v);
            es.objs[obj].el_len = (i + 1) as u32;
            return;
        }
        if (i == el_len && el_len > el_cap) || (i > el_len && el_grow_sparse(es, obj, i + 1)) {
            es.objs[obj].el_len = (i + 1) as u32;
            if el_patch(es, obj, i, v) { return; }
        }
        el_reserve(es, obj, i + 1);
        let s: i64 = es.objs[obj].el_start;
        for j in el_len..i { es.els[s + j] = PV_HOLE; }
        es.objs[obj].el_len = (i + 1) as u32;
    }
    es.els[(es.objs[obj].el_start as i64) + i] = val_pack(v);
}
fn el_push(es: Es&, obj: i64, v: Val) {
    el_set(es, obj, es.objs[obj].el_len, v);
}
// A compact array has one default value and a hash table of overrides.
// Rebuild the table in index space, without walking or materializing gaps.
// The caller keeps the new logical length larger than the storage capacity.
fn el_move_patches(es: Es&, obj: i64, n: i64, shift: i64, reverse: bool) {
    let o = es.objs[obj];
    if o.el_cap == 1 { return; }
    let start: i64 = o.el_start;
    let buckets = ((o.el_cap as i64) - 2) >> 1;
    let mask = buckets - 1;
    var kept_k: i32[>..] = [];
    var kept_v: u64[>..] = [];
    for b in buckets {
        let at = start + 2 + (b << 1);
        let k = pv_r(es.els[at]);
        if k == 0 { continue; }
        let old = ((k as! u32) as i64) - 1;
        let idx = if reverse { n - 1 - old } else { old + shift };
        if idx >= 0 && idx < n && es.els[at + 1] != es.els[start] {
            kept_k.push((idx + 1) as! i32);
            kept_v.push(es.els[at + 1]);
        }
        es.els[at] = PV_UNDEF;
        es.els[at + 1] = PV_UNDEF;
    }
    for j in kept_k.len {
        let k = kept_k[j];
        let idx = ((k as! u32) as i64) - 1;
        var slot = el_hash(idx, mask);
        while pv_r(es.els[start + 2 + (slot << 1)]) != 0 { slot = (slot + 1) & mask; }
        let at = start + 2 + (slot << 1);
        es.els[at] = pv_tag(VK_UNDEF, k);
        es.els[at + 1] = kept_v[j];
    }
    es.els[start + 1] = pv_tag(VK_UNDEF, kept_k.len as i32);
}
fn el_truncate(es: Es&, obj: i64, n: i64) {
    let o = es.objs[obj];
    if n >= o.el_len { return; }
    if o.el_len > o.el_cap && o.el_cap > 1 {
        if n == 0 { es.objs[obj].el_cap = 1; }
        else if n <= o.el_cap { el_expand(es, obj, n); }
        else { el_move_patches(es, obj, n, 0, false); }
    }
    es.objs[obj].el_len = n as u32;
}
fn array_new(es: Es&) -> i64 { return obj_new(es, js_intrinsic(es, P_ARRAY), OC_ARRAY); }
fn array_from_vals(es: Es&, vals: const Val[:]) -> i64 {
    let a = array_new(es);
    el_reserve(es, a, vals.len);
    let s: i64 = es.objs[a].el_start;
    for v, i in vals { es.els[s + i] = val_pack(v); }
    es.objs[a].el_len = vals.len as u32;
    return a;
}

// Environments.
fn env_gkey(es: const Es&, e: Env) -> i64 {
    if e.parent <= -2 { return es.env_gkeys[-2 - e.parent]; }
    return -1;
}
fn env_new(es: Es&, parent: i64, n: i64) -> i64 {
    let start = env_vals_len(es);
    let new_end = start + n;
    if es.jit_live_env_vals >= 0 && new_end <= es.env_vals.len {
        for k in start..new_end { es.env_vals[k] = PV_UNDEF; }
        es.jit_live_env_vals = new_end;
    } else {
        if es.jit_live_env_vals >= 0 {
            for k in start..es.env_vals.len { es.env_vals[k] = PV_UNDEF; }
            es.jit_live_env_vals = -1;
        }
        es.env_vals.resize(new_end, PV_UNDEF);
    }
    if es.jit_live_envs >= 0 && es.jit_live_envs < es.envs.len {
        let id = es.jit_live_envs;
        es.jit_live_envs = id + 1;
        es.envs[id] = Env { parent: parent as i32, start: start as i32, len: n as i32 };
        return id;
    }
    if es.jit_live_envs >= 0 { es.jit_live_envs = -1; }
    let id = es.envs.len;
    es.envs.push(Env { parent: parent as i32, start: start as i32, len: n as i32 });
    return id;
}
fn env_copy(es: Es&, e: i64) -> i64 {
    let src = es.envs[e];
    let n: i64 = src.len;
    let start = env_vals_len(es);
    let new_end = start + n;
    if es.jit_live_env_vals >= 0 && new_end <= es.env_vals.len {
        es.jit_live_env_vals = new_end;
    } else {
        if es.jit_live_env_vals >= 0 { es.jit_live_env_vals = -1; }
        es.env_vals.resize(new_end, PV_UNDEF);
    }
    if n > 0 { es.env_vals[start..start + n].copy_from(es.env_vals[src.start..src.start + n]); }
    if es.jit_live_envs >= 0 && es.jit_live_envs < es.envs.len {
        let id = es.jit_live_envs;
        es.jit_live_envs = id + 1;
        es.envs[id] = Env { parent: src.parent, start: start as i32, len: src.len };
        return id;
    }
    if es.jit_live_envs >= 0 { es.jit_live_envs = -1; }
    let id = es.envs.len;
    es.envs.push(Env { parent: src.parent, start: start as i32, len: src.len });
    return id;
}

fn script_mark(es: const Es&, start: i64) -> ScriptMark {
    return ScriptMark {
        debug_scopes: es.debug_scopes.len, debug_binds: es.debug_binds.len,
        tmpl: es.tmpls.len, code: es.code.len, wide: es.wide_code.len,
        constants: es.consts.len, reductions: es.reductions.len, marks: es.mark_pc.len,
        src: start, files: es.srcs.len, literals: es.script_literals.len, refs: es.script_refs.len,
    };
}

// Bootstrap code, modules and persisted CDP scripts can have template IDs
// stored outside the closure graph. Never move or reuse this prefix.
fn pin_scripts(es: Es&) {
    es.scripts.clear();
    es.script_refs.clear();
    es.gc_pack_at = 128;
}

// The *_at helpers may append to the table being written. Keep the lookup
// after the default-value guard and finish it before indexing the table.
// LBox side-arena accessors: allocate side records only when non-default values are written.
fn bx_edges_at(es: Es&, b: i64) -> i64 {
    var e: i64 = es.boxes[b].edges;
    if e < 0 { e = es.b_edges.len; es.b_edges.push(BoxEdges {}); es.boxes[b].edges = e as i32; }
    return e;
}
fn bx_lay_at(es: Es&, b: i64) -> i64 {
    var l: i64 = es.boxes[b].lay;
    if l < 0 { l = es.b_lay.len; es.b_lay.push(BoxLay {}); es.boxes[b].lay = l as i32; }
    return l;
}
fn bx_ext_at(es: Es&, b: i64) -> i64 {
    var x: i64 = es.boxes[b].ext;
    if x < 0 { x = es.b_ext.len; es.b_ext.push(BoxExt {}); es.boxes[b].ext = x as i32; }
    return x;
}

fn bx_mt(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].mt; }
fn bx_mr(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].mr; }
fn bx_mb(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].mb; }
fn bx_ml(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].ml; }
fn bx_pt(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].pt; }
fn bx_pr(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].pr; }
fn bx_pb(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].pb; }
fn bx_pl(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].pl; }
fn bx_bt(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].bt; }
fn bx_br(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].br; }
fn bx_bb(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].bb; }
fn bx_bl(es: const Es&, b: i64) -> f64 { let e = es.boxes[b].edges; if e < 0 { return 0.0; } return es.b_edges[e].bl; }

fn bx_set_mt(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].mt = v; }
fn bx_set_mr(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].mr = v; }
fn bx_set_mb(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].mb = v; }
fn bx_set_ml(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].ml = v; }
fn bx_set_pt(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].pt = v; }
fn bx_set_pr(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].pr = v; }
fn bx_set_pb(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].pb = v; }
fn bx_set_pl(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].pl = v; }
fn bx_set_bt(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].bt = v; }
fn bx_set_br(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].br = v; }
fn bx_set_bb(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].bb = v; }
fn bx_set_bl(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].edges < 0 { return; } let at = bx_edges_at(es, b); es.b_edges[at].bl = v; }

fn bx_mbo(es: const Es&, b: i64) -> f64 { let l = es.boxes[b].lay; if l < 0 { return 0.0; } return es.b_lay[l].mbo; }
fn bx_b0(es: const Es&, b: i64) -> f64 { let l = es.boxes[b].lay; if l < 0 { return -1.0; } return es.b_lay[l].b0; }
fn bx_b1(es: const Es&, b: i64) -> f64 { let l = es.boxes[b].lay; if l < 0 { return -1.0; } return es.b_lay[l].b1; }
fn bx_line_fit(es: const Es&, b: i64) -> f64 { let l = es.boxes[b].lay; if l < 0 { return -1.0; } return es.b_lay[l].line_fit; }
fn bx_flow_cw(es: const Es&, b: i64) -> f64 { let l = es.boxes[b].lay; if l < 0 { return -1.0; } return es.b_lay[l].flow_cw; }
fn bx_lw(es: const Es&, b: i64) -> f64 { let l = es.boxes[b].lay; if l < 0 { return -1.0; } return es.b_lay[l].lw; }
fn bx_lh(es: const Es&, b: i64) -> f64 { let l = es.boxes[b].lay; if l < 0 { return -2.0; } return es.b_lay[l].lh; }
fn bx_lc(es: const Es&, b: i64) -> f64 { let l = es.boxes[b].lay; if l < 0 { return -2.0; } return es.b_lay[l].lc; }

fn bx_set_mbo(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].lay < 0 { return; } let at = bx_lay_at(es, b); es.b_lay[at].mbo = v; }
fn bx_set_b0(es: Es&, b: i64, v: f64) { if v == -1.0 && es.boxes[b].lay < 0 { return; } let at = bx_lay_at(es, b); es.b_lay[at].b0 = v; }
fn bx_set_b1(es: Es&, b: i64, v: f64) { if v == -1.0 && es.boxes[b].lay < 0 { return; } let at = bx_lay_at(es, b); es.b_lay[at].b1 = v; }
fn bx_set_line_fit(es: Es&, b: i64, v: f64) { if v == -1.0 && es.boxes[b].lay < 0 { return; } let at = bx_lay_at(es, b); es.b_lay[at].line_fit = v; }
fn bx_set_flow_cw(es: Es&, b: i64, v: f64) { if v == -1.0 && es.boxes[b].lay < 0 { return; } let at = bx_lay_at(es, b); es.b_lay[at].flow_cw = v; }
fn bx_set_lw(es: Es&, b: i64, v: f64) { if v == -1.0 && es.boxes[b].lay < 0 { return; } let at = bx_lay_at(es, b); es.b_lay[at].lw = v; }
fn bx_set_lh(es: Es&, b: i64, v: f64) { if v == -2.0 && es.boxes[b].lay < 0 { return; } let at = bx_lay_at(es, b); es.b_lay[at].lh = v; }
fn bx_set_lc(es: Es&, b: i64, v: f64) { if v == -2.0 && es.boxes[b].lay < 0 { return; } let at = bx_lay_at(es, b); es.b_lay[at].lc = v; }

fn bx_top(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return 0; } return es.b_ext[x].top; }
fn bx_t0(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return 0; } return es.b_ext[x].t0; }
fn bx_t1(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].t1; }
fn bx_part(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].part; }
fn bx_imin(es: const Es&, b: i64) -> f64 { let x = es.boxes[b].ext; if x < 0 { return -1.0; } return es.b_ext[x].imin; }
fn bx_imax(es: const Es&, b: i64) -> f64 { let x = es.boxes[b].ext; if x < 0 { return -1.0; } return es.b_ext[x].imax; }
fn bx_imh(es: const Es&, b: i64) -> f64 { let x = es.boxes[b].ext; if x < 0 { return -1.0; } return es.b_ext[x].imh; }
fn bx_cdy(es: const Es&, b: i64) -> f64 { let x = es.boxes[b].ext; if x < 0 { return 0.0; } return es.b_ext[x].cdy; }
fn bx_cspan(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return 1; } return es.b_ext[x].cspan; }
fn bx_marker(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].marker; }
fn lb_gaps(es: const Es&, q: const LBox&) -> i64 { return if q.ext < 0 { -1 } else { es.b_ext[q.ext].gaps }; }
// Are lines drawn between its columns or items?
fn lb_ruled(es: const Es&, q: const LBox&) -> bool { return lb_cr_n(es, q) > 0 || lb_gaps(es, q) >= 0 || lb_marks(es, q) > 0; }
fn lb_marks(es: const Es&, q: const LBox&) -> i64 { return if q.ext < 0 { 0 } else { es.b_ext[q.ext].marks_n }; }
fn bx_grid(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].grid; }
fn bx_tf(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].tf; }
fn bx_ln_n(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return 0; } return es.b_ext[x].ln_n; }
fn bx_sl_n(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return 0; } return es.b_ext[x].sl_n; }
fn bx_cr_n(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return 0; } return es.b_ext[x].cr_n; }
fn bx_tbl(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].tbl; }
fn bx_m3(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].m3; }
fn bx_sub(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].sub; }
fn bx_leg(es: const Es&, b: i64) -> f64 { let x = es.boxes[b].ext; if x < 0 { return 0.0; } return es.b_ext[x].leg; }
fn bx_leg_off(es: const Es&, b: i64) -> f64 { let x = es.boxes[b].ext; if x < 0 { return 0.0; } return es.b_ext[x].leg_off; }
fn bx_sdx(es: const Es&, b: i64) -> f64 { let x = es.boxes[b].ext; if x < 0 { return 0.0; } return es.b_ext[x].sdx; }
fn bx_sdy(es: const Es&, b: i64) -> f64 { let x = es.boxes[b].ext; if x < 0 { return 0.0; } return es.b_ext[x].sdy; }
fn bx_stx(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].stx; }
fn bx_sty(es: const Es&, b: i64) -> i64 { let x = es.boxes[b].ext; if x < 0 { return -1; } return es.b_ext[x].sty; }

fn bx_set_top(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].top = v as i32; }
fn bx_set_t0(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].t0 = v as i32; }
fn bx_set_t1(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].t1 = v as i32; }
fn bx_set_part(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].part = v as i32; }
fn bx_set_imin(es: Es&, b: i64, v: f64) { if v == -1.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].imin = v; }
fn bx_set_imax(es: Es&, b: i64, v: f64) { if v == -1.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].imax = v; }
fn bx_set_imh(es: Es&, b: i64, v: f64) { if v == -1.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].imh = v; }
fn bx_set_sw(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sw = v; }
fn bx_set_sh(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sh = v; }
fn bx_set_sux(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sux = v; }
fn bx_set_suy(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].suy = v; }
fn bx_set_cdy(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].cdy = v; }
fn bx_set_alpha(es: Es&, b: i64, v: f64) { if v == 1.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].alpha = v; }
fn bx_set_cspan(es: Es&, b: i64, v: i64) { if v == 1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].cspan = v as i32; }
fn bx_set_rspan(es: Es&, b: i64, v: i64) { if v == 1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].rspan = v as i32; }
fn bx_set_marker(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].marker = v as i32; }
fn bx_set_mkind(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].mkind = v as i32; }
fn bx_set_mst(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].mst = v as i32; }
fn bx_set_grid(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].grid = v as i32; }
fn bx_set_garea(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].garea = v as i32; }
fn bx_set_tf(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].tf = v as i32; }
fn bx_set_ln(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].ln = v as i32; }
fn bx_set_ln_n(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].ln_n = v as i32; }
fn bx_set_sl(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sl = v as i32; }
fn bx_set_sl_n(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sl_n = v as i32; }
fn bx_set_cr(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].cr = v as i32; }
fn bx_set_cr_n(es: Es&, b: i64, v: i64) { if v == 0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].cr_n = v as i32; }
fn bx_set_tbl(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].tbl = v as i32; }
fn bx_set_cap_t(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].cap_t = v; }
fn bx_set_cap_b(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].cap_b = v; }
fn bx_set_m3(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].m3 = v as i32; }
fn bx_set_sub(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sub = v as i32; }
fn bx_set_leg(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].leg = v; }
fn bx_set_leg_off(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].leg_off = v; }
fn bx_set_cont(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].cont = v; }
fn bx_set_sdx(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sdx = v; }
fn bx_set_sdy(es: Es&, b: i64, v: f64) { if v == 0.0 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sdy = v; }
fn bx_set_ostx(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].ostx = v as i32; }
fn bx_set_osty(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].osty = v as i32; }
fn bx_set_stx(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].stx = v as i32; }
fn bx_set_sty(es: Es&, b: i64, v: i64) { if v == -1 && es.boxes[b].ext < 0 { return; } let at = bx_ext_at(es, b); es.b_ext[at].sty = v as i32; }

// Direct readers from a loaded LBox value.
fn lb_mt(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].mt; }
fn lb_mr(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].mr; }
fn lb_mb(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].mb; }
fn lb_ml(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].ml; }
fn lb_pt(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].pt; }
fn lb_pr(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].pr; }
fn lb_pb(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].pb; }
fn lb_pl(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].pl; }
fn lb_bt(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].bt; }
fn lb_br(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].br; }
fn lb_bb(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].bb; }
fn lb_bl(es: const Es&, q: const LBox&) -> f64 { if q.edges < 0 { return 0.0; } return es.b_edges[q.edges].bl; }
fn lb_b0(es: const Es&, q: const LBox&) -> f64 { if q.lay < 0 { return -1.0; } return es.b_lay[q.lay].b0; }
fn lb_b1(es: const Es&, q: const LBox&) -> f64 { if q.lay < 0 { return -1.0; } return es.b_lay[q.lay].b1; }
fn lb_lh(es: const Es&, q: const LBox&) -> f64 { if q.lay < 0 { return -2.0; } return es.b_lay[q.lay].lh; }
fn lb_lc(es: const Es&, q: const LBox&) -> f64 { if q.lay < 0 { return -2.0; } return es.b_lay[q.lay].lc; }
fn lb_sw(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].sw; }
fn lb_sh(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].sh; }
fn lb_sux(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].sux; }
fn lb_suy(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].suy; }
fn lb_cdy(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].cdy; }
fn lb_alpha(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 1.0; } return es.b_ext[q.ext].alpha; }
fn lb_cspan(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 1; } return es.b_ext[q.ext].cspan; }
fn lb_rspan(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 1; } return es.b_ext[q.ext].rspan; }
fn lb_marker(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].marker; }
fn lb_mkind(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 0; } return es.b_ext[q.ext].mkind; }
fn lb_mst(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].mst; }
fn lb_garea(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].garea; }
fn lb_tf(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].tf; }
fn lb_ln(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 0; } return es.b_ext[q.ext].ln; }
fn lb_ln_n(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 0; } return es.b_ext[q.ext].ln_n; }
fn lb_sl(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 0; } return es.b_ext[q.ext].sl; }
fn lb_sl_n(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 0; } return es.b_ext[q.ext].sl_n; }
fn lb_cr(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 0; } return es.b_ext[q.ext].cr; }
fn lb_cr_n(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return 0; } return es.b_ext[q.ext].cr_n; }
fn lb_tbl(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].tbl; }
fn lb_cap_t(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].cap_t; }
fn lb_cap_b(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].cap_b; }
fn lb_m3(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].m3; }
fn lb_sub(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].sub; }
fn lb_leg(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].leg; }
fn lb_cont(es: const Es&, q: const LBox&) -> f64 { if q.ext < 0 { return 0.0; } return es.b_ext[q.ext].cont; }
fn lb_ostx(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].ostx; }
fn lb_osty(es: const Es&, q: const LBox&) -> i64 { if q.ext < 0 { return -1; } return es.b_ext[q.ext].osty; }

// Packed 32-bit RGBA color stored in CVal.s for CV_COLOR.
fn cv_rgba(v: CVal) -> i64 { return (v.s as! u32) as i64; }

// Side-arena accessors for rare DNode fields.
fn nd_ext_at(es: Es&, n: i64) -> i64 {
    var x: i64 = es.nodes[n].ext;
    if x < 0 {
        if es.free_node_ext >= 0 {
            x = es.free_node_ext;
            es.free_node_ext = es.node_ext[x].content;
            es.node_ext[x] = DNodeExt {};
        } else {
            x = es.node_ext.len;
            es.node_ext.push(DNodeExt {});
        }
        es.nodes[n].ext = x as i32;
    }
    return x;
}
fn nd_ext_free(es: Es&, x: i64) {
    if x < 0 { return; }
    es.node_ext[x] = DNodeExt { content: es.free_node_ext };
    es.free_node_ext = x as i32;
}
fn nd_creation_trace(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return -1; } return es.node_ext[x].creation_trace; }
fn nd_trace_epoch(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return 0; } return es.node_ext[x].trace_epoch; }
fn nd_backend(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return 0; } return es.node_ext[x].backend as i64; }
fn nd_content(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return -1; } return es.node_ext[x].content; }
fn nd_shadow(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return -1; } return es.node_ext[x].shadow; }
fn nd_picker(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return -1; } return es.node_ext[x].picker; }
fn nd_host(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return -1; } return es.node_ext[x].host; }
fn nd_slot_node(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return -1; } return es.node_ext[x].slot_node; }
fn nd_slot_start(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return 0; } return es.node_ext[x].slot_start; }
fn nd_slot_len(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return 0; } return es.node_ext[x].slot_len; }
fn nd_slot_manual(es: const Es&, n: i64) -> bool { let x = es.nodes[n].ext; if x < 0 { return false; } return es.node_ext[x].slot_manual; }
fn nd_shadow_closed(es: const Es&, n: i64) -> bool { let x = es.nodes[n].ext; if x < 0 { return false; } return es.node_ext[x].shadow_closed; }
// Consecutive import ranges for a single stylesheet owner.
fn clear_sheet_sources(es: Es&, n: i64) {
    var key = n << 32;
    while es.sheet_sources.contains(key) {
        es.sheet_sources.remove(key);
        key += 1;
    }
    es.sheet_base.remove(n);
}
fn nd_value(es: const Es&, n: i64) -> i64 { let x = es.nodes[n].ext; if x < 0 { return -1; } return es.node_ext[x].value; }
fn nd_sx(es: const Es&, n: i64) -> f64 { let x = es.nodes[n].ext; if x < 0 || es.node_ext[x].suspend_x { return 0.0; } return es.node_ext[x].sx; }
fn nd_sy(es: const Es&, n: i64) -> f64 { let x = es.nodes[n].ext; if x < 0 || es.node_ext[x].suspend_y { return 0.0; } return es.node_ext[x].sy; }
fn nd_set_backend(es: Es&, n: i64, v: i64) { if v == 0 && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].backend = v as! u32; }
fn nd_set_content(es: Es&, n: i64, v: i64) { if v < 0 && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].content = v as i32; }
fn nd_set_shadow(es: Es&, n: i64, v: i64) { if v < 0 && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].shadow = v as i32; }
fn nd_set_host(es: Es&, n: i64, v: i64) { if v < 0 && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].host = v as i32; }
fn nd_set_slot_node(es: Es&, n: i64, v: i64) { if v < 0 && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].slot_node = v as i32; }
fn nd_set_slot_span(es: Es&, n: i64, s0: i64, sn: i64) { let x = nd_ext_at(es, n); es.node_ext[x].slot_start = s0 as i32; es.node_ext[x].slot_len = sn as i32; }
fn nd_set_slot_manual(es: Es&, n: i64, v: bool) { if !v && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].slot_manual = v; }
fn nd_set_shadow_closed(es: Es&, n: i64, v: bool) { if !v && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].shadow_closed = v; }
fn nd_set_value(es: Es&, n: i64, v: i64) { if v < 0 && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].value = v as i32; }
fn nd_set_sx(es: Es&, n: i64, v: f64) { if v == 0.0 && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].sx = v; }
fn nd_set_sy(es: Es&, n: i64, v: f64) { if v == 0.0 && es.nodes[n].ext < 0 { return; } let at = nd_ext_at(es, n); es.node_ext[at].sy = v; }

// Side-arena accessors for rare Style fields.
fn st_ext_at(es: Es&, st: i64) -> i64 {
    var x: i64 = es.styles[st].extra;
    if x < 0 { x = es.style_ext.len; es.style_ext.push(StyleExtra {}); es.styles[st].extra = x as i32; }
    return x;
}
fn st_full(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].full; }
fn st_zoom(es: const Es&, st: i64) -> f64 { let x = es.styles[st].extra; if x < 0 { return 1.0; } return es.style_ext[x].zoom; }
fn st_before(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].before; }
fn st_after(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].after; }
fn st_marker(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].marker; }
fn st_first_line(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].first_line; }
fn st_glyph(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].glyph; }
fn st_backdrop(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].backdrop; }
fn st_bare_before(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].bare_before; }
fn st_bare_after(es: const Es&, st: i64) -> i64 { let x = es.styles[st].extra; if x < 0 { return -1; } return es.style_ext[x].bare_after; }
fn st_set_full(es: Es&, st: i64, v: i64) { if v < 0 && es.styles[st].extra < 0 { return; } let at = st_ext_at(es, st); es.style_ext[at].full = v as i32; }
fn st_set_zoom(es: Es&, st: i64, v: f64) { if v == 1.0 && es.styles[st].extra < 0 { return; } let at = st_ext_at(es, st); es.style_ext[at].zoom = v; }
fn st_set_before(es: Es&, st: i64, v: i64) { if v < 0 && es.styles[st].extra < 0 { return; } let at = st_ext_at(es, st); es.style_ext[at].before = v as i32; }
fn st_set_after(es: Es&, st: i64, v: i64) { if v < 0 && es.styles[st].extra < 0 { return; } let at = st_ext_at(es, st); es.style_ext[at].after = v as i32; }
fn st_set_marker(es: Es&, st: i64, v: i64) { if v < 0 && es.styles[st].extra < 0 { return; } let at = st_ext_at(es, st); es.style_ext[at].marker = v as i32; }
fn st_set_first_line(es: Es&, st: i64, v: i64) { if v < 0 && es.styles[st].extra < 0 { return; } let at = st_ext_at(es, st); es.style_ext[at].first_line = v as i32; }
fn st_set_bare_before(es: Es&, st: i64, v: i64) { if v < 0 && es.styles[st].extra < 0 { return; } let at = st_ext_at(es, st); es.style_ext[at].bare_before = v as i32; }
fn st_set_bare_after(es: Es&, st: i64, v: i64) { if v < 0 && es.styles[st].extra < 0 { return; } let at = st_ext_at(es, st); es.style_ext[at].bare_after = v as i32; }

// Grow es.bytes by n zero bytes using memcpy-backed chunks instead of a
// scalar resize fill loop.
fn bytes_grow_zero(es: Es&, n: i64) {
    if n <= 0 { return; }
    if n < 4096 {
        es.bytes.resize(es.bytes.len + n, 0);
        return;
    }
    if es.zero_chunk.len == 0 { es.zero_chunk.resize(32768, 0); }
    let chunk = es.zero_chunk.len;
    var rem = n;
    while rem >= chunk {
        es.bytes.append(es.zero_chunk[..]);
        rem -= chunk;
    }
    if rem > 0 { es.bytes.append(es.zero_chunk[0..rem]); }
}

fn parsed_form_get(es: const Es&, control: i64) -> i64 {
    if es.parser_form_pairs.len == 0 { return -1; }
    let at = dict_or(es.parser_form, control, -1);
    if at < 0 { return -1; }
    return es.parser_form_pairs[at].owner;
}
fn parsed_form_remove_at(es: Es&, at: i64) {
    let end = es.parser_form_pairs.len - 1;
    es.parser_form.remove(es.parser_form_pairs[at].control);
    if at < end {
        let moved = es.parser_form_pairs[end];
        es.parser_form_pairs[at] = moved;
        es.parser_form.insert(moved.control, at);
    }
    es.parser_form_pairs.resize(end);
}
fn parsed_form_remove(es: Es&, control: i64) {
    let at = dict_or(es.parser_form, control, -1);
    if at >= 0 { parsed_form_remove_at(es, at); }
}
fn parsed_form_insert(es: Es&, control: i64, owner: i64) {
    let at = dict_or(es.parser_form, control, -1);
    if at >= 0 { es.parser_form_pairs[at].owner = owner; }
    else {
        es.parser_form.insert(control, es.parser_form_pairs.len);
        es.parser_form_pairs.push(ParserForm { control: control, owner: owner });
    }
}
