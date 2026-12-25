/* Native x86-64 JIT compiler and strict W^X fiber runtime for Goose Surf JS.
 *
 * Design highlights:
 * - Strict W^X code allocator: emits into heap scratch buffer, publishes via
 *   mprotect(RW) -> memcpy -> mprotect(RX) on touched pages only. Never RWX.
 * - Re-entrant 15-instruction x86-64 fiber switch (es_jit_switch) on a lazily
 *   mmap'd stack so JIT -> Goose native (e.g. Array.sort/DOM) -> JIT nests
 *   arbitrarily while keeping Goose's arena pointers safe across reallocations.
 * - Direct packed-struct access to Goose arenas with compile-time and runtime
 *   ABI layout verification.
 * - Flat native stack frames for TF_CLOSED functions (zero heap Env allocs).
 * - 4-way polymorphic property ICs + proto_ver prototype caches, global ICs,
 *   call ICs, inline arena bump allocation, dense array / TypedArray / Map
 *   fast paths, and unboxed i64 fast-entry for numeric recursive functions.
 */
#if defined(__linux__) && defined(__x86_64__)
#define _GNU_SOURCE
#include <errno.h>
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>
#if defined(__AVX2__)
#include <immintrin.h>
#endif

/* -------------------------------------------------------------------------
 * Packed Goose struct definitions (matching goosew --target native)
 * ------------------------------------------------------------------------- */
#pragma pack(push, 1)

typedef struct {
    int32_t proto;          /* +0 */
    int8_t  cls;            /* +4 */
    uint8_t extensible;     /* +5 */
    uint8_t immutable_proto;/* +6 */
    uint8_t callable;       /* +7 */
    uint8_t ctor;           /* +8 */
    uint8_t indexed;        /* +9 */
    int32_t first;          /* +10 */
    int32_t last;           /* +14 */
    int32_t count;          /* +18 */
    uint32_t el_start;      /* +22 */
    int32_t shape;          /* +26 */
    uint32_t el_len;        /* +30 */
    uint32_t el_cap;        /* +34 */
    int32_t seed_idx;       /* +38 */
    int32_t owner_realm;    /* +42 */
    int64_t a;              /* +46 */
    int64_t b;              /* +54 */
    int64_t c;              /* +62 */
    int64_t d;              /* +70 */
    uint64_t pv;            /* +78 */
} GsObj; /* 86 bytes */

typedef struct {
    int32_t key;            /* +0 */
    uint64_t v;             /* +4 */
    uint8_t flags;          /* +12 */
    int32_t next;           /* +13 */
} GsProp; /* 17 bytes */

typedef struct {
    int32_t parent;         /* +0 */
    int32_t start;          /* +4 */
    int32_t len;            /* +8 */
} GsEnv; /* 12 bytes */

typedef struct {
    int64_t start;          /* +0 */
    int64_t len;            /* +8 */
    uint32_t hash;          /* +16 */
    int32_t atom;           /* +20 */
    int32_t chain;          /* +24 */
    uint8_t hashed;         /* +28 */
    uint8_t managed;        /* +29 */
} GsStr; /* 30 bytes */

typedef struct {
    int32_t code_start;     /* +0 */
    int32_t code_len;       /* +4 */
    int32_t nslots;         /* +8 */
    int32_t name;           /* +12 */
    int32_t src_start;      /* +16 */
    int32_t src_end;        /* +20 */
    int32_t world;          /* +24 */
    int32_t nparams;        /* +28 */
    uint16_t flags;         /* +32 */
    int16_t param_start;    /* +34 */
    int16_t this_slot;      /* +36 */
    int32_t args_slot;      /* +38 */
    int16_t newtarget_slot; /* +42 */
    int16_t func_slot;      /* +44 */
    int16_t self_slot;      /* +46 */
    int16_t home_slot;      /* +48 */
} GsTmpl; /* 50 bytes */

typedef struct {
    int32_t getter;         /* +0 */
    int32_t setter;         /* +4 */
} GsAccessor; /* 8 bytes */

typedef struct {
    int32_t first;          /* +0 */
    int32_t last;           /* +4 */
    int32_t size;           /* +8 */
} GsMapTab; /* 12 bytes */

typedef struct {
    uint64_t key;           /* +0 */
    uint64_t v;             /* +8 */
    int32_t tab;            /* +16 */
    int32_t next;           /* +20 */
    int32_t chain;          /* +24 */
    uint8_t live;           /* +28 */
} GsMapEnt; /* 29 bytes */

typedef struct {
    int64_t top, limit, acc, left, right, exit, term_op, acc_op, warmup;
} GsReduction; /* 72 bytes */

typedef struct {
    uint64_t key;           /* +0 */
    int32_t prop;           /* +8 */
} GsPMapSlot; /* 12 bytes */

typedef struct {
    uint8_t  kind;          /* +0 */
    uint8_t  sdirty;        /* +1 */
    uint16_t state;         /* +2 */
    int32_t  name;          /* +4 */
    int32_t  ns;            /* +8 */
    int32_t  parent;        /* +12 */
    int32_t  first;         /* +16 */
    int32_t  last;          /* +20 */
    int32_t  next;          /* +24 */
    int32_t  prev;          /* +28 */
    int32_t  attr;          /* +32 */
    int32_t  data;          /* +36 */
    int32_t  wrap;          /* +40 */
    int32_t  values_prev;   /* +44 */
    int32_t  style_told;    /* +48 */
    int32_t  style;         /* +52 */
    int32_t  box;           /* +56 */
    int32_t  csrc;          /* +60 */
    int32_t  c0;            /* +64 */
    int32_t  cn;            /* +68 */
    int32_t  child_ver;     /* +72 */
    int32_t  ext;           /* +76 */
} GsDNode; /* 80 bytes */

typedef struct {
    int32_t name;           /* +0 */
    int32_t val;            /* +4 */
    int32_t resolved;       /* +8 */
    int32_t next;           /* +12 */
    int32_t ns;             /* +16 */
    int32_t local;          /* +20 */
} GsDAttr; /* 24 bytes */

#pragma pack(pop)

_Static_assert(sizeof(GsObj) == 86, "GsObj size mismatch");
_Static_assert(offsetof(GsObj, pv) == 78, "GsObj.pv offset mismatch");
_Static_assert(sizeof(GsProp) == 17, "GsProp size mismatch");
_Static_assert(sizeof(GsEnv) == 12, "GsEnv size mismatch");
_Static_assert(sizeof(GsStr) == 30, "GsStr size mismatch");
_Static_assert(sizeof(GsTmpl) == 50, "GsTmpl size mismatch");
_Static_assert(sizeof(GsAccessor) == 8, "GsAccessor size mismatch");
_Static_assert(sizeof(GsMapTab) == 12, "GsMapTab size mismatch");
_Static_assert(sizeof(GsMapEnt) == 29, "GsMapEnt size mismatch");
_Static_assert(sizeof(GsReduction) == 72, "GsReduction size mismatch");
_Static_assert(sizeof(GsPMapSlot) == 12, "GsPMapSlot size mismatch");
_Static_assert(sizeof(GsDNode) == 80, "GsDNode size mismatch");
_Static_assert(sizeof(GsDAttr) == 24, "GsDAttr size mismatch");

/* Goose foreign slice ABI (16-byte struct passed by value) */
typedef struct { GsObj *data; int64_t len; } SliceObj;
typedef struct { GsProp *data; int64_t len; } SliceProp;
typedef struct { uint64_t *data; int64_t len; } SliceU64;
typedef struct { GsEnv *data; int64_t len; } SliceEnv;
typedef struct { GsAccessor *data; int64_t len; } SliceAccessor;
typedef struct { const uint16_t *data; int64_t len; } SliceCU16;
typedef struct { uint16_t *data; int64_t len; } SliceU16;
typedef struct { const int32_t *data; int64_t len; } SliceCI32;
typedef struct { int32_t *data; int64_t len; } SliceI32;
typedef struct { const uint64_t *data; int64_t len; } SliceCU64;
typedef struct { const GsTmpl *data; int64_t len; } SliceCTmpl;
typedef struct { const GsReduction *data; int64_t len; } SliceCRed;
#define JIT_FREE_STRS 16384
typedef struct { GsStr *data; int64_t len; } SliceStr;
typedef struct { uint8_t *data; int64_t len; } SliceU8;
typedef struct { GsMapTab *data; int64_t len; } SliceMapTab;
typedef struct { GsMapEnt *data; int64_t len; } SliceMapEnt;
typedef struct { const int16_t *data; int64_t len; } SliceCI16;
typedef struct { GsPMapSlot *data; int64_t len; } SlicePMap;
typedef struct { const GsPMapSlot *data; int64_t len; } SliceCPMap;
typedef struct { GsDNode *data; int64_t len; } SliceDNode;
typedef struct { GsDAttr *data; int64_t len; } SliceDAttr;
typedef struct { int64_t *data; int64_t len; } SliceI64;

enum {
    NK_ELEMENT  = 1,
    NK_TEXT     = 3,
    NK_COMMENT  = 8,
    NK_DOCUMENT = 9,
    NK_DOCTYPE  = 10,
    NK_FRAGMENT = 11,
};

/* -------------------------------------------------------------------------
 * Value, Object, Property, Template, Opcode, and Yield constants
 * ------------------------------------------------------------------------- */
enum {
    VK_UNDEF  = 0,
    VK_NULL   = 1,
    VK_BOOL   = 2,
    VK_NUM    = 3,
    VK_STR    = 4,
    VK_SYM    = 5,
    VK_OBJ    = 6,
    VK_HOLE   = 7,
    VK_TDZ    = 8,
    VK_BIG    = 9,
    VK_SEED   = 10,
    VK_RETSIG = 50,
};

#define PV_TAG    0xFFF8000000000000ULL
#define PV_UNDEF  0xFFF8000000000000ULL
#define PV_NULL   0xFFF8000100000000ULL
#define PV_FALSE  0xFFF8000200000000ULL
#define PV_TRUE   0xFFF8000200000001ULL
#define PV_HOLE   0xFFF8000700000000ULL
#define PV_TDZ    0xFFF8000800000000ULL
#define PV_NAN    0x7FF8000000000000ULL
#define JIT_EXC   0xFFFFFFFFFFFFFFFFULL

#define HI_TAG_BASE 0xFFF80000U
#define HI_TAG_UNDEF 0xFFF80000U
#define HI_TAG_NULL  0xFFF80001U
#define HI_TAG_BOOL  0xFFF80002U
#define HI_TAG_STR   0xFFF80004U
#define HI_TAG_SYM   0xFFF80005U
#define HI_TAG_OBJ   0xFFF80006U
#define HI_TAG_HOLE  0xFFF80007U
#define HI_TAG_TDZ   0xFFF80008U
#define HI_TAG_BIG   0xFFF80009U
#define HI_TAG_SEED  0xFFF8000AU

static inline uint64_t pv_tag(int32_t k, int32_t r) {
    return PV_TAG | (((uint64_t)(k & 0xFFFF)) << 32) | (uint32_t)r;
}
static inline int32_t pv_k(uint64_t u) {
    return (u < PV_TAG) ? VK_NUM : (int32_t)((u >> 32) & 0xFFFF);
}
static inline int32_t pv_r(uint64_t u) { return (int32_t)(uint32_t)u; }
static inline double pv_f64(uint64_t u) {
    double d;
    memcpy(&d, &u, sizeof(d));
    return d;
}
static inline uint64_t pv_from_f64(double d) {
    if (d != d) return PV_NAN;
    uint64_t u;
    memcpy(&u, &d, sizeof(u));
    return u;
}
static inline int64_t fn_world(uint64_t pv) { return (int64_t)(pv & 0x7FFFFFFFULL); }
static inline int fn_mat(uint64_t pv) { return (pv & 0x80000000ULL) != 0; }

enum {
    OC_PLAIN = 0, OC_ARRAY = 1, OC_FUNC = 2, OC_NATIVE = 3, OC_BOUND = 4,
    OC_ERROR = 5, OC_BOOLEAN = 6, OC_NUMBER = 7, OC_STRING = 8, OC_SYMBOL = 9,
    OC_MAP = 10, OC_SET = 11, OC_REGEXP = 12, OC_DATE = 13, OC_PROMISE = 14,
    OC_ARGUMENTS = 15, OC_GENERATOR = 16, OC_ITER = 17, OC_HOST = 18,
    OC_WEAKMAP = 19, OC_WEAKSET = 20, OC_PROXY = 21, OC_BUFFER = 22,
    OC_NODE = 40,
};

enum {
    TK_U8 = 0, TK_I8 = 1, TK_U16 = 2, TK_I16 = 3, TK_U32 = 4, TK_I32 = 5,
    TK_F32 = 6, TK_F64 = 7, TK_U8C = 8, TK_I64 = 9, TK_U64 = 10, TK_F16 = 11,
};

enum { BF_DETACHED = 1 };
enum { ITK_ARRAY_VALUES = 0, ITK_DONE = 99 };
enum { NODE_DOC = 3 };

enum {
    PF_ENUM = 1, PF_WRITE = 2, PF_CONF = 4, PF_ACCESSOR = 8, PF_DELETED = 16,
    PF_DEFAULT = 7, PF_HIDDEN = 6,
};

enum {
    TF_ARROW = 1, TF_ASYNC = 2, TF_GEN = 4, TF_STRICT = 8, TF_CTOR = 16,
    TF_DERIVED = 32, TF_METHOD = 64, TF_SIMPLE_PARAMS = 128,
    TF_HAS_FIELDS = 256, TF_CLOSED = 512, TF_GETTER = 1024, TF_SETTER = 2048,
};

#define CODE_WIDE 65280
#define SMALL_PROPS 24

/* Opcodes (exact match with src/es_compile.goose) */
enum {
    OP_NOP = 0, OP_UNDEF = 1, OP_NULL = 2, OP_TRUE = 3, OP_FALSE = 4,
    OP_CONST = 5, OP_STR = 6, OP_POP = 7, OP_DUP = 8,
    OP_GET_LOCAL = 9, OP_SET_LOCAL = 10, OP_SET_LOCAL_POP = 11,
    OP_INC_LOCAL = 12, OP_DEC_LOCAL = 13,
    OP_GET_LOCAL_PROP = 14, OP_GET_LOCAL_METHOD = 15,
    OP_GET_LOCAL_ELEM = 16, OP_SET_LOCAL_ELEM_POP = 17,
    OP_ADD_LOCAL_LOCAL = 18, OP_SUB_LOCAL_LOCAL = 19, OP_ADD_PROP_POP = 20,
    OP_LT_LOCAL_JF = 21, OP_LE_LOCAL_JF = 22, OP_LT_LEN_JF = 23,
    OP_LT_IMM_JF = 24, OP_GT_IMM_JF = 25, OP_CONCAT = 26,
    OP_GET_VAR = 27, OP_SET_VAR = 28,
    OP_GET_GLOBAL = 29, OP_GET_GLOBAL_CALL = 30,
    OP_GET_PROP = 31, OP_GET_METHOD = 32, OP_SET_PROP = 33, OP_SET_PROP_POP = 34,
    OP_GET_ELEM = 35, OP_SET_ELEM = 36, OP_SET_ELEM_POP = 37,
    OP_NEW_OBJECT = 38, OP_NEW_ARRAY = 39, OP_ARRAY_PUSH = 40, OP_DEFINE_FIELD = 41,
    OP_CLOSURE = 42,
    OP_ADD = 43, OP_SUB = 44, OP_MUL = 45, OP_DIV = 46, OP_MOD = 47,
    OP_LT = 48, OP_GT = 49, OP_LE = 50, OP_GE = 51, OP_SEQ = 52, OP_SNE = 53,
    OP_CALL = 54, OP_RETURN = 55, OP_RET_UNDEF = 56, OP_STEP = 57,
    OP_JMP = 58, OP_JF = 59, OP_JT = 60, OP_JF_KEEP = 61, OP_JT_KEEP = 62,
    OP_REDUCE = 63, OP_SCAN = 64,
    OP_GET_ITER = 65, OP_ITER_STEP = 66, OP_FOR_IN = 67, OP_FOR_IN_NEXT = 68,
    OP_PUSH_ENV = 69, OP_POP_ENV = 70, OP_DROP_ENV = 71,
    OP_TO_STRING = 72, OP_NOT = 73,
    OP_DUP2 = 74, OP_SWAP = 75, OP_ROT3 = 76,
    OP_GET_VAR_CHK = 77, OP_SET_GLOBAL = 78, OP_COPY_ENV = 79,
    OP_SHL = 80, OP_SAR = 81, OP_SHR = 82, OP_BAND = 83, OP_BOR = 84, OP_BXOR = 85,
    OP_EQ = 86, OP_NE = 87, OP_NEG = 88, OP_TO_NUMERIC = 89, OP_PLUS = 90,
    OP_TYPEOF = 91, OP_INC = 92, OP_DEC = 93, OP_NEW = 94,
    OP_RETURN_RET = 95, OP_COMPLETION = 96, OP_THROW = 97,
    OP_TRY_PUSH = 98, OP_CATCH_PUSH = 99, OP_TRY_POP = 100,
    OP_ITER_CLOSE = 101, OP_LOOP_CATCH = 102,
    OP_REDUCE_RESULT = 103, OP_SCAN_RESULT = 104,
    OP_ARG = 105, OP_GEN_START = 106, OP_YIELD = 107, OP_AWAIT = 108, OP_AWAIT_PROMISE = 109,
    /* Cold opcodes */
    OP_GET_PROP_KEEP = 110, OP_ROT4 = 111, OP_ROT5 = 112, OP_DUP3 = 113, OP_PICK = 114,
    OP_INIT_THIS = 115, OP_TYPEOF_GLOBAL = 116, OP_DECL_GVAR = 117, OP_DECL_GLEX = 118,
    OP_DEL_VAR = 119, OP_THIS_GLOBAL = 120, OP_GET_ELEM_KEEP = 121,
    OP_DEL_PROP = 122, OP_DEL_ELEM = 123, OP_DEFINE_ELEM = 124, OP_DEFINE_ACCESSOR = 125,
    OP_SPREAD_OBJ = 126, OP_ARRAY_HOLE = 127, OP_ARRAY_SPREAD = 128,
    OP_REGEX = 129, OP_TEMPLATE_OBJ = 130, OP_EXP = 131, OP_INSTANCEOF = 132, OP_IN = 133,
    OP_TO_OBJECT = 134, OP_BNOT = 135, OP_TO_KEY = 136,
    OP_JNN_KEEP = 137, OP_JNULLISH = 138, OP_CALL_SPREAD = 139, OP_NEW_SPREAD = 140,
    OP_SUPER_CALL = 141, OP_SUPER_CALL_SPREAD = 142, OP_DEFAULT_SUPER = 143,
    OP_SAVE_COMPLETION = 144, OP_SET_RET = 145, OP_RETHROW = 146,
    OP_GET_ASYNC_ITER = 147, OP_ASYNC_ITER_STEP = 148,
    OP_ITER_VALUE = 149, OP_ITER_REST = 150, OP_CLOSE_THROW = 151, OP_ASYNC_CLOSE = 152,
    OP_COPY_REST = 153, OP_REST_ARGS = 154, OP_CHECK_OBJ = 155, OP_WITH_HAS = 156,
    OP_HAS_PRIVATE = 157, OP_CLASS = 158, OP_CLASS_METHOD = 159, OP_CLASS_FIELD = 160,
    OP_CLASS_STATIC_BLOCK = 161, OP_INIT_FIELDS = 162,
    OP_GET_SUPER = 163, OP_SET_SUPER = 164, OP_THROW_CONST = 165, OP_THROW_TDZ = 166,
    OP_DEBUGGER = 167, OP_SET_FN_NAME = 168, OP_SET_HOME_OBJ = 169, OP_SET_HOME_OBJ_K = 170,
    OP_SET_PROTO_LIT = 171, OP_DELEGATE_YIELD = 172, OP_TYPEOF_VAR_DONE = 173,
    OP_CHECK_TDZ_THIS = 174, OP_PROLOGUE_DONE = 175, OP_SET_HOME = 176,
    OP_NEW_TARGET_CHECK = 177, OP_PRIVATE_NAME = 178, OP_DIRECT_EVAL = 179,
    OP_USING_ADD = 180, OP_DISPOSE_SYNC = 181, OP_DISPOSE_START = 182,
    OP_DISPOSE_POP = 183, OP_DISPOSE_CALL = 184, OP_DISPOSE_SUPPRESS = 185,
    OP_DISPOSE_FINISH = 186, OP_BREAK = 187, OP_ARG_MAP = 188, OP_ARG_LOAD = 189, OP_ARG_SYNC = 190,
};

/* Yield codes (exact match with src/es_jit.goose) */
enum {
    JIT_DONE_OK = 0, JIT_DONE_EXC = 1, JIT_DONE_BAIL = 2, JIT_DONE_MID = 3,
    JIT_REQ_REFILL = 10, JIT_REQ_GET_PROP = 11, JIT_REQ_SET_PROP = 12,
    JIT_REQ_GET_ELEM = 13, JIT_REQ_SET_ELEM = 14,
    JIT_REQ_GET_GLOBAL = 15, JIT_REQ_SET_GLOBAL = 16,
    JIT_REQ_CALL = 17, JIT_REQ_NEW = 18,
    JIT_REQ_ADD = 19, JIT_REQ_ARITH = 20, JIT_REQ_CMP = 21, JIT_REQ_LOOSE_EQ = 22,
    JIT_REQ_TO_NUM = 23, JIT_REQ_TO_STR = 24, JIT_REQ_TO_OBJ = 25,
    JIT_REQ_HOST_LEAF = 26, JIT_REQ_NATIVE_CALL = 27,
    JIT_REQ_THROW_VAL = 28, JIT_REQ_THROW_ERR = 29,
    JIT_REQ_DEFINE_FIELD = 30, JIT_REQ_ARRAY_PUSH = 31, JIT_REQ_EL_RESERVE = 32,
    JIT_REQ_GET_ITER = 33, JIT_REQ_ITER_STEP = 34, JIT_REQ_ITER_CLOSE = 35,
    JIT_REQ_FOR_IN = 36, JIT_REQ_FOR_IN_NEXT = 37, JIT_REQ_CONCAT = 38,
    JIT_REQ_CLOSURE = 39, JIT_REQ_MAKE_ARGS = 40,
    JIT_REQ_SEED_OBJ = 41, JIT_REQ_SEED_ENV = 42,
    JIT_REQ_DECL_GVAR = 43, JIT_REQ_DECL_GLEX = 44,
    JIT_REQ_INSTANCEOF = 45, JIT_REQ_IN = 46,
    JIT_REQ_DEL_PROP = 47, JIT_REQ_DEL_ELEM = 48, JIT_REQ_TYPEOF_GLOBAL = 49,
    JIT_REQ_GET_GLOBAL_IC = 50, JIT_REQ_PROTO_PROP = 51, JIT_REQ_REGEX = 52,
    JIT_REQ_PMAP_ADD = 53, JIT_REQ_MAP_SET = 54, JIT_REQ_COPY_ENV = 55,
    JIT_REQ_TYPE_OP = 56, JIT_REQ_SP_OP = 57, JIT_REQ_OBJECT_IS_STR = 58,
    JIT_REQ_STR_EQ = 59, JIT_REQ_STR_CMP = 60, JIT_REQ_ARRAY_PUSH_SLOW = 61,
    JIT_REQ_NEW_OBJ_PROP = 62, JIT_REQ_TYPED_GET = 63, JIT_REQ_TYPED_PUT = 64,
    JIT_REQ_CLASS_OP = 65, JIT_REQ_FINISH = 66,
};

/* -------------------------------------------------------------------------
 * Inline Caches, Compiled Function Table, Fiber State, and JitCtx
 * ------------------------------------------------------------------------- */
typedef struct {
    int32_t off[4];         /* 4-way polymorphic own-prop offsets (-1 = empty) */
    int32_t off_next;       /* round-robin eviction cursor */
    int8_t  off_by_cnt[8];  /* direct-mapped own-prop offset by (count - 1) for 1..8 props (-1 = empty) */
    int32_t proto;          /* cached prototype object id */
    int32_t proto_holder;   /* holder object on proto chain (-1 = confirmed missing) */
    int32_t proto_prop;     /* prop index on holder (-1 = confirmed missing, -2 = uncached) */
    int64_t proto_ver;      /* ctx->proto_ver when proto cache was filled */
    int32_t single_obj;     /* singleton object id (or oloop mono_cnt: -1=unseen, 0=poly, >0=count) */
    int32_t single_prop;    /* direct GsProp index on single_obj (or oloop mono_bytes = off*sizeof(GsProp)) */
    int32_t single_env_idx; /* direct env_vals index for non-configurable ES module getters (-1 = empty) */
    int32_t single_elem_env;/* env_vals index for `() => obj[key]` getter (-1 = empty) */
    int32_t single_elem_key;/* >=0: env_vals index of key; <=-2: literal atom key = -val-2 (-1 = empty) */
} JitPropIC;

typedef struct {
    int64_t ver;            /* ctx->proto_ver */
    int64_t world;
    int32_t kind;           /* 0=uncached, 1=lex(env_vals), 2=global_prop, 3=doc */
    int32_t idx;
} JitGlobalIC;

typedef struct {
    JitGlobalIC gic;        /* base global IC (must be first!) */
    int32_t m_idx;          /* cached GsProp index on Math object (-1 = uncached) */
    int32_t idx_bytes;      /* cached gic.idx * sizeof(GsProp) */
    int32_t m_idx_bytes;    /* cached m_idx * sizeof(GsProp) */
    int32_t pad;
    uint64_t m_obj_pv;      /* cached Math object PV */
    uint64_t m_fn_pv;       /* cached Math.<fn> native PV */
} JitMathIC;

typedef struct {
    int32_t tmpl;           /* cached OC_FUNC template id (-1 = uncached) */
    int32_t native_id;      /* cached OC_NATIVE id (-1 = none) */
    int32_t fobj;           /* last seen fobj */
    int32_t pad;
    uint64_t fobj_pv;       /* cached pv_tag(VK_OBJ, fobj) for 1-cmp monomorphic guard */
    int64_t world;          /* cached ctx->world for monomorphic guard */
    void *entry;            /* compiled entry_generic pointer */
} JitCallIC;

#define JIT_OSR_SKIP 0xFFFFFFFFFFFFFFFEULL
/* A frame that the interpreter started goes back to it, see jit_h_mid_out */
#define JIT_MID_EXIT 0xFFFFFFFFFFFFFFFDULL

typedef struct {
    void *entry;            /* entry_generic machine code pointer (NULL if not compiled) */
    void *entry_i64;        /* optional unboxed i64 fast entry */
    void *osr_entry;        /* optional Tier-2 OSR entry point */
    int32_t osr_pc;         /* loop header pc for osr_entry (-1 if none) */
    int32_t hits;           /* call counter before compilation */
    int8_t  status;         /* 0=unseen, 1=compiled, -1=unsupported */
    int8_t  osr_status;     /* 0=none, 1=compiled, -1=failed/skipped */
    int8_t  has_loop;
    int8_t  tier;           /* 1=tier1, 2=tier2 */
    int8_t  uses_newtarget; /* 1 if bytecode reads newtarget_slot */
    int8_t  ctor_n;         /* >0 if pure straight-line this.k=v constructor */
    int8_t  ctor_src[SMALL_PROPS];   /* >=0: param index, -1: constant */
    int32_t ctor_keys[SMALL_PROPS];  /* own property atom keys */
    uint64_t ctor_vals[SMALL_PROPS]; /* constant PV when ctor_src[i] < 0 */
    int32_t ctor_ok_proto;  /* proto verified clear of all ctor_keys */
    int64_t ctor_ok_pver;   /* proto_ver when ctor_ok_proto was verified */
    int32_t *call_pcs;      /* Tier-1 OP_CALL pcs for OSR feedback */
    JitCallIC **call_ics;   /* Tier-1 live JitCallICs for OSR feedback */
    int32_t ncalls;
    int32_t off_mid;        /* frame layout for jit_h_mid_in and jit_h_mid_out */
    int32_t off_locals;
    int32_t off_vstack;
    int32_t off_handlers;   /* 0 without try */
    int32_t nslots;         /* locals kept in the frame, -1 when they are in an env */
    void *mid_entry;        /* takes over a frame of the interpreter at a loop head */
    const uint32_t *mid_heads; /* count, then pc and code offset from `entry` of each head */
    int64_t uses_tmpl;      /* highest template in the code, inlined ones too */
    int8_t calls_finisher;  /* a function it called had to finish in the interpreter, see jit_h_finish */
} JitFunc;

#define MAX_FIBERS 128
#define MAX_TRY_DEPTH 16
#define MAX_MID_HEADS 32
#define MAX_MID_STACK 16 /* so that the operands and handlers of a loop head fit in 64 values */
#define JIT_STACK_SIZE (4u * 1024u * 1024u)
#define JIT_CODE_CAP   (32u * 1024u * 1024u)

typedef struct JitCtx JitCtx;

typedef struct {
    void *host_sp;
    void *jit_sp;
    uint8_t *stack_hi;      /* saved ctx->stack_cur before this fiber */
    void *start;            /* the function's entry or its mid_entry */
    int64_t fobj;
    uint64_t this_pv;
    int64_t argc;
    uint64_t args_copy[64];
    int64_t *req_out;       /* current Goose req[:] slice */
    uint64_t *args_out;     /* current Goose args[:] slice */
    int64_t *lens_out;      /* current Goose lens[:] slice */
    uint64_t result_pv;
    int64_t done_status;    /* JIT_DONE_OK or JIT_DONE_EXC */
    int64_t saved_world;
} JitFiber;

struct JitCtx {
    /* Arena pointers (hot fields at low offsets for compact disp8 addressing!) */
    GsObj *objs;            /* +0 */
    GsProp *props;          /* +8 */
    uint64_t *els;          /* +16 */
    GsEnv *envs;            /* +24 */
    uint64_t *env_vals;     /* +32 */
    GsStr *strs;            /* +40 */
    uint16_t *units;        /* +48 */
    uint8_t *bytes;         /* +56 */
    int64_t *lens;          /* +64: [0]=objs,[1]=props,[2]=els,[3]=envs,[4]=env_vals,[5]=strs,[6]=units,[7]=proto_ver,[8]=gc_free,[9]=maptabs,[10]=mapents,[11]=map_live */
    void *stack_limit;      /* +72: stack overflow guard threshold */
    int64_t proto_ver;      /* +80 */
    int64_t world;          /* +88 */
    int64_t global_obj;     /* +96 */
    int64_t this_global;    /* +104 */
    int64_t p_object;       /* +112 */
    int64_t p_array;        /* +120 */
    int64_t p_function;     /* +128 */
    int64_t a_length;       /* +136 */
    int64_t native_iter_next;/* +144 */
    int64_t doc_wrap;       /* +152 */
    int64_t meta_flags;     /* +160: bit0=debug, bit1=multi_realm, bit2=plain_arr_proto, bit3=names_used, bit4=gc_host, bit5=prelude */
    uint64_t exc_pv;        /* +168: packed es.exc when unwinding */
    int64_t cur_fobj;       /* +176: updated before yields for frame context */
    int64_t cur_tmpl;       /* +184 */
    int64_t cur_pc;         /* +192 */
    JitFunc **funcs_ptr;    /* +200 -> g_jit.funcs */
    int64_t funcs_cap;      /* +208 */

    /* Arena capacities (Goose slice lengths) */
    int64_t objs_cap;
    int64_t props_cap;
    int64_t els_cap;
    int64_t envs_cap;
    int64_t env_vals_cap;
    int64_t strs_cap;
    int64_t units_cap;
    int64_t bytes_len;

    /* Read-only / secondary arenas */
    GsAccessor *accessors;
    int64_t accessors_len;
    const uint16_t *code;
    int64_t code_len;
    const int32_t *wide_code;
    int64_t wide_code_len;
    const int32_t *wide_base;
    int64_t wide_base_len;
    const uint64_t *consts;
    int64_t consts_len;
    const GsTmpl *tmpls;
    int64_t tmpls_len;
    const GsReduction *reductions;
    int64_t reductions_len;
    GsMapTab *maptabs;
    int64_t maptabs_len;
    GsMapEnt *mapents;
    int64_t mapents_len;
    int32_t *map_buckets;
    int64_t map_buckets_len;
    const int16_t *tmpl_tier;
    int64_t tmpl_tier_len;
    uint64_t *proto_bits;
    int64_t proto_bits_len;
    GsPMapSlot *pmap_slots;
    int64_t pmap_slots_len;
    const GsPMapSlot *base_pmap;
    int64_t base_pmap_len;
    GsDNode *nodes;
    int64_t nodes_cap;
    GsDAttr *attrs;
    int64_t attrs_cap;

    /* Additional atoms/protos */
    int64_t p_string, p_number, p_boolean, p_symbol, p_bigint, p_array_iter;
    int64_t a_prototype, a_name, a_last_index, a_undefined, a_null, a_true, a_false;
    int64_t a_object, a_function, a_number, a_string, a_boolean, a_symbol, a_bigint, a_empty;
    int64_t a_value, a_writable, a_enumerable, a_configurable, a_get, a_set;
    int64_t obj_proto_desc_clean_ver;
    int64_t sym_has_instance_key, fn_has_instance_obj;
    int64_t array_proto_ver, realms_len, gc_floor, quiet_tmpls;

    /* Direct C DOM host_leaf fast-path state (browser mode only) */
    int64_t dom_doc, dom_watch, dom_doc_prop, dom_doc_getter, dom_document;
    int64_t dom_hp_autofocus, dom_damage_len, dom_protos_count;
    int64_t dom_doc_ver, dom_map_size_ver;
    int32_t dom_a_class, dom_a_text, dom_a_form, dom_a_select;
    int32_t dom_a_video, dom_a_audio, dom_a_script, dom_a_style, dom_a_textarea;
    int32_t dom_a_geo, dom_a_umedia, dom_a_install, dom_a_link, dom_a_img;
    int32_t dom_a_iframe, dom_a_frame, dom_a_object, dom_a_meta;
    int32_t dom_a_option, dom_a_optgroup, dom_a_details, dom_a_summary;
    int64_t dom_tag_proto_ver;
    int64_t dom_tag_proto_cnt;
    struct {
        int32_t sid;
        int32_t proto;
    } dom_tag_proto[64]; /* open-addressed cache: tag atom sid -> HTML element prototype (sid=-1 empty) */
    int32_t dom_uc_gen;
    struct {
        int32_t in_sid;
        int32_t out_sid;
    } dom_uc_tag[64]; /* direct-mapped cache: lowercase tag atom sid -> uppercase tag atom sid */

    /* Code arena (strict W^X) */
    uint8_t *code_base;
    size_t   code_used;
    size_t   code_cap;
    size_t   prelude_code_end;
    size_t   prelude_prop_ic_end;
    size_t   prelude_global_ic_end;
    size_t   prelude_call_ic_end;
    size_t   prelude_math_ic_end;
    void    *mega_stub;
    int      disabled;

    /* Reusable compiler scratch buffers (avoids per-template calloc/malloc/free churn) */
    void    *scratch_insns;
    size_t   scratch_insns_cap;
    size_t  *scratch_pc_off;
    size_t   scratch_pc_off_cap;
    uint8_t *scratch_ab;
    size_t   scratch_ab_cap;
    void    *scratch_fixups;
    size_t   scratch_fixups_cap;
    void    *scratch_exc;
    size_t   scratch_exc_cap;
    int32_t *scratch_vsp_q;
    size_t   scratch_vsp_q_cap;

    /* Fiber stack */
    uint8_t *jit_stack;
    uint8_t *stack_cur;
    JitFiber fibers[MAX_FIBERS];
    int      fiber_depth;

    /* Compiled templates table */
    JitFunc *funcs;

    /* Chunked IC slabs (fixed pointers, small initial footprint, cleared in O(used) on GC) */
    JitPropIC   *prop_ic_slabs[256];
    size_t       prop_ic_used;
    JitGlobalIC *global_ic_slabs[64];
    size_t       global_ic_used;
    JitCallIC   *call_ic_slabs[64];
    size_t       call_ic_used;
    JitMathIC   *math_ics;
    size_t       math_ic_used;

    /* 256-entry direct-mapped (proto, key) -> proto_prop cache for polymorphic DOM/prototype reads */
    int64_t proto_cache_ver;
    struct {
        int32_t proto;
        int32_t key;
        int32_t prop;
        int32_t pad;
    } proto_cache[256];
    int32_t call_fwd_depth;

    /* Cached NodeList/HTMLCollection/TypedArray length getter proto checks */
    int32_t scan_proto;
    int32_t scan_proto_tier;
    int64_t scan_proto_ver;
    int32_t typed_len_proto;
    int32_t typed_len_ok;
    int64_t typed_len_ver;
    int64_t p_obj_no_enum_ver;
    int32_t p_obj_no_enum;

    /* Fast pristine Object.is cache (cleared on jit_on_gc) */
    int64_t ois_ver;
    int64_t ois_world;
    int32_t ois_gprop;
    int32_t ois_obj;
    int32_t ois_isprop;
    int32_t ois_is;
    int32_t tojson_atom;    /* cached "toJSON" string id (-1 = unknown) */
    int32_t str_num_gen;    /* nonzero once str_num_cache has entries */

    /* Direct-mapped (str_id, uint31) -> str_id concat cache (cleared on jit_on_gc!) */
    struct {
        int32_t base_sid;
        int32_t num;
        int32_t res_sid;
    } str_num_cache[1024];

    int64_t uses_tmpl;      /* highest template seen by the current compilation */

    /* A frame that moves between the interpreter and compiled code at a loop head */
    int64_t mid_want_out;   /* 1: such frames go back at their next loop head, 2: other frames finish there too */
    int64_t mid_inherit;    /* off_mid slot for the Tier-2 frame about to start */
    void *mid_target;       /* code of the loop head to enter at */
    int64_t mid_env, mid_entry_env, mid_env_start;
    int64_t mid_pc, mid_nstack, mid_ntry;
    uint64_t mid_vals[MAX_MID_STACK + 3 * MAX_TRY_DEPTH]; /* operand stack, then (pc, sp, env) of each handler */

    /* One permanent string per character below 256 (sid + 1, 0 = none yet) */
    int32_t char_sid[256];
    /* IDs whose text the collector freed. New strings take these first. */
    int64_t free_strs;
    int64_t free_at;
    int32_t free_sid[JIT_FREE_STRS];

    /* 256-entry direct-mapped (src, flags, world) -> compiled regex template cache */
    int32_t regex_cache_ready;
    struct {
        int32_t src;
        int32_t flags;
        int64_t world;
        int32_t sa;
        int32_t bits;
        int32_t prog;
        int32_t proto;
    } regex_cache[256];
};

static JitCtx g_jit;

/* -------------------------------------------------------------------------
 * Re-entrant x86-64 Fiber Switch & JIT Entry Trampolines
 * ------------------------------------------------------------------------- */
extern int64_t es_jit_switch(void **save_sp, void *load_sp, int64_t arg);
extern void es_jit_fiber_start(void);
extern uint64_t es_jit_call_entry(
    JitCtx *ctx, void *entry, int64_t fobj, uint64_t this_pv,
    const uint64_t *args, int64_t argc
);
extern uint64_t es_jit_call_osr(
    JitCtx *ctx, void *osr_entry, int64_t fobj, uint64_t this_pv,
    int64_t outer_env, const uint64_t *locals
);
static void es_jit_fiber_main(JitFiber *f) __attribute__((used));

__asm__(
    ".text\n"
    ".p2align 4\n"
    ".type es_jit_switch, @function\n"
    "es_jit_switch:\n"
    "  pushq %rbp\n"
    "  pushq %rbx\n"
    "  pushq %r12\n"
    "  pushq %r13\n"
    "  pushq %r14\n"
    "  pushq %r15\n"
    "  movq %rsp, (%rdi)\n"
    "  movq %rsi, %rsp\n"
    "  movq %rdx, %rax\n"
    "  popq %r15\n"
    "  popq %r14\n"
    "  popq %r13\n"
    "  popq %r12\n"
    "  popq %rbx\n"
    "  popq %rbp\n"
    "  retq\n"
    ".size es_jit_switch, .-es_jit_switch\n"

    ".p2align 4\n"
    ".type es_jit_fiber_start, @function\n"
    "es_jit_fiber_start:\n"
    "  movq %rax, %rdi\n"
    "  call es_jit_fiber_main\n"
    "  ud2\n"
    ".size es_jit_fiber_start, .-es_jit_fiber_start\n"

    /* uint64_t es_jit_call_entry(rdi=ctx, rsi=entry, rdx=fobj, rcx=this_pv, r8=args, r9=argc) */
    ".p2align 4\n"
    ".type es_jit_call_entry, @function\n"
    "es_jit_call_entry:\n"
    "  pushq %rbp\n"
    "  movq %rsp, %rbp\n"
    "  pushq %rbx\n"
    "  pushq %r12\n"
    "  pushq %r13\n"
    "  pushq %r14\n"
    "  pushq %r15\n"
    "  subq $8, %rsp\n"           /* 6 pushes + 8 = 56 (+8 ret = 64 -> rsp 16-byte aligned!) */
    "  movq %rdi, %rbx\n"         /* rbx = ctx */
    "  movq %rsi, %r11\n"         /* r11 = entry */
    "  movq %rdx, %rdi\n"         /* rdi = fobj */
    "  movq %rcx, %rsi\n"         /* rsi = this_pv */
    "  movq %r8, %r10\n"          /* r10 = args */
    /* Push extra args [3..argc-1] on stack in reverse order, keeping 16-byte alignment */
    "  cmpq $3, %r9\n"
    "  jle .Lce_no_extra\n"
    "  movq %r9, %rax\n"
    "  subq $3, %rax\n"           /* nextra = argc - 3 */
    "  testq $1, %rax\n"
    "  jz .Lce_even\n"
    "  subq $8, %rsp\n"           /* pad for 16-byte alignment */
    ".Lce_even:\n"
    "  movq %r9, %rax\n"
    ".Lce_push_loop:\n"
    "  decq %rax\n"
    "  pushq (%r10, %rax, 8)\n"
    "  cmpq $3, %rax\n"
    "  jg .Lce_push_loop\n"
    ".Lce_no_extra:\n"
    /* Load arg0..arg2 into rdx, rcx, r8 (args[0..2] are pre-filled with PV_UNDEF) */
    "  movq 0(%r10), %rdx\n"
    "  movq 8(%r10), %rcx\n"
    "  movq 16(%r10), %r8\n"
    /* Load pinned arena pointers */
    "  movq 0(%rbx), %r12\n"      /* r12 = ctx->objs */
    "  movq 8(%rbx), %r13\n"      /* r13 = ctx->props */
    "  movq 16(%rbx), %r14\n"     /* r14 = ctx->els */
    "  call *%r11\n"
    "  leaq -40(%rbp), %rsp\n"    /* drop any pushed extra args + align pad */
    "  popq %r15\n"
    "  popq %r14\n"
    "  popq %r13\n"
    "  popq %r12\n"
    "  popq %rbx\n"
    "  popq %rbp\n"
    "  retq\n"
    ".size es_jit_call_entry, .-es_jit_call_entry\n"

    /* uint64_t es_jit_call_osr(rdi=ctx, rsi=osr_entry, rdx=fobj, rcx=this_pv, r8=outer_env, r9=locals_ptr) */
    ".p2align 4\n"
    ".type es_jit_call_osr, @function\n"
    "es_jit_call_osr:\n"
    "  pushq %rbp\n"
    "  movq %rsp, %rbp\n"
    "  pushq %rbx\n"
    "  pushq %r12\n"
    "  pushq %r13\n"
    "  pushq %r14\n"
    "  pushq %r15\n"
    "  subq $8, %rsp\n"
    "  movq %rdi, %rbx\n"         /* rbx = ctx */
    "  movq %rsi, %r11\n"         /* r11 = osr_entry */
    "  movq %rdx, %rdi\n"         /* rdi = fobj */
    "  movq %rcx, %rsi\n"         /* rsi = this_pv */
    "  movq %r8, %rdx\n"          /* rdx = outer_env */
    "  movq %r9, %rcx\n"          /* rcx = locals_ptr */
    "  movq 0(%rbx), %r12\n"
    "  movq 8(%rbx), %r13\n"
    "  movq 16(%rbx), %r14\n"
    "  call *%r11\n"
    "  addq $8, %rsp\n"
    "  popq %r15\n"
    "  popq %r14\n"
    "  popq %r13\n"
    "  popq %r12\n"
    "  popq %rbx\n"
    "  popq %rbp\n"
    "  retq\n"
    ".size es_jit_call_osr, .-es_jit_call_osr\n"
);

/* -------------------------------------------------------------------------
 * Strict W^X Code Allocator
 * ------------------------------------------------------------------------- */
static int jit_init_arenas(JitCtx *ctx) {
    if (ctx->disabled) return 0;
    if (!ctx->code_base) {
        void *p = mmap(NULL, JIT_CODE_CAP, PROT_READ | PROT_EXEC,
                       MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
        if (p == MAP_FAILED) { ctx->disabled = 1; return 0; }
        ctx->code_base = (uint8_t *)p;
        ctx->code_cap = JIT_CODE_CAP;
        ctx->code_used = 0;
    }
    if (!ctx->jit_stack) {
        void *s = mmap(NULL, JIT_STACK_SIZE, PROT_READ | PROT_WRITE,
                       MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
        if (s == MAP_FAILED) { ctx->disabled = 1; return 0; }
        ctx->jit_stack = (uint8_t *)s;
        ctx->stack_cur = ctx->jit_stack + JIT_STACK_SIZE;
        ctx->stack_limit = ctx->jit_stack + (64u * 1024u);
    }
    return 1;
}

static void *jit_publish_code(JitCtx *ctx, const uint8_t *src, size_t len) {
    if (!jit_init_arenas(ctx)) return NULL;
    size_t off = (ctx->code_used + 15u) & ~15u;
    if (off + len > ctx->code_cap) return NULL;
    size_t p0 = off & ~4095u;
    size_t p1 = (off + len + 4095u) & ~4095u;
    if (mprotect(ctx->code_base + p0, p1 - p0, PROT_READ | PROT_WRITE) != 0) {
        ctx->disabled = 1;
        return NULL;
    }
    memcpy(ctx->code_base + off, src, len);
    if (mprotect(ctx->code_base + p0, p1 - p0, PROT_READ | PROT_EXEC) != 0) {
        ctx->disabled = 1;
        return NULL;
    }
    ctx->code_used = off + len;
    return ctx->code_base + off;
}

/* Fixed-pointer chunked IC slabs (256 slots/slab, allocated lazily so cold pages use ~28KB, not 5.5MB) */
#define IC_SLAB_SHIFT  8u
#define IC_SLAB_SIZE   (1u << IC_SLAB_SHIFT)
#define IC_SLAB_MASK   (IC_SLAB_SIZE - 1u)
#define MAX_PROP_ICS   (256u * IC_SLAB_SIZE)
#define MAX_GLOBAL_ICS (64u * IC_SLAB_SIZE)
#define MAX_CALL_ICS   (64u * IC_SLAB_SIZE)

static int jit_ensure_ic_pools(JitCtx *ctx) {
    (void)ctx;
    return 1;
}

static JitPropIC *jit_alloc_prop_ic(JitCtx *ctx) {
    if (ctx->prop_ic_used >= MAX_PROP_ICS) return NULL;
    size_t idx = ctx->prop_ic_used;
    size_t slab = idx >> IC_SLAB_SHIFT;
    if (!ctx->prop_ic_slabs[slab]) {
        ctx->prop_ic_slabs[slab] = (JitPropIC *)calloc(IC_SLAB_SIZE, sizeof(JitPropIC));
        if (!ctx->prop_ic_slabs[slab]) return NULL;
    }
    ctx->prop_ic_used = idx + 1;
    JitPropIC *ic = &ctx->prop_ic_slabs[slab][idx & IC_SLAB_MASK];
    ic->off[0] = ic->off[1] = ic->off[2] = ic->off[3] = -1;
    ic->off_next = 0;
    memset(ic->off_by_cnt, -1, sizeof(ic->off_by_cnt));
    ic->proto = -1;
    ic->proto_holder = -1;
    ic->proto_prop = -2;
    ic->proto_ver = -1;
    ic->single_obj = -1;
    ic->single_prop = -1;
    ic->single_env_idx = -1;
    ic->single_elem_env = -1;
    ic->single_elem_key = -1;
    return ic;
}

static JitGlobalIC *jit_alloc_global_ic(JitCtx *ctx) {
    if (ctx->global_ic_used >= MAX_GLOBAL_ICS) return NULL;
    size_t idx = ctx->global_ic_used;
    size_t slab = idx >> IC_SLAB_SHIFT;
    if (!ctx->global_ic_slabs[slab]) {
        ctx->global_ic_slabs[slab] = (JitGlobalIC *)calloc(IC_SLAB_SIZE, sizeof(JitGlobalIC));
        if (!ctx->global_ic_slabs[slab]) return NULL;
    }
    ctx->global_ic_used = idx + 1;
    JitGlobalIC *ic = &ctx->global_ic_slabs[slab][idx & IC_SLAB_MASK];
    ic->ver = -1; ic->world = -1; ic->kind = 0; ic->idx = -1;
    return ic;
}

#define MAX_MATH_ICS 256
static JitMathIC *jit_alloc_math_ic(JitCtx *ctx) {
    if (ctx->math_ic_used >= MAX_MATH_ICS) return NULL;
    if (!ctx->math_ics) {
        ctx->math_ics = (JitMathIC *)calloc(MAX_MATH_ICS, sizeof(JitMathIC));
        if (!ctx->math_ics) return NULL;
    }
    JitMathIC *mc = &ctx->math_ics[ctx->math_ic_used++];
    mc->gic.ver = -1; mc->gic.world = -1; mc->gic.kind = 0; mc->gic.idx = -1;
    mc->m_idx = -1; mc->idx_bytes = 0; mc->m_idx_bytes = 0; mc->m_obj_pv = 0; mc->m_fn_pv = 0;
    return mc;
}

static JitCallIC *jit_alloc_call_ic(JitCtx *ctx) {
    if (ctx->call_ic_used >= MAX_CALL_ICS) return NULL;
    size_t idx = ctx->call_ic_used;
    size_t slab = idx >> IC_SLAB_SHIFT;
    if (!ctx->call_ic_slabs[slab]) {
        ctx->call_ic_slabs[slab] = (JitCallIC *)calloc(IC_SLAB_SIZE, sizeof(JitCallIC));
        if (!ctx->call_ic_slabs[slab]) return NULL;
    }
    ctx->call_ic_used = idx + 1;
    JitCallIC *ic = &ctx->call_ic_slabs[slab][idx & IC_SLAB_MASK];
    ic->tmpl = -1; ic->native_id = -1; ic->fobj = -1;
    ic->fobj_pv = 0; ic->world = -1; ic->entry = NULL;
    return ic;
}

static JitFunc *jit_ensure_func(JitCtx *ctx, int64_t tmpl) {
    if (tmpl < 0) return NULL;
    if (tmpl >= ctx->funcs_cap) {
        int64_t ncap = ctx->funcs_cap ? ctx->funcs_cap * 2 : 1024;
        while (ncap <= tmpl) ncap *= 2;
        JitFunc *nf = (JitFunc *)realloc(ctx->funcs, (size_t)ncap * sizeof(JitFunc));
        if (!nf) return NULL;
        memset(nf + ctx->funcs_cap, 0, (size_t)(ncap - ctx->funcs_cap) * sizeof(JitFunc));
        ctx->funcs = nf;
        ctx->funcs_cap = ncap;
        ctx->funcs_ptr = &ctx->funcs;
    }
    return &ctx->funcs[tmpl];
}

/* -------------------------------------------------------------------------
 * Yield Helper (JIT fiber -> Goose runtime -> back to JIT fiber)
 * ------------------------------------------------------------------------- */
static uint64_t jit_yield(JitCtx *ctx, int64_t req_kind,
                          int64_t a1, int64_t a2, int64_t a3,
                          int64_t a4, int64_t a5, int64_t a6,
                          int64_t *out2, int64_t *out3) {
    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
    int64_t *req = f->req_out;
    req[0] = req_kind;
    req[1] = a1; req[2] = a2; req[3] = a3;
    req[4] = a4; req[5] = a5; req[6] = a6;
    req[12] = ctx->cur_fobj;
    req[13] = ctx->cur_tmpl;
    req[14] = ctx->cur_pc;
    req[15] = ctx->world;
    /* Reserve stack space below current RSP for any re-entrant nested fiber! */
    uint8_t *prev_cur = ctx->stack_cur;
    uintptr_t approx_sp = (uintptr_t)&req_kind;
    ctx->stack_cur = (uint8_t *)((approx_sp - 256u) & ~15ULL);
    es_jit_switch(&f->jit_sp, f->host_sp, req_kind);
    ctx->stack_cur = prev_cur;
    /* Goose resumed us with req[0]=res_pv, req[1]=ok, req[2..3]=extra, req[4]=exc_pv */
    int64_t ok = f->req_out[1];
    if (out2) *out2 = f->req_out[2];
    if (out3) *out3 = f->req_out[3];
    if (!ok) {
        ctx->exc_pv = (uint64_t)f->req_out[4];
        return JIT_EXC;
    }
    return (uint64_t)f->req_out[0];
}

static void jit_refill(JitCtx *ctx, int64_t kind, int64_t need) {
    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
    f->req_out[0] = JIT_REQ_REFILL;
    f->req_out[1] = kind;
    f->req_out[2] = need;
    uint8_t *prev_cur = ctx->stack_cur;
    uintptr_t approx_sp = (uintptr_t)&kind;
    ctx->stack_cur = (uint8_t *)((approx_sp - 256u) & ~15ULL);
    es_jit_switch(&f->jit_sp, f->host_sp, JIT_REQ_REFILL);
    ctx->stack_cur = prev_cur;
}

/* A string this code makes belongs to the collector, which finds it by
 * chain == -2 (text_adopt) or by the list of IDs it handed out. */
#define JIT_STR_NEW (-2)
static inline void jit_str_room(JitCtx *ctx) {
    if (ctx->free_strs == 0 && ctx->lens[5] >= ctx->strs_cap) jit_refill(ctx, 5, 1);
}
static inline int32_t jit_take_str(JitCtx *ctx) {
    if (ctx->free_strs > 0) {
        ctx->free_strs--;
        return ctx->free_sid[ctx->free_at++];
    }
    int32_t sid = (int32_t)ctx->lens[5];
    ctx->lens[5] = sid + 1;
    return sid;
}
static inline void jit_init_str(JitCtx *ctx, GsStr *ns) {
    int owned = ctx->gc_floor != 0;
    ns->hash = 0; ns->atom = -1; ns->hashed = 0;
    ns->chain = owned ? JIT_STR_NEW : -1; ns->managed = (uint8_t)owned;
}
static int32_t jit_char(JitCtx *ctx, int64_t start) {
    uint16_t c = ctx->units[start];
    if (c < 256 && ctx->char_sid[c] > 0) return ctx->char_sid[c] - 1;
    jit_str_room(ctx);
    int32_t sid = jit_take_str(ctx);
    GsStr *ns = &ctx->strs[sid];
    ns->start = start; ns->len = 1;
    jit_init_str(ctx, ns);
    if (c < 256 && ctx->gc_floor != 0) {
        ns->chain = -1; ns->managed = 0;
        ctx->char_sid[c] = sid + 1;
    }
    return sid;
}

/* -------------------------------------------------------------------------
 * Fast C Runtime Helpers (called from JIT; zero yield on common paths!)
 * ------------------------------------------------------------------------- */
static int jit_compile_template(JitCtx *ctx, int64_t tmpl);
static int jit_should_compile(JitCtx *ctx, int64_t tmpl, JitFunc *jf);
static inline int jit_typed_span(JitCtx *ctx, int32_t oid, int64_t *out_base, int64_t *out_len, int64_t *out_kind);
static inline int64_t jit_typed_size(int64_t k);

static inline int64_t jit_f64_to_index(double n) {
    if (n >= 0.0 && n < 4294967295.0) {
        int64_t i = (int64_t)n;
        if ((double)i == n) return i;
    }
    return -1;
}

static inline int32_t jit_to_int32_slow(double d) {
    if (!isfinite(d) || d == 0.0) return 0;
    double t = trunc(d);
    double m = fmod(t, 4294967296.0);
    if (m < 0.0) m += 4294967296.0;
    uint32_t u = (uint32_t)m;
    return (int32_t)u;
}

static inline uint32_t jit_to_uint32_slow(double d) {
    return (uint32_t)jit_to_int32_slow(d);
}

static inline int jit_is_proto_marked(JitCtx *ctx, int32_t o) {
    int64_t w = (int64_t)o >> 6;
    if (w < 0 || w >= ctx->proto_bits_len) return 0;
    return (int)((ctx->proto_bits[w] >> (o & 63)) & 1ULL);
}

static inline void jit_proto_touch(JitCtx *ctx, int32_t o) {
    if (o >= 0 && jit_is_proto_marked(ctx, o)) {
        ctx->proto_ver++;
        ctx->lens[7] = ctx->proto_ver;
    }
}

static inline uint64_t jit_pmap_hash(uint64_t k) {
    uint64_t x = k ^ (k >> 30);
    x *= 0xBF58476D1CE4E5B9ULL;
    return x ^ (x >> 27);
}
static inline uint64_t jit_pkey(int32_t obj, int32_t key) {
    return (((uint64_t)(uint32_t)obj) << 32) ^ (uint32_t)key;
}

static int32_t jit_own_prop_fast(JitCtx *ctx, int32_t obj, int32_t key) {
    const GsObj *o = &ctx->objs[obj];
    if (o->seed_idx >= 0) return -2; /* needs lazy seed materialization */
    if (!o->indexed) {
        if (o->shape == -2) {
            int64_t n = ctx->base_pmap_len;
            if (n == 0) return -1;
            uint64_t pk = jit_pkey(obj, key);
            int64_t i = (int64_t)(((jit_pmap_hash(pk) >> 32) * (uint64_t)n) >> 32);
            for (;;) {
                GsPMapSlot s = ctx->base_pmap[i];
                if (s.prop < 0) return -1;
                if (s.key == pk) return s.prop;
                if (++i == n) i = 0;
            }
        }
        if (o->shape >= 0) return -2; /* seed_index dictionary -> yield */
        int32_t p = o->first;
        if (p >= 0) {
            const GsProp *props = ctx->props;
            int32_t last = o->last;
            if (last - p + 1 == o->count) {
                for (int32_t i = p; i <= last; i++) {
                    if (props[i].key == key) return i;
                }
            } else {
                while (p >= 0) {
                    if (props[p].key == key) return p;
                    p = props[p].next;
                }
            }
        }
        return -1;
    } else {
        int64_t n = ctx->pmap_slots_len;
        if (n == 0) return -1;
        uint64_t pk = jit_pkey(obj, key);
        int64_t mask = n - 1;
        int64_t i = (int64_t)(jit_pmap_hash(pk) & (uint64_t)mask);
        for (;;) {
            GsPMapSlot s = ctx->pmap_slots[i];
            if (s.prop < 0) return -1;
            if (s.key == pk) return s.prop;
            i = (i + 1) & mask;
        }
    }
}

static int jit_str_eq_c(JitCtx *ctx, int32_t a, int32_t b) {
    if (a == b) return 1;
    GsStr sa = ctx->strs[a];
    GsStr sb = ctx->strs[b];
    if (sa.len != sb.len) return 0;
    if (sa.atom >= 0 && sa.atom == sb.atom) return 1;
    if (sa.atom >= 0 && sb.atom >= 0 && sa.atom != sb.atom) return 0;
    return memcmp(ctx->units + sa.start, ctx->units + sb.start, (size_t)sa.len * 2u) == 0;
}

static int64_t jit_str_cmp_c(JitCtx *ctx, int32_t a, int32_t b) {
    if (a == b) return 0;
    GsStr sa = ctx->strs[a];
    GsStr sb = ctx->strs[b];
    int64_t n = sa.len < sb.len ? sa.len : sb.len;
    const uint16_t *ua = ctx->units + sa.start;
    const uint16_t *ub = ctx->units + sb.start;
    for (int64_t i = 0; i < n; i++) {
        if (ua[i] != ub[i]) return ua[i] < ub[i] ? -1 : 1;
    }
    return (sa.len < sb.len) ? -1 : (sa.len > sb.len ? 1 : 0);
}

static int jit_str_index_c(JitCtx *ctx, int32_t id) {
    if (id < 0) return -1;
    GsStr s = ctx->strs[id];
    if (s.len <= 0 || s.len > 10) return -1;
    const uint16_t *u = ctx->units + s.start;
    int64_t c0 = u[0];
    if (c0 < 48 || c0 > 57) return -1;
    if (s.len == 1) return (int)(c0 - 48);
    if (c0 == 48) return -1;
    int64_t v = c0 - 48;
    for (int64_t i = 1; i < s.len; i++) {
        int64_t c = u[i];
        if (c < 48 || c > 57) return -1;
        v = v * 10 + (c - 48);
    }
    return (v < 4294967295LL) ? (int)v : -1;
}

static uint64_t jit_h_truthy(JitCtx *ctx, uint64_t u) {
    if (u < PV_TAG) {
        double d = pv_f64(u);
        return (d != 0.0 && d == d) ? 1ULL : 0ULL;
    }
    int32_t k = pv_k(u);
    if (k == VK_BOOL) return (uint32_t)u != 0 ? 1ULL : 0ULL;
    if (k == VK_OBJ || k == VK_SYM) return 1ULL;
    if (k == VK_STR) return ctx->strs[pv_r(u)].len > 0 ? 1ULL : 0ULL;
    if (k == VK_BIG) {
        return jit_yield(ctx, JIT_REQ_TYPE_OP, 22, pv_r(u), 0, 0, 0, 0, NULL, NULL);
    }
    return 0ULL;
}

static uint64_t jit_h_seq(JitCtx *ctx, uint64_t a, uint64_t b) {
    if (a < PV_TAG && b < PV_TAG) return pv_f64(a) == pv_f64(b) ? 1ULL : 0ULL;
    if (a == b) return 1ULL;
    int32_t ka = pv_k(a), kb = pv_k(b);
    if (ka != kb) return ((ka == VK_UNDEF && kb == VK_HOLE) || (ka == VK_HOLE && kb == VK_UNDEF)) ? 1ULL : 0ULL;
    if (ka == VK_STR || ka == VK_BIG) return jit_str_eq_c(ctx, pv_r(a), pv_r(b)) ? 1ULL : 0ULL;
    return 0ULL;
}

static uint64_t jit_h_object_is(JitCtx *ctx, uint64_t a, uint64_t b) {
    if (a == b) return PV_TRUE;
    int32_t ka = pv_k(a), kb = pv_k(b);
    if (ka == kb && (ka == VK_STR || ka == VK_BIG)) {
        return jit_str_eq_c(ctx, pv_r(a), pv_r(b)) ? PV_TRUE : PV_FALSE;
    }
    return PV_FALSE;
}

static uint64_t jit_h_typeof(JitCtx *ctx, uint64_t u) {
    if (u < PV_TAG) return pv_tag(VK_STR, (int32_t)ctx->a_number);
    switch (pv_k(u)) {
        case VK_UNDEF: return pv_tag(VK_STR, (int32_t)ctx->a_undefined);
        case VK_NULL:  return pv_tag(VK_STR, (int32_t)ctx->a_object);
        case VK_BOOL:  return pv_tag(VK_STR, (int32_t)ctx->a_boolean);
        case VK_STR:   return pv_tag(VK_STR, (int32_t)ctx->a_string);
        case VK_SYM:   return pv_tag(VK_STR, (int32_t)ctx->a_symbol);
        case VK_BIG:   return pv_tag(VK_STR, (int32_t)ctx->a_bigint);
        case VK_OBJ:
            return pv_tag(VK_STR, ctx->objs[pv_r(u)].callable ? (int32_t)ctx->a_function : (int32_t)ctx->a_object);
        default:       return pv_tag(VK_STR, (int32_t)ctx->a_undefined);
    }
}

/* Inline bump object allocator */
static int32_t jit_alloc_obj(JitCtx *ctx, int32_t proto, int8_t cls) {
    int32_t owner = -1;
    if ((ctx->meta_flags & 2) && (cls == OC_PLAIN || cls == OC_ARRAY || cls == OC_PROXY || cls == OC_BOUND)) {
        owner = (int32_t)(ctx->world >> 8);
    }
    int32_t id;
    int64_t gf = ctx->lens[8];
    if (gf >= 0) {
        id = (int32_t)gf;
        ctx->lens[8] = ctx->objs[id].a;
    } else {
        int64_t len = ctx->lens[0];
        if (len >= ctx->objs_cap) {
            jit_refill(ctx, 0, 1);
            len = ctx->lens[0];
        }
        id = (int32_t)len;
        ctx->lens[0] = len + 1;
    }
    GsObj *o = &ctx->objs[id];
    o->proto = proto;
    o->cls = cls;
    o->extensible = 1;
    o->immutable_proto = 0;
    o->callable = 0;
    o->ctor = 0;
    o->indexed = 0;
    o->first = -1;
    o->last = -1;
    o->count = 0;
    o->el_start = 0;
    o->shape = -1;
    o->el_len = 0;
    o->el_cap = 0;
    o->seed_idx = -1;
    o->owner_realm = owner;
    o->a = -1; o->b = -1; o->c = -1; o->d = -1;
    o->pv = PV_UNDEF;
    return id;
}

static uint64_t jit_h_new_obj(JitCtx *ctx) {
    return pv_tag(VK_OBJ, jit_alloc_obj(ctx, (int32_t)ctx->p_object, OC_PLAIN));
}

static uint64_t jit_h_new_array(JitCtx *ctx) {
    return pv_tag(VK_OBJ, jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY));
}

static int32_t jit_alloc_prop(JitCtx *ctx, int32_t obj_id, int32_t key, uint64_t v, uint8_t flags) {
    int64_t plen = ctx->lens[1];
    if (plen >= ctx->props_cap) {
        jit_refill(ctx, 1, 1);
        plen = ctx->lens[1];
    }
    int32_t pid = (int32_t)plen;
    ctx->lens[1] = plen + 1;
    GsObj *o = &ctx->objs[obj_id];
    GsProp *p = &ctx->props[pid];
    p->key = key;
    p->v = v;
    p->flags = flags;
    p->next = -1;
    int32_t last = o->last;
    if (last >= 0) ctx->props[last].next = pid;
    else o->first = pid;
    o->last = pid;
    o->count++;
    return pid;
}

static uint64_t jit_h_define_field(JitCtx *ctx, uint64_t obj_pv, int32_t key, uint64_t val_pv) {
    int32_t obj_id = pv_r(obj_pv);
    GsObj *o = &ctx->objs[obj_id];
    if (o->cls == OC_PLAIN && o->seed_idx < 0 && !o->indexed && o->shape == -1) {
        int32_t p = o->first;
        while (p >= 0) {
            if (ctx->props[p].key == key) {
                if ((ctx->props[p].flags & PF_ACCESSOR) != 0) goto slow;
                jit_proto_touch(ctx, obj_id);
                ctx->props[p].v = val_pv;
                ctx->props[p].flags = PF_DEFAULT;
                return obj_pv;
            }
            p = ctx->props[p].next;
        }
        if (o->count < SMALL_PROPS) {
            jit_proto_touch(ctx, obj_id);
            jit_alloc_prop(ctx, obj_id, key, val_pv, PF_DEFAULT);
            return obj_pv;
        }
    }
slow:
    return jit_yield(ctx, JIT_REQ_DEFINE_FIELD, obj_id, key, (int64_t)val_pv, 0, 0, 0, NULL, NULL);
}

/* Fused fast object literal creation: N distinct keys (N <= 6) */
static uint64_t jit_h_new_obj_lit(JitCtx *ctx, int32_t n, const int32_t *keys, const uint64_t *vals) {
    if (ctx->lens[1] + n > ctx->props_cap) jit_refill(ctx, 1, n);
    int32_t obj_id = jit_alloc_obj(ctx, (int32_t)ctx->p_object, OC_PLAIN);
    int32_t first = (int32_t)ctx->lens[1];
    ctx->lens[1] = first + n;
    GsProp *props = ctx->props;
    for (int32_t i = 0; i < n; i++) {
        GsProp *p = &props[first + i];
        p->key = keys[i];
        p->v = vals[i];
        p->flags = PF_DEFAULT;
        p->next = (i + 1 < n) ? (first + i + 1) : -1;
    }
    GsObj *o = &ctx->objs[obj_id];
    o->first = first;
    o->last = first + n - 1;
    o->count = n;
    return pv_tag(VK_OBJ, obj_id);
}

static uint64_t jit_h_array_push_elem(JitCtx *ctx, uint64_t arr_pv, uint64_t val_pv) {
    int32_t id = pv_r(arr_pv);
    GsObj *o = &ctx->objs[id];
    if (o->cls == OC_ARRAY && o->el_len <= o->el_cap) {
        uint32_t len = o->el_len;
        uint32_t cap = o->el_cap;
        if (len < cap) {
            ctx->els[o->el_start + len] = val_pv;
            o->el_len = len + 1;
            return arr_pv;
        }
        uint32_t ncap = cap ? cap * 2 : 4;
        int64_t el_end = ctx->lens[2];
        if (cap > 0 && (int64_t)(o->el_start + cap) == el_end) {
            int64_t add = (int64_t)(ncap - cap);
            if (el_end + add > ctx->els_cap) {
                jit_refill(ctx, 2, add);
                o = &ctx->objs[id];
                el_end = ctx->lens[2];
            }
            for (int64_t i = el_end; i < el_end + add; i++) ctx->els[i] = PV_HOLE;
            ctx->lens[2] = el_end + add;
            o->el_cap = ncap;
            ctx->els[o->el_start + len] = val_pv;
            o->el_len = len + 1;
            return arr_pv;
        } else {
            if (el_end + ncap > ctx->els_cap) {
                jit_refill(ctx, 2, ncap);
                o = &ctx->objs[id];
                el_end = ctx->lens[2];
            }
            if (len > 0) memcpy(ctx->els + el_end, ctx->els + o->el_start, (size_t)len * 8u);
            for (uint32_t i = len; i < ncap; i++) ctx->els[el_end + i] = PV_HOLE;
            ctx->lens[2] = el_end + ncap;
            o->el_start = (uint32_t)el_end;
            o->el_cap = ncap;
            ctx->els[el_end + len] = val_pv;
            o->el_len = len + 1;
            return arr_pv;
        }
    }
    return jit_yield(ctx, JIT_REQ_ARRAY_PUSH, id, (int64_t)val_pv, 0, 0, 0, 0, NULL, NULL);
}

/* Inline heap Env allocation / cleanup for non-TF_CLOSED functions */
static int64_t jit_h_env_push(JitCtx *ctx, int32_t parent, int32_t nslots) {
    if (ctx->lens[3] >= ctx->envs_cap) jit_refill(ctx, 3, 1);
    if (ctx->lens[4] + nslots > ctx->env_vals_cap) jit_refill(ctx, 4, nslots);
    int32_t eid = (int32_t)ctx->lens[3];
    int32_t start = (int32_t)ctx->lens[4];
    ctx->lens[3] = eid + 1;
    ctx->lens[4] = start + nslots;
    ctx->envs[eid].parent = parent;
    ctx->envs[eid].start = start;
    ctx->envs[eid].len = nslots;
    for (int32_t i = 0; i < nslots; i++) ctx->env_vals[start + i] = PV_UNDEF;
    return (int64_t)eid;
}

static int64_t jit_h_env_drop(JitCtx *ctx, int32_t env) {
    int32_t parent = ctx->envs[env].parent;
    if ((int64_t)env == ctx->lens[3] - 1) {
        ctx->lens[4] = ctx->envs[env].start;
        ctx->lens[3] = env;
    }
    return (int64_t)parent;
}

static uint64_t jit_h_closure(JitCtx *ctx, int32_t tmpl, int32_t env) {
    uint16_t tf = ctx->tmpls[tmpl].flags;
    if ((tf & (TF_GEN | TF_ASYNC)) != 0) {
        return jit_yield(ctx, JIT_REQ_CLOSURE, tmpl, env, ctx->world, 0, 0, 0, NULL, NULL);
    }
    int32_t o = jit_alloc_obj(ctx, (int32_t)ctx->p_function, OC_FUNC);
    GsObj *ob = &ctx->objs[o];
    ob->a = tmpl;
    ob->b = env;
    ob->pv = (uint64_t)(ctx->world & 0x7FFFFFFFLL);
    ob->callable = 1;
    ob->ctor = (tf & (TF_ARROW | TF_METHOD | TF_ASYNC | TF_GEN)) == 0 ? 1 : 0;
    return pv_tag(VK_OBJ, o);
}

/* -------------------------------------------------------------------------
 * Live/Static NodeList, TypedArray length, Host Leaf, and OP_SCAN Fast Paths
 * ------------------------------------------------------------------------- */
static inline int32_t jit_live_snapshot(JitCtx *ctx, int32_t oid) {
    const GsObj *o = &ctx->objs[oid];
    uint64_t v = o->pv;
    if (v < PV_TAG || pv_k(v) != VK_OBJ || o->b < 0) return -1;
    int64_t ow = o->c;
    int64_t cur;
    if (ow >= 0) {
        if (!ctx->nodes || ow >= ctx->lens[14] || ctx->nodes[ow].kind == 0) return -1;
        cur = (int64_t)ctx->nodes[ow].child_ver;
    } else {
        cur = ctx->lens[12]; /* es.dom_ver */
    }
    return (o->d == cur) ? pv_r(v) : -1;
}

static inline int jit_mark_proto_bit(JitCtx *ctx, int32_t proto) {
    int64_t word = ((int64_t)proto) >> 6;
    if (word < 0 || word >= ctx->proto_bits_len) return 0;
    ctx->proto_bits[word] |= (1ULL << (proto & 63));
    return 1;
}

static int32_t jit_scan_items(JitCtx *ctx, int32_t oid) {
    const GsObj *o = &ctx->objs[oid];
    int8_t cls = o->cls;
    if (cls == OC_ARRAY) return oid;
    int32_t items = oid, target = oid;
    if (cls == OC_PROXY) {
        items = jit_live_snapshot(ctx, oid);
        if (items < 0) return -1;
        target = (int32_t)o->a;
    } else if (cls != OC_ARGUMENTS || o->d != 1) {
        return -1;
    }
    const GsObj *to = &ctx->objs[target];
    if (to->count > 0 || to->seed_idx >= 0) {
        if (jit_own_prop_fast(ctx, target, (int32_t)ctx->a_length) != -1) return -1;
    }
    int32_t proto = to->proto;
    if (proto < 0 || ctx->objs[proto].cls != OC_PLAIN) return -1;
    int32_t tier = -1;
    if (ctx->scan_proto > 0 && ctx->scan_proto == proto && ctx->scan_proto_ver == ctx->proto_ver) {
        tier = ctx->scan_proto_tier;
    } else {
        if (!jit_mark_proto_bit(ctx, proto)) return -1;
        int32_t p = jit_own_prop_fast(ctx, proto, (int32_t)ctx->a_length);
        if (p >= 0 && (ctx->props[p].flags & (PF_DELETED | PF_ACCESSOR)) == PF_ACCESSOR) {
            int32_t getter = ctx->accessors[pv_r(ctx->props[p].v)].getter;
            if (getter >= 0 && ctx->objs[getter].cls == OC_FUNC) {
                int64_t tmpl = ctx->objs[getter].a;
                if (tmpl >= 0 && tmpl < ctx->tmpl_tier_len) tier = (int32_t)ctx->tmpl_tier[tmpl];
            }
        }
        if (tier == -6 || tier == -7) {
            ctx->scan_proto = proto;
            ctx->scan_proto_ver = ctx->proto_ver;
            ctx->scan_proto_tier = tier;
        }
    }
    if (tier == -6 || (tier == -7 && cls == OC_PROXY)) return items;
    return -1;
}

static int64_t jit_typed_plain_len(JitCtx *ctx, int32_t oid) {
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_HOST || o->count != 0 || o->seed_idx >= 0) return -1;
    int32_t proto = o->proto;
    if (proto < 0) return -1;
    int ok = 0;
    if (ctx->typed_len_proto > 0 && ctx->typed_len_proto == proto && ctx->typed_len_ver == ctx->proto_ver) {
        ok = ctx->typed_len_ok;
    } else {
        int32_t cur = proto;
        for (int depth = 0; depth < 8 && cur >= 0; depth++) {
            const GsObj *po = &ctx->objs[cur];
            if (po->cls != OC_PLAIN || !jit_mark_proto_bit(ctx, cur)) break;
            int32_t p = jit_own_prop_fast(ctx, cur, (int32_t)ctx->a_length);
            if (p == -2) break;
            if (p >= 0) {
                if ((ctx->props[p].flags & (PF_DELETED | PF_ACCESSOR)) == PF_ACCESSOR) {
                    int32_t g = ctx->accessors[pv_r(ctx->props[p].v)].getter;
                    if (g >= 0 && ctx->objs[g].cls == OC_FUNC) {
                        int64_t t = ctx->objs[g].a;
                        if (t >= 0 && t < ctx->tmpl_tier_len && ctx->tmpl_tier[t] == -11) ok = 1;
                    }
                }
                break;
            }
            cur = po->proto;
        }
        if (ok) {
            ctx->typed_len_proto = proto;
            ctx->typed_len_ver = ctx->proto_ver;
            ctx->typed_len_ok = 1;
        }
    }
    if (!ok) return -1;
    int64_t tbase, tlen, tk;
    return jit_typed_span(ctx, oid, &tbase, &tlen, &tk) ? tlen : 0;
}

/* Direct C DOM host_leaf helpers (100% spec-identical to host_leaf in ks_web.goose; fallback on any edge case) */
static inline int jit_dom_ordinary_tag_c(const JitCtx *ctx, int32_t sid) {
    if (sid < 0 || sid >= ctx->strs_cap) return 0;
    const GsStr *s = &ctx->strs[sid];
    if (s->atom != sid || s->len <= 0) return 0;
    const uint16_t *u = ctx->units + s->start;
    for (int32_t i = 0; i < s->len; i++) {
        uint16_t c = u[i];
        if (c >= 'a' && c <= 'z') continue;
        if (i == 0 || c < '0' || c > '9') return 0;
    }
    return 1;
}

static inline int jit_dom_attr_name_ok_c(const JitCtx *ctx, int32_t sid, int32_t ns, int32_t *out_key) {
    if (sid < 0 || sid >= ctx->strs_cap) return 0;
    const GsStr *s = &ctx->strs[sid];
    if (s->atom != sid || s->len <= 0) return 0;
    const uint16_t *u = ctx->units + s->start;
    int32_t len = s->len;
    for (int32_t i = 0; i < len; i++) {
        uint16_t c = u[i];
        if (c == 0 || c == 9 || c == 10 || c == 12 || c == 13 ||
            c == ' ' || c == '/' || c == '=' || c == '>') return 0;
        if (ns == 0 && c >= 'A' && c <= 'Z') return 0;
    }
    if (len == 5 && u[0] == 'c' && u[1] == 'l' && u[2] == 'a' && u[3] == 's' && u[4] == 's') {
        *out_key = ctx->dom_a_class;
        return 1;
    }
    if (len >= 5 && u[0] == 'd' && u[1] == 'a' && u[2] == 't' && u[3] == 'a' && u[4] == '-') {
        *out_key = sid;
        return 1;
    }
    if (len >= 5 && u[0] == 'a' && u[1] == 'r' && u[2] == 'i' && u[3] == 'a' && u[4] == '-') {
        *out_key = sid;
        return 1;
    }
    if ((len == 5 && u[0] == 't' && u[1] == 'i' && u[2] == 't' && u[3] == 'l' && u[4] == 'e') ||
        (len == 4 && u[0] == 'r' && u[1] == 'o' && u[2] == 'l' && u[3] == 'e')) {
        *out_key = sid;
        return 1;
    }
    return 0;
}

static inline int32_t jit_dom_node_root(const JitCtx *ctx, int32_t n) {
    const GsDNode *nodes = ctx->nodes;
    int32_t r = n;
    while (nodes[r].parent >= 0) r = nodes[r].parent;
    return r;
}

static inline int32_t jit_dom_node_next(const JitCtx *ctx, int32_t n, int32_t root) {
    const GsDNode *nodes = ctx->nodes;
    if (nodes[n].first >= 0) return nodes[n].first;
    int32_t c = n;
    while (c >= 0 && c != root) {
        if (nodes[c].next >= 0) return nodes[c].next;
        c = nodes[c].parent;
    }
    return -1;
}

/* Check if touch_node(n) can execute in C without style_mark/flow_ver.
 * Returns 0 = must fallback, 1 = detached safe, 2 = connected safe (sd_full). */
static inline int jit_dom_touch_classify(const JitCtx *ctx, int32_t n) {
    int32_t r = (ctx->nodes[n].parent < 0) ? n : jit_dom_node_root(ctx, n);
    if (ctx->nodes[r].ext >= 0) return 0; /* possible shadow host */
    if (r == (int32_t)ctx->dom_doc) {
        return (ctx->lens[22] & 2) ? 2 : 0;
    }
    /* Detached node: advance_dom_ver_inert is pure dom_ver++ iff dom_ver > max_render_ver */
    return (ctx->lens[12] > ctx->lens[23]) ? 1 : 0;
}

static inline void jit_dom_touch_apply(JitCtx *ctx, int kind) {
    int64_t v = ctx->lens[12] + 1;
    ctx->lens[12] = v;
    if (kind == 2) ctx->lens[21] = v;
}

static int32_t jit_dom_node_new(JitCtx *ctx, uint8_t kind, int32_t name, int32_t data, int32_t wrap) {
    if (kind == NK_ELEMENT && name >= 0) {
        ctx->lens[19] = (int64_t)((uint64_t)ctx->lens[19] | (1ULL << (name & 63)));
    }
    int32_t id;
    int64_t fn = ctx->lens[16];
    if (fn >= 0 && fn >= ctx->dom_damage_len) {
        id = (int32_t)fn;
        ctx->lens[16] = ctx->nodes[id].next;
    } else {
        int64_t len = ctx->lens[14];
        if (len >= ctx->nodes_cap) {
            jit_refill(ctx, 8, 1);
            len = ctx->lens[14];
        }
        id = (int32_t)len;
        ctx->lens[14] = len + 1;
    }
    GsDNode *nd = &ctx->nodes[id];
    nd->kind = kind;
    nd->sdirty = 0;
    nd->state = 0;
    nd->name = name;
    nd->ns = 0;
    nd->parent = -1;
    nd->first = -1;
    nd->last = -1;
    nd->next = -1;
    nd->prev = -1;
    nd->attr = -1;
    nd->data = data;
    nd->wrap = wrap;
    nd->values_prev = -1;
    nd->style_told = -1;
    nd->style = -1;
    nd->box = -1;
    nd->csrc = -1;
    nd->c0 = 0;
    nd->cn = 0;
    nd->child_ver = 0;
    nd->ext = -1;
    return id;
}

static int32_t jit_dom_attr_new(JitCtx *ctx, int32_t name, int32_t val) {
    if (name >= 0) {
        ctx->lens[20] = (int64_t)((uint64_t)ctx->lens[20] | (1ULL << (name & 63)));
    }
    int32_t id;
    int64_t fa = ctx->lens[17];
    if (fa >= 0) {
        id = (int32_t)fa;
        ctx->lens[17] = ctx->attrs[id].next;
    } else {
        int64_t len = ctx->lens[15];
        if (len >= ctx->attrs_cap) {
            jit_refill(ctx, 9, 1);
            len = ctx->lens[15];
        }
        id = (int32_t)len;
        ctx->lens[15] = len + 1;
    }
    GsDAttr *at = &ctx->attrs[id];
    at->name = name;
    at->val = val;
    at->resolved = -1;
    at->next = -1;
    at->ns = 0;
    at->local = -1;
    return id;
}

static inline int jit_dom_can_append_c(const JitCtx *ctx, int32_t parent, int32_t child, int *out_touch) {
    int64_t nlen = ctx->lens[14];
    if (parent < 0 || child < 0 || parent >= nlen || child >= nlen) return 0;
    const GsDNode *nodes = ctx->nodes;
    if (nodes[child].parent >= 0) return 0;
    if (nodes[parent].kind != NK_ELEMENT) return 0;
    uint8_t ck = nodes[child].kind;
    if (ck != NK_ELEMENT && ck != NK_TEXT && ck != NK_COMMENT) return 0;
    int32_t pname = nodes[parent].name;
    if (pname == ctx->dom_a_video || pname == ctx->dom_a_audio) return 0;
    /* What a select shows can change. can_append in ks_web.goose knows when. */
    if (pname == ctx->dom_a_select || pname == ctx->dom_a_optgroup || nodes[child].name == ctx->dom_a_option) return 0;
    int32_t root = jit_dom_node_root(ctx, parent);
    if (root == child) return 0;
    if (nodes[root].ext >= 0) return 0;
    if (nodes[root].kind == NK_FRAGMENT) return 0;
    if (nodes[root].kind == NK_DOCUMENT) {
        if (root != (int32_t)ctx->dom_doc || !(ctx->lens[22] & 2)) return 0;
        if (pname == ctx->dom_a_script || pname == ctx->dom_a_style) return 0;
        int32_t n = child;
        int32_t af = (int32_t)ctx->dom_hp_autofocus;
        while (n >= 0) {
            if (nodes[n].kind == NK_ELEMENT) {
                if (nodes[n].ns != 0 || (nodes[n].state & 1)) return 0; /* 1: a checked input */
                int32_t tag = nodes[n].name;
                if (tag == ctx->dom_a_geo || tag == ctx->dom_a_umedia || tag == ctx->dom_a_install ||
                    tag == ctx->dom_a_script || tag == ctx->dom_a_style || tag == ctx->dom_a_link ||
                    tag == ctx->dom_a_img || tag == ctx->dom_a_iframe || tag == ctx->dom_a_frame ||
                    tag == ctx->dom_a_object || tag == ctx->dom_a_meta ||
                    tag == ctx->dom_a_details || tag == ctx->dom_a_summary) return 0;
                if (af >= 0) {
                    int32_t a = nodes[n].attr;
                    while (a >= 0) {
                        if (ctx->attrs[a].name == af) return 0;
                        a = ctx->attrs[a].next;
                    }
                }
            }
            n = jit_dom_node_next(ctx, n, child);
        }
        *out_touch = 2;
        return 1;
    }
    if (ctx->lens[12] <= ctx->lens[23]) return 0;
    *out_touch = 1;
    return 1;
}

static inline void jit_dom_append_c(JitCtx *ctx, int32_t parent, int32_t child, int touch_kind) {
    GsDNode *nodes = ctx->nodes;
    int32_t prev = nodes[parent].last;
    nodes[child].parent = parent;
    nodes[child].prev = prev;
    nodes[child].next = -1;
    if (prev >= 0) nodes[prev].next = child;
    else nodes[parent].first = child;
    nodes[parent].last = child;
    nodes[parent].child_ver++;
    if (nodes[child].kind == NK_ELEMENT) ctx->lens[18]++;
    jit_dom_touch_apply(ctx, touch_kind);
}

/* Open-addressed 64-entry tag atom -> HTML element prototype cache (works for ANY sid!) */
static inline int32_t jit_dom_tag_proto_get(const JitCtx *ctx, int32_t sid) {
    if (ctx->dom_tag_proto_ver != ctx->proto_ver || ctx->dom_tag_proto_cnt != ctx->dom_protos_count) return -1;
    uint32_t h = ((uint32_t)sid * 2654435761u) & 63u;
    for (int step = 0; step < 8; step++) {
        uint32_t idx = (h + (uint32_t)step) & 63u;
        int32_t s = ctx->dom_tag_proto[idx].sid;
        if (s == sid) return ctx->dom_tag_proto[idx].proto;
        if (s < 0) return -1;
    }
    return -1;
}

static inline void jit_dom_tag_proto_put(JitCtx *ctx, int32_t sid, int32_t proto) {
    if (ctx->dom_tag_proto_ver != ctx->proto_ver || ctx->dom_tag_proto_cnt != ctx->dom_protos_count) {
        for (int i = 0; i < 64; i++) ctx->dom_tag_proto[i].sid = -1;
        ctx->dom_tag_proto_ver = ctx->proto_ver;
        ctx->dom_tag_proto_cnt = ctx->dom_protos_count;
    }
    uint32_t h = ((uint32_t)sid * 2654435761u) & 63u;
    for (int step = 0; step < 8; step++) {
        uint32_t idx = (h + (uint32_t)step) & 63u;
        int32_t s = ctx->dom_tag_proto[idx].sid;
        if (s < 0 || s == sid) {
            ctx->dom_tag_proto[idx].sid = sid;
            ctx->dom_tag_proto[idx].proto = proto;
            return;
        }
    }
    ctx->dom_tag_proto[h].sid = sid;
    ctx->dom_tag_proto[h].proto = proto;
}

/* Inline C fast paths for host_leaf tiers (0=createElement, 1=appendChild, 2=append,
 * 3=textContent, 4=static NodeList.length, 6=setAttribute, 7=className, 10=firstChild). */
static inline int jit_obj_no_sym_props(const JitCtx *ctx, const GsObj *o) {
    if (o->count == 0) return 1;
    if (o->indexed || o->shape != -1 || o->count > 8) return 0;
    int32_t p = o->first;
    while (p >= 0) {
        if (ctx->props[p].key < 0) return 0;
        p = ctx->props[p].next;
    }
    return 1;
}

static int jit_host_leaf_fast_args(JitCtx *ctx, int64_t leaf_id, uint64_t this_pv,
                                   const uint64_t *args, int64_t argc, uint64_t *out_pv) {
    if (this_pv < PV_TAG || pv_k(this_pv) != VK_OBJ) return 0;
    int32_t recv_id = pv_r(this_pv);
    const GsObj *o = &ctx->objs[recv_id];
    if (leaf_id == 4) {
        if (argc == 0 && o->cls == OC_ARGUMENTS && o->d == 1) {
            *out_pv = pv_from_f64((double)o->el_len);
            return 1;
        }
        return 0;
    }
    if (leaf_id == 17 || leaf_id == 18) {
        if (argc == 0 && o->cls == OC_NODE && ctx->nodes) {
            int64_t n = o->a;
            int64_t nlen = ctx->lens[14];
            if (n >= 0 && n < nlen) {
                uint8_t k = ctx->nodes[n].kind;
                if (leaf_id == 17 && (k == NK_TEXT || k == 8 || k == 9 || k == 10 || k == 11)) {
                    *out_pv = pv_tag(VK_STR, ctx->nodes[n].name);
                    return 1;
                }
                if (k == NK_ELEMENT && jit_obj_no_sym_props(ctx, o)) {
                    if (ctx->nodes[n].ns != 0) {
                        *out_pv = pv_tag(VK_STR, ctx->nodes[n].name);
                        return 1;
                    }
                    if ((ctx->nodes[n].state & 32768) == 0) {
                        int32_t nm = ctx->nodes[n].name;
                        if (ctx->dom_uc_gen && ctx->dom_uc_gen == ctx->str_num_gen) {
                            uint32_t slot = ((uint32_t)nm * 2654435761u) >> 26;
                            if (ctx->dom_uc_tag[slot].in_sid == nm && ctx->dom_uc_tag[slot].out_sid >= 0) {
                                *out_pv = pv_tag(VK_STR, ctx->dom_uc_tag[slot].out_sid);
                                return 1;
                            }
                        }
                    }
                }
            }
        }
        return 0;
    }
    if (leaf_id == 10) {
        if (argc == 0 && o->cls == OC_NODE && ctx->nodes) {
            int64_t n = o->a;
            int64_t nlen = ctx->lens[14];
            if (n >= 0 && n < nlen) {
                int32_t f = ctx->nodes[n].first;
                if (f < 0) { *out_pv = PV_NULL; return 1; }
                if (f < nlen && ctx->nodes[f].wrap >= 0) {
                    *out_pv = pv_tag(VK_OBJ, ctx->nodes[f].wrap);
                    return 1;
                }
            }
        }
        return 0;
    }
    if (leaf_id >= 11 && leaf_id <= 16) {
        if (argc == 0 && o->cls == OC_NODE && ctx->nodes) {
            int64_t n = o->a;
            int64_t nlen = ctx->lens[14];
            if (n >= 0 && n < nlen) {
                if (leaf_id == 11) { /* nodeType */
                    *out_pv = pv_from_f64((double)ctx->nodes[n].kind);
                    return 1;
                }
                if (leaf_id == 16) { /* shadowRoot */
                    if (ctx->nodes[n].kind == NK_ELEMENT && ctx->nodes[n].ext < 0) {
                        *out_pv = PV_NULL;
                        return 1;
                    }
                    return 0;
                }
                int32_t rel = -1;
                if (leaf_id == 12) rel = ctx->nodes[n].next;       /* nextSibling */
                else if (leaf_id == 13) rel = ctx->nodes[n].parent;/* parentNode */
                else if (leaf_id == 14) rel = ctx->nodes[n].last;  /* lastChild */
                else if (leaf_id == 15) rel = ctx->nodes[n].prev;  /* previousSibling */
                if (rel < 0) { *out_pv = PV_NULL; return 1; }
                if (rel < nlen && ctx->nodes[rel].wrap >= 0) {
                    *out_pv = pv_tag(VK_OBJ, ctx->nodes[rel].wrap);
                    return 1;
                }
            }
        }
        return 0;
    }
    /* Mutating DOM host_leaf ops (0, 1, 2, 3, 6, 7) require clean single-realm DOM state */
    if (o->cls != OC_NODE || !ctx->nodes || !ctx->attrs) return 0;
    int64_t df = ctx->lens[22];
    if ((df & 1) == 0) return 0;
    int32_t parent = (int32_t)o->a;
    if (parent < 0 || parent >= ctx->lens[14]) return 0;
    int32_t ws = (int32_t)ctx->objs[ctx->dom_watch].el_start;
    uint64_t u4 = ctx->els[ws + 4];
    if (u4 != PV_FALSE && u4 != PV_UNDEF && u4 != PV_NULL && !(u4 < PV_TAG && pv_f64(u4) == 0.0)) return 0;

    if (leaf_id == 7 || leaf_id == 6) {
        if (ctx->nodes[parent].kind != NK_ELEMENT || o->count != 0 || o->seed_idx >= 0) return 0;
        uint64_t u0 = ctx->els[ws];
        if (u0 < PV_TAG || pv_k(u0) != VK_OBJ) return 0;
        const GsObj *wo = &ctx->objs[pv_r(u0)];
        if (wo->cls != OC_ARRAY || wo->el_len != 0) return 0;
        uint64_t val_pv = (leaf_id == 6) ? (argc > 1 ? args[1] : PV_UNDEF) : (argc > 0 ? args[0] : PV_UNDEF);
        if (val_pv < PV_TAG || pv_k(val_pv) != VK_STR) return 0;
        int32_t vsid = pv_r(val_pv);
        int32_t key = ctx->dom_a_class;
        if (leaf_id == 6) {
            uint64_t name_pv = argc > 0 ? args[0] : PV_UNDEF;
            if (name_pv < PV_TAG || pv_k(name_pv) != VK_STR) return 0;
            if (!jit_dom_attr_name_ok_c(ctx, pv_r(name_pv), ctx->nodes[parent].ns, &key)) return 0;
        }
        int tk = jit_dom_touch_classify(ctx, parent);
        if (!tk) return 0;
        ctx->strs[vsid].managed = 0; /* exact text_escape */
        jit_dom_touch_apply(ctx, tk);
        if (key == ctx->dom_a_class) ctx->nodes[parent].csrc = -1;
        int32_t a0 = ctx->nodes[parent].attr;
        if (a0 < 0) {
            int32_t aid = jit_dom_attr_new(ctx, key, vsid);
            ctx->nodes[parent].attr = aid;
        } else {
            int32_t last = -1, a = a0;
            while (a >= 0) {
                if (ctx->attrs[a].name == key) {
                    ctx->attrs[a].val = vsid;
                    ctx->attrs[a].resolved = -1;
                    *out_pv = PV_UNDEF;
                    return 1;
                }
                last = a;
                a = ctx->attrs[a].next;
            }
            int32_t aid = jit_dom_attr_new(ctx, key, vsid);
            ctx->attrs[last].next = aid;
        }
        *out_pv = PV_UNDEF;
        return 1;
    }

    /* Ops 0, 1, 2, 3 all check ws[3] Map.size == 0 and pristine Map.prototype.size getter */
    if ((df & 8) == 0 || ctx->dom_map_size_ver != ctx->proto_ver) return 0;
    uint64_t u3 = ctx->els[ws + 3];
    if (u3 < PV_TAG || pv_k(u3) != VK_OBJ) return 0;
    const GsObj *mo = &ctx->objs[pv_r(u3)];
    if (mo->cls != OC_MAP || ctx->maptabs[mo->a].size != 0) return 0;

    if (leaf_id == 0) { /* document.createElement(tag) */
        if (parent != (int32_t)ctx->dom_doc || (df & 4) == 0 || ctx->dom_doc_ver != ctx->proto_ver) return 0;
        if (argc < 1) return 0;
        uint64_t v0 = args[0];
        if (v0 < PV_TAG || pv_k(v0) != VK_STR) return 0;
        if (argc >= 2 && args[1] != PV_UNDEF) return 0;
        int32_t sid = pv_r(v0);
        if (sid < 0) return 0;
        /* dom_tag_proto only caches validated ordinary tags excluding form/select */
        int32_t proto = jit_dom_tag_proto_get(ctx, sid);
        if (proto < 0) return 0;
        int64_t d = ctx->dom_doc_prop;
        if (d < 0 || d >= ctx->props_cap) return 0;
        GsProp dp = ctx->props[d];
        if (dp.key != ctx->dom_document || (dp.flags & PF_DELETED) != 0) return 0;
        if ((dp.flags & PF_ACCESSOR) != 0) {
            int32_t acc = pv_r(dp.v);
            if (acc < 0 || acc >= ctx->accessors_len) return 0;
            int32_t g = ctx->accessors[acc].getter;
            if (ctx->dom_doc_getter < 0 || g < 0 || ctx->objs[g].cls != OC_FUNC || ctx->objs[g].a != ctx->dom_doc_getter) return 0;
        } else {
            uint64_t dv = dp.v;
            if (dv < PV_TAG || pv_k(dv) != VK_OBJ || ctx->objs[pv_r(dv)].cls != OC_NODE || ctx->objs[pv_r(dv)].a != parent) return 0;
        }
        int32_t oid = jit_alloc_obj(ctx, proto, OC_NODE);
        int32_t nid = jit_dom_node_new(ctx, NK_ELEMENT, sid, -1, oid);
        ctx->objs[oid].a = nid;
        ctx->objs[oid].b = 0;
        *out_pv = pv_tag(VK_OBJ, oid);
        return 1;
    }

    /* Ops 1, 2, 3 all check ws[0..2] watch arrays are empty */
    for (int i = 0; i < 3; i++) {
        uint64_t ui = ctx->els[ws + i];
        if (ui < PV_TAG || pv_k(ui) != VK_OBJ) return 0;
        const GsObj *ao = &ctx->objs[pv_r(ui)];
        if (ao->cls != OC_ARRAY || ao->el_len != 0) return 0;
    }

    if (leaf_id == 1) { /* parent.appendChild(child) */
        if (argc < 1) return 0;
        uint64_t v0 = args[0];
        if (v0 < PV_TAG || pv_k(v0) != VK_OBJ) return 0;
        const GsObj *co = &ctx->objs[pv_r(v0)];
        if (co->cls != OC_NODE) return 0;
        int32_t child = (int32_t)co->a;
        int tk = 0;
        if (!jit_dom_can_append_c(ctx, parent, child, &tk)) return 0;
        jit_dom_append_c(ctx, parent, child, tk);
        *out_pv = v0;
        return 1;
    }

    if (leaf_id == 2) { /* parent.append(c0, c1, ...) */
        if (argc < 1 || argc > 8) return 0;
        int32_t kids[8];
        int tk = 0;
        for (int64_t i = 0; i < argc; i++) {
            uint64_t vi = args[i];
            if (vi < PV_TAG || pv_k(vi) != VK_OBJ) return 0;
            const GsObj *co = &ctx->objs[pv_r(vi)];
            if (co->cls != OC_NODE) return 0;
            int32_t c = (int32_t)co->a;
            int tki = 0;
            if (!jit_dom_can_append_c(ctx, parent, c, &tki)) return 0;
            for (int64_t j = 0; j < i; j++) if (kids[j] == c) return 0;
            kids[i] = c;
            tk = tki;
        }
        for (int64_t i = 0; i < argc; i++) {
            jit_dom_append_c(ctx, parent, kids[i], tk);
        }
        *out_pv = PV_UNDEF;
        return 1;
    }

    if (leaf_id == 3) { /* el.textContent = str */
        if (argc < 1) return 0;
        uint64_t v0 = args[0];
        if (v0 < PV_TAG || pv_k(v0) != VK_STR) return 0;
        if (ctx->nodes[parent].kind != NK_ELEMENT) return 0;
        int32_t tag = ctx->nodes[parent].name;
        if (ctx->nodes[parent].ns == 0 && (tag == ctx->dom_a_style || tag == ctx->dom_a_script || tag == ctx->dom_a_textarea)) return 0;
        int32_t vsid = pv_r(v0);
        int32_t tlen = ctx->strs[vsid].len;
        int32_t f = ctx->nodes[parent].first;
        int32_t l = ctx->nodes[parent].last;
        if (f < 0) {
            if (tlen > 0) {
                int tk = jit_dom_touch_classify(ctx, parent);
                if (!tk) return 0;
                int32_t child = jit_dom_node_new(ctx, NK_TEXT, ctx->dom_a_text, vsid, -1);
                jit_dom_append_c(ctx, parent, child, tk);
            }
            *out_pv = PV_UNDEF;
            return 1;
        }
        if (f == l && ctx->nodes[f].kind == NK_TEXT && tlen > 0 && ctx->nodes[f].wrap < 0) {
            int tk = jit_dom_touch_classify(ctx, f);
            if (!tk) return 0;
            ctx->nodes[f].data = vsid;
            jit_dom_touch_apply(ctx, tk);
            *out_pv = PV_UNDEF;
            return 1;
        }
        return 0;
    }
    return 0;
}

static inline int jit_host_leaf_fast(JitCtx *ctx, int64_t leaf_id, uint64_t this_pv, uint64_t *out_pv) {
    return jit_host_leaf_fast_args(ctx, leaf_id, this_pv, NULL, 0, out_pv);
}

/* Fast OP_SCAN loop helper: returns 0 -> top (fallback), 1 -> body (match), 2 -> exit (done). Never yields! */
static int64_t jit_h_scan_op(JitCtx *ctx, uint64_t *at_ptr, uint64_t arr_pv, uint64_t needle_pv) {
    if (arr_pv < PV_TAG || pv_k(arr_pv) != VK_OBJ) return 0;
    int32_t items = jit_scan_items(ctx, pv_r(arr_pv));
    if (items < 0) return 0;
    uint64_t at_u = *at_ptr;
    if (at_u >= PV_TAG) return 0;
    int64_t start_i = jit_f64_to_index(pv_f64(at_u));
    if (start_i < 0) return 0;
    const GsObj *io = &ctx->objs[items];
    int64_t len = (int64_t)io->el_len;
    if (start_i >= len) return 2;
    if (len > (int64_t)io->el_cap) return 0;
    if (needle_pv >= PV_TAG) {
        int32_t nk = pv_k(needle_pv);
        if (nk == VK_OBJ) {
            const uint64_t *p = ctx->els + io->el_start;
            int64_t i = start_i;
#if defined(__AVX2__)
            __m256i v_needle = _mm256_set1_epi64x((long long)needle_pv);
            __m256i v_hole   = _mm256_set1_epi64x((long long)PV_HOLE);
            for (; i + 4 <= len; i += 4) {
                __m256i v = _mm256_loadu_si256((const __m256i *)(p + i));
                __m256i hit = _mm256_or_si256(_mm256_cmpeq_epi64(v, v_needle), _mm256_cmpeq_epi64(v, v_hole));
                int mask = _mm256_movemask_pd(_mm256_castsi256_pd(hit));
                if (mask) {
                    int lane = __builtin_ctz((unsigned)mask);
                    int64_t idx = i + lane;
                    if (idx != start_i) *at_ptr = pv_from_f64((double)idx);
                    return (p[idx] == needle_pv) ? 1 : 0;
                }
            }
#endif
            for (; i < len; i++) {
                uint64_t el = p[i];
                if (el == needle_pv) {
                    if (i != start_i) *at_ptr = pv_from_f64((double)i);
                    return 1;
                }
                if (el == PV_HOLE) {
                    if (i != start_i) *at_ptr = pv_from_f64((double)i);
                    return 0;
                }
            }
            *at_ptr = pv_from_f64((double)len);
            return 2;
        }
        return 0;
    } else {
        double target = pv_f64(needle_pv);
        if (target != target) return 0;
        const uint64_t *p = ctx->els + io->el_start;
        for (int64_t i = start_i; i < len; i++) {
            uint64_t el = p[i];
            if (el < PV_TAG) {
                if (pv_f64(el) == target) {
                    if (i != start_i) *at_ptr = pv_from_f64((double)i);
                    return 1;
                }
            } else if (el == PV_HOLE) {
                if (i != start_i) *at_ptr = pv_from_f64((double)i);
                return 0;
            }
        }
        *at_ptr = pv_from_f64((double)len);
        return 2;
    }
}

static inline int32_t decode_op(const JitCtx *ctx, int32_t abs_pc) {
    uint16_t w = ctx->code[abs_pc];
    if (w < CODE_WIDE) return (int32_t)w;
    return ctx->wide_code[ctx->wide_base[abs_pc >> 8] + (w & 255)];
}

static inline int32_t jit_env_slot_at(const JitCtx *ctx, int32_t env, int32_t depth, int32_t slot) {
    if (depth < 1 || depth > 8 || slot < 0) return -1;
    int32_t e = env;
    for (int32_t d = 1; d < depth; d++) {
        if (e < 0) return -1;
        e = ctx->envs[e].parent;
    }
    if (e < 0 || slot >= ctx->envs[e].len) return -1;
    return (int32_t)(ctx->envs[e].start + slot);
}

/* Resolve pure getters:
 *   kind 1: `() => closedVar` -> out_a = env_vals idx
 *   kind 2: `() => i[c]` (Rolldown/esbuild/Vite CJS-to-ESM wrappers!) -> out_a = env_vals(i), out_b = env_vals(c)
 *   kind 3: `() => dep.prop` -> out_a = env_vals(dep), out_b = -prop_atom - 2 */
static inline int jit_resolve_getter(const JitCtx *ctx, int32_t getter_oid, int32_t *out_a, int32_t *out_b) {
    if (getter_oid < 0 || ctx->objs[getter_oid].cls != OC_FUNC) return 0;
    int32_t env = ctx->objs[getter_oid].b;
    if (env < 0) return 0;
    int64_t tmpl = ctx->objs[getter_oid].a;
    if (tmpl < 0 || tmpl >= ctx->tmpls_len) return 0;
    const GsTmpl *tm = &ctx->tmpls[tmpl];
    if (tm->nparams != 0 || (tm->flags & (TF_ASYNC | TF_GEN)) != 0) return 0;
    int32_t cstart = tm->code_start, clen = tm->code_len;
    if (clen < 4 || clen > 12) return 0;
    uint16_t op1 = ctx->code[cstart];
    int32_t pc = 0, d1 = 0, s1 = -1;
    if (op1 == OP_GET_VAR) {
        d1 = decode_op(ctx, cstart + 1); s1 = decode_op(ctx, cstart + 2); pc = 3;
    } else if (op1 == OP_GET_VAR_CHK) {
        d1 = decode_op(ctx, cstart + 1); s1 = decode_op(ctx, cstart + 2); pc = 4;
    } else {
        return 0;
    }
    if (pc >= clen) return 0;
    int32_t e1 = jit_env_slot_at(ctx, env, d1, s1);
    if (e1 < 0) return 0;
    uint16_t op2 = ctx->code[cstart + pc];
    if (op2 == OP_RETURN) {
        *out_a = e1; *out_b = -1;
        return 1;
    }
    if (op2 == OP_GET_VAR || op2 == OP_GET_VAR_CHK) {
        int32_t len2 = (op2 == OP_GET_VAR) ? 3 : 4;
        if (pc + len2 + 1 >= clen) return 0;
        int32_t d2 = decode_op(ctx, cstart + pc + 1);
        int32_t s2 = decode_op(ctx, cstart + pc + 2);
        if (ctx->code[cstart + pc + len2] != OP_GET_ELEM || ctx->code[cstart + pc + len2 + 1] != OP_RETURN) return 0;
        int32_t e2 = jit_env_slot_at(ctx, env, d2, s2);
        if (e2 < 0) return 0;
        *out_a = e1; *out_b = e2;
        return 2;
    }
    if (op2 == OP_GET_PROP && pc + 2 < clen && ctx->code[cstart + pc + 2] == OP_RETURN) {
        int32_t key = decode_op(ctx, cstart + pc + 1);
        if (key < 0) return 0;
        *out_a = e1; *out_b = -key - 2;
        return 3;
    }
    return 0;
}

static inline int jit_eval_elem_getter(JitCtx *ctx, int32_t e_obj, int32_t e_key, uint64_t *out_v) {
    uint64_t obj_pv = ctx->env_vals[e_obj];
    if (obj_pv < PV_TAG || pv_k(obj_pv) != VK_OBJ) return 0;
    int32_t oid = pv_r(obj_pv);
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_PLAIN || o->seed_idx >= 0) return 0;
    int32_t atom = -1;
    if (e_key >= 0) {
        uint64_t kpv = ctx->env_vals[e_key];
        if (kpv < PV_TAG) return 0;
        int32_t kk = pv_k(kpv);
        if (kk == VK_STR) atom = ctx->strs[pv_r(kpv)].atom;
        else if (kk == VK_SYM) atom = -pv_r(kpv) - 1;
        else return 0;
        if (kk == VK_STR && atom < 0) return 0;
    } else if (e_key <= -2) {
        atom = -e_key - 2;
    } else {
        return 0;
    }
    int32_t p = (o->count > 0) ? jit_own_prop_fast(ctx, oid, atom) : -1;
    if (p < 0) return 0;
    GsProp pr = ctx->props[p];
    if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
    *out_v = pr.v;
    return 1;
}

static inline int32_t jit_proto_cache_lookup(JitCtx *ctx, int32_t proto, int32_t key) {
    if (ctx->proto_cache_ver != ctx->proto_ver) {
        for (int i = 0; i < 256; i++) ctx->proto_cache[i].proto = -1;
        ctx->proto_cache_ver = ctx->proto_ver;
        return -2;
    }
    uint32_t h = (((uint32_t)proto * 2654435761u) ^ ((uint32_t)key * 2246822519u)) & 255u;
    if (ctx->proto_cache[h].proto == proto && ctx->proto_cache[h].key == key) return ctx->proto_cache[h].prop;
    return -2;
}

static inline void jit_proto_cache_put(JitCtx *ctx, int32_t proto, int32_t key, int32_t prop) {
    if (ctx->proto_cache_ver != ctx->proto_ver) {
        for (int i = 0; i < 256; i++) ctx->proto_cache[i].proto = -1;
        ctx->proto_cache_ver = ctx->proto_ver;
    }
    uint32_t h = (((uint32_t)proto * 2654435761u) ^ ((uint32_t)key * 2246822519u)) & 255u;
    ctx->proto_cache[h].proto = proto;
    ctx->proto_cache[h].key = key;
    ctx->proto_cache[h].prop = prop;
}

/* -------------------------------------------------------------------------
 * Polymorphic Property IC, Global IC, Element Access, Map Fast Paths
 * ------------------------------------------------------------------------- */
static JitFunc *jit_ensure_func(JitCtx *ctx, int64_t tmpl);
static int jit_host_leaf_fast(JitCtx *ctx, int64_t leaf_id, uint64_t this_pv, uint64_t *out);
static inline int jit_try_call_getter(JitCtx *ctx, int32_t acc_id, uint64_t this_pv, uint64_t *out) {
    if (acc_id < 0 || acc_id >= ctx->accessors_len) return 0;
    int32_t getter = ctx->accessors[acc_id].getter;
    if (getter < 0) { *out = PV_UNDEF; return 1; }
    const GsObj *go = &ctx->objs[getter];
    if (go->cls == OC_FUNC) {
        int64_t fw = fn_world(go->pv);
        if (fw == ctx->world || (fw == 0 && (ctx->world >> 8) == 0 && (ctx->meta_flags & 2) == 0)) {
            int64_t gt = go->a;
            if (gt >= 0 && gt < ctx->tmpls_len && (ctx->tmpls[gt].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0) {
                if (fw == 0 && gt < ctx->tmpl_tier_len && ctx->tmpl_tier[gt] < -1) {
                    int64_t leaf_id = -(int64_t)ctx->tmpl_tier[gt] - 2;
                    if (jit_host_leaf_fast(ctx, leaf_id, this_pv, out)) return 1;
                    return 0;
                }
                JitFunc *gjf = jit_ensure_func(ctx, gt);
                if (gjf && gjf->status == 1 && gjf->entry) {
                    uint64_t empty[3] = { PV_UNDEF, PV_UNDEF, PV_UNDEF };
                    int64_t sw = ctx->world;
                    ctx->world = fw;
                    *out = es_jit_call_entry(ctx, gjf->entry, getter, this_pv, empty, 0);
                    ctx->world = sw;
                    return 1;
                }
            }
        }
    }
    return 0;
}

/* Fast read-only prototype chain walk in C when all visited prototypes are already marked.
 * Returns >= 0 (prop idx), -1 (confirmed absent), or -2 (needs Goose JIT_REQ_PROTO_PROP). */
static int32_t jit_proto_walk_c(JitCtx *ctx, int32_t proto, int32_t key, int32_t *out_holder) {
    int32_t o = proto;
    int depth = 0;
    int non_index = (key < 0) || (key != ctx->a_length && jit_str_index_c(ctx, key) < 0);
    while (o >= 0) {
        if (!jit_is_proto_marked(ctx, o)) return -2;
        const GsObj *po = &ctx->objs[o];
        if (po->seed_idx >= 0) return -2;
        int8_t cls = po->cls;
        if (cls != OC_PLAIN && !(cls == OC_ARRAY && non_index) &&
            !(cls == OC_NATIVE && non_index && key != ctx->a_name && key != ctx->a_prototype) &&
            !(cls == OC_STRING && non_index) && cls != OC_NUMBER) return -2;
        int32_t p = (po->count > 0) ? jit_own_prop_fast(ctx, o, key) : -1;
        if (p == -2) return -2;
        if (p >= 0) {
            if (out_holder) *out_holder = o;
            return p;
        }
        o = po->proto;
        if (++depth > 32) return -2;
    }
    if (out_holder) *out_holder = -1;
    return -1;
}

static uint64_t jit_h_get_prop(JitCtx *ctx, JitPropIC *ic, uint64_t base_pv, int32_t key, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (base_pv >= PV_TAG) {
        int32_t k = pv_k(base_pv);
        if (k == VK_OBJ) {
            int32_t oid = pv_r(base_pv);
            const GsObj *o = &ctx->objs[oid];
            int8_t cls = o->cls;
            if ((cls == OC_PLAIN || cls == OC_NATIVE || cls == OC_REGEXP || cls == OC_FUNC || cls == OC_BOUND || cls == OC_PROMISE) && key >= 0) {
                if (o->seed_idx < 0) {
                    if (ic->single_obj == oid) {
                        if (ic->single_prop >= 0) {
                            GsProp pr = ctx->props[ic->single_prop];
                            if (pr.key == key && (pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                        } else if (ic->single_env_idx >= 0) {
                            uint64_t ev = ctx->env_vals[ic->single_env_idx];
                            if (ev != PV_TDZ && (ev < PV_TAG || pv_k(ev) != VK_SEED)) return ev;
                            goto slow;
                        } else if (ic->single_elem_env >= 0) {
                            uint64_t rv;
                            if (jit_eval_elem_getter(ctx, ic->single_elem_env, ic->single_elem_key, &rv)) return rv;
                            goto slow;
                        }
                    }
                    int32_t first = o->first;
                    int32_t last = o->last;
                    if (first >= 0 && last - first + 1 == o->count) {
                        const GsProp *props = ctx->props;
                        for (int i = 0; i < 4; i++) {
                            int32_t off = ic->off[i];
                            if (off < 0) break;
                            int32_t p = first + off;
                            if (p <= last && props[p].key == key && (props[p].flags & (PF_ACCESSOR | PF_DELETED)) == 0) {
                                return props[p].v;
                            }
                        }
                    }
                    int32_t p = (o->count > 0) ? jit_own_prop_fast(ctx, oid, key) : -1;
                    if (p >= 0) {
                        GsProp pr = ctx->props[p];
                        if ((pr.flags & PF_ACCESSOR) == 0) {
                            if (first >= 0 && last - first + 1 == o->count && cls == OC_PLAIN) {
                                int32_t off = p - first;
                                if (o->count >= 1 && o->count <= 8 && off >= 0 && off < 127) {
                                    ic->off_by_cnt[o->count - 1] = (int8_t)off;
                                }
                                int dup = 0;
                                for (int i = 0; i < 4; i++) if (ic->off[i] == off) { dup = 1; break; }
                                if (!dup) {
                                    int slot = ic->off_next & 3;
                                    for (int i = 0; i < 4; i++) if (ic->off[i] < 0) { slot = i; break; }
                                    ic->off[slot] = off;
                                    ic->off_next = (slot + 1) & 3;
                                }
                            } else {
                                ic->single_obj = oid;
                                ic->single_prop = p;
                                ic->single_env_idx = -1;
                                ic->single_elem_env = -1;
                                ic->single_elem_key = -1;
                            }
                            return pr.v;
                        }
                        /* Fast C path for ES module export getters & Rolldown/esbuild `() => i[c]` getters! */
                        int32_t acc_id = pv_r(pr.v);
                        if (acc_id >= 0 && acc_id < ctx->accessors_len) {
                            int32_t getter = ctx->accessors[acc_id].getter;
                            int32_t ga = -1, gb = -1;
                            int gkind = jit_resolve_getter(ctx, getter, &ga, &gb);
                            if (gkind == 1) {
                                if ((pr.flags & PF_CONF) == 0) {
                                    ic->single_obj = oid;
                                    ic->single_prop = -1;
                                    ic->single_env_idx = ga;
                                    ic->single_elem_env = -1;
                                    ic->single_elem_key = -1;
                                }
                                uint64_t ev = ctx->env_vals[ga];
                                if (ev != PV_TDZ && (ev < PV_TAG || pv_k(ev) != VK_SEED)) return ev;
                            } else if (gkind == 2 || gkind == 3) {
                                uint64_t rv;
                                if (jit_eval_elem_getter(ctx, ga, gb, &rv)) {
                                    if ((pr.flags & PF_CONF) == 0) {
                                        ic->single_obj = oid;
                                        ic->single_prop = -1;
                                        ic->single_env_idx = -1;
                                        ic->single_elem_env = ga;
                                        ic->single_elem_key = gb;
                                    }
                                    return rv;
                                }
                            }
                            uint64_t gres;
                            if (jit_try_call_getter(ctx, acc_id, base_pv, &gres)) return gres;
                        }
                        goto slow;
                    }
                    if (p == -2) goto slow;
                    if (cls == OC_NATIVE && (key == ctx->a_length || key == ctx->a_name || key == ctx->a_prototype)) goto slow;
                    if (cls == OC_FUNC && (o->pv & 0x80000000ULL) == 0) {
                        /* Unmaterialized OC_FUNC lazy own properties (length, name, prototype) */
                        if (key == ctx->a_length) return pv_from_f64((double)ctx->tmpls[o->a].nparams);
                        if (key == ctx->a_name) {
                            if ((int32_t)(o->pv >> 32) != 0) goto slow;
                            int32_t tnm = ctx->tmpls[o->a].name;
                            return pv_tag(VK_STR, (tnm >= 0) ? tnm : (int32_t)ctx->a_empty);
                        }
                        if (key == ctx->a_prototype) {
                            if (o->ctor != 0 || (ctx->tmpls[o->a].flags & TF_GEN) != 0) goto slow;
                        }
                    }
                    /* Own property missing -> check prototype IC */
                    int32_t proto = o->proto;
                    if (proto < 0) return PV_UNDEF;
                    if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop >= -1) {
                        if (ic->proto_prop == -1) return PV_UNDEF;
                        GsProp pr = ctx->props[ic->proto_prop];
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == PF_ACCESSOR) {
                            uint64_t gres;
                            if (jit_try_call_getter(ctx, pv_r(pr.v), base_pv, &gres)) return gres;
                        }
                        goto slow;
                    }
                    int32_t cached_pp = jit_proto_cache_lookup(ctx, proto, key);
                    if (cached_pp < -1) {
                        int32_t ch = -1;
                        int32_t cp = jit_proto_walk_c(ctx, proto, key, &ch);
                        if (cp >= -1) {
                            cached_pp = cp;
                            ic->proto_holder = ch;
                            jit_proto_cache_put(ctx, proto, key, cp);
                        }
                    }
                    if (cached_pp >= -1) {
                        ic->proto = proto; ic->proto_prop = cached_pp; ic->proto_ver = ctx->proto_ver;
                        if (cached_pp == -1) return PV_UNDEF;
                        GsProp pr = ctx->props[cached_pp];
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == PF_ACCESSOR) {
                            uint64_t gres;
                            if (jit_try_call_getter(ctx, pv_r(pr.v), base_pv, &gres)) return gres;
                        }
                        goto slow;
                    }
                    int64_t pprop = -2, holder = -1;
                    uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                    if (yr == JIT_EXC) return JIT_EXC;
                    if (pprop >= -1) {
                        ic->proto = proto;
                        ic->proto_holder = (int32_t)holder;
                        ic->proto_prop = (int32_t)pprop;
                        ic->proto_ver = ctx->proto_ver;
                        jit_proto_cache_put(ctx, proto, key, (int32_t)pprop);
                        if (pprop == -1) return PV_UNDEF;
                        GsProp pr = ctx->props[pprop];
                        if ((pr.flags & PF_ACCESSOR) == 0) return pr.v;
                        uint64_t gres;
                        if (jit_try_call_getter(ctx, pv_r(pr.v), base_pv, &gres)) return gres;
                    }
                    goto slow;
                }
            } else if (cls == OC_ARRAY) {
                if (key == ctx->a_length) return pv_from_f64((double)o->el_len);
                if (key >= 0 && o->seed_idx < 0 && jit_str_index_c(ctx, key) < 0) {
                    if (o->count > 0) {
                        int32_t op = jit_own_prop_fast(ctx, oid, key);
                        if (op >= 0) {
                            GsProp pr = ctx->props[op];
                            if ((pr.flags & PF_ACCESSOR) == 0) return pr.v;
                            goto slow;
                        }
                        if (op == -2) goto slow;
                    }
                    int32_t proto = o->proto;
                    if (proto >= 0) {
                        int32_t pp = -2;
                        if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop >= -1) {
                            pp = ic->proto_prop;
                        } else {
                            pp = jit_proto_cache_lookup(ctx, proto, key);
                            if (pp < -1) {
                                int32_t ch = -1;
                                pp = jit_proto_walk_c(ctx, proto, key, &ch);
                                if (pp >= -1) {
                                    ic->proto = proto; ic->proto_holder = ch;
                                    ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                                    jit_proto_cache_put(ctx, proto, key, pp);
                                }
                            } else {
                                ic->proto = proto; ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                            }
                            if (pp < -1) {
                                int64_t pprop = -2, holder = -1;
                                uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                                if (yr == JIT_EXC) return JIT_EXC;
                                if (pprop >= -1) {
                                    pp = (int32_t)pprop;
                                    ic->proto = proto; ic->proto_holder = (int32_t)holder;
                                    ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                                    jit_proto_cache_put(ctx, proto, key, pp);
                                }
                            }
                        }
                        if (pp == -1) return PV_UNDEF;
                        if (pp >= 0) {
                            GsProp pr = ctx->props[pp];
                            if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                        }
                    }
                }
            } else if ((cls == OC_MAP || cls == OC_SET) && key >= 0 && o->count == 0 && o->seed_idx < 0) {
                int32_t proto = o->proto;
                if (proto >= 0) {
                    int32_t pp = -2;
                    if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop >= -1) {
                        pp = ic->proto_prop;
                    } else {
                        pp = jit_proto_cache_lookup(ctx, proto, key);
                        if (pp < -1) {
                            int32_t ch = -1;
                            pp = jit_proto_walk_c(ctx, proto, key, &ch);
                            if (pp >= -1) {
                                ic->proto = proto; ic->proto_holder = ch;
                                ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                                jit_proto_cache_put(ctx, proto, key, pp);
                            }
                        } else {
                            ic->proto = proto; ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                        }
                        if (pp < -1) {
                            int64_t pprop = -2, holder = -1;
                            uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                            if (yr == JIT_EXC) return JIT_EXC;
                            if (pprop >= -1) {
                                pp = (int32_t)pprop;
                                ic->proto = proto; ic->proto_holder = (int32_t)holder;
                                ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                                jit_proto_cache_put(ctx, proto, key, pp);
                            }
                        }
                    }
                    if (pp == -1) return PV_UNDEF;
                    if (pp >= 0) {
                        GsProp pr = ctx->props[pp];
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == PF_ACCESSOR) {
                            int32_t acc_id = pv_r(pr.v);
                            if (acc_id >= 0 && acc_id < ctx->accessors_len) {
                                int32_t g = ctx->accessors[acc_id].getter;
                                if (g >= 0 && ctx->objs[g].cls == OC_NATIVE) {
                                    int64_t gn = ctx->objs[g].a;
                                    if ((cls == OC_MAP && gn == 806) || (cls == OC_SET && gn == 825)) {
                                        if (o->a >= 0 && o->a < ctx->maptabs_len) {
                                            return pv_from_f64((double)ctx->maptabs[o->a].size);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } else if (cls == OC_NODE && key >= 0 && o->seed_idx < 0 &&
                       (((ctx->world & 255) == 0 && (o->b <= 0 || (o->b == NODE_DOC && (ctx->meta_flags & 8) == 0))) ||
                        ((ctx->world & 255) != 0 && (ctx->world >> 8) == 0 && (ctx->meta_flags & 1024) != 0 &&
                         o->b <= 0 && (o->pv < PV_TAG || pv_k(o->pv) != VK_OBJ)))) {
                if ((ctx->world & 255) == 0 && o->count > 0) {
                    int32_t op = jit_own_prop_fast(ctx, oid, key);
                    if (op >= 0) {
                        GsProp pr = ctx->props[op];
                        if ((pr.flags & PF_ACCESSOR) == 0) return pr.v;
                        goto slow;
                    }
                    if (op == -2) goto slow;
                }
                int32_t proto = o->proto;
                if (proto >= 0) {
                    int32_t pp = -2;
                    if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop >= -1) {
                        pp = ic->proto_prop;
                    } else {
                        pp = jit_proto_cache_lookup(ctx, proto, key);
                        if (pp < -1) {
                            int32_t ch = -1;
                            pp = jit_proto_walk_c(ctx, proto, key, &ch);
                            if (pp >= -1) {
                                ic->proto = proto; ic->proto_holder = ch;
                                ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                                jit_proto_cache_put(ctx, proto, key, pp);
                            }
                        } else {
                            ic->proto = proto; ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                        }
                        if (pp < -1) {
                            int64_t pprop = -2, holder = -1;
                            uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                            if (yr == JIT_EXC) return JIT_EXC;
                            if (pprop >= -1) {
                                pp = (int32_t)pprop;
                                ic->proto = proto; ic->proto_holder = (int32_t)holder;
                                ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                                jit_proto_cache_put(ctx, proto, key, pp);
                            }
                        }
                    }
                    if (pp == -1) return PV_UNDEF;
                    if (pp >= 0) {
                        GsProp pr = ctx->props[pp];
                        if ((pr.flags & PF_ACCESSOR) == 0) return pr.v;
                        int32_t getter = ctx->accessors[pv_r(pr.v)].getter;
                        if (getter < 0) return PV_UNDEF;
                        if (ctx->objs[getter].cls == OC_FUNC && (ctx->world >> 8) == 0 && fn_world(ctx->objs[getter].pv) == 0) {
                            int64_t t = ctx->objs[getter].a;
                            if (t < ctx->tmpl_tier_len && ctx->tmpl_tier[t] < -1) {
                                int64_t leaf_id = -(int64_t)ctx->tmpl_tier[t] - 2;
                                uint64_t fast_res;
                                if (jit_host_leaf_fast(ctx, leaf_id, base_pv, &fast_res)) return fast_res;
                                if (ctx->world == 0) {
                                    uint64_t yr = jit_yield(ctx, JIT_REQ_HOST_LEAF, leaf_id, (int64_t)base_pv, 0, getter, 0, 0, NULL, NULL);
                                    if ((leaf_id == 17 || leaf_id == 18) && yr != JIT_EXC && yr >= PV_TAG && pv_k(yr) == VK_STR && ctx->nodes) {
                                        const GsObj *o2 = &ctx->objs[pv_r(base_pv)];
                                        int64_t nn = o2->a;
                                        if (o2->cls == OC_NODE && nn >= 0 && nn < ctx->lens[14] && ctx->nodes[nn].kind == NK_ELEMENT && ctx->nodes[nn].ns == 0 && (ctx->nodes[nn].state & 32768) == 0 && jit_obj_no_sym_props(ctx, o2)) {
                                            int32_t nm = ctx->nodes[nn].name;
                                            int32_t out_s = pv_r(yr);
                                            if (nm >= 0 && out_s >= 0 && ctx->strs[nm].atom == nm && ctx->strs[out_s].atom == out_s) {
                                                if (ctx->str_num_gen == 0) ctx->str_num_gen = 1;
                                                if (ctx->dom_uc_gen != ctx->str_num_gen) {
                                                    memset(ctx->dom_uc_tag, 0xFF, sizeof(ctx->dom_uc_tag));
                                                    ctx->dom_uc_gen = ctx->str_num_gen;
                                                }
                                                uint32_t slot = ((uint32_t)nm * 2654435761u) >> 26;
                                                ctx->dom_uc_tag[slot].in_sid = nm;
                                                ctx->dom_uc_tag[slot].out_sid = out_s;
                                            }
                                        }
                                    }
                                    return yr;
                                }
                            }
                        }
                        {
                            uint64_t gres;
                            if (jit_try_call_getter(ctx, pv_r(pr.v), base_pv, &gres)) return gres;
                        }
                    }
                }
            } else if (cls == OC_HOST && key >= 0 && o->seed_idx < 0) {
                if (key == ctx->a_length) {
                    int64_t tlen = jit_typed_plain_len(ctx, oid);
                    if (tlen >= 0) return pv_from_f64((double)tlen);
                } else if (jit_str_index_c(ctx, key) < 0) {
                    if (o->count > 0) {
                        int32_t op = jit_own_prop_fast(ctx, oid, key);
                        if (op >= 0) {
                            GsProp pr = ctx->props[op];
                            if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                            if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == PF_ACCESSOR) {
                                uint64_t gres;
                                if (jit_try_call_getter(ctx, pv_r(pr.v), base_pv, &gres)) return gres;
                            }
                            goto slow;
                        }
                        if (op == -2) goto slow;
                    }
                    int32_t proto = o->proto;
                    if (proto < 0) return PV_UNDEF;
                    int32_t pp = -2;
                    if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop >= -1) {
                        pp = ic->proto_prop;
                    } else {
                        pp = jit_proto_cache_lookup(ctx, proto, key);
                        if (pp < -1) {
                            int32_t ch = -1;
                            pp = jit_proto_walk_c(ctx, proto, key, &ch);
                            if (pp >= -1) {
                                ic->proto = proto; ic->proto_holder = ch;
                                ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                                jit_proto_cache_put(ctx, proto, key, pp);
                            }
                        } else {
                            ic->proto = proto; ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                        }
                        if (pp < -1) {
                            int64_t pprop = -2, holder = -1;
                            uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                            if (yr == JIT_EXC) return JIT_EXC;
                            if (pprop >= -1) {
                                pp = (int32_t)pprop;
                                ic->proto = proto; ic->proto_holder = (int32_t)holder;
                                ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                                jit_proto_cache_put(ctx, proto, key, pp);
                            }
                        }
                    }
                    if (pp == -1) return PV_UNDEF;
                    if (pp >= 0) {
                        GsProp pr = ctx->props[pp];
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == PF_ACCESSOR) {
                            uint64_t gres;
                            if (jit_try_call_getter(ctx, pv_r(pr.v), base_pv, &gres)) return gres;
                        }
                    }
                }
            } else if (key == ctx->a_length) {
                if (cls == OC_ARGUMENTS && o->d != 1 && o->seed_idx < 0) {
                    int32_t op = jit_own_prop_fast(ctx, oid, key);
                    if (op >= 0) {
                        GsProp pr = ctx->props[op];
                        if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                    }
                } else if ((cls == OC_ARGUMENTS && o->d == 1) || cls == OC_PROXY) {
                    int32_t items = jit_scan_items(ctx, oid);
                    if (items >= 0) return pv_from_f64((double)ctx->objs[items].el_len);
                }
            }
        } else if (k == VK_STR && key >= 0) {
            if (key == ctx->a_length) {
                return pv_from_f64((double)ctx->strs[pv_r(base_pv)].len);
            }
            if (ctx->p_string >= 0 && jit_str_index_c(ctx, key) < 0) {
                int32_t proto = (int32_t)ctx->p_string;
                int32_t pp = -2;
                if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop >= -1) {
                    pp = ic->proto_prop;
                } else {
                    pp = jit_proto_cache_lookup(ctx, proto, key);
                    if (pp < -1) {
                        int32_t ch = -1;
                        pp = jit_proto_walk_c(ctx, proto, key, &ch);
                        if (pp >= -1) {
                            ic->proto = proto; ic->proto_holder = ch;
                            ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                            jit_proto_cache_put(ctx, proto, key, pp);
                        }
                    } else {
                        ic->proto = proto; ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                    }
                    if (pp < -1) {
                        int64_t pprop = -2, holder = -1;
                        uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                        if (yr == JIT_EXC) return JIT_EXC;
                        if (pprop >= -1) {
                            pp = (int32_t)pprop;
                            ic->proto = proto; ic->proto_holder = (int32_t)holder;
                            ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                            jit_proto_cache_put(ctx, proto, key, pp);
                        }
                    }
                }
                if (pp == -1) return PV_UNDEF;
                if (pp >= 0) {
                    GsProp pr = ctx->props[pp];
                    if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                }
            }
        }
    } else if (key >= 0 && ctx->p_number >= 0) {
        int32_t proto = (int32_t)ctx->p_number;
        int32_t pp = -2;
        if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop >= -1) {
            pp = ic->proto_prop;
        } else {
            pp = jit_proto_cache_lookup(ctx, proto, key);
            if (pp < -1) {
                int32_t ch = -1;
                pp = jit_proto_walk_c(ctx, proto, key, &ch);
                if (pp >= -1) {
                    ic->proto = proto; ic->proto_holder = ch;
                    ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                    jit_proto_cache_put(ctx, proto, key, pp);
                }
            } else {
                ic->proto = proto; ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
            }
            if (pp < -1) {
                int64_t pprop = -2, holder = -1;
                uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                if (yr == JIT_EXC) return JIT_EXC;
                if (pprop >= -1) {
                    pp = (int32_t)pprop;
                    ic->proto = proto; ic->proto_holder = (int32_t)holder;
                    ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                    jit_proto_cache_put(ctx, proto, key, pp);
                }
            }
        }
        if (pp == -1) return PV_UNDEF;
        if (pp >= 0) {
            GsProp pr = ctx->props[pp];
            if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
        }
    }
slow:
    return jit_yield(ctx, JIT_REQ_GET_PROP, (int64_t)base_pv, key, site_pc, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_set_prop(JitCtx *ctx, JitPropIC *ic, uint64_t base_pv,
                               int32_t key, uint64_t val_pv, int32_t strict, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (base_pv >= PV_TAG && pv_k(base_pv) == VK_OBJ && key >= 0) {
        int32_t oid = pv_r(base_pv);
        GsObj *o = &ctx->objs[oid];
        if (o->cls == OC_PLAIN && o->seed_idx < 0) {
            int32_t first = o->first;
            int32_t last = o->last;
            if (first >= 0 && last - first + 1 == o->count) {
                GsProp *props = ctx->props;
                for (int i = 0; i < 4; i++) {
                    int32_t off = ic->off[i];
                    if (off < 0) break;
                    int32_t p = first + off;
                    if (p <= last && props[p].key == key && (props[p].flags & (PF_WRITE | PF_ACCESSOR | PF_DELETED)) == PF_WRITE) {
                        props[p].v = val_pv;
                        return val_pv;
                    }
                }
            }
            int32_t p = jit_own_prop_fast(ctx, oid, key);
            if (p >= 0) {
                if ((ctx->props[p].flags & (PF_WRITE | PF_ACCESSOR)) == PF_WRITE) {
                    if (first >= 0 && last - first + 1 == o->count) {
                        int32_t off = p - first;
                        int dup = 0;
                        for (int i = 0; i < 4; i++) if (ic->off[i] == off) { dup = 1; break; }
                        if (!dup) {
                            int slot = ic->off_next & 3;
                            for (int i = 0; i < 4; i++) if (ic->off[i] < 0) { slot = i; break; }
                            ic->off[slot] = off;
                            ic->off_next = (slot + 1) & 3;
                        }
                    }
                    ctx->props[p].v = val_pv;
                    return val_pv;
                }
                goto slow;
            }
            if (p == -1 && o->extensible && !o->indexed && o->shape == -1 && o->count < SMALL_PROPS) {
                int32_t proto = o->proto;
                int proto_clear = (proto < 0);
                if (!proto_clear) {
                    if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop == -1) {
                        proto_clear = 1;
                    } else {
                        int32_t pp = jit_proto_cache_lookup(ctx, proto, key);
                        int32_t ch = -1;
                        if (pp < -1) {
                            pp = jit_proto_walk_c(ctx, proto, key, &ch);
                            if (pp >= -1) jit_proto_cache_put(ctx, proto, key, pp);
                        }
                        if (pp < -1) {
                            int64_t pprop = -2, holder = -1;
                            uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                            if (yr == JIT_EXC) return JIT_EXC;
                            if (pprop >= -1) {
                                pp = (int32_t)pprop; ch = (int32_t)holder;
                                jit_proto_cache_put(ctx, proto, key, pp);
                            }
                        }
                        if (pp >= -1) {
                            ic->proto = proto; ic->proto_holder = ch;
                            ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                            proto_clear = (pp == -1);
                        }
                    }
                }
                if (proto_clear) {
                    jit_proto_touch(ctx, oid);
                    int32_t np = jit_alloc_prop(ctx, oid, key, val_pv, PF_DEFAULT);
                    o = &ctx->objs[oid];
                    if (o->first >= 0 && o->last - o->first + 1 == o->count) {
                        int32_t off = np - o->first;
                        int dup = 0;
                        for (int i = 0; i < 4; i++) if (ic->off[i] == off) { dup = 1; break; }
                        if (!dup) {
                            int slot = ic->off_next & 3;
                            for (int i = 0; i < 4; i++) if (ic->off[i] < 0) { slot = i; break; }
                            ic->off[slot] = off;
                            ic->off_next = (slot + 1) & 3;
                        }
                    }
                    return val_pv;
                }
            }
        } else if (o->cls == OC_NODE && key >= 0 && (ctx->world & 255) == 0 &&
                   o->b <= 0 && o->seed_idx < 0) {
            if (o->count > 0 && jit_own_prop_fast(ctx, oid, key) != -1) goto slow;
            int32_t proto = o->proto;
            if (proto >= 0) {
                if (ic->proto_ver != ctx->proto_ver || ic->proto != proto || ic->proto_prop < -1) {
                    int32_t pp = jit_proto_cache_lookup(ctx, proto, key);
                    int32_t ch = -1;
                    if (pp < -1) {
                        pp = jit_proto_walk_c(ctx, proto, key, &ch);
                        if (pp >= -1) jit_proto_cache_put(ctx, proto, key, pp);
                    }
                    if (pp < -1) {
                        int64_t pprop = -2, holder = -1;
                        uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                        if (yr == JIT_EXC) return JIT_EXC;
                        if (pprop >= -1) {
                            pp = (int32_t)pprop; ch = (int32_t)holder;
                            jit_proto_cache_put(ctx, proto, key, pp);
                        }
                    }
                    if (pp >= -1) {
                        ic->proto = proto; ic->proto_holder = ch;
                        ic->proto_prop = pp; ic->proto_ver = ctx->proto_ver;
                    }
                }
                if (ic->proto_ver == ctx->proto_ver && ic->proto == proto && ic->proto_prop >= 0) {
                    GsProp pr = ctx->props[ic->proto_prop];
                    if ((pr.flags & PF_ACCESSOR) != 0) {
                        int32_t setter = ctx->accessors[pv_r(pr.v)].setter;
                        if (setter >= 0 && ctx->objs[setter].cls == OC_FUNC) {
                            int64_t t = ctx->objs[setter].a;
                            if (t < ctx->tmpl_tier_len && ctx->tmpl_tier[t] < -1) {
                                int64_t leaf_id = -(int64_t)ctx->tmpl_tier[t] - 2;
                                uint64_t fast_res;
                                if (jit_host_leaf_fast_args(ctx, leaf_id, base_pv, &val_pv, 1, &fast_res)) {
                                    return val_pv;
                                }
                                JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
                                f->args_out[0] = val_pv;
                                uint64_t r = jit_yield(ctx, JIT_REQ_HOST_LEAF, leaf_id, (int64_t)base_pv, 1, setter, 0, 0, NULL, NULL);
                                return (r == JIT_EXC) ? JIT_EXC : val_pv;
                            }
                        }
                    }
                }
            }
        }
    }
slow:
    return jit_yield(ctx, JIT_REQ_SET_PROP, (int64_t)base_pv, key, (int64_t)val_pv, strict, 0, 0, NULL, NULL);
}

static uint64_t jit_h_add_prop_pop(JitCtx *ctx, JitPropIC *ic, uint64_t base_pv,
                                   int32_t key, uint64_t rhs_pv, int32_t strict, int32_t site_pc) {
    if (ic && rhs_pv < PV_TAG && base_pv >= PV_TAG && pv_k(base_pv) == VK_OBJ && key >= 0) {
        int32_t oid = pv_r(base_pv);
        GsObj *o = &ctx->objs[oid];
        if (o->cls == OC_PLAIN && o->seed_idx < 0) {
            int32_t first = o->first, last = o->last;
            if (first >= 0 && last - first + 1 == o->count) {
                GsProp *props = ctx->props;
                for (int i = 0; i < 4; i++) {
                    int32_t off = ic->off[i];
                    if (off < 0) break;
                    int32_t p = first + off;
                    if (p <= last && props[p].key == key && (props[p].flags & (PF_WRITE | PF_ACCESSOR | PF_DELETED)) == PF_WRITE) {
                        uint64_t cur = props[p].v;
                        if (cur < PV_TAG) {
                            props[p].v = pv_from_f64(pv_f64(cur) + pv_f64(rhs_pv));
                            return 0;
                        }
                        break;
                    }
                }
            }
        }
    }
    uint64_t cur = jit_h_get_prop(ctx, ic, base_pv, key, site_pc);
    if (cur == JIT_EXC) return JIT_EXC;
    uint64_t sum;
    if (cur < PV_TAG && rhs_pv < PV_TAG) sum = pv_from_f64(pv_f64(cur) + pv_f64(rhs_pv));
    else {
        sum = jit_yield(ctx, JIT_REQ_ADD, (int64_t)cur, (int64_t)rhs_pv, 0, 0, 0, 0, NULL, NULL);
        if (sum == JIT_EXC) return JIT_EXC;
    }
    uint64_t r = jit_h_set_prop(ctx, ic, base_pv, key, sum, strict, site_pc);
    return (r == JIT_EXC) ? JIT_EXC : 0;
}

static uint64_t jit_h_set_global(JitCtx *ctx, JitGlobalIC *ic, int32_t name,
                                 uint64_t val_pv, int32_t mode, int32_t strict, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    int64_t ikind = 0, iidx = -1;
    uint64_t r = jit_yield(ctx, JIT_REQ_SET_GLOBAL, name, (int64_t)val_pv, mode, ctx->world, strict, 0, &ikind, &iidx);
    if (r == JIT_EXC) return JIT_EXC;
    if (ic && ikind != 0) {
        ic->ver = ctx->proto_ver;
        ic->world = ctx->world;
        ic->kind = (int32_t)ikind;
        ic->idx = (int32_t)iidx;
    }
    return r;
}

static uint64_t jit_h_get_global(JitCtx *ctx, JitGlobalIC *ic, int32_t name, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if ((ctx->world & 255) == 0 && ic->ver == ctx->proto_ver && ic->world == ctx->world) {
        if (ic->kind == 1) {
            uint64_t u = ctx->env_vals[ic->idx];
            if (u != PV_TDZ) return u;
        } else if (ic->kind == 2) {
            int32_t idx = ic->idx;
            if (idx >= 0 && idx < ctx->props_cap && ctx->props[idx].key == name &&
                (ctx->props[idx].flags & (PF_ACCESSOR | PF_DELETED)) == 0) {
                return ctx->props[idx].v;
            }
        } else if (ic->kind == 3 && ctx->doc_wrap >= 0) {
            return pv_tag(VK_OBJ, (int32_t)ctx->doc_wrap);
        } else if (ic->kind == 4 && ctx->this_global >= 0) {
            return pv_tag(VK_OBJ, (int32_t)ctx->this_global);
        } else if (ic->kind == 5 && ctx->this_global >= 0) {
            int32_t idx = ic->idx;
            if (idx >= 0 && idx < ctx->props_cap && ctx->props[idx].key == name &&
                (ctx->props[idx].flags & (PF_ACCESSOR | PF_DELETED)) == PF_ACCESSOR) {
                uint64_t gres;
                if (jit_try_call_getter(ctx, pv_r(ctx->props[idx].v), pv_tag(VK_OBJ, (int32_t)ctx->this_global), &gres)) {
                    return gres;
                }
            }
        }
    }
    int64_t ikind = 0, iidx = -1;
    uint64_t v = jit_yield(ctx, JIT_REQ_GET_GLOBAL_IC, name, ctx->world, site_pc, 0, 0, 0, &ikind, &iidx);
    if (v == JIT_EXC) return JIT_EXC;
    if (ikind != 0) {
        ic->ver = ctx->proto_ver;
        ic->world = ctx->world;
        ic->kind = (int32_t)ikind;
        ic->idx = (int32_t)iidx;
    }
    return v;
}

/* Fast TypedArray helpers */
static inline int64_t jit_typed_size(int64_t k) {
    if (k == TK_U16 || k == TK_I16 || k == TK_F16) return 2;
    if (k == TK_U32 || k == TK_I32 || k == TK_F32) return 4;
    if (k == TK_F64 || k == TK_I64 || k == TK_U64) return 8;
    return 1;
}

static inline int jit_typed_span(JitCtx *ctx, int32_t oid, int64_t *out_base, int64_t *out_len, int64_t *out_kind) {
    const GsObj *x = &ctx->objs[oid];
    const GsObj *b = &ctx->objs[x->b];
    if (b->d >= 0 && (b->d & BF_DETACHED)) return 0;
    int64_t sz = jit_typed_size(x->a);
    int64_t n = b->b;
    int64_t len;
    if (x->d < 0) {
        if (x->c > n) return 0;
        len = (n - x->c) / sz;
    } else {
        if (x->c + x->d * sz > n) return 0;
        len = x->d;
    }
    *out_base = b->a + x->c;
    *out_len = len;
    *out_kind = x->a;
    return 1;
}

/* Parameters that a sloppy function shares with its arguments object, see share_args. */
static void jit_h_arg_map(JitCtx *ctx, uint64_t args, int64_t mask) {
    if (args < PV_TAG || pv_k(args) != VK_OBJ) return;
    GsObj *o = &ctx->objs[pv_r(args)];
    if (o->cls != OC_ARGUMENTS) return;
    int64_t argc = o->el_len < 31 ? (int64_t)o->el_len : 31;
    o->a = o->b = mask & (((int64_t)1 << argc) - 1);
}
static uint64_t *jit_shared_arg(JitCtx *ctx, uint64_t args, int64_t i) {
    if (args < PV_TAG || pv_k(args) != VK_OBJ) return NULL;
    const GsObj *o = &ctx->objs[pv_r(args)];
    if (o->cls != OC_ARGUMENTS || o->a <= 0 || ((o->a >> i) & 1) == 0) return NULL;
    if (((o->b >> i) & 1) == 0) {
        if (o->c < 0) return NULL;
        o = &ctx->objs[o->c];
    }
    if (i >= (int64_t)o->el_len || o->el_len > o->el_cap) return NULL;
    return &ctx->els[o->el_start + i];
}
static uint64_t jit_h_arg_load(JitCtx *ctx, uint64_t args, int64_t i, uint64_t v) {
    const uint64_t *e = jit_shared_arg(ctx, args, i);
    return e ? *e : v;
}
static void jit_h_arg_sync(JitCtx *ctx, uint64_t args, int64_t i, uint64_t v) {
    uint64_t *e = jit_shared_arg(ctx, args, i);
    if (e) *e = v;
}

static uint64_t jit_h_get_elem(JitCtx *ctx, uint64_t base_pv, uint64_t key_pv, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (base_pv >= PV_TAG) {
        int32_t bk = pv_k(base_pv);
        if (bk == VK_OBJ) {
            int32_t oid = pv_r(base_pv);
            const GsObj *o = &ctx->objs[oid];
            int8_t cls = o->cls;
            if (key_pv < PV_TAG) {
                int64_t idx = jit_f64_to_index(pv_f64(key_pv));
                if (idx >= 0) {
                    if (cls == OC_ARRAY || cls == OC_ARGUMENTS) {
                        if (idx < (int64_t)o->el_len && o->el_len <= o->el_cap) {
                            uint64_t eu = ctx->els[o->el_start + idx];
                            if (eu != PV_HOLE) return eu;
                        }
                    } else if (cls == OC_PROXY) {
                        int32_t items = jit_live_snapshot(ctx, oid);
                        if (items >= 0) {
                            const GsObj *io = &ctx->objs[items];
                            if (idx < (int64_t)io->el_len && io->el_len <= io->el_cap) {
                                uint64_t eu = ctx->els[io->el_start + idx];
                                if (eu != PV_HOLE) return eu;
                            }
                        }
                    } else if (cls == OC_HOST && o->a != TK_I64 && o->a != TK_U64 && o->a != TK_F16) {
                        int64_t tbase, tlen, tk;
                        if (jit_typed_span(ctx, oid, &tbase, &tlen, &tk)) {
                            if (idx >= tlen) return PV_UNDEF;
                            const uint8_t *p = ctx->bytes + tbase + idx * jit_typed_size(tk);
                            double d;
                            switch (tk) {
                                case TK_U8: case TK_U8C: d = (double)(*p); break;
                                case TK_I8:  d = (double)(*(const int8_t *)p); break;
                                case TK_U16: { uint16_t v; memcpy(&v, p, 2); d = (double)v; break; }
                                case TK_I16: { int16_t v; memcpy(&v, p, 2); d = (double)v; break; }
                                case TK_U32: { uint32_t v; memcpy(&v, p, 4); d = (double)v; break; }
                                case TK_I32: { int32_t v; memcpy(&v, p, 4); d = (double)v; break; }
                                case TK_F32: { float v; memcpy(&v, p, 4); d = (double)v; break; }
                                case TK_F64: { memcpy(&d, p, 8); break; }
                                default: goto slow;
                            }
                            return pv_from_f64(d);
                        }
                        return PV_UNDEF;
                    }
                }
            } else if (cls == OC_PLAIN && o->seed_idx < 0) {
                int32_t kk = pv_k(key_pv);
                if (kk == VK_STR || kk == VK_SYM) {
                    int32_t key = (kk == VK_SYM) ? (-pv_r(key_pv) - 1) : ctx->strs[pv_r(key_pv)].atom;
                    if (kk == VK_SYM || key >= 0) {
                        int32_t p = (o->count > 0) ? jit_own_prop_fast(ctx, oid, key) : -1;
                        if (p >= 0) {
                            GsProp pr = ctx->props[p];
                            if ((pr.flags & PF_ACCESSOR) == 0) return pr.v;
                            int32_t acc_id = pv_r(pr.v);
                            if (acc_id >= 0 && acc_id < ctx->accessors_len) {
                                int32_t ga = -1, gb = -1;
                                int gk = jit_resolve_getter(ctx, ctx->accessors[acc_id].getter, &ga, &gb);
                                if (gk == 1) {
                                    uint64_t ev = ctx->env_vals[ga];
                                    if (ev != PV_TDZ && (ev < PV_TAG || pv_k(ev) != VK_SEED)) return ev;
                                } else if (gk == 2 || gk == 3) {
                                    uint64_t rv;
                                    if (jit_eval_elem_getter(ctx, ga, gb, &rv)) return rv;
                                }
                            }
                            goto slow;
                        }
                        if (p == -1) {
                            int32_t proto = o->proto;
                            if (proto < 0) return PV_UNDEF;
                            int32_t pp = jit_proto_cache_lookup(ctx, proto, key);
                            if (pp < -1) {
                                pp = jit_proto_walk_c(ctx, proto, key, NULL);
                                if (pp >= -1) jit_proto_cache_put(ctx, proto, key, pp);
                            }
                            if (pp < -1) {
                                int64_t pprop = -2, holder = -1;
                                uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                                if (yr == JIT_EXC) return JIT_EXC;
                                if (pprop >= -1) {
                                    pp = (int32_t)pprop;
                                    jit_proto_cache_put(ctx, proto, key, pp);
                                }
                            }
                            if (pp == -1) return PV_UNDEF;
                            if (pp >= 0) {
                                GsProp pr = ctx->props[pp];
                                if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0) return pr.v;
                            }
                        }
                    }
                }
            }
        } else if (bk == VK_STR && key_pv < PV_TAG) {
            int64_t idx = jit_f64_to_index(pv_f64(key_pv));
            int32_t bsid = pv_r(base_pv);
            if (idx >= 0 && idx < ctx->strs[bsid].len) {
                return pv_tag(VK_STR, jit_char(ctx, ctx->strs[bsid].start + idx));
            }
        }
    }
slow:
    return jit_yield(ctx, JIT_REQ_GET_ELEM, (int64_t)base_pv, (int64_t)key_pv, 0, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_set_elem(JitCtx *ctx, uint64_t base_pv, uint64_t key_pv,
                               uint64_t val_pv, int32_t strict, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (base_pv >= PV_TAG && pv_k(base_pv) == VK_OBJ) {
        int32_t oid = pv_r(base_pv);
        GsObj *o = &ctx->objs[oid];
        int8_t cls = o->cls;
        if (key_pv < PV_TAG) {
            int64_t idx = jit_f64_to_index(pv_f64(key_pv));
            if (idx >= 0) {
                if (cls == OC_ARRAY && pv_k(o->pv) != VK_BOOL && o->count == 0 && o->seed_idx < 0) {
                    uint32_t el_len = o->el_len;
                    uint32_t el_cap = o->el_cap;
                    if (idx < (int64_t)el_len && el_len <= el_cap) {
                        uint64_t *slot = &ctx->els[o->el_start + idx];
                        if (*slot != PV_HOLE) { *slot = val_pv; return val_pv; }
                    } else if (idx == (int64_t)el_len && el_len <= el_cap &&
                               o->extensible && pv_r(o->pv) == 0 &&
                               (o->proto < 0 || (o->proto == ctx->p_array && (ctx->meta_flags & 4)))) {
                        if (jit_h_array_push_elem(ctx, base_pv, val_pv) == JIT_EXC) return JIT_EXC;
                        return val_pv;
                    }
                } else if (cls == OC_HOST && val_pv < PV_TAG && o->a != TK_I64 && o->a != TK_U64 && o->a != TK_F16) {
                    int64_t tbase, tlen, tk;
                    if (jit_typed_span(ctx, oid, &tbase, &tlen, &tk)) {
                        if (idx < tlen) {
                            uint8_t *p = ctx->bytes + tbase + idx * jit_typed_size(tk);
                            double d = pv_f64(val_pv);
                            switch (tk) {
                                case TK_U8: *p = (uint8_t)jit_to_int32_slow(d); break;
                                case TK_I8: *(int8_t *)p = (int8_t)jit_to_int32_slow(d); break;
                                case TK_U8C: {
                                    int v = (d != d || d <= 0.0) ? 0 : (d >= 255.0 ? 255 : (int)nearbyint(d));
                                    *p = (uint8_t)v; break;
                                }
                                case TK_U16: { uint16_t v = (uint16_t)jit_to_int32_slow(d); memcpy(p, &v, 2); break; }
                                case TK_I16: { int16_t v = (int16_t)jit_to_int32_slow(d); memcpy(p, &v, 2); break; }
                                case TK_U32: { uint32_t v = jit_to_uint32_slow(d); memcpy(p, &v, 4); break; }
                                case TK_I32: { int32_t v = jit_to_int32_slow(d); memcpy(p, &v, 4); break; }
                                case TK_F32: { float v = (float)d; memcpy(p, &v, 4); break; }
                                case TK_F64: { memcpy(p, &d, 8); break; }
                                default: goto slow;
                            }
                        }
                        return val_pv;
                    }
                    return val_pv;
                }
            }
        } else if ((cls == OC_PLAIN || (cls == OC_NODE && o->b <= 0 && (ctx->world & 255) == 0)) && o->seed_idx < 0) {
            int32_t kk = pv_k(key_pv);
            if (kk == VK_STR || kk == VK_SYM) {
                int32_t key = (kk == VK_SYM) ? (-pv_r(key_pv) - 1) : ctx->strs[pv_r(key_pv)].atom;
                if (kk == VK_SYM || key >= 0) {
                    int32_t p = (o->count > 0) ? jit_own_prop_fast(ctx, oid, key) : -1;
                    if (p >= 0) {
                        if ((ctx->props[p].flags & (PF_WRITE | PF_ACCESSOR | PF_DELETED)) == PF_WRITE) {
                            ctx->props[p].v = val_pv;
                            return val_pv;
                        }
                        goto slow;
                    }
                    if (p == -1 && o->extensible && !o->indexed && o->shape == -1 && o->count < SMALL_PROPS) {
                        int32_t proto = o->proto;
                        int proto_clear = (proto < 0);
                        if (!proto_clear) {
                            int32_t pp = jit_proto_cache_lookup(ctx, proto, key);
                            if (pp < -1) {
                                pp = jit_proto_walk_c(ctx, proto, key, NULL);
                                if (pp >= -1) jit_proto_cache_put(ctx, proto, key, pp);
                            }
                            if (pp < -1) {
                                int64_t pprop = -2, holder = -1;
                                uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, key, 0, 0, 0, 0, &pprop, &holder);
                                if (yr == JIT_EXC) return JIT_EXC;
                                if (pprop >= -1) {
                                    pp = (int32_t)pprop;
                                    jit_proto_cache_put(ctx, proto, key, pp);
                                }
                            }
                            proto_clear = (pp == -1);
                        }
                        if (proto_clear) {
                            jit_proto_touch(ctx, oid);
                            jit_alloc_prop(ctx, oid, key, val_pv, PF_DEFAULT);
                            return val_pv;
                        }
                    }
                }
            }
        }
    }
slow:
    return jit_yield(ctx, JIT_REQ_SET_ELEM, (int64_t)base_pv, (int64_t)key_pv, (int64_t)val_pv, strict, 0, 0, NULL, NULL);
}

static uint64_t jit_h_del_elem(JitCtx *ctx, uint64_t base_pv, uint64_t key_pv,
                               int32_t strict, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (base_pv >= PV_TAG && pv_k(base_pv) == VK_OBJ) {
        int32_t oid = pv_r(base_pv);
        GsObj *o = &ctx->objs[oid];
        if (o->cls == OC_ARRAY && o->seed_idx < 0 && o->count == 0 &&
            (int64_t)o->el_len <= (int64_t)o->el_cap && pv_k(o->pv) != VK_BOOL && key_pv < PV_TAG) {
            int64_t idx = jit_f64_to_index(pv_f64(key_pv));
            if (idx >= 0) {
                if (idx < (int64_t)o->el_len) {
                    ctx->els[o->el_start + idx] = PV_HOLE;
                }
                return PV_TRUE;
            }
        }
        if (o->cls == OC_PLAIN && o->seed_idx < 0 && !o->indexed && o->shape == -1 && key_pv >= PV_TAG) {
            int32_t kk = pv_k(key_pv);
            if (kk == VK_STR || kk == VK_SYM) {
                int32_t key = (kk == VK_SYM) ? (-pv_r(key_pv) - 1) : ctx->strs[pv_r(key_pv)].atom;
                if (kk == VK_SYM || key >= 0) {
                    int32_t prev = -1;
                    int32_t p = o->first;
                    while (p >= 0) {
                        if (ctx->props[p].key == key) {
                            if ((ctx->props[p].flags & PF_CONF) == 0) goto slow;
                            jit_proto_touch(ctx, oid);
                            int32_t nx = ctx->props[p].next;
                            if (prev >= 0) ctx->props[prev].next = nx;
                            else o->first = nx;
                            if (o->last == p) o->last = prev;
                            ctx->props[p].flags = PF_DELETED;
                            ctx->props[p].next = -1;
                            o->count--;
                            return PV_TRUE;
                        }
                        prev = p;
                        p = ctx->props[p].next;
                    }
                    return PV_TRUE;
                }
            }
        }
    }
slow:
    return jit_yield(ctx, JIT_REQ_DEL_ELEM, (int64_t)base_pv, (int64_t)key_pv, strict, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_instanceof(JitCtx *ctx, uint64_t lhs_pv, uint64_t rhs_pv, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if ((ctx->meta_flags & 512) != 0 && rhs_pv >= PV_TAG && pv_k(rhs_pv) == VK_OBJ && ctx->sym_has_instance_key < 0) {
        int32_t cid = pv_r(rhs_pv);
        const GsObj *co = &ctx->objs[cid];
        if ((co->cls == OC_FUNC || co->cls == OC_NATIVE) && co->callable && co->seed_idx < 0) {
            int32_t cur_c = cid;
            int has_ord = 0;
            for (int cdepth = 0; cdepth < 16; cdepth++) {
                const GsObj *cc = &ctx->objs[cur_c];
                if (cc->cls == OC_PROXY || cc->seed_idx >= 0) break;
                int32_t hp = (cc->count > 0) ? jit_own_prop_fast(ctx, cur_c, (int32_t)ctx->sym_has_instance_key) : -1;
                if (hp != -1) break;
                int32_t cp = cc->proto;
                if (cp == ctx->p_function) { has_ord = 1; break; }
                if (cp < 0) break;
                cur_c = cp;
            }
            if (has_ord) {
                /* OrdinaryHasInstance: non-object lhs is immediately false without reading .prototype */
                if (lhs_pv < PV_TAG || pv_k(lhs_pv) != VK_OBJ) return PV_FALSE;
                int32_t pp = (co->count > 0) ? jit_own_prop_fast(ctx, cid, (int32_t)ctx->a_prototype) : -1;
                if (pp >= 0) {
                    GsProp pr = ctx->props[pp];
                    if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0 && pr.v >= PV_TAG && pv_k(pr.v) == VK_OBJ) {
                        int32_t target = pv_r(pr.v);
                        int32_t cur = pv_r(lhs_pv);
                        for (int depth = 0; depth < 64; depth++) {
                            const GsObj *lo = &ctx->objs[cur];
                            if (lo->cls == OC_PROXY) goto slow;
                            int32_t p = lo->proto;
                            if (p < 0) return PV_FALSE;
                            if (p == target) return PV_TRUE;
                            cur = p;
                        }
                    }
                }
            }
        }
    }
slow:
    return jit_yield(ctx, JIT_REQ_INSTANCEOF, (int64_t)lhs_pv, (int64_t)rhs_pv, 0, 0, 0, 0, NULL, NULL);
}

/* Fast Map.prototype.get / Map.prototype.set (matching es_core.goose map_key_hash_pv bit-for-bit!) */
static inline uint64_t jit_map_key_hash(JitCtx *ctx, uint64_t u) {
    if (u < PV_TAG) {
        if (u == PV_NAN) return 0x7FF8000000000001ULL;
        if ((u << 1) == 0) return 0x51ULL;
        return jit_pmap_hash(u);
    }
    int32_t k = pv_k(u);
    int32_t r = pv_r(u);
    if (k == VK_STR) {
        GsStr *s = &ctx->strs[r];
        if (!s->hashed) {
            uint64_t h = 14695981039346656037ULL;
            const uint16_t *uu = ctx->units + s->start;
            for (int64_t i = 0; i < s->len; i++) { h ^= uu[i]; h *= 1099511628211ULL; }
            s->hash = (uint32_t)(h ^ (h >> 32));
            s->hashed = 1;
        }
        return (uint64_t)s->hash ^ 0x5BD1E9955BD1E995ULL;
    }
    return (((uint64_t)(uint32_t)k) << 48) ^ (((uint64_t)(uint32_t)r) * 0x9E3779B97F4A7C15ULL) ^ 0xABCDEFULL;
}

static int jit_same_value_zero(JitCtx *ctx, uint64_t a, uint64_t b) {
    if (a == b) return 1;
    if (a < PV_TAG && b < PV_TAG) return pv_f64(a) == pv_f64(b); /* handles +0 == -0; NaN==NaN already caught by a==b! */
    int32_t ka = pv_k(a), kb = pv_k(b);
    if (ka == kb && (ka == VK_STR || ka == VK_BIG)) return jit_str_eq_c(ctx, pv_r(a), pv_r(b));
    return 0;
}

static uint64_t jit_h_map_get(JitCtx *ctx, uint64_t this_pv, uint64_t key_pv) {
    if (this_pv < PV_TAG || pv_k(this_pv) != VK_OBJ) return JIT_EXC; /* caller routes to slow */
    int32_t mo = pv_r(this_pv);
    if (ctx->objs[mo].cls != OC_MAP) return JIT_EXC;
    int64_t tab = ctx->objs[mo].a;
    if (ctx->map_buckets_len == 0 || ctx->maptabs[tab].size == 0) return PV_UNDEF;
    uint64_t pk = key_pv;
    if (pk < PV_TAG && (pk << 1) == 0) pk = 0;
    uint64_t h = jit_map_key_hash(ctx, pk) ^ ((uint64_t)tab * 0xC2B2AE3D27D4EB4FULL);
    int32_t cur = ctx->map_buckets[h & (uint64_t)(ctx->map_buckets_len - 1)];
    const GsMapEnt *ents = ctx->mapents;
    while (cur >= 0) {
        if (ents[cur].tab == (int32_t)tab && ents[cur].live && jit_same_value_zero(ctx, ents[cur].key, pk)) {
            return ents[cur].v;
        }
        cur = ents[cur].chain;
    }
    return PV_UNDEF;
}

static uint64_t jit_h_map_set(JitCtx *ctx, uint64_t this_pv, uint64_t key_pv, uint64_t val_pv) {
    if (this_pv < PV_TAG || pv_k(this_pv) != VK_OBJ) return JIT_EXC;
    int32_t mo = pv_r(this_pv);
    if (ctx->objs[mo].cls != OC_MAP) return JIT_EXC;
    int64_t tab = ctx->objs[mo].a;
    if (ctx->map_buckets_len > 0) {
        uint64_t pk = key_pv;
        if (pk < PV_TAG && (pk << 1) == 0) pk = 0;
        uint64_t h = jit_map_key_hash(ctx, pk) ^ ((uint64_t)tab * 0xC2B2AE3D27D4EB4FULL);
        uint64_t slot = h & (uint64_t)(ctx->map_buckets_len - 1);
        int32_t cur = ctx->map_buckets[slot];
        GsMapEnt *ents = ctx->mapents;
        while (cur >= 0) {
            if (ents[cur].tab == (int32_t)tab && ents[cur].live && jit_same_value_zero(ctx, ents[cur].key, pk)) {
                ents[cur].v = val_pv;
                return this_pv;
            }
            cur = ents[cur].chain;
        }
        /* Fast direct insert when map_buckets does not need rehash! */
        if (ctx->lens[11] < ctx->map_buckets_len && (ctx->meta_flags & 128) != 0) {
            if (ctx->lens[10] >= ctx->mapents_len) jit_refill(ctx, 7, 1);
            int32_t id = (int32_t)ctx->lens[10];
            ctx->lens[10] = id + 1;
            ctx->lens[11] += 1;
            int32_t chain = ctx->map_buckets[slot];
            ctx->map_buckets[slot] = id;
            GsMapEnt *me = &ctx->mapents[id];
            me->key = pk;
            me->v = val_pv;
            me->tab = (int32_t)tab;
            me->next = -1;
            me->chain = chain;
            me->live = 1;
            GsMapTab *mt = &ctx->maptabs[tab];
            int32_t last = mt->last;
            if (last >= 0) ctx->mapents[last].next = id;
            if (mt->first < 0) mt->first = id;
            mt->last = id;
            mt->size += 1;
            return this_pv;
        }
    }
    return jit_yield(ctx, JIT_REQ_MAP_SET, mo, (int64_t)key_pv, (int64_t)val_pv, 0, 0, 0, NULL, NULL);
}

/* Direct C+JIT Array.prototype higher-order methods (filter, map, forEach, reduce, every, some, sort) */
static uint64_t jit_h_array_hof(JitCtx *ctx, int64_t nid, uint64_t this_pv,
                                const uint64_t *args, int64_t argc, int *out_handled) {
    *out_handled = 0;
    if (argc < 1 || this_pv < PV_TAG || pv_k(this_pv) != VK_OBJ) return 0;
    int32_t ao = pv_r(this_pv);
    const GsObj *a = &ctx->objs[ao];
    if (a->cls != OC_ARRAY || a->el_len > a->el_cap || a->count != 0 || a->seed_idx >= 0 ||
        a->proto != ctx->p_array || (ctx->meta_flags & 4) == 0) return 0;
    if ((nid == 326 || nid == 327) && (ctx->meta_flags & 64) == 0) return 0;
    uint64_t cb_pv = args[0];
    if (cb_pv < PV_TAG || pv_k(cb_pv) != VK_OBJ) return 0;
    int32_t cb_obj = pv_r(cb_pv);
    const GsObj *cbo = &ctx->objs[cb_obj];
    if (cbo->cls != OC_FUNC || fn_world(cbo->pv) != ctx->world) return 0;
    int64_t cb_tmpl = cbo->a;
    if ((ctx->tmpls[cb_tmpl].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) != 0) return 0;
    uint32_t len = a->el_len;
    if (nid == 333 && len <= 1 && a->extensible && pv_k(a->pv) != VK_BOOL && pv_r(a->pv) == 0) {
        *out_handled = 1; return this_pv;
    }
    if (len == 0 && (nid == 328 || nid == 331 || nid == 332)) {
        *out_handled = 1;
        if (nid == 328) return PV_UNDEF;
        return (nid == 331) ? PV_FALSE : PV_TRUE;
    }
    if (len == 0 && (nid == 326 || nid == 327)) {
        *out_handled = 1;
        return pv_tag(VK_OBJ, jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY));
    }
    JitFunc *jf = jit_ensure_func(ctx, cb_tmpl);
    if (!jf) return 0;
    if (jf->status == 0) {
        jf->hits += (int32_t)len;
        if (len >= 4 || jf->hits >= 8) jit_compile_template(ctx, cb_tmpl);
    }
    if (jf->status != 1 || !jf->entry) return 0;

    uint64_t this_arg = (argc >= 2) ? args[1] : PV_UNDEF;

    if (nid == 333) { /* Array.prototype.sort(cmp) — stable bottom-up merge sort */
        if (!a->extensible || pv_k(a->pv) == VK_BOOL || pv_r(a->pv) != 0) return 0;
        if (len <= 1) { *out_handled = 1; return this_pv; }
        uint32_t st = a->el_start;
        for (uint32_t i = 0; i < len; i++) {
            uint64_t v = ctx->els[st + i];
            if (v == PV_HOLE || v == PV_UNDEF) return 0; /* let Goose handle undef/holes */
        }
        uint64_t *buf = (uint64_t *)malloc((size_t)len * 2u * sizeof(uint64_t));
        if (!buf) return 0;
        *out_handled = 1;
        uint64_t *src = buf;
        uint64_t *dst = buf + len;
        memcpy(src, ctx->els + st, (size_t)len * sizeof(uint64_t));
        for (uint32_t w = 1; w < len; w <<= 1) {
            for (uint32_t lo = 0; lo < len; lo += (w << 1)) {
                uint32_t mid = lo + w; if (mid > len) mid = len;
                uint32_t hi = lo + (w << 1); if (hi > len) hi = len;
                uint32_t i = lo, j = mid, k = lo;
                while (i < mid && j < hi) {
                    uint64_t cargs[3] = { src[i], src[j], PV_UNDEF };
                    uint64_t cv = es_jit_call_entry(ctx, jf->entry, cb_obj, PV_UNDEF, cargs, 2);
                    if (cv == JIT_EXC) { free(buf); return JIT_EXC; }
                    double d = 0.0;
                    if (cv < PV_TAG) d = pv_f64(cv);
                    else {
                        uint64_t nv = jit_yield(ctx, JIT_REQ_TO_NUM, (int64_t)cv, 0, 0, 0, 0, 0, NULL, NULL);
                        if (nv == JIT_EXC) { free(buf); return JIT_EXC; }
                        d = pv_f64(nv);
                    }
                    if (d > 0.0) dst[k++] = src[j++];
                    else dst[k++] = src[i++];
                }
                while (i < mid) dst[k++] = src[i++];
                while (j < hi) dst[k++] = src[j++];
            }
            uint64_t *tmp = src; src = dst; dst = tmp;
        }
        GsObj *a2 = &ctx->objs[ao];
        if (a2->cls == OC_ARRAY && a2->el_len <= a2->el_cap) {
            uint32_t wr = len < a2->el_len ? len : a2->el_len;
            memcpy(ctx->els + a2->el_start, src, (size_t)wr * sizeof(uint64_t));
        }
        free(buf);
        return this_pv;
    }

    if (nid == 329) { /* Array.prototype.reduce(cb [, init]) */
        uint32_t i = 0;
        uint64_t acc = PV_UNDEF;
        if (argc >= 2) {
            acc = args[1];
        } else {
            int found = 0;
            while (i < len) {
                const GsObj *ao_cur = &ctx->objs[ao];
                if (ao_cur->el_len > ao_cur->el_cap) return 0;
                if (i < ao_cur->el_len) {
                    uint64_t el = ctx->els[ao_cur->el_start + i];
                    if (el != PV_HOLE) { acc = el; i++; found = 1; break; }
                }
                i++;
            }
            if (!found) return 0; /* let Goose throw TypeError */
        }
        *out_handled = 1;
        uint64_t cargs[4];
        for (; i < len; i++) {
            const GsObj *ao_cur = &ctx->objs[ao];
            if (ao_cur->el_len > ao_cur->el_cap || i >= ao_cur->el_len) continue;
            uint64_t el = ctx->els[ao_cur->el_start + i];
            if (el == PV_HOLE) continue;
            cargs[0] = acc; cargs[1] = el; cargs[2] = pv_from_f64((double)i); cargs[3] = this_pv;
            acc = es_jit_call_entry(ctx, jf->entry, cb_obj, PV_UNDEF, cargs, 4);
            if (acc == JIT_EXC) return JIT_EXC;
        }
        return acc;
    }

    if (nid == 328 || nid == 331 || nid == 332) { /* forEach(328), some(331), every(332) */
        *out_handled = 1;
        uint64_t cargs[3];
        for (uint32_t i = 0; i < len; i++) {
            const GsObj *ao_cur = &ctx->objs[ao];
            if (ao_cur->el_len > ao_cur->el_cap || i >= ao_cur->el_len) continue;
            uint64_t el = ctx->els[ao_cur->el_start + i];
            if (el == PV_HOLE) continue;
            cargs[0] = el; cargs[1] = pv_from_f64((double)i); cargs[2] = this_pv;
            uint64_t rv = es_jit_call_entry(ctx, jf->entry, cb_obj, this_arg, cargs, 3);
            if (rv == JIT_EXC) return JIT_EXC;
            if (nid == 331 && jit_h_truthy(ctx, rv)) return PV_TRUE;
            if (nid == 332 && !jit_h_truthy(ctx, rv)) return PV_FALSE;
        }
        return (nid == 331) ? PV_FALSE : ((nid == 332) ? PV_TRUE : PV_UNDEF);
    }

    if (nid == 327) { /* Array.prototype.map(cb, thisArg) */
        *out_handled = 1;
        int32_t res_id = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
        if (len > 0) {
            if (ctx->lens[2] + (int64_t)len > ctx->els_cap) jit_refill(ctx, 2, (int64_t)len);
            int64_t rstart = ctx->lens[2];
            ctx->lens[2] = rstart + (int64_t)len;
            for (uint32_t i = 0; i < len; i++) ctx->els[rstart + i] = PV_HOLE;
            GsObj *ro = &ctx->objs[res_id];
            ro->el_start = (uint32_t)rstart;
            ro->el_len = len;
            ro->el_cap = len;
        }
        uint64_t cargs[3];
        for (uint32_t i = 0; i < len; i++) {
            const GsObj *ao_cur = &ctx->objs[ao];
            if (ao_cur->el_len > ao_cur->el_cap || i >= ao_cur->el_len) continue;
            uint64_t el = ctx->els[ao_cur->el_start + i];
            if (el == PV_HOLE) continue;
            cargs[0] = el; cargs[1] = pv_from_f64((double)i); cargs[2] = this_pv;
            uint64_t rv = es_jit_call_entry(ctx, jf->entry, cb_obj, this_arg, cargs, 3);
            if (rv == JIT_EXC) return JIT_EXC;
            ctx->els[ctx->objs[res_id].el_start + i] = rv;
        }
        return pv_tag(VK_OBJ, res_id);
    }

    if (nid == 326) { /* Array.prototype.filter(cb, thisArg) */
        *out_handled = 1;
        int32_t res_id = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
        uint64_t res_pv = pv_tag(VK_OBJ, res_id);
        uint32_t init_cap = len < 64 ? len : (len >> 1);
        if (init_cap > 0) {
            if (ctx->lens[2] + (int64_t)init_cap > ctx->els_cap) jit_refill(ctx, 2, (int64_t)init_cap);
            int64_t rstart = ctx->lens[2];
            ctx->lens[2] = rstart + (int64_t)init_cap;
            for (uint32_t i = 0; i < init_cap; i++) ctx->els[rstart + i] = PV_HOLE;
            GsObj *ro = &ctx->objs[res_id];
            ro->el_start = (uint32_t)rstart;
            ro->el_len = 0;
            ro->el_cap = init_cap;
        }
        uint64_t cargs[3];
        for (uint32_t i = 0; i < len; i++) {
            const GsObj *ao_cur = &ctx->objs[ao];
            if (ao_cur->el_len > ao_cur->el_cap || i >= ao_cur->el_len) continue;
            uint64_t el = ctx->els[ao_cur->el_start + i];
            if (el == PV_HOLE) continue;
            cargs[0] = el; cargs[1] = pv_from_f64((double)i); cargs[2] = this_pv;
            uint64_t rv = es_jit_call_entry(ctx, jf->entry, cb_obj, this_arg, cargs, 3);
            if (rv == JIT_EXC) return JIT_EXC;
            if (jit_h_truthy(ctx, rv)) {
                GsObj *ro = &ctx->objs[res_id];
                if (ro->el_len < ro->el_cap) {
                    ctx->els[ro->el_start + ro->el_len] = el;
                    ro->el_len++;
                } else {
                    if (jit_h_array_push_elem(ctx, res_pv, el) == JIT_EXC) return JIT_EXC;
                }
            }
        }
        return res_pv;
    }

    return 0;
}

static inline double jit_typed_read_elem(const uint8_t *p, int64_t tk) {
    switch (tk) {
        case TK_U8: case TK_U8C: return (double)(*p);
        case TK_I8:  return (double)(*(const int8_t *)p);
        case TK_U16: { uint16_t v; memcpy(&v, p, 2); return (double)v; }
        case TK_I16: { int16_t v; memcpy(&v, p, 2); return (double)v; }
        case TK_U32: { uint32_t v; memcpy(&v, p, 4); return (double)v; }
        case TK_I32: { int32_t v; memcpy(&v, p, 4); return (double)v; }
        case TK_F32: { float v; memcpy(&v, p, 4); return (double)v; }
        case TK_F64: { double d; memcpy(&d, p, 8); return d; }
        default: return 0.0;
    }
}

static inline void jit_typed_write_elem(uint8_t *p, int64_t tk, double d) {
    switch (tk) {
        case TK_U8: *p = (uint8_t)jit_to_int32_slow(d); break;
        case TK_I8: *(int8_t *)p = (int8_t)jit_to_int32_slow(d); break;
        case TK_U8C: {
            int v = (d != d || d <= 0.0) ? 0 : (d >= 255.0 ? 255 : (int)nearbyint(d));
            *p = (uint8_t)v; break;
        }
        case TK_U16: { uint16_t v = (uint16_t)jit_to_int32_slow(d); memcpy(p, &v, 2); break; }
        case TK_I16: { int16_t v = (int16_t)jit_to_int32_slow(d); memcpy(p, &v, 2); break; }
        case TK_U32: { uint32_t v = jit_to_uint32_slow(d); memcpy(p, &v, 4); break; }
        case TK_I32: { int32_t v = jit_to_int32_slow(d); memcpy(p, &v, 4); break; }
        case TK_F32: { float v = (float)d; memcpy(p, &v, 4); break; }
        case TK_F64: { memcpy(p, &d, 8); break; }
        default: break;
    }
}

/* Direct C+JIT TypedArray higher-order methods: viewFilter (366), viewMap (367), TypedArray.prototype.reduce (369) */
static uint64_t jit_h_typed_hof(JitCtx *ctx, int64_t nid, uint64_t this_pv,
                                const uint64_t *args, int64_t argc, int *out_handled) {
    *out_handled = 0;
    if (argc < 1 || this_pv < PV_TAG || pv_k(this_pv) != VK_OBJ) return 0;
    int32_t so = pv_r(this_pv);
    const GsObj *s = &ctx->objs[so];
    if (s->cls != OC_HOST) return 0;
    int64_t sbase, slen, sk;
    if (!jit_typed_span(ctx, so, &sbase, &slen, &sk)) return 0;
    if (sk == TK_I64 || sk == TK_U64 || sk == TK_F16) return 0;
    uint64_t cb_pv = args[0];
    if (cb_pv < PV_TAG || pv_k(cb_pv) != VK_OBJ) return 0;
    int32_t cb_obj = pv_r(cb_pv);
    const GsObj *cbo = &ctx->objs[cb_obj];
    if (cbo->cls != OC_FUNC || fn_world(cbo->pv) != ctx->world) return 0;
    int64_t cb_tmpl = cbo->a;
    if ((ctx->tmpls[cb_tmpl].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) != 0) return 0;
    JitFunc *jf = jit_ensure_func(ctx, cb_tmpl);
    if (!jf) return 0;
    if (jf->status == 0) {
        jf->hits += (int32_t)slen;
        if (slen >= 4 || jf->hits >= 8) jit_compile_template(ctx, cb_tmpl);
    }
    if (jf->status != 1 || !jf->entry) return 0;
    int64_t ssz = jit_typed_size(sk);
    uint64_t this_arg = (argc >= 2) ? args[1] : PV_UNDEF;

    if (nid == 367) { /* $.viewMap(f, t, out, n) */
        if (argc < 4 || args[2] < PV_TAG || pv_k(args[2]) != VK_OBJ || args[3] >= PV_TAG) return 0;
        int32_t dst_o = pv_r(args[2]);
        if (ctx->objs[dst_o].cls != OC_HOST) return 0;
        int64_t dbase, dlen, dk;
        if (!jit_typed_span(ctx, dst_o, &dbase, &dlen, &dk)) return 0;
        if (dk == TK_I64 || dk == TK_U64 || dk == TK_F16) return 0;
        int64_t len = jit_f64_to_index(pv_f64(args[3]));
        if (len < 0 || len > slen || len > dlen) return 0;
        int64_t dsz = jit_typed_size(dk);
        *out_handled = 1;
        uint64_t cargs[3];
        for (int64_t i = 0; i < len; i++) {
            int64_t cb, cl, ck;
            uint64_t x_pv = PV_UNDEF;
            if (jit_typed_span(ctx, so, &cb, &cl, &ck) && i < cl) {
                x_pv = pv_from_f64(jit_typed_read_elem(ctx->bytes + cb + i * ssz, sk));
            }
            cargs[0] = x_pv; cargs[1] = pv_from_f64((double)i); cargs[2] = this_pv;
            uint64_t rv = es_jit_call_entry(ctx, jf->entry, cb_obj, this_arg, cargs, 3);
            if (rv == JIT_EXC) return JIT_EXC;
            double dv;
            if (rv < PV_TAG) dv = pv_f64(rv);
            else {
                uint64_t nv = jit_yield(ctx, JIT_REQ_TO_NUM, (int64_t)rv, 0, 0, 0, 0, 0, NULL, NULL);
                if (nv == JIT_EXC) return JIT_EXC;
                dv = pv_f64(nv);
            }
            int64_t db2, dl2, dk2;
            if (jit_typed_span(ctx, dst_o, &db2, &dl2, &dk2) && i < dl2) {
                jit_typed_write_elem(ctx->bytes + db2 + i * dsz, dk, dv);
            }
        }
        return args[2];
    }

    if (nid == 366) { /* $.viewFilter(f, t, ...) -> dense OC_ARRAY (web/1-typed.js copies via typedCopyFrom) */
        *out_handled = 1;
        int32_t res_id = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
        uint64_t res_pv = pv_tag(VK_OBJ, res_id);
        int64_t init_cap = slen < 64 ? slen : (slen >> 1);
        if (init_cap > 0) {
            if (ctx->lens[2] + init_cap > ctx->els_cap) jit_refill(ctx, 2, init_cap);
            int64_t rstart = ctx->lens[2];
            ctx->lens[2] = rstart + init_cap;
            for (int64_t i = 0; i < init_cap; i++) ctx->els[rstart + i] = PV_HOLE;
            GsObj *ro = &ctx->objs[res_id];
            ro->el_start = (uint32_t)rstart;
            ro->el_len = 0;
            ro->el_cap = (uint32_t)init_cap;
        }
        uint64_t cargs[3];
        for (int64_t i = 0; i < slen; i++) {
            int64_t cb, cl, ck;
            uint64_t x_pv = PV_UNDEF;
            if (jit_typed_span(ctx, so, &cb, &cl, &ck) && i < cl) {
                x_pv = pv_from_f64(jit_typed_read_elem(ctx->bytes + cb + i * ssz, sk));
            }
            cargs[0] = x_pv; cargs[1] = pv_from_f64((double)i); cargs[2] = this_pv;
            uint64_t rv = es_jit_call_entry(ctx, jf->entry, cb_obj, this_arg, cargs, 3);
            if (rv == JIT_EXC) return JIT_EXC;
            if (jit_h_truthy(ctx, rv)) {
                GsObj *ro = &ctx->objs[res_id];
                if (ro->el_len < ro->el_cap) {
                    ctx->els[ro->el_start + ro->el_len] = x_pv;
                    ro->el_len++;
                } else {
                    if (jit_h_array_push_elem(ctx, res_pv, x_pv) == JIT_EXC) return JIT_EXC;
                }
            }
        }
        return res_pv;
    }

    if (nid == 369) { /* TypedArray.prototype.reduce(cb [, init]) */
        int64_t i = 0;
        uint64_t acc = PV_UNDEF;
        if (argc >= 2) {
            acc = args[1];
        } else {
            if (slen == 0) return 0; /* let Goose throw TypeError */
            acc = pv_from_f64(jit_typed_read_elem(ctx->bytes + sbase, sk));
            i = 1;
        }
        *out_handled = 1;
        uint64_t cargs[4];
        for (; i < slen; i++) {
            int64_t cb, cl, ck;
            uint64_t x_pv = PV_UNDEF;
            if (jit_typed_span(ctx, so, &cb, &cl, &ck) && i < cl) {
                x_pv = pv_from_f64(jit_typed_read_elem(ctx->bytes + cb + i * ssz, sk));
            }
            cargs[0] = acc; cargs[1] = x_pv; cargs[2] = pv_from_f64((double)i); cargs[3] = this_pv;
            acc = es_jit_call_entry(ctx, jf->entry, cb_obj, PV_UNDEF, cargs, 4);
            if (acc == JIT_EXC) return JIT_EXC;
        }
        return acc;
    }

    return 0;
}

/* Fast JSON.stringify for plain dense int32 OC_ARRAY (when argc==1, gc_floor==0, no toJSON) */
static int jit_str_eq_ascii(JitCtx *ctx, int32_t sid, const char *lit, int64_t len) {
    if (sid < 0 || sid >= ctx->strs_cap) return 0;
    const GsStr *s = &ctx->strs[sid];
    if (s->len != len) return 0;
    const uint16_t *u = ctx->units + s->start;
    for (int64_t i = 0; i < len; i++) if (u[i] != (uint16_t)(uint8_t)lit[i]) return 0;
    return 1;
}

static int jit_obj_has_tojson(JitCtx *ctx, int32_t oid) {
    if (oid < 0) return 0;
    const GsObj *o = &ctx->objs[oid];
    if (o->seed_idx >= 0) return 1;
    if (ctx->tojson_atom >= 0) {
        int32_t p = jit_own_prop_fast(ctx, oid, ctx->tojson_atom);
        return (p >= 0 || p == -2);
    }
    int32_t p = o->first;
    while (p >= 0) {
        if (ctx->props[p].key >= 0 && jit_str_eq_ascii(ctx, ctx->props[p].key, "toJSON", 6)) {
            ctx->tojson_atom = ctx->props[p].key;
            return 1;
        }
        p = ctx->props[p].next;
    }
    return 0;
}

/* Fast C+JIT Array.from({length: N}, mapFn) (nid == 302) */
static uint64_t jit_h_array_from_fast(JitCtx *ctx, uint64_t this_pv, const uint64_t *args, int64_t argc, int *out_handled) {
    *out_handled = 0;
    if (argc < 1 || argc > 3 || (ctx->meta_flags & 2) != 0 || (ctx->meta_flags & 4) == 0) return 0;
    /* Require built-in Array constructor as `this` (nid == 300) */
    if (this_pv < PV_TAG || pv_k(this_pv) != VK_OBJ) return 0;
    int32_t toid = pv_r(this_pv);
    if (ctx->objs[toid].cls != OC_NATIVE || ctx->objs[toid].a != 300) return 0;
    /* Require a0 to be plain { length: N } object with count == 1 and no Symbol.iterator on Object.prototype */
    uint64_t a0 = args[0];
    if (a0 < PV_TAG || pv_k(a0) != VK_OBJ) return 0;
    int32_t oid = pv_r(a0);
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_PLAIN || o->seed_idx >= 0 || o->indexed != 0 || o->count != 1 || o->first < 0) return 0;
    if (o->proto >= 0 && o->proto != ctx->p_object) return 0;
    if (o->proto == ctx->p_object) {
        /* Verify Object.prototype has no symbol properties (including Symbol.iterator) */
        const GsObj *po = &ctx->objs[ctx->p_object];
        if (po->seed_idx >= 0 || po->proto >= 0) return 0;
        for (int32_t pp = po->first; pp >= 0; pp = ctx->props[pp].next) {
            if (ctx->props[pp].key < 0) return 0;
        }
    }
    GsProp lpr = ctx->props[o->first];
    if (lpr.key != ctx->a_length || (lpr.flags & (PF_ACCESSOR | PF_DELETED)) != 0 || lpr.v >= PV_TAG) return 0;
    double dl = pv_f64(lpr.v);
    int64_t len = (int64_t)dl;
    if (len < 0 || len > 1000000 || (double)len != dl) return 0;

    uint64_t mapper = (argc >= 2) ? args[1] : PV_UNDEF;
    uint64_t this_arg = (argc >= 3) ? args[2] : PV_UNDEF;
    int32_t cb_obj = -1;
    void *cb_entry = NULL;
    if (mapper != PV_UNDEF) {
        if (mapper < PV_TAG || pv_k(mapper) != VK_OBJ) return 0;
        cb_obj = pv_r(mapper);
        const GsObj *fo = &ctx->objs[cb_obj];
        if (fo->cls != OC_FUNC || fn_world(fo->pv) != ctx->world) return 0;
        int64_t tmpl = fo->a;
        if ((ctx->tmpls[tmpl].flags & (TF_GEN | TF_ASYNC | TF_CTOR)) != 0) return 0;
        if (tmpl < ctx->tmpl_tier_len && ctx->tmpl_tier[tmpl] < -1) return 0;
        /* Delegate large pure-numeric NumLeaf mappers (e.g. (_, i) => (i + seed) & 65535)
         * to Goose's specialized unboxed array_from_num_leaf loop instead of per-element JIT calls. */
        if (len >= 256 && ctx->tmpls[tmpl].code_len > 0 && ctx->tmpls[tmpl].code_len <= 20) {
            int32_t cs = ctx->tmpls[tmpl].code_start;
            int32_t cl = ctx->tmpls[tmpl].code_len;
            int pure_num = 1;
            for (int32_t p = 0; p < cl; ) {
                uint16_t raw = ctx->code[cs + p];
                uint16_t op = raw & 0x1FFu;
                int wide = (raw & 0x8000u) != 0;
                int ar = 0;
                if (op == OP_CONST || op == OP_GET_LOCAL || op == OP_ARG) ar = 1;
                else if (op == OP_GET_VAR || op == OP_GET_VAR_CHK) ar = 2;
                else if (op == OP_ADD || op == OP_SUB || op == OP_MUL || op == OP_DIV || op == OP_MOD ||
                         op == OP_LT || op == OP_GT || op == OP_LE || op == OP_GE || op == OP_SEQ || op == OP_SNE ||
                         op == OP_SHL || op == OP_SAR || op == OP_SHR || op == OP_BAND || op == OP_BOR || op == OP_BXOR ||
                         op == OP_EQ || op == OP_NE || op == OP_NEG || op == OP_BNOT || op == OP_RETURN) ar = 0;
                else { pure_num = 0; break; }
                p += 1 + (wide ? 1 : ar);
            }
            if (pure_num) return 0;
        }
        JitFunc *jf = jit_ensure_func(ctx, tmpl);
        if (!jf) return 0;
        if (jf->status == 0) {
            jf->hits += (int32_t)len;
            if (len >= 4 || jf->hits >= 8) jit_compile_template(ctx, tmpl);
        }
        if (jf->status != 1 || !jf->entry) return 0;
        cb_entry = jf->entry;
    }

    *out_handled = 1;
    int32_t a0_last = o->last, a0_proto = o->proto;
    int64_t pver = ctx->proto_ver;
    int32_t res_id = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
    if (len > 0) {
        if (ctx->lens[2] + len > ctx->els_cap) jit_refill(ctx, 2, len);
        int64_t rstart = ctx->lens[2];
        ctx->lens[2] = rstart + len;
        for (int64_t i = 0; i < len; i++) ctx->els[rstart + i] = PV_UNDEF;
        GsObj *ro = &ctx->objs[res_id];
        ro->el_start = (uint32_t)rstart;
        ro->el_len = (uint32_t)len;
        ro->el_cap = (uint32_t)len;
    }
    if (!cb_entry) return pv_tag(VK_OBJ, res_id);

    int plain_empty = 1;
    for (int64_t i = 0; i < len; i++) {
        uint64_t elem = PV_UNDEF;
        if (plain_empty) {
            const GsObj *co = &ctx->objs[oid];
            if (co->count != 1 || co->last != a0_last || co->proto != a0_proto || ctx->proto_ver != pver) {
                plain_empty = 0;
            }
        }
        if (!plain_empty) {
            elem = jit_yield(ctx, JIT_REQ_GET_ELEM, (int64_t)a0, (int64_t)pv_from_f64((double)i), 0, 0, 0, 0, NULL, NULL);
            if (elem == JIT_EXC) return JIT_EXC;
        }
        uint64_t cargs[3] = { elem, pv_from_f64((double)i), PV_UNDEF };
        uint64_t rv = es_jit_call_entry(ctx, cb_entry, cb_obj, this_arg, cargs, 2);
        if (rv == JIT_EXC) return JIT_EXC;
        ctx->els[ctx->objs[res_id].el_start + i] = rv;
    }
    return pv_tag(VK_OBJ, res_id);
}

static uint64_t jit_h_json_stringify_fast(JitCtx *ctx, const uint64_t *args, int64_t argc, int *out_handled) {
    *out_handled = 0;
    if (argc != 1 || ctx->gc_floor != 0) return 0;
    uint64_t v = args[0];
    if (v < PV_TAG || pv_k(v) != VK_OBJ) return 0;
    int32_t ao = pv_r(v);
    const GsObj *a = &ctx->objs[ao];
    if (a->cls != OC_ARRAY || a->el_len > a->el_cap || a->count != 0 || a->seed_idx >= 0 ||
        a->proto != ctx->p_array || (ctx->meta_flags & 4) == 0) return 0;
    if (a->el_len < 16) return 0; /* small arrays already fast in Goose */
    if (ctx->objs[ctx->p_array].proto != ctx->p_object || ctx->objs[ctx->p_object].proto >= 0) return 0;
    if (jit_obj_has_tojson(ctx, (int32_t)ctx->p_array) || jit_obj_has_tojson(ctx, (int32_t)ctx->p_object)) return 0;

    uint32_t len = a->el_len;
    const uint64_t *els = ctx->els + a->el_start;
    /* Single-pass worst-case reservation (12 UTF-16 units/elem max) + 32-bit paired digit stores!
     * Avoids a full extra pass over 131,072 elements when all elements are exact int32. */
    int64_t worst = 2 + (int64_t)len * 12;
    jit_str_room(ctx);
    if (ctx->lens[6] + worst > ctx->units_cap) jit_refill(ctx, 6, worst);
    els = ctx->els + ctx->objs[ao].el_start;
    int64_t ustart = ctx->lens[6];
    uint16_t *dst0 = ctx->units + ustart;
    uint16_t *dst = dst0;
    static uint32_t dig2_u32[100];
    static int dig2_init = 0;
    if (!dig2_init) {
        for (int k = 0; k < 100; k++) {
            uint16_t lo = (uint16_t)('0' + (k / 10));
            uint16_t hi = (uint16_t)('0' + (k % 10));
            dig2_u32[k] = (uint32_t)lo | ((uint32_t)hi << 16);
        }
        dig2_init = 1;
    }

    *dst++ = '[';
    for (uint32_t i = 0; i < len; i++) {
        uint64_t u = els[i];
        if (u >= PV_TAG) return 0;
        double d = pv_f64(u);
        int32_t iv = (int32_t)d;
        if ((double)iv != d) return 0;
        if (i > 0) *dst++ = ',';
        uint32_t x;
        if (iv < 0) { *dst++ = '-'; x = (uint32_t)(-(int64_t)iv); }
        else x = (uint32_t)iv;
        if (x < 100u) {
            if (x < 10u) {
                *dst++ = (uint16_t)('0' + x);
            } else {
                memcpy(dst, &dig2_u32[x], 4);
                dst += 2;
            }
        } else if (x < 10000u) {
            uint32_t q = (x * 5243u) >> 19; /* exact x / 100 for x < 10000! */
            uint32_t r = x - q * 100u;
            if (q < 10u) {
                *dst++ = (uint16_t)('0' + q);
            } else {
                memcpy(dst, &dig2_u32[q], 4);
                dst += 2;
            }
            memcpy(dst, &dig2_u32[r], 4);
            dst += 2;
        } else {
            uint16_t tmp[12]; int n = 0;
            while (x >= 100u) {
                uint32_t q = x / 100u, r = x - q * 100u;
                uint32_t pair = dig2_u32[r];
                tmp[n++] = (uint16_t)(pair >> 16);
                tmp[n++] = (uint16_t)(pair & 0xFFFFu);
                x = q;
            }
            if (x >= 10u) {
                uint32_t pair = dig2_u32[x];
                tmp[n++] = (uint16_t)(pair >> 16);
                tmp[n++] = (uint16_t)(pair & 0xFFFFu);
            } else {
                tmp[n++] = (uint16_t)('0' + x);
            }
            while (n > 0) *dst++ = tmp[--n];
        }
    }
    *dst++ = ']';
    int64_t out_len = (int64_t)(dst - dst0);
    ctx->lens[6] = ustart + out_len;

    int32_t sid = jit_take_str(ctx);
    GsStr *ns = &ctx->strs[sid];
    ns->start = ustart; ns->len = out_len; jit_init_str(ctx, ns);
    *out_handled = 1;
    return pv_tag(VK_STR, sid);
}

/* Populate pristine Object.is cache on JitCtx (returns 1 if Object.is is native 120, 0 otherwise, -1 on exc) */
static int64_t jit_h_check_ois(JitCtx *ctx, int32_t obj_atom, int32_t is_atom, int32_t site_pc) {
    if ((ctx->world & 255) != 0 || ctx->global_obj < 0) return 0;
    /* Pre-check own prop on global_obj in C first so we never trigger an accessor getter */
    int32_t gp0 = jit_own_prop_fast(ctx, (int32_t)ctx->global_obj, obj_atom);
    if (gp0 < 0 || (ctx->props[gp0].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
    uint64_t ov0 = ctx->props[gp0].v;
    if (ov0 < PV_TAG || pv_k(ov0) != VK_OBJ) return 0;
    int32_t oid0 = pv_r(ov0);
    if (ctx->objs[oid0].cls != OC_NATIVE || ctx->objs[oid0].seed_idx >= 0) return 0;
    int32_t ip0 = jit_own_prop_fast(ctx, oid0, is_atom);
    if (ip0 < 0 || (ctx->props[ip0].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
    uint64_t iv0 = ctx->props[ip0].v;
    if (iv0 < PV_TAG || pv_k(iv0) != VK_OBJ) return 0;
    int32_t iid0 = pv_r(iv0);
    if (ctx->objs[iid0].cls != OC_NATIVE || ctx->objs[iid0].a != 120) return 0;
    /* Now verify global lexical does NOT shadow Object via JIT_REQ_GET_GLOBAL_IC */
    ctx->cur_pc = site_pc;
    int64_t ikind = 0, iidx = -1;
    uint64_t gv = jit_yield(ctx, JIT_REQ_GET_GLOBAL_IC, obj_atom, ctx->world, site_pc, 0, 0, 0, &ikind, &iidx);
    if (gv == JIT_EXC) return -1;
    if (ikind != 2 || iidx < 0 || gv < PV_TAG || pv_k(gv) != VK_OBJ) return 0;
    int32_t gp = (int32_t)iidx;
    if ((ctx->props[gp].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
    int32_t oid = pv_r(gv);
    if (ctx->objs[oid].cls != OC_NATIVE || ctx->objs[oid].seed_idx >= 0) return 0;
    int32_t ip = jit_own_prop_fast(ctx, oid, is_atom);
    if (ip < 0 || (ctx->props[ip].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
    uint64_t iv = ctx->props[ip].v;
    if (iv < PV_TAG || pv_k(iv) != VK_OBJ) return 0;
    int32_t iid = pv_r(iv);
    if (ctx->objs[iid].cls != OC_NATIVE || ctx->objs[iid].a != 120) return 0;
    ctx->ois_ver = ctx->proto_ver;
    ctx->ois_world = ctx->world;
    ctx->ois_gprop = gp;
    ctx->ois_obj = oid;
    ctx->ois_isprop = ip;
    ctx->ois_is = iid;
    return 1;
}

/* Populate & verify immutable built-in global constant (undefined / NaN / Infinity / -Infinity) via JitGlobalIC */
static uint64_t jit_h_ois_const_global(JitCtx *ctx, JitGlobalIC *ic, int32_t atom,
                                       uint64_t expected_pv, uint64_t lhs_pv, int32_t site_pc) {
    int neg = (expected_pv == 0xFFF0000000000000ULL);
    uint64_t glob_exp = neg ? 0x7FF0000000000000ULL : expected_pv;
    uint64_t v = jit_h_get_global(ctx, ic, atom, site_pc);
    if (v == JIT_EXC) return JIT_EXC;
    if (ic && ic->kind == 2 && ic->idx >= 0) {
        GsProp pr = ctx->props[ic->idx];
        if ((pr.flags & (PF_WRITE | PF_CONF | PF_ACCESSOR | PF_DELETED)) == 0 && pr.v == glob_exp) {
            ic->kind = 4; /* verified immutable constant matching glob_exp! */
        }
    }
    if (neg) {
        if (v < PV_TAG) { if (v != PV_NAN) v ^= 0x8000000000000000ULL; }
        else {
            v = jit_yield(ctx, JIT_REQ_TYPE_OP, 20, (int64_t)v, 0, 0, 0, 0, NULL, NULL);
            if (v == JIT_EXC) return JIT_EXC;
        }
    }
    return jit_h_object_is(ctx, lhs_pv, v);
}

/* Fast Call Dispatch (handles JIT-to-JIT, builtins, host_leaf, and slow fallback) */
static uint64_t jit_h_call(JitCtx *ctx, JitCallIC *ic, uint64_t callee_pv,
                           uint64_t this_pv, const uint64_t *args, int64_t argc, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (ic && ic->fobj_pv == callee_pv && ic->native_id <= -100) {
        int64_t leaf_id = (int64_t)(-100 - ic->native_id);
        uint64_t fast_res;
        if (jit_host_leaf_fast_args(ctx, leaf_id, this_pv, args, argc, &fast_res)) return fast_res;
        JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
        for (int64_t i = 0; i < argc && i < 64; i++) f->args_out[i] = args[i];
        int64_t leaf_ok = 0;
        uint64_t r = jit_yield(ctx, JIT_REQ_HOST_LEAF, leaf_id, (int64_t)this_pv, argc, ic->fobj, 0, 0, &leaf_ok, NULL);
        if (leaf_id == 0 && leaf_ok == 1 && r != JIT_EXC && r >= PV_TAG && pv_k(r) == VK_OBJ &&
            argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_STR) {
            int32_t sid = pv_r(args[0]);
            if (sid >= 0 && sid != ctx->dom_a_form && sid != ctx->dom_a_select &&
                jit_dom_ordinary_tag_c(ctx, sid) && ctx->objs[pv_r(r)].cls == OC_NODE) {
                jit_dom_tag_proto_put(ctx, sid, ctx->objs[pv_r(r)].proto);
            }
        }
        return r;
    }
    if (callee_pv >= PV_TAG && pv_k(callee_pv) == VK_OBJ) {
        int32_t fobj = pv_r(callee_pv);
        const GsObj *fo = &ctx->objs[fobj];
        if (fo->cls == OC_FUNC) {
            int64_t tmpl = fo->a;
            uint16_t tf = ctx->tmpls[tmpl].flags;
            if ((tf & (TF_GEN | TF_ASYNC | TF_CTOR)) == 0) {
                /* Check host_leaf fast tier first (main realm only)! */
                if (ctx->world == 0 && fn_world(fo->pv) == 0 && tmpl < ctx->tmpl_tier_len && ctx->tmpl_tier[tmpl] < -1) {
                    int64_t leaf_id = -(int64_t)ctx->tmpl_tier[tmpl] - 2;
                    if (ic) {
                        ic->fobj_pv = callee_pv; ic->fobj = fobj;
                        ic->native_id = (int32_t)(-100 - leaf_id);
                        ic->tmpl = -1; ic->entry = NULL; ic->world = -1;
                    }
                    uint64_t fast_res;
                    if (jit_host_leaf_fast_args(ctx, leaf_id, this_pv, args, argc, &fast_res)) return fast_res;
                    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
                    for (int64_t i = 0; i < argc && i < 64; i++) f->args_out[i] = args[i];
                    int64_t leaf_ok = 0;
                    uint64_t r = jit_yield(ctx, JIT_REQ_HOST_LEAF, leaf_id, (int64_t)this_pv, argc, fobj, 0, 0, &leaf_ok, NULL);
                    if (leaf_id == 0 && leaf_ok == 1 && r != JIT_EXC && r >= PV_TAG && pv_k(r) == VK_OBJ &&
                        argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_STR) {
                        int32_t sid = pv_r(args[0]);
                        if (sid >= 0 && sid != ctx->dom_a_form && sid != ctx->dom_a_select &&
                            jit_dom_ordinary_tag_c(ctx, sid) && ctx->objs[pv_r(r)].cls == OC_NODE) {
                            jit_dom_tag_proto_put(ctx, sid, ctx->objs[pv_r(r)].proto);
                        }
                    }
                    return r;
                }
                if (fn_world(fo->pv) == ctx->world) {
                    JitFunc *jf = jit_ensure_func(ctx, tmpl);
                    if (jf && jf->status == 0) {
                        jf->hits++;
                        if (jit_should_compile(ctx, tmpl, jf)) {
                            jit_compile_template(ctx, tmpl);
                        }
                    }
                    if (jf && jf->status == 1 && jf->entry) {
                        if (ic) {
                            ic->tmpl = (int32_t)tmpl; ic->fobj = fobj; ic->native_id = -1;
                            ic->fobj_pv = callee_pv; ic->world = ctx->world; ic->entry = jf->entry;
                        }
                        uint64_t padded[3] = {
                            argc > 0 ? args[0] : PV_UNDEF,
                            argc > 1 ? args[1] : PV_UNDEF,
                            argc > 2 ? args[2] : PV_UNDEF
                        };
                        const uint64_t *ap = (argc <= 3) ? padded : args;
                        return es_jit_call_entry(ctx, jf->entry, fobj, this_pv, ap, argc);
                    }
                }
            }
        } else if (fo->cls == OC_NATIVE) {
            int64_t nid = fo->a;
            if (ic && ic->native_id != (int32_t)nid) {
                ic->native_id = (int32_t)nid; ic->tmpl = -1; ic->fobj = fobj;
                ic->fobj_pv = 0; ic->world = -1; ic->entry = NULL;
            }
            if ((uint64_t)nid < 1700u) switch ((uint64_t)nid / 100u) {
            case 14: {
                if (nid >= 1402 && nid <= 1438 && fo->b < 0 && ctx->world == 0 &&
                    (ctx->meta_flags & (2 | 16)) == 0 && ctx->nodes != NULL && argc >= 1) {
                    /* Direct C DOM prelude intrinsics ($.kind, $.name, $.ns, $.parent/first/last/next/prev, $.data, $.attr, $.isNode) */
                    uint64_t a0 = args[0];
                    if (nid == 1438) {
                        return (a0 >= PV_TAG && pv_k(a0) == VK_OBJ && ctx->objs[pv_r(a0)].cls == OC_NODE) ? PV_TRUE : PV_FALSE;
                    }
                    if (a0 >= PV_TAG && pv_k(a0) == VK_OBJ) {
                        const GsObj *no = &ctx->objs[pv_r(a0)];
                        if (no->cls == OC_NODE) {
                            int64_t n = no->a;
                            if (n >= 0 && n < ctx->lens[14]) {
                                const GsDNode *dn = &ctx->nodes[n];
                                if (nid == 1402) return pv_from_f64((double)dn->kind);
                                if (nid == 1403 && dn->name >= 0) return pv_tag(VK_STR, dn->name);
                                if (nid == 1404) return pv_from_f64((double)dn->ns);
                                if (nid >= 1405 && nid <= 1409) {
                                    int32_t t = (nid == 1405) ? dn->parent :
                                                (nid == 1406) ? dn->first :
                                                (nid == 1407) ? dn->last :
                                                (nid == 1408) ? dn->next : dn->prev;
                                    if (t < 0) return PV_NULL;
                                    if (t < ctx->lens[14] && ctx->nodes[t].wrap >= 0) {
                                        return pv_tag(VK_OBJ, ctx->nodes[t].wrap);
                                    }
                                } else if (nid == 1410) {
                                    if (dn->kind == NK_DOCTYPE) return PV_NULL;
                                    return (dn->data >= 0) ? pv_tag(VK_STR, dn->data) : PV_NULL;
                                } else if (nid == 1414 && argc >= 2 && args[1] >= PV_TAG && pv_k(args[1]) == VK_STR && ctx->attrs != NULL) {
                                    int32_t an = ctx->strs[pv_r(args[1])].atom;
                                    if (an >= 0) {
                                        int32_t a = dn->attr;
                                        while (a >= 0 && a < ctx->lens[15]) {
                                            if (ctx->attrs[a].name == an) {
                                                return (ctx->attrs[a].val >= 0) ? pv_tag(VK_STR, ctx->attrs[a].val) : PV_NULL;
                                            }
                                            a = ctx->attrs[a].next;
                                        }
                                        return PV_NULL;
                                    }
                                } else if (nid == 1418) {
                                    /* $.text(node): direct text/comment/cdata/PI and 0- or 1-text-child elements/fragments */
                                    if (dn->kind == NK_TEXT || dn->kind == NK_COMMENT || dn->kind == 4 || dn->kind == 7) {
                                        return pv_tag(VK_STR, dn->data >= 0 ? dn->data : (int32_t)ctx->a_empty);
                                    }
                                    if (dn->kind == NK_ELEMENT || dn->kind == NK_FRAGMENT) {
                                        int32_t ch = dn->first;
                                        if (ch < 0) return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                                        if (ch < ctx->lens[14]) {
                                            const GsDNode *cn = &ctx->nodes[ch];
                                            if (cn->next < 0 && (cn->kind == NK_TEXT || cn->kind == 4)) {
                                                return pv_tag(VK_STR, cn->data >= 0 ? cn->data : (int32_t)ctx->a_empty);
                                            }
                                        }
                                    }
                                } else if (nid == 1427) {
                                    /* $.shadow(node, create): fast NULL when !create && ext < 0 */
                                    if (argc == 1 || args[1] == PV_FALSE || args[1] == PV_UNDEF || args[1] == PV_NULL) {
                                        if (dn->ext < 0) return PV_NULL;
                                    }
                                } else if (nid == 1428) {
                                    /* $.hostOf(node): fast NULL when ext < 0 */
                                    if (dn->ext < 0) return PV_NULL;
                                } else if (nid == 1429) {
                                    /* $.connected(node): walk parent chain to root; fast TRUE/FALSE when no shadow host */
                                    int64_t cur = n;
                                    int hops = 0;
                                    while (hops < 512) {
                                        int32_t pa = ctx->nodes[cur].parent;
                                        if (pa < 0) break;
                                        if (pa >= ctx->lens[14]) { hops = 512; break; }
                                        cur = pa;
                                        hops++;
                                    }
                                    if (hops < 512) {
                                        if (ctx->nodes[cur].kind == NK_DOCUMENT) return PV_TRUE;
                                        if (ctx->nodes[cur].ext < 0) return PV_FALSE;
                                    }
                                } else if (nid == 1430) {
                                    /* $.root(node): walk parent chain to root and return existing wrapper */
                                    int64_t cur = n;
                                    int hops = 0;
                                    while (hops < 512) {
                                        int32_t pa = ctx->nodes[cur].parent;
                                        if (pa < 0) break;
                                        if (pa >= ctx->lens[14]) { hops = 512; break; }
                                        cur = pa;
                                        hops++;
                                    }
                                    if (hops < 512 && ctx->nodes[cur].wrap >= 0) {
                                        return pv_tag(VK_OBJ, ctx->nodes[cur].wrap);
                                    }
                                }
                            }
                        }
                    }
                } else if (nid == 1467 && fo->b < 0 && argc >= 2 && args[1] < PV_TAG) {
                    /* $.typedInfo(x, mode) */
                    if (args[0] < PV_TAG || pv_k(args[0]) != VK_OBJ) return pv_from_f64(-1.0);
                    int32_t xid = pv_r(args[0]);
                    const GsObj *x = &ctx->objs[xid];
                    if (x->cls != OC_HOST) return pv_from_f64(-1.0);
                    double mode = pv_f64(args[1]);
                    if (mode == 0.0) return pv_from_f64((double)x->a);
                    if (mode == 1.0) return pv_tag(VK_OBJ, x->b);
                    if (mode == 4.0 || mode == 6.0) return (x->d < 0) ? PV_TRUE : PV_FALSE;
                    if (mode == 7.0) return pv_from_f64((double)x->c);
                    int64_t tbase, tlen, tk;
                    int ok = jit_typed_span(ctx, xid, &tbase, &tlen, &tk);
                    if (mode == 5.0) return ok ? PV_FALSE : PV_TRUE;
                    if (mode == 2.0) return pv_from_f64(ok ? (double)x->c : 0.0);
                    return pv_from_f64(ok ? (double)tlen : 0.0);
                }
                break;
            }
            case 15: {
                if (nid == 1578 && fo->b < 0 && ctx->world == 0 && (ctx->meta_flags & (2 | 16)) == 0 &&
                    ctx->nodes != NULL && argc >= 3 && args[2] < PV_TAG) {
                    /* $.walkNext(at, root, show): TreeWalker traversal without crossing into Goose */
                    double sd = pv_f64(args[2]);
                    if (isfinite(sd) && sd >= 0.0 && sd <= 4294967295.0 &&
                        args[0] >= PV_TAG && pv_k(args[0]) == VK_OBJ &&
                        args[1] >= PV_TAG && pv_k(args[1]) == VK_OBJ) {
                        const GsObj *ao = &ctx->objs[pv_r(args[0])];
                        const GsObj *ro = &ctx->objs[pv_r(args[1])];
                        if (ao->cls == OC_NODE && ro->cls == OC_NODE) {
                            int64_t at = ao->a, root = ro->a, nlim = ctx->lens[14];
                            if (at >= 0 && at < nlim && root >= 0 && root < nlim) {
                                uint32_t show = (uint32_t)sd;
                                int64_t c = ctx->nodes[at].first;
                                if (c < 0) {
                                    int64_t q = at;
                                    while (q >= 0 && q != root) {
                                        if (ctx->nodes[q].next >= 0) { c = ctx->nodes[q].next; break; }
                                        q = ctx->nodes[q].parent;
                                    }
                                }
                                while (c >= 0 && c < nlim) {
                                    uint8_t k = ctx->nodes[c].kind;
                                    if (k >= 1 && k <= 32 && (show & (1u << (k - 1))) != 0) break;
                                    int64_t f = ctx->nodes[c].first;
                                    if (f >= 0) { c = f; continue; }
                                    int64_t q = c;
                                    c = -1;
                                    while (q >= 0 && q != root) {
                                        if (ctx->nodes[q].next >= 0) { c = ctx->nodes[q].next; break; }
                                        q = ctx->nodes[q].parent;
                                    }
                                }
                                if (c < 0) return PV_NULL;
                                if (c < nlim && ctx->nodes[c].wrap >= 0) return pv_tag(VK_OBJ, ctx->nodes[c].wrap);
                            }
                        }
                    }
                } else if (nid == 1585 && fo->b < 0 && argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_STR) {
                    /* $.asciiLower(s): zero-alloc fast return for already-lowercase strings */
                    const GsStr *ss = &ctx->strs[pv_r(args[0])];
                    const uint16_t *u = ctx->units + ss->start;
                    int64_t sl = ss->len;
                    int has_up = 0;
                    for (int64_t i = 0; i < sl; i++) {
                        uint16_t c = u[i];
                        if (c >= 65 && c <= 90) { has_up = 1; break; }
                    }
                    if (!has_up) return args[0];
                } else if (nid == 1586 && fo->b < 0 && argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_STR) {
                    /* $.validAttrName(s): direct ASCII validation */
                    const GsStr *ss = &ctx->strs[pv_r(args[0])];
                    int64_t sl = ss->len;
                    if (sl == 0) return PV_FALSE;
                    const uint16_t *u = ctx->units + ss->start;
                    for (int64_t i = 0; i < sl; i++) {
                        uint16_t c = u[i];
                        if (c == 0 || c == 9 || c == 10 || c == 12 || c == 13 ||
                            c == ' ' || c == '/' || c == '=' || c == '>') return PV_FALSE;
                    }
                    return PV_TRUE;
                }
                break;
            }
            case 16: {
                if (nid == 1604 && fo->b < 0 && ctx->lens[25] >= 0) {
                    /* $.clockTicks(): monotonic 100us ticks since page start */
                    struct timespec ts;
                    if (clock_gettime(CLOCK_MONOTONIC, &ts) == 0) {
                        int64_t ticks = (int64_t)ts.tv_sec * 10000LL + (int64_t)ts.tv_nsec / 100000LL - ctx->lens[25];
                        return pv_from_f64((double)ticks);
                    }
                } else if (nid == 1654 && fo->b < 0 && argc >= 3 && args[0] >= PV_TAG && pv_k(args[0]) == VK_OBJ) {
                    /* $.hide(obj, key, val): non-enumerable writable configurable own property */
                    int32_t oid = pv_r(args[0]);
                    const GsObj *o = &ctx->objs[oid];
                    if (o->cls != OC_PROXY && o->seed_idx < 0 && !o->indexed && o->shape == -1 && o->count < SMALL_PROPS) {
                        int32_t key = -1; int kok = 0;
                        uint64_t kpv = args[1];
                        if (kpv >= PV_TAG) {
                            int32_t kk = pv_k(kpv);
                            if (kk == VK_SYM) { key = -pv_r(kpv) - 1; kok = 1; }
                            else if (kk == VK_STR) {
                                int32_t ksid = pv_r(kpv);
                                if (ksid >= 0 && ksid < ctx->strs_cap && ctx->strs[ksid].atom >= 0) {
                                    key = ctx->strs[ksid].atom; kok = 1;
                                }
                            }
                        }
                        if (kok) {
                            int32_t p = jit_own_prop_fast(ctx, oid, key);
                            if (p >= 0 && (ctx->props[p].flags & PF_ACCESSOR) == 0) {
                                jit_proto_touch(ctx, oid);
                                ctx->props[p].v = args[2];
                                ctx->props[p].flags = PF_HIDDEN;
                                return args[2];
                            } else if (p == -1) {
                                jit_proto_touch(ctx, oid);
                                jit_alloc_prop(ctx, oid, key, args[2], PF_HIDDEN);
                                return args[2];
                            }
                        }
                    }
                }
                break;
            }
            case 1: {
                if (nid == 120) { /* Object.is */
                    uint64_t a0 = argc > 0 ? args[0] : PV_UNDEF;
                    uint64_t a1 = argc > 1 ? args[1] : PV_UNDEF;
                    return jit_h_object_is(ctx, a0, a1);
                } else if ((nid == 123 && argc >= 2) || (nid == 130 && argc >= 1)) {
                    /* Object.hasOwn(obj, key) / Object.prototype.hasOwnProperty.call(obj, key) */
                    uint64_t o_pv = (nid == 123) ? args[0] : this_pv;
                    uint64_t k_pv = (nid == 123) ? args[1] : args[0];
                    if (o_pv >= PV_TAG && pv_k(o_pv) == VK_OBJ && k_pv >= PV_TAG) {
                        int32_t kk = pv_k(k_pv);
                        if (kk == VK_STR || kk == VK_SYM) {
                            int32_t oid = pv_r(o_pv);
                            const GsObj *o = &ctx->objs[oid];
                            if (o->seed_idx < 0) {
                                int32_t key = (kk == VK_SYM) ? (-pv_r(k_pv) - 1) : ctx->strs[pv_r(k_pv)].atom;
                                if (kk == VK_SYM || key >= 0) {
                                    if (o->cls == OC_PLAIN || (o->cls == OC_NODE && o->b <= 0)) {
                                        int32_t p = (o->count > 0) ? jit_own_prop_fast(ctx, oid, key) : -1;
                                        if (p >= 0) return PV_TRUE;
                                        if (p == -1) return PV_FALSE;
                                    } else if (o->cls == OC_ARRAY && kk == VK_STR) {
                                        if (key == ctx->a_length) return PV_TRUE;
                                        int64_t idx = jit_str_index_c(ctx, pv_r(k_pv));
                                        if (idx >= 0) {
                                            if (idx >= o->el_len) return PV_FALSE;
                                            if (o->el_len <= o->el_cap) {
                                                return ctx->els[o->el_start + idx] != PV_HOLE ? PV_TRUE : PV_FALSE;
                                            }
                                        } else if (o->count == 0) {
                                            return PV_FALSE;
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else if (nid == 109 && argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_OBJ &&
                    ctx->a_value >= 0 && (ctx->meta_flags & 2) == 0) {
                    /* Object.getOwnPropertyDescriptor(obj, key) fast path */
                    int32_t oid = pv_r(args[0]);
                    const GsObj *o = &ctx->objs[oid];
                    uint64_t kpv = (argc >= 2) ? args[1] : PV_UNDEF;
                    int32_t key = -1;
                    int key_ok = 0;
                    if (kpv >= PV_TAG) {
                        int32_t kk = pv_k(kpv);
                        if (kk == VK_SYM) { key = -pv_r(kpv) - 1; key_ok = 1; }
                        else if (kk == VK_STR) {
                            int32_t ksid = pv_r(kpv);
                            if (ksid >= 0 && ksid < ctx->strs_cap && ctx->strs[ksid].atom >= 0) {
                                key = ctx->strs[ksid].atom;
                                key_ok = 1;
                            }
                        }
                    }
                    if (key_ok && o->seed_idx < 0 &&
                        (o->cls == OC_PLAIN || o->cls == OC_BOUND || o->cls == OC_NATIVE ||
                         (o->cls == OC_FUNC && ((o->pv & 0x80000000ULL) != 0 ||
                                                (key != ctx->a_length && key != ctx->a_name && key != ctx->a_prototype))))) {
                        int32_t p = jit_own_prop_fast(ctx, oid, key);
                        if (p == -1) return PV_UNDEF;
                        if (p >= 0) {
                            GsProp pr = ctx->props[p];
                            if ((pr.flags & PF_ACCESSOR) == 0) {
                                int32_t dk[4] = { (int32_t)ctx->a_value, (int32_t)ctx->a_writable, (int32_t)ctx->a_enumerable, (int32_t)ctx->a_configurable };
                                uint64_t dv[4] = {
                                    pr.v,
                                    (pr.flags & PF_WRITE) ? PV_TRUE : PV_FALSE,
                                    (pr.flags & PF_ENUM) ? PV_TRUE : PV_FALSE,
                                    (pr.flags & PF_CONF) ? PV_TRUE : PV_FALSE
                                };
                                return jit_h_new_obj_lit(ctx, 4, dk, dv);
                            } else if (ctx->a_get >= 0 && ctx->a_set >= 0) {
                                GsAccessor acc = ctx->accessors[pv_r(pr.v)];
                                int32_t dk[4] = { (int32_t)ctx->a_get, (int32_t)ctx->a_set, (int32_t)ctx->a_enumerable, (int32_t)ctx->a_configurable };
                                uint64_t dv[4] = {
                                    acc.getter >= 0 ? pv_tag(VK_OBJ, acc.getter) : PV_UNDEF,
                                    acc.setter >= 0 ? pv_tag(VK_OBJ, acc.setter) : PV_UNDEF,
                                    (pr.flags & PF_ENUM) ? PV_TRUE : PV_FALSE,
                                    (pr.flags & PF_CONF) ? PV_TRUE : PV_FALSE
                                };
                                return jit_h_new_obj_lit(ctx, 4, dk, dv);
                            }
                        }
                    }
                } else if (nid == 106 && argc >= 3 && args[0] >= PV_TAG && pv_k(args[0]) == VK_OBJ &&
                    args[2] >= PV_TAG && pv_k(args[2]) == VK_OBJ && ctx->a_value >= 0 && ctx->p_object >= 0) {
                    /* Object.defineProperty(target, key, desc) fast path for new data or accessor property on OC_PLAIN */
                    int32_t tid = pv_r(args[0]);
                    int32_t did = pv_r(args[2]);
                    const GsObj *to = &ctx->objs[tid];
                    const GsObj *dobj = &ctx->objs[did];
                    int32_t key = -1;
                    int key_ok = 0;
                    uint64_t kpv = args[1];
                    if (kpv >= PV_TAG) {
                        int32_t kk = pv_k(kpv);
                        if (kk == VK_SYM) { key = -pv_r(kpv) - 1; key_ok = 1; }
                        else if (kk == VK_STR) {
                            int32_t ksid = pv_r(kpv);
                            if (ksid >= 0 && ksid < ctx->strs_cap && ctx->strs[ksid].atom >= 0) {
                                key = ctx->strs[ksid].atom;
                                key_ok = 1;
                            }
                        }
                    }
                    if (key_ok && to->cls == OC_PLAIN && to->seed_idx < 0 && to->extensible && to->shape == -1 &&
                        dobj->cls == OC_PLAIN && dobj->seed_idx < 0 && dobj->proto == ctx->p_object &&
                        !dobj->indexed && dobj->shape == -1 && dobj->count <= 8) {
                        int pclean = (ctx->obj_proto_desc_clean_ver == ctx->proto_ver);
                        if (!pclean) {
                            const GsObj *po = &ctx->objs[ctx->p_object];
                            if (po->seed_idx < 0 && po->proto < 0 &&
                                jit_own_prop_fast(ctx, (int32_t)ctx->p_object, (int32_t)ctx->a_value) == -1 &&
                                jit_own_prop_fast(ctx, (int32_t)ctx->p_object, (int32_t)ctx->a_writable) == -1 &&
                                jit_own_prop_fast(ctx, (int32_t)ctx->p_object, (int32_t)ctx->a_enumerable) == -1 &&
                                jit_own_prop_fast(ctx, (int32_t)ctx->p_object, (int32_t)ctx->a_configurable) == -1 &&
                                jit_own_prop_fast(ctx, (int32_t)ctx->p_object, (int32_t)ctx->a_get) == -1 &&
                                jit_own_prop_fast(ctx, (int32_t)ctx->p_object, (int32_t)ctx->a_set) == -1) {
                                ctx->obj_proto_desc_clean_ver = ctx->proto_ver;
                                pclean = 1;
                            }
                        }
                        if (pclean && jit_own_prop_fast(ctx, tid, key) == -1) {
                            uint64_t val = PV_UNDEF;
                            int32_t getter = -1, setter = -1;
                            int has_data = 0, has_acc = 0;
                            uint8_t fl = 0;
                            int ok = 1;
                            int32_t dp = dobj->first;
                            while (dp >= 0) {
                                const GsProp *pr = &ctx->props[dp];
                                int32_t pk = pr->key;
                                if (pk == ctx->a_value || pk == ctx->a_writable ||
                                    pk == ctx->a_enumerable || pk == ctx->a_configurable ||
                                    pk == ctx->a_get || pk == ctx->a_set) {
                                    if ((pr->flags & PF_ACCESSOR) != 0) { ok = 0; break; }
                                    if (pk == ctx->a_value) { val = pr->v; has_data = 1; }
                                    else if (pk == ctx->a_writable) { if (jit_h_truthy(ctx, pr->v)) fl |= PF_WRITE; has_data = 1; }
                                    else if (pk == ctx->a_enumerable) { if (jit_h_truthy(ctx, pr->v)) fl |= PF_ENUM; }
                                    else if (pk == ctx->a_configurable) { if (jit_h_truthy(ctx, pr->v)) fl |= PF_CONF; }
                                    else if (pk == ctx->a_get) {
                                        has_acc = 1;
                                        if (pr->v != PV_UNDEF) {
                                            if (pr->v >= PV_TAG && pv_k(pr->v) == VK_OBJ) {
                                                int32_t gid = pv_r(pr->v);
                                                int8_t gc = ctx->objs[gid].cls;
                                                if (gc == OC_FUNC || gc == OC_NATIVE || gc == OC_BOUND) getter = gid;
                                                else { ok = 0; break; }
                                            } else { ok = 0; break; }
                                        }
                                    } else if (pk == ctx->a_set) {
                                        has_acc = 1;
                                        if (pr->v != PV_UNDEF) {
                                            if (pr->v >= PV_TAG && pv_k(pr->v) == VK_OBJ) {
                                                int32_t sid = pv_r(pr->v);
                                                int8_t sc = ctx->objs[sid].cls;
                                                if (sc == OC_FUNC || sc == OC_NATIVE || sc == OC_BOUND) setter = sid;
                                                else { ok = 0; break; }
                                            } else { ok = 0; break; }
                                        }
                                    }
                                }
                                dp = pr->next;
                            }
                            if (ok && !(has_data && has_acc)) {
                                uint64_t prop_v = val;
                                if (has_acc) {
                                    int64_t alen = ctx->lens[24];
                                    if (alen >= ctx->accessors_len) {
                                        jit_refill(ctx, 10, 1);
                                        alen = ctx->lens[24];
                                    }
                                    int32_t aid = (int32_t)alen;
                                    ctx->lens[24] = alen + 1;
                                    ctx->accessors[aid].getter = getter;
                                    ctx->accessors[aid].setter = setter;
                                    prop_v = pv_tag(VK_UNDEF, aid);
                                    fl |= PF_ACCESSOR;
                                    to = &ctx->objs[tid];
                                }
                                if (!to->indexed && to->count < SMALL_PROPS) {
                                    jit_proto_touch(ctx, tid);
                                    jit_alloc_prop(ctx, tid, key, prop_v, fl);
                                } else {
                                    jit_yield(ctx, JIT_REQ_PMAP_ADD, tid, key, (int64_t)prop_v, fl, 0, 0, NULL, NULL);
                                }
                                return args[0];
                            }
                        }
                    }
                }
                break;
            }
            case 2: {
                if (nid == 201 && this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ && ctx->call_fwd_depth < 16) {
                    /* Function.prototype.call(thisArg, ...args) direct in-C dispatch */
                    int8_t tc = ctx->objs[pv_r(this_pv)].cls;
                    if (tc == OC_FUNC || tc == OC_NATIVE) {
                        uint64_t nt = argc > 0 ? args[0] : PV_UNDEF;
                        const uint64_t *na = argc > 1 ? args + 1 : NULL;
                        int64_t nac = argc > 1 ? argc - 1 : 0;
                        ctx->call_fwd_depth++;
                        uint64_t r = jit_h_call(ctx, NULL, this_pv, nt, na, nac, site_pc);
                        ctx->call_fwd_depth--;
                        return r;
                    }
                } else if (nid == 203 && this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ && argc <= 16 && ctx->a_name >= 0) {
                    /* Function.prototype.bind(thisArg, ...args) fast path for OC_FUNC (unmat or mat), OC_BOUND, OC_NATIVE */
                    int32_t tid = pv_r(this_pv);
                    const GsObj *to = &ctx->objs[tid];
                    if (to->seed_idx < 0 && to->proto == ctx->p_function &&
                        (to->cls == OC_FUNC || to->cls == OC_BOUND || to->cls == OC_NATIVE)) {
                        int bind_ok = 0;
                        double blen = 0.0;
                        int32_t tnm = -1;
                        if (to->cls == OC_FUNC && (to->pv & 0x80000000ULL) == 0 && (int32_t)(to->pv >> 32) == 0 &&
                            (to->count == 0 || (jit_own_prop_fast(ctx, tid, (int32_t)ctx->a_length) == -1 &&
                                                jit_own_prop_fast(ctx, tid, (int32_t)ctx->a_name) == -1)) &&
                            to->a >= 0 && to->a < ctx->tmpls_len) {
                            const GsTmpl *tm = &ctx->tmpls[to->a];
                            blen = (double)tm->nparams - (double)((argc > 1) ? (argc - 1) : 0);
                            tnm = tm->name;
                            bind_ok = 1;
                        } else if (to->cls == OC_BOUND || to->cls == OC_NATIVE ||
                                   (to->cls == OC_FUNC && (to->pv & 0x80000000ULL) != 0)) {
                            int32_t lp = jit_own_prop_fast(ctx, tid, (int32_t)ctx->a_length);
                            int32_t np = jit_own_prop_fast(ctx, tid, (int32_t)ctx->a_name);
                            if (lp >= 0 && np >= 0 &&
                                (ctx->props[lp].flags & PF_ACCESSOR) == 0 && ctx->props[lp].v < PV_TAG &&
                                (ctx->props[np].flags & PF_ACCESSOR) == 0 &&
                                ctx->props[np].v >= PV_TAG && pv_k(ctx->props[np].v) == VK_STR) {
                                double raw_l = pv_f64(ctx->props[lp].v);
                                if (isfinite(raw_l)) {
                                    blen = raw_l - (double)((argc > 1) ? (argc - 1) : 0);
                                    tnm = pv_r(ctx->props[np].v);
                                    bind_ok = 1;
                                }
                            }
                        }
                        if (bind_ok) {
                            int32_t t_proto = to->proto;
                            int8_t t_ctor = to->ctor;
                            if (blen < 0.0) blen = 0.0;
                            int64_t nm_len = (tnm >= 0) ? ctx->strs[tnm].len : 0;
                            int64_t tot_nm = 6 + nm_len;
                            int32_t nels = (argc > 0) ? (int32_t)argc : 1;
                            jit_str_room(ctx);
                            if (ctx->lens[6] + tot_nm > ctx->units_cap) jit_refill(ctx, 6, tot_nm);
                            int64_t ustart = ctx->lens[6];
                            ctx->lens[6] = ustart + tot_nm;
                            uint16_t *udst = ctx->units + ustart;
                            udst[0] = 'b'; udst[1] = 'o'; udst[2] = 'u'; udst[3] = 'n'; udst[4] = 'd'; udst[5] = ' ';
                            if (nm_len > 0) memcpy(udst + 6, ctx->units + ctx->strs[tnm].start, (size_t)nm_len * 2u);
                            int32_t nsid = jit_take_str(ctx);
                            GsStr *ns = &ctx->strs[nsid];
                            ns->start = ustart; ns->len = tot_nm; jit_init_str(ctx, ns);
                            int32_t bid = jit_alloc_obj(ctx, t_proto, OC_BOUND);
                            if (ctx->lens[2] + nels > ctx->els_cap) jit_refill(ctx, 2, nels);
                            int64_t estart = ctx->lens[2];
                            ctx->lens[2] = estart + nels;
                            ctx->els[estart] = (argc > 0) ? args[0] : PV_UNDEF;
                            for (int32_t i = 1; i < nels; i++) ctx->els[estart + i] = args[i];
                            if (ctx->lens[1] + 2 > ctx->props_cap) jit_refill(ctx, 1, 2);
                            int32_t p0 = (int32_t)ctx->lens[1];
                            ctx->lens[1] = p0 + 2;
                            ctx->props[p0].key = (int32_t)ctx->a_length;
                            ctx->props[p0].v = pv_from_f64(blen);
                            ctx->props[p0].flags = PF_CONF;
                            ctx->props[p0].next = p0 + 1;
                            ctx->props[p0 + 1].key = (int32_t)ctx->a_name;
                            ctx->props[p0 + 1].v = pv_tag(VK_STR, nsid);
                            ctx->props[p0 + 1].flags = PF_CONF;
                            ctx->props[p0 + 1].next = -1;
                            GsObj *bo = &ctx->objs[bid];
                            bo->a = tid;
                            bo->callable = 1;
                            bo->ctor = t_ctor;
                            bo->pv = pv_tag(1, 0);
                            bo->el_start = (uint32_t)estart;
                            bo->el_len = (uint32_t)nels;
                            bo->el_cap = (uint32_t)nels;
                            bo->first = p0;
                            bo->last = p0 + 1;
                            bo->count = 2;
                            return pv_tag(VK_OBJ, bid);
                        }
                    }
                }
                break;
            }
            case 3: {
                switch (nid) {
                case 301: { /* Array.isArray(x) */
                    uint64_t x = argc > 0 ? args[0] : PV_UNDEF;
                    if (x < PV_TAG || pv_k(x) != VK_OBJ) return PV_FALSE;
                    int8_t xc = ctx->objs[pv_r(x)].cls;
                    if (xc == OC_ARRAY) return PV_TRUE;
                    if (xc != OC_PROXY) return PV_FALSE;
                    break;
                }
                case 302: { /* Array.from({length: N}, mapFn) */
                    int handled = 0;
                    uint64_t r = jit_h_array_from_fast(ctx, this_pv, args, argc, &handled);
                    if (handled) return r;
                    break;
                }
                case 310: { /* Array.prototype.push */
                    if (argc == 1 && this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ) {
                        int32_t ao = pv_r(this_pv);
                        GsObj *a = &ctx->objs[ao];
                        if (a->cls == OC_ARRAY && a->el_len <= a->el_cap && a->extensible &&
                            a->count == 0 && a->seed_idx < 0 && pv_k(a->pv) != VK_BOOL && pv_r(a->pv) == 0 &&
                            a->proto == ctx->p_array && (ctx->meta_flags & 4)) {
                            if (jit_h_array_push_elem(ctx, this_pv, args[0]) == JIT_EXC) return JIT_EXC;
                            return pv_from_f64((double)ctx->objs[ao].el_len);
                        }
                    }
                    break;
                }
                case 311: { /* Array.prototype.pop */
                    if (argc == 0 && this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ) {
                        int32_t ao = pv_r(this_pv);
                        GsObj *a = &ctx->objs[ao];
                        if (a->cls == OC_ARRAY && a->el_len <= a->el_cap &&
                            a->count == 0 && a->seed_idx < 0 && pv_k(a->pv) != VK_BOOL && pv_r(a->pv) == 0 &&
                            a->proto == ctx->p_array && (ctx->meta_flags & 4)) {
                            if (a->el_len == 0) return PV_UNDEF;
                            uint32_t idx = a->el_len - 1;
                            uint64_t ev = ctx->els[a->el_start + idx];
                            if (ev != PV_HOLE) {
                                ctx->els[a->el_start + idx] = PV_HOLE;
                                a->el_len = idx;
                                return ev;
                            }
                        }
                    }
                    break;
                }
                case 317: { /* Array.prototype.join(sep) fast path for dense plain arrays of strings/nullish/bools */
                    if (this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ) {
                        int32_t ao = pv_r(this_pv);
                        const GsObj *a = &ctx->objs[ao];
                        if (a->cls == OC_ARRAY && a->el_len <= a->el_cap && a->count == 0 && a->seed_idx < 0 &&
                            a->pv == PV_UNDEF && a->proto == ctx->p_array && (ctx->meta_flags & 4)) {
                            int sep_is_comma = (argc == 0 || args[0] == PV_UNDEF);
                            int32_t sep_sid = -1;
                            int64_t sep_len = 1;
                            if (!sep_is_comma) {
                                if (args[0] >= PV_TAG && pv_k(args[0]) == VK_STR) {
                                    sep_sid = pv_r(args[0]);
                                    sep_len = ctx->strs[sep_sid].len;
                                } else {
                                    break;
                                }
                            }
                            uint32_t n = a->el_len;
                            if (n == 0) return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                            const uint64_t *els = ctx->els + a->el_start;
                            if (n == 1) {
                                uint64_t e0 = els[0];
                                if (e0 == PV_UNDEF || e0 == PV_NULL || e0 == PV_HOLE) return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                                if (e0 >= PV_TAG && pv_k(e0) == VK_STR) return e0;
                            }
                            int64_t total = (int64_t)(n - 1u) * sep_len;
                            int ok = (total <= 65536);
                            for (uint32_t i = 0; i < n && ok; i++) {
                                uint64_t e = els[i];
                                if (e == PV_UNDEF || e == PV_NULL || e == PV_HOLE) continue;
                                if (e >= PV_TAG) {
                                    int32_t ek = pv_k(e);
                                    if (ek == VK_STR) total += ctx->strs[pv_r(e)].len;
                                    else if (ek == VK_BOOL) total += pv_r(e) ? 4 : 5;
                                    else ok = 0;
                                } else {
                                    ok = 0;
                                }
                                if (total > 65536) ok = 0;
                            }
                            if (ok) {
                                if (total == 0) return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                                jit_str_room(ctx);
                                if (ctx->lens[6] + total > ctx->units_cap) jit_refill(ctx, 6, total);
                                int64_t ustart = ctx->lens[6];
                                ctx->lens[6] = ustart + total;
                                uint16_t *dst = ctx->units + ustart;
                                const uint64_t *els2 = ctx->els + ctx->objs[ao].el_start;
                                const GsStr *strs = ctx->strs;
                                const uint16_t *units = ctx->units;
                                const uint16_t *sep_ptr = sep_is_comma ? NULL : (units + strs[sep_sid].start);
                                static const uint16_t k_true[4] = {'t','r','u','e'};
                                static const uint16_t k_false[5] = {'f','a','l','s','e'};
                                int64_t pos = 0;
                                for (uint32_t i = 0; i < n; i++) {
                                    if (i > 0 && sep_len > 0) {
                                        if (sep_is_comma) { dst[pos++] = ','; }
                                        else if (sep_len == 1) { dst[pos++] = sep_ptr[0]; }
                                        else { memcpy(dst + pos, sep_ptr, (size_t)sep_len * 2u); pos += sep_len; }
                                    }
                                    uint64_t e = els2[i];
                                    if (e == PV_UNDEF || e == PV_NULL || e == PV_HOLE) continue;
                                    int32_t ek = pv_k(e);
                                    if (ek == VK_STR) {
                                        const GsStr *es = &strs[pv_r(e)];
                                        if (es->len > 0) {
                                            memcpy(dst + pos, units + es->start, (size_t)es->len * 2u);
                                            pos += es->len;
                                        }
                                    } else {
                                        if (pv_r(e)) { memcpy(dst + pos, k_true, 8); pos += 4; }
                                        else { memcpy(dst + pos, k_false, 10); pos += 5; }
                                    }
                                }
                                int32_t sid = jit_take_str(ctx);
                                GsStr *ns = &ctx->strs[sid];
                                ns->start = ustart; ns->len = total; jit_init_str(ctx, ns);
                                return pv_tag(VK_STR, sid);
                            }
                        }
                    }
                    break;
                }
                case 326: case 327: case 328: case 329: case 331: case 332: case 333: {
                    int handled = 0;
                    uint64_t r = jit_h_array_hof(ctx, nid, this_pv, args, argc, &handled);
                    if (handled) return r;
                    break;
                }
                case 336: { /* Array.prototype.fill(v) fast path for materialized dense OC_ARRAY */
                    if (argc == 1 && this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ) {
                        int32_t ao = pv_r(this_pv);
                        GsObj *a = &ctx->objs[ao];
                        if (a->cls == OC_ARRAY && a->el_len <= a->el_cap && a->count == 0 && a->seed_idx < 0 &&
                            a->extensible && a->pv == PV_UNDEF && a->proto == ctx->p_array && (ctx->meta_flags & 4)) {
                            uint64_t fv = args[0];
                            uint64_t *dst = ctx->els + a->el_start;
                            uint32_t n = a->el_len;
                            for (uint32_t i = 0; i < n; i++) dst[i] = fv;
                            return this_pv;
                        }
                    }
                    break;
                }
                case 366: case 367: case 369: {
                    int handled = 0;
                    uint64_t r = jit_h_typed_hof(ctx, nid, this_pv, args, argc, &handled);
                    if (handled) return r;
                    break;
                }
                default: break;
                }
                break;
            }
            case 4: {
                if (nid == 400) { /* String(v) non-constructor fast path */
                    if (argc == 0) return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                    uint64_t a0 = args[0];
                    if (a0 >= PV_TAG && pv_k(a0) == VK_STR) return a0;
                    if (a0 < PV_TAG) {
                        double dv = pv_f64(a0);
                        int32_t iv = (int32_t)dv;
                        if ((double)iv == dv && iv >= 0) {
                            uint32_t slot = (0x9E3779B9u ^ ((uint32_t)iv * 40503u)) & 1023u;
                            if (ctx->str_num_gen && ctx->str_num_cache[slot].base_sid == -2 &&
                                ctx->str_num_cache[slot].num == iv && ctx->str_num_cache[slot].res_sid >= 0) {
                                return pv_tag(VK_STR, ctx->str_num_cache[slot].res_sid);
                            }
                            uint64_t res = jit_yield(ctx, JIT_REQ_TO_STR, (int64_t)a0, 0, 0, 0, 0, 0, NULL, NULL);
                            if (res != JIT_EXC && res >= PV_TAG && pv_k(res) == VK_STR) {
                                if (!ctx->str_num_gen) {
                                    for (int k = 0; k < 1024; k++) ctx->str_num_cache[k].base_sid = -1;
                                    ctx->str_num_gen = 1;
                                }
                                ctx->str_num_cache[slot].base_sid = -2;
                                ctx->str_num_cache[slot].num = iv;
                                ctx->str_num_cache[slot].res_sid = pv_r(res);
                            }
                            return res;
                        }
                        return jit_yield(ctx, JIT_REQ_TO_STR, (int64_t)a0, 0, 0, 0, 0, 0, NULL, NULL);
                    }
                } else if (this_pv >= PV_TAG && pv_k(this_pv) == VK_STR) {
                    /* String.prototype fast intrinsics (charAt, charCodeAt, indexOf, lastIndexOf, includes, startsWith, endsWith, slice, substring, toLowerCase, toUpperCase, split, toWellFormed) */
                    int32_t tsid = pv_r(this_pv);
                    switch (nid) {
                    case 410: { /* charAt */
                        int64_t idx = 0;
                        if (argc >= 1 && args[0] != PV_UNDEF) {
                            if (args[0] >= PV_TAG) goto slow_native;
                            double d = pv_f64(args[0]);
                            if (d != d || d == 0.0) idx = 0;
                            else if (!isfinite(d)) return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                            else idx = (int64_t)trunc(d);
                        }
                        int64_t tlen = ctx->strs[tsid].len;
                        if (idx < 0 || idx >= tlen) return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                        return pv_tag(VK_STR, jit_char(ctx, ctx->strs[tsid].start + idx));
                    }
                    case 411: { /* charCodeAt */
                        int64_t idx = 0;
                        if (argc >= 1 && args[0] != PV_UNDEF) {
                            if (args[0] >= PV_TAG) goto slow_native;
                            double d = pv_f64(args[0]);
                            if (d != d || d == 0.0) idx = 0;
                            else if (!isfinite(d)) return PV_NAN;
                            else idx = (int64_t)trunc(d);
                        }
                        const GsStr *ts = &ctx->strs[tsid];
                        if (idx < 0 || idx >= ts->len) return PV_NAN;
                        return pv_from_f64((double)ctx->units[ts->start + idx]);
                    }
                    case 413: case 415: { /* indexOf (413) / includes (415) with string search arg */
                        if (argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_STR) {
                            const GsStr *ts = &ctx->strs[tsid];
                            const GsStr *ss = &ctx->strs[pv_r(args[0])];
                            int64_t tlen = ts->len, slen = ss->len;
                            int64_t from = 0;
                            if (argc >= 2 && args[1] != PV_UNDEF) {
                                if (args[1] >= PV_TAG) goto slow_native;
                                double d = pv_f64(args[1]);
                                if (d != d || d <= 0.0) from = 0;
                                else if (d >= (double)tlen) from = tlen;
                                else from = (int64_t)trunc(d);
                            }
                            if (slen == 0) return (nid == 415) ? PV_TRUE : pv_from_f64((double)from);
                            if (from + slen > tlen) return (nid == 415) ? PV_FALSE : pv_from_f64(-1.0);
                            const uint16_t *hay = ctx->units + ts->start;
                            const uint16_t *ndl = ctx->units + ss->start;
                            uint16_t n0 = ndl[0];
                            int64_t lim = tlen - slen;
                            if (slen == 1) {
                                for (int64_t i = from; i <= lim; i++) {
                                    if (hay[i] == n0) return (nid == 415) ? PV_TRUE : pv_from_f64((double)i);
                                }
                            } else {
                                size_t tail_bytes = (size_t)(slen - 1) * 2u;
                                for (int64_t i = from; i <= lim; i++) {
                                    if (hay[i] == n0 && memcmp(hay + i + 1, ndl + 1, tail_bytes) == 0) {
                                        return (nid == 415) ? PV_TRUE : pv_from_f64((double)i);
                                    }
                                }
                            }
                            return (nid == 415) ? PV_FALSE : pv_from_f64(-1.0);
                        }
                        break;
                    }
                    case 414: { /* lastIndexOf (414) with string search arg */
                        if (argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_STR) {
                            const GsStr *ts = &ctx->strs[tsid];
                            const GsStr *ss = &ctx->strs[pv_r(args[0])];
                            int64_t tlen = ts->len, slen = ss->len;
                            int64_t from = tlen;
                            if (argc >= 2 && args[1] != PV_UNDEF) {
                                if (args[1] >= PV_TAG) goto slow_native;
                                double d = pv_f64(args[1]);
                                if (d != d) from = tlen;
                                else if (d <= 0.0) from = 0;
                                else if (d >= (double)tlen) from = tlen;
                                else from = (int64_t)trunc(d);
                            }
                            int64_t start = tlen - slen;
                            if (from < start) start = from;
                            if (start < 0) return pv_from_f64(-1.0);
                            if (slen == 0) return pv_from_f64((double)start);
                            const uint16_t *hay = ctx->units + ts->start;
                            const uint16_t *ndl = ctx->units + ss->start;
                            uint16_t n0 = ndl[0];
                            size_t tail_bytes = (size_t)(slen - 1) * 2u;
                            for (int64_t i = start; i >= 0; i--) {
                                if (hay[i] == n0 && (slen == 1 || memcmp(hay + i + 1, ndl + 1, tail_bytes) == 0)) {
                                    return pv_from_f64((double)i);
                                }
                            }
                            return pv_from_f64(-1.0);
                        }
                        break;
                    }
                    case 416: case 417: { /* startsWith (416) / endsWith (417) with string search arg */
                        if (argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_STR) {
                            const GsStr *ts = &ctx->strs[tsid];
                            const GsStr *ss = &ctx->strs[pv_r(args[0])];
                            int64_t tlen = ts->len, slen = ss->len;
                            int64_t pos = (nid == 416) ? 0 : tlen;
                            if (argc >= 2 && args[1] != PV_UNDEF) {
                                if (args[1] >= PV_TAG) goto slow_native;
                                double d = pv_f64(args[1]);
                                if (d != d) pos = 0;
                                else if (d <= 0.0) pos = 0;
                                else if (d >= (double)tlen) pos = tlen;
                                else pos = (int64_t)trunc(d);
                            }
                            int64_t start = (nid == 416) ? pos : (pos - slen);
                            if (start < 0 || start + slen > tlen) return PV_FALSE;
                            if (slen == 0) return PV_TRUE;
                            return memcmp(ctx->units + ts->start + start, ctx->units + ss->start, (size_t)slen * 2u) == 0
                                   ? PV_TRUE : PV_FALSE;
                        }
                        break;
                    }
                    case 418: { /* String.prototype.slice(start, end) */
                        int64_t tlen = ctx->strs[tsid].len;
                        int64_t s0 = 0, s1 = tlen;
                        if (argc >= 1 && args[0] != PV_UNDEF) {
                            if (args[0] >= PV_TAG) goto slow_native;
                            double d = pv_f64(args[0]);
                            if (d != d) s0 = 0;
                            else if (d <= -(double)tlen) s0 = 0;
                            else if (d >= (double)tlen) s0 = tlen;
                            else { int64_t iv = (int64_t)trunc(d); s0 = iv < 0 ? tlen + iv : iv; }
                        }
                        if (argc >= 2 && args[1] != PV_UNDEF) {
                            if (args[1] >= PV_TAG) goto slow_native;
                            double d = pv_f64(args[1]);
                            if (d != d) s1 = 0;
                            else if (d <= -(double)tlen) s1 = 0;
                            else if (d >= (double)tlen) s1 = tlen;
                            else { int64_t iv = (int64_t)trunc(d); s1 = iv < 0 ? tlen + iv : iv; }
                        }
                        if (s0 < 0) s0 = 0;
                        if (s1 > tlen) s1 = tlen;
                        if (s1 <= s0) {
                            return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                        }
                        if (s0 == 0 && s1 == tlen) return this_pv;
                        if (s1 - s0 == 1) return pv_tag(VK_STR, jit_char(ctx, ctx->strs[tsid].start + s0));
                        jit_str_room(ctx);
                        int32_t sid = jit_take_str(ctx);
                        GsStr *ns = &ctx->strs[sid];
                        ns->start = ctx->strs[tsid].start + s0;
                        ns->len = s1 - s0; jit_init_str(ctx, ns);
                        return pv_tag(VK_STR, sid);
                    }
                    case 419: { /* String.prototype.substring(start, end) */
                        int64_t tlen = ctx->strs[tsid].len;
                        int64_t s0 = 0, s1 = tlen;
                        if (argc >= 1 && args[0] != PV_UNDEF) {
                            if (args[0] >= PV_TAG) goto slow_native;
                            double d = pv_f64(args[0]);
                            if (d != d || d <= 0.0) s0 = 0;
                            else if (d >= (double)tlen) s0 = tlen;
                            else s0 = (int64_t)trunc(d);
                        }
                        if (argc >= 2 && args[1] != PV_UNDEF) {
                            if (args[1] >= PV_TAG) goto slow_native;
                            double d = pv_f64(args[1]);
                            if (d != d || d <= 0.0) s1 = 0;
                            else if (d >= (double)tlen) s1 = tlen;
                            else s1 = (int64_t)trunc(d);
                        }
                        if (s0 > s1) { int64_t tmp = s0; s0 = s1; s1 = tmp; }
                        if (s1 <= s0) return pv_tag(VK_STR, (int32_t)ctx->a_empty);
                        if (s0 == 0 && s1 == tlen) return this_pv;
                        if (s1 - s0 == 1) return pv_tag(VK_STR, jit_char(ctx, ctx->strs[tsid].start + s0));
                        jit_str_room(ctx);
                        int32_t sid = jit_take_str(ctx);
                        GsStr *ns = &ctx->strs[sid];
                        ns->start = ctx->strs[tsid].start + s0;
                        ns->len = s1 - s0; jit_init_str(ctx, ns);
                        return pv_tag(VK_STR, sid);
                    }
                    case 421: case 422: { /* String.prototype.toLowerCase / toUpperCase ASCII fast path */
                        if (argc == 0) {
                            int64_t tstart = ctx->strs[tsid].start;
                            int64_t tlen = ctx->strs[tsid].len;
                            const uint16_t *u = ctx->units + tstart;
                            uint16_t lo_c = (nid == 421) ? 'A' : 'a';
                            uint16_t hi_c = (nid == 421) ? 'Z' : 'z';
                            int has_chg = 0, ascii = 1;
                            for (int64_t i = 0; i < tlen; i++) {
                                uint16_t c = u[i];
                                if (c >= 128) { ascii = 0; break; }
                                if (c >= lo_c && c <= hi_c) has_chg = 1;
                            }
                            if (ascii) {
                                if (!has_chg) return this_pv;
                                jit_str_room(ctx);
                                if (ctx->lens[6] + tlen > ctx->units_cap) jit_refill(ctx, 6, tlen);
                                int64_t ustart = ctx->lens[6];
                                ctx->lens[6] = ustart + tlen;
                                const uint16_t *src = ctx->units + ctx->strs[tsid].start;
                                uint16_t *dst = ctx->units + ustart;
                                if (nid == 421) {
                                    for (int64_t i = 0; i < tlen; i++) {
                                        uint16_t c = src[i];
                                        dst[i] = (c >= 'A' && c <= 'Z') ? (uint16_t)(c + 32) : c;
                                    }
                                } else {
                                    for (int64_t i = 0; i < tlen; i++) {
                                        uint16_t c = src[i];
                                        dst[i] = (c >= 'a' && c <= 'z') ? (uint16_t)(c - 32) : c;
                                    }
                                }
                                int32_t sid = jit_take_str(ctx);
                                GsStr *ns = &ctx->strs[sid];
                                ns->start = ustart; ns->len = tlen; jit_init_str(ctx, ns);
                                return pv_tag(VK_STR, sid);
                            }
                        }
                        break;
                    }
                    case 426: { /* String.prototype.split(strSep) zero-copy unit slice fast path */
                        if (argc >= 1 && args[0] >= PV_TAG && pv_k(args[0]) == VK_STR &&
                            (argc == 1 || args[1] == PV_UNDEF) && (ctx->meta_flags & 2) == 0) {
                            int32_t sepsid = pv_r(args[0]);
                            int64_t tstart = ctx->strs[tsid].start;
                            int64_t tlen = ctx->strs[tsid].len;
                            int64_t sstart = ctx->strs[sepsid].start;
                            int64_t slen = ctx->strs[sepsid].len;
                            if (slen >= 1) {
                                if (tlen == 0) {
                                    int32_t aid = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
                                    if (ctx->lens[2] + 1 > ctx->els_cap) jit_refill(ctx, 2, 1);
                                    int64_t est = ctx->lens[2];
                                    ctx->lens[2] = est + 1;
                                    ctx->els[est] = pv_tag(VK_STR, (int32_t)ctx->a_empty);
                                    GsObj *ao = &ctx->objs[aid];
                                    ao->el_start = (uint32_t)est; ao->el_len = 1; ao->el_cap = 1;
                                    return pv_tag(VK_OBJ, aid);
                                }
                                int64_t cuts[256];
                                int64_t ncuts = 0;
                                int overflow = 0;
                                const uint16_t *u = ctx->units + tstart;
                                if (slen == 1) {
                                    uint16_t ch = ctx->units[sstart];
                                    for (int64_t i = 0; i < tlen; i++) {
                                        if (u[i] == ch) {
                                            if (ncuts >= 256) { overflow = 1; break; }
                                            cuts[ncuts++] = i;
                                        }
                                    }
                                } else if (slen <= tlen) {
                                    const uint16_t *su = ctx->units + sstart;
                                    uint16_t c0 = su[0];
                                    int64_t lim = tlen - slen;
                                    for (int64_t i = 0; i <= lim; ) {
                                        if (u[i] == c0 && memcmp(u + i + 1, su + 1, (size_t)(slen - 1) * 2u) == 0) {
                                            if (ncuts >= 256) { overflow = 1; break; }
                                            cuts[ncuts++] = i;
                                            i += slen;
                                        } else {
                                            i++;
                                        }
                                    }
                                }
                                if (!overflow) {
                                    int64_t nparts = ncuts + 1;
                                    int32_t aid = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
                                    if (ctx->lens[2] + nparts > ctx->els_cap) jit_refill(ctx, 2, nparts);
                                    if (ctx->lens[5] + nparts > ctx->strs_cap + ctx->free_strs) jit_refill(ctx, 5, nparts);
                                    int64_t est = ctx->lens[2];
                                    ctx->lens[2] = est + nparts;
                                    int64_t prev = 0;
                                    for (int64_t k = 0; k < nparts; k++) {
                                        int64_t endp = (k < ncuts) ? cuts[k] : tlen;
                                        int64_t plen = endp - prev;
                                        if (plen == 0) {
                                            ctx->els[est + k] = pv_tag(VK_STR, (int32_t)ctx->a_empty);
                                        } else if (prev == 0 && plen == tlen) {
                                            ctx->els[est + k] = this_pv;
                                        } else {
                                            int32_t nsid;
                                            if (plen == 1) nsid = jit_char(ctx, tstart + prev);
                                            else {
                                                nsid = jit_take_str(ctx);
                                                GsStr *ns = &ctx->strs[nsid];
                                                ns->start = tstart + prev; ns->len = plen;
                                                jit_init_str(ctx, ns);
                                            }
                                            ctx->els[est + k] = pv_tag(VK_STR, nsid);
                                        }
                                        prev = endp + slen;
                                    }
                                    GsObj *ao = &ctx->objs[aid];
                                    ao->el_start = (uint32_t)est; ao->el_len = (uint32_t)nparts; ao->el_cap = (uint32_t)nparts;
                                    return pv_tag(VK_OBJ, aid);
                                }
                            }
                        }
                        break;
                    }
                    case 445: { /* String.prototype.toWellFormed() zero-alloc fast path */
                        int64_t tstart = ctx->strs[tsid].start;
                        int64_t tlen = ctx->strs[tsid].len;
                        const uint16_t *u = ctx->units + tstart;
                        int lone = 0;
                        for (int64_t i = 0; i < tlen; i++) {
                            uint16_t c = u[i];
                            if (c >= 0xD800 && c < 0xE000) {
                                if (c < 0xDC00 && i + 1 < tlen && u[i + 1] >= 0xDC00 && u[i + 1] < 0xE000) {
                                    i++;
                                } else {
                                    lone = 1;
                                    break;
                                }
                            }
                        }
                        if (!lone) return this_pv;
                        break;
                    }
                    default: break;
                    }
                }
                break;
            }
            case 5: {
                if (nid == 510 && this_pv < PV_TAG) {
                    /* Number.prototype.toString(radix 2..36) integer fast path */
                    int radix = 0;
                    if (argc == 0 || args[0] == PV_UNDEF) {
                        radix = 10;
                    } else if (args[0] < PV_TAG) {
                        double rd = pv_f64(args[0]);
                        int ri = (int)rd;
                        if (isfinite(rd) && (double)ri == rd && ri >= 2 && ri <= 36) radix = ri;
                    }
                    if (radix != 0) {
                        double d = pv_f64(this_pv);
                        int64_t iv = (int64_t)d;
                        if (isfinite(d) && (double)iv == d && iv >= -2147483648LL && iv <= 2147483647LL) {
                            static const char digits[37] = "0123456789abcdefghijklmnopqrstuvwxyz";
                            uint16_t tmp[40]; int n = 0;
                            uint64_t v = (iv < 0) ? (uint64_t)(-iv) : (uint64_t)iv;
                            if (v == 0) tmp[n++] = '0';
                            else while (v > 0) { tmp[n++] = (uint16_t)digits[v % (uint64_t)radix]; v /= (uint64_t)radix; }
                            if (iv < 0) tmp[n++] = '-';
                            jit_str_room(ctx);
                            if (ctx->lens[6] + n > ctx->units_cap) jit_refill(ctx, 6, n);
                            int64_t ustart = ctx->lens[6];
                            ctx->lens[6] = ustart + n;
                            uint16_t *dst = ctx->units + ustart;
                            for (int i = 0; i < n; i++) dst[i] = tmp[n - 1 - i];
                            int32_t sid = jit_take_str(ctx);
                            GsStr *ns = &ctx->strs[sid];
                            ns->start = ustart; ns->len = n; jit_init_str(ctx, ns);
                            return pv_tag(VK_STR, sid);
                        }
                    }
                } else if (nid == 520) { /* Boolean(x) */
                    return (argc >= 1 && jit_h_truthy(ctx, args[0])) ? PV_TRUE : PV_FALSE;
                }
                break;
            }
            case 6: {
                if (nid == 651) { /* JSON.stringify fast dense int32 array */
                    int handled = 0;
                    uint64_t r = jit_h_json_stringify_fast(ctx, args, argc, &handled);
                    if (handled) return r;
                } else if (nid == 634) { /* Math.clz32 */
                    if (argc == 0) return pv_from_f64(32.0);
                    if (args[0] < PV_TAG) {
                        uint32_t u = jit_to_uint32_slow(pv_f64(args[0]));
                        return pv_from_f64(u == 0 ? 32.0 : (double)__builtin_clz(u));
                    }
                } else if (nid >= 600 && nid <= 633 && argc >= 1 && args[0] < PV_TAG) {
                    /* Math.* fast intrinsics */
                    double x = pv_f64(args[0]);
                    if (nid == 600) return pv_from_f64(fabs(x));
                    if (nid == 601) return pv_from_f64(floor(x));
                    if (nid == 602) return pv_from_f64(ceil(x));
                    if (nid == 604) return pv_from_f64(trunc(x));
                    if (nid == 606) return pv_from_f64(sqrt(x));
                    if (nid == 603) { /* Math.round: JS rounds -0.5 -> -0.0, +0.5 -> +1.0 */
                        if (!isfinite(x) || x == 0.0) return pv_from_f64(x);
                        if (x >= -0.5 && x < 0.0) return pv_from_f64(-0.0);
                        return pv_from_f64(floor(x + 0.5));
                    }
                    if (argc == 2 && args[1] < PV_TAG) {
                        double y = pv_f64(args[1]);
                        if (nid == 628) { /* Math.min */
                            if (x != x || y != y) return PV_NAN;
                            if (x == 0.0 && y == 0.0) return (signbit(x) || signbit(y)) ? pv_from_f64(-0.0) : pv_from_f64(0.0);
                            return pv_from_f64(x < y ? x : y);
                        }
                        if (nid == 629) { /* Math.max */
                            if (x != x || y != y) return PV_NAN;
                            if (x == 0.0 && y == 0.0) return (!signbit(x) || !signbit(y)) ? pv_from_f64(0.0) : pv_from_f64(-0.0);
                            return pv_from_f64(x > y ? x : y);
                        }
                        if (nid == 633) { /* Math.imul */
                            uint32_t a = jit_to_uint32_slow(x), b = jit_to_uint32_slow(y);
                            return pv_from_f64((double)(int32_t)(a * b));
                        }
                    }
                }
                break;
            }
            case 8: {
                if (nid == 801) { /* Map.prototype.get */
                    uint64_t r = jit_h_map_get(ctx, this_pv, argc > 0 ? args[0] : PV_UNDEF);
                    if (r != JIT_EXC) return r;
                } else if (nid == 802) { /* Map.prototype.set */
                    uint64_t r = jit_h_map_set(ctx, this_pv, argc > 0 ? args[0] : PV_UNDEF, argc > 1 ? args[1] : PV_UNDEF);
                    if (r != JIT_EXC) return r;
                    /* if this_pv wasn't OC_MAP, fall through to native_call to throw TypeError */
                    if (this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ && ctx->objs[pv_r(this_pv)].cls == OC_MAP) return JIT_EXC;
                } else if ((nid == 803 || nid == 822) && this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ) {
                    /* Map.prototype.has (803) / Set.prototype.has (822) */
                    int32_t co = pv_r(this_pv);
                    int8_t expect = (nid == 803) ? OC_MAP : OC_SET;
                    if (ctx->objs[co].cls == expect) {
                        int64_t tab = ctx->objs[co].a;
                        if (ctx->map_buckets_len == 0 || ctx->maptabs[tab].size == 0) return PV_FALSE;
                        uint64_t pk = argc > 0 ? args[0] : PV_UNDEF;
                        if (pk < PV_TAG && (pk << 1) == 0) pk = 0;
                        uint64_t h = jit_map_key_hash(ctx, pk) ^ ((uint64_t)tab * 0xC2B2AE3D27D4EB4FULL);
                        int32_t cur = ctx->map_buckets[h & (uint64_t)(ctx->map_buckets_len - 1)];
                        const GsMapEnt *ents = ctx->mapents;
                        while (cur >= 0) {
                            if (ents[cur].tab == (int32_t)tab && ents[cur].live && jit_same_value_zero(ctx, ents[cur].key, pk)) {
                                return PV_TRUE;
                            }
                            cur = ents[cur].chain;
                        }
                        return PV_FALSE;
                    }
                } else if (nid == 821 && this_pv >= PV_TAG && pv_k(this_pv) == VK_OBJ) {
                    /* Set.prototype.add (821) */
                    int32_t so = pv_r(this_pv);
                    if (ctx->objs[so].cls == OC_SET && ctx->map_buckets_len > 0) {
                        int64_t tab = ctx->objs[so].a;
                        uint64_t pk = argc > 0 ? args[0] : PV_UNDEF;
                        if (pk < PV_TAG && (pk << 1) == 0) pk = 0;
                        uint64_t h = jit_map_key_hash(ctx, pk) ^ ((uint64_t)tab * 0xC2B2AE3D27D4EB4FULL);
                        uint64_t slot = h & (uint64_t)(ctx->map_buckets_len - 1);
                        int32_t cur = ctx->map_buckets[slot];
                        GsMapEnt *ents = ctx->mapents;
                        while (cur >= 0) {
                            if (ents[cur].tab == (int32_t)tab && ents[cur].live && jit_same_value_zero(ctx, ents[cur].key, pk)) {
                                return this_pv;
                            }
                            cur = ents[cur].chain;
                        }
                        if (ctx->lens[11] < ctx->map_buckets_len && (ctx->meta_flags & 128) != 0) {
                            if (ctx->lens[10] >= ctx->mapents_len) jit_refill(ctx, 7, 1);
                            int32_t id = (int32_t)ctx->lens[10];
                            ctx->lens[10] = id + 1;
                            ctx->lens[11] += 1;
                            int32_t chain = ctx->map_buckets[slot];
                            ctx->map_buckets[slot] = id;
                            GsMapEnt *me = &ctx->mapents[id];
                            me->key = pk; me->v = pk; me->tab = (int32_t)tab;
                            me->next = -1; me->chain = chain; me->live = 1;
                            GsMapTab *mt = &ctx->maptabs[tab];
                            int32_t last = mt->last;
                            if (last >= 0) ctx->mapents[last].next = id;
                            if (mt->first < 0) mt->first = id;
                            mt->last = id; mt->size += 1;
                            return this_pv;
                        }
                    }
                }
                break;
            }
            default: break;
            }
        slow_native:;
            JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
            for (int64_t i = 0; i < argc && i < 64; i++) f->args_out[i] = args[i];
            return jit_yield(ctx, JIT_REQ_NATIVE_CALL, fobj, (int64_t)this_pv, argc, 0, 0, 0, NULL, NULL);
        } else if (fo->cls == OC_BOUND && ctx->call_fwd_depth < 16 && fo->el_len <= fo->el_cap && fo->el_len >= 1) {
            int32_t target = (int32_t)fo->a;
            uint32_t n_bound = fo->el_len - 1u;
            if ((int64_t)n_bound + argc <= 64) {
                uint64_t bthis = ctx->els[fo->el_start];
                uint64_t fwd[64];
                if (n_bound > 0) memcpy(fwd, ctx->els + fo->el_start + 1u, (size_t)n_bound * 8u);
                if (argc > 0) memcpy(fwd + n_bound, args, (size_t)argc * 8u);
                ctx->call_fwd_depth++;
                uint64_t r = jit_h_call(ctx, NULL, pv_tag(VK_OBJ, target), bthis, fwd, (int64_t)n_bound + argc, site_pc);
                ctx->call_fwd_depth--;
                return r;
            }
        }
    }
    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
    for (int64_t i = 0; i < argc && i < 64; i++) f->args_out[i] = args[i];
    return jit_yield(ctx, JIT_REQ_CALL, (int64_t)callee_pv, (int64_t)this_pv, argc, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_new(JitCtx *ctx, uint64_t callee_pv, const uint64_t *args, int64_t argc, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (callee_pv >= PV_TAG && pv_k(callee_pv) == VK_OBJ && argc <= 64) {
        int32_t fobj = pv_r(callee_pv);
        const GsObj *fo = &ctx->objs[fobj];
        if (fo->cls == OC_FUNC && fo->ctor != 0 && fo->seed_idx < 0 && fo->count > 0 && fn_world(fo->pv) == ctx->world) {
            int64_t tmpl = fo->a;
            const GsTmpl *tm = &ctx->tmpls[tmpl];
            uint16_t tf = tm->flags;
            if ((tf & (TF_ARROW | TF_ASYNC | TF_GEN | TF_DERIVED | TF_METHOD | TF_HAS_FIELDS | TF_GETTER | TF_SETTER)) == 0) {
                int32_t pp = jit_own_prop_fast(ctx, fobj, ctx->a_prototype);
                if (pp >= 0 && (ctx->props[pp].flags & (PF_ACCESSOR | PF_DELETED)) == 0) {
                    JitFunc *jf = jit_ensure_func(ctx, tmpl);
                    if (jf && jf->status == 0) {
                        jf->hits++;
                        if (jit_should_compile(ctx, tmpl, jf)) {
                            jit_compile_template(ctx, tmpl);
                        }
                    }
                    if (jf && jf->status == 1 && jf->entry && !jf->uses_newtarget) {
                        uint64_t pv = ctx->props[pp].v;
                        int32_t proto = (pv >= PV_TAG && pv_k(pv) == VK_OBJ) ? pv_r(pv) : (int32_t)ctx->p_object;
                        if (jf->ctor_n > 0) {
                            int cn = jf->ctor_n;
                            int proto_clear = (proto < 0) || (jf->ctor_ok_proto == proto && jf->ctor_ok_pver == ctx->proto_ver);
                            if (!proto_clear) {
                                proto_clear = 1;
                                for (int i = 0; i < cn; i++) {
                                    int32_t k = jf->ctor_keys[i];
                                    int32_t ppr = jit_proto_cache_lookup(ctx, proto, k);
                                    if (ppr < -1) {
                                        ppr = jit_proto_walk_c(ctx, proto, k, NULL);
                                        if (ppr >= -1) jit_proto_cache_put(ctx, proto, k, ppr);
                                    }
                                    if (ppr < -1) {
                                        int64_t pprop = -2, holder = -1;
                                        uint64_t yr = jit_yield(ctx, JIT_REQ_PROTO_PROP, proto, k, 0, 0, 0, 0, &pprop, &holder);
                                        if (yr == JIT_EXC) return JIT_EXC;
                                        if (pprop >= -1) {
                                            ppr = (int32_t)pprop;
                                            jit_proto_cache_put(ctx, proto, k, ppr);
                                        }
                                    }
                                    if (ppr != -1) { proto_clear = 0; break; }
                                }
                                if (proto_clear) {
                                    jf->ctor_ok_proto = proto;
                                    jf->ctor_ok_pver = ctx->proto_ver;
                                }
                            }
                            if (proto_clear) {
                                int32_t inst = jit_alloc_obj(ctx, proto, OC_PLAIN);
                                if (ctx->lens[1] + cn > ctx->props_cap) jit_refill(ctx, 1, cn);
                                int32_t p0 = (int32_t)ctx->lens[1];
                                ctx->lens[1] = p0 + cn;
                                GsProp *props = ctx->props + p0;
                                for (int i = 0; i < cn; i++) {
                                    int8_t src = jf->ctor_src[i];
                                    uint64_t v = (src < 0) ? jf->ctor_vals[i] : (src < argc ? args[src] : PV_UNDEF);
                                    props[i].key = jf->ctor_keys[i];
                                    props[i].flags = PF_DEFAULT;
                                    props[i].next = (i + 1 < cn) ? (p0 + i + 1) : -1;
                                    props[i].v = v;
                                }
                                GsObj *io = &ctx->objs[inst];
                                io->first = p0;
                                io->last = p0 + cn - 1;
                                io->count = cn;
                                return pv_tag(VK_OBJ, inst);
                            }
                        }
                        int32_t inst = jit_alloc_obj(ctx, proto, OC_PLAIN);
                        uint64_t inst_pv = pv_tag(VK_OBJ, inst);
                        uint64_t padded[3] = {
                            argc > 0 ? args[0] : PV_UNDEF,
                            argc > 1 ? args[1] : PV_UNDEF,
                            argc > 2 ? args[2] : PV_UNDEF
                        };
                        const uint64_t *ap = (argc <= 3) ? padded : args;
                        uint64_t res = es_jit_call_entry(ctx, jf->entry, fobj, inst_pv, ap, argc);
                        if (res == JIT_EXC) return JIT_EXC;
                        if (res >= PV_TAG && pv_k(res) == VK_OBJ) return res;
                        return inst_pv;
                    }
                }
            }
        }
    }
    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
    for (int64_t i = 0; i < argc && i < 64; i++) f->args_out[i] = args[i];
    return jit_yield(ctx, JIT_REQ_NEW, (int64_t)callee_pv, argc, 0, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_add_slow(JitCtx *ctx, uint64_t a, uint64_t b, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    /* Browser-safe GC-cleared cache for repeated (str + non-negative int32) and (str + str) concats */
    if (ctx->gc_floor != 0 && a >= PV_TAG && pv_k(a) == VK_STR) {
        int32_t sa_id = pv_r(a);
        if (b < PV_TAG) {
            double db = pv_f64(b);
            int32_t iv = (int32_t)db;
            if ((double)iv == db && iv >= 0) {
                uint32_t slot = (((uint32_t)sa_id * 2654435761u) ^ ((uint32_t)iv * 40503u)) & 1023u;
                if (ctx->str_num_gen && ctx->str_num_cache[slot].base_sid == sa_id &&
                    ctx->str_num_cache[slot].num == iv && ctx->str_num_cache[slot].res_sid >= 0) {
                    return pv_tag(VK_STR, ctx->str_num_cache[slot].res_sid);
                }
                uint64_t res = jit_yield(ctx, JIT_REQ_ADD, (int64_t)a, (int64_t)b, 0, 0, 0, 0, NULL, NULL);
                if (res != JIT_EXC && res >= PV_TAG && pv_k(res) == VK_STR) {
                    if (!ctx->str_num_gen) {
                        for (int k = 0; k < 1024; k++) ctx->str_num_cache[k].base_sid = -1;
                        ctx->str_num_gen = 1;
                    }
                    ctx->str_num_cache[slot].base_sid = sa_id;
                    ctx->str_num_cache[slot].num = iv;
                    ctx->str_num_cache[slot].res_sid = pv_r(res);
                }
                return res;
            }
        } else if (pv_k(b) == VK_STR) {
            int32_t sb_id = pv_r(b);
            if (ctx->strs[sa_id].len == 0) return b;
            if (ctx->strs[sb_id].len == 0) return a;
            int32_t neg_b = -sb_id - 1;
            uint32_t slot = (((uint32_t)sa_id * 2654435761u) ^ ((uint32_t)sb_id * 2246822519u)) & 1023u;
            if (ctx->str_num_gen && ctx->str_num_cache[slot].base_sid == sa_id &&
                ctx->str_num_cache[slot].num == neg_b && ctx->str_num_cache[slot].res_sid >= 0) {
                return pv_tag(VK_STR, ctx->str_num_cache[slot].res_sid);
            }
            uint64_t res = jit_yield(ctx, JIT_REQ_ADD, (int64_t)a, (int64_t)b, 0, 0, 0, 0, NULL, NULL);
            if (res != JIT_EXC && res >= PV_TAG && pv_k(res) == VK_STR) {
                if (!ctx->str_num_gen) {
                    for (int k = 0; k < 1024; k++) ctx->str_num_cache[k].base_sid = -1;
                    ctx->str_num_gen = 1;
                }
                ctx->str_num_cache[slot].base_sid = sa_id;
                ctx->str_num_cache[slot].num = neg_b;
                ctx->str_num_cache[slot].res_sid = pv_r(res);
            }
            return res;
        }
    }
    /* Fast direct string concat (str+int32, int32+str, str+str):
     * standalone allows <= 4096; browser allows < 512 (engine) / <= 128 (host)
     * matching js_text() unmanaged threshold so GC text accounting stays exact. */
    {
        int64_t str_lim = (ctx->gc_floor == 0) ? 4096 : ((ctx->meta_flags & 16) ? 128 : 511);
        int32_t ka = pv_k(a), kb = pv_k(b);
        if (ka == VK_STR && kb == VK_STR) {
            int32_t sa_id = pv_r(a), sb_id = pv_r(b);
            int64_t la = ctx->strs[sa_id].len, lb = ctx->strs[sb_id].len;
            if (la == 0) return b;
            if (lb == 0) return a;
            int64_t tot = la + lb;
            if (tot <= str_lim) {
                jit_str_room(ctx);
                if (ctx->lens[6] + tot > ctx->units_cap) jit_refill(ctx, 6, tot);
                int64_t ustart = ctx->lens[6];
                ctx->lens[6] = ustart + tot;
                memcpy(ctx->units + ustart, ctx->units + ctx->strs[sa_id].start, (size_t)la * 2u);
                memcpy(ctx->units + ustart + la, ctx->units + ctx->strs[sb_id].start, (size_t)lb * 2u);
                int32_t sid = jit_take_str(ctx);
                GsStr *ns = &ctx->strs[sid];
                ns->start = ustart; ns->len = tot; jit_init_str(ctx, ns);
                return pv_tag(VK_STR, sid);
            }
        } else if ((ka == VK_STR && kb == VK_NUM) || (ka == VK_NUM && kb == VK_STR)) {
            double d = pv_f64(ka == VK_NUM ? a : b);
            int32_t iv = (int32_t)d;
            if ((double)iv == d && !(iv == 0 && signbit(d))) {
                char buf[16];
                int nlen = 0;
                if (iv == 0) { buf[0] = '0'; nlen = 1; }
                else {
                    uint32_t u = (iv < 0) ? (uint32_t)(-(int64_t)iv) : (uint32_t)iv;
                    char rev[16];
                    int r = 0;
                    while (u > 0) { rev[r++] = (char)('0' + (u % 10u)); u /= 10u; }
                    if (iv < 0) buf[nlen++] = '-';
                    while (r > 0) buf[nlen++] = rev[--r];
                }
                int32_t s_id = pv_r(ka == VK_STR ? a : b);
                int64_t slen = ctx->strs[s_id].len;
                int64_t tot = slen + nlen;
                if (tot <= str_lim) {
                    jit_str_room(ctx);
                    if (ctx->lens[6] + tot > ctx->units_cap) jit_refill(ctx, 6, tot);
                    int64_t ustart = ctx->lens[6];
                    ctx->lens[6] = ustart + tot;
                    uint16_t *dst = ctx->units + ustart;
                    if (ka == VK_STR) {
                        memcpy(dst, ctx->units + ctx->strs[s_id].start, (size_t)slen * 2u);
                        for (int i = 0; i < nlen; i++) dst[slen + i] = (uint16_t)(uint8_t)buf[i];
                    } else {
                        for (int i = 0; i < nlen; i++) dst[i] = (uint16_t)(uint8_t)buf[i];
                        memcpy(dst + nlen, ctx->units + ctx->strs[s_id].start, (size_t)slen * 2u);
                    }
                    int32_t sid = jit_take_str(ctx);
                    GsStr *ns = &ctx->strs[sid];
                    ns->start = ustart; ns->len = tot; jit_init_str(ctx, ns);
                    return pv_tag(VK_STR, sid);
                }
            }
        }
    }
    return jit_yield(ctx, JIT_REQ_ADD, (int64_t)a, (int64_t)b, 0, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_arith_slow(JitCtx *ctx, int64_t op, uint64_t a, uint64_t b, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    return jit_yield(ctx, JIT_REQ_ARITH, op, (int64_t)a, (int64_t)b, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_mod_f64(double a, double b) {
    return pv_from_f64(fmod(a, b));
}

static uint64_t jit_h_exp_f64(double a, double b) {
    if (b != b) return PV_NAN;
    if (b == 0.0) return pv_from_f64(1.0);
    if (fabs(a) == 1.0 && isinf(b)) return PV_NAN;
    return pv_from_f64(pow(a, b));
}

static uint64_t jit_h_cmp_slow(JitCtx *ctx, int64_t op, uint64_t a, uint64_t b, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (a >= PV_TAG && b >= PV_TAG && pv_k(a) == VK_STR && pv_k(b) == VK_STR) {
        int64_t c = jit_str_cmp_c(ctx, pv_r(a), pv_r(b));
        int res = 0;
        if (op == OP_LT) res = c < 0;
        else if (op == OP_GT) res = c > 0;
        else if (op == OP_LE) res = c <= 0;
        else if (op == OP_GE) res = c >= 0;
        return res ? PV_TRUE : PV_FALSE;
    }
    return jit_yield(ctx, JIT_REQ_CMP, op, (int64_t)a, (int64_t)b, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_loose_eq(JitCtx *ctx, uint64_t a, uint64_t b, int32_t negate, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    uint64_t r;
    if (a < PV_TAG && b < PV_TAG) {
        r = (pv_f64(a) == pv_f64(b)) ? PV_TRUE : PV_FALSE;
    } else if (a >= PV_TAG && b >= PV_TAG && pv_k(a) == pv_k(b)) {
        r = jit_h_seq(ctx, a, b) ? PV_TRUE : PV_FALSE;
    } else if ((a == PV_UNDEF || a == PV_NULL) && (b == PV_UNDEF || b == PV_NULL)) {
        r = PV_TRUE;
    } else if (a == PV_UNDEF || a == PV_NULL || b == PV_UNDEF || b == PV_NULL) {
        r = PV_FALSE;
    } else {
        r = jit_yield(ctx, JIT_REQ_LOOSE_EQ, (int64_t)a, (int64_t)b, 0, 0, 0, 0, NULL, NULL);
        if (r == JIT_EXC) return JIT_EXC;
    }
    if (negate) r ^= 1ULL;
    return r;
}

static uint64_t jit_h_lt_len_slow(JitCtx *ctx, uint64_t u1, uint64_t u2, int32_t site_pc) {
    /* Returns 1 if u1 < u2.length (do NOT jump), 0 if !(u1 < u2.length) (jump), JIT_EXC on throw */
    ctx->cur_pc = site_pc;
    if (u1 < PV_TAG && u2 >= PV_TAG) {
        int32_t k = pv_k(u2);
        if (k == VK_STR) {
            return (pv_f64(u1) < (double)ctx->strs[pv_r(u2)].len) ? 1ULL : 0ULL;
        }
        if (k == VK_OBJ) {
            int32_t oid = pv_r(u2);
            const GsObj *o = &ctx->objs[oid];
            int8_t cls = o->cls;
            if ((cls == OC_ARGUMENTS && o->d != 1 && o->seed_idx < 0) || (cls == OC_PLAIN && o->seed_idx < 0 && o->count > 0)) {
                int32_t p = o->first;
                if (p < 0 || ctx->props[p].key != ctx->a_length) {
                    p = jit_own_prop_fast(ctx, oid, (int32_t)ctx->a_length);
                }
                if (p >= 0) {
                    GsProp pr = ctx->props[p];
                    if ((pr.flags & (PF_ACCESSOR | PF_DELETED)) == 0 && pr.v < PV_TAG) {
                        return (pv_f64(u1) < pv_f64(pr.v)) ? 1ULL : 0ULL;
                    }
                }
            }
            int32_t items = jit_scan_items(ctx, oid);
            if (items >= 0) return (pv_f64(u1) < (double)ctx->objs[items].el_len) ? 1ULL : 0ULL;
            if (cls == OC_HOST) {
                int64_t tlen = jit_typed_plain_len(ctx, oid);
                if (tlen >= 0) return (pv_f64(u1) < (double)tlen) ? 1ULL : 0ULL;
            }
        }
    }
    uint64_t len_pv = jit_yield(ctx, JIT_REQ_GET_PROP, (int64_t)u2, ctx->a_length, site_pc, 0, 0, 0, NULL, NULL);
    if (len_pv == JIT_EXC) return JIT_EXC;
    if (u1 < PV_TAG && len_pv < PV_TAG) return (pv_f64(u1) < pv_f64(len_pv)) ? 1ULL : 0ULL;
    uint64_t r = jit_h_cmp_slow(ctx, OP_LT, u1, len_pv, site_pc);
    if (r == JIT_EXC) return JIT_EXC;
    return (r == PV_TRUE) ? 1ULL : 0ULL;
}

static uint64_t jit_h_concat(JitCtx *ctx, const uint64_t *vals, int64_t count, int32_t site_pc) {
    if (count > 0 && count <= 64) {
        int64_t str_lim = (ctx->gc_floor == 0) ? 4096 : ((ctx->meta_flags & 16) ? 128 : 511);
        int64_t tot = 0;
        int ok = 1;
        int32_t single_idx = -1;
        int non_empty = 0;
        char nbuf[64][16];
        int nlen[64];
        for (int64_t i = 0; i < count; i++) {
            uint64_t v = vals[i];
            if (v >= PV_TAG && pv_k(v) == VK_STR) {
                int64_t l = ctx->strs[pv_r(v)].len;
                nlen[i] = -1;
                tot += l;
                if (l > 0) { non_empty++; single_idx = (int32_t)i; }
            } else if (v < PV_TAG) {
                double d = pv_f64(v);
                int32_t iv = (int32_t)d;
                if ((double)iv == d && !(iv == 0 && signbit(d))) {
                    int nl = 0;
                    if (iv == 0) { nbuf[i][0] = '0'; nl = 1; }
                    else {
                        uint32_t u = (iv < 0) ? (uint32_t)(-(int64_t)iv) : (uint32_t)iv;
                        char rev[16]; int r = 0;
                        while (u > 0) { rev[r++] = (char)('0' + (u % 10u)); u /= 10u; }
                        if (iv < 0) nbuf[i][nl++] = '-';
                        while (r > 0) nbuf[i][nl++] = rev[--r];
                    }
                    nlen[i] = nl;
                    tot += nl;
                    non_empty++;
                    single_idx = -2;
                } else { ok = 0; break; }
            } else { ok = 0; break; }
            if (tot > str_lim) { ok = 0; break; }
        }
        if (ok) {
            if (tot == 0) return pv_tag(VK_STR, ctx->a_empty);
            if (non_empty == 1 && single_idx >= 0) return vals[single_idx];
            jit_str_room(ctx);
            if (ctx->lens[6] + tot > ctx->units_cap) jit_refill(ctx, 6, tot);
            int64_t ustart = ctx->lens[6];
            ctx->lens[6] = ustart + tot;
            uint16_t *dst = ctx->units + ustart;
            int64_t off = 0;
            for (int64_t i = 0; i < count; i++) {
                if (nlen[i] < 0) {
                    int32_t sid = pv_r(vals[i]);
                    int64_t l = ctx->strs[sid].len;
                    if (l > 0) {
                        memcpy(dst + off, ctx->units + ctx->strs[sid].start, (size_t)l * 2u);
                        off += l;
                    }
                } else {
                    int nl = nlen[i];
                    for (int j = 0; j < nl; j++) dst[off + j] = (uint16_t)(uint8_t)nbuf[i][j];
                    off += nl;
                }
            }
            int32_t sid = jit_take_str(ctx);
            GsStr *ns = &ctx->strs[sid];
            ns->start = ustart; ns->len = tot; jit_init_str(ctx, ns);
            return pv_tag(VK_STR, sid);
        }
    }
    ctx->cur_pc = site_pc;
    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
    for (int64_t i = 0; i < count && i < 64; i++) f->args_out[i] = vals[i];
    return jit_yield(ctx, JIT_REQ_CONCAT, count, 0, 0, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_get_iter(JitCtx *ctx, uint64_t iterable_pv, uint64_t *out_nx, int32_t site_pc) {
    if ((ctx->meta_flags & 256) != 0 && ctx->p_array_iter >= 0 && ctx->native_iter_next >= 0 &&
        iterable_pv >= PV_TAG && pv_k(iterable_pv) == VK_OBJ) {
        int32_t ao = pv_r(iterable_pv);
        const GsObj *a = &ctx->objs[ao];
        if (a->cls == OC_ARRAY && a->count == 0 && a->seed_idx < 0 && a->proto == ctx->p_array) {
            int32_t it_id = jit_alloc_obj(ctx, (int32_t)ctx->p_array_iter, OC_ITER);
            GsObj *it = &ctx->objs[it_id];
            it->a = ITK_ARRAY_VALUES;
            it->b = ao;
            it->c = 0;
            *out_nx = pv_tag(VK_OBJ, (int32_t)ctx->native_iter_next);
            return pv_tag(VK_OBJ, it_id);
        }
    }
    ctx->cur_pc = site_pc;
    int64_t nx = (int64_t)PV_UNDEF;
    uint64_t it = jit_yield(ctx, JIT_REQ_GET_ITER, (int64_t)iterable_pv, 0, 0, 0, 0, 0, &nx, NULL);
    *out_nx = (uint64_t)nx;
    return it;
}

static uint64_t jit_h_regex(JitCtx *ctx, int32_t src, int32_t flags, int32_t site_pc) {
    if (ctx->a_last_index >= 0) {
        if (!ctx->regex_cache_ready) {
            for (int i = 0; i < 256; i++) ctx->regex_cache[i].proto = -1;
            ctx->regex_cache_ready = 1;
        }
        uint32_t slot = (((uint32_t)src * 2654435761u) ^ ((uint32_t)flags * 40503u)) & 255u;
        if (ctx->regex_cache[slot].proto >= 0 &&
            ctx->regex_cache[slot].src == src &&
            ctx->regex_cache[slot].flags == flags &&
            ctx->regex_cache[slot].world == ctx->world) {
            int32_t proto = ctx->regex_cache[slot].proto;
            int32_t sa = ctx->regex_cache[slot].sa;
            int32_t bits = ctx->regex_cache[slot].bits;
            int32_t prog = ctx->regex_cache[slot].prog;
            int32_t o = jit_alloc_obj(ctx, proto, OC_REGEXP);
            if (ctx->lens[1] >= ctx->props_cap) jit_refill(ctx, 1, 1);
            int32_t p = (int32_t)ctx->lens[1];
            ctx->lens[1] = p + 1;
            ctx->props[p].key = (int32_t)ctx->a_last_index;
            ctx->props[p].v = pv_from_f64(0.0);
            ctx->props[p].flags = PF_WRITE;
            ctx->props[p].next = -1;
            GsObj *ob = &ctx->objs[o];
            ob->a = sa; ob->b = bits; ob->c = prog;
            ob->first = p; ob->last = p; ob->count = 1;
            return pv_tag(VK_OBJ, o);
        }
        ctx->cur_pc = site_pc;
        uint64_t r = jit_yield(ctx, JIT_REQ_REGEX, src, flags, 0, 0, 0, 0, NULL, NULL);
        if (r != JIT_EXC && r >= PV_TAG && pv_k(r) == VK_OBJ) {
            const GsObj *ob = &ctx->objs[pv_r(r)];
            if (ob->cls == OC_REGEXP && ob->proto >= 0 && ob->c >= 0) {
                ctx->regex_cache[slot].src = src;
                ctx->regex_cache[slot].flags = flags;
                ctx->regex_cache[slot].world = ctx->world;
                ctx->regex_cache[slot].sa = (int32_t)ob->a;
                ctx->regex_cache[slot].bits = (int32_t)ob->b;
                ctx->regex_cache[slot].prog = (int32_t)ob->c;
                ctx->regex_cache[slot].proto = ob->proto;
            }
        }
        return r;
    }
    ctx->cur_pc = site_pc;
    return jit_yield(ctx, JIT_REQ_REGEX, src, flags, 0, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_iter_step(JitCtx *ctx, uint64_t it_pv, uint64_t nx_pv, int64_t *out_done, int32_t site_pc) {
    /* Fast dense array iterator! */
    if (nx_pv >= PV_TAG && pv_k(nx_pv) == VK_OBJ && pv_r(nx_pv) == (int32_t)ctx->native_iter_next &&
        it_pv >= PV_TAG && pv_k(it_pv) == VK_OBJ) {
        GsObj *it = &ctx->objs[pv_r(it_pv)];
        if (it->cls == OC_ITER && it->a == ITK_ARRAY_VALUES) {
            const GsObj *arr = &ctx->objs[it->b];
            if (arr->cls == OC_ARRAY) {
                int64_t idx = it->c;
                if (idx >= (int64_t)arr->el_len) {
                    it->a = ITK_DONE;
                    *out_done = 1;
                    return PV_UNDEF;
                }
                if (arr->el_len <= arr->el_cap) {
                    uint64_t eu = ctx->els[arr->el_start + idx];
                    if (eu != PV_HOLE) {
                        it->c = idx + 1;
                        *out_done = 0;
                        return eu;
                    }
                }
            }
        }
    }
    ctx->cur_pc = site_pc;
    int64_t done = 0;
    uint64_t v = jit_yield(ctx, JIT_REQ_ITER_STEP, (int64_t)it_pv, (int64_t)nx_pv, 0, 0, 0, 0, &done, NULL);
    *out_done = done;
    return v;
}

static uint64_t jit_h_yield_simple(JitCtx *ctx, int64_t req, int64_t a1, int64_t a2, int64_t a3, int64_t a4, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    return jit_yield(ctx, req, a1, a2, a3, a4, 0, 0, NULL, NULL);
}

static uint64_t jit_h_yield_6(JitCtx *ctx, int64_t req, int64_t a1, int64_t a2, int64_t a3, int64_t a4, int64_t a5, int64_t a6, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    return jit_yield(ctx, req, a1, a2, a3, a4, a5, a6, NULL, NULL);
}

static uint64_t jit_h_make_args(JitCtx *ctx, int32_t fobj, const uint64_t *args, int64_t argc) {
    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
    for (int64_t i = 0; i < argc && i < 64; i++) f->args_out[i] = args[i];
    return jit_yield(ctx, JIT_REQ_MAKE_ARGS, fobj, argc, 0, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_rest_args(JitCtx *ctx, int64_t start_i, const uint64_t *args, int64_t argc) {
    int64_t n = (argc > start_i) ? (argc - start_i) : 0;
    if (n <= 64 && ctx->p_array >= 0) {
        int32_t arr_id = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
        if (n > 0) {
            if (ctx->lens[2] + n > ctx->els_cap) jit_refill(ctx, 2, n);
            int64_t st = ctx->lens[2];
            ctx->lens[2] = st + n;
            memcpy(ctx->els + st, args + start_i, (size_t)n * 8u);
            ctx->objs[arr_id].el_start = (uint32_t)st;
            ctx->objs[arr_id].el_len = (uint32_t)n;
            ctx->objs[arr_id].el_cap = (uint32_t)n;
        }
        return pv_tag(VK_OBJ, arr_id);
    }
    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
    for (int64_t i = 0; i < argc && i < 64; i++) f->args_out[i] = args[i];
    return jit_yield(ctx, JIT_REQ_TYPE_OP, 3, start_i, argc, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_in(JitCtx *ctx, uint64_t key_pv, uint64_t obj_pv, int32_t site_pc) {
    if (obj_pv >= PV_TAG && pv_k(obj_pv) == VK_OBJ && key_pv >= PV_TAG) {
        int32_t kk = pv_k(key_pv);
        int32_t key = -1;
        if (kk == VK_STR) {
            int32_t sid = pv_r(key_pv);
            if (sid >= 0 && sid < ctx->strs_cap) key = ctx->strs[sid].atom;
        } else if (kk == VK_SYM) {
            key = -1 - pv_r(key_pv);
        }
        if (key != -1 || kk == VK_SYM) {
            int32_t oid = pv_r(obj_pv);
            for (int hops = 0; oid >= 0 && hops < 16; hops++) {
                const GsObj *o = &ctx->objs[oid];
                if (o->cls != OC_PLAIN || o->seed_idx >= 0 || o->indexed) goto slow;
                int32_t p = jit_own_prop_fast(ctx, oid, key);
                if (p == -2) goto slow;
                if (p >= 0) return PV_TRUE;
                oid = o->proto;
            }
            if (oid < 0) return PV_FALSE;
        }
    }
slow:
    ctx->cur_pc = site_pc;
    return jit_yield(ctx, JIT_REQ_IN, (int64_t)key_pv, (int64_t)obj_pv, 0, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_spread_obj(JitCtx *ctx, int32_t dst_id, uint64_t src_pv, int32_t site_pc) {
    if (src_pv == PV_NULL || src_pv == PV_UNDEF) return 0;
    if (src_pv >= PV_TAG && pv_k(src_pv) == VK_OBJ) {
        int32_t src_id = pv_r(src_pv);
        const GsObj *src = &ctx->objs[src_id];
        const GsObj *dst = &ctx->objs[dst_id];
        if (src->cls == OC_PLAIN && src->seed_idx < 0 && !src->indexed &&
            dst->cls == OC_PLAIN && dst->seed_idx < 0 && !dst->indexed && dst->shape == -1 &&
            dst->count + src->count < SMALL_PROPS) {
            int32_t keys[SMALL_PROPS];
            uint64_t vals[SMALL_PROPS];
            int n = 0;
            int32_t p = src->first;
            int ok = 1;
            while (p >= 0) {
                GsProp pr = ctx->props[p];
                if ((pr.flags & PF_DELETED) == 0 && (pr.flags & PF_ENUM) != 0) {
                    if ((pr.flags & PF_ACCESSOR) != 0 || n >= SMALL_PROPS) { ok = 0; break; }
                    keys[n] = pr.key;
                    vals[n] = pr.v;
                    n++;
                }
                p = pr.next;
            }
            if (ok) {
                uint64_t dst_pv = pv_tag(VK_OBJ, dst_id);
                for (int i = 0; i < n; i++) {
                    if (jit_h_define_field(ctx, dst_pv, keys[i], vals[i]) == JIT_EXC) return JIT_EXC;
                }
                return 0;
            }
        }
    }
    ctx->cur_pc = site_pc;
    return jit_yield(ctx, JIT_REQ_TYPE_OP, 5, dst_id, (int64_t)src_pv, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_call_spread(JitCtx *ctx, int64_t is_new, uint64_t fn_pv,
                                  uint64_t this_pv, int32_t arr_id, int32_t site_pc) {
    if (!is_new && arr_id >= 0) {
        const GsObj *a = &ctx->objs[arr_id];
        if (a->cls == OC_ARRAY && a->el_len <= 64 && a->el_len <= a->el_cap &&
            a->proto == ctx->p_array && (ctx->meta_flags & 4)) {
            uint32_t n = a->el_len;
            uint64_t tmp[64];
            const uint64_t *src = ctx->els + a->el_start;
            int ok = 1;
            for (uint32_t i = 0; i < n; i++) {
                if (src[i] == PV_HOLE) { ok = 0; break; }
                tmp[i] = src[i];
            }
            if (ok) return jit_h_call(ctx, NULL, fn_pv, this_pv, tmp, (int64_t)n, site_pc);
        }
    }
    ctx->cur_pc = site_pc;
    return jit_yield(ctx, JIT_REQ_TYPE_OP, 13, is_new, (int64_t)fn_pv, (int64_t)this_pv, arr_id, 0, NULL, NULL);
}

static uint64_t jit_h_copy_rest(JitCtx *ctx, uint64_t src_pv, const uint64_t *excl, int64_t n, int32_t site_pc) {
    if (src_pv == PV_NULL || src_pv == PV_UNDEF) {
        int32_t dst_id = jit_alloc_obj(ctx, (int32_t)ctx->p_object, OC_PLAIN);
        return pv_tag(VK_OBJ, dst_id);
    }
    if (src_pv >= PV_TAG && pv_k(src_pv) == VK_OBJ && n >= 0 && n <= 32) {
        int32_t src_id = pv_r(src_pv);
        const GsObj *src = &ctx->objs[src_id];
        if (src->cls == OC_PLAIN && src->seed_idx < 0 && !src->indexed && src->count < SMALL_PROPS) {
            int32_t ex_keys[32];
            int ok = 1;
            for (int64_t i = 0; i < n; i++) {
                uint64_t ek = excl[i];
                if (ek >= PV_TAG && pv_k(ek) == VK_STR) {
                    int32_t sid = pv_r(ek);
                    if (sid < 0 || sid >= ctx->strs_cap || ctx->strs[sid].atom < 0) { ok = 0; break; }
                    ex_keys[i] = ctx->strs[sid].atom;
                } else if (ek >= PV_TAG && pv_k(ek) == VK_SYM) {
                    ex_keys[i] = -1 - pv_r(ek);
                } else { ok = 0; break; }
            }
            if (ok) {
                int32_t keys[SMALL_PROPS];
                uint64_t vals[SMALL_PROPS];
                int nk = 0;
                int32_t p = src->first;
                while (p >= 0) {
                    GsProp pr = ctx->props[p];
                    if ((pr.flags & PF_DELETED) == 0 && (pr.flags & PF_ENUM) != 0) {
                        if ((pr.flags & PF_ACCESSOR) != 0) { ok = 0; break; }
                        int skip = 0;
                        for (int64_t i = 0; i < n; i++) {
                            if (ex_keys[i] == pr.key) { skip = 1; break; }
                        }
                        if (!skip) {
                            if (nk >= SMALL_PROPS) { ok = 0; break; }
                            keys[nk] = pr.key;
                            vals[nk] = pr.v;
                            nk++;
                        }
                    }
                    p = pr.next;
                }
                if (ok) {
                    int32_t dst_id = jit_alloc_obj(ctx, (int32_t)ctx->p_object, OC_PLAIN);
                    uint64_t dst_pv = pv_tag(VK_OBJ, dst_id);
                    for (int i = 0; i < nk; i++) {
                        if (jit_h_define_field(ctx, dst_pv, keys[i], vals[i]) == JIT_EXC) return JIT_EXC;
                    }
                    return dst_pv;
                }
            }
        }
    }
    ctx->cur_pc = site_pc;
    JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
    for (int64_t i = 0; i < n && i < 64; i++) f->args_out[i] = excl[i];
    return jit_yield(ctx, JIT_REQ_TYPE_OP, 18, (int64_t)src_pv, n, 0, 0, 0, NULL, NULL);
}

/* -------------------------------------------------------------------------
 * x86-64 / SSE2 / SSE4.1 Assembler (AsmBuf)
 * ------------------------------------------------------------------------- */
enum {
    RAX = 0, RCX = 1, RDX = 2, RBX = 3, RSP = 4, RBP = 5, RSI = 6, RDI = 7,
    R8 = 8, R9 = 9, R10 = 10, R11 = 11, R12 = 12, R13 = 13, R14 = 14, R15 = 15,
};
enum {
    XMM0 = 0, XMM1 = 1, XMM2 = 2, XMM3 = 3, XMM4 = 4, XMM5 = 5, XMM6 = 6, XMM7 = 7,
    XMM8 = 8, XMM9 = 9, XMM10 = 10, XMM11 = 11, XMM12 = 12, XMM13 = 13, XMM14 = 14, XMM15 = 15,
};
enum {
    CC_O = 0x0, CC_NO = 0x1, CC_B = 0x2, CC_AE = 0x3, CC_E = 0x4, CC_NE = 0x5,
    CC_BE = 0x6, CC_A = 0x7, CC_S = 0x8, CC_NS = 0x9, CC_P = 0xA, CC_NP = 0xB,
    CC_L = 0xC, CC_GE = 0xD, CC_LE = 0xE, CC_G = 0xF,
};

typedef struct {
    uint8_t *buf;
    size_t len, cap;
    int oom;
} AsmBuf;

static void ab_init(AsmBuf *a, size_t cap) {
    a->buf = (uint8_t *)malloc(cap);
    a->len = 0;
    a->cap = a->buf ? cap : 0;
    a->oom = a->buf ? 0 : 1;
}
static void ab_free(AsmBuf *a) { free(a->buf); a->buf = NULL; a->len = a->cap = 0; }
static void ab_grow(AsmBuf *a, size_t need) {
    if (a->oom) return;
    if (a->len + need <= a->cap) return;
    size_t ncap = a->cap ? a->cap * 2 : 4096;
    while (ncap < a->len + need) ncap *= 2;
    uint8_t *nb = (uint8_t *)realloc(a->buf, ncap);
    if (!nb) { a->oom = 1; return; }
    a->buf = nb;
    a->cap = ncap;
}
static inline void e8(AsmBuf *a, uint8_t b) { ab_grow(a, 1); if (!a->oom) a->buf[a->len++] = b; }
static inline void e16(AsmBuf *a, uint16_t v) { ab_grow(a, 2); if (!a->oom) { memcpy(a->buf + a->len, &v, 2); a->len += 2; } }
static inline void e32(AsmBuf *a, uint32_t v) { ab_grow(a, 4); if (!a->oom) { memcpy(a->buf + a->len, &v, 4); a->len += 4; } }
static inline void e64(AsmBuf *a, uint64_t v) { ab_grow(a, 8); if (!a->oom) { memcpy(a->buf + a->len, &v, 8); a->len += 8; } }

static inline void rex(AsmBuf *a, int w, int r, int x, int b) {
    uint8_t v = (uint8_t)(0x40 | (w ? 8 : 0) | ((r >> 3) << 2) | ((x >> 3) << 1) | (b >> 3));
    if (v != 0x40) e8(a, v);
}
static inline void rex_opt(AsmBuf *a, int w, int r, int b) { rex(a, w, r, 0, b); }

static void modrm_disp(AsmBuf *a, int reg, int base, int32_t disp) {
    int b3 = base & 7;
    int r3 = reg & 7;
    if (disp == 0 && b3 != 5) {
        e8(a, (uint8_t)((0 << 6) | (r3 << 3) | b3));
        if (b3 == 4) e8(a, 0x24);
    } else if (disp >= -128 && disp <= 127) {
        e8(a, (uint8_t)((1 << 6) | (r3 << 3) | b3));
        if (b3 == 4) e8(a, 0x24);
        e8(a, (uint8_t)(int8_t)disp);
    } else {
        e8(a, (uint8_t)((2 << 6) | (r3 << 3) | b3));
        if (b3 == 4) e8(a, 0x24);
        e32(a, (uint32_t)disp);
    }
}
static void modrm_sib(AsmBuf *a, int reg, int base, int idx, int scale_log2, int32_t disp) {
    int b3 = base & 7, i3 = idx & 7, r3 = reg & 7;
    uint8_t sib = (uint8_t)((scale_log2 << 6) | (i3 << 3) | b3);
    if (disp == 0 && b3 != 5) {
        e8(a, (uint8_t)((0 << 6) | (r3 << 3) | 4));
        e8(a, sib);
    } else if (disp >= -128 && disp <= 127) {
        e8(a, (uint8_t)((1 << 6) | (r3 << 3) | 4));
        e8(a, sib);
        e8(a, (uint8_t)(int8_t)disp);
    } else {
        e8(a, (uint8_t)((2 << 6) | (r3 << 3) | 4));
        e8(a, sib);
        e32(a, (uint32_t)disp);
    }
}
static inline void modrm_reg(AsmBuf *a, int reg, int rm) {
    e8(a, (uint8_t)(0xC0 | ((reg & 7) << 3) | (rm & 7)));
}

/* Basic GPR instructions */
static void x_push(AsmBuf *a, int r) { if (r >= 8) e8(a, 0x41); e8(a, (uint8_t)(0x50 | (r & 7))); }
static void x_pop(AsmBuf *a, int r)  { if (r >= 8) e8(a, 0x41); e8(a, (uint8_t)(0x58 | (r & 7))); }
static void x_ret(AsmBuf *a) { e8(a, 0xC3); }
static void x_mov_rr(AsmBuf *a, int dst, int src) {
    if (dst == src) return;
    rex_opt(a, 1, src, dst); e8(a, 0x89); modrm_reg(a, src, dst);
}
static void x_mov32_rr(AsmBuf *a, int dst, int src) {
    rex_opt(a, 0, src, dst); e8(a, 0x89); modrm_reg(a, src, dst);
}
static void x_mov_ri64(AsmBuf *a, int dst, uint64_t imm) {
    if (imm == 0) { rex_opt(a, 0, dst, dst); e8(a, 0x31); modrm_reg(a, dst, dst); return; }
    if (imm <= 0x7FFFFFFFULL) {
        if (dst >= 8) e8(a, 0x41);
        e8(a, (uint8_t)(0xB8 | (dst & 7))); e32(a, (uint32_t)imm);
        return;
    }
    if ((int64_t)imm >= -0x80000000LL && (int64_t)imm <= 0x7FFFFFFFLL) {
        rex_opt(a, 1, 0, dst); e8(a, 0xC7); modrm_reg(a, 0, dst); e32(a, (uint32_t)(int32_t)imm);
        return;
    }
    rex_opt(a, 1, 0, dst); e8(a, (uint8_t)(0xB8 | (dst & 7))); e64(a, imm);
}
static void x_mov_rm(AsmBuf *a, int dst, int base, int32_t disp) {
    rex_opt(a, 1, dst, base); e8(a, 0x8B); modrm_disp(a, dst, base, disp);
}
static void x_mov_mr(AsmBuf *a, int base, int32_t disp, int src) {
    rex_opt(a, 1, src, base); e8(a, 0x89); modrm_disp(a, src, base, disp);
}
static void x_mov32_rm(AsmBuf *a, int dst, int base, int32_t disp) {
    rex_opt(a, 0, dst, base); e8(a, 0x8B); modrm_disp(a, dst, base, disp);
}
static void x_movsxd_rm(AsmBuf *a, int dst, int base, int32_t disp) {
    rex_opt(a, 1, dst, base); e8(a, 0x63); modrm_disp(a, dst, base, disp);
}
static void x_movzx8_rm(AsmBuf *a, int dst, int base, int32_t disp) {
    rex_opt(a, 0, dst, base); e8(a, 0x0F); e8(a, 0xB6); modrm_disp(a, dst, base, disp);
}
static void x_movsx8_rm(AsmBuf *a, int dst, int base, int32_t disp) {
    rex_opt(a, 1, dst, base); e8(a, 0x0F); e8(a, 0xBE); modrm_disp(a, dst, base, disp);
}
static void x_mov_rm_sib(AsmBuf *a, int dst, int base, int idx, int scale_log2, int32_t disp) {
    rex(a, 1, dst, idx, base); e8(a, 0x8B); modrm_sib(a, dst, base, idx, scale_log2, disp);
}
static void x_mov_mr_sib(AsmBuf *a, int base, int idx, int scale_log2, int32_t disp, int src) {
    rex(a, 1, src, idx, base); e8(a, 0x89); modrm_sib(a, src, base, idx, scale_log2, disp);
}
static void x_mov32_rm_sib(AsmBuf *a, int dst, int base, int idx, int scale_log2, int32_t disp) {
    rex(a, 0, dst, idx, base); e8(a, 0x8B); modrm_sib(a, dst, base, idx, scale_log2, disp);
}
static void x_movsxd_rm_sib(AsmBuf *a, int dst, int base, int idx, int scale_log2, int32_t disp) {
    rex(a, 1, dst, idx, base); e8(a, 0x63); modrm_sib(a, dst, base, idx, scale_log2, disp);
}
static void x_movzx8_rm_sib(AsmBuf *a, int dst, int base, int idx, int scale_log2, int32_t disp) {
    rex(a, 0, dst, idx, base); e8(a, 0x0F); e8(a, 0xB6); modrm_sib(a, dst, base, idx, scale_log2, disp);
}
static void x_movsx8_rm_sib(AsmBuf *a, int dst, int base, int idx, int scale_log2, int32_t disp) {
    rex(a, 1, dst, idx, base); e8(a, 0x0F); e8(a, 0xBE); modrm_sib(a, dst, base, idx, scale_log2, disp);
}
static void x_mov32_mr(AsmBuf *a, int base, int32_t disp, int src) {
    rex_opt(a, 0, src, base); e8(a, 0x89); modrm_disp(a, src, base, disp);
}
static void x_mov32_mr_sib(AsmBuf *a, int base, int idx, int scale_log2, int32_t disp, int src) {
    rex(a, 0, src, idx, base); e8(a, 0x89); modrm_sib(a, src, base, idx, scale_log2, disp);
}
static void x_mov32_mi_sib(AsmBuf *a, int base, int idx, int scale_log2, int32_t disp, int32_t imm) {
    rex(a, 0, 0, idx, base); e8(a, 0xC7); modrm_sib(a, 0, base, idx, scale_log2, disp); e32(a, (uint32_t)imm);
}
static void x_mov8_mi_sib(AsmBuf *a, int base, int idx, int scale_log2, int32_t disp, uint8_t imm) {
    rex(a, 0, 0, idx, base); e8(a, 0xC6); modrm_sib(a, 0, base, idx, scale_log2, disp); e8(a, imm);
}
static void x_mov32_mi(AsmBuf *a, int base, int32_t disp, int32_t imm) {
    rex_opt(a, 0, 0, base); e8(a, 0xC7); modrm_disp(a, 0, base, disp); e32(a, (uint32_t)imm);
}
static void x_lea_rm(AsmBuf *a, int dst, int base, int32_t disp) {
    rex_opt(a, 1, dst, base); e8(a, 0x8D); modrm_disp(a, dst, base, disp);
}
static void x_lea_sib(AsmBuf *a, int dst, int base, int idx, int scale_log2, int32_t disp) {
    rex(a, 1, dst, idx, base); e8(a, 0x8D); modrm_sib(a, dst, base, idx, scale_log2, disp);
}
static void x_alu_ri32(AsmBuf *a, int op_ext, int r, int32_t imm) {
    rex_opt(a, 1, 0, r);
    if (imm >= -128 && imm <= 127) { e8(a, 0x83); modrm_reg(a, op_ext, r); e8(a, (uint8_t)(int8_t)imm); }
    else { e8(a, 0x81); modrm_reg(a, op_ext, r); e32(a, (uint32_t)imm); }
}
static void x_add_ri(AsmBuf *a, int r, int32_t imm) { x_alu_ri32(a, 0, r, imm); }
static void x_sub_ri(AsmBuf *a, int r, int32_t imm) { x_alu_ri32(a, 5, r, imm); }
static void x_cmp_ri(AsmBuf *a, int r, int32_t imm) { x_alu_ri32(a, 7, r, imm); }
static void x_and_ri(AsmBuf *a, int r, int32_t imm) { x_alu_ri32(a, 4, r, imm); }
static void x_alu_rr(AsmBuf *a, uint8_t opc, int dst, int src) {
    rex_opt(a, 1, src, dst); e8(a, opc); modrm_reg(a, src, dst);
}
static void x_add_rr(AsmBuf *a, int dst, int src) { x_alu_rr(a, 0x01, dst, src); }
static void x_sub_rr(AsmBuf *a, int dst, int src) { x_alu_rr(a, 0x29, dst, src); }
static void x_add32_rr(AsmBuf *a, int dst, int src) { rex_opt(a, 0, src, dst); e8(a, 0x01); modrm_reg(a, src, dst); }
static void x_sub32_rr(AsmBuf *a, int dst, int src) { rex_opt(a, 0, src, dst); e8(a, 0x29); modrm_reg(a, src, dst); }
static void x_add32_ri(AsmBuf *a, int r, int32_t imm) {
    rex_opt(a, 0, 0, r);
    if (imm >= -128 && imm <= 127) { e8(a, 0x83); modrm_reg(a, 0, r); e8(a, (uint8_t)(int8_t)imm); }
    else { e8(a, 0x81); modrm_reg(a, 0, r); e32(a, (uint32_t)imm); }
}
static void x_sub32_ri(AsmBuf *a, int r, int32_t imm) {
    rex_opt(a, 0, 0, r);
    if (imm >= -128 && imm <= 127) { e8(a, 0x83); modrm_reg(a, 5, r); e8(a, (uint8_t)(int8_t)imm); }
    else { e8(a, 0x81); modrm_reg(a, 5, r); e32(a, (uint32_t)imm); }
}
static void x_sub_mi(AsmBuf *a, int base, int32_t disp, int32_t imm) {
    rex_opt(a, 1, 0, base);
    if (imm >= -128 && imm <= 127) { e8(a, 0x83); modrm_disp(a, 5, base, disp); e8(a, (uint8_t)(int8_t)imm); }
    else { e8(a, 0x81); modrm_disp(a, 5, base, disp); e32(a, (uint32_t)imm); }
}
static void x_cmp_mi8(AsmBuf *a, int base, int32_t disp, int8_t imm) {
    rex_opt(a, 1, 0, base); e8(a, 0x83); modrm_disp(a, 7, base, disp); e8(a, (uint8_t)imm);
}
static void x_cmp_rr(AsmBuf *a, int lhs, int rhs) { x_alu_rr(a, 0x39, lhs, rhs); }
static void x_cmp_rm(AsmBuf *a, int r, int base, int32_t disp) {
    rex_opt(a, 1, r, base); e8(a, 0x3B); modrm_disp(a, r, base, disp);
}
static void x_cmp32_rr(AsmBuf *a, int lhs, int rhs) {
    rex_opt(a, 0, rhs, lhs); e8(a, 0x39); modrm_reg(a, rhs, lhs);
}
static void x_cmp32_ri(AsmBuf *a, int r, int32_t imm) {
    rex_opt(a, 0, 0, r);
    if (imm >= -128 && imm <= 127) { e8(a, 0x83); modrm_reg(a, 7, r); e8(a, (uint8_t)(int8_t)imm); }
    else { e8(a, 0x81); modrm_reg(a, 7, r); e32(a, (uint32_t)imm); }
}
static void x_test_rr(AsmBuf *a, int r1, int r2) {
    rex_opt(a, 1, r2, r1); e8(a, 0x85); modrm_reg(a, r2, r1);
}
static void x_test32_ri(AsmBuf *a, int r, uint32_t imm) {
    rex_opt(a, 0, 0, r); e8(a, 0xF7); modrm_reg(a, 0, r); e32(a, imm);
}
static void x_shr_ri(AsmBuf *a, int r, uint8_t sh) {
    rex_opt(a, 1, 0, r); e8(a, 0xC1); modrm_reg(a, 5, r); e8(a, sh);
}
static void x_sar_ri(AsmBuf *a, int r, uint8_t sh) {
    rex_opt(a, 1, 0, r); e8(a, 0xC1); modrm_reg(a, 7, r); e8(a, sh);
}
static void x_xor_ri(AsmBuf *a, int r, int32_t imm) {
    rex_opt(a, 1, 0, r);
    if (imm >= -128 && imm <= 127) { e8(a, 0x83); modrm_reg(a, 6, r); e8(a, (uint8_t)(int8_t)imm); }
    else { e8(a, 0x81); modrm_reg(a, 6, r); e32(a, (uint32_t)imm); }
}
static void x_shl_ri(AsmBuf *a, int r, uint8_t sh) {
    rex_opt(a, 1, 0, r); e8(a, 0xC1); modrm_reg(a, 4, r); e8(a, sh);
}
static void x_mul64_r(AsmBuf *a, int r) { rex_opt(a, 1, 0, r); e8(a, 0xF7); modrm_reg(a, 4, r); }
static void x_div64_r(AsmBuf *a, int r) { rex_opt(a, 1, 0, r); e8(a, 0xF7); modrm_reg(a, 6, r); }
static void x_imul32_rr(AsmBuf *a, int dst, int src) {
    rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0xAF); modrm_reg(a, dst, src);
}
static void x_imul_rri(AsmBuf *a, int dst, int src, int32_t imm) {
    rex_opt(a, 1, dst, src);
    if (imm >= -128 && imm <= 127) { e8(a, 0x6B); modrm_reg(a, dst, src); e8(a, (uint8_t)(int8_t)imm); }
    else { e8(a, 0x69); modrm_reg(a, dst, src); e32(a, (uint32_t)imm); }
}
static void x_imul_rr(AsmBuf *a, int dst, int src) {
    rex_opt(a, 1, dst, src); e8(a, 0x0F); e8(a, 0xAF); modrm_reg(a, dst, src);
}
static void x_and32_rr(AsmBuf *a, int dst, int src) { rex_opt(a, 0, src, dst); e8(a, 0x21); modrm_reg(a, src, dst); }
static void x_or32_rr(AsmBuf *a, int dst, int src)  { rex_opt(a, 0, src, dst); e8(a, 0x09); modrm_reg(a, src, dst); }
static void x_xor32_rr(AsmBuf *a, int dst, int src) { rex_opt(a, 0, src, dst); e8(a, 0x31); modrm_reg(a, src, dst); }
static void x_not32(AsmBuf *a, int r) { rex_opt(a, 0, 0, r); e8(a, 0xF7); modrm_reg(a, 2, r); }
static void x_shl32_cl(AsmBuf *a, int r) { rex_opt(a, 0, 0, r); e8(a, 0xD3); modrm_reg(a, 4, r); }
static void x_sar32_cl(AsmBuf *a, int r) { rex_opt(a, 0, 0, r); e8(a, 0xD3); modrm_reg(a, 7, r); }
static void x_shr32_cl(AsmBuf *a, int r) { rex_opt(a, 0, 0, r); e8(a, 0xD3); modrm_reg(a, 5, r); }
static void x_movsxd_rr(AsmBuf *a, int dst, int src) { rex_opt(a, 1, dst, src); e8(a, 0x63); modrm_reg(a, dst, src); }
static void x_cdq(AsmBuf *a) { e8(a, 0x99); }
static void x_idiv32(AsmBuf *a, int r) { rex_opt(a, 0, 0, r); e8(a, 0xF7); modrm_reg(a, 7, r); }
static void x_jmp_r(AsmBuf *a, int r) { rex_opt(a, 0, 0, r); e8(a, 0xFF); modrm_reg(a, 4, r); }
static void x_call_r(AsmBuf *a, int r) { rex_opt(a, 0, 0, r); e8(a, 0xFF); modrm_reg(a, 2, r); }
static void x_call_abs(AsmBuf *a, const void *fn) { x_mov_ri64(a, RAX, (uint64_t)(uintptr_t)fn); x_call_r(a, RAX); }
static void x_call_rel32_self(AsmBuf *a, size_t target_off) {
    e8(a, 0xE8);
    int32_t rel = (int32_t)((intptr_t)target_off - (intptr_t)(a->len + 4));
    e32(a, (uint32_t)rel);
}

/* Jumps with rel32 patching */
static size_t x_jmp_rel32(AsmBuf *a) { e8(a, 0xE9); size_t at = a->len; e32(a, 0); return at; }
static size_t x_jcc_rel32(AsmBuf *a, int cc) { e8(a, 0x0F); e8(a, (uint8_t)(0x80 | cc)); size_t at = a->len; e32(a, 0); return at; }
static void x_patch_rel32(AsmBuf *a, size_t at, size_t target) {
    if (a->oom) return;
    int32_t rel = (int32_t)((intptr_t)target - (intptr_t)(at + 4));
    memcpy(a->buf + at, &rel, 4);
}
static void x_jmp_to(AsmBuf *a, size_t target) {
    size_t at = x_jmp_rel32(a);
    x_patch_rel32(a, at, target);
}
static void x_jcc_to(AsmBuf *a, int cc, size_t target) {
    size_t at = x_jcc_rel32(a, cc);
    x_patch_rel32(a, at, target);
}

/* SSE2 double instructions */
static void x_movq_xr(AsmBuf *a, int xmm, int gpr) {
    e8(a, 0x66); rex_opt(a, 1, xmm, gpr); e8(a, 0x0F); e8(a, 0x6E); modrm_reg(a, xmm, gpr);
}
static void x_movq_rx(AsmBuf *a, int gpr, int xmm) {
    e8(a, 0x66); rex_opt(a, 1, xmm, gpr); e8(a, 0x0F); e8(a, 0x7E); modrm_reg(a, xmm, gpr);
}
static void x_movsd_xx(AsmBuf *a, int dst, int src) {
    if (dst == src) return;
    /* Use movapd (66 0F 28) instead of movsd (F2 0F 10) for 0-cycle register-rename mov elimination! */
    e8(a, 0x66); rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0x28); modrm_reg(a, dst, src);
}
static void x_movsd_xm(AsmBuf *a, int xmm, int base, int32_t disp) {
    e8(a, 0xF2); rex_opt(a, 0, xmm, base); e8(a, 0x0F); e8(a, 0x10); modrm_disp(a, xmm, base, disp);
}
static void x_movsd_mx(AsmBuf *a, int base, int32_t disp, int xmm) {
    e8(a, 0xF2); rex_opt(a, 0, xmm, base); e8(a, 0x0F); e8(a, 0x11); modrm_disp(a, xmm, base, disp);
}
static void x_xorpd_xx(AsmBuf *a, int dst, int src) {
    e8(a, 0x66); rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0x57); modrm_reg(a, dst, src);
}
static void x_addsd(AsmBuf *a, int dst, int src) { e8(a, 0xF2); rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0x58); modrm_reg(a, dst, src); }
static void x_subsd(AsmBuf *a, int dst, int src) { e8(a, 0xF2); rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0x5C); modrm_reg(a, dst, src); }
static void x_mulsd(AsmBuf *a, int dst, int src) { e8(a, 0xF2); rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0x59); modrm_reg(a, dst, src); }
static void x_divsd(AsmBuf *a, int dst, int src) { e8(a, 0xF2); rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0x5E); modrm_reg(a, dst, src); }
static void x_sqrtsd(AsmBuf *a, int dst, int src) { e8(a, 0xF2); rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0x51); modrm_reg(a, dst, src); }
static void x_roundsd(AsmBuf *a, int dst, int src, uint8_t mode) {
    e8(a, 0x66); rex_opt(a, 0, dst, src); e8(a, 0x0F); e8(a, 0x3A); e8(a, 0x0B); modrm_reg(a, dst, src); e8(a, mode);
}
static void x_btr64_ri(AsmBuf *a, int r, uint8_t bit) {
    rex_opt(a, 1, 0, r); e8(a, 0x0F); e8(a, 0xBA); modrm_reg(a, 6, r); e8(a, bit);
}
static void x_ucomisd(AsmBuf *a, int x1, int x2) { e8(a, 0x66); rex_opt(a, 0, x1, x2); e8(a, 0x0F); e8(a, 0x2E); modrm_reg(a, x1, x2); }
static void x_cvtsi2sd64(AsmBuf *a, int xmm, int gpr) { e8(a, 0xF2); rex_opt(a, 1, xmm, gpr); e8(a, 0x0F); e8(a, 0x2A); modrm_reg(a, xmm, gpr); }
static void x_cvtsi2sd32(AsmBuf *a, int xmm, int gpr) { e8(a, 0xF2); rex_opt(a, 0, xmm, gpr); e8(a, 0x0F); e8(a, 0x2A); modrm_reg(a, xmm, gpr); }
static void x_cvttsd2si32(AsmBuf *a, int gpr, int xmm) { e8(a, 0xF2); rex_opt(a, 0, gpr, xmm); e8(a, 0x0F); e8(a, 0x2C); modrm_reg(a, gpr, xmm); }
static void x_cvttsd2si64(AsmBuf *a, int gpr, int xmm) { e8(a, 0xF2); rex_opt(a, 1, gpr, xmm); e8(a, 0x0F); e8(a, 0x2C); modrm_reg(a, gpr, xmm); }

/* Reload pinned arena pointers after any helper call that might yield/refill */
static void x_reload_arenas(AsmBuf *a) {
    x_mov_rm(a, R12, RBX, (int32_t)offsetof(JitCtx, objs));
    x_mov_rm(a, R13, RBX, (int32_t)offsetof(JitCtx, props));
    x_mov_rm(a, R14, RBX, (int32_t)offsetof(JitCtx, els));
}

/* Box double in `xmm` into `gpr` with canonical NaN check (prevents -NaN == PV_UNDEF!) */
static void x_box_f64_canon(AsmBuf *a, int gpr, int xmm) {
    x_movq_rx(a, gpr, xmm);
    x_ucomisd(a, xmm, xmm);
    size_t ok = x_jcc_rel32(a, CC_NP);
    x_mov_ri64(a, gpr, PV_NAN);
    x_patch_rel32(a, ok, a->len);
}

/* Check if `reg` is a number (< PV_TAG) using 32-bit high-word compare (clobbers `tmp`) */
static size_t x_jnot_num(AsmBuf *a, int reg, int tmp) {
    x_mov_rr(a, tmp, reg);
    x_shr_ri(a, tmp, 32);
    x_cmp32_ri(a, tmp, (int32_t)HI_TAG_BASE);
    return x_jcc_rel32(a, CC_AE);
}

/* Check if `reg` is VK_OBJ (clobbers `tmp`) */
static size_t x_jnot_obj(AsmBuf *a, int reg, int tmp) {
    x_mov_rr(a, tmp, reg);
    x_shr_ri(a, tmp, 32);
    x_cmp32_ri(a, tmp, (int32_t)HI_TAG_OBJ);
    return x_jcc_rel32(a, CC_NE);
}

/* -------------------------------------------------------------------------
 * Bytecode Decoder, Static Stack-Depth Analyzer, and x86-64 Compiler
 * ------------------------------------------------------------------------- */
typedef struct {
    uint16_t op;
    uint8_t  len;       /* word count including operands */
    int8_t   reachable;
    uint8_t  is_target; /* 1 if targeted by any jump/branch/handler/step */
    int16_t  vsp;       /* static operand stack depth on entry (-1 = unvisited) */
    int32_t  a, b, c, d;/* decoded operands (with CODE_WIDE resolved) */
} DecInsn;

static int op_arity(uint16_t op) {
    switch (op) {
        case OP_CONST: case OP_STR: case OP_GET_LOCAL: case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
        case OP_INC_LOCAL: case OP_DEC_LOCAL: case OP_CONCAT: case OP_GET_GLOBAL: case OP_GET_GLOBAL_CALL:
        case OP_GET_PROP: case OP_GET_METHOD: case OP_SET_PROP: case OP_SET_PROP_POP: case OP_DEFINE_FIELD:
        case OP_CLOSURE: case OP_CALL: case OP_JMP: case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP:
        case OP_REDUCE: case OP_REDUCE_RESULT: case OP_ITER_STEP: case OP_FOR_IN_NEXT:
        case OP_PUSH_ENV: case OP_NEW: case OP_TRY_PUSH: case OP_CATCH_PUSH: case OP_LOOP_CATCH:
        case OP_ARG: case OP_GET_PROP_KEEP: case OP_PICK: case OP_TYPEOF_GLOBAL:
        case OP_DECL_GVAR: case OP_DECL_GLEX: case OP_DEL_PROP: case OP_JNN_KEEP:
        case OP_SUPER_CALL: case OP_COPY_REST: case OP_REST_ARGS: case OP_WITH_HAS:
        case OP_CLASS_FIELD: case OP_THROW_CONST: case OP_THROW_TDZ:
        case OP_USING_ADD: case OP_DISPOSE_SYNC: case OP_DISPOSE_START: case OP_DISPOSE_POP:
            return 1;
        case OP_GET_LOCAL_PROP: case OP_GET_LOCAL_METHOD: case OP_GET_LOCAL_ELEM: case OP_SET_LOCAL_ELEM_POP:
        case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL: case OP_ADD_PROP_POP:
        case OP_GET_VAR: case OP_SET_VAR: case OP_SET_GLOBAL: case OP_INIT_THIS:
        case OP_DEFINE_ACCESSOR: case OP_REGEX: case OP_JNULLISH: case OP_CLASS_METHOD:
        case OP_PRIVATE_NAME: case OP_DIRECT_EVAL:
            return 2;
        case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_LEN_JF: case OP_LT_IMM_JF: case OP_GT_IMM_JF:
        case OP_STEP: case OP_GET_VAR_CHK: case OP_CLASS:
        case OP_ARG_MAP: case OP_ARG_LOAD: case OP_ARG_SYNC:
            return 3;
        case OP_SCAN: case OP_SCAN_RESULT:
            return 4;
        default:
            return 0;
    }
}

/* Fast O(clen) bytecode loop detector (cached in jf->has_loop: 0=unknown, 1=no, 2=yes, 3=several).
 * Ignores OP_FOR_IN-only functions (like one-shot module export helpers) since for..in always yields. */
static int jit_tmpl_has_loop(JitCtx *ctx, int64_t tmpl, JitFunc *jf) {
    if (jf->has_loop != 0) return jf->has_loop - 1;
    const GsTmpl *tm = &ctx->tmpls[tmpl];
    int32_t clen = tm->code_len, cstart = tm->code_start;
    int found = 0, has_for_in = 0, n_backedges = 0;
    for (int32_t pc = 0; pc < clen; ) {
        uint16_t op = ctx->code[cstart + pc];
        int ar = op_arity(op);
        if (pc + 1 + ar > clen) break;
        if (op == OP_FOR_IN || op == OP_FOR_IN_NEXT) {
            has_for_in = 1;
        } else if (op == OP_REDUCE || op == OP_REDUCE_RESULT || op == OP_SCAN || op == OP_SCAN_RESULT) {
            found = 1;
        } else if (op == OP_JMP || op == OP_JF || op == OP_JT || op == OP_JF_KEEP || op == OP_JT_KEEP || op == OP_JNN_KEEP) {
            int32_t tgt = decode_op(ctx, cstart + pc + 1);
            if (tgt <= pc) n_backedges++;
        } else if (op == OP_LT_LOCAL_JF || op == OP_LE_LOCAL_JF || op == OP_LT_LEN_JF ||
                   op == OP_LT_IMM_JF || op == OP_GT_IMM_JF) {
            int32_t tgt = decode_op(ctx, cstart + pc + 3);
            if (tgt <= pc) n_backedges++;
        }
        pc += 1 + ar;
    }
    int real_back = n_backedges - (has_for_in ? 1 : 0);
    if (real_back >= 2) found = 2;
    else if (!found && real_back >= 1) found = 1;
    jf->has_loop = (int8_t)(found + 1);
    return found;
}

static inline int jit_p_object_no_enum(JitCtx *ctx) {
    if (ctx->p_obj_no_enum_ver == ctx->proto_ver) return ctx->p_obj_no_enum;
    int32_t po = (int32_t)ctx->p_object;
    int ok = 0;
    if (po >= 0 && ctx->objs[po].cls == OC_PLAIN && ctx->objs[po].proto < 0 && ctx->objs[po].seed_idx < 0) {
        ok = 1;
        int32_t p = ctx->objs[po].first;
        while (p >= 0) {
            if ((ctx->props[p].flags & (PF_ENUM | PF_DELETED)) == PF_ENUM) { ok = 0; break; }
            p = ctx->props[p].next;
        }
    }
    ctx->p_obj_no_enum_ver = ctx->proto_ver;
    ctx->p_obj_no_enum = ok;
    return ok;
}

static uint64_t jit_h_for_in(JitCtx *ctx, uint64_t v_pv, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    if (v_pv == PV_UNDEF || v_pv == PV_NULL) {
        int32_t keys = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
        int32_t en = jit_alloc_obj(ctx, -1, OC_ITER);
        GsObj *eo = &ctx->objs[en];
        eo->a = ITK_ARRAY_VALUES; eo->b = keys; eo->c = 0; eo->d = -1;
        return pv_tag(VK_OBJ, en);
    }
    if (v_pv >= PV_TAG && pv_k(v_pv) == VK_OBJ) {
        int32_t oid = pv_r(v_pv);
        GsObj *o = &ctx->objs[oid];
        if (o->cls == OC_PLAIN && o->seed_idx < 0 && o->count <= 64 &&
            (o->proto < 0 || (o->proto == ctx->p_object && jit_p_object_no_enum(ctx)))) {
            int32_t kbuf[64];
            int32_t nk = 0;
            int ok = 1;
            int32_t p = o->first;
            while (p >= 0) {
                GsProp pr = ctx->props[p];
                if ((pr.flags & (PF_ENUM | PF_DELETED)) == PF_ENUM) {
                    if (pr.key >= 0) {
                        if (jit_str_index_c(ctx, pr.key) >= 0 || nk >= 64) { ok = 0; break; }
                        kbuf[nk++] = pr.key;
                    }
                }
                p = pr.next;
            }
            if (ok) {
                int32_t keys = jit_alloc_obj(ctx, (int32_t)ctx->p_array, OC_ARRAY);
                if (nk > 0) {
                    if (ctx->lens[2] + nk > ctx->els_cap) jit_refill(ctx, 2, nk);
                    int32_t start = (int32_t)ctx->lens[2];
                    ctx->lens[2] = start + nk;
                    for (int32_t i = 0; i < nk; i++) ctx->els[start + i] = pv_tag(VK_STR, kbuf[i]);
                    ctx->objs[keys].el_start = start;
                    ctx->objs[keys].el_len = (uint32_t)nk;
                    ctx->objs[keys].el_cap = (uint32_t)nk;
                }
                int32_t en = jit_alloc_obj(ctx, -1, OC_ITER);
                GsObj *eo = &ctx->objs[en];
                eo->a = ITK_ARRAY_VALUES; eo->b = keys; eo->c = 0; eo->d = oid;
                return pv_tag(VK_OBJ, en);
            }
        }
    }
    return jit_yield(ctx, JIT_REQ_FOR_IN, (int64_t)v_pv, 0, 0, 0, 0, 0, NULL, NULL);
}

static uint64_t jit_h_for_in_next(JitCtx *ctx, int32_t en_id, int32_t site_pc) {
    ctx->cur_pc = site_pc;
    GsObj *en = &ctx->objs[en_id];
    int32_t keys = en->b;
    int32_t src = en->d;
    GsObj *ko = &ctx->objs[keys];
    while (en->c < (int32_t)ko->el_len) {
        int32_t i = en->c++;
        uint64_t kpv = ctx->els[ko->el_start + i];
        if (src >= 0) {
            int32_t ks = pv_r(kpv);
            GsObj *so = &ctx->objs[src];
            if (so->cls == OC_PLAIN && so->seed_idx < 0 && ctx->strs[ks].atom == ks) {
                int32_t p = jit_own_prop_fast(ctx, src, ks);
                if (p >= 0 && (ctx->props[p].flags & PF_DELETED) == 0) return kpv;
                if (p == -1 && (so->proto < 0 || (so->proto == ctx->p_object && jit_p_object_no_enum(ctx) &&
                                jit_own_prop_fast(ctx, so->proto, ks) == -1))) {
                    continue;
                }
            }
            en->c = i;
            return jit_yield(ctx, JIT_REQ_FOR_IN_NEXT, en_id, 0, 0, 0, 0, 0, NULL, NULL);
        }
        return kpv;
    }
    return PV_HOLE;
}

/* Loop- and prelude/host-aware compilation gate so cold one-shot functions stay in interpreter */
static int jit_should_compile(JitCtx *ctx, int64_t tmpl, JitFunc *jf) {
    if (tmpl < 0 || tmpl >= ctx->tmpls_len) return 0;
    int32_t clen = ctx->tmpls[tmpl].code_len;
    if (clen <= 0 || clen > 16384) return 0;
    int is_host = (ctx->meta_flags & 16) != 0;
    int is_prelude = !is_host && (ctx->quiet_tmpls > 0 && tmpl < ctx->quiet_tmpls);
    int has_loop = jit_tmpl_has_loop(ctx, tmpl, jf);
    if (is_host) {
        if (has_loop) return jf->hits >= 2;
        if (clen <= 512) return jf->hits >= 10;
        return jf->hits >= 16;
    }
    if (is_prelude) {
        if (has_loop) return (clen <= 4096) ? (jf->hits >= 16) : (jf->hits >= 32);
        if (clen <= 512) return jf->hits >= 128;
        return 0;
    }
    if (ctx->quiet_tmpls > 0) {
        if (has_loop >= 2) return 1;
        if (has_loop) {
            if (clen <= 4096) return jf->hits >= 2;
            return jf->hits >= 3;
        }
        if (clen <= 300) return jf->hits >= 16;
        return jf->hits >= 24;
    }
    if (has_loop) {
        return (clen <= 8192) ? 1 : (jf->hits >= 2);
    }
    if (clen <= 400) return jf->hits >= 5;
    return jf->hits >= 8;
}

static int op_is_supported(uint16_t op) {
    switch (op) {
        case OP_GEN_START: case OP_YIELD: case OP_AWAIT: case OP_AWAIT_PROMISE:
        case OP_INIT_THIS: case OP_DEL_VAR: case OP_SUPER_CALL: case OP_SUPER_CALL_SPREAD:
        case OP_DEFAULT_SUPER: case OP_GET_ASYNC_ITER: case OP_ASYNC_ITER_STEP:
        case OP_ASYNC_CLOSE: case OP_WITH_HAS: case OP_HAS_PRIVATE:
        case OP_CLASS: case OP_CLASS_METHOD: case OP_CLASS_FIELD: case OP_CLASS_STATIC_BLOCK:
        case OP_INIT_FIELDS: case OP_DEBUGGER: case OP_DELEGATE_YIELD:
        case OP_TYPEOF_VAR_DONE: case OP_CHECK_TDZ_THIS: case OP_PROLOGUE_DONE:
        case OP_SET_HOME: case OP_NEW_TARGET_CHECK: case OP_PRIVATE_NAME:
        case OP_DIRECT_EVAL: case OP_USING_ADD: case OP_DISPOSE_SYNC:
        case OP_DISPOSE_START: case OP_DISPOSE_POP: case OP_DISPOSE_CALL:
        case OP_DISPOSE_SUPPRESS: case OP_DISPOSE_FINISH: case OP_BREAK:
            return 0;
        default:
            return op <= OP_ARG_SYNC;
    }
}

/* Compute stack delta (and control-flow successors) for static stack-depth verification */
static int analyze_vsp(JitCtx *ctx, DecInsn *insns, int32_t clen, int32_t *out_max_vsp,
                       int *out_has_try, int *out_has_env, int *out_has_loop, int *out_has_call) {
    size_t need_q = (size_t)(clen + 4);
    if (need_q > ctx->scratch_vsp_q_cap) {
        size_t ncap = ctx->scratch_vsp_q_cap ? ctx->scratch_vsp_q_cap * 2 : 512;
        while (ncap < need_q) ncap *= 2;
        int32_t *nq = (int32_t *)realloc(ctx->scratch_vsp_q, ncap * sizeof(int32_t));
        if (!nq) return 0;
        ctx->scratch_vsp_q = nq;
        ctx->scratch_vsp_q_cap = ncap;
    }
    int32_t *q = ctx->scratch_vsp_q;
    int32_t qh = 0, qt = 0;
    int32_t max_vsp = 0;
    *out_has_try = 0;
    *out_has_env = 0;
    *out_has_loop = 0;
    *out_has_call = 0;

    #define ENQ(pc_, sp_) do { \
        int32_t _p = (pc_), _s = (sp_); \
        if (_p < 0 || _p >= clen || _s < 0 || _s > 512) { return 0; } \
        if (insns[_p].vsp < 0) { insns[_p].vsp = (int16_t)_s; insns[_p].reachable = 1; q[qt++] = _p; } \
        else if (insns[_p].vsp != (int16_t)_s) { return 0; } \
        if (_s > max_vsp) max_vsp = _s; \
    } while (0)
    #define ENQ_JMP(pc_, sp_) do { \
        int32_t _jp = (pc_); \
        ENQ(_jp, sp_); \
        insns[_jp].is_target = 1; \
    } while (0)

    ENQ(0, 0);
    while (qh < qt) {
        int32_t pc = q[qh++];
        DecInsn *in = &insns[pc];
        if (!op_is_supported(in->op)) { return 0; }
        int32_t sp = in->vsp;
        int32_t next = pc + in->len;
        switch (in->op) {
            case OP_NOP: case OP_INC_LOCAL: case OP_DEC_LOCAL:
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
            case OP_SET_LOCAL: case OP_SET_VAR: case OP_SET_GLOBAL:
            case OP_SWAP: case OP_ROT3: case OP_ROT4: case OP_ROT5:
            case OP_NEG: case OP_TO_NUMERIC: case OP_PLUS: case OP_TYPEOF:
            case OP_INC: case OP_DEC: case OP_NOT: case OP_TO_STRING:
            case OP_TO_OBJECT: case OP_BNOT: case OP_TO_KEY: case OP_CHECK_OBJ:
            case OP_DECL_GVAR: case OP_FOR_IN: case OP_ARRAY_HOLE:
            case OP_SET_FN_NAME: case OP_SET_HOME_OBJ: case OP_SET_HOME_OBJ_K:
            case OP_LOOP_CATCH:
            case OP_ARG_MAP: case OP_ARG_LOAD: case OP_ARG_SYNC:
                ENQ(next, sp); break;
            case OP_PUSH_ENV: case OP_POP_ENV: case OP_DROP_ENV: case OP_COPY_ENV:
                *out_has_env = 1;
                ENQ(next, sp); break;
            case OP_UNDEF: case OP_NULL: case OP_TRUE: case OP_FALSE:
            case OP_CONST: case OP_STR: case OP_DUP: case OP_PICK:
            case OP_GET_LOCAL: case OP_GET_LOCAL_PROP: case OP_GET_LOCAL_ELEM:
            case OP_GET_VAR: case OP_GET_VAR_CHK: case OP_GET_GLOBAL:
            case OP_NEW_OBJECT: case OP_NEW_ARRAY: case OP_CLOSURE:
            case OP_ARG: case OP_GET_PROP_KEEP: case OP_TYPEOF_GLOBAL:
            case OP_THIS_GLOBAL: case OP_REGEX: case OP_SAVE_COMPLETION:
            case OP_REST_ARGS: case OP_GET_ITER: case OP_ITER_VALUE: case OP_ITER_REST:
                ENQ(next, sp + 1); break;
            case OP_DUP2: case OP_GET_LOCAL_METHOD: case OP_GET_GLOBAL_CALL:
                ENQ(next, sp + 2); break;
            case OP_DUP3:
                ENQ(next, sp + 3); break;
            case OP_GET_METHOD:
                ENQ(next, sp + 1); break;
            case OP_GET_PROP: case OP_DEL_PROP: case OP_GET_ELEM_KEEP:
                ENQ(next, sp); break;
            case OP_POP: case OP_SET_LOCAL_POP: case OP_SET_LOCAL_ELEM_POP:
            case OP_ADD_PROP_POP: case OP_SET_PROP: case OP_ARRAY_PUSH:
            case OP_DEFINE_FIELD: case OP_ADD: case OP_SUB: case OP_MUL:
            case OP_DIV: case OP_MOD: case OP_EXP: case OP_SHL: case OP_SAR:
            case OP_SHR: case OP_BAND: case OP_BOR: case OP_BXOR:
            case OP_LT: case OP_GT: case OP_LE: case OP_GE:
            case OP_SEQ: case OP_SNE: case OP_EQ: case OP_NE:
            case OP_INSTANCEOF: case OP_IN: case OP_GET_ELEM: case OP_DEL_ELEM:
            case OP_COMPLETION: case OP_SET_RET: case OP_DECL_GLEX:
            case OP_SPREAD_OBJ: case OP_ARRAY_SPREAD: case OP_TEMPLATE_OBJ:
            case OP_SET_PROTO_LIT:
                ENQ(next, sp - 1); break;
            case OP_SET_PROP_POP: case OP_SET_ELEM: case OP_DEFINE_ELEM:
            case OP_DEFINE_ACCESSOR: case OP_ITER_CLOSE: case OP_GET_SUPER:
            case OP_CALL_SPREAD:
                ENQ(next, sp - 2); break;
            case OP_NEW_SPREAD:
                ENQ(next, sp - 1); break;
            case OP_SET_ELEM_POP: case OP_SET_SUPER:
                ENQ(next, sp - 3); break;
            case OP_CALL:
                *out_has_call = 1;
                ENQ(next, sp - (in->a + 1)); break;
            case OP_NEW:
                *out_has_call = 1;
                ENQ(next, sp - in->a); break;
            case OP_CONCAT:
                ENQ(next, sp - (in->a - 1)); break;
            case OP_COPY_REST:
                ENQ(next, sp - in->a); break;
            case OP_STEP: {
                int32_t sk = in->c >= 0 ? in->c : -in->c;
                ENQ(next, sp);
                ENQ_JMP(next + sk, sp);
                break;
            }
            case OP_JMP:
                if (in->a <= pc) *out_has_loop = 1;
                ENQ_JMP(in->a, sp);
                break;
            case OP_REDUCE: case OP_REDUCE_RESULT: {
                *out_has_loop = 1;
                int32_t top = (int32_t)ctx->reductions[in->a].top;
                ENQ_JMP(top, sp);
                break;
            }
            case OP_SCAN: case OP_SCAN_RESULT:
                *out_has_loop = 1;
                ENQ_JMP(in->a, sp);
                if (in->op == OP_SCAN && in->b >= 0) {
                    ENQ_JMP(in->c, sp);
                    ENQ_JMP(in->d, sp);
                }
                break;
            case OP_JF: case OP_JT:
                if (in->a <= pc) *out_has_loop = 1;
                ENQ(next, sp - 1);
                ENQ_JMP(in->a, sp - 1);
                break;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_LEN_JF:
            case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                if (in->c <= pc) *out_has_loop = 1;
                ENQ(next, sp);
                ENQ_JMP(in->c, sp);
                break;
            case OP_JF_KEEP: case OP_JT_KEEP: case OP_JNN_KEEP:
                ENQ(next, sp - 1);
                ENQ_JMP(in->a, sp);
                break;
            case OP_JNULLISH:
                ENQ(next, sp);
                ENQ_JMP(in->b, sp - in->a);
                break;
            case OP_ITER_STEP: case OP_FOR_IN_NEXT:
                ENQ(next, sp + 1);
                ENQ_JMP(in->a, sp);
                break;
            case OP_TRY_PUSH: case OP_CATCH_PUSH:
                *out_has_try = 1;
                ENQ(next, sp);
                ENQ_JMP(in->a, sp + 1);
                break;
            case OP_TRY_POP:
                *out_has_try = 1;
                ENQ(next, sp);
                break;
            case OP_RETURN: case OP_RET_UNDEF: case OP_RETURN_RET:
            case OP_THROW: case OP_RETHROW: case OP_CLOSE_THROW:
            case OP_THROW_CONST: case OP_THROW_TDZ:
                break;
            default:
                return 0;
        }
    }
    #undef ENQ_JMP
    #undef ENQ
    *out_max_vsp = max_vsp + 8;
    return 1;
}

/* Fixup record for patching jumps to bytecode offsets */
typedef struct { size_t patch_at; int32_t target_pc; } Fixup;

typedef struct {
    JitCtx *ctx;
    AsmBuf *a;
    int64_t tmpl;
    const GsTmpl *tm;
    DecInsn *insns;
    int32_t clen;
    int flat_locals;
    int has_try;
    int strict;
    int32_t nslots;
    int32_t max_vsp;
    int32_t off_handlers;
    int32_t off_locals;
    int32_t off_vstack;
    int32_t off_inline_env;
    int32_t off_inline_locs;
    int32_t off_inline_stk;
    int32_t off_uloop_extra; /* 6 * 8 bytes for unboxed loop double slots 6..11 */
    int32_t off_mid;         /* 0, or where the interpreter keeps this frame's locals plus 1 */
    int32_t off_uloop_poff;  /* 4 * 8 bytes for hoisted prop byte offsets 0..3 */
    int32_t loc_base_off;   /* active locals base (off_locals or off_inline_locs) */
    int32_t stk_base_off;   /* active vstack base (off_vstack or off_inline_stk) */
    int32_t env_slot_off;   /* active env slot (OFF_CUR_ENV or off_inline_env) */
    int     inlining;       /* 1 while emitting an inlined callee body */
    int     is_tier2;       /* 1 while compiling Tier-2 OSR/specialized version */
    int     has_loop;       /* 1 if template has a loop (only then record OSR call ICs) */
    int32_t frame_size;
    size_t *pc_off;         /* machine code offset for each bytecode pc */
    Fixup *fixups;
    size_t nfix, capfix;
    Fixup *exc_jumps;       /* jumps to unwind epilogue */
    size_t nexc, capexc;
    /* Recorded Tier-1 OP_CALL ICs (saved onto JitFunc for OSR feedback) */
    int32_t *rec_call_pcs;
    JitCallIC **rec_call_ics;
    int32_t n_rec_calls, cap_rec_calls;
    /* Tier-1 feedback passed into Tier-2 compiler */
    const int32_t *fb_call_pcs;
    JitCallIC *const *fb_call_ics;
    int32_t n_fb_calls;
} Comp;

#define OFF_FOBJ      (-8)
#define OFF_THIS      (-16)
#define OFF_ARGC      (-24)
#define OFF_CUR_ENV   (-32)
#define OFF_ENTRY_ENV (-40)
#define OFF_ARG0      (-48)
#define OFF_ARG1      (-56)
#define OFF_ARG2      (-64)
#define OFF_RETVAL    (-72)
#define OFF_HP        (-80)
#define OFF_PREV_FOBJ (-88)
#define OFF_PREV_TMPL (-96)
#define OFF_CUR_RELPC (-104)
#define OFF_OSR_CTR   (-112)

static inline int32_t c_stk_off(Comp *c, int32_t slot) { return c->stk_base_off - 8 * (slot + 1); }
static inline int32_t c_loc_off(Comp *c, int32_t slot) { return c->loc_base_off - 8 * (slot + 1); }

static void c_record_call_ic(Comp *c, int32_t rel_pc, JitCallIC *ic) {
    if (rel_pc < 0 || c->inlining || c->is_tier2 || !c->has_loop || !ic) return;
    if (c->n_rec_calls >= c->cap_rec_calls) {
        int32_t nc = c->cap_rec_calls ? c->cap_rec_calls * 2 : 16;
        c->rec_call_pcs = (int32_t *)realloc(c->rec_call_pcs, (size_t)nc * sizeof(int32_t));
        c->rec_call_ics = (JitCallIC **)realloc(c->rec_call_ics, (size_t)nc * sizeof(JitCallIC *));
        c->cap_rec_calls = nc;
    }
    if (c->rec_call_pcs && c->rec_call_ics) {
        c->rec_call_pcs[c->n_rec_calls] = rel_pc;
        c->rec_call_ics[c->n_rec_calls] = ic;
        c->n_rec_calls++;
    }
}

static void c_add_fixup(Comp *c, size_t at, int32_t target_pc) {
    if (c->nfix >= c->capfix) {
        c->capfix = c->capfix ? c->capfix * 2 : 128;
        c->fixups = (Fixup *)realloc(c->fixups, c->capfix * sizeof(Fixup));
    }
    if (c->fixups) c->fixups[c->nfix++] = (Fixup){ at, target_pc };
}
static void c_add_exc(Comp *c, size_t at) {
    if (c->nexc >= c->capexc) {
        c->capexc = c->capexc ? c->capexc * 2 : 128;
        c->exc_jumps = (Fixup *)realloc(c->exc_jumps, c->capexc * sizeof(Fixup));
    }
    if (c->exc_jumps) c->exc_jumps[c->nexc++] = (Fixup){ at, 0 };
}

static void c_check_exc(Comp *c, int reg) {
    /* cmp reg, -1; je .unwind */
    x_cmp_ri(c->a, reg, -1);
    c_add_exc(c, x_jcc_rel32(c->a, CC_E));
}

/* Load/store local slot (handles both flat_locals and heap-env!) */
static void c_load_local(Comp *c, int dst, int32_t slot) {
    if (c->flat_locals) {
        x_mov_rm(c->a, dst, RBP, c_loc_off(c, slot));
    } else {
        /* env = [rbp + OFF_CUR_ENV]; start = ctx->envs[env].start; val = ctx->env_vals[start + slot] */
        x_mov_rm(c->a, R10, RBP, OFF_CUR_ENV);
        x_imul_rri(c->a, R10, R10, (int32_t)sizeof(GsEnv));
        x_mov_rm(c->a, R11, RBX, (int32_t)offsetof(JitCtx, envs));
        x_movsxd_rm_sib(c->a, R10, R11, R10, 0, (int32_t)offsetof(GsEnv, start));
        x_mov_rm(c->a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
        x_mov_rm_sib(c->a, dst, R11, R10, 3, slot * 8);
    }
}

static void c_store_local(Comp *c, int32_t slot, int src) {
    if (c->flat_locals) {
        x_mov_mr(c->a, RBP, c_loc_off(c, slot), src);
    } else {
        x_mov_rm(c->a, R10, RBP, OFF_CUR_ENV);
        x_imul_rri(c->a, R10, R10, (int32_t)sizeof(GsEnv));
        x_mov_rm(c->a, R11, RBX, (int32_t)offsetof(JitCtx, envs));
        x_movsxd_rm_sib(c->a, R10, R11, R10, 0, (int32_t)offsetof(GsEnv, start));
        x_mov_rm(c->a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
        x_mov_mr_sib(c->a, R11, R10, 3, slot * 8, src);
    }
}

/* Compute env_vals index for (hops, slot) into R10 (when hops > 0 or !flat_locals) */
static void c_resolve_var_slot(Comp *c, int32_t hops, int32_t slot) {
    AsmBuf *a = c->a;
    x_mov_rm(a, R10, RBP, c->env_slot_off);
    int32_t walk = c->flat_locals ? (hops - 1) : hops;
    x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, envs));
    for (int32_t i = 0; i < walk; i++) {
        x_imul_rri(a, R10, R10, (int32_t)sizeof(GsEnv));
        x_movsxd_rm_sib(a, R10, R11, R10, 0, (int32_t)offsetof(GsEnv, parent));
    }
    x_imul_rri(a, R10, R10, (int32_t)sizeof(GsEnv));
    x_movsxd_rm_sib(a, R10, R11, R10, 0, (int32_t)offsetof(GsEnv, start));
    if (slot != 0) x_add_ri(a, R10, slot);
}

/* Emit inline singleton + 4-way polymorphic + prototype IC prop get, falling back to jit_h_get_prop.
 * NOTE: NEVER clobber base_reg (RDX) before slow_lbl! */
static void c_emit_get_prop(Comp *c, int base_reg, int32_t key, int32_t abs_pc, int dst_reg) {
    AsmBuf *a = c->a;
    JitPropIC *ic = jit_alloc_prop_ic(c->ctx);
    if (!ic) {
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, JIT_REQ_GET_PROP);
        x_mov_rr(a, RDX, base_reg);
        x_mov_ri64(a, RCX, (uint64_t)(int64_t)key);
        x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
        x_mov_ri64(a, R9, 0);
        x_sub_ri(a, RSP, 16);
        x_mov32_mi(a, RSP, 0, abs_pc);
        x_call_abs(a, (const void *)jit_h_yield_simple);
        x_add_ri(a, RSP, 16);
        x_reload_arenas(a);
        c_check_exc(c, RAX);
        x_mov_rr(a, dst_reg, RAX);
        return;
    }
    size_t j_dones[10];
    int ndones = 0;

    /* Check base_reg is VK_OBJ (with inline VK_STR.length fast path!) */
    size_t j_slow1;
    if (key == c->ctx->a_length) {
        x_mov_rr(a, R10, base_reg);
        x_shr_ri(a, R10, 32);
        x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
        size_t j_is_obj = x_jcc_rel32(a, CC_E);
        x_cmp32_ri(a, R10, (int32_t)HI_TAG_STR);
        j_slow1 = x_jcc_rel32(a, CC_NE);
        x_mov32_rr(a, R10, base_reg);
        x_imul_rri(a, R11, R10, (int32_t)sizeof(GsStr));
        x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, strs));
        x_mov_rm_sib(a, R10, R10, R11, 0, (int32_t)offsetof(GsStr, len));
        x_cvtsi2sd64(a, XMM0, R10);
        x_movq_rx(a, dst_reg, XMM0);
        j_dones[ndones++] = x_jmp_rel32(a);
        x_patch_rel32(a, j_is_obj, a->len);
    } else {
        j_slow1 = x_jnot_obj(a, base_reg, R10);
    }
    x_mov32_rr(a, R10, base_reg); /* zero-extend oid */
    x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));

    /* Special inline fast path for .length on OC_ARRAY */
    if (key == c->ctx->a_length) {
        x_movsx8_rm_sib(a, RCX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
        x_cmp32_ri(a, RCX, OC_ARRAY);
        size_t j_not_arr = x_jcc_rel32(a, CC_NE);
        x_mov32_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
        x_cvtsi2sd64(a, XMM0, R10);
        x_movq_rx(a, dst_reg, XMM0);
        j_dones[ndones++] = x_jmp_rel32(a);
        x_patch_rel32(a, j_not_arr, a->len);
    }

    /* Load IC pointer into RAX */
    x_mov_ri64(a, RAX, (uint64_t)(uintptr_t)ic);

    /* Fast path 1: OC_PLAIN contiguous 4-way polymorphic own-prop IC (hottest path first!) */
    x_movsx8_rm_sib(a, RCX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
    x_cmp32_ri(a, RCX, OC_PLAIN);
    size_t j_not_plain = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
    x_test_rr(a, R10, R10);
    size_t j_slow_seed = x_jcc_rel32(a, CC_NS);
    x_movsxd_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, first));
    x_test_rr(a, R8, R8);
    size_t j_plain_empty = x_jcc_rel32(a, CC_S); /* count == 0 -> straight to proto IC! */
    x_movsxd_rm_sib(a, RSI, R12, R11, 0, (int32_t)offsetof(GsObj, last));
    x_mov_rr(a, RCX, RSI);
    x_sub_rr(a, RCX, R8);
    x_add_ri(a, RCX, 1);
    x_movsxd_rm_sib(a, RDI, R12, R11, 0, (int32_t)offsetof(GsObj, count));
    x_cmp32_rr(a, RCX, RDI);
    size_t j_noncontig = x_jcc_rel32(a, CC_NE);

    /* Unrolled 4-way polymorphic off[0..3] probe */
    size_t j_to_plain_proto[4];
    int nto_pp = 0;
    for (int i = 0; i < 4; i++) {
        x_movsxd_rm(a, R9, RAX, (int32_t)offsetof(JitPropIC, off[0]) + i * 4);
        x_test_rr(a, R9, R9);
        j_to_plain_proto[nto_pp++] = x_jcc_rel32(a, CC_S); /* off[i] < 0 -> end of cached offsets */
        x_add_rr(a, R9, R8); /* p = first + off[i] */
        x_cmp32_rr(a, R9, RSI);
        size_t j_next_i1 = x_jcc_rel32(a, CC_G);
        x_imul_rri(a, R9, R9, (int32_t)sizeof(GsProp));
        x_movsxd_rm_sib(a, RCX, R13, R9, 0, (int32_t)offsetof(GsProp, key));
        x_cmp32_ri(a, RCX, key);
        size_t j_next_i2 = x_jcc_rel32(a, CC_NE);
        x_movzx8_rm_sib(a, RCX, R13, R9, 0, (int32_t)offsetof(GsProp, flags));
        x_test32_ri(a, RCX, PF_ACCESSOR | PF_DELETED);
        size_t j_next_i3 = x_jcc_rel32(a, CC_NE);
        x_mov_rm_sib(a, dst_reg, R13, R9, 0, (int32_t)offsetof(GsProp, v));
        j_dones[ndones++] = x_jmp_rel32(a);
        size_t next_lbl = a->len;
        x_patch_rel32(a, j_next_i1, next_lbl);
        x_patch_rel32(a, j_next_i2, next_lbl);
        x_patch_rel32(a, j_next_i3, next_lbl);
    }

    /* Plain object prototype IC check (when own prop not matched and count <= 4) */
    size_t plain_proto_lbl = a->len;
    for (int i = 0; i < nto_pp; i++) x_patch_rel32(a, j_to_plain_proto[i], plain_proto_lbl);
    x_cmp32_ri(a, RDI, 4);
    size_t j_slow_p1 = x_jcc_rel32(a, CC_G);
    /* Verify proto IC matches before scanning own props */
    x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, proto_ver));
    x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitPropIC, proto_ver));
    size_t j_slow_p2 = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, proto));
    x_movsxd_rm(a, RCX, RAX, (int32_t)offsetof(JitPropIC, proto));
    x_cmp32_rr(a, R10, RCX);
    size_t j_slow_p3 = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm(a, R9, RAX, (int32_t)offsetof(JitPropIC, proto_prop));
    x_test_rr(a, R9, R9);
    size_t j_slow_p4 = x_jcc_rel32(a, CC_S);
    /* Scan R8..RSI (1..4 own props) to confirm key is NOT shadowed */
    size_t scan_loop = a->len;
    x_imul_rri(a, R10, R8, (int32_t)sizeof(GsProp));
    x_movsxd_rm_sib(a, RCX, R13, R10, 0, (int32_t)offsetof(GsProp, key));
    x_cmp32_ri(a, RCX, key);
    size_t j_slow_shadow = x_jcc_rel32(a, CC_E);
    x_add_ri(a, R8, 1);
    x_cmp32_rr(a, R8, RSI);
    x_jcc_to(a, CC_LE, scan_loop);
    size_t j_to_proto_load = x_jmp_rel32(a);

    /* Fast path 1b: Small non-contiguous OC_PLAIN own-prop linked-list walk (count <= 6: trees, ASTs, VDOM!) */
    x_patch_rel32(a, j_noncontig, a->len);
    x_cmp32_ri(a, RDI, 6);
    size_t j_slow_noncontig = x_jcc_rel32(a, CC_G);
    /* R8 already holds o->first (>= 0) */
    size_t nc_loop = a->len;
    x_imul_rri(a, R9, R8, (int32_t)sizeof(GsProp));
    x_movsxd_rm_sib(a, RCX, R13, R9, 0, (int32_t)offsetof(GsProp, key));
    x_cmp32_ri(a, RCX, key);
    size_t j_nc_hit = x_jcc_rel32(a, CC_E);
    x_movsxd_rm_sib(a, R8, R13, R9, 0, (int32_t)offsetof(GsProp, next));
    x_test_rr(a, R8, R8);
    x_jcc_to(a, CC_NS, nc_loop);
    size_t j_nc_miss = x_jmp_rel32(a);
    x_patch_rel32(a, j_nc_hit, a->len);
    x_movzx8_rm_sib(a, RCX, R13, R9, 0, (int32_t)offsetof(GsProp, flags));
    x_test32_ri(a, RCX, PF_ACCESSOR | PF_DELETED);
    size_t j_nc_acc = x_jcc_rel32(a, CC_NE);
    x_mov_rm_sib(a, dst_reg, R13, R9, 0, (int32_t)offsetof(GsProp, v));
    j_dones[ndones++] = x_jmp_rel32(a);

    /* Fast path 2: Singleton object IC (Object.is, Math.*, Array.*, large OC_PLAIN, and ES module exports!) */
    size_t check_single_lbl = a->len;
    x_patch_rel32(a, j_not_plain, check_single_lbl);
    x_patch_rel32(a, j_slow_noncontig, check_single_lbl);
    x_patch_rel32(a, j_nc_miss, check_single_lbl);
    x_patch_rel32(a, j_nc_acc, check_single_lbl);
    x_mov32_rr(a, R10, base_reg);
    x_movsxd_rm(a, R9, RAX, (int32_t)offsetof(JitPropIC, single_obj));
    x_cmp32_rr(a, R9, R10);
    size_t j_not_single1 = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm(a, R9, RAX, (int32_t)offsetof(JitPropIC, single_prop));
    x_test_rr(a, R9, R9);
    size_t j_try_single_env = x_jcc_rel32(a, CC_S);
    x_imul_rri(a, R9, R9, (int32_t)sizeof(GsProp));
    x_movsxd_rm_sib(a, RCX, R13, R9, 0, (int32_t)offsetof(GsProp, key));
    x_cmp32_ri(a, RCX, key);
    size_t j_not_single3 = x_jcc_rel32(a, CC_NE);
    x_movzx8_rm_sib(a, RCX, R13, R9, 0, (int32_t)offsetof(GsProp, flags));
    x_test32_ri(a, RCX, PF_ACCESSOR | PF_DELETED);
    size_t j_not_single4 = x_jcc_rel32(a, CC_NE);
    x_mov_rm_sib(a, dst_reg, R13, R9, 0, (int32_t)offsetof(GsProp, v));
    j_dones[ndones++] = x_jmp_rel32(a);

    /* Fast path 2b: Non-configurable ES module live-binding env load (zero yield!) */
    x_patch_rel32(a, j_try_single_env, a->len);
    x_movsxd_rm(a, R9, RAX, (int32_t)offsetof(JitPropIC, single_env_idx));
    x_test_rr(a, R9, R9);
    size_t j_not_single2 = x_jcc_rel32(a, CC_S);
    x_mov_rm(a, RCX, RBX, (int32_t)offsetof(JitCtx, env_vals));
    x_mov_rm_sib(a, R10, RCX, R9, 3, 0);
    x_mov_ri64(a, RCX, PV_TDZ);
    x_cmp_rr(a, R10, RCX);
    size_t j_not_single5 = x_jcc_rel32(a, CC_E);
    x_mov_rr(a, dst_reg, R10);
    j_dones[ndones++] = x_jmp_rel32(a);

    /* Fast path 3: OC_ARRAY / OC_MAP / OC_SET / OC_FUNC prototype IC (when count == 0 && seed_idx < 0) */
    size_t not_single_lbl = a->len;
    x_patch_rel32(a, j_not_single1, not_single_lbl);
    x_patch_rel32(a, j_not_single2, not_single_lbl);
    x_patch_rel32(a, j_not_single3, not_single_lbl);
    x_patch_rel32(a, j_not_single4, not_single_lbl);
    x_patch_rel32(a, j_not_single5, not_single_lbl);
    x_movsx8_rm_sib(a, RCX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
    int key_is_non_index = (key >= 0 && key != c->ctx->a_length && jit_str_index_c(c->ctx, key) < 0);
    int key_ok_func = (key_is_non_index && key != c->ctx->a_prototype && key != c->ctx->a_name);
    size_t j_slow_cls1 = 0, j_slow_cls2 = 0, j_slow_cls3 = 0, j_slow_cls4 = 0, j_slow_cls5 = 0;
    if (key_is_non_index) {
        x_cmp32_ri(a, RCX, OC_ARRAY);
        size_t j_is_ok1 = x_jcc_rel32(a, CC_E);
        x_cmp32_ri(a, RCX, OC_MAP);
        size_t j_is_ok2 = x_jcc_rel32(a, CC_E);
        size_t j_is_ok3 = 0;
        if (key_ok_func) {
            x_cmp32_ri(a, RCX, OC_FUNC);
            j_is_ok3 = x_jcc_rel32(a, CC_E);
        }
        x_cmp32_ri(a, RCX, OC_SET);
        j_slow_cls1 = x_jcc_rel32(a, CC_NE);
        size_t ok_cls = a->len;
        x_patch_rel32(a, j_is_ok1, ok_cls);
        x_patch_rel32(a, j_is_ok2, ok_cls);
        if (key_ok_func) x_patch_rel32(a, j_is_ok3, ok_cls);
        x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, count));
        x_test_rr(a, R10, R10);
        j_slow_cls2 = x_jcc_rel32(a, CC_NE);
        x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
        x_test_rr(a, R10, R10);
        j_slow_cls3 = x_jcc_rel32(a, CC_NS);
    } else {
        j_slow_cls1 = x_jmp_rel32(a);
    }

    /* Empty-own-props proto IC check (reached by plain_empty or OC_ARRAY/MAP/SET) */
    x_patch_rel32(a, j_plain_empty, a->len);
    x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, proto_ver));
    x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitPropIC, proto_ver));
    j_slow_cls4 = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, proto));
    x_movsxd_rm(a, RCX, RAX, (int32_t)offsetof(JitPropIC, proto));
    x_cmp32_rr(a, R10, RCX);
    j_slow_cls5 = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm(a, R9, RAX, (int32_t)offsetof(JitPropIC, proto_prop));
    x_test_rr(a, R9, R9);
    size_t j_slow_p5 = x_jcc_rel32(a, CC_S);

    /* Shared prototype property load (R9 = proto_prop >= 0) */
    x_patch_rel32(a, j_to_proto_load, a->len);
    x_imul_rri(a, R9, R9, (int32_t)sizeof(GsProp));
    x_movzx8_rm_sib(a, RCX, R13, R9, 0, (int32_t)offsetof(GsProp, flags));
    x_test32_ri(a, RCX, PF_ACCESSOR | PF_DELETED);
    size_t j_slow_p6 = x_jcc_rel32(a, CC_NE);
    x_mov_rm_sib(a, dst_reg, R13, R9, 0, (int32_t)offsetof(GsProp, v));
    j_dones[ndones++] = x_jmp_rel32(a);

    /* Slow path -> jit_h_get_prop(ctx, ic, base_pv, key, abs_pc) */
    size_t slow_lbl = a->len;
    x_patch_rel32(a, j_slow1, slow_lbl);
    x_patch_rel32(a, j_slow_seed, slow_lbl);
    x_patch_rel32(a, j_slow_p1, slow_lbl);
    x_patch_rel32(a, j_slow_p2, slow_lbl);
    x_patch_rel32(a, j_slow_p3, slow_lbl);
    x_patch_rel32(a, j_slow_p4, slow_lbl);
    x_patch_rel32(a, j_slow_shadow, slow_lbl);
    x_patch_rel32(a, j_slow_cls1, slow_lbl);
    if (key_is_non_index) {
        x_patch_rel32(a, j_slow_cls2, slow_lbl);
        x_patch_rel32(a, j_slow_cls3, slow_lbl);
    }
    x_patch_rel32(a, j_slow_cls4, slow_lbl);
    x_patch_rel32(a, j_slow_cls5, slow_lbl);
    x_patch_rel32(a, j_slow_p5, slow_lbl);
    x_patch_rel32(a, j_slow_p6, slow_lbl);

    x_mov_rr(a, RDX, base_reg);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
    x_mov_ri64(a, RCX, (uint64_t)(int64_t)key);
    x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
    x_call_abs(a, (const void *)jit_h_get_prop);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
    x_mov_rr(a, dst_reg, RAX);

    for (int i = 0; i < ndones; i++) x_patch_rel32(a, j_dones[i], a->len);
}

/* Emit inline 4-way polymorphic fast path for OC_PLAIN own prop set, falling back to jit_h_set_prop */
static void c_emit_set_prop(Comp *c, int base_reg, int val_reg, int32_t key, int32_t abs_pc) {
    AsmBuf *a = c->a;
    JitPropIC *ic = jit_alloc_prop_ic(c->ctx);
    if (ic) {
        size_t j_s1 = x_jnot_obj(a, base_reg, R10);
        x_mov32_rr(a, R10, base_reg);
        x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
        x_movsx8_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
        x_cmp32_ri(a, R10, OC_PLAIN);
        size_t j_s2 = x_jcc_rel32(a, CC_NE);
        x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
        x_test_rr(a, R10, R10);
        size_t j_s3 = x_jcc_rel32(a, CC_NS);
        x_movsxd_rm_sib(a, RSI, R12, R11, 0, (int32_t)offsetof(GsObj, first));
        x_test_rr(a, RSI, RSI);
        size_t j_s5 = x_jcc_rel32(a, CC_S);
        x_movsxd_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, last));
        x_mov_rr(a, RAX, R8);
        x_sub_rr(a, RAX, RSI);
        x_add_ri(a, RAX, 1);
        x_movsxd_rm_sib(a, RDI, R12, R11, 0, (int32_t)offsetof(GsObj, count));
        x_cmp32_rr(a, RAX, RDI);
        size_t j_s6 = x_jcc_rel32(a, CC_NE);
        x_mov_ri64(a, R11, (uint64_t)(uintptr_t)ic);

        size_t j_dones[4], j_miss_s[4];
        int nd = 0, nm = 0;
        for (int i = 0; i < 4; i++) {
            x_movsxd_rm(a, R9, R11, (int32_t)offsetof(JitPropIC, off[0]) + i * 4);
            x_test_rr(a, R9, R9);
            j_miss_s[nm++] = x_jcc_rel32(a, CC_S);
            x_add_rr(a, R9, RSI); /* p = first + off[i] */
            x_cmp32_rr(a, R9, R8);
            size_t j_ni1 = x_jcc_rel32(a, CC_G);
            x_imul_rri(a, R9, R9, (int32_t)sizeof(GsProp));
            x_movsxd_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, key));
            x_cmp32_ri(a, RAX, key);
            size_t j_ni2 = x_jcc_rel32(a, CC_NE);
            x_movzx8_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, flags));
            x_and_ri(a, RAX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
            x_cmp32_ri(a, RAX, PF_WRITE);
            size_t j_ni3 = x_jcc_rel32(a, CC_NE);
            x_mov_mr_sib(a, R13, R9, 0, (int32_t)offsetof(GsProp, v), val_reg);
            j_dones[nd++] = x_jmp_rel32(a);
            size_t nl = a->len;
            x_patch_rel32(a, j_ni1, nl); x_patch_rel32(a, j_ni2, nl); x_patch_rel32(a, j_ni3, nl);
        }

        size_t sl = a->len;
        x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl); x_patch_rel32(a, j_s3, sl);
        x_patch_rel32(a, j_s5, sl); x_patch_rel32(a, j_s6, sl);
        for (int i = 0; i < nm; i++) x_patch_rel32(a, j_miss_s[i], sl);
        /* jit_h_set_prop(ctx, ic, base_pv, key, val_pv, strict, abs_pc) */
        x_mov_rr(a, R8, val_reg);
        x_mov_rr(a, RDX, base_reg);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
        x_mov_ri64(a, RCX, (uint64_t)(int64_t)key);
        x_mov_ri64(a, R9, (uint64_t)c->strict);
        x_sub_ri(a, RSP, 16);
        x_mov32_mi(a, RSP, 0, abs_pc);
        x_call_abs(a, (const void *)jit_h_set_prop);
        x_add_ri(a, RSP, 16);
        x_reload_arenas(a);
        c_check_exc(c, RAX);
        for (int i = 0; i < nd; i++) x_patch_rel32(a, j_dones[i], a->len);
        return;
    }
    x_mov_rr(a, R8, val_reg);
    x_mov_rr(a, RDX, base_reg);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, JIT_REQ_SET_PROP);
    x_mov_ri64(a, RCX, (uint64_t)(int64_t)key);
    x_mov_ri64(a, R9, (uint64_t)c->strict);
    x_sub_ri(a, RSP, 16);
    x_mov32_mi(a, RSP, 0, abs_pc);
    x_call_abs(a, (const void *)jit_h_yield_simple);
    x_add_ri(a, RSP, 16);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
}

/* Emit inline 4-way polymorphic fast path for OP_ADD_PROP_POP (obj.prop += rhs_num) */
static void c_emit_add_prop_pop(Comp *c, int base_reg, int rhs_reg, int32_t key, int32_t abs_pc) {
    AsmBuf *a = c->a;
    JitPropIC *ic = jit_alloc_prop_ic(c->ctx);
    /* base_reg=RDX, rhs_reg=RCX — keep both intact before slow path! */
    if (ic) {
        size_t j_s0 = x_jnot_num(a, rhs_reg, R10);
        size_t j_s1 = x_jnot_obj(a, base_reg, R10);
        x_mov32_rr(a, R10, base_reg);
        x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
        x_movsx8_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
        x_cmp32_ri(a, R10, OC_PLAIN);
        size_t j_s2 = x_jcc_rel32(a, CC_NE);
        x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
        x_test_rr(a, R10, R10);
        size_t j_s3 = x_jcc_rel32(a, CC_NS);
        x_movsxd_rm_sib(a, RSI, R12, R11, 0, (int32_t)offsetof(GsObj, first));
        x_test_rr(a, RSI, RSI);
        size_t j_s4 = x_jcc_rel32(a, CC_S);
        x_movsxd_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, last));
        x_mov_rr(a, RAX, R8);
        x_sub_rr(a, RAX, RSI);
        x_add_ri(a, RAX, 1);
        x_movsxd_rm_sib(a, RDI, R12, R11, 0, (int32_t)offsetof(GsObj, count));
        x_cmp32_rr(a, RAX, RDI);
        size_t j_s5 = x_jcc_rel32(a, CC_NE);
        x_mov_ri64(a, R11, (uint64_t)(uintptr_t)ic);

        size_t j_dones[4], j_miss[4], j_notnum[4];
        int nd = 0, nm = 0, nn = 0;
        for (int i = 0; i < 4; i++) {
            x_movsxd_rm(a, R9, R11, (int32_t)offsetof(JitPropIC, off[0]) + i * 4);
            x_test_rr(a, R9, R9);
            j_miss[nm++] = x_jcc_rel32(a, CC_S);
            x_add_rr(a, R9, RSI);
            x_cmp32_rr(a, R9, R8);
            size_t j_ni1 = x_jcc_rel32(a, CC_G);
            x_imul_rri(a, R9, R9, (int32_t)sizeof(GsProp));
            x_movsxd_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, key));
            x_cmp32_ri(a, RAX, key);
            size_t j_ni2 = x_jcc_rel32(a, CC_NE);
            x_movzx8_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, flags));
            x_and_ri(a, RAX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
            x_cmp32_ri(a, RAX, PF_WRITE);
            size_t j_ni3 = x_jcc_rel32(a, CC_NE);
            x_mov_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, v));
            j_notnum[nn++] = x_jnot_num(a, RAX, R10);
            x_movq_xr(a, XMM0, RAX);
            x_movq_xr(a, XMM1, rhs_reg);
            x_addsd(a, XMM0, XMM1);
            x_box_f64_canon(a, RAX, XMM0);
            x_mov_mr_sib(a, R13, R9, 0, (int32_t)offsetof(GsProp, v), RAX);
            j_dones[nd++] = x_jmp_rel32(a);
            size_t nl = a->len;
            x_patch_rel32(a, j_ni1, nl); x_patch_rel32(a, j_ni2, nl); x_patch_rel32(a, j_ni3, nl);
        }

        size_t sl = a->len;
        x_patch_rel32(a, j_s0, sl); x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
        x_patch_rel32(a, j_s3, sl); x_patch_rel32(a, j_s4, sl); x_patch_rel32(a, j_s5, sl);
        for (int i = 0; i < nm; i++) x_patch_rel32(a, j_miss[i], sl);
        for (int i = 0; i < nn; i++) x_patch_rel32(a, j_notnum[i], sl);
        x_mov_rr(a, R8, rhs_reg);
        x_mov_rr(a, RDX, base_reg);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
        x_mov_ri64(a, RCX, (uint64_t)(int64_t)key);
        x_mov_ri64(a, R9, (uint64_t)c->strict);
        x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
        x_call_abs(a, (const void *)jit_h_add_prop_pop);
        x_add_ri(a, RSP, 16);
        x_reload_arenas(a);
        c_check_exc(c, RAX);
        for (int i = 0; i < nd; i++) x_patch_rel32(a, j_dones[i], a->len);
        return;
    }
    x_mov_rr(a, R8, rhs_reg);
    x_mov_rr(a, RDX, base_reg);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, 0);
    x_mov_ri64(a, RCX, (uint64_t)(int64_t)key);
    x_mov_ri64(a, R9, (uint64_t)c->strict);
    x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
    x_call_abs(a, (const void *)jit_h_add_prop_pop);
    x_add_ri(a, RSP, 16);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
}

/* Emit inline dense OC_ARRAY element get, falling back to jit_h_get_elem */
static void c_emit_get_elem(Comp *c, int base_reg, int idx_reg, int32_t abs_pc, int dst_reg) {
    AsmBuf *a = c->a;
    size_t j_s1 = x_jnot_obj(a, base_reg, R10);
    size_t j_s2 = x_jnot_num(a, idx_reg, R10);
    x_movq_xr(a, XMM0, idx_reg);
    x_cvttsd2si64(a, R9, XMM0);
    x_cvtsi2sd64(a, XMM1, R9);
    x_ucomisd(a, XMM0, XMM1);
    size_t j_s3 = x_jcc_rel32(a, CC_NE);
    size_t j_s4 = x_jcc_rel32(a, CC_P);
    /* R9 = idx; check R9 >= 0 */
    x_test_rr(a, R9, R9);
    size_t j_s5 = x_jcc_rel32(a, CC_S);
    x_mov32_rr(a, R10, base_reg);
    x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
    x_movsx8_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
    x_cmp32_ri(a, R10, OC_ARRAY);
    size_t j_s6 = x_jcc_rel32(a, CC_NE);
    x_mov32_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
    x_cmp_rr(a, R9, R10);
    size_t j_s7 = x_jcc_rel32(a, CC_AE); /* idx >= el_len -> slow */
    x_mov32_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, el_cap));
    x_cmp_rr(a, R10, R8);
    size_t j_s8 = x_jcc_rel32(a, CC_A);  /* el_len > el_cap (compact) -> slow */
    x_mov32_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, el_start));
    x_add_rr(a, R10, R9);
    x_mov_rm_sib(a, RAX, R14, R10, 3, 0);
    x_mov_ri64(a, R10, PV_HOLE);
    x_cmp_rr(a, RAX, R10);
    size_t j_s9 = x_jcc_rel32(a, CC_E);
    x_mov_rr(a, dst_reg, RAX);
    size_t j_done = x_jmp_rel32(a);

    size_t sl = a->len;
    x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl); x_patch_rel32(a, j_s3, sl);
    x_patch_rel32(a, j_s4, sl); x_patch_rel32(a, j_s5, sl); x_patch_rel32(a, j_s6, sl);
    x_patch_rel32(a, j_s7, sl); x_patch_rel32(a, j_s8, sl); x_patch_rel32(a, j_s9, sl);
    x_mov_rr(a, RDX, idx_reg);
    x_mov_rr(a, RSI, base_reg);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
    x_call_abs(a, (const void *)jit_h_get_elem);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
    x_mov_rr(a, dst_reg, RAX);
    x_patch_rel32(a, j_done, a->len);
}

/* Emit inline dense OC_ARRAY element set, falling back to jit_h_set_elem */
static void c_emit_set_elem(Comp *c, int base_reg, int idx_reg, int val_reg, int32_t abs_pc) {
    AsmBuf *a = c->a;
    size_t j_s1 = x_jnot_obj(a, base_reg, R10);
    size_t j_s2 = x_jnot_num(a, idx_reg, R10);
    x_movq_xr(a, XMM0, idx_reg);
    x_cvttsd2si64(a, R9, XMM0);
    x_cvtsi2sd64(a, XMM1, R9);
    x_ucomisd(a, XMM0, XMM1);
    size_t j_s3 = x_jcc_rel32(a, CC_NE);
    size_t j_s4 = x_jcc_rel32(a, CC_P);
    x_test_rr(a, R9, R9);
    size_t j_s5 = x_jcc_rel32(a, CC_S);
    x_mov32_rr(a, R10, base_reg);
    x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
    x_movsx8_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
    x_cmp32_ri(a, R10, OC_ARRAY);
    size_t j_s6 = x_jcc_rel32(a, CC_NE);
    /* count == 0 && seed_idx < 0 && pv_k(pv) != VK_BOOL */
    x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, count));
    x_test_rr(a, R10, R10);
    size_t j_s7 = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
    x_test_rr(a, R10, R10);
    size_t j_s8 = x_jcc_rel32(a, CC_NS);
    x_mov_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, pv));
    x_shr_ri(a, R10, 32);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_BOOL);
    size_t j_s9 = x_jcc_rel32(a, CC_E);
    /* idx < el_len && el_len <= el_cap && els[el_start + idx] != PV_HOLE */
    x_mov32_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
    x_cmp_rr(a, R9, R10);
    size_t j_s10 = x_jcc_rel32(a, CC_AE);
    x_mov32_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, el_cap));
    x_cmp_rr(a, R10, R8);
    size_t j_s11 = x_jcc_rel32(a, CC_A);
    x_mov32_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, el_start));
    x_add_rr(a, R10, R9);
    x_mov_rm_sib(a, RAX, R14, R10, 3, 0);
    x_mov_ri64(a, R8, PV_HOLE);
    x_cmp_rr(a, RAX, R8);
    size_t j_s12 = x_jcc_rel32(a, CC_E);
    x_mov_mr_sib(a, R14, R10, 3, 0, val_reg);
    size_t j_done = x_jmp_rel32(a);

    size_t sl = a->len;
    x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl); x_patch_rel32(a, j_s3, sl);
    x_patch_rel32(a, j_s4, sl); x_patch_rel32(a, j_s5, sl); x_patch_rel32(a, j_s6, sl);
    x_patch_rel32(a, j_s7, sl); x_patch_rel32(a, j_s8, sl); x_patch_rel32(a, j_s9, sl);
    x_patch_rel32(a, j_s10, sl); x_patch_rel32(a, j_s11, sl); x_patch_rel32(a, j_s12, sl);
    x_mov_rr(a, RCX, val_reg);
    x_mov_rr(a, RDX, idx_reg);
    x_mov_rr(a, RSI, base_reg);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, R8, (uint64_t)c->strict);
    x_mov_ri64(a, R9, (uint64_t)(int64_t)abs_pc);
    x_call_abs(a, (const void *)jit_h_set_elem);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
    x_patch_rel32(a, j_done, a->len);
}

/* Emit inline global variable IC get (both kind==2 global prop & kind==1 global lexical), falling back to jit_h_get_global */
static void c_emit_get_global(Comp *c, int32_t name, int32_t abs_pc, int dst_reg) {
    AsmBuf *a = c->a;
    JitGlobalIC *ic = jit_alloc_global_ic(c->ctx);
    if (ic) {
        x_mov_ri64(a, RAX, (uint64_t)(uintptr_t)ic);
        x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, world));
        x_test32_ri(a, R10, 255);
        size_t j_s1 = x_jcc_rel32(a, CC_NE);
        x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, world));
        size_t j_s2 = x_jcc_rel32(a, CC_NE);
        x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, proto_ver));
        x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, ver));
        size_t j_s3 = x_jcc_rel32(a, CC_NE);
        x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, kind));
        x_cmp32_ri(a, R10, 2);
        size_t j_not_k2 = x_jcc_rel32(a, CC_NE);
        /* kind == 2: global object prop */
        x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, idx));
        x_imul_rri(a, R10, R10, (int32_t)sizeof(GsProp));
        x_movsxd_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, key));
        x_cmp32_ri(a, R11, name);
        size_t j_s5 = x_jcc_rel32(a, CC_NE);
        x_movzx8_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, flags));
        x_test32_ri(a, R11, PF_ACCESSOR | PF_DELETED);
        size_t j_s6 = x_jcc_rel32(a, CC_NE);
        x_mov_rm_sib(a, dst_reg, R13, R10, 0, (int32_t)offsetof(GsProp, v));
        size_t j_done1 = x_jmp_rel32(a);

        /* kind == 1: global lexical let/const in env_vals[ic->idx] */
        x_patch_rel32(a, j_not_k2, a->len);
        x_cmp32_ri(a, R10, 1);
        size_t j_s4 = x_jcc_rel32(a, CC_NE);
        x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, idx));
        x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
        x_mov_rm_sib(a, R10, R11, R10, 3, 0);
        x_mov_ri64(a, R11, PV_TDZ);
        x_cmp_rr(a, R10, R11);
        size_t j_s7 = x_jcc_rel32(a, CC_E);
        x_mov_rr(a, dst_reg, R10);
        size_t j_done2 = x_jmp_rel32(a);

        size_t sl = a->len;
        x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl); x_patch_rel32(a, j_s3, sl);
        x_patch_rel32(a, j_s4, sl); x_patch_rel32(a, j_s5, sl); x_patch_rel32(a, j_s6, sl);
        x_patch_rel32(a, j_s7, sl);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
        x_mov_ri64(a, RDX, (uint64_t)(int64_t)name);
        x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
        x_call_abs(a, (const void *)jit_h_get_global);
        x_reload_arenas(a);
        c_check_exc(c, RAX);
        x_mov_rr(a, dst_reg, RAX);
        x_patch_rel32(a, j_done1, a->len);
        x_patch_rel32(a, j_done2, a->len);
        return;
    }
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, JIT_REQ_GET_GLOBAL);
    x_mov_ri64(a, RDX, (uint64_t)(int64_t)name);
    x_mov_rm(a, RCX, RBX, (int32_t)offsetof(JitCtx, world));
    x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
    x_mov_ri64(a, R9, 0);
    x_sub_ri(a, RSP, 16);
    x_mov32_mi(a, RSP, 0, abs_pc);
    x_call_abs(a, (const void *)jit_h_yield_simple);
    x_add_ri(a, RSP, 16);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
    x_mov_rr(a, dst_reg, RAX);
}

/* Emit inline global variable IC set (both kind==1 global lexical & kind==2 writable global prop) */
static void c_emit_set_global(Comp *c, int32_t name, int32_t mode, int val_reg, int32_t abs_pc) {
    AsmBuf *a = c->a;
    JitGlobalIC *ic = jit_alloc_global_ic(c->ctx);
    /* val_reg = RCX (keep intact before slow path!) */
    if (ic) {
        x_mov_ri64(a, RAX, (uint64_t)(uintptr_t)ic);
        x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, world));
        x_test32_ri(a, R10, 255);
        size_t j_s1 = x_jcc_rel32(a, CC_NE);
        x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, world));
        size_t j_s2 = x_jcc_rel32(a, CC_NE);
        x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, proto_ver));
        x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, ver));
        size_t j_s3 = x_jcc_rel32(a, CC_NE);
        x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, kind));
        x_cmp32_ri(a, R10, 1);
        size_t j_not_k1 = x_jcc_rel32(a, CC_NE);
        /* kind == 1: mutable global lexical slot in env_vals[idx] (verify != PV_TDZ) */
        x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, idx));
        x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
        x_mov_rm_sib(a, R9, R11, R10, 3, 0);
        x_mov_ri64(a, R8, PV_TDZ);
        x_cmp_rr(a, R9, R8);
        size_t j_s4 = x_jcc_rel32(a, CC_E);
        x_mov_mr_sib(a, R11, R10, 3, 0, val_reg);
        size_t j_done1 = x_jmp_rel32(a);

        /* kind == 2: writable global object data prop */
        x_patch_rel32(a, j_not_k1, a->len);
        x_cmp32_ri(a, R10, 2);
        size_t j_s5 = x_jcc_rel32(a, CC_NE);
        x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, idx));
        x_imul_rri(a, R10, R10, (int32_t)sizeof(GsProp));
        x_movsxd_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, key));
        x_cmp32_ri(a, R11, name);
        size_t j_s6 = x_jcc_rel32(a, CC_NE);
        x_movzx8_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, flags));
        x_and_ri(a, R11, PF_WRITE | PF_ACCESSOR | PF_DELETED);
        x_cmp32_ri(a, R11, PF_WRITE);
        size_t j_s7 = x_jcc_rel32(a, CC_NE);
        x_mov_mr_sib(a, R13, R10, 0, (int32_t)offsetof(GsProp, v), val_reg);
        size_t j_done2 = x_jmp_rel32(a);

        size_t sl = a->len;
        x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl); x_patch_rel32(a, j_s3, sl);
        x_patch_rel32(a, j_s4, sl); x_patch_rel32(a, j_s5, sl); x_patch_rel32(a, j_s6, sl);
        x_patch_rel32(a, j_s7, sl);
        /* jit_h_set_global(ctx, ic, name, val_pv, mode, strict, abs_pc) */
        x_mov_rr(a, RCX, val_reg);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
        x_mov_ri64(a, RDX, (uint64_t)(int64_t)name);
        x_mov_ri64(a, R8, (uint64_t)(int64_t)mode);
        x_mov_ri64(a, R9, (uint64_t)c->strict);
        x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
        x_call_abs(a, (const void *)jit_h_set_global);
        x_add_ri(a, RSP, 16);
        x_reload_arenas(a);
        c_check_exc(c, RAX);
        x_patch_rel32(a, j_done1, a->len);
        x_patch_rel32(a, j_done2, a->len);
        return;
    }
    x_mov_rr(a, RCX, val_reg);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, JIT_REQ_SET_GLOBAL);
    x_mov_ri64(a, RDX, (uint64_t)(int64_t)name);
    x_mov_ri64(a, R8, (uint64_t)(int64_t)mode);
    x_mov_rm(a, R9, RBX, (int32_t)offsetof(JitCtx, world));
    x_sub_ri(a, RSP, 32);
    x_mov_ri64(a, RAX, (uint64_t)c->strict); x_mov_mr(a, RSP, 0, RAX);
    x_mov_ri64(a, RAX, 0); x_mov_mr(a, RSP, 8, RAX);
    x_mov32_mi(a, RSP, 16, abs_pc);
    x_call_abs(a, (const void *)jit_h_yield_6);
    x_add_ri(a, RSP, 32);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
}

/* Emit inline truthiness jump (jump to target_pc if truthy == jump_if_true) */
static void c_emit_cond_jump(Comp *c, int val_reg, int jump_if_true, int32_t target_pc) {
    AsmBuf *a = c->a;
    /* Fast paths for bool, undef/null, obj, num; fallback to jit_h_truthy for str/big */
    x_mov_rr(a, R10, val_reg);
    x_shr_ri(a, R10, 32);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_BASE);
    size_t j_is_tag = x_jcc_rel32(a, CC_AE);
    /* Number: truthy iff d != 0.0 && d == d */
    x_movq_xr(a, XMM0, val_reg);
    x_mov_ri64(a, R10, 0);
    x_movq_xr(a, XMM1, R10);
    x_ucomisd(a, XMM0, XMM1);
    if (jump_if_true) {
        /* jump if != 0 && !NaN -> if P skip, if E skip, else jump */
        size_t j_f1 = x_jcc_rel32(a, CC_P);
        size_t j_f2 = x_jcc_rel32(a, CC_E);
        c_add_fixup(c, x_jmp_rel32(a), target_pc);
        x_patch_rel32(a, j_f1, a->len);
        x_patch_rel32(a, j_f2, a->len);
    } else {
        /* jump if == 0 || NaN -> jp or je */
        c_add_fixup(c, x_jcc_rel32(a, CC_P), target_pc);
        c_add_fixup(c, x_jcc_rel32(a, CC_E), target_pc);
    }
    size_t j_num_done = x_jmp_rel32(a);

    x_patch_rel32(a, j_is_tag, a->len);
    /* Tagged value: check VK_BOOL first (most common) */
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_BOOL);
    size_t j_not_bool = x_jcc_rel32(a, CC_NE);
    x_test32_ri(a, val_reg, 1);
    c_add_fixup(c, x_jcc_rel32(a, jump_if_true ? CC_NE : CC_E), target_pc);
    size_t j_bool_done = x_jmp_rel32(a);

    x_patch_rel32(a, j_not_bool, a->len);
    /* VK_OBJ -> always truthy */
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
    size_t j_not_obj = x_jcc_rel32(a, CC_NE);
    if (jump_if_true) c_add_fixup(c, x_jmp_rel32(a), target_pc);
    size_t j_obj_done = x_jmp_rel32(a);

    x_patch_rel32(a, j_not_obj, a->len);
    /* VK_UNDEF or VK_NULL -> always falsy */
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
    size_t j_other = x_jcc_rel32(a, CC_A);
    if (!jump_if_true) c_add_fixup(c, x_jmp_rel32(a), target_pc);
    size_t j_null_done = x_jmp_rel32(a);

    x_patch_rel32(a, j_other, a->len);
    x_mov_rr(a, RSI, val_reg);
    x_mov_rr(a, RDI, RBX);
    x_call_abs(a, (const void *)jit_h_truthy);
    x_reload_arenas(a);
    x_test_rr(a, RAX, RAX);
    c_add_fixup(c, x_jcc_rel32(a, jump_if_true ? CC_NE : CC_E), target_pc);

    size_t done = a->len;
    x_patch_rel32(a, j_num_done, done);
    x_patch_rel32(a, j_bool_done, done);
    x_patch_rel32(a, j_obj_done, done);
    x_patch_rel32(a, j_null_done, done);
}

/* Emit bitop helper: to_int32(reg_val -> dst_32) with fast path + slow fallback (preserves R8 if dst != R8!) */
static void c_emit_to_int32_from_f64(Comp *c, int xmm, int dst) {
    AsmBuf *a = c->a;
    x_cvttsd2si64(a, dst, xmm);
    x_mov_ri64(a, R11, 0x8000000000000000ULL);
    x_cmp_rr(a, dst, R11);
    size_t j_ok = x_jcc_rel32(a, CC_NE);
    if (dst != R8) { x_push(a, R8); x_sub_ri(a, RSP, 8); }
    if (xmm != XMM0) { e8(a, 0xF2); rex_opt(a, 0, XMM0, xmm); e8(a, 0x0F); e8(a, 0x10); modrm_reg(a, XMM0, xmm); }
    x_call_abs(a, (const void *)jit_to_int32_slow);
    if (dst != R8) { x_add_ri(a, RSP, 8); x_pop(a, R8); }
    x_mov_rr(a, dst, RAX);
    x_patch_rel32(a, j_ok, a->len);
}

/* Emit a single shared megamorphic OC_FUNC lookup leaf stub once per process (~60 bytes total).
 * Input:  rbx=ctx, r12=objs, r11=fobj*sizeof(GsObj), rax=tmpl, rdi=fobj (preserved)
 * Output: r11=entry or NULL; clobbers r8, r9, r10, r11, flags. */
static void *jit_ensure_mega_stub(JitCtx *ctx) {
    if (ctx->mega_stub) return ctx->mega_stub;
    AsmBuf mb;
    ab_init(&mb, 256);
    AsmBuf *a = &mb;
    x_mov_rm_sib(a, R9, R12, R11, 0, (int32_t)offsetof(GsObj, pv));
    x_and_ri(a, R9, 0x7FFFFFFF);
    x_cmp_rm(a, R9, RBX, (int32_t)offsetof(JitCtx, world));
    size_t j1 = x_jcc_rel32(a, CC_NE);
    x_cmp_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, funcs_cap));
    size_t j3 = x_jcc_rel32(a, CC_AE);
    x_imul_rri(a, R8, RAX, (int32_t)sizeof(GsTmpl));
    x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, tmpls));
    x_movzx8_rm_sib(a, R9, R10, R8, 0, (int32_t)offsetof(GsTmpl, flags));
    x_test32_ri(a, R9, TF_GEN | TF_ASYNC | TF_CTOR);
    size_t j4 = x_jcc_rel32(a, CC_NE);
    x_imul_rri(a, R8, RAX, (int32_t)sizeof(JitFunc));
    x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, funcs));
    x_movsx8_rm_sib(a, R9, R10, R8, 0, (int32_t)offsetof(JitFunc, status));
    x_cmp32_ri(a, R9, 1);
    size_t j5 = x_jcc_rel32(a, CC_NE);
    x_mov_rm_sib(a, R11, R10, R8, 0, (int32_t)offsetof(JitFunc, entry));
    x_ret(a);
    size_t fail = a->len;
    x_patch_rel32(a, j1, fail); x_patch_rel32(a, j3, fail);
    x_patch_rel32(a, j4, fail); x_patch_rel32(a, j5, fail);
    x_mov_ri64(a, R11, 0);
    x_ret(a);
    void *code = (!mb.oom) ? jit_publish_code(ctx, mb.buf, mb.len) : NULL;
    ab_free(&mb);
    ctx->mega_stub = code;
    return code;
}

/* Emit inline Call IC (direct JIT-to-JIT call + Object.is + Array.push + fallback) */
static void c_emit_call(Comp *c, int32_t sp, int32_t argc, int32_t abs_pc, int32_t rel_pc) {
    AsmBuf *a = c->a;
    int32_t fn_slot = sp - argc - 2;
    int32_t this_slot = sp - argc - 1;
    JitCallIC *ic = jit_alloc_call_ic(c->ctx);
    c_record_call_ic(c, rel_pc, ic);
    void *mega_stub = jit_ensure_mega_stub(c->ctx);

    /* Fast inline path for Object.is(a, b), Array.push, Math.*, and direct JIT-to-JIT calls (argc <= 8)! */
    size_t j_done = 0;
    int has_done = 0;
    if (ic && argc <= 8) {
        /* Ultra-fast monomorphic check: callee_pv == ic->fobj_pv && ctx->world == ic->world */
        x_mov_rm(a, RDI, RBP, c_stk_off(c, fn_slot));
        x_mov_ri64(a, R10, (uint64_t)(uintptr_t)ic);
        x_cmp_rm(a, RDI, R10, (int32_t)offsetof(JitCallIC, fobj_pv));
        size_t j_mm1 = x_jcc_rel32(a, CC_NE);
        x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, world));
        x_cmp_rm(a, RAX, R10, (int32_t)offsetof(JitCallIC, world));
        size_t j_mm2 = x_jcc_rel32(a, CC_NE);
        x_mov32_rr(a, RDI, RDI);
        x_mov_rm(a, R11, R10, (int32_t)offsetof(JitCallIC, entry));
        size_t j_mono_ok = x_jmp_rel32(a);

        /* Polymorphic closure fallback (same template, different closure object) */
        size_t poly_lbl = a->len;
        x_patch_rel32(a, j_mm1, poly_lbl);
        x_patch_rel32(a, j_mm2, poly_lbl);
        size_t j_s1 = x_jnot_obj(a, RDI, RAX);
        x_mov32_rr(a, RDI, RDI); /* RDI = fobj */
        x_imul_rri(a, R11, RDI, (int32_t)sizeof(GsObj));
        /* Check OC_FUNC matching ic->tmpl && fn_world == ctx->world && ic->entry != NULL */
        x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
        x_cmp32_ri(a, RAX, OC_FUNC);
        size_t j_not_func = x_jcc_rel32(a, CC_NE);
        x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, a)); /* tmpl */
        x_movsxd_rm(a, R9, R10, (int32_t)offsetof(JitCallIC, tmpl));
        x_cmp_rr(a, RAX, R9);
        size_t j_mega = x_jcc_rel32(a, CC_NE);
        /* Check world match using R11 (already fobj * sizeof(GsObj)!) BEFORE loading entry into R11! */
        x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, pv));
        x_and_ri(a, RAX, 0x7FFFFFFF);
        x_cmp_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, world));
        size_t j_s4 = x_jcc_rel32(a, CC_NE);
        x_mov_rm(a, R11, R10, (int32_t)offsetof(JitCallIC, entry));
        x_test_rr(a, R11, R11);
        size_t j_s3 = x_jcc_rel32(a, CC_E);

        /* Direct JIT-to-JIT call! RDI=fobj, RSI=this, RDX=a0, RCX=a1, R8=a2, R9=argc (+ stack a3..a7) */
        size_t call_lbl = a->len;
        x_patch_rel32(a, j_mono_ok, call_lbl);
        int32_t extra_bytes = (argc > 3) ? (((argc - 3) * 8 + 15) & ~15) : 0;
        if (extra_bytes > 0) {
            x_sub_ri(a, RSP, extra_bytes);
            for (int32_t i = 3; i < argc; i++) {
                x_mov_rm(a, RAX, RBP, c_stk_off(c, this_slot + 1 + i));
                x_mov_mr(a, RSP, (i - 3) * 8, RAX);
            }
        }
        x_mov_rm(a, RSI, RBP, c_stk_off(c, this_slot));
        if (argc > 0) x_mov_rm(a, RDX, RBP, c_stk_off(c, this_slot + 1)); else x_mov_ri64(a, RDX, PV_UNDEF);
        if (argc > 1) x_mov_rm(a, RCX, RBP, c_stk_off(c, this_slot + 2)); else x_mov_ri64(a, RCX, PV_UNDEF);
        if (argc > 2) x_mov_rm(a, R8,  RBP, c_stk_off(c, this_slot + 3)); else x_mov_ri64(a, R8,  PV_UNDEF);
        x_mov_ri64(a, R9, (uint64_t)argc);
        x_call_r(a, R11);
        if (extra_bytes > 0) x_add_ri(a, RSP, extra_bytes);
        c_check_exc(c, RAX);
        x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
        size_t j_d1 = x_jmp_rel32(a);

        /* Megamorphic compiled OC_FUNC fast path via shared stub (compact I-cache!) */
        x_patch_rel32(a, j_mega, a->len);
        size_t j_m0 = 0, j_m1 = 0;
        int has_mega = (mega_stub != NULL);
        if (has_mega) {
            /* Let cold sites (ic->tmpl < 0) populate IC once via jit_h_call for 3-insn mono hits */
            x_cmp_ri(a, R9, 0);
            j_m0 = x_jcc_rel32(a, CC_L);
            x_mov_ri64(a, R10, (uint64_t)(uintptr_t)mega_stub);
            x_call_r(a, R10);
            x_test_rr(a, R11, R11);
            j_m1 = x_jcc_rel32(a, CC_E);
            size_t j_mega_ok = x_jmp_rel32(a);
            x_patch_rel32(a, j_mega_ok, call_lbl);
        } else {
            j_m0 = x_jmp_rel32(a);
        }

        /* Fast inline path for Object.is (nid == 120) when argc == 2 */
        x_patch_rel32(a, j_not_func, a->len);
        size_t j_s5 = 0, j_s6 = 0, j_d2 = 0;
        if (argc == 2) {
            x_cmp32_ri(a, RAX, OC_NATIVE);
            j_s5 = x_jcc_rel32(a, CC_NE);
            x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, a));
            x_cmp_ri(a, RAX, 120);
            j_s6 = x_jcc_rel32(a, CC_NE);
            /* Exact Object.is(a0, a1) inline! */
            x_mov_rm(a, RDX, RBP, c_stk_off(c, this_slot + 1));
            x_mov_rm(a, RCX, RBP, c_stk_off(c, this_slot + 2));
            x_cmp_rr(a, RDX, RCX);
            size_t j_neq = x_jcc_rel32(a, CC_NE);
            x_mov_ri64(a, RAX, PV_TRUE);
            size_t j_oi_done1 = x_jmp_rel32(a);
            x_patch_rel32(a, j_neq, a->len);
            /* Unequal bits: only possibly true if both VK_STR or both VK_BIG */
            x_mov_rr(a, R8, RDX); x_shr_ri(a, R8, 32);
            x_mov_rr(a, R9, RCX); x_shr_ri(a, R9, 32);
            x_cmp32_rr(a, R8, R9);
            size_t j_oi_false1 = x_jcc_rel32(a, CC_NE);
            x_cmp32_ri(a, R8, (int32_t)HI_TAG_STR);
            size_t j_oi_str = x_jcc_rel32(a, CC_E);
            x_cmp32_ri(a, R8, (int32_t)HI_TAG_BIG);
            size_t j_oi_false2 = x_jcc_rel32(a, CC_NE);
            x_patch_rel32(a, j_oi_str, a->len);
            x_mov_rr(a, RDI, RBX);
            x_mov_rr(a, RSI, RDX);
            x_mov_rr(a, RDX, RCX);
            x_call_abs(a, (const void *)jit_h_object_is);
            size_t j_oi_done2 = x_jmp_rel32(a);
            x_patch_rel32(a, j_oi_false1, a->len);
            x_patch_rel32(a, j_oi_false2, a->len);
            x_mov_ri64(a, RAX, PV_FALSE);
            x_patch_rel32(a, j_oi_done1, a->len);
            x_patch_rel32(a, j_oi_done2, a->len);
            x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
            j_d2 = x_jmp_rel32(a);
        } else if (argc == 1) {
            /* Fast inline path for Array.isArray(x) (301), Array.prototype.push(x) (310), and Math.sqrt/abs/floor/ceil/trunc! */
            x_cmp32_ri(a, RAX, OC_NATIVE);
            j_s5 = x_jcc_rel32(a, CC_NE);
            x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, a));
            x_cmp_ri(a, RAX, 301);
            size_t j_not_isarr = x_jcc_rel32(a, CC_NE);
            x_mov_rm(a, RDX, RBP, c_stk_off(c, this_slot + 1));
            size_t j_ia_false1 = x_jnot_obj(a, RDX, R10);
            x_mov32_rr(a, R10, RDX);
            x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
            x_movsx8_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
            x_cmp32_ri(a, R10, OC_ARRAY);
            size_t j_ia_notarr = x_jcc_rel32(a, CC_NE);
            x_mov_ri64(a, RAX, PV_TRUE);
            size_t j_ia_d1 = x_jmp_rel32(a);
            x_patch_rel32(a, j_ia_notarr, a->len);
            x_cmp32_ri(a, R10, OC_PROXY);
            size_t j_ia_proxy = x_jcc_rel32(a, CC_E);
            x_patch_rel32(a, j_ia_false1, a->len);
            x_mov_ri64(a, RAX, PV_FALSE);
            x_patch_rel32(a, j_ia_d1, a->len);
            x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
            size_t j_ia_done = x_jmp_rel32(a);

            x_patch_rel32(a, j_not_isarr, a->len);
            x_cmp_ri(a, RAX, 310);
            size_t j_not_push = x_jcc_rel32(a, CC_NE);
            x_mov_rm(a, RSI, RBP, c_stk_off(c, this_slot));
            size_t j_p1 = x_jnot_obj(a, RSI, R10);
            x_mov32_rr(a, R10, RSI);
            x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
            x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
            x_cmp32_ri(a, RAX, OC_ARRAY);
            size_t j_p2 = x_jcc_rel32(a, CC_NE);
            x_mov32_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
            x_mov32_rm_sib(a, R9, R12, R11, 0, (int32_t)offsetof(GsObj, el_cap));
            x_cmp_rr(a, R8, R9);
            size_t j_p3 = x_jcc_rel32(a, CC_AE); /* el_len >= el_cap -> slow */
            x_movzx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, extensible));
            x_test_rr(a, RAX, RAX);
            size_t j_p4 = x_jcc_rel32(a, CC_E);
            x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, count));
            x_test_rr(a, RAX, RAX);
            size_t j_p5 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
            x_test_rr(a, RAX, RAX);
            size_t j_p6 = x_jcc_rel32(a, CC_NS);
            x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, pv));
            x_mov_ri64(a, RDX, PV_UNDEF);
            x_cmp_rr(a, RAX, RDX);
            size_t j_p7 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, proto));
            x_cmp_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, p_array));
            size_t j_p8 = x_jcc_rel32(a, CC_NE);
            x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, meta_flags));
            x_test32_ri(a, RAX, 4);
            size_t j_p9 = x_jcc_rel32(a, CC_E);
            /* Fast append! els[el_start + el_len] = arg0; el_len++ */
            x_mov32_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, el_start));
            x_add_rr(a, RAX, R8);
            x_mov_rm(a, RDX, RBP, c_stk_off(c, this_slot + 1));
            x_mov_mr_sib(a, R14, RAX, 3, 0, RDX);
            x_add_ri(a, R8, 1);
            /* Write new el_len (32-bit) */
            x_lea_rm(a, RAX, R12, (int32_t)offsetof(GsObj, el_len));
            x_add_rr(a, RAX, R11);
            x_mov32_mr(a, RAX, 0, R8);
            x_cvtsi2sd64(a, XMM0, R8);
            x_movq_rx(a, RAX, XMM0);
            x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
            size_t j_push_done = x_jmp_rel32(a);

            /* Inline unary Math intrinsics only inside functions with loops (keeps cold React code compact!) */
            x_patch_rel32(a, j_not_push, a->len);
            if (c->has_loop) {
                x_mov_rm(a, RDX, RBP, c_stk_off(c, this_slot + 1));
                size_t j_m_notnum = x_jnot_num(a, RDX, R10);
                x_cmp_ri(a, RAX, 606);
                size_t j_m_nsqrt = x_jcc_rel32(a, CC_NE);
                x_movq_xr(a, XMM0, RDX);
                x_sqrtsd(a, XMM0, XMM0);
                x_box_f64_canon(a, RAX, XMM0);
                x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
                size_t j_m_d1 = x_jmp_rel32(a);

                x_patch_rel32(a, j_m_nsqrt, a->len);
                x_cmp_ri(a, RAX, 600);
                size_t j_m_nabs = x_jcc_rel32(a, CC_NE);
                x_mov_rr(a, RAX, RDX);
                x_btr64_ri(a, RAX, 63);
                x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
                size_t j_m_d2 = x_jmp_rel32(a);

                x_patch_rel32(a, j_m_nabs, a->len);
                x_cmp_ri(a, RAX, 601);
                size_t j_m_nflr = x_jcc_rel32(a, CC_NE);
                x_movq_xr(a, XMM0, RDX);
                x_roundsd(a, XMM0, XMM0, 0x09);
                x_box_f64_canon(a, RAX, XMM0);
                x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
                size_t j_m_d3 = x_jmp_rel32(a);

                x_patch_rel32(a, j_m_nflr, a->len);
                x_cmp_ri(a, RAX, 602);
                size_t j_m_nceil = x_jcc_rel32(a, CC_NE);
                x_movq_xr(a, XMM0, RDX);
                x_roundsd(a, XMM0, XMM0, 0x0A);
                x_box_f64_canon(a, RAX, XMM0);
                x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
                size_t j_m_d4 = x_jmp_rel32(a);

                x_patch_rel32(a, j_m_nceil, a->len);
                x_cmp_ri(a, RAX, 604);
                j_s6 = x_jcc_rel32(a, CC_NE);
                x_movq_xr(a, XMM0, RDX);
                x_roundsd(a, XMM0, XMM0, 0x0B);
                x_box_f64_canon(a, RAX, XMM0);
                x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
                size_t md_lbl = a->len;
                x_patch_rel32(a, j_ia_done, md_lbl);
                x_patch_rel32(a, j_push_done, md_lbl);
                x_patch_rel32(a, j_m_d1, md_lbl); x_patch_rel32(a, j_m_d2, md_lbl);
                x_patch_rel32(a, j_m_d3, md_lbl); x_patch_rel32(a, j_m_d4, md_lbl);
                j_d2 = x_jmp_rel32(a);
                size_t psl = a->len;
                x_patch_rel32(a, j_ia_proxy, psl);
                x_patch_rel32(a, j_p1, psl); x_patch_rel32(a, j_p2, psl); x_patch_rel32(a, j_p3, psl);
                x_patch_rel32(a, j_p4, psl); x_patch_rel32(a, j_p5, psl); x_patch_rel32(a, j_p6, psl);
                x_patch_rel32(a, j_p7, psl); x_patch_rel32(a, j_p8, psl); x_patch_rel32(a, j_p9, psl);
                x_patch_rel32(a, j_m_notnum, psl);
            } else {
                j_s6 = x_jmp_rel32(a);
                size_t md_lbl = a->len;
                x_patch_rel32(a, j_ia_done, md_lbl);
                x_patch_rel32(a, j_push_done, md_lbl);
                j_d2 = x_jmp_rel32(a);
                size_t psl = a->len;
                x_patch_rel32(a, j_ia_proxy, psl);
                x_patch_rel32(a, j_p1, psl); x_patch_rel32(a, j_p2, psl); x_patch_rel32(a, j_p3, psl);
                x_patch_rel32(a, j_p4, psl); x_patch_rel32(a, j_p5, psl); x_patch_rel32(a, j_p6, psl);
                x_patch_rel32(a, j_p7, psl); x_patch_rel32(a, j_p8, psl); x_patch_rel32(a, j_p9, psl);
            }
        }

        size_t sl = a->len;
        x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s3, sl); x_patch_rel32(a, j_s4, sl);
        x_patch_rel32(a, j_m0, sl);
        if (has_mega) x_patch_rel32(a, j_m1, sl);
        if (argc == 1 || argc == 2) { x_patch_rel32(a, j_s5, sl); x_patch_rel32(a, j_s6, sl); }

        /* Slow path: copy args into contiguous array on stack (remember vstack grows downward!) */
        int32_t arg_buf_sz = ((argc + 1) * 8 + 15) & ~15;
        if (arg_buf_sz < 16) arg_buf_sz = 16;
        x_sub_ri(a, RSP, arg_buf_sz + 16);
        for (int32_t i = 0; i < argc; i++) {
            x_mov_rm(a, RAX, RBP, c_stk_off(c, this_slot + 1 + i));
            x_mov_mr(a, RSP, 16 + i * 8, RAX);
        }
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
        x_mov_rm(a, RDX, RBP, c_stk_off(c, fn_slot));
        x_mov_rm(a, RCX, RBP, c_stk_off(c, this_slot));
        x_lea_rm(a, R8, RSP, 16);
        x_mov_ri64(a, R9, (uint64_t)argc);
        x_mov32_mi(a, RSP, 0, abs_pc);
        x_call_abs(a, (const void *)jit_h_call);
        x_add_ri(a, RSP, arg_buf_sz + 16);
        x_reload_arenas(a);
        c_check_exc(c, RAX);
        x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);

        j_done = a->len;
        x_patch_rel32(a, j_d1, j_done);
        if (argc == 1 || argc == 2) x_patch_rel32(a, j_d2, j_done);
        has_done = 1;
        (void)has_done;
        return;
    }

    /* General argc > 3 (or no IC) */
    int32_t arg_buf_sz = ((argc + 1) * 8 + 15) & ~15;
    if (arg_buf_sz < 16) arg_buf_sz = 16;
    x_sub_ri(a, RSP, arg_buf_sz + 16);
    for (int32_t i = 0; i < argc; i++) {
        x_mov_rm(a, RAX, RBP, c_stk_off(c, this_slot + 1 + i));
        x_mov_mr(a, RSP, 16 + i * 8, RAX);
    }
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
    x_mov_rm(a, RDX, RBP, c_stk_off(c, fn_slot));
    x_mov_rm(a, RCX, RBP, c_stk_off(c, this_slot));
    x_lea_rm(a, R8, RSP, 16);
    x_mov_ri64(a, R9, (uint64_t)argc);
    x_mov32_mi(a, RSP, 0, abs_pc);
    x_call_abs(a, (const void *)jit_h_call);
    x_add_ri(a, RSP, arg_buf_sz + 16);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
    x_mov_mr(a, RBP, c_stk_off(c, fn_slot), RAX);
}

/* Emit binary arithmetic (+, -, *, /, %) */
static void c_emit_arith_bin(Comp *c, uint16_t op, int32_t sp, int32_t abs_pc) {
    AsmBuf *a = c->a;
    int32_t sa = sp - 2, sb = sp - 1;
    x_mov_rm(a, RDX, RBP, c_stk_off(c, sa));
    x_mov_rm(a, RCX, RBP, c_stk_off(c, sb));
    size_t j_s1 = x_jnot_num(a, RDX, R10);
    size_t j_s2 = x_jnot_num(a, RCX, R10);
    x_movq_xr(a, XMM0, RDX);
    x_movq_xr(a, XMM1, RCX);
    if (op == OP_ADD) { x_addsd(a, XMM0, XMM1); x_box_f64_canon(a, RAX, XMM0); }
    else if (op == OP_SUB) { x_subsd(a, XMM0, XMM1); x_box_f64_canon(a, RAX, XMM0); }
    else if (op == OP_MUL) { x_mulsd(a, XMM0, XMM1); x_box_f64_canon(a, RAX, XMM0); }
    else if (op == OP_DIV) { x_divsd(a, XMM0, XMM1); x_box_f64_canon(a, RAX, XMM0); }
    else if (op == OP_MOD) {
        /* Fast positive int32 mod when both are non-negative int32 and b > 0 */
        x_cvttsd2si64(a, R8, XMM0);
        x_cvtsi2sd64(a, XMM2, R8);
        x_ucomisd(a, XMM0, XMM2);
        size_t j_fm1 = x_jcc_rel32(a, CC_NE);
        size_t j_fm2 = x_jcc_rel32(a, CC_P);
        x_mov_ri64(a, R10, 0x7FFFFFFFULL);
        x_cmp_rr(a, R8, R10);
        size_t j_fm3 = x_jcc_rel32(a, CC_A); /* <0 or >INT32_MAX */
        x_cvttsd2si64(a, R9, XMM1);
        x_cvtsi2sd64(a, XMM2, R9);
        x_ucomisd(a, XMM1, XMM2);
        size_t j_fm4 = x_jcc_rel32(a, CC_NE);
        size_t j_fm5 = x_jcc_rel32(a, CC_P);
        x_test_rr(a, R9, R9);
        size_t j_fm6 = x_jcc_rel32(a, CC_LE);
        x_cmp_rr(a, R9, R10);
        size_t j_fm7 = x_jcc_rel32(a, CC_A);
        x_mov_rr(a, RAX, R8);
        x_cdq(a);
        x_idiv32(a, R9); /* remainder in EDX */
        x_cvtsi2sd32(a, XMM0, RDX);
        x_movq_rx(a, RAX, XMM0);
        size_t j_md = x_jmp_rel32(a);
        size_t fm = a->len;
        x_patch_rel32(a, j_fm1, fm); x_patch_rel32(a, j_fm2, fm); x_patch_rel32(a, j_fm3, fm);
        x_patch_rel32(a, j_fm4, fm); x_patch_rel32(a, j_fm5, fm); x_patch_rel32(a, j_fm6, fm);
        x_patch_rel32(a, j_fm7, fm);
        x_call_abs(a, (const void *)jit_h_mod_f64);
        x_patch_rel32(a, j_md, a->len);
    } else if (op == OP_EXP) {
        x_call_abs(a, (const void *)jit_h_exp_f64);
    }
    x_mov_mr(a, RBP, c_stk_off(c, sa), RAX);
    size_t j_done = x_jmp_rel32(a);

    size_t sl = a->len;
    x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
    if (op == OP_ADD) {
        x_mov_rr(a, RDI, RBX);
        x_mov_rr(a, RSI, RDX);
        x_mov_rr(a, RDX, RCX);
        x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
        x_call_abs(a, (const void *)jit_h_add_slow);
    } else {
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)op);
        /* RDX already a, RCX already b */
        x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
        x_call_abs(a, (const void *)jit_h_arith_slow);
    }
    x_reload_arenas(a);
    c_check_exc(c, RAX);
    x_mov_mr(a, RBP, c_stk_off(c, sa), RAX);
    x_patch_rel32(a, j_done, a->len);
}

/* Emit bitwise binary op (&, |, ^, <<, >>, >>>) */
static void c_emit_bit_bin(Comp *c, uint16_t op, int32_t sp, int32_t abs_pc) {
    AsmBuf *a = c->a;
    int32_t sa = sp - 2, sb = sp - 1;
    x_mov_rm(a, RDX, RBP, c_stk_off(c, sa));
    x_mov_rm(a, RCX, RBP, c_stk_off(c, sb));
    size_t j_s1 = x_jnot_num(a, RDX, R10);
    size_t j_s2 = x_jnot_num(a, RCX, R10);
    x_movq_xr(a, XMM0, RDX);
    x_movq_xr(a, XMM1, RCX);
    c_emit_to_int32_from_f64(c, XMM0, R8);
    /* Reload XMM1 in case slow helper ran */
    x_mov_rm(a, RCX, RBP, c_stk_off(c, sb));
    x_movq_xr(a, XMM1, RCX);
    c_emit_to_int32_from_f64(c, XMM1, RCX);
    if (op == OP_BAND)      { x_and32_rr(a, R8, RCX); x_movsxd_rr(a, R8, R8); }
    else if (op == OP_BOR)  { x_or32_rr(a, R8, RCX);  x_movsxd_rr(a, R8, R8); }
    else if (op == OP_BXOR) { x_xor32_rr(a, R8, RCX); x_movsxd_rr(a, R8, R8); }
    else if (op == OP_SHL)  { x_shl32_cl(a, R8);      x_movsxd_rr(a, R8, R8); }
    else if (op == OP_SAR)  { x_sar32_cl(a, R8);      x_movsxd_rr(a, R8, R8); }
    else if (op == OP_SHR)  { x_shr32_cl(a, R8); /* zero-extended uint32 in R8! */ }
    x_cvtsi2sd64(a, XMM0, R8);
    x_movq_rx(a, RAX, XMM0);
    x_mov_mr(a, RBP, c_stk_off(c, sa), RAX);
    size_t j_done = x_jmp_rel32(a);

    size_t sl = a->len;
    x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, (uint64_t)op);
    x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
    x_call_abs(a, (const void *)jit_h_arith_slow);
    x_reload_arenas(a);
    c_check_exc(c, RAX);
    x_mov_mr(a, RBP, c_stk_off(c, sa), RAX);
    x_patch_rel32(a, j_done, a->len);
}

/* Emit relational comparison (<, >, <=, >=) with optional OP_JF (mode=1) or OP_JT (mode=2) fusion! */
static void c_emit_rel_cmp(Comp *c, uint16_t op, int32_t sp, int32_t abs_pc, int fuse_mode, int32_t target_pc) {
    AsmBuf *a = c->a;
    int32_t sa = sp - 2, sb = sp - 1;
    x_mov_rm(a, RDX, RBP, c_stk_off(c, sa));
    x_mov_rm(a, RCX, RBP, c_stk_off(c, sb));
    size_t j_s1 = x_jnot_num(a, RDX, R10);
    size_t j_s2 = x_jnot_num(a, RCX, R10);
    x_movq_xr(a, XMM0, RDX);
    x_movq_xr(a, XMM1, RCX);
    int false_cc, true_cc;
    if (op == OP_LT)      { x_ucomisd(a, XMM1, XMM0); false_cc = CC_BE; true_cc = CC_A;  }
    else if (op == OP_LE) { x_ucomisd(a, XMM1, XMM0); false_cc = CC_B;  true_cc = CC_AE; }
    else if (op == OP_GT) { x_ucomisd(a, XMM0, XMM1); false_cc = CC_BE; true_cc = CC_A;  }
    else                  { x_ucomisd(a, XMM0, XMM1); false_cc = CC_B;  true_cc = CC_AE; }
    if (fuse_mode != 0) {
        c_add_fixup(c, x_jcc_rel32(a, fuse_mode == 1 ? false_cc : true_cc), target_pc);
        size_t j_done = x_jmp_rel32(a);
        size_t sl = a->len;
        x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)op);
        x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
        x_call_abs(a, (const void *)jit_h_cmp_slow);
        x_reload_arenas(a);
        c_check_exc(c, RAX);
        x_test32_ri(a, RAX, 1);
        c_add_fixup(c, x_jcc_rel32(a, fuse_mode == 1 ? CC_E : CC_NE), target_pc);
        x_patch_rel32(a, j_done, a->len);
    } else {
        size_t j_f = x_jcc_rel32(a, false_cc);
        x_mov_ri64(a, RAX, PV_TRUE);
        size_t j_t = x_jmp_rel32(a);
        x_patch_rel32(a, j_f, a->len);
        x_mov_ri64(a, RAX, PV_FALSE);
        x_patch_rel32(a, j_t, a->len);
        x_mov_mr(a, RBP, c_stk_off(c, sa), RAX);
        size_t j_done = x_jmp_rel32(a);
        size_t sl = a->len;
        x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)op);
        x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
        x_call_abs(a, (const void *)jit_h_cmp_slow);
        x_reload_arenas(a);
        c_check_exc(c, RAX);
        x_mov_mr(a, RBP, c_stk_off(c, sa), RAX);
        x_patch_rel32(a, j_done, a->len);
    }
}

/* -------------------------------------------------------------------------
 * Monomorphic Small-Callee Inliner (Tier-1 global peek + Tier-2 OSR feedback)
 * ------------------------------------------------------------------------- */
typedef struct {
    DecInsn *insns;
    int32_t clen;
    int32_t max_vsp;
    int     reads_outer_env;
    int     uses_this_slot;
} InlineCalleeInfo;

static int jit_can_inline_callee(JitCtx *ctx, int64_t ctmpl, InlineCalleeInfo *out) {
    if (ctmpl < 0 || ctmpl >= ctx->tmpls_len) return 0;
    if (ctx->uses_tmpl < ctmpl) ctx->uses_tmpl = ctmpl;
    const GsTmpl *ct = &ctx->tmpls[ctmpl];
    if ((ct->flags & (TF_GEN | TF_ASYNC | TF_CTOR | TF_DERIVED)) != 0) return 0;
    if ((ct->flags & TF_CLOSED) == 0) return 0;
    if (ct->code_len <= 0 || ct->code_len > 96 || ct->nslots > 16) return 0;
    if (ct->args_slot >= 0) return 0;
    if (ctmpl < ctx->tmpl_tier_len && ctx->tmpl_tier[ctmpl] < -1) return 0; /* host_leaf */

    int32_t clen = ct->code_len;
    int32_t cstart = ct->code_start;
    DecInsn *insns = (DecInsn *)calloc((size_t)(clen + 1), sizeof(DecInsn));
    if (!insns) return 0;
    for (int32_t i = 0; i <= clen; i++) insns[i].vsp = -1;
    for (int32_t pc = 0; pc < clen; ) {
        uint16_t op = ctx->code[cstart + pc];
        int ar = op_arity(op);
        if (pc + 1 + ar > clen) { free(insns); return 0; }
        insns[pc].op = op;
        insns[pc].len = (uint8_t)(1 + ar);
        if (ar >= 1) insns[pc].a = decode_op(ctx, cstart + pc + 1);
        if (ar >= 2) insns[pc].b = decode_op(ctx, cstart + pc + 2);
        if (ar >= 3) insns[pc].c = decode_op(ctx, cstart + pc + 3);
        if (ar >= 4) insns[pc].d = decode_op(ctx, cstart + pc + 4);
        pc += 1 + ar;
    }

    int32_t max_vsp = 0;
    int has_try = 0, has_env = 0, has_loop = 0, has_call = 0;
    if (!analyze_vsp(ctx, insns, clen, &max_vsp, &has_try, &has_env, &has_loop, &has_call) ||
        has_try || has_env || has_loop || max_vsp > 24) {
        free(insns); return 0;
    }

    int reads_outer_env = 0, uses_this_slot = 0;
    uint16_t used_slots = 0;
    for (int32_t pc = 0; pc < clen; ) {
        DecInsn *in = &insns[pc];
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        switch (in->op) {
            case OP_NOP: case OP_UNDEF: case OP_NULL: case OP_TRUE: case OP_FALSE:
            case OP_CONST: case OP_STR: case OP_POP: case OP_DUP: case OP_SWAP:
            case OP_GET_PROP: case OP_GET_PROP_KEEP: case OP_GET_METHOD:
            case OP_SET_PROP: case OP_SET_PROP_POP:
            case OP_GET_ELEM: case OP_SET_ELEM: case OP_SET_ELEM_POP:
            case OP_GET_GLOBAL: case OP_GET_GLOBAL_CALL:
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV: case OP_MOD:
            case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR: case OP_SHR:
            case OP_NEG: case OP_PLUS: case OP_TO_NUMERIC: case OP_INC: case OP_DEC:
            case OP_BNOT: case OP_NOT: case OP_TYPEOF:
            case OP_LT: case OP_GT: case OP_LE: case OP_GE: case OP_SEQ: case OP_SNE:
            case OP_EQ: case OP_NE:
            case OP_JMP: case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP: case OP_JNN_KEEP:
            case OP_CALL: case OP_RETURN: case OP_RET_UNDEF:
                break;
            case OP_GET_LOCAL: case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
            case OP_INC_LOCAL: case OP_DEC_LOCAL:
            case OP_GET_LOCAL_PROP: case OP_GET_LOCAL_METHOD: case OP_ADD_PROP_POP:
            case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                if (in->a >= 0 && in->a < 16) used_slots |= (uint16_t)(1u << in->a);
                break;
            case OP_GET_LOCAL_ELEM: case OP_SET_LOCAL_ELEM_POP:
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_LEN_JF:
                if (in->a >= 0 && in->a < 16) used_slots |= (uint16_t)(1u << in->a);
                if (in->b >= 0 && in->b < 16) used_slots |= (uint16_t)(1u << in->b);
                break;
            case OP_GET_VAR: case OP_SET_VAR:
                if (in->a > 0) reads_outer_env = 1;
                else if (in->b >= 0 && in->b < 16) used_slots |= (uint16_t)(1u << in->b);
                break;
            default:
                free(insns); return 0;
        }
        pc += in->len;
    }

    /* Reject only if special slots (home_slot / func_slot / self_slot) are actually accessed! */
    if (ct->home_slot >= 0 && ct->home_slot < 16 && (used_slots & (1u << ct->home_slot))) { free(insns); return 0; }
    if (ct->func_slot >= 0 && ct->func_slot < 16 && (used_slots & (1u << ct->func_slot))) { free(insns); return 0; }
    if (ct->self_slot >= 0 && ct->self_slot < 16 && (used_slots & (1u << ct->self_slot))) { free(insns); return 0; }
    if (ct->this_slot >= 0 && ct->this_slot < 16 && (used_slots & (1u << ct->this_slot))) uses_this_slot = 1;

    if (out) {
        out->insns = insns;
        out->clen = clen;
        out->max_vsp = max_vsp;
        out->reads_outer_env = reads_outer_env;
        out->uses_this_slot = uses_this_slot;
    } else {
        free(insns);
    }
    return 1;
}

/* Helper: match constant/immutable-global RHS for pristine Object.is(local, rhs) fusion */
static int ois_match_const(JitCtx *ctx, const DecInsn *insns, int32_t clen, int32_t pc,
                           uint64_t *out_val, int32_t *out_gatom, int32_t *out_next) {
    if (pc >= clen || !insns[pc].reachable) return 0;
    const DecInsn *in = &insns[pc];
    int32_t npc = pc + in->len;
    *out_gatom = -1;
    switch (in->op) {
        case OP_UNDEF: *out_val = PV_UNDEF; *out_next = npc; return 1;
        case OP_NULL:  *out_val = PV_NULL;  *out_next = npc; return 1;
        case OP_TRUE:  *out_val = PV_TRUE;  *out_next = npc; return 1;
        case OP_FALSE: *out_val = PV_FALSE; *out_next = npc; return 1;
        case OP_CONST: {
            uint64_t u = ctx->consts[in->a];
            if (u >= PV_TAG) return 0;
            if (npc < clen && !insns[npc].is_target && insns[npc].reachable && insns[npc].op == OP_NEG) {
                if (u != PV_NAN) u ^= 0x8000000000000000ULL;
                npc += insns[npc].len;
            }
            *out_val = u; *out_next = npc; return 1;
        }
        case OP_GET_GLOBAL: {
            int32_t at = in->a;
            if (jit_str_eq_ascii(ctx, at, "undefined", 9)) {
                *out_gatom = at; *out_val = PV_UNDEF; *out_next = npc; return 1;
            }
            if (jit_str_eq_ascii(ctx, at, "NaN", 3)) {
                *out_gatom = at; *out_val = PV_NAN; *out_next = npc; return 1;
            }
            if (jit_str_eq_ascii(ctx, at, "Infinity", 8)) {
                *out_gatom = at;
                uint64_t u = 0x7FF0000000000000ULL;
                if (npc < clen && !insns[npc].is_target && insns[npc].reachable && insns[npc].op == OP_NEG) {
                    u = 0xFFF0000000000000ULL;
                    npc += insns[npc].len;
                }
                *out_val = u; *out_next = npc; return 1;
            }
            return 0;
        }
        default: return 0;
    }
}

static int ois_match_call(JitCtx *ctx, const DecInsn *insns, int32_t clen, int32_t pc,
                          int32_t *out_obj_atom, int32_t *out_is_atom,
                          int32_t *out_arg_loc, uint64_t *out_rhs, int32_t *out_gatom,
                          int32_t *out_after) {
    if (pc >= clen || !insns[pc].reachable || insns[pc].op != OP_GET_GLOBAL) return 0;
    int32_t oa = insns[pc].a;
    if (!jit_str_eq_ascii(ctx, oa, "Object", 6)) return 0;
    int32_t p1 = pc + insns[pc].len;
    if (p1 >= clen || insns[p1].is_target || !insns[p1].reachable || insns[p1].op != OP_GET_METHOD) return 0;
    int32_t ia = insns[p1].a;
    if (!jit_str_eq_ascii(ctx, ia, "is", 2)) return 0;
    int32_t p2 = p1 + insns[p1].len;
    if (p2 >= clen || insns[p2].is_target || !insns[p2].reachable) return 0;
    int32_t loc = -1;
    if (insns[p2].op == OP_GET_LOCAL) loc = insns[p2].a;
    else if (insns[p2].op == OP_GET_VAR && insns[p2].a == 0) loc = insns[p2].b;
    else return 0;
    int32_t p3 = p2 + insns[p2].len;
    if (p3 >= clen || insns[p3].is_target) return 0;
    uint64_t rhs = 0; int32_t gat = -1, p4 = 0;
    if (!ois_match_const(ctx, insns, clen, p3, &rhs, &gat, &p4)) return 0;
    if (p4 >= clen || insns[p4].is_target || !insns[p4].reachable ||
        insns[p4].op != OP_CALL || insns[p4].a != 2) return 0;
    *out_obj_atom = oa; *out_is_atom = ia; *out_arg_loc = loc;
    *out_rhs = rhs; *out_gatom = gat; *out_after = p4 + insns[p4].len;
    return 1;
}

/* Emit inline OP_NOT (push PV_TRUE/PV_FALSE) with fast paths before jit_h_truthy */
static void c_emit_not_val(Comp *c, int val_reg, int dst_slot) {
    AsmBuf *a = c->a;
    x_mov_rr(a, R10, val_reg);
    x_shr_ri(a, R10, 32);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_BOOL);
    size_t j_nb = x_jcc_rel32(a, CC_NE);
    x_mov_rr(a, RAX, val_reg);
    x_xor_ri(a, RAX, 1); /* flip PV_FALSE <-> PV_TRUE in 1 instruction! */
    size_t j_d1 = x_jmp_rel32(a);

    x_patch_rel32(a, j_nb, a->len);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
    size_t j_no = x_jcc_rel32(a, CC_NE);
    x_mov_ri64(a, RAX, PV_FALSE);
    size_t j_d2 = x_jmp_rel32(a);

    x_patch_rel32(a, j_no, a->len);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_UNDEF);
    size_t j_is_u = x_jcc_rel32(a, CC_E);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
    size_t j_other = x_jcc_rel32(a, CC_NE);
    x_patch_rel32(a, j_is_u, a->len);
    x_mov_ri64(a, RAX, PV_TRUE);
    size_t j_d3 = x_jmp_rel32(a);

    x_patch_rel32(a, j_other, a->len);
    x_mov_rr(a, RSI, val_reg);
    x_mov_rr(a, RDI, RBX);
    x_call_abs(a, (const void *)jit_h_truthy);
    x_reload_arenas(a);
    x_test_rr(a, RAX, RAX);
    size_t j_tr = x_jcc_rel32(a, CC_NE);
    x_mov_ri64(a, RAX, PV_TRUE);
    size_t j_d4 = x_jmp_rel32(a);
    x_patch_rel32(a, j_tr, a->len);
    x_mov_ri64(a, RAX, PV_FALSE);

    size_t dl = a->len;
    x_patch_rel32(a, j_d1, dl); x_patch_rel32(a, j_d2, dl);
    x_patch_rel32(a, j_d3, dl); x_patch_rel32(a, j_d4, dl);
    x_mov_mr(a, RBP, c_stk_off(c, dst_slot), RAX);
}

/* Emit guarded inline expansion of `ctmpl` at caller OP_CALL(argc), falling back to c_emit_call on guard miss */
static int c_emit_inlined_call(Comp *c, int64_t ctmpl, int32_t sp, int32_t argc, int32_t abs_pc, int32_t rel_pc) {
    if (c->inlining || argc > 3) return 0;
    InlineCalleeInfo ci;
    if (!jit_can_inline_callee(c->ctx, ctmpl, &ci)) {
        return 0;
    }

    /* Check if this callee is a pure pristine-Object.is predicate (hoist 1 guard for ALL Object.is calls!) */
    int ois_hoisted = 0;
    int32_t ois_obj_atom = -1, ois_is_atom = -1;
    {
        int32_t oa = -1, ia = -1, loc = -1, gat = -1, aft = 0;
        uint64_t rhs = 0;
        int ois_cnt = 0, pure = 1;
        for (int32_t pc = 0; pc < ci.clen; ) {
            DecInsn *in = &ci.insns[pc];
            if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
            if (ois_match_call(c->ctx, ci.insns, ci.clen, pc, &oa, &ia, &loc, &rhs, &gat, &aft)) {
                ois_obj_atom = oa; ois_is_atom = ia;
                ois_cnt++;
                pc = aft;
                continue;
            }
            switch (in->op) {
                case OP_NOP: case OP_POP: case OP_DUP: case OP_SWAP:
                case OP_UNDEF: case OP_NULL: case OP_TRUE: case OP_FALSE:
                case OP_CONST: case OP_STR: case OP_GET_LOCAL: case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                case OP_JMP: case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP:
                case OP_JNN_KEEP: case OP_RETURN: case OP_RET_UNDEF: case OP_NOT:
                    break;
                case OP_GET_VAR:
                    if (in->a != 0) pure = 0;
                    break;
                default:
                    pure = 0;
                    break;
            }
            if (!pure) break;
            pc += in->len;
        }
        /* Require pc==0 starts with Object.is so check_ois only evaluates when Object is unconditionally read */
        if (pure && ois_cnt > 0 && ois_match_call(c->ctx, ci.insns, ci.clen, 0, &oa, &ia, &loc, &rhs, &gat, &aft)) {
            ois_hoisted = 1;
        }
    }

    AsmBuf *a = c->a;
    const GsTmpl *ct = &c->ctx->tmpls[ctmpl];
    int32_t cstart = ct->code_start;
    int32_t fn_slot = sp - argc - 2;
    int32_t this_slot = sp - argc - 1;
    int32_t caller_ret_off = c_stk_off(c, fn_slot);
    int32_t caller_this_off = c_stk_off(c, this_slot);
    int32_t caller_arg_off[3];
    for (int i = 0; i < argc && i < 3; i++) caller_arg_off[i] = c_stk_off(c, this_slot + 1 + i);

    /* Guard: callee is VK_OBJ, cls == OC_FUNC, objs[fobj].a == ctmpl, fn_world == ctx->world */
    x_mov_rm(a, RDI, RBP, caller_ret_off);
    size_t j_g1 = x_jnot_obj(a, RDI, R10);
    x_mov32_rr(a, RDI, RDI);
    x_imul_rri(a, R11, RDI, (int32_t)sizeof(GsObj));
    x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
    x_cmp32_ri(a, RAX, OC_FUNC);
    size_t j_g2 = x_jcc_rel32(a, CC_NE);
    x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, a));
    x_cmp_ri(a, RAX, (int32_t)ctmpl);
    size_t j_g3 = x_jcc_rel32(a, CC_NE);
    x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, pv));
    x_and_ri(a, RAX, 0x7FFFFFFF);
    x_cmp_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, world));
    size_t j_g4 = x_jcc_rel32(a, CC_NE);

    size_t j_g5 = 0;
    if (ci.reads_outer_env) {
        /* Load outer_env = objs[fobj].b; if <= -2 (lazy seed env) fall back to normal call */
        x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, b));
        x_cmp_ri(a, RAX, -2);
        j_g5 = x_jcc_rel32(a, CC_LE);
        x_mov_mr(a, RBP, c->off_inline_env, RAX);
    }

    /* If ois_hoisted: verify pristine Object.is ONCE at callee entry (100% sound!) */
    size_t j_ois_fail = 0;
    if (ois_hoisted) {
        x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, world));
        x_test32_ri(a, R10, 255);
        size_t j_oc1 = x_jcc_rel32(a, CC_NE);
        x_cmp_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, ois_world));
        size_t j_oc2 = x_jcc_rel32(a, CC_NE);
        x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, proto_ver));
        x_cmp_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, ois_ver));
        size_t j_oc3 = x_jcc_rel32(a, CC_NE);
        /* Verify globalThis.Object still holds ois_obj and is not accessor/deleted */
        x_movsxd_rm(a, R9, RBX, (int32_t)offsetof(JitCtx, ois_gprop));
        x_imul_rri(a, R9, R9, (int32_t)sizeof(GsProp));
        x_movzx8_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, flags));
        x_test32_ri(a, RAX, PF_ACCESSOR | PF_DELETED);
        size_t j_oc4 = x_jcc_rel32(a, CC_NE);
        x_mov_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, v));
        x_mov32_rm(a, RDX, RBX, (int32_t)offsetof(JitCtx, ois_obj));
        x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
        x_add_rr(a, RDX, R10);
        x_cmp_rr(a, RAX, RDX);
        size_t j_oc5 = x_jcc_rel32(a, CC_NE);
        /* Verify Object.is still holds ois_is and is not accessor/deleted */
        x_movsxd_rm(a, R9, RBX, (int32_t)offsetof(JitCtx, ois_isprop));
        x_imul_rri(a, R9, R9, (int32_t)sizeof(GsProp));
        x_movzx8_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, flags));
        x_test32_ri(a, RAX, PF_ACCESSOR | PF_DELETED);
        size_t j_oc6 = x_jcc_rel32(a, CC_NE);
        x_mov_rm_sib(a, RAX, R13, R9, 0, (int32_t)offsetof(GsProp, v));
        x_mov32_rm(a, RDX, RBX, (int32_t)offsetof(JitCtx, ois_is));
        x_add_rr(a, RDX, R10);
        x_cmp_rr(a, RAX, RDX);
        size_t j_oc7 = x_jcc_rel32(a, CC_NE);
        size_t j_ois_ok = x_jmp_rel32(a);

        size_t ois_cold = a->len;
        x_patch_rel32(a, j_oc1, ois_cold); x_patch_rel32(a, j_oc2, ois_cold);
        x_patch_rel32(a, j_oc3, ois_cold); x_patch_rel32(a, j_oc4, ois_cold);
        x_patch_rel32(a, j_oc5, ois_cold); x_patch_rel32(a, j_oc6, ois_cold);
        x_patch_rel32(a, j_oc7, ois_cold);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)(int64_t)ois_obj_atom);
        x_mov_ri64(a, RDX, (uint64_t)(int64_t)ois_is_atom);
        x_mov_ri64(a, RCX, (uint64_t)(int64_t)cstart);
        x_call_abs(a, (const void *)jit_h_check_ois);
        x_reload_arenas(a);
        x_cmp_ri(a, RAX, 0);
        size_t j_ois_not_exc = x_jcc_rel32(a, CC_GE);
        /* Exception thrown during global lookup (e.g. TDZ on let Object) -> unwind! */
        x_mov_ri64(a, RAX, JIT_EXC);
        c_check_exc(c, RAX);
        x_patch_rel32(a, j_ois_not_exc, a->len);
        x_test_rr(a, RAX, RAX);
        j_ois_fail = x_jcc_rel32(a, CC_E);
        x_patch_rel32(a, j_ois_ok, a->len);
    }

    /* Bind callee locals into c->off_inline_locs */
    int32_t ps = ct->param_start, np = ct->nparams;
    int callee_strict = (ct->flags & TF_STRICT) != 0;
    if (ct->nslots > 0) {
        int need_undef = 0;
        for (int32_t s = 0; s < ct->nslots; s++) {
            if (ps >= 0 && s >= ps && s < ps + np && (s - ps) < argc) continue;
            if ((ct->flags & TF_ARROW) == 0 && s == ct->this_slot && ci.uses_this_slot) continue;
            need_undef = 1; break;
        }
        if (need_undef) {
            x_mov_ri64(a, RAX, PV_UNDEF);
            for (int32_t s = 0; s < ct->nslots; s++) {
                if (ps >= 0 && s >= ps && s < ps + np && (s - ps) < argc) continue;
                if ((ct->flags & TF_ARROW) == 0 && s == ct->this_slot && ci.uses_this_slot) continue;
                x_mov_mr(a, RBP, c->off_inline_locs - 8 * (s + 1), RAX);
            }
        }
    }
    /* Copy passed args into callee param slots */
    if (ps >= 0 && np > 0) {
        for (int32_t i = 0; i < np && i < argc; i++) {
            x_mov_rm(a, RAX, RBP, caller_arg_off[i]);
            x_mov_mr(a, RBP, c->off_inline_locs - 8 * (ps + i + 1), RAX);
        }
    }
    /* Bind `this` if used */
    if ((ct->flags & TF_ARROW) == 0 && ct->this_slot >= 0 && ci.uses_this_slot) {
        x_mov_rm(a, RAX, RBP, caller_this_off);
        if (!callee_strict) {
            x_mov_rr(a, R10, RAX); x_shr_ri(a, R10, 32);
            x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
            size_t j_tobj = x_jcc_rel32(a, CC_E);
            x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
            size_t j_tprim = x_jcc_rel32(a, CC_A);
            x_cmp32_ri(a, R10, (int32_t)HI_TAG_UNDEF);
            size_t j_tnum = x_jcc_rel32(a, CC_B);
            x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, this_global));
            x_mov32_rr(a, RAX, RAX);
            x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
            x_add_rr(a, RAX, R10);
            size_t j_tdone = x_jmp_rel32(a);
            size_t pl = a->len;
            x_patch_rel32(a, j_tprim, pl); x_patch_rel32(a, j_tnum, pl);
            x_mov_rr(a, RDX, RAX);
            x_mov_rr(a, RDI, RBX);
            x_mov_ri64(a, RSI, JIT_REQ_TO_OBJ);
            x_mov_rm(a, RCX, RBX, (int32_t)offsetof(JitCtx, world));
            x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
            x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
            x_call_abs(a, (const void *)jit_h_yield_simple);
            x_add_ri(a, RSP, 16);
            x_reload_arenas(a);
            c_check_exc(c, RAX);
            x_patch_rel32(a, j_tobj, a->len);
            x_patch_rel32(a, j_tdone, a->len);
        }
        x_mov_mr(a, RBP, c->off_inline_locs - 8 * (ct->this_slot + 1), RAX);
    }

    /* Save caller Comp state and swap to callee context */
    int32_t sv_loc = c->loc_base_off, sv_stk = c->stk_base_off, sv_env = c->env_slot_off;
    int sv_flat = c->flat_locals, sv_strict = c->strict, sv_inl = c->inlining;
    Fixup *sv_fix = c->fixups; size_t sv_nfix = c->nfix, sv_capfix = c->capfix;

    c->loc_base_off = c->off_inline_locs;
    c->stk_base_off = c->off_inline_stk;
    c->env_slot_off = c->off_inline_env;
    c->flat_locals = 1;
    c->strict = callee_strict;
    c->inlining = 1;
    c->fixups = NULL; c->nfix = 0; c->capfix = 0;

    size_t *cpcs = (size_t *)calloc((size_t)(ci.clen + 1), sizeof(size_t));
    size_t ret_jumps[32];
    int nret = 0;

    for (int32_t pc = 0; pc < ci.clen; ) {
        DecInsn *in = &ci.insns[pc];
        cpcs[pc] = a->len;
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        int32_t csp = in->vsp;
        int32_t capc = cstart + pc;

        /* Fused pristine Object.is(local, const_or_immutable_global) -> 1 single 64-bit cmp! */
        if (ois_hoisted) {
            int32_t oa = -1, ia = -1, arg_loc = -1, gat = -1, aft = 0;
            uint64_t rhs = 0;
            if (ois_match_call(c->ctx, ci.insns, ci.clen, pc, &oa, &ia, &arg_loc, &rhs, &gat, &aft)) {
                c_load_local(c, RDX, arg_loc);
                size_t j_slow_eq = 0, j_slow_neq = 0;
                int has_gcheck = 0;
                if (gat >= 0) {
                    JitGlobalIC *gic = jit_alloc_global_ic(c->ctx);
                    if (gic) {
                        has_gcheck = 1;
                        x_mov_ri64(a, RAX, (uint64_t)(uintptr_t)gic);
                        x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, proto_ver));
                        x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, ver));
                        size_t j_gc1 = x_jcc_rel32(a, CC_NE);
                        x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, kind));
                        x_cmp32_ri(a, R10, 4);
                        size_t j_gc2 = x_jcc_rel32(a, CC_NE);
                        size_t j_gc_ok = x_jmp_rel32(a);

                        size_t gc_slow = a->len;
                        x_patch_rel32(a, j_gc1, gc_slow); x_patch_rel32(a, j_gc2, gc_slow);
                        x_mov_rr(a, R8, RDX); /* lhs_pv */
                        x_mov_rr(a, RDI, RBX);
                        x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)gic);
                        x_mov_ri64(a, RDX, (uint64_t)(int64_t)gat);
                        x_mov_ri64(a, RCX, rhs);
                        x_mov_ri64(a, R9, (uint64_t)(int64_t)capc);
                        x_call_abs(a, (const void *)jit_h_ois_const_global);
                        x_reload_arenas(a);
                        c_check_exc(c, RAX);
                        x_test32_ri(a, RAX, 1);
                        j_slow_eq = x_jcc_rel32(a, CC_NE);
                        j_slow_neq = x_jmp_rel32(a);
                        x_patch_rel32(a, j_gc_ok, a->len);
                    }
                }
                if (gat < 0 || has_gcheck) {
                    x_mov_ri64(a, R10, rhs);
                    x_cmp_rr(a, RDX, R10);
                    /* Check trailing branch fusion! */
                    if (aft < ci.clen && !ci.insns[aft].is_target && ci.insns[aft].reachable &&
                        ci.insns[aft].op == OP_JT_KEEP) {
                        int32_t tgt = ci.insns[aft].a;
                        int32_t p_pop = aft + ci.insns[aft].len;
                        if (p_pop < ci.clen && !ci.insns[p_pop].is_target && ci.insns[p_pop].reachable &&
                            ci.insns[p_pop].op == OP_POP) {
                            size_t j_neq = x_jcc_rel32(a, CC_NE);
                            if (has_gcheck) x_patch_rel32(a, j_slow_eq, a->len);
                            x_mov_ri64(a, RAX, PV_TRUE);
                            x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                            c_add_fixup(c, x_jmp_rel32(a), tgt);
                            x_patch_rel32(a, j_neq, a->len);
                            if (has_gcheck) x_patch_rel32(a, j_slow_neq, a->len);
                            pc = p_pop + ci.insns[p_pop].len;
                            continue;
                        }
                    }
                    if (aft < ci.clen && !ci.insns[aft].is_target && ci.insns[aft].reachable &&
                        ci.insns[aft].op == OP_RETURN) {
                        size_t j_neq = x_jcc_rel32(a, CC_NE);
                        if (has_gcheck) x_patch_rel32(a, j_slow_eq, a->len);
                        x_mov_ri64(a, RAX, PV_TRUE);
                        size_t j_rd = x_jmp_rel32(a);
                        x_patch_rel32(a, j_neq, a->len);
                        if (has_gcheck) x_patch_rel32(a, j_slow_neq, a->len);
                        x_mov_ri64(a, RAX, PV_FALSE);
                        x_patch_rel32(a, j_rd, a->len);
                        x_mov_mr(a, RBP, caller_ret_off, RAX);
                        if (nret < 32) ret_jumps[nret++] = x_jmp_rel32(a);
                        pc = aft + ci.insns[aft].len;
                        continue;
                    }
                    size_t j_neq = x_jcc_rel32(a, CC_NE);
                    if (has_gcheck) x_patch_rel32(a, j_slow_eq, a->len);
                    x_mov_ri64(a, RAX, PV_TRUE);
                    size_t j_od = x_jmp_rel32(a);
                    x_patch_rel32(a, j_neq, a->len);
                    if (has_gcheck) x_patch_rel32(a, j_slow_neq, a->len);
                    x_mov_ri64(a, RAX, PV_FALSE);
                    x_patch_rel32(a, j_od, a->len);
                    x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                    pc = aft;
                    continue;
                }
            }
        }

        switch (in->op) {
            case OP_NOP: case OP_POP: break;
            case OP_UNDEF: x_mov_ri64(a, RAX, PV_UNDEF); x_mov_mr(a, RBP, c_stk_off(c, csp), RAX); break;
            case OP_NULL:  x_mov_ri64(a, RAX, PV_NULL);  x_mov_mr(a, RBP, c_stk_off(c, csp), RAX); break;
            case OP_TRUE:  x_mov_ri64(a, RAX, PV_TRUE);  x_mov_mr(a, RBP, c_stk_off(c, csp), RAX); break;
            case OP_FALSE: x_mov_ri64(a, RAX, PV_FALSE); x_mov_mr(a, RBP, c_stk_off(c, csp), RAX); break;
            case OP_CONST: x_mov_ri64(a, RAX, c->ctx->consts[in->a]); x_mov_mr(a, RBP, c_stk_off(c, csp), RAX); break;
            case OP_STR:   x_mov_ri64(a, RAX, pv_tag(VK_STR, in->a)); x_mov_mr(a, RBP, c_stk_off(c, csp), RAX); break;
            case OP_DUP:
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                break;
            case OP_SWAP:
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 2));
                x_mov_mr(a, RBP, c_stk_off(c, csp - 2), RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RDX);
                break;
            case OP_GET_LOCAL:
                c_load_local(c, RAX, in->a);
                x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                break;
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                c_store_local(c, in->a, RAX);
                break;
            case OP_INC_LOCAL: case OP_DEC_LOCAL: {
                c_load_local(c, RDX, in->a);
                size_t j_s = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RDX);
                x_mov_ri64(a, RAX, in->op == OP_INC_LOCAL ? 0x3FF0000000000000ULL : 0xBFF0000000000000ULL);
                x_movq_xr(a, XMM1, RAX);
                x_addsd(a, XMM0, XMM1);
                x_box_f64_canon(a, RAX, XMM0);
                c_store_local(c, in->a, RAX);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TO_NUM);
                x_mov_ri64(a, RCX, 1); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, capc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16); x_reload_arenas(a); c_check_exc(c, RAX);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 21); x_mov_rr(a, RCX, RAX);
                x_mov_ri64(a, R8, in->op == OP_DEC_LOCAL ? 1 : 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, capc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16); x_reload_arenas(a); c_check_exc(c, RAX);
                c_store_local(c, in->a, RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL: {
                c_load_local(c, RDX, in->a); c_load_local(c, RCX, in->b);
                size_t j_s1 = x_jnot_num(a, RDX, R10), j_s2 = x_jnot_num(a, RCX, R10);
                x_movq_xr(a, XMM0, RDX); x_movq_xr(a, XMM1, RCX);
                if (in->op == OP_ADD_LOCAL_LOCAL) x_addsd(a, XMM0, XMM1); else x_subsd(a, XMM0, XMM1);
                x_box_f64_canon(a, RAX, XMM0);
                c_store_local(c, in->a, RAX);
                size_t j_d = x_jmp_rel32(a);
                size_t sl = a->len; x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
                if (in->op == OP_ADD_LOCAL_LOCAL) {
                    x_mov_rr(a, RDI, RBX); x_mov_rr(a, RSI, RDX); x_mov_rr(a, RDX, RCX);
                    x_mov_ri64(a, RCX, (uint64_t)(int64_t)capc);
                    x_call_abs(a, (const void *)jit_h_add_slow);
                } else {
                    x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, OP_SUB);
                    x_mov_ri64(a, R8, (uint64_t)(int64_t)capc);
                    x_call_abs(a, (const void *)jit_h_arith_slow);
                }
                x_reload_arenas(a); c_check_exc(c, RAX); c_store_local(c, in->a, RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_GET_VAR:
                if (in->a == 0) {
                    c_load_local(c, RAX, in->b);
                } else {
                    c_resolve_var_slot(c, in->a, in->b);
                    x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                    x_mov_rm_sib(a, RAX, R11, R10, 3, 0);
                    x_mov_rr(a, RDX, RAX); x_shr_ri(a, RDX, 32);
                    x_cmp32_ri(a, RDX, (int32_t)HI_TAG_SEED);
                    size_t j_ns = x_jcc_rel32(a, CC_NE);
                    x_movsxd_rr(a, RCX, RAX); x_mov_rr(a, R8, R10);
                    x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_SEED_OBJ);
                    x_mov_rm(a, RDX, RBX, (int32_t)offsetof(JitCtx, world)); x_mov_ri64(a, R9, 0);
                    x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, capc);
                    x_call_abs(a, (const void *)jit_h_yield_simple);
                    x_add_ri(a, RSP, 16); x_reload_arenas(a); c_check_exc(c, RAX);
                    x_patch_rel32(a, j_ns, a->len);
                }
                x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                break;
            case OP_SET_VAR:
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                if (in->a == 0) c_store_local(c, in->b, RAX);
                else {
                    c_resolve_var_slot(c, in->a, in->b);
                    x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                    x_mov_mr_sib(a, R11, R10, 3, 0, RAX);
                }
                break;
            case OP_GET_LOCAL_PROP:
                c_load_local(c, RDX, in->a); c_emit_get_prop(c, RDX, in->b, capc, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                break;
            case OP_GET_LOCAL_METHOD:
                c_load_local(c, RDX, in->a); x_mov_mr(a, RBP, c_stk_off(c, csp + 1), RDX);
                c_emit_get_prop(c, RDX, in->b, capc, RAX); x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                break;
            case OP_GET_PROP:
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                c_emit_get_prop(c, RDX, in->a, capc, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                break;
            case OP_GET_PROP_KEEP:
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                c_emit_get_prop(c, RDX, in->a, capc, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                break;
            case OP_GET_METHOD:
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                x_mov_mr(a, RBP, c_stk_off(c, csp), RDX);
                c_emit_get_prop(c, RDX, in->a, capc, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                break;
            case OP_SET_PROP:
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                c_emit_set_prop(c, RDX, RCX, in->a, capc);
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                x_mov_mr(a, RBP, c_stk_off(c, csp - 2), RAX);
                break;
            case OP_SET_PROP_POP:
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                c_emit_set_prop(c, RDX, RCX, in->a, capc);
                break;
            case OP_ADD_PROP_POP:
                c_load_local(c, RDX, in->a);
                x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                c_emit_add_prop_pop(c, RDX, RCX, in->b, capc);
                break;
            case OP_GET_LOCAL_ELEM:
                c_load_local(c, RSI, in->a); c_load_local(c, RDX, in->b);
                c_emit_get_elem(c, RSI, RDX, capc, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                break;
            case OP_SET_LOCAL_ELEM_POP:
                c_load_local(c, RSI, in->a); c_load_local(c, RDX, in->b);
                x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                c_emit_set_elem(c, RSI, RDX, RCX, capc);
                break;
            case OP_GET_ELEM:
                x_mov_rm(a, RSI, RBP, c_stk_off(c, csp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                c_emit_get_elem(c, RSI, RDX, capc, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 2), RAX);
                break;
            case OP_SET_ELEM:
                x_mov_rm(a, RSI, RBP, c_stk_off(c, csp - 3));
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                c_emit_set_elem(c, RSI, RDX, RCX, capc);
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                x_mov_mr(a, RBP, c_stk_off(c, csp - 3), RAX);
                break;
            case OP_SET_ELEM_POP:
                x_mov_rm(a, RSI, RBP, c_stk_off(c, csp - 3));
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                c_emit_set_elem(c, RSI, RDX, RCX, capc);
                break;
            case OP_GET_GLOBAL:
                c_emit_get_global(c, in->a, capc, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                break;
            case OP_GET_GLOBAL_CALL:
                c_emit_get_global(c, in->a, capc, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp), RAX);
                x_mov_ri64(a, RAX, PV_UNDEF);
                x_mov_mr(a, RBP, c_stk_off(c, csp + 1), RAX);
                break;
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV: case OP_MOD:
                c_emit_arith_bin(c, in->op, csp, capc);
                break;
            case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR: case OP_SHR:
                c_emit_bit_bin(c, in->op, csp, capc);
                break;
            case OP_NEG: {
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                size_t j_s = x_jnot_num(a, RDX, R10);
                x_mov_ri64(a, R10, PV_NAN); x_cmp_rr(a, RDX, R10);
                size_t j_nan = x_jcc_rel32(a, CC_E);
                x_mov_ri64(a, R10, 0x8000000000000000ULL);
                rex_opt(a, 1, R10, RDX); e8(a, 0x31); modrm_reg(a, R10, RDX);
                x_patch_rel32(a, j_nan, a->len);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RDX);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 20); x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, capc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16); x_reload_arenas(a); c_check_exc(c, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_PLUS: case OP_TO_NUMERIC: {
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                size_t j_s = x_jnot_num(a, RDX, R10);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TO_NUM);
                x_mov_ri64(a, RCX, in->op == OP_TO_NUMERIC ? 1 : 0);
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, capc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16); x_reload_arenas(a); c_check_exc(c, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_INC: case OP_DEC: {
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                size_t j_s = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RDX);
                x_mov_ri64(a, RAX, in->op == OP_INC ? 0x3FF0000000000000ULL : 0xBFF0000000000000ULL);
                x_movq_xr(a, XMM1, RAX); x_addsd(a, XMM0, XMM1); x_box_f64_canon(a, RAX, XMM0);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 21); x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                x_mov_ri64(a, R8, in->op == OP_DEC ? 1 : 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, capc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16); x_reload_arenas(a); c_check_exc(c, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_BNOT: {
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                size_t j_s = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RDX); c_emit_to_int32_from_f64(c, XMM0, R8);
                x_not32(a, R8); x_movsxd_rr(a, R8, R8); x_cvtsi2sd64(a, XMM0, R8);
                x_movq_rx(a, RAX, XMM0); x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 0); x_mov_rm(a, RCX, RBP, c_stk_off(c, csp - 1));
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, capc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16); x_reload_arenas(a); c_check_exc(c, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_NOT: {
                int32_t npc = pc + in->len;
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                if (npc < ci.clen && !ci.insns[npc].is_target && ci.insns[npc].reachable &&
                    (ci.insns[npc].op == OP_JF || ci.insns[npc].op == OP_JT)) {
                    c_emit_cond_jump(c, RAX, ci.insns[npc].op == OP_JF ? 1 : 0, ci.insns[npc].a);
                    pc = npc + ci.insns[npc].len;
                    continue;
                }
                c_emit_not_val(c, RAX, csp - 1);
                break;
            }
            case OP_TYPEOF:
                x_mov_rr(a, RDI, RBX); x_mov_rm(a, RSI, RBP, c_stk_off(c, csp - 1));
                x_call_abs(a, (const void *)jit_h_typeof);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 1), RAX);
                break;
            case OP_LT: case OP_GT: case OP_LE: case OP_GE: {
                int32_t npc = pc + in->len;
                if (npc < ci.clen && !ci.insns[npc].is_target && ci.insns[npc].reachable &&
                    (ci.insns[npc].op == OP_JF || ci.insns[npc].op == OP_JT)) {
                    c_emit_rel_cmp(c, in->op, csp, capc, ci.insns[npc].op == OP_JF ? 1 : 2, ci.insns[npc].a);
                    pc = npc + ci.insns[npc].len;
                    continue;
                }
                c_emit_rel_cmp(c, in->op, csp, capc, 0, 0);
                break;
            }
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: {
                c_load_local(c, RDX, in->a); c_load_local(c, RCX, in->b);
                size_t j_s1 = x_jnot_num(a, RDX, R10), j_s2 = x_jnot_num(a, RCX, R10);
                x_movq_xr(a, XMM0, RDX); x_movq_xr(a, XMM1, RCX); x_ucomisd(a, XMM1, XMM0);
                c_add_fixup(c, x_jcc_rel32(a, in->op == OP_LT_LOCAL_JF ? CC_BE : CC_B), in->c);
                size_t j_d = x_jmp_rel32(a);
                size_t sl = a->len; x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, in->op == OP_LT_LOCAL_JF ? OP_LT : OP_LE);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)capc);
                x_call_abs(a, (const void *)jit_h_cmp_slow);
                x_reload_arenas(a); c_check_exc(c, RAX);
                x_test32_ri(a, RAX, 1); c_add_fixup(c, x_jcc_rel32(a, CC_E), in->c);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_LT_IMM_JF: case OP_GT_IMM_JF: {
                c_load_local(c, RDX, in->a);
                size_t j_s1 = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RDX);
                x_mov_ri64(a, RAX, pv_from_f64((double)in->b)); x_movq_xr(a, XMM1, RAX);
                if (in->op == OP_LT_IMM_JF) { x_ucomisd(a, XMM1, XMM0); c_add_fixup(c, x_jcc_rel32(a, CC_BE), in->c); }
                else                        { x_ucomisd(a, XMM0, XMM1); c_add_fixup(c, x_jcc_rel32(a, CC_BE), in->c); }
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s1, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, in->op == OP_LT_IMM_JF ? OP_LT : OP_GT);
                x_mov_ri64(a, RCX, pv_from_f64((double)in->b)); x_mov_ri64(a, R8, (uint64_t)(int64_t)capc);
                x_call_abs(a, (const void *)jit_h_cmp_slow);
                x_reload_arenas(a); c_check_exc(c, RAX);
                x_test32_ri(a, RAX, 1); c_add_fixup(c, x_jcc_rel32(a, CC_E), in->c);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_LT_LEN_JF: {
                c_load_local(c, RSI, in->a); c_load_local(c, RDX, in->b);
                size_t j_s1 = x_jnot_num(a, RSI, R10);
                x_mov_rr(a, R10, RDX); x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
                size_t j_chk_str = x_jcc_rel32(a, CC_NE);
                x_mov32_rr(a, R10, RDX); x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
                x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
                x_cmp32_ri(a, RAX, OC_ARRAY); size_t j_s3 = x_jcc_rel32(a, CC_NE);
                x_mov32_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
                size_t j_cmp = x_jmp_rel32(a);
                x_patch_rel32(a, j_chk_str, a->len);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_STR); size_t j_s2 = x_jcc_rel32(a, CC_NE);
                x_mov32_rr(a, R10, RDX); x_imul_rri(a, R11, R10, (int32_t)sizeof(GsStr));
                x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, strs));
                x_mov_rm_sib(a, RAX, R10, R11, 0, (int32_t)offsetof(GsStr, len));
                x_patch_rel32(a, j_cmp, a->len);
                x_cvtsi2sd64(a, XMM1, RAX); x_movq_xr(a, XMM0, RSI); x_ucomisd(a, XMM1, XMM0);
                c_add_fixup(c, x_jcc_rel32(a, CC_BE), in->c);
                size_t j_d = x_jmp_rel32(a);
                size_t sl = a->len; x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl); x_patch_rel32(a, j_s3, sl);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RCX, (uint64_t)(int64_t)capc);
                x_call_abs(a, (const void *)jit_h_lt_len_slow);
                x_reload_arenas(a); c_check_exc(c, RAX);
                x_test_rr(a, RAX, RAX); c_add_fixup(c, x_jcc_rel32(a, CC_E), in->c);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_SEQ: case OP_SNE: {
                int neg = (in->op == OP_SNE);
                x_mov_rm(a, RSI, RBP, c_stk_off(c, csp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                size_t j_n1 = x_jnot_num(a, RSI, R10), j_n2 = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RSI); x_movq_xr(a, XMM1, RDX); x_ucomisd(a, XMM0, XMM1);
                size_t j_np = x_jcc_rel32(a, CC_P), j_ne = x_jcc_rel32(a, CC_NE);
                x_mov_ri64(a, RAX, neg ? PV_FALSE : PV_TRUE); size_t j_d1 = x_jmp_rel32(a);
                size_t nf = a->len; x_patch_rel32(a, j_np, nf); x_patch_rel32(a, j_ne, nf);
                x_mov_ri64(a, RAX, neg ? PV_TRUE : PV_FALSE); size_t j_d2 = x_jmp_rel32(a);
                size_t tl = a->len; x_patch_rel32(a, j_n1, tl); x_patch_rel32(a, j_n2, tl);
                x_cmp_rr(a, RSI, RDX); size_t j_tq = x_jcc_rel32(a, CC_NE);
                x_mov_ri64(a, RAX, neg ? PV_FALSE : PV_TRUE); size_t j_d3 = x_jmp_rel32(a);
                x_patch_rel32(a, j_tq, a->len);
                x_mov_rr(a, RDI, RBX); x_call_abs(a, (const void *)jit_h_seq);
                x_test_rr(a, RAX, RAX); size_t j_hq = x_jcc_rel32(a, CC_NE);
                x_mov_ri64(a, RAX, neg ? PV_TRUE : PV_FALSE); size_t j_d4 = x_jmp_rel32(a);
                x_patch_rel32(a, j_hq, a->len); x_mov_ri64(a, RAX, neg ? PV_FALSE : PV_TRUE);
                size_t sd = a->len;
                x_patch_rel32(a, j_d1, sd); x_patch_rel32(a, j_d2, sd);
                x_patch_rel32(a, j_d3, sd); x_patch_rel32(a, j_d4, sd);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 2), RAX);
                break;
            }
            case OP_EQ: case OP_NE:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(c, csp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(c, csp - 1));
                x_mov_ri64(a, RCX, in->op == OP_NE ? 1 : 0);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)capc);
                x_call_abs(a, (const void *)jit_h_loose_eq);
                x_reload_arenas(a); c_check_exc(c, RAX);
                x_mov_mr(a, RBP, c_stk_off(c, csp - 2), RAX);
                break;
            case OP_JMP:
                c_add_fixup(c, x_jmp_rel32(a), in->a);
                break;
            case OP_JF: case OP_JF_KEEP:
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                c_emit_cond_jump(c, RAX, 0, in->a);
                break;
            case OP_JT: case OP_JT_KEEP:
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                c_emit_cond_jump(c, RAX, 1, in->a);
                break;
            case OP_JNN_KEEP: {
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                x_mov_rr(a, R10, RAX); x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_UNDEF);
                size_t j_nu = x_jcc_rel32(a, CC_E);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
                c_add_fixup(c, x_jcc_rel32(a, CC_NE), in->a);
                x_patch_rel32(a, j_nu, a->len);
                break;
            }
            case OP_CALL:
                c_emit_call(c, csp, in->a, capc, -1);
                break;
            case OP_RETURN:
                x_mov_rm(a, RAX, RBP, c_stk_off(c, csp - 1));
                x_mov_mr(a, RBP, caller_ret_off, RAX);
                if (nret < 32) ret_jumps[nret++] = x_jmp_rel32(a);
                break;
            case OP_RET_UNDEF:
                x_mov_ri64(a, RAX, PV_UNDEF);
                x_mov_mr(a, RBP, caller_ret_off, RAX);
                if (nret < 32) ret_jumps[nret++] = x_jmp_rel32(a);
                break;
        }
        pc += in->len;
    }

    /* Patch callee internal jumps & restore caller Comp state */
    for (size_t i = 0; i < c->nfix; i++) {
        x_patch_rel32(a, c->fixups[i].patch_at, cpcs[c->fixups[i].target_pc]);
    }
    free(c->fixups);
    free(cpcs);
    free(ci.insns);

    c->loc_base_off = sv_loc; c->stk_base_off = sv_stk; c->env_slot_off = sv_env;
    c->flat_locals = sv_flat; c->strict = sv_strict; c->inlining = sv_inl;
    c->fixups = sv_fix; c->nfix = sv_nfix; c->capfix = sv_capfix;

    /* Fallback slow path when inline guard fails: emit normal c_emit_call! */
    size_t j_inl_end = x_jmp_rel32(a);
    size_t guard_fail = a->len;
    x_patch_rel32(a, j_g1, guard_fail);
    x_patch_rel32(a, j_g2, guard_fail);
    x_patch_rel32(a, j_g3, guard_fail);
    x_patch_rel32(a, j_g4, guard_fail);
    if (ci.reads_outer_env) x_patch_rel32(a, j_g5, guard_fail);
    if (ois_hoisted) x_patch_rel32(a, j_ois_fail, guard_fail);
    c_emit_call(c, sp, argc, abs_pc, rel_pc);

    size_t done_lbl = a->len;
    x_patch_rel32(a, j_inl_end, done_lbl);
    for (int i = 0; i < nret; i++) x_patch_rel32(a, ret_jumps[i], done_lbl);
    return 1;
}

/* Slow fallback helper for fused batch object literal allocation (OP_NEW_OBJECT + k * OP_DEFINE_FIELD) */
static uint64_t jit_h_new_obj_batch(JitCtx *ctx, const int32_t *keys, const uint64_t *vals, int64_t k) {
    int32_t oid = jit_alloc_obj(ctx, (int32_t)ctx->p_object, OC_PLAIN);
    for (int64_t i = 0; i < k; i++) {
        jit_alloc_prop(ctx, oid, keys[i], vals[i], PF_DEFAULT);
    }
    return pv_tag(VK_OBJ, oid);
}

/* -------------------------------------------------------------------------
 * Optional Unboxed i64 Self-Recursive Numeric Fast Entry (fib, ack, etc.)
 * ------------------------------------------------------------------------- */
static size_t try_emit_i64_fast_entry(Comp *c, int32_t *out_self_global_name, JitGlobalIC **out_self_ic) {
    /* Detect pure numeric self-recursive functions with 1 simple param like:
     *   function fib(n) { return n < 2 ? n : fib(n-1) + fib(n-2); }
     * Note: non-arrow functions have this_slot >= 0 even when `this` is never read;
     * verify this_slot is simply never accessed by any reachable instruction! */
    if (!c->flat_locals || c->has_try || c->tm->nparams != 1 || c->tm->param_start < 0 ||
        c->tm->args_slot >= 0 || c->clen > 64) return 0;

    int32_t self_gname = -1;
    int32_t nself_calls = 0;
    int32_t p0 = c->tm->param_start;
    int32_t ts = c->tm->this_slot;

    for (int32_t pc = 0; pc < c->clen; ) {
        DecInsn *in = &c->insns[pc];
        if (!in->reachable) { pc += in->len; continue; }
        switch (in->op) {
            case OP_NOP: case OP_POP: case OP_ADD: case OP_SUB: case OP_RETURN:
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE:
            case OP_JF: case OP_JT: case OP_JMP:
                break;
            case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                if (ts >= 0 && in->a == ts) return 0;
                break;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                if (ts >= 0 && (in->a == ts || in->b == ts)) return 0;
                break;
            case OP_GET_LOCAL: case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                if (ts >= 0 && in->a == ts) return 0;
                break;
            case OP_CONST: {
                uint64_t u = c->ctx->consts[in->a];
                if (u >= PV_TAG) return 0;
                double d = pv_f64(u);
                int64_t iv = (int64_t)d;
                if ((double)iv != d || iv < -1000000 || iv > 1000000) return 0;
                break;
            }
            case OP_GET_GLOBAL_CALL:
                if (self_gname < 0) self_gname = in->a;
                else if (self_gname != in->a) return 0;
                break;
            case OP_CALL:
                if (in->a != 1) return 0;
                nself_calls++;
                break;
            default:
                return 0;
        }
        pc += in->len;
    }
    if (nself_calls == 0 || self_gname < 0) return 0;

    JitGlobalIC *gic = jit_alloc_global_ic(c->ctx);
    if (!gic) return 0;
    *out_self_global_name = self_gname;
    *out_self_ic = gic;

    /* Emit unboxed i64 fast function:
     *   ABI: rdi = int64_t n (arg0), returns rax = int64_t result.
     *   Overflow / stack overflow sets r10 = 1 and returns immediately (checked via test r10, r10).
     */
    AsmBuf *a = c->a;
    while ((a->len & 15) != 0) e8(a, 0x90);
    size_t entry_i64 = a->len;

    int32_t fsz = ((c->nslots + c->max_vsp + 2) * 8 + 15) & ~15;
    int32_t loc0 = 0;
    int32_t stk0 = -8 * c->nslots;
    #define I64_LOC(s) (loc0 - 8 * ((s) + 1))
    #define I64_STK(s) (stk0 - 8 * ((s) + 1))

    /* Zero-frame leaf base-case fast path:
     *   Supports BOTH:
     *   (A) OP_LT_IMM_JF(p0, imm, else_pc) -> return p0 / const
     *   (B) OP_GET_LOCAL(p0); OP_CONST(k); OP_LT; OP_JF(else_pc) -> return p0 / const */
    int fast_base_target = -1;
    size_t j_fast_rec = 0;
    {
        int32_t cmp_imm = 0, then_pc = -1, else_pc = -1;
        if (c->insns[0].op == OP_LT_IMM_JF && c->insns[0].a == p0) {
            cmp_imm = c->insns[0].b;
            then_pc = c->insns[0].len;
            else_pc = c->insns[0].c;
        } else if (c->insns[0].op == OP_GET_LOCAL && c->insns[0].a == p0) {
            int32_t p1 = c->insns[0].len;
            int32_t p2 = p1 < c->clen ? p1 + c->insns[p1].len : c->clen;
            int32_t p3 = p2 < c->clen ? p2 + c->insns[p2].len : c->clen;
            if (p3 < c->clen && !c->insns[p1].is_target && !c->insns[p2].is_target && !c->insns[p3].is_target &&
                c->insns[p1].op == OP_CONST && c->insns[p2].op == OP_LT && c->insns[p3].op == OP_JF) {
                cmp_imm = (int32_t)(int64_t)pv_f64(c->ctx->consts[c->insns[p1].a]);
                then_pc = p3 + c->insns[p3].len;
                else_pc = c->insns[p3].a;
            }
        }
        if (then_pc >= 0 && then_pc < c->clen && !c->insns[then_pc].is_target) {
            int32_t ret_pc = then_pc + c->insns[then_pc].len;
            int is_ret = 0;
            if (ret_pc < c->clen && !c->insns[ret_pc].is_target) {
                if (c->insns[ret_pc].op == OP_RETURN) is_ret = 1;
                else if (c->insns[ret_pc].op == OP_JMP) {
                    int32_t jp = c->insns[ret_pc].a;
                    if (jp >= 0 && jp < c->clen && c->insns[jp].op == OP_RETURN) is_ret = 1;
                }
            }
            if (is_ret) {
                if (c->insns[then_pc].op == OP_GET_LOCAL && c->insns[then_pc].a == p0) {
                    x_cmp_ri(a, RDI, cmp_imm);
                    j_fast_rec = x_jcc_rel32(a, CC_GE);
                    x_mov_rr(a, RAX, RDI);
                    x_ret(a);
                    fast_base_target = else_pc;
                } else if (c->insns[then_pc].op == OP_CONST) {
                    int64_t cv = (int64_t)pv_f64(c->ctx->consts[c->insns[then_pc].a]);
                    x_cmp_ri(a, RDI, cmp_imm);
                    j_fast_rec = x_jcc_rel32(a, CC_GE);
                    x_mov_ri64(a, RAX, (uint64_t)cv);
                    x_ret(a);
                    fast_base_target = else_pc;
                }
            }
        }
    }

    if (fast_base_target >= 0) x_patch_rel32(a, j_fast_rec, a->len);
    x_push(a, RBP);
    x_mov_rr(a, RBP, RSP);
    x_sub_ri(a, RSP, fsz);
    x_cmp_rm(a, RSP, RBX, (int32_t)offsetof(JitCtx, stack_limit));
    size_t j_stk_ovf = x_jcc_rel32(a, CC_BE);
    x_mov_mr(a, RBP, I64_LOC(p0), RDI);

    size_t *ipcs = (size_t *)calloc((size_t)(c->clen + 1), sizeof(size_t));
    Fixup *ifix = (Fixup *)malloc((size_t)(c->clen * 2 + 16) * sizeof(Fixup));
    size_t nifix = 0;
    Fixup *ovfs = (Fixup *)malloc((size_t)(c->clen * 2 + 16) * sizeof(Fixup));
    size_t novfs = 0;
    if (!ipcs || !ifix || !ovfs) { free(ipcs); free(ifix); free(ovfs); return 0; }
    ovfs[novfs++] = (Fixup){ j_stk_ovf, 0 };

    if (fast_base_target >= 0) {
        ifix[nifix++] = (Fixup){ x_jmp_rel32(a), fast_base_target };
    }

    for (int32_t pc = 0; pc < c->clen; ) {
        DecInsn *in = &c->insns[pc];
        ipcs[pc] = a->len;
        if (!in->reachable) { pc += in->len; continue; }
        int32_t sp = in->vsp;
        /* Peephole: OP_GET_LOCAL(loc) + OP_CONST(k) + OP_SUB/OP_ADD + OP_CALL(1) -> direct self-call! */
        if (in->op == OP_GET_LOCAL) {
            int32_t pc1 = pc + in->len;
            int32_t pc2 = (pc1 < c->clen) ? (pc1 + c->insns[pc1].len) : c->clen;
            int32_t pc3 = (pc2 < c->clen) ? (pc2 + c->insns[pc2].len) : c->clen;
            if (pc3 < c->clen && !c->insns[pc1].is_target && !c->insns[pc2].is_target && !c->insns[pc3].is_target &&
                c->insns[pc1].op == OP_CONST &&
                (c->insns[pc2].op == OP_SUB || c->insns[pc2].op == OP_ADD) &&
                c->insns[pc3].op == OP_CALL && c->insns[pc3].a == 1) {
                int32_t kv = (int32_t)(int64_t)pv_f64(c->ctx->consts[c->insns[pc1].a]);
                x_mov_rm(a, RDI, RBP, I64_LOC(in->a));
                if (c->insns[pc2].op == OP_SUB) x_sub32_ri(a, RDI, kv);
                else                            x_add32_ri(a, RDI, kv);
                ovfs[novfs++] = (Fixup){ x_jcc_rel32(a, CC_O), 0 };
                x_movsxd_rr(a, RDI, RDI);
                x_call_rel32_self(a, entry_i64);
                x_test_rr(a, R10, R10);
                ovfs[novfs++] = (Fixup){ x_jcc_rel32(a, CC_NE), 0 };
                /* Extra peephole: if immediately followed by OP_ADD + OP_RETURN, add directly and return! */
                int32_t pc4 = pc3 + c->insns[pc3].len;
                int32_t pc5 = (pc4 < c->clen) ? (pc4 + c->insns[pc4].len) : c->clen;
                if (pc5 < c->clen && !c->insns[pc4].is_target &&
                    c->insns[pc4].op == OP_ADD && c->insns[pc5].op == OP_RETURN) {
                    x_mov_rm(a, RDX, RBP, I64_STK(sp - 3));
                    x_add32_rr(a, RAX, RDX);
                    ovfs[novfs++] = (Fixup){ x_jcc_rel32(a, CC_O), 0 };
                    x_movsxd_rr(a, RAX, RAX);
                    x_mov_rr(a, RSP, RBP);
                    x_pop(a, RBP);
                    x_ret(a);
                    pc = c->insns[pc5].is_target ? pc5 : (pc5 + c->insns[pc5].len);
                    continue;
                }
                x_mov_mr(a, RBP, I64_STK(sp - 2), RAX);
                pc = pc3 + c->insns[pc3].len;
                continue;
            }
        }
        switch (in->op) {
            case OP_NOP: case OP_POP: break;
            case OP_CONST: {
                int64_t iv = (int64_t)pv_f64(c->ctx->consts[in->a]);
                x_mov_ri64(a, RAX, (uint64_t)iv);
                x_mov_mr(a, RBP, I64_STK(sp), RAX);
                break;
            }
            case OP_GET_LOCAL:
                x_mov_rm(a, RAX, RBP, I64_LOC(in->a));
                x_mov_mr(a, RBP, I64_STK(sp), RAX);
                break;
            case OP_SET_LOCAL:
            case OP_SET_LOCAL_POP:
                x_mov_rm(a, RAX, RBP, I64_STK(sp - 1));
                x_mov_mr(a, RBP, I64_LOC(in->a), RAX);
                break;
            case OP_GET_GLOBAL_CALL:
                break;
            case OP_CALL: {
                x_mov_rm(a, RDI, RBP, I64_STK(sp - 1));
                x_call_rel32_self(a, entry_i64);
                x_test_rr(a, R10, R10);
                ovfs[novfs++] = (Fixup){ x_jcc_rel32(a, CC_NE), 0 };
                x_mov_mr(a, RBP, I64_STK(sp - 3), RAX);
                break;
            }
            case OP_ADD:
                x_mov_rm(a, RAX, RBP, I64_STK(sp - 2));
                x_mov_rm(a, RDX, RBP, I64_STK(sp - 1));
                x_add32_rr(a, RAX, RDX);
                ovfs[novfs++] = (Fixup){ x_jcc_rel32(a, CC_O), 0 };
                x_movsxd_rr(a, RAX, RAX);
                x_mov_mr(a, RBP, I64_STK(sp - 2), RAX);
                break;
            case OP_SUB:
                x_mov_rm(a, RAX, RBP, I64_STK(sp - 2));
                x_mov_rm(a, RDX, RBP, I64_STK(sp - 1));
                x_sub32_rr(a, RAX, RDX);
                ovfs[novfs++] = (Fixup){ x_jcc_rel32(a, CC_O), 0 };
                x_movsxd_rr(a, RAX, RAX);
                x_mov_mr(a, RBP, I64_STK(sp - 2), RAX);
                break;
            case OP_LT_IMM_JF:
                x_mov_rm(a, RAX, RBP, I64_LOC(in->a));
                x_cmp_ri(a, RAX, in->b);
                ifix[nifix++] = (Fixup){ x_jcc_rel32(a, CC_GE), in->c };
                break;
            case OP_GT_IMM_JF:
                x_mov_rm(a, RAX, RBP, I64_LOC(in->a));
                x_cmp_ri(a, RAX, in->b);
                ifix[nifix++] = (Fixup){ x_jcc_rel32(a, CC_LE), in->c };
                break;
            case OP_LT_LOCAL_JF:
                x_mov_rm(a, RAX, RBP, I64_LOC(in->a));
                x_cmp_rm(a, RAX, RBP, I64_LOC(in->b));
                ifix[nifix++] = (Fixup){ x_jcc_rel32(a, CC_GE), in->c };
                break;
            case OP_LE_LOCAL_JF:
                x_mov_rm(a, RAX, RBP, I64_LOC(in->a));
                x_cmp_rm(a, RAX, RBP, I64_LOC(in->b));
                ifix[nifix++] = (Fixup){ x_jcc_rel32(a, CC_G), in->c };
                break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE: {
                int next_pc = pc + in->len;
                int cc_false = CC_GE;
                if (in->op == OP_LE) cc_false = CC_G;
                else if (in->op == OP_GT) cc_false = CC_LE;
                else if (in->op == OP_GE) cc_false = CC_L;
                else if (in->op == OP_SEQ) cc_false = CC_NE;
                else if (in->op == OP_SNE) cc_false = CC_E;
                x_mov_rm(a, RAX, RBP, I64_STK(sp - 2));
                x_cmp_rm(a, RAX, RBP, I64_STK(sp - 1));
                if (next_pc < c->clen && !c->insns[next_pc].is_target && c->insns[next_pc].op == OP_JF) {
                    ifix[nifix++] = (Fixup){ x_jcc_rel32(a, cc_false), c->insns[next_pc].a };
                    pc = next_pc + c->insns[next_pc].len;
                    continue;
                } else {
                    size_t jf = x_jcc_rel32(a, cc_false);
                    x_mov_ri64(a, RAX, 1);
                    size_t jt = x_jmp_rel32(a);
                    x_patch_rel32(a, jf, a->len);
                    x_mov_ri64(a, RAX, 0);
                    x_patch_rel32(a, jt, a->len);
                    x_mov_mr(a, RBP, I64_STK(sp - 2), RAX);
                }
                break;
            }
            case OP_JMP:
                ifix[nifix++] = (Fixup){ x_jmp_rel32(a), in->a };
                break;
            case OP_JF:
                x_mov_rm(a, RAX, RBP, I64_STK(sp - 1));
                x_test_rr(a, RAX, RAX);
                ifix[nifix++] = (Fixup){ x_jcc_rel32(a, CC_E), in->a };
                break;
            case OP_JT:
                x_mov_rm(a, RAX, RBP, I64_STK(sp - 1));
                x_test_rr(a, RAX, RAX);
                ifix[nifix++] = (Fixup){ x_jcc_rel32(a, CC_NE), in->a };
                break;
            case OP_RETURN:
                x_mov_rm(a, RAX, RBP, I64_STK(sp - 1));
                x_mov_rr(a, RSP, RBP);
                x_pop(a, RBP);
                x_ret(a);
                break;
        }
        pc += in->len;
    }

    size_t ovf_lbl = a->len;
    for (size_t i = 0; i < novfs; i++) x_patch_rel32(a, ovfs[i].patch_at, ovf_lbl);
    x_mov_ri64(a, R10, 1);
    x_mov_rr(a, RSP, RBP);
    x_pop(a, RBP);
    x_ret(a);

    for (size_t i = 0; i < nifix; i++) x_patch_rel32(a, ifix[i].patch_at, ipcs[ifix[i].target_pc]);
    free(ipcs); free(ifix); free(ovfs);
    #undef I64_LOC
    #undef I64_STK
    return entry_i64;
}

/* -------------------------------------------------------------------------
 * Optional Fast Self-Recursive 1-Param Generic Entry (tree-walk sum(n), etc.)
 * ABI: RDI = arg0_pv, R8 = PV_TAG, R10 = 0 (set to 1 on bailout), RAX = return_pv.
 * Zero-frame leaf base case + single per-call OC_PLAIN validation + direct call rel32!
 * ------------------------------------------------------------------------- */
static uint64_t jit_h_oloop_prop_miss(JitCtx *ctx, JitPropIC *ic, uint64_t obj_pv, int32_t key);

static size_t try_emit_self1_fast_entry(Comp *c, int32_t *out_self_global_name, JitGlobalIC **out_self_ic) {
    if (!c->flat_locals || c->has_try || c->tm->nparams != 1 || c->tm->param_start < 0 ||
        c->nslots > 8 || c->clen > 48 || c->max_vsp > 20) return 0;
    int32_t p0 = c->tm->param_start;
    int32_t ts = c->tm->this_slot;
    DecInsn *insns = c->insns;
    int32_t self_gname = -1;
    int nself_calls = 0;
    int uses_p0_prop = 0;

    for (int32_t pc = 0; pc < c->clen; ) {
        DecInsn *in = &insns[pc];
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        switch (in->op) {
            case OP_NOP: case OP_UNDEF: case OP_NULL: case OP_TRUE: case OP_FALSE:
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_JMP: case OP_JF: case OP_JT: case OP_RETURN:
                break;
            case OP_CONST:
                if (c->ctx->consts[in->a] >= PV_TAG) return 0;
                break;
            case OP_GET_LOCAL:
                if (in->a != p0 || in->a == ts) return 0;
                break;
            case OP_GET_LOCAL_PROP:
                if (in->a != p0 || in->a == ts || in->b < 0) return 0;
                uses_p0_prop = 1;
                break;
            case OP_GET_GLOBAL_CALL:
                if (self_gname < 0) self_gname = in->a;
                else if (self_gname != in->a) return 0;
                break;
            case OP_CALL:
                if (in->a != 1) return 0;
                nself_calls++;
                break;
            case OP_NOT: {
                int32_t npc = pc + in->len;
                if (npc >= c->clen || insns[npc].is_target || (insns[npc].op != OP_JF && insns[npc].op != OP_JT)) return 0;
                pc = npc + insns[npc].len;
                continue;
            }
            case OP_SEQ: case OP_SNE: case OP_LT: case OP_LE: case OP_GT: case OP_GE: {
                int32_t npc = pc + in->len;
                if (npc >= c->clen || insns[npc].is_target || (insns[npc].op != OP_JF && insns[npc].op != OP_JT)) return 0;
                pc = npc + insns[npc].len;
                continue;
            }
            default:
                return 0;
        }
        pc += in->len;
    }
    if (self_gname < 0 || nself_calls < 1 || !uses_p0_prop) return 0;

    JitGlobalIC *gic = jit_alloc_global_ic(c->ctx);
    if (!gic) return 0;
    *out_self_global_name = self_gname;
    *out_self_ic = gic;

    AsmBuf *a = c->a;
    while ((a->len & 15) != 0) e8(a, 0x90);
    size_t entry_s1 = a->len;

    /* Check zero-frame leaf base case at pc == 0:
     * Form A: OP_GET_LOCAL(p0), OP_JT(else_pc), OP_CONST(k), OP_RETURN  (Goose compiles `if (!n)` directly to OP_JT!)
     * Form B: OP_GET_LOCAL(p0), OP_NOT, OP_JF(else_pc), OP_CONST(k), OP_RETURN */
    int32_t skip_pc = 0;
    int has_zero_leaf = 0;
    if (c->clen >= 4 && insns[0].op == OP_GET_LOCAL && insns[0].a == p0) {
        int32_t p1 = insns[0].len;
        int32_t p_branch = -1;
        if (p1 < c->clen && !insns[p1].is_target && insns[p1].op == OP_JT) {
            p_branch = p1;
        } else if (p1 < c->clen && !insns[p1].is_target && insns[p1].op == OP_NOT) {
            int32_t p2 = p1 + insns[p1].len;
            if (p2 < c->clen && !insns[p2].is_target && insns[p2].op == OP_JF) p_branch = p2;
        }
        if (p_branch >= 0) {
            int32_t p3 = p_branch + insns[p_branch].len;
            int32_t else_pc = insns[p_branch].a;
            if (p3 < c->clen && !insns[p3].is_target && insns[p3].op == OP_CONST) {
                int32_t p4 = p3 + insns[p3].len;
                if (p4 < c->clen && !insns[p4].is_target && insns[p4].op == OP_RETURN &&
                    else_pc >= p4 + insns[p4].len && else_pc < c->clen) {
                    uint64_t leaf_val = c->ctx->consts[insns[p3].a];
                    /* Leaf check: if RDI is VK_OBJ -> truthy (fall into body)!
                     * If RDI is PV_NULL / PV_UNDEF / PV_FALSE / +0.0 -> return leaf_val immediately! */
                    x_mov_rr(a, RAX, RDI);
                    x_shr_ri(a, RAX, 32);
                    x_cmp32_ri(a, RAX, (int32_t)HI_TAG_OBJ);
                    size_t j_is_obj = x_jcc_rel32(a, CC_E);
                    x_cmp32_ri(a, RAX, (int32_t)HI_TAG_NULL);
                    size_t j_leaf1 = x_jcc_rel32(a, CC_E);
                    x_cmp32_ri(a, RAX, (int32_t)HI_TAG_UNDEF);
                    size_t j_leaf2 = x_jcc_rel32(a, CC_E);
                    x_mov_ri64(a, RAX, PV_FALSE);
                    x_cmp_rr(a, RDI, RAX);
                    size_t j_leaf3 = x_jcc_rel32(a, CC_E);
                    x_test_rr(a, RDI, RDI);
                    size_t j_leaf4 = x_jcc_rel32(a, CC_E);
                    x_mov_ri64(a, R10, 1);
                    x_ret(a);

                    size_t lf_lbl = a->len;
                    x_patch_rel32(a, j_leaf1, lf_lbl); x_patch_rel32(a, j_leaf2, lf_lbl);
                    x_patch_rel32(a, j_leaf3, lf_lbl); x_patch_rel32(a, j_leaf4, lf_lbl);
                    x_mov_ri64(a, RAX, leaf_val);
                    x_ret(a);

                    x_patch_rel32(a, j_is_obj, a->len);
                    skip_pc = else_pc;
                    has_zero_leaf = 1;
                }
            }
        }
    }

    /* Stack limit check before frame setup */
    size_t bail_jumps[256]; size_t nbails = 0;
    #define S1_BAIL(cc_) do { if (nbails < 256) bail_jumps[nbails++] = x_jcc_rel32(a, (cc_)); } while (0)
    x_cmp_rm(a, RSP, RBX, (int32_t)offsetof(JitCtx, stack_limit));
    size_t j_stk_bail = x_jcc_rel32(a, CC_BE);

    /* Minimal frame: [rbp-8]=arg0, [rbp-16]=first, [rbp-24]=last, [rbp-32..-128]=vstack[0..12] */
    x_push(a, RBP);
    x_mov_rr(a, RBP, RSP);
    x_sub_ri(a, RSP, 128);
    #define S1_ARG0  (-8)
    #define S1_FIRST (-16)
    #define S1_LAST  (-24)
    #define S1_STK(s_) (-32 - 8 * (s_))

    x_mov_mr(a, RBP, S1_ARG0, RDI);
    /* Validate arg0 as OC_PLAIN ONCE right after zero-leaf (supports BOTH contiguous AND non-contiguous trees!)
     * S1_FIRST = o->first (>= 0); S1_LAST = o->last if contiguous, else -1 (signals inline linked-list walk!) */
    if (has_zero_leaf) {
        /* We ALREADY know RDI is VK_OBJ! */
        x_mov32_rr(a, R11, RDI);
        x_imul_rri(a, R11, R11, (int32_t)sizeof(GsObj));
        x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
        x_cmp32_ri(a, RAX, OC_PLAIN); S1_BAIL(CC_NE);
        x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
        x_test_rr(a, RAX, RAX); S1_BAIL(CC_NS);
        x_movsxd_rm_sib(a, R9, R12, R11, 0, (int32_t)offsetof(GsObj, first));
        x_test_rr(a, R9, R9); S1_BAIL(CC_S);
        x_movsxd_rm_sib(a, RCX, R12, R11, 0, (int32_t)offsetof(GsObj, last));
        x_mov_rr(a, RAX, RCX); x_sub_rr(a, RAX, R9); x_add_ri(a, RAX, 1);
        x_movsxd_rm_sib(a, RDX, R12, R11, 0, (int32_t)offsetof(GsObj, count));
        x_cmp32_rr(a, RAX, RDX);
        size_t j_is_contig = x_jcc_rel32(a, CC_E);
        x_cmp32_ri(a, RDX, 6); S1_BAIL(CC_G);
        x_mov_ri64(a, RCX, (uint64_t)-1LL);
        x_patch_rel32(a, j_is_contig, a->len);
        x_mov_mr(a, RBP, S1_FIRST, R9);
        x_mov_mr(a, RBP, S1_LAST, RCX);
    } else {
        x_mov_ri64(a, RAX, (uint64_t)-1LL);
        x_mov_mr(a, RBP, S1_FIRST, RAX);
    }

    size_t *spcs = (size_t *)calloc((size_t)(c->clen + 1), sizeof(size_t));
    Fixup sfix[64]; size_t nsfix = 0;

    for (int32_t pc = skip_pc; pc < c->clen; ) {
        DecInsn *in = &insns[pc];
        spcs[pc] = a->len;
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        int32_t sp = in->vsp;
        switch (in->op) {
            case OP_NOP: case OP_GET_GLOBAL_CALL: break;
            case OP_CONST:
                x_mov_ri64(a, RAX, c->ctx->consts[in->a]); x_mov_mr(a, RBP, S1_STK(sp), RAX); break;
            case OP_UNDEF: x_mov_ri64(a, RAX, PV_UNDEF); x_mov_mr(a, RBP, S1_STK(sp), RAX); break;
            case OP_NULL:  x_mov_ri64(a, RAX, PV_NULL);  x_mov_mr(a, RBP, S1_STK(sp), RAX); break;
            case OP_TRUE:  x_mov_ri64(a, RAX, PV_TRUE);  x_mov_mr(a, RBP, S1_STK(sp), RAX); break;
            case OP_FALSE: x_mov_ri64(a, RAX, PV_FALSE); x_mov_mr(a, RBP, S1_STK(sp), RAX); break;
            case OP_GET_LOCAL:
                x_mov_rm(a, RAX, RBP, S1_ARG0); x_mov_mr(a, RBP, S1_STK(sp), RAX); break;
            case OP_GET_LOCAL_PROP: {
                JitPropIC *ic = jit_alloc_prop_ic(c->ctx);
                if (!ic) { if (nbails < 256) bail_jumps[nbails++] = x_jmp_rel32(a); break; }
                x_mov_rm(a, R9, RBP, S1_FIRST);
                if (!has_zero_leaf) {
                    x_test_rr(a, R9, R9);
                    size_t j_val_ok = x_jcc_rel32(a, CC_NS);
                    x_mov_rm(a, RDI, RBP, S1_ARG0);
                    if (nbails < 256) bail_jumps[nbails++] = x_jnot_obj(a, RDI, RAX);
                    x_mov32_rr(a, R11, RDI);
                    x_imul_rri(a, R11, R11, (int32_t)sizeof(GsObj));
                    x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
                    x_cmp32_ri(a, RAX, OC_PLAIN); S1_BAIL(CC_NE);
                    x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
                    x_test_rr(a, RAX, RAX); S1_BAIL(CC_NS);
                    x_movsxd_rm_sib(a, R9, R12, R11, 0, (int32_t)offsetof(GsObj, first));
                    x_test_rr(a, R9, R9); S1_BAIL(CC_S);
                    x_movsxd_rm_sib(a, RCX, R12, R11, 0, (int32_t)offsetof(GsObj, last));
                    x_mov_rr(a, RAX, RCX); x_sub_rr(a, RAX, R9); x_add_ri(a, RAX, 1);
                    x_movsxd_rm_sib(a, RDX, R12, R11, 0, (int32_t)offsetof(GsObj, count));
                    x_cmp32_rr(a, RAX, RDX); S1_BAIL(CC_NE);
                    x_mov_mr(a, RBP, S1_FIRST, R9);
                    x_mov_mr(a, RBP, S1_LAST, RCX);
                    x_patch_rel32(a, j_val_ok, a->len);
                }
                x_mov_rm(a, RCX, RBP, S1_LAST);
                x_test_rr(a, RCX, RCX);
                size_t j_nc_walk = x_jcc_rel32(a, CC_S);
                /* Contiguous fast path: direct-mapped off_by_cnt[last - first] probe! */
                x_mov_ri64(a, R11, (uint64_t)(uintptr_t)ic);
                x_mov_rr(a, RAX, RCX); x_sub_rr(a, RAX, R9);
                x_cmp32_ri(a, RAX, 7); size_t j_dm1 = x_jcc_rel32(a, CC_A);
                x_movsx8_rm_sib(a, RAX, R11, RAX, 0, (int32_t)offsetof(JitPropIC, off_by_cnt));
                x_test_rr(a, RAX, RAX); size_t j_dm2 = x_jcc_rel32(a, CC_S);
                x_add_rr(a, RAX, R9); x_cmp32_rr(a, RAX, RCX); size_t j_dm3 = x_jcc_rel32(a, CC_G);
                x_imul_rri(a, RAX, RAX, (int32_t)sizeof(GsProp));
                x_movsxd_rm_sib(a, RDX, R13, RAX, 0, (int32_t)offsetof(GsProp, key));
                x_cmp32_ri(a, RDX, in->b); size_t j_dm4 = x_jcc_rel32(a, CC_NE);
                x_movzx8_rm_sib(a, RDX, R13, RAX, 0, (int32_t)offsetof(GsProp, flags));
                x_test32_ri(a, RDX, PF_ACCESSOR | PF_DELETED); size_t j_dm5 = x_jcc_rel32(a, CC_NE);
                x_mov_rm_sib(a, RAX, R13, RAX, 0, (int32_t)offsetof(GsProp, v));
                size_t j_hit = x_jmp_rel32(a);

                /* Non-contiguous OC_PLAIN (count <= 6): inline linked-list walk (0 C calls!) */
                x_patch_rel32(a, j_nc_walk, a->len);
                size_t s1_nc_loop = a->len;
                x_imul_rri(a, RAX, R9, (int32_t)sizeof(GsProp));
                x_movsxd_rm_sib(a, RDX, R13, RAX, 0, (int32_t)offsetof(GsProp, key));
                x_cmp32_ri(a, RDX, in->b);
                size_t j_s1_nc_hit = x_jcc_rel32(a, CC_E);
                x_movsxd_rm_sib(a, R9, R13, RAX, 0, (int32_t)offsetof(GsProp, next));
                x_test_rr(a, R9, R9);
                x_jcc_to(a, CC_NS, s1_nc_loop);
                S1_BAIL(CC_S); /* missing own prop -> bail to generic */
                x_patch_rel32(a, j_s1_nc_hit, a->len);
                x_movzx8_rm_sib(a, RDX, R13, RAX, 0, (int32_t)offsetof(GsProp, flags));
                x_test32_ri(a, RDX, PF_ACCESSOR | PF_DELETED); S1_BAIL(CC_NE);
                x_mov_rm_sib(a, RAX, R13, RAX, 0, (int32_t)offsetof(GsProp, v));
                size_t j_hit2 = x_jmp_rel32(a);

                /* Cold miss: call jit_h_oloop_prop_miss (no yield, preserves RBX/RBP/R12/R13/R14!) */
                size_t ml = a->len;
                x_patch_rel32(a, j_dm1, ml); x_patch_rel32(a, j_dm2, ml); x_patch_rel32(a, j_dm3, ml);
                x_patch_rel32(a, j_dm4, ml); x_patch_rel32(a, j_dm5, ml);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
                x_mov_rm(a, RDX, RBP, S1_ARG0);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)in->b);
                x_call_abs(a, (const void *)jit_h_oloop_prop_miss);
                x_mov_ri64(a, R8, PV_TAG); /* restore R8 invariant! */
                x_mov_ri64(a, R10, PV_HOLE);
                x_cmp_rr(a, RAX, R10); S1_BAIL(CC_E);
                x_mov_ri64(a, R10, 0); /* restore R10 = 0 invariant! */

                x_patch_rel32(a, j_hit, a->len);
                x_patch_rel32(a, j_hit2, a->len);
                x_mov_mr(a, RBP, S1_STK(sp), RAX);
                break;
            }
            case OP_CALL: {
                int32_t fn_slot = sp - 3;
                x_mov_rm(a, RDI, RBP, S1_STK(sp - 1));
                x_call_rel32_self(a, entry_s1);
                x_test_rr(a, R10, R10); S1_BAIL(CC_NE);
                x_mov_mr(a, RBP, S1_STK(fn_slot), RAX);
                break;
            }
            case OP_ADD: case OP_SUB: case OP_MUL: {
                x_mov_rm(a, RAX, RBP, S1_STK(sp - 2));
                x_mov_rm(a, RDX, RBP, S1_STK(sp - 1));
                x_cmp_rr(a, RAX, R8); S1_BAIL(CC_AE);
                x_cmp_rr(a, RDX, R8); S1_BAIL(CC_AE);
                x_movq_xr(a, XMM0, RAX); x_movq_xr(a, XMM1, RDX);
                if (in->op == OP_ADD)      x_addsd(a, XMM0, XMM1);
                else if (in->op == OP_SUB) x_subsd(a, XMM0, XMM1);
                else                       x_mulsd(a, XMM0, XMM1);
                x_box_f64_canon(a, RAX, XMM0);
                x_mov_mr(a, RBP, S1_STK(sp - 2), RAX);
                break;
            }
            case OP_NOT: {
                int32_t npc = pc + in->len;
                int j_if_true = (insns[npc].op == OP_JF); /* !x JF == jump if truthy */
                x_mov_rm(a, RAX, RBP, S1_STK(sp - 1));
                x_mov_rr(a, RDX, RAX); x_shr_ri(a, RDX, 32);
                x_cmp32_ri(a, RDX, (int32_t)HI_TAG_OBJ);
                size_t j_no = x_jcc_rel32(a, CC_NE);
                if (j_if_true) sfix[nsfix++] = (Fixup){ x_jmp_rel32(a), insns[npc].a };
                size_t j_d1 = x_jmp_rel32(a);
                x_patch_rel32(a, j_no, a->len);
                x_cmp32_ri(a, RDX, (int32_t)HI_TAG_NULL); S1_BAIL(CC_A);
                x_cmp32_ri(a, RDX, (int32_t)HI_TAG_UNDEF); S1_BAIL(CC_B);
                if (!j_if_true) sfix[nsfix++] = (Fixup){ x_jmp_rel32(a), insns[npc].a };
                x_patch_rel32(a, j_d1, a->len);
                pc = npc + insns[npc].len;
                continue;
            }
            case OP_SEQ: case OP_SNE: {
                int32_t npc = pc + in->len;
                int eq_jumps = (insns[npc].op == OP_JT) ^ (in->op == OP_SNE);
                x_mov_rm(a, RAX, RBP, S1_STK(sp - 2));
                x_mov_rm(a, RDX, RBP, S1_STK(sp - 1));
                x_cmp_rr(a, RAX, R8); size_t j_n1 = x_jcc_rel32(a, CC_AE);
                x_cmp_rr(a, RDX, R8); size_t j_n2 = x_jcc_rel32(a, CC_AE);
                x_movq_xr(a, XMM0, RAX); x_movq_xr(a, XMM1, RDX); x_ucomisd(a, XMM0, XMM1);
                if (eq_jumps) { size_t jn = x_jcc_rel32(a, CC_P); sfix[nsfix++] = (Fixup){ x_jcc_rel32(a, CC_E), insns[npc].a }; x_patch_rel32(a, jn, a->len); }
                else { sfix[nsfix++] = (Fixup){ x_jcc_rel32(a, CC_P), insns[npc].a }; sfix[nsfix++] = (Fixup){ x_jcc_rel32(a, CC_NE), insns[npc].a }; }
                size_t j_sd = x_jmp_rel32(a);
                size_t tl = a->len; x_patch_rel32(a, j_n1, tl); x_patch_rel32(a, j_n2, tl);
                x_cmp_rr(a, RAX, RDX);
                size_t j_neq = x_jcc_rel32(a, CC_NE);
                if (eq_jumps) sfix[nsfix++] = (Fixup){ x_jmp_rel32(a), insns[npc].a };
                size_t j_sd2 = x_jmp_rel32(a);
                x_patch_rel32(a, j_neq, a->len);
                x_cmp_rr(a, RAX, R8); S1_BAIL(CC_B);
                x_cmp_rr(a, RDX, R8); S1_BAIL(CC_B);
                x_mov_rr(a, R9, RAX); x_shr_ri(a, R9, 32);
                x_cmp32_ri(a, R9, (int32_t)HI_TAG_STR); S1_BAIL(CC_E);
                x_cmp32_ri(a, R9, (int32_t)HI_TAG_BIG); S1_BAIL(CC_E);
                if (!eq_jumps) sfix[nsfix++] = (Fixup){ x_jmp_rel32(a), insns[npc].a };
                x_patch_rel32(a, j_sd, a->len); x_patch_rel32(a, j_sd2, a->len);
                pc = npc + insns[npc].len;
                continue;
            }
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: {
                int32_t npc = pc + in->len;
                int is_jf = (insns[npc].op == OP_JF);
                x_mov_rm(a, RAX, RBP, S1_STK(sp - 2)); x_mov_rm(a, RDX, RBP, S1_STK(sp - 1));
                x_cmp_rr(a, RAX, R8); S1_BAIL(CC_AE); x_cmp_rr(a, RDX, R8); S1_BAIL(CC_AE);
                x_movq_xr(a, XMM0, RAX); x_movq_xr(a, XMM1, RDX);
                if (in->op == OP_LT)      { x_ucomisd(a, XMM1, XMM0); sfix[nsfix++] = (Fixup){ x_jcc_rel32(a, is_jf ? CC_BE : CC_A), insns[npc].a }; }
                else if (in->op == OP_LE) { x_ucomisd(a, XMM1, XMM0); sfix[nsfix++] = (Fixup){ x_jcc_rel32(a, is_jf ? CC_B : CC_AE), insns[npc].a }; }
                else if (in->op == OP_GT) { x_ucomisd(a, XMM0, XMM1); sfix[nsfix++] = (Fixup){ x_jcc_rel32(a, is_jf ? CC_BE : CC_A), insns[npc].a }; }
                else                      { x_ucomisd(a, XMM0, XMM1); sfix[nsfix++] = (Fixup){ x_jcc_rel32(a, is_jf ? CC_B : CC_AE), insns[npc].a }; }
                pc = npc + insns[npc].len;
                continue;
            }
            case OP_JF: case OP_JT: {
                int j_if_true = (in->op == OP_JT);
                x_mov_rm(a, RAX, RBP, S1_STK(sp - 1));
                x_mov_rr(a, RDX, RAX); x_shr_ri(a, RDX, 32);
                x_cmp32_ri(a, RDX, (int32_t)HI_TAG_OBJ);
                size_t j_no = x_jcc_rel32(a, CC_NE);
                if (j_if_true) sfix[nsfix++] = (Fixup){ x_jmp_rel32(a), in->a };
                size_t j_d1 = x_jmp_rel32(a);
                x_patch_rel32(a, j_no, a->len);
                x_cmp32_ri(a, RDX, (int32_t)HI_TAG_NULL); S1_BAIL(CC_A);
                x_cmp32_ri(a, RDX, (int32_t)HI_TAG_UNDEF); S1_BAIL(CC_B);
                if (!j_if_true) sfix[nsfix++] = (Fixup){ x_jmp_rel32(a), in->a };
                x_patch_rel32(a, j_d1, a->len);
                break;
            }
            case OP_JMP:
                sfix[nsfix++] = (Fixup){ x_jmp_rel32(a), in->a }; break;
            case OP_RETURN:
                x_mov_rm(a, RAX, RBP, S1_STK(sp - 1));
                x_mov_rr(a, RSP, RBP); x_pop(a, RBP); x_ret(a);
                break;
        }
        pc += in->len;
    }

    size_t bail_lbl = a->len;
    for (size_t i = 0; i < nbails; i++) x_patch_rel32(a, bail_jumps[i], bail_lbl);
    x_mov_ri64(a, R10, 1);
    x_mov_rr(a, RSP, RBP); x_pop(a, RBP); x_ret(a);

    x_patch_rel32(a, j_stk_bail, a->len);
    x_mov_ri64(a, R10, 1);
    x_ret(a);

    for (size_t i = 0; i < nsfix; i++) x_patch_rel32(a, sfix[i].patch_at, spcs[sfix[i].target_pc]);
    free(spcs);
    #undef S1_BAIL
    #undef S1_ARG0
    #undef S1_FIRST
    #undef S1_LAST
    #undef S1_STK
    return entry_s1;
}

/* -------------------------------------------------------------------------
 * General Unboxed-Numeric Inner-Loop Compiler (XMM8..XMM13 + hoisted OC_ARRAY
 * + loop-hoisted inlined callees & scalar-replaced OC_PLAIN properties!)
 * Compiles any innermost pure numeric / dense-numeric-array / hoisted-callee
 * loop [head..tail] directly into bare-metal x86-64 SSE2 + integer registers
 * with exact bailout to the boxed loop code!
 * ------------------------------------------------------------------------- */
#define ULOOP_MAX_SLOTS 36
#define ULOOP_MAX_OBJS  2
#define ULOOP_MAX_PROPS 4
#define ULOOP_MAX_CALLS 4

typedef struct {
    int32_t obj_idx;    /* index in plan->hoist_objs */
    int32_t key;        /* property atom */
    int8_t  written;    /* 1 if mutated in loop -> write back on exit/bail */
    int8_t  slot_idx;   /* unboxed double slot (0..5 -> XMM8..13, 6..11 -> stack) */
} ULoopHoistProp;

typedef struct {
    int32_t call_pc;        /* pc of OP_CALL */
    int32_t setup_pc;       /* pc of OP_GET_GLOBAL_CALL / OP_GET_LOCAL_METHOD / OP_GET_LOCAL(fn) */
    int32_t skip_end_pc;    /* pc immediately after setup (e.g. after OP_UNDEF for kind==2) */
    int8_t  kind;           /* 1=global_call, 2=local_closure, 3=local_method */
    int8_t  argc;           /* 0..3 */
    int32_t name_or_key;    /* global atom (1), fn local (2), method key (3) */
    int32_t recv_loc;       /* receiver local for kind==3, else -1 */
    int64_t ctmpl;          /* target callee template */
    int32_t env_depth;      /* >0 if callee reads 1 read-only outer-env numeric var */
    int32_t env_slot;       /* outer-env slot index */
    int8_t  env_slot_idx;   /* unboxed double slot for outer-env var (-1 if none) */
    int8_t  this_obj_idx;   /* hoist_objs index for `this` (-1 if none) */
    int8_t  arg_obj_idx[3]; /* hoist_objs index per arg (-1 = numeric arg) */
    int8_t  n_num_args;     /* number of numeric args passed on XMM stack */
} ULoopCallSite;

typedef struct {
    int32_t head, tail;
    int     is_obj_array_loop;
    int32_t num_locs[ULOOP_MAX_SLOTS];
    int32_t nnum;
    int32_t val_locs[4];    /* boxed UK_VAL locals in object-array loops (live in [rbp+c_loc_off]) */
    int32_t nval;
    int32_t arr_loc;        /* -1 if none; base in RSI, len in RDI */
    int     arr_written;
    int32_t int_loc;        /* -1 if none; kept in R9 */
    int32_t bound_loc;      /* -1 if none; loop-invariant non-neg int32 bound in RDI (or OLOOP_BOUND) */
    int     has_step_skip;
    int32_t hoist_objs[ULOOP_MAX_OBJS];
    int32_t nhoist_objs;
    ULoopHoistProp hoist_props[ULOOP_MAX_PROPS];
    int32_t nhoist_props;
    ULoopCallSite calls[ULOOP_MAX_CALLS];
    int32_t ncalls;
    int32_t total_slots;
    uint8_t pc_is_obj_arg[256]; /* bitmask/flag for pc-head < 256 if OP_GET_LOCAL is compile-time obj push */
    uint8_t oloop_call_ret_val[ULOOP_MAX_CALLS]; /* 1 if callee returns UK_VAL (obj/bool), 0 if UK_NUM */
    uint8_t oloop_arg_is_val[ULOOP_MAX_CALLS][3]; /* 1 if arg k is UK_VAL, 0 if UK_NUM */
    uint8_t oloop_num_live_in[12]; /* 1 if num_locs[i] is live-in or used outside loop */
    uint8_t oloop_val_written[4];  /* 1 if val_locs[i] is written inside loop */
    /* Pre-header hoist for loop-invariant val_loc properties (e.g. bi.x/y/z/vx/vy/vz/mass in nbody) */
    int8_t  oloop_hoist_val;       /* val_locs index (0..3) or -1 */
    int8_t  oloop_nhoist;          /* 0..8 */
    int32_t oloop_hkeys[8];        /* atom keys */
    uint8_t oloop_hwritten[8];     /* 1 if written in loop */
} UnboxedLoopPlan;

/* C pre-header validation helpers (zero code bloat, 100% sound, run once per loop!) */
static int64_t jit_h_uloop_hoist_prop(JitCtx *ctx, uint64_t obj_pv, int32_t key, int32_t need_write) {
    if (obj_pv < PV_TAG || pv_k(obj_pv) != VK_OBJ) return -1;
    int32_t oid = pv_r(obj_pv);
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_PLAIN || o->seed_idx >= 0 || o->first < 0 || o->last - o->first + 1 != o->count) return -1;
    const GsProp *props = ctx->props;
    for (int32_t p = o->first; p <= o->last; p++) {
        if (props[p].key == key) {
            uint8_t fl = props[p].flags;
            if ((fl & (PF_ACCESSOR | PF_DELETED)) != 0) return -1;
            if (need_write && (fl & PF_WRITE) == 0) return -1;
            if (props[p].v >= PV_TAG) return -1;
            return (int64_t)p * (int64_t)sizeof(GsProp);
        }
    }
    return -1;
}

static int64_t jit_h_uloop_check_method(JitCtx *ctx, uint64_t obj_pv, int32_t key, int64_t expected_tmpl) {
    if (obj_pv < PV_TAG || pv_k(obj_pv) != VK_OBJ) return 0;
    int32_t oid = pv_r(obj_pv);
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_PLAIN || o->seed_idx >= 0) return 0;
    if (o->count > 0) {
        if (o->first < 0 || o->last - o->first + 1 != o->count) return 0;
        for (int32_t p = o->first; p <= o->last; p++) {
            if (ctx->props[p].key == key) {
                if ((ctx->props[p].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
                uint64_t v = ctx->props[p].v;
                if (v < PV_TAG || pv_k(v) != VK_OBJ) return 0;
                const GsObj *fo = &ctx->objs[pv_r(v)];
                return (fo->cls == OC_FUNC && fo->a == expected_tmpl && fn_world(fo->pv) == ctx->world) ? 1 : 0;
            }
        }
    }
    int32_t proto = o->proto;
    for (int hops = 0; proto >= 0 && hops < 16; hops++) {
        const GsObj *po = &ctx->objs[proto];
        if (po->seed_idx >= 0) return 0;
        int32_t p = jit_own_prop_fast(ctx, proto, key);
        if (p == -2) return 0;
        if (p >= 0) {
            if ((ctx->props[p].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
            uint64_t v = ctx->props[p].v;
            if (v < PV_TAG || pv_k(v) != VK_OBJ) return 0;
            const GsObj *fo = &ctx->objs[pv_r(v)];
            return (fo->cls == OC_FUNC && fo->a == expected_tmpl && fn_world(fo->pv) == ctx->world) ? 1 : 0;
        }
        proto = po->proto;
    }
    return 0;
}

static int64_t jit_h_uloop_check_global_fn(JitCtx *ctx, JitGlobalIC *ic, int32_t name,
                                           int64_t expected_tmpl, int32_t site_pc, uint64_t *out_fobj_pv) {
    if ((ctx->world & 255) != 0 || ctx->global_obj < 0) return 0;
    uint64_t v = PV_UNDEF;
    if (ic && ic->ver == ctx->proto_ver && ic->world == ctx->world) {
        if (ic->kind == 1) {
            v = ctx->env_vals[ic->idx];
            if (v == PV_TDZ) return 0;
        } else if (ic->kind == 2) {
            int32_t idx = ic->idx;
            const GsObj *g = &ctx->objs[ctx->global_obj];
            if (idx < g->first || idx > g->last || ctx->props[idx].key != name ||
                (ctx->props[idx].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
            v = ctx->props[idx].v;
        } else {
            return 0;
        }
    } else {
        /* Pre-check own prop is non-accessor and NO global lexical is in TDZ -> zero side effects & zero throw! */
        int32_t gp = jit_own_prop_fast(ctx, (int32_t)ctx->global_obj, name);
        if (gp >= 0 && (ctx->props[gp].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
        int64_t nev = ctx->lens[4];
        if (nev > 256) return 0;
        for (int64_t i = 0; i < nev; i++) if (ctx->env_vals[i] == PV_TDZ) return 0;
        v = jit_h_get_global(ctx, ic, name, site_pc);
        if (v == JIT_EXC) return 0;
    }
    if (v < PV_TAG || pv_k(v) != VK_OBJ) return 0;
    const GsObj *fo = &ctx->objs[pv_r(v)];
    if (fo->cls != OC_FUNC || fo->a != expected_tmpl || fn_world(fo->pv) != ctx->world) return 0;
    if (out_fobj_pv) *out_fobj_pv = v;
    return 1;
}

static int64_t jit_h_uloop_check_math(JitCtx *ctx, JitMathIC *mc, int32_t math_atom,
                                      int32_t m_key, int64_t expected_nid, int32_t site_pc) {
    JitGlobalIC *ic = mc ? &mc->gic : NULL;
    if ((ctx->world & 255) != 0 || ctx->global_obj < 0) return 0;
    uint64_t v = PV_UNDEF;
    if (ic && ic->ver == ctx->proto_ver && ic->world == ctx->world) {
        if (ic->kind == 1) {
            v = ctx->env_vals[ic->idx];
            if (v == PV_TDZ) return 0;
        } else if (ic->kind == 2) {
            int32_t idx = ic->idx;
            const GsObj *g = &ctx->objs[ctx->global_obj];
            if (idx < g->first || idx > g->last || ctx->props[idx].key != math_atom ||
                (ctx->props[idx].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
            v = ctx->props[idx].v;
        } else return 0;
    } else {
        int32_t gp = jit_own_prop_fast(ctx, (int32_t)ctx->global_obj, math_atom);
        if (gp >= 0 && (ctx->props[gp].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
        int64_t nev = ctx->lens[4];
        if (nev > 256) return 0;
        for (int64_t i = 0; i < nev; i++) if (ctx->env_vals[i] == PV_TDZ) return 0;
        v = jit_h_get_global(ctx, ic, math_atom, site_pc);
        if (v == JIT_EXC) return 0;
    }
    if (v < PV_TAG || pv_k(v) != VK_OBJ) return 0;
    int32_t mid = pv_r(v);
    if (ctx->objs[mid].cls != OC_PLAIN || ctx->objs[mid].seed_idx >= 0) return 0;
    int32_t mp = jit_own_prop_fast(ctx, mid, m_key);
    if (mp < 0 || (ctx->props[mp].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
    uint64_t fv = ctx->props[mp].v;
    if (fv < PV_TAG || pv_k(fv) != VK_OBJ) return 0;
    const GsObj *fo = &ctx->objs[pv_r(fv)];
    if (fo->cls == OC_NATIVE && fo->a == expected_nid) {
        if (mc && ic->kind == 2 && ic->ver == ctx->proto_ver && ic->world == ctx->world) {
            mc->m_idx = mp;
            mc->idx_bytes = ic->idx * (int32_t)sizeof(GsProp);
            mc->m_idx_bytes = mp * (int32_t)sizeof(GsProp);
            mc->m_obj_pv = v;
            mc->m_fn_pv = fv;
        }
        return 1;
    }
    return 0;
}

static int64_t jit_h_uloop_closure_env(JitCtx *ctx, uint64_t fn_pv, int64_t expected_tmpl,
                                       int32_t depth, int32_t slot, uint64_t *out_val) {
    if (fn_pv < PV_TAG || pv_k(fn_pv) != VK_OBJ) return 0;
    const GsObj *fo = &ctx->objs[pv_r(fn_pv)];
    if (fo->cls != OC_FUNC || fo->a != expected_tmpl || fn_world(fo->pv) != ctx->world) return 0;
    if (depth <= 0) return 1;
    int64_t env = fo->b;
    if (env <= -2) return 0;
    for (int32_t d = 1; d < depth; d++) {
        if (env < 0) return 0;
        env = ctx->envs[env].parent;
    }
    if (env < 0) return 0;
    int32_t idx = ctx->envs[env].start + slot;
    uint64_t u = ctx->env_vals[idx];
    if (u >= PV_TAG) return 0;
    if (out_val) *out_val = u;
    return 1;
}

static int uloop_find_num(const UnboxedLoopPlan *p, int32_t loc) {
    for (int i = 0; i < p->nnum; i++) if (p->num_locs[i] == loc) return i;
    return -1;
}

static int uloop_add_num(UnboxedLoopPlan *p, int32_t loc) {
    int idx = uloop_find_num(p, loc);
    if (idx >= 0) return idx;
    if (p->nnum >= ULOOP_MAX_SLOTS) return -1;
    p->num_locs[p->nnum] = loc;
    return p->nnum++;
}

static int uloop_find_hoist_obj(const UnboxedLoopPlan *p, int32_t loc) {
    for (int i = 0; i < p->nhoist_objs; i++) if (p->hoist_objs[i] == loc) return i;
    return -1;
}

static int uloop_add_hoist_obj(UnboxedLoopPlan *p, int32_t loc) {
    int idx = uloop_find_hoist_obj(p, loc);
    if (idx >= 0) return idx;
    if (p->nhoist_objs >= ULOOP_MAX_OBJS) return -1;
    p->hoist_objs[p->nhoist_objs] = loc;
    return p->nhoist_objs++;
}

static int uloop_find_hoist_prop(const UnboxedLoopPlan *p, int32_t obj_idx, int32_t key) {
    for (int i = 0; i < p->nhoist_props; i++) {
        if (p->hoist_props[i].obj_idx == obj_idx && p->hoist_props[i].key == key) return i;
    }
    return -1;
}

static int uloop_add_hoist_prop(UnboxedLoopPlan *p, int32_t obj_idx, int32_t key, int written) {
    int idx = uloop_find_hoist_prop(p, obj_idx, key);
    if (idx >= 0) {
        if (written) p->hoist_props[idx].written = 1;
        return idx;
    }
    if (p->nhoist_props >= ULOOP_MAX_PROPS) return -1;
    idx = p->nhoist_props++;
    p->hoist_props[idx].obj_idx = obj_idx;
    p->hoist_props[idx].key = key;
    p->hoist_props[idx].written = (int8_t)(written ? 1 : 0);
    p->hoist_props[idx].slot_idx = -1;
    return idx;
}

static inline int32_t uloop_backedge_target(JitCtx *ctx, const DecInsn *in) {
    if (in->op == OP_JMP) return in->a;
    if (in->op == OP_REDUCE || in->op == OP_REDUCE_RESULT) return (int32_t)ctx->reductions[in->a].top;
    if (in->op == OP_SCAN || in->op == OP_SCAN_RESULT) return in->a;
    return -1;
}

static int64_t uloop_resolve_call_tmpl(Comp *c, int32_t call_pc, int8_t kind, int32_t gname) {
    if (c->is_tier2 && c->fb_call_pcs) {
        for (int32_t k = 0; k < c->n_fb_calls; k++) {
            if (c->fb_call_pcs[k] == call_pc && c->fb_call_ics[k] && c->fb_call_ics[k]->tmpl >= 0) {
                int64_t ct = c->fb_call_ics[k]->tmpl;
                return (ct != c->tmpl) ? ct : -1;
            }
        }
    }
    if (kind == 1 && (c->ctx->world & 255) == 0 && c->ctx->global_obj >= 0) {
        int32_t gp = jit_own_prop_fast(c->ctx, (int32_t)c->ctx->global_obj, gname);
        if (gp >= 0 && (c->ctx->props[gp].flags & (PF_ACCESSOR | PF_DELETED)) == 0) {
            uint64_t fv = c->ctx->props[gp].v;
            if (fv >= PV_TAG && pv_k(fv) == VK_OBJ) {
                const GsObj *fo = &c->ctx->objs[pv_r(fv)];
                if (fo->cls == OC_FUNC && fn_world(fo->pv) == c->ctx->world && fo->a != c->tmpl) {
                    return fo->a;
                }
            }
        }
        for (int32_t q = 0; q < c->clen; ) {
            DecInsn *qi = &c->insns[q];
            int32_t qn = q + (qi->len ? qi->len : 1);
            if (qi->reachable && qi->op == OP_CLOSURE && qn < c->clen &&
                c->insns[qn].reachable && c->insns[qn].op == OP_SET_GLOBAL && c->insns[qn].a == gname) {
                return (qi->a != c->tmpl) ? qi->a : -1;
            }
            q = qn;
        }
    }
    return -1;
}

/* Analyze a candidate callee for pure-numeric / hoisted-prop unboxed inlining inside an unboxed loop */
static int uloop_analyze_callee(Comp *c, ULoopCallSite *cs, UnboxedLoopPlan *plan,
                                int *out_param_written, int *out_max_vsp) {
    JitCtx *ctx = c->ctx;
    InlineCalleeInfo ci;
    if (!jit_can_inline_callee(ctx, cs->ctmpl, &ci)) return 0;
    const GsTmpl *ct = &ctx->tmpls[cs->ctmpl];
    int32_t ps = ct->param_start, np = ct->nparams;
    if (np > 3 || cs->argc > 3) { free(ci.insns); return 0; }
    if (cs->argc < np) { free(ci.insns); return 0; } /* missing params would be undefined, not number */

    /* Map callee local slots: -1=unused/forbidden, 0..2=numeric param k, 10+oi=hoist_obj[oi] */
    int8_t loc_map[16];
    for (int i = 0; i < 16; i++) loc_map[i] = -1;
    if ((ct->flags & TF_ARROW) == 0 && ct->this_slot >= 0 && ct->this_slot < 16 && cs->this_obj_idx >= 0) {
        loc_map[ct->this_slot] = (int8_t)(10 + cs->this_obj_idx);
    }
    int n_num_args = 0;
    for (int k = 0; k < np && ps >= 0 && ps + k < 16; k++) {
        if (cs->arg_obj_idx[k] >= 0) loc_map[ps + k] = (int8_t)(10 + cs->arg_obj_idx[k]);
        else loc_map[ps + k] = (int8_t)(n_num_args++);
    }
    /* Reject if extra numeric args beyond np would be lost unless unused */
    if (cs->argc != np) { free(ci.insns); return 0; }
    cs->n_num_args = (int8_t)n_num_args;
    cs->env_depth = 0; cs->env_slot = -1; cs->env_slot_idx = -1;

    int8_t cstk_obj[24];
    for (int i = 0; i < 24; i++) cstk_obj[i] = -1;
    int param_written = 0;
    int has_return = 0;
    int max_xsp = 0;

    for (int32_t pc = 0; pc < ci.clen; ) {
        DecInsn *in = &ci.insns[pc];
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        int32_t sp = in->vsp;
        if (sp >= 16) { free(ci.insns); return 0; }
        if (in->is_target) {
            /* At control-flow merge, require all stack entries are numeric */
            for (int32_t s = 0; s < sp; s++) if (cstk_obj[s] >= 0) { free(ci.insns); return 0; }
        }
        if (sp + 2 > max_xsp) max_xsp = sp + 2;
        switch (in->op) {
            case OP_NOP: case OP_JMP: break;
            case OP_POP: cstk_obj[sp - 1] = -1; break;
            case OP_DUP: cstk_obj[sp] = cstk_obj[sp - 1]; break;
            case OP_CONST:
                if (ctx->consts[in->a] >= PV_TAG) { free(ci.insns); return 0; }
                cstk_obj[sp] = -1;
                break;
            case OP_GET_LOCAL: {
                if (in->a < 0 || in->a >= 16 || loc_map[in->a] < 0) { free(ci.insns); return 0; }
                cstk_obj[sp] = (loc_map[in->a] >= 10) ? (int8_t)(loc_map[in->a] - 10) : -1;
                break;
            }
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                if (in->a < 0 || in->a >= 16 || loc_map[in->a] < 0 || loc_map[in->a] >= 10) { free(ci.insns); return 0; }
                if (cstk_obj[sp - 1] >= 0) { free(ci.insns); return 0; }
                param_written = 1;
                break;
            case OP_INC_LOCAL: case OP_DEC_LOCAL:
                if (in->a < 0 || in->a >= 16 || loc_map[in->a] < 0 || loc_map[in->a] >= 10) { free(ci.insns); return 0; }
                param_written = 1;
                break;
            case OP_GET_VAR:
                if (in->a == 0) {
                    if (in->b < 0 || in->b >= 16 || loc_map[in->b] < 0) { free(ci.insns); return 0; }
                    cstk_obj[sp] = (loc_map[in->b] >= 10) ? (int8_t)(loc_map[in->b] - 10) : -1;
                } else {
                    if (cs->env_depth == 0) { cs->env_depth = in->a; cs->env_slot = in->b; }
                    else if (cs->env_depth != in->a || cs->env_slot != in->b) { free(ci.insns); return 0; }
                    cstk_obj[sp] = -1;
                }
                break;
            case OP_GET_LOCAL_PROP: {
                if (in->a < 0 || in->a >= 16 || loc_map[in->a] < 10) { free(ci.insns); return 0; }
                if (uloop_add_hoist_prop(plan, loc_map[in->a] - 10, in->b, 0) < 0) { free(ci.insns); return 0; }
                cstk_obj[sp] = -1;
                break;
            }
            case OP_ADD_PROP_POP: {
                if (in->a < 0 || in->a >= 16 || loc_map[in->a] < 10 || cstk_obj[sp - 1] >= 0) { free(ci.insns); return 0; }
                if (uloop_add_hoist_prop(plan, loc_map[in->a] - 10, in->b, 1) < 0) { free(ci.insns); return 0; }
                break;
            }
            case OP_GET_PROP: {
                if (sp < 1 || cstk_obj[sp - 1] < 0) { free(ci.insns); return 0; }
                if (uloop_add_hoist_prop(plan, cstk_obj[sp - 1], in->a, 0) < 0) { free(ci.insns); return 0; }
                cstk_obj[sp - 1] = -1;
                break;
            }
            case OP_GET_PROP_KEEP: {
                if (sp < 1 || cstk_obj[sp - 1] < 0) { free(ci.insns); return 0; }
                if (uloop_add_hoist_prop(plan, cstk_obj[sp - 1], in->a, 0) < 0) { free(ci.insns); return 0; }
                cstk_obj[sp] = -1;
                break;
            }
            case OP_SET_PROP:
            case OP_SET_PROP_POP: {
                if (sp < 2 || cstk_obj[sp - 2] < 0 || cstk_obj[sp - 1] >= 0) { free(ci.insns); return 0; }
                if (uloop_add_hoist_prop(plan, cstk_obj[sp - 2], in->a, 1) < 0) { free(ci.insns); return 0; }
                if (in->op == OP_SET_PROP) cstk_obj[sp - 2] = -1;
                break;
            }
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV:
                if (sp < 2 || cstk_obj[sp - 2] >= 0 || cstk_obj[sp - 1] >= 0) { free(ci.insns); return 0; }
                cstk_obj[sp - 2] = -1;
                break;
            case OP_NEG: case OP_INC: case OP_DEC: case OP_PLUS: case OP_TO_NUMERIC:
                if (sp < 1 || cstk_obj[sp - 1] >= 0) { free(ci.insns); return 0; }
                break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE: {
                int32_t npc = pc + in->len;
                if (sp < 2 || cstk_obj[sp - 2] >= 0 || cstk_obj[sp - 1] >= 0) { free(ci.insns); return 0; }
                if (npc >= ci.clen || ci.insns[npc].is_target || (ci.insns[npc].op != OP_JF && ci.insns[npc].op != OP_JT)) {
                    free(ci.insns); return 0;
                }
                pc = npc + ci.insns[npc].len;
                continue;
            }
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                if (in->a < 0 || in->a >= 16 || loc_map[in->a] < 0 || loc_map[in->a] >= 10 ||
                    in->b < 0 || in->b >= 16 || loc_map[in->b] < 0 || loc_map[in->b] >= 10) { free(ci.insns); return 0; }
                break;
            case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                if (in->a < 0 || in->a >= 16 || loc_map[in->a] < 0 || loc_map[in->a] >= 10) { free(ci.insns); return 0; }
                break;
            case OP_RETURN:
                if (sp != 1 || cstk_obj[0] >= 0) { free(ci.insns); return 0; }
                has_return = 1;
                break;
            default:
                free(ci.insns); return 0;
        }
        pc += in->len;
    }

    free(ci.insns);
    if (!has_return) return 0;
    if (out_param_written) *out_param_written = param_written;
    if (out_max_vsp) *out_max_vsp = max_xsp;
    return 1;
}

static int analyze_unboxed_loop(Comp *c, int32_t head, int32_t tail, UnboxedLoopPlan *plan) {
    if (!c->flat_locals || c->has_try || head < 0 || tail <= head || tail >= c->clen) return 0;
    DecInsn *insns = c->insns;
    if (!insns[head].reachable || insns[head].vsp != 0) return 0;
    if (!insns[tail].reachable || uloop_backedge_target(c->ctx, &insns[tail]) != head || insns[tail].vsp != 0) return 0;

    /* Verify no jump from outside [head..tail] enters (head..tail], and no nested backward jump inside [head..tail-1] */
    for (int32_t pc = 0; pc < c->clen; ) {
        DecInsn *in = &insns[pc];
        int in_len = in->len ? in->len : 1;
        if (in->reachable) {
            int inside = (pc >= head && pc <= tail);
            int32_t tgt = -1;
            switch (in->op) {
                case OP_JMP: case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP:
                case OP_JNN_KEEP: case OP_ITER_STEP: case OP_FOR_IN_NEXT:
                case OP_TRY_PUSH: case OP_CATCH_PUSH: case OP_SCAN: case OP_SCAN_RESULT:
                    tgt = in->a; break;
                case OP_REDUCE: case OP_REDUCE_RESULT:
                    tgt = (int32_t)c->ctx->reductions[in->a].top; break;
                case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_LEN_JF:
                case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                    tgt = in->c; break;
                case OP_JNULLISH:
                    tgt = in->b; break;
                case OP_STEP:
                    tgt = pc + in_len + (in->c >= 0 ? in->c : -in->c); break;
                default: break;
            }
            if (tgt >= 0) {
                if (!inside && tgt > head && tgt <= tail) return 0;
                if (inside && pc < tail && tgt <= pc) return 0;
            }
        }
        pc += in_len;
    }

    memset(plan, 0, sizeof(*plan));
    plan->head = head;
    plan->tail = tail;
    plan->arr_loc = -1;
    plan->int_loc = -1;
    plan->bound_loc = -1;

    /* Pass 0: record written locals & discover loop-hoisted monomorphic call sites */
    uint8_t written_locs[256];
    uint8_t closure_locs[256];
    uint8_t skip_pc[256]; /* pc - head < 256 -> setup/obj-arg insns consumed by call site */
    memset(written_locs, 0, sizeof(written_locs));
    memset(closure_locs, 0, sizeof(closure_locs));
    memset(skip_pc, 0, sizeof(skip_pc));
    int32_t span = tail - head + 1;

    int32_t vsp_def_pc[16];
    for (int i = 0; i < 16; i++) vsp_def_pc[i] = -1;

    for (int32_t pc = head; pc <= tail; ) {
        DecInsn *in = &insns[pc];
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        if (in->is_target) { for (int i = 0; i < 16; i++) vsp_def_pc[i] = -1; }
        switch (in->op) {
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
            case OP_INC_LOCAL: case OP_DEC_LOCAL:
                if (in->a >= 0 && in->a < 256) written_locs[in->a] = 1;
                break;
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
                if (in->a >= 0 && in->a < 256) written_locs[in->a] = 1;
                break;
            case OP_STEP:
                if (in->a == 0 && in->b >= 0 && in->b < 256) written_locs[in->b] = 1;
                pc = pc + in->len + (in->c >= 0 ? in->c : -in->c);
                continue;
            case OP_GET_GLOBAL_CALL:
            case OP_GET_LOCAL_METHOD:
                if (in->vsp < 15) { vsp_def_pc[in->vsp] = pc; vsp_def_pc[in->vsp + 1] = pc; }
                break;
            case OP_GET_GLOBAL:
                if (in->vsp < 16) vsp_def_pc[in->vsp] = pc;
                break;
            case OP_GET_METHOD:
                if (in->vsp >= 1 && in->vsp < 15) { vsp_def_pc[in->vsp - 1] = pc; vsp_def_pc[in->vsp] = pc; }
                break;
            case OP_GET_LOCAL: case OP_UNDEF: case OP_CONST:
                if (in->vsp < 16) vsp_def_pc[in->vsp] = pc;
                break;
            case OP_CALL: {
                if (span > 256 || plan->ncalls >= ULOOP_MAX_CALLS || in->a > 3) return 0;
                int32_t argc = in->a;
                int32_t fn_sp = in->vsp - argc - 2;
                if (fn_sp < 0 || fn_sp >= 15) return 0;
                int32_t spc = vsp_def_pc[fn_sp];
                if (spc < head || spc >= pc) return 0;
                /* Confirm no branches between spc and pc */
                for (int32_t q = spc + insns[spc].len; q < pc; ) {
                    if (!insns[q].reachable || insns[q].is_target) return 0;
                    uint16_t qop = insns[q].op;
                    if (qop == OP_JMP || qop == OP_JF || qop == OP_JT || qop == OP_JF_KEEP ||
                        qop == OP_JT_KEEP || qop == OP_CALL || qop == OP_LT_LOCAL_JF ||
                        qop == OP_LE_LOCAL_JF || qop == OP_LT_LEN_JF || qop == OP_LT_IMM_JF || qop == OP_GT_IMM_JF) return 0;
                    q += insns[q].len;
                }
                ULoopCallSite cs;
                memset(&cs, 0, sizeof(cs));
                cs.call_pc = pc; cs.setup_pc = spc; cs.argc = (int8_t)argc;
                cs.recv_loc = -1; cs.this_obj_idx = -1; cs.env_slot_idx = -1;
                cs.arg_obj_idx[0] = cs.arg_obj_idx[1] = cs.arg_obj_idx[2] = -1;
                if (insns[spc].op == OP_GET_METHOD && argc == 1 && !insns[spc].is_target &&
                    (c->ctx->world & 255) == 0 && c->ctx->global_obj >= 0) {
                    /* Match adjacent OP_GET_GLOBAL(Math) + OP_GET_METHOD(sqrt/abs/floor/ceil/trunc) + 1 arg + OP_CALL(1) */
                    int32_t gpc = -1;
                    for (int32_t q = head; q < spc; ) {
                        int32_t qn = q + (insns[q].len ? insns[q].len : 1);
                        if (qn == spc && insns[q].reachable && insns[q].op == OP_GET_GLOBAL) { gpc = q; break; }
                        q = qn;
                    }
                    if (gpc < 0) return 0;
                    int32_t math_atom = insns[gpc].a, m_key = insns[spc].a;
                    int32_t gp = jit_own_prop_fast(c->ctx, (int32_t)c->ctx->global_obj, math_atom);
                    if (gp < 0 || (c->ctx->props[gp].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
                    uint64_t mv = c->ctx->props[gp].v;
                    if (mv < PV_TAG || pv_k(mv) != VK_OBJ) return 0;
                    int32_t mid = pv_r(mv);
                    if (c->ctx->objs[mid].cls != OC_PLAIN || c->ctx->objs[mid].seed_idx >= 0) return 0;
                    int32_t mp = jit_own_prop_fast(c->ctx, mid, m_key);
                    if (mp < 0 || (c->ctx->props[mp].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
                    uint64_t fv = c->ctx->props[mp].v;
                    if (fv < PV_TAG || pv_k(fv) != VK_OBJ) return 0;
                    const GsObj *fo = &c->ctx->objs[pv_r(fv)];
                    if (fo->cls != OC_NATIVE) return 0;
                    int64_t nid = fo->a;
                    if (nid != 600 && nid != 601 && nid != 602 && nid != 604 && nid != 606) return 0;
                    cs.kind = 4;
                    cs.setup_pc = gpc;
                    cs.skip_end_pc = spc + insns[spc].len;
                    cs.name_or_key = math_atom;
                    cs.recv_loc = m_key;
                    cs.ctmpl = nid;
                    cs.n_num_args = 1;
                    skip_pc[gpc - head] = 1;
                    skip_pc[spc - head] = 1;
                    plan->calls[plan->ncalls++] = cs;
                    if (fn_sp < 16) vsp_def_pc[fn_sp] = pc;
                    break;
                } else if (insns[spc].op == OP_GET_GLOBAL_CALL) {
                    cs.kind = 1; cs.name_or_key = insns[spc].a;
                    cs.skip_end_pc = spc + insns[spc].len;
                } else if (insns[spc].op == OP_GET_LOCAL_METHOD) {
                    cs.kind = 3; cs.recv_loc = insns[spc].a; cs.name_or_key = insns[spc].b;
                    cs.skip_end_pc = spc + insns[spc].len;
                    int oi = uloop_add_hoist_obj(plan, cs.recv_loc);
                    if (oi < 0) return 0;
                    cs.this_obj_idx = (int8_t)oi;
                } else if (insns[spc].op == OP_GET_LOCAL) {
                    int32_t next_p = spc + insns[spc].len;
                    if (next_p >= pc || insns[next_p].op != OP_UNDEF) return 0;
                    cs.kind = 2; cs.name_or_key = insns[spc].a;
                    cs.skip_end_pc = next_p + insns[next_p].len;
                    if (cs.name_or_key < 0 || cs.name_or_key >= 256) return 0;
                    closure_locs[cs.name_or_key] = 1;
                } else {
                    return 0;
                }
                cs.ctmpl = uloop_resolve_call_tmpl(c, pc, cs.kind, cs.name_or_key);
                if (cs.ctmpl < 0) return 0;

                /* Inspect callee to see which params are used as objects (OP_GET_LOCAL_PROP/OP_ADD_PROP_POP/etc.) */
                InlineCalleeInfo ci_peek;
                if (!jit_can_inline_callee(c->ctx, cs.ctmpl, &ci_peek)) return 0;
                const GsTmpl *ct = &c->ctx->tmpls[cs.ctmpl];
                int32_t ps = ct->param_start, np = ct->nparams;
                uint8_t param_is_obj[3] = {0, 0, 0};
                if (ps >= 0 && np > 0 && np <= 3) {
                    for (int32_t q = 0; q < ci_peek.clen; ) {
                        DecInsn *qi = &ci_peek.insns[q];
                        if (qi->reachable) {
                            if (qi->op == OP_GET_LOCAL_PROP || qi->op == OP_ADD_PROP_POP) {
                                if (qi->a >= ps && qi->a < ps + np) param_is_obj[qi->a - ps] = 1;
                            } else if (qi->op == OP_GET_LOCAL && qi->a >= ps && qi->a < ps + np) {
                                int32_t qn = q + qi->len;
                                if (qn < ci_peek.clen && (ci_peek.insns[qn].op == OP_GET_PROP || ci_peek.insns[qn].op == OP_GET_PROP_KEEP)) {
                                    param_is_obj[qi->a - ps] = 1;
                                }
                            }
                        }
                        q += (qi->len ? qi->len : 1);
                    }
                }
                free(ci_peek.insns);

                for (int k = 0; k < argc && k < 3; k++) {
                    if (param_is_obj[k]) {
                        int32_t apc = vsp_def_pc[fn_sp + 2 + k];
                        if (apc < cs.skip_end_pc || apc >= pc || insns[apc].op != OP_GET_LOCAL) return 0;
                        int oi = uloop_add_hoist_obj(plan, insns[apc].a);
                        if (oi < 0) return 0;
                        cs.arg_obj_idx[k] = (int8_t)oi;
                        skip_pc[apc - head] = 1;
                        plan->pc_is_obj_arg[apc - head] = 1;
                    }
                }
                if (!uloop_analyze_callee(c, &cs, plan, NULL, NULL)) return 0;
                for (int32_t q = cs.setup_pc; q < cs.skip_end_pc; q += (insns[q].len ? insns[q].len : 1)) {
                    skip_pc[q - head] = 1;
                }
                plan->calls[plan->ncalls++] = cs;
                if (fn_sp < 16) vsp_def_pc[fn_sp] = pc;
                break;
            }
            default: break;
        }
        pc += in->len;
    }

    /* Pass 1: classify array local, hoisted objects, numeric locals, and reject unsupported ops */
    uint8_t arr_use[256], num_use[256], int_only[256], int_bad[256];
    memset(arr_use, 0, sizeof(arr_use));
    memset(num_use, 0, sizeof(num_use));
    memset(int_only, 0, sizeof(int_only));
    memset(int_bad, 0, sizeof(int_bad));
    int has_int_benefit = 0;
    int32_t cand_bound_a = -1, cand_bound_b = -1;

    for (int32_t pc = head; pc <= tail; ) {
        DecInsn *in = &insns[pc];
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        if (span <= 256 && skip_pc[pc - head]) { pc += in->len; continue; }
        if (in->op != OP_CALL && in->vsp > 5 && plan->ncalls == 0) return 0;
        if (in->vsp > 10) return 0;
        switch (in->op) {
            case OP_NOP: case OP_POP: case OP_DUP:
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV:
            case OP_NEG: case OP_INC: case OP_DEC: case OP_PLUS: case OP_TO_NUMERIC:
            case OP_JMP: case OP_REDUCE: case OP_REDUCE_RESULT: case OP_SCAN: case OP_SCAN_RESULT:
            case OP_CALL:
                break;
            case OP_MOD: case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR: case OP_SHR: case OP_BNOT:
                has_int_benefit = 1;
                break;
            case OP_CONST:
                if (c->ctx->consts[in->a] >= PV_TAG) return 0;
                break;
            case OP_GET_LOCAL:
                if (in->a < 0 || in->a >= 256) return 0;
                num_use[in->a] = 1;
                break;
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                if (in->a < 0 || in->a >= 256) return 0;
                num_use[in->a] = 1; int_bad[in->a] = 1;
                break;
            case OP_INC_LOCAL:
                if (in->a < 0 || in->a >= 256) return 0;
                num_use[in->a] = 1; int_only[in->a] = 1;
                break;
            case OP_DEC_LOCAL:
                if (in->a < 0 || in->a >= 256) return 0;
                num_use[in->a] = 1; int_bad[in->a] = 1;
                break;
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                num_use[in->a] = 1; num_use[in->b] = 1;
                int_bad[in->a] = 1;
                break;
            case OP_STEP:
                if (in->a != 0 || in->b < 0 || in->b >= 256) return 0;
                num_use[in->b] = 1;
                if (in->c > 0) int_only[in->b] = 1;
                else int_bad[in->b] = 1;
                pc = pc + in->len + (in->c >= 0 ? in->c : -in->c);
                continue;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                num_use[in->a] = 1; num_use[in->b] = 1;
                if (in->op == OP_LT_LOCAL_JF && cand_bound_a < 0) { cand_bound_a = in->a; cand_bound_b = in->b; }
                break;
            case OP_LT_IMM_JF:
                if (in->a < 0 || in->a >= 256) return 0;
                num_use[in->a] = 1;
                if (in->b >= 0) int_only[in->a] = 1; else int_bad[in->a] = 1;
                break;
            case OP_GT_IMM_JF:
                if (in->a < 0 || in->a >= 256) return 0;
                num_use[in->a] = 1; int_bad[in->a] = 1;
                break;
            case OP_LT_LEN_JF:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                num_use[in->a] = 1; int_only[in->a] = 1;
                arr_use[in->b] = 1;
                break;
            case OP_GET_LOCAL_ELEM:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                arr_use[in->a] = 1;
                num_use[in->b] = 1; int_only[in->b] = 1;
                break;
            case OP_SET_LOCAL_ELEM_POP:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                arr_use[in->a] = 1; plan->arr_written = 1;
                num_use[in->b] = 1; int_only[in->b] = 1;
                break;
            case OP_GET_LOCAL_PROP:
                if (in->a < 0 || in->a >= 256) return 0;
                if (in->b == c->ctx->a_length && uloop_find_hoist_obj(plan, in->a) < 0) {
                    arr_use[in->a] = 1;
                } else {
                    int oi = uloop_add_hoist_obj(plan, in->a);
                    if (oi < 0 || uloop_add_hoist_prop(plan, oi, in->b, 0) < 0) return 0;
                }
                break;
            case OP_ADD_PROP_POP: {
                if (in->a < 0 || in->a >= 256) return 0;
                int oi = uloop_add_hoist_obj(plan, in->a);
                if (oi < 0 || uloop_add_hoist_prop(plan, oi, in->b, 1) < 0) return 0;
                break;
            }
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE: {
                int32_t npc = pc + in->len;
                if (npc > tail) return 0;
                uint16_t nop = insns[npc].op;
                if (nop == OP_JF || nop == OP_JT) {
                    if (insns[npc].is_target) {
                        /* Allow target ONLY if every jump to npc is a short-circuit JF_KEEP/JT_KEEP from inside [head..tail] */
                        int ok_join = 1;
                        uint16_t want_keep = (nop == OP_JF) ? OP_JF_KEEP : OP_JT_KEEP;
                        for (int32_t q = 0; q < c->clen && ok_join; ) {
                            DecInsn *qi = &insns[q];
                            int qlen = qi->len ? qi->len : 1;
                            if (qi->reachable) {
                                int32_t qt = -1;
                                switch (qi->op) {
                                    case OP_JMP: case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP:
                                    case OP_JNN_KEEP: case OP_ITER_STEP: case OP_FOR_IN_NEXT:
                                    case OP_TRY_PUSH: case OP_CATCH_PUSH: case OP_SCAN: case OP_SCAN_RESULT:
                                        qt = qi->a; break;
                                    case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_LEN_JF:
                                    case OP_LT_IMM_JF: case OP_GT_IMM_JF: qt = qi->c; break;
                                    case OP_JNULLISH: qt = qi->b; break;
                                    case OP_STEP: qt = q + qlen + (qi->c >= 0 ? qi->c : -qi->c); break;
                                    default: break;
                                }
                                if (qt == npc) {
                                    if (q < head || q > tail || qi->op != want_keep) ok_join = 0;
                                }
                            }
                            q += qlen;
                        }
                        if (!ok_join) return 0;
                    }
                    pc = npc + insns[npc].len;
                    continue;
                }
                if (!insns[npc].is_target && (nop == OP_JF_KEEP || nop == OP_JT_KEEP)) {
                    int32_t join = insns[npc].a;
                    uint16_t want_br = (nop == OP_JF_KEEP) ? OP_JF : OP_JT;
                    if (join < head || join > tail || !insns[join].reachable || insns[join].op != want_br) return 0;
                    pc = npc + insns[npc].len;
                    continue;
                }
                return 0;
            }
            default:
                return 0;
        }
        pc += in->len;
    }

    /* Validate hoisted objects & closures are loop-invariant and disjoint from numeric/array locals */
    for (int i = 0; i < plan->nhoist_objs; i++) {
        int32_t loc = plan->hoist_objs[i];
        if (loc < 0 || loc >= 256 || written_locs[loc] || num_use[loc] || arr_use[loc] || closure_locs[loc]) return 0;
    }
    for (int i = 0; i < 256; i++) {
        if (closure_locs[i] && (written_locs[i] || num_use[i] || arr_use[i])) return 0;
        if (arr_use[i]) {
            if (num_use[i] || plan->arr_loc >= 0) return 0;
            plan->arr_loc = i;
        }
    }
    /* Forbid mixing hoisted mutable props with array accesses (avoid aliasing) */
    if (plan->arr_loc >= 0) {
        for (int i = 0; i < plan->nhoist_props; i++) if (plan->hoist_props[i].written) return 0;
    }

    /* Assign int_loc (R9) & bound_loc (RDI) unless pure integer-mod loop wants emit_int32_loop */
    int want_int32_loop = (has_int_benefit && plan->arr_loc < 0 && plan->ncalls == 0 && plan->nhoist_objs == 0);
    if (!want_int32_loop) {
        for (int i = 0; i < 256; i++) {
            if (num_use[i] && int_only[i] && !int_bad[i] && plan->int_loc < 0) {
                plan->int_loc = i;
            }
        }
        if (plan->arr_loc < 0 && plan->int_loc >= 0 &&
            cand_bound_a == plan->int_loc && cand_bound_b >= 0 && cand_bound_b != plan->int_loc &&
            !written_locs[cand_bound_b]) {
            plan->bound_loc = cand_bound_b;
        }
    }
    for (int i = 0; i < 256; i++) {
        if (num_use[i] && i != plan->int_loc && i != plan->bound_loc) {
            if (uloop_add_num(plan, i) < 0) return 0;
        }
    }
    /* Assign double slot indices for hoisted props & hoisted outer-env captures */
    int32_t next_slot = plan->nnum;
    for (int i = 0; i < plan->nhoist_props; i++) {
        if (next_slot >= ULOOP_MAX_SLOTS) return 0;
        plan->hoist_props[i].slot_idx = (int8_t)(next_slot++);
    }
    for (int i = 0; i < plan->ncalls; i++) {
        if (plan->calls[i].env_depth > 0) {
            if (next_slot >= ULOOP_MAX_SLOTS) return 0;
            plan->calls[i].env_slot_idx = (int8_t)(next_slot++);
        }
    }
    plan->total_slots = next_slot;
    return (plan->nnum > 0 || plan->int_loc >= 0 || plan->nhoist_props > 0);
}

/* Helpers for reading/writing unboxed double slots 0..11 (0..5 in XMM8..13, 6..11 in [rbp+off_uloop_extra]) */
static inline int32_t uloop_extra_off(Comp *c, int slot) { return c->off_uloop_extra - 8 * (slot - 6 + 1); }
static inline int32_t uloop_poff_slot(Comp *c, int prop_idx) { return c->off_uloop_poff - 8 * (prop_idx + 1); }

static void uloop_load_slot(Comp *c, int dst_xmm, int slot) {
    if (slot < 6) x_movsd_xx(c->a, dst_xmm, XMM8 + slot);
    else          x_movsd_xm(c->a, dst_xmm, RBP, uloop_extra_off(c, slot));
}
static void uloop_store_slot(Comp *c, int slot, int src_xmm) {
    if (slot < 6) x_movsd_xx(c->a, XMM8 + slot, src_xmm);
    else          x_movsd_mx(c->a, RBP, uloop_extra_off(c, slot), src_xmm);
}
static void uloop_add_slot(Comp *c, int slot, int rhs_xmm) {
    if (slot < 6) {
        x_addsd(c->a, XMM8 + slot, rhs_xmm);
    } else {
        x_movsd_xm(c->a, XMM7, RBP, uloop_extra_off(c, slot));
        x_addsd(c->a, XMM7, rhs_xmm);
        x_movsd_mx(c->a, RBP, uloop_extra_off(c, slot), XMM7);
    }
}

/* Emit spill of all unboxed loop locals & modified hoisted props back to stack frame / GsProps */
static void uloop_emit_spill(Comp *c, const UnboxedLoopPlan *p, int32_t sp_to_spill) {
    AsmBuf *a = c->a;
    for (int i = 0; i < p->nnum; i++) {
        if (i < 6) x_box_f64_canon(a, RAX, XMM8 + i);
        else { x_movsd_xm(a, XMM7, RBP, uloop_extra_off(c, i)); x_box_f64_canon(a, RAX, XMM7); }
        x_mov_mr(a, RBP, c_loc_off(c, p->num_locs[i]), RAX);
    }
    if (p->int_loc >= 0) {
        x_cvtsi2sd64(a, XMM7, R9);
        x_movq_rx(a, RAX, XMM7);
        x_mov_mr(a, RBP, c_loc_off(c, p->int_loc), RAX);
    }
    for (int i = 0; i < p->nhoist_props; i++) {
        if (!p->hoist_props[i].written) continue;
        int sl = p->hoist_props[i].slot_idx;
        if (sl < 6) x_box_f64_canon(a, RAX, XMM8 + sl);
        else { x_movsd_xm(a, XMM7, RBP, uloop_extra_off(c, sl)); x_box_f64_canon(a, RAX, XMM7); }
        x_mov_rm(a, R10, RBP, uloop_poff_slot(c, i));
        x_mov_mr_sib(a, R13, R10, 0, (int32_t)offsetof(GsProp, v), RAX);
    }
    for (int32_t s = 0; s < sp_to_spill; s++) {
        x_box_f64_canon(a, RAX, XMM0 + s);
        x_mov_mr(a, RBP, c_stk_off(c, s), RAX);
    }
}

/* Emit unboxed loop [head..tail] at current a->len; returns 1 if emitted (patches pre-header fail to *out_fail_jumps) */
typedef struct { size_t patch_at; int32_t target_pc; int32_t spill_sp; int is_bail; } ULoopStub;

static int emit_int32_loop(Comp *c, const UnboxedLoopPlan *p, size_t **out_bail_patches, int32_t **out_bail_pcs, size_t *out_nbails, size_t *out_prefail, size_t *out_nprefail) {
    /* Pure-integer GPR unboxed loop for integer-only loops containing OP_MOD or bitwise ops! */
    if (p->arr_loc >= 0 || p->int_loc >= 0 || p->bound_loc >= 0 ||
        p->ncalls > 0 || p->nhoist_objs > 0 || p->nnum < 1 || p->nnum > 4) return 0;
    DecInsn *insns = c->insns;
    int32_t head = p->head, tail = p->tail;
    int has_int_benefit = 0;
    for (int32_t pc = head; pc <= tail; ) {
        DecInsn *in = &insns[pc];
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        switch (in->op) {
            case OP_DIV: case OP_SHR: case OP_DUP:
                return 0;
            case OP_MOD: case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR: case OP_BNOT:
                has_int_benefit = 1;
                break;
            case OP_CONST: {
                double d = pv_f64(c->ctx->consts[in->a]);
                int32_t iv = (int32_t)d;
                if ((double)iv != d) return 0;
                break;
            }
            case OP_STEP:
                pc = pc + in->len + (in->c >= 0 ? in->c : -in->c);
                continue;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE:
                pc = pc + in->len + insns[pc + in->len].len;
                continue;
            default: break;
        }
        pc += in->len;
    }
    if (!has_int_benefit) return 0;

    static const int loc_regs[4] = { R8, R9, RSI, RDI };
    AsmBuf *a = c->a;
    int32_t span = tail - head + 2;
    size_t *ulpcs = (size_t *)calloc((size_t)span, sizeof(size_t));
    Fixup *ufix = (Fixup *)malloc((size_t)(span * 4 + 32) * sizeof(Fixup));
    size_t nufix = 0;
    ULoopStub *stubs = (ULoopStub *)malloc((size_t)(span * 4 + 32) * sizeof(ULoopStub));
    size_t nstubs = 0;
    size_t prefails[32];
    size_t npf = 0;
    if (!ulpcs || !ufix || !stubs) { free(ulpcs); free(ufix); free(stubs); return 0; }

    /* Pre-header: guard all locals are exact int32 and load into R8, R9, RSI, RDI */
    for (int i = 0; i < p->nnum; i++) {
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->num_locs[i]));
        prefails[npf++] = x_jnot_num(a, RAX, R10);
        x_movq_xr(a, XMM0, RAX);
        x_cvttsd2si32(a, loc_regs[i], XMM0);
        x_cvtsi2sd32(a, XMM1, loc_regs[i]);
        x_ucomisd(a, XMM0, XMM1);
        prefails[npf++] = x_jcc_rel32(a, CC_NE);
        prefails[npf++] = x_jcc_rel32(a, CC_P);
        x_movsxd_rr(a, loc_regs[i], loc_regs[i]);
    }
    while ((a->len & 15) != 0) e8(a, 0x90);

    /* Virtual integer stack: vsp=0..4 -> slots in R10 (sp0), R11 (sp1), or [rbp+c_stk_off(sp)] for sp>=2,
     * with compile-time constant folding for OP_CONST! */
    int is_const[8];
    int32_t cval[8];
    memset(is_const, 0, sizeof(is_const));

    #define I_LOAD_STK(dst_, slot_) do { \
        int _s = (slot_); \
        if (is_const[_s]) x_mov_ri64(a, (dst_), (uint64_t)(int64_t)cval[_s]); \
        else if (_s == 0) x_mov_rr(a, (dst_), R10); \
        else if (_s == 1) x_mov_rr(a, (dst_), R11); \
        else x_mov_rm(a, (dst_), RBP, c_stk_off(c, _s)); \
    } while (0)
    #define I_STORE_STK(slot_, src_) do { \
        int _s = (slot_); \
        is_const[_s] = 0; \
        if (_s == 0) x_mov_rr(a, R10, (src_)); \
        else if (_s == 1) x_mov_rr(a, R11, (src_)); \
        else x_mov_mr(a, RBP, c_stk_off(c, _s), (src_)); \
    } while (0)
    #define I_BRANCH(cc_, tgt_, sp_) do { \
        size_t _p = x_jcc_rel32(a, (cc_)); \
        int32_t _t = (tgt_); \
        if (_t >= head && _t <= tail) ufix[nufix++] = (Fixup){ _p, _t }; \
        else stubs[nstubs++] = (ULoopStub){ _p, _t, (sp_), 0 }; \
    } while (0)
    uint8_t stub_cmask[128];
    int32_t stub_cvals[128][6];
    memset(stub_cmask, 0, sizeof(stub_cmask));
    #define RECORD_STUB_CONSTS(idx_, sp_) do { \
        if ((idx_) < 128) { \
            uint8_t _m = 0; \
            for (int _k = 0; _k < (sp_) && _k < 6; _k++) { \
                if (is_const[_k]) { _m |= (uint8_t)(1u << _k); stub_cvals[(idx_)][_k] = cval[_k]; } \
            } \
            stub_cmask[(idx_)] = _m; \
        } \
    } while (0)
    #define I_BAIL(cc_, pc_, sp_) do { \
        size_t _idx = nstubs; \
        stubs[nstubs++] = (ULoopStub){ x_jcc_rel32(a, (cc_)), (pc_), (sp_), 1 }; \
        RECORD_STUB_CONSTS(_idx, (sp_)); \
    } while (0)

    for (int32_t pc = head; pc <= tail; ) {
        DecInsn *in = &insns[pc];
        ulpcs[pc - head] = a->len;
        if (in->is_target) memset(is_const, 0, sizeof(is_const));
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        int32_t sp = in->vsp;
        switch (in->op) {
            case OP_NOP: case OP_POP: case OP_PLUS: case OP_TO_NUMERIC: break;
            case OP_CONST:
                is_const[sp] = 1;
                cval[sp] = (int32_t)pv_f64(c->ctx->consts[in->a]);
                break;
            case OP_GET_LOCAL: {
                int lr = loc_regs[uloop_find_num(p, in->a)];
                I_STORE_STK(sp, lr);
                break;
            }
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP: {
                int lr = loc_regs[uloop_find_num(p, in->a)];
                I_LOAD_STK(lr, sp - 1);
                break;
            }
            case OP_INC_LOCAL: case OP_DEC_LOCAL: {
                int lr = loc_regs[uloop_find_num(p, in->a)];
                x_mov_rr(a, RAX, lr);
                if (in->op == OP_INC_LOCAL) x_add32_ri(a, RAX, 1);
                else                        x_sub32_ri(a, RAX, 1);
                I_BAIL(CC_O, pc, sp);
                x_movsxd_rr(a, lr, RAX);
                break;
            }
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL: {
                int la = loc_regs[uloop_find_num(p, in->a)];
                int lb = loc_regs[uloop_find_num(p, in->b)];
                x_mov_rr(a, RAX, la);
                if (in->op == OP_ADD_LOCAL_LOCAL) x_add32_rr(a, RAX, lb);
                else                              x_sub32_rr(a, RAX, lb);
                I_BAIL(CC_O, pc, sp);
                x_movsxd_rr(a, la, RAX);
                break;
            }
            case OP_STEP: {
                int32_t target = pc + in->len + (in->c >= 0 ? in->c : -in->c);
                int lr = loc_regs[uloop_find_num(p, in->b)];
                x_mov_rr(a, RAX, lr);
                if (in->c > 0) x_add32_ri(a, RAX, 1);
                else           x_sub32_ri(a, RAX, 1);
                I_BAIL(CC_O, pc, sp);
                x_movsxd_rr(a, lr, RAX);
                pc = target;
                continue;
            }
    #define I_CHK_I52(reg_, pc_, sp_) do { \
        x_mov_rr(a, RDX, (reg_)); \
        x_sar_ri(a, RDX, 52); \
        x_add_ri(a, RDX, 1); \
        x_cmp_ri(a, RDX, 1); \
        I_BAIL(CC_A, (pc_), (sp_)); \
    } while (0)
            case OP_ADD:
                I_LOAD_STK(RAX, sp - 2);
                if (is_const[sp - 1]) x_add_ri(a, RAX, cval[sp - 1]);
                else { I_LOAD_STK(RCX, sp - 1); x_add_rr(a, RAX, RCX); }
                I_CHK_I52(RAX, pc, sp);
                I_STORE_STK(sp - 2, RAX);
                break;
            case OP_SUB:
                I_LOAD_STK(RAX, sp - 2);
                if (is_const[sp - 1]) x_sub_ri(a, RAX, cval[sp - 1]);
                else { I_LOAD_STK(RCX, sp - 1); x_sub_rr(a, RAX, RCX); }
                I_CHK_I52(RAX, pc, sp);
                I_STORE_STK(sp - 2, RAX);
                break;
            case OP_MUL:
                I_LOAD_STK(RAX, sp - 2);
                if (is_const[sp - 1]) {
                    x_mov_ri64(a, RCX, (uint64_t)(int64_t)cval[sp - 1]);
                    x_imul_rr(a, RAX, RCX);
                } else {
                    I_LOAD_STK(RCX, sp - 1);
                    x_imul_rr(a, RAX, RCX);
                }
                I_BAIL(CC_O, pc, sp);
                I_CHK_I52(RAX, pc, sp);
                I_STORE_STK(sp - 2, RAX);
                break;
            case OP_MOD:
                I_LOAD_STK(RAX, sp - 2);
                x_test_rr(a, RAX, RAX);
                I_BAIL(CC_S, pc, sp);
                x_movsxd_rr(a, RDX, RAX);
                x_cmp_rr(a, RDX, RAX);
                I_BAIL(CC_NE, pc, sp);
                if (is_const[sp - 1] && cval[sp - 1] >= 1) {
                    int32_t D = cval[sp - 1];
                    if (D == 1) {
                        x_mov_ri64(a, RAX, 0);
                    } else if ((D & (D - 1)) == 0) {
                        x_and_ri(a, RAX, D - 1);
                    } else {
                        uint64_t M = (uint64_t)((((__uint128_t)1 << 64) + (uint64_t)D - 1) / (uint64_t)D);
                        x_movq_xr(a, XMM0, RAX);
                        x_mov_ri64(a, RCX, M);
                        x_mul64_r(a, RCX); /* RDX = floor(x / D) */
                        x_imul_rri(a, RDX, RDX, D);
                        x_movq_rx(a, RAX, XMM0);
                        x_sub_rr(a, RAX, RDX);
                    }
                } else {
                    I_LOAD_STK(RCX, sp - 1);
                    x_test_rr(a, RCX, RCX);
                    I_BAIL(CC_LE, pc, sp);
                    x_movsxd_rr(a, RDX, RCX);
                    x_cmp_rr(a, RDX, RCX);
                    I_BAIL(CC_NE, pc, sp);
                    x_cdq(a);
                    x_idiv32(a, RCX);
                    x_movsxd_rr(a, RAX, RDX);
                }
                I_STORE_STK(sp - 2, RAX);
                break;
    #undef I_CHK_I52
            case OP_NEG:
                I_LOAD_STK(RAX, sp - 1);
                x_mov_ri64(a, RCX, 0);
                x_sub32_rr(a, RCX, RAX);
                I_BAIL(CC_O, pc, sp);
                x_movsxd_rr(a, RAX, RCX);
                I_STORE_STK(sp - 1, RAX);
                break;
            case OP_INC: case OP_DEC:
                I_LOAD_STK(RAX, sp - 1);
                if (in->op == OP_INC) x_add32_ri(a, RAX, 1); else x_sub32_ri(a, RAX, 1);
                I_BAIL(CC_O, pc, sp);
                x_movsxd_rr(a, RAX, RAX);
                I_STORE_STK(sp - 1, RAX);
                break;
            case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR:
                I_LOAD_STK(RAX, sp - 2);
                I_LOAD_STK(RCX, sp - 1);
                if (in->op == OP_BAND)      x_and32_rr(a, RAX, RCX);
                else if (in->op == OP_BOR)  x_or32_rr(a, RAX, RCX);
                else if (in->op == OP_BXOR) x_xor32_rr(a, RAX, RCX);
                else if (in->op == OP_SHL)  x_shl32_cl(a, RAX);
                else                        x_sar32_cl(a, RAX);
                x_movsxd_rr(a, RAX, RAX);
                I_STORE_STK(sp - 2, RAX);
                break;
            case OP_BNOT:
                I_LOAD_STK(RAX, sp - 1);
                x_not32(a, RAX);
                x_movsxd_rr(a, RAX, RAX);
                I_STORE_STK(sp - 1, RAX);
                break;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                x_cmp_rr(a, loc_regs[uloop_find_num(p, in->a)], loc_regs[uloop_find_num(p, in->b)]);
                I_BRANCH(in->op == OP_LT_LOCAL_JF ? CC_GE : CC_G, in->c, sp);
                break;
            case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                x_cmp_ri(a, loc_regs[uloop_find_num(p, in->a)], in->b);
                I_BRANCH(in->op == OP_LT_IMM_JF ? CC_GE : CC_LE, in->c, sp);
                break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE: {
                int32_t npc = pc + in->len;
                int is_jf = (insns[npc].op == OP_JF);
                int32_t tgt = insns[npc].a;
                I_LOAD_STK(RAX, sp - 2);
                if (is_const[sp - 1]) x_cmp_ri(a, RAX, cval[sp - 1]);
                else { I_LOAD_STK(RCX, sp - 1); x_cmp_rr(a, RAX, RCX); }
                int cc_f = CC_GE, cc_t = CC_L;
                if (in->op == OP_LE)      { cc_f = CC_G;  cc_t = CC_LE; }
                else if (in->op == OP_GT) { cc_f = CC_LE; cc_t = CC_G;  }
                else if (in->op == OP_GE) { cc_f = CC_L;  cc_t = CC_GE; }
                else if (in->op == OP_SEQ){ cc_f = CC_NE; cc_t = CC_E;  }
                else if (in->op == OP_SNE){ cc_f = CC_E;  cc_t = CC_NE; }
                I_BRANCH(is_jf ? cc_f : cc_t, tgt, sp - 2);
                pc = npc + insns[npc].len;
                continue;
            }
            case OP_JMP:
            case OP_REDUCE: case OP_REDUCE_RESULT: case OP_SCAN: case OP_SCAN_RESULT: {
                int32_t tgt = uloop_backedge_target(c->ctx, in);
                if (tgt >= head && tgt <= tail) ufix[nufix++] = (Fixup){ x_jmp_rel32(a), tgt };
                else stubs[nstubs++] = (ULoopStub){ x_jmp_rel32(a), tgt, sp, 0 };
                break;
            }
            default:
                free(ulpcs); free(ufix); free(stubs);
                return 0;
        }
        pc += in->len;
    }

    for (size_t i = 0; i < nufix; i++) {
        x_patch_rel32(a, ufix[i].patch_at, ulpcs[ufix[i].target_pc - head]);
    }

    size_t *bpatches = (size_t *)malloc((nstubs + 1) * sizeof(size_t));
    int32_t *bpcs = (int32_t *)malloc((nstubs + 1) * sizeof(int32_t));
    size_t nb = 0;
    for (size_t i = 0; i < nstubs; i++) {
        x_patch_rel32(a, stubs[i].patch_at, a->len);
        /* Spill integer locals R8, R9, RSI, RDI back to boxed doubles in stack frame */
        for (int k = 0; k < p->nnum; k++) {
            x_cvtsi2sd64(a, XMM0, loc_regs[k]);
            x_movq_rx(a, RAX, XMM0);
            x_mov_mr(a, RBP, c_loc_off(c, p->num_locs[k]), RAX);
        }
        if (stubs[i].is_bail) {
            uint8_t cm = (i < 128) ? stub_cmask[i] : 0;
            for (int32_t s = 0; s < stubs[i].spill_sp; s++) {
                if (cm & (1u << s)) {
                    x_mov_ri64(a, RAX, pv_from_f64((double)stub_cvals[i][s]));
                } else if (s == 0) {
                    x_cvtsi2sd64(a, XMM0, R10); x_movq_rx(a, RAX, XMM0);
                } else if (s == 1) {
                    x_cvtsi2sd64(a, XMM0, R11); x_movq_rx(a, RAX, XMM0);
                } else {
                    x_mov_rm(a, RAX, RBP, c_stk_off(c, s));
                    x_cvtsi2sd64(a, XMM0, RAX); x_movq_rx(a, RAX, XMM0);
                }
                x_mov_mr(a, RBP, c_stk_off(c, s), RAX);
            }
            bpatches[nb] = x_jmp_rel32(a);
            bpcs[nb] = stubs[i].target_pc;
            nb++;
        } else {
            c_add_fixup(c, x_jmp_rel32(a), stubs[i].target_pc);
        }
    }

    *out_bail_patches = bpatches;
    *out_bail_pcs = bpcs;
    *out_nbails = nb;
    for (size_t i = 0; i < npf; i++) out_prefail[i] = prefails[i];
    *out_nprefail = npf;

    free(ulpcs); free(ufix); free(stubs);
    #undef I_LOAD_STK
    #undef I_STORE_STK
    #undef I_BRANCH
    #undef I_BAIL
    #undef RECORD_STUB_CONSTS
    return 1;
}

/* Emit an unboxed inlined callee body directly in XMM registers at caller stack depth `arg_base` */
static void uloop_emit_callee(Comp *c, const UnboxedLoopPlan *p, const ULoopCallSite *cs, int32_t arg_base) {
    AsmBuf *a = c->a;
    JitCtx *ctx = c->ctx;
    InlineCalleeInfo ci;
    if (!jit_can_inline_callee(ctx, cs->ctmpl, &ci)) return;
    const GsTmpl *ct = &ctx->tmpls[cs->ctmpl];
    int32_t ps = ct->param_start, np = ct->nparams;
    int8_t loc_map[16];
    for (int i = 0; i < 16; i++) loc_map[i] = -1;
    if ((ct->flags & TF_ARROW) == 0 && ct->this_slot >= 0 && ct->this_slot < 16 && cs->this_obj_idx >= 0) {
        loc_map[ct->this_slot] = (int8_t)(10 + cs->this_obj_idx);
    }
    int n_num_args = 0;
    for (int k = 0; k < np && ps >= 0 && ps + k < 16; k++) {
        if (cs->arg_obj_idx[k] >= 0) loc_map[ps + k] = (int8_t)(10 + cs->arg_obj_idx[k]);
        else loc_map[ps + k] = (int8_t)(n_num_args++);
    }

    /* Check if numeric args can stay in XMM0 + arg_base + k (zero spills!) or spill to inline_locs */
    int param_written = 0;
    int real_max_vsp = 0;
    for (int32_t pc = 0; pc < ci.clen; ) {
        DecInsn *in = &ci.insns[pc];
        if (in->reachable) {
            if (in->vsp + 1 > real_max_vsp) real_max_vsp = in->vsp + 1;
            if (in->op == OP_SET_LOCAL || in->op == OP_SET_LOCAL_POP ||
                in->op == OP_INC_LOCAL || in->op == OP_DEC_LOCAL) param_written = 1;
        }
        pc += (in->len ? in->len : 1);
    }
    int regs_in_place = (!param_written && arg_base + n_num_args + real_max_vsp <= 6);
    int32_t cx_base = regs_in_place ? (arg_base + n_num_args) : arg_base;
    if (!regs_in_place) {
        for (int k = 0; k < n_num_args; k++) {
            x_movsd_mx(a, RBP, c->off_inline_locs - 8 * (k + 1), XMM0 + arg_base + k);
        }
    }

    size_t *cpcs = (size_t *)calloc((size_t)(ci.clen + 1), sizeof(size_t));
    Fixup cfix[64]; size_t ncfix = 0;
    size_t ret_jumps[16]; int nret = 0;
    int8_t cstk_obj[24]; int8_t cstk_xsp[24];
    for (int i = 0; i < 24; i++) { cstk_obj[i] = -1; cstk_xsp[i] = 0; }

    #define C_LOAD_PARAM(dst_xmm_, pk_) do { \
        if (regs_in_place) x_movsd_xx(a, (dst_xmm_), XMM0 + arg_base + (pk_)); \
        else               x_movsd_xm(a, (dst_xmm_), RBP, c->off_inline_locs - 8 * ((pk_) + 1)); \
    } while (0)
    #define C_STORE_PARAM(pk_, src_xmm_) do { \
        x_movsd_mx(a, RBP, c->off_inline_locs - 8 * ((pk_) + 1), (src_xmm_)); \
    } while (0)
    #define C_XMM(slot_) (XMM0 + cx_base + cstk_xsp[(slot_)])

    int32_t cur_x = 0;
    for (int32_t pc = 0; pc < ci.clen; ) {
        DecInsn *in = &ci.insns[pc];
        cpcs[pc] = a->len;
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        int32_t sp = in->vsp;
        if (in->is_target) {
            cur_x = sp;
            for (int32_t s = 0; s < sp; s++) { cstk_obj[s] = -1; cstk_xsp[s] = (int8_t)s; }
        }
        switch (in->op) {
            case OP_NOP: break;
            case OP_POP:
                if (cstk_obj[sp - 1] < 0) cur_x--;
                cstk_obj[sp - 1] = -1;
                break;
            case OP_DUP:
                cstk_obj[sp] = cstk_obj[sp - 1];
                if (cstk_obj[sp] < 0) {
                    cstk_xsp[sp] = (int8_t)(cur_x++);
                    x_movsd_xx(a, C_XMM(sp), C_XMM(sp - 1));
                }
                break;
            case OP_CONST:
                cstk_obj[sp] = -1; cstk_xsp[sp] = (int8_t)(cur_x++);
                x_mov_ri64(a, RAX, ctx->consts[in->a]);
                x_movq_xr(a, C_XMM(sp), RAX);
                break;
            case OP_GET_LOCAL: {
                int8_t m = loc_map[in->a];
                if (m >= 10) {
                    cstk_obj[sp] = (int8_t)(m - 10);
                } else {
                    cstk_obj[sp] = -1; cstk_xsp[sp] = (int8_t)(cur_x++);
                    C_LOAD_PARAM(C_XMM(sp), m);
                }
                break;
            }
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                C_STORE_PARAM(loc_map[in->a], C_XMM(sp - 1));
                if (in->op == OP_SET_LOCAL_POP) cur_x--;
                break;
            case OP_INC_LOCAL: case OP_DEC_LOCAL:
                C_LOAD_PARAM(XMM7, loc_map[in->a]);
                x_addsd(a, XMM7, in->op == OP_INC_LOCAL ? XMM14 : XMM15);
                C_STORE_PARAM(loc_map[in->a], XMM7);
                break;
            case OP_GET_VAR:
                if (in->a == 0) {
                    int8_t m = loc_map[in->b];
                    if (m >= 10) cstk_obj[sp] = (int8_t)(m - 10);
                    else { cstk_obj[sp] = -1; cstk_xsp[sp] = (int8_t)(cur_x++); C_LOAD_PARAM(C_XMM(sp), m); }
                } else {
                    cstk_obj[sp] = -1; cstk_xsp[sp] = (int8_t)(cur_x++);
                    uloop_load_slot(c, C_XMM(sp), cs->env_slot_idx);
                }
                break;
            case OP_GET_LOCAL_PROP: {
                int oi = loc_map[in->a] - 10;
                int pi = uloop_find_hoist_prop(p, oi, in->b);
                cstk_obj[sp] = -1; cstk_xsp[sp] = (int8_t)(cur_x++);
                uloop_load_slot(c, C_XMM(sp), p->hoist_props[pi].slot_idx);
                break;
            }
            case OP_ADD_PROP_POP: {
                int oi = loc_map[in->a] - 10;
                int pi = uloop_find_hoist_prop(p, oi, in->b);
                uloop_add_slot(c, p->hoist_props[pi].slot_idx, C_XMM(sp - 1));
                cur_x--;
                break;
            }
            case OP_GET_PROP: {
                int oi = cstk_obj[sp - 1];
                int pi = uloop_find_hoist_prop(p, oi, in->a);
                cstk_obj[sp - 1] = -1; cstk_xsp[sp - 1] = (int8_t)(cur_x++);
                uloop_load_slot(c, C_XMM(sp - 1), p->hoist_props[pi].slot_idx);
                break;
            }
            case OP_GET_PROP_KEEP: {
                int oi = cstk_obj[sp - 1];
                int pi = uloop_find_hoist_prop(p, oi, in->a);
                cstk_obj[sp] = -1; cstk_xsp[sp] = (int8_t)(cur_x++);
                uloop_load_slot(c, C_XMM(sp), p->hoist_props[pi].slot_idx);
                break;
            }
            case OP_SET_PROP: case OP_SET_PROP_POP: {
                int oi = cstk_obj[sp - 2];
                int pi = uloop_find_hoist_prop(p, oi, in->a);
                uloop_store_slot(c, p->hoist_props[pi].slot_idx, C_XMM(sp - 1));
                if (in->op == OP_SET_PROP) {
                    cstk_obj[sp - 2] = -1;
                    cstk_xsp[sp - 2] = cstk_xsp[sp - 1];
                } else {
                    cur_x--;
                }
                break;
            }
            case OP_ADD: x_addsd(a, C_XMM(sp - 2), C_XMM(sp - 1)); cur_x--; break;
            case OP_SUB: x_subsd(a, C_XMM(sp - 2), C_XMM(sp - 1)); cur_x--; break;
            case OP_MUL: x_mulsd(a, C_XMM(sp - 2), C_XMM(sp - 1)); cur_x--; break;
            case OP_DIV: x_divsd(a, C_XMM(sp - 2), C_XMM(sp - 1)); cur_x--; break;
            case OP_NEG:
                x_mov_ri64(a, RAX, 0x8000000000000000ULL);
                x_movq_xr(a, XMM7, RAX);
                x_xorpd_xx(a, C_XMM(sp - 1), XMM7);
                break;
            case OP_INC: x_addsd(a, C_XMM(sp - 1), XMM14); break;
            case OP_DEC: x_addsd(a, C_XMM(sp - 1), XMM15); break;
            case OP_PLUS: case OP_TO_NUMERIC: break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE: {
                int32_t npc = pc + in->len;
                int is_jf = (ci.insns[npc].op == OP_JF);
                int32_t tgt = ci.insns[npc].a;
                int sa = C_XMM(sp - 2), sb = C_XMM(sp - 1);
                cur_x -= 2;
                if (in->op == OP_LT)      { x_ucomisd(a, sb, sa); cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, is_jf ? CC_BE : CC_A), tgt }; }
                else if (in->op == OP_LE) { x_ucomisd(a, sb, sa); cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, is_jf ? CC_B : CC_AE), tgt }; }
                else if (in->op == OP_GT) { x_ucomisd(a, sa, sb); cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, is_jf ? CC_BE : CC_A), tgt }; }
                else if (in->op == OP_GE) { x_ucomisd(a, sa, sb); cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, is_jf ? CC_B : CC_AE), tgt }; }
                else {
                    int eq_j = (in->op == OP_SEQ) ? !is_jf : is_jf;
                    x_ucomisd(a, sa, sb);
                    if (eq_j) {
                        size_t jn = x_jcc_rel32(a, CC_P);
                        cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, CC_E), tgt };
                        x_patch_rel32(a, jn, a->len);
                    } else {
                        cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, CC_P), tgt };
                        cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, CC_NE), tgt };
                    }
                }
                pc = npc + ci.insns[npc].len;
                continue;
            }
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                C_LOAD_PARAM(XMM6, loc_map[in->a]);
                C_LOAD_PARAM(XMM7, loc_map[in->b]);
                x_ucomisd(a, XMM7, XMM6);
                cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, in->op == OP_LT_LOCAL_JF ? CC_BE : CC_B), in->c };
                break;
            case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                C_LOAD_PARAM(XMM6, loc_map[in->a]);
                x_mov_ri64(a, RAX, pv_from_f64((double)in->b));
                x_movq_xr(a, XMM7, RAX);
                if (in->op == OP_LT_IMM_JF) x_ucomisd(a, XMM7, XMM6);
                else                        x_ucomisd(a, XMM6, XMM7);
                cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, CC_BE), in->c };
                break;
            case OP_JMP:
                cfix[ncfix++] = (Fixup){ x_jmp_rel32(a), in->a };
                break;
            case OP_RETURN:
                x_movsd_xx(a, XMM0 + arg_base, C_XMM(0));
                if (nret < 16) ret_jumps[nret++] = x_jmp_rel32(a);
                cur_x = 0;
                break;
        }
        pc += in->len;
    }

    for (size_t i = 0; i < ncfix; i++) x_patch_rel32(a, cfix[i].patch_at, cpcs[cfix[i].target_pc]);
    for (int i = 0; i < nret; i++) x_patch_rel32(a, ret_jumps[i], a->len);
    free(cpcs);
    free(ci.insns);
    #undef C_LOAD_PARAM
    #undef C_STORE_PARAM
    #undef C_XMM
}

static int emit_obj_array_loop(Comp *c, const UnboxedLoopPlan *p, size_t **out_bail_patches, int32_t **out_bail_pcs, size_t *out_nbails, size_t *out_prefail, size_t *out_nprefail);

static int emit_unboxed_loop(Comp *c, const UnboxedLoopPlan *p, size_t **out_bail_patches, int32_t **out_bail_pcs, size_t *out_nbails, size_t *out_prefail, size_t *out_nprefail) {
    if (p->is_obj_array_loop) return emit_obj_array_loop(c, p, out_bail_patches, out_bail_pcs, out_nbails, out_prefail, out_nprefail);
    if (emit_int32_loop(c, p, out_bail_patches, out_bail_pcs, out_nbails, out_prefail, out_nprefail)) return 1;
    AsmBuf *a = c->a;
    DecInsn *insns = c->insns;
    int32_t head = p->head, tail = p->tail;
    int32_t span = tail - head + 2;

    size_t *ulpcs = (size_t *)calloc((size_t)span, sizeof(size_t));
    Fixup *ufix = (Fixup *)malloc((size_t)(span * 4 + 32) * sizeof(Fixup));
    size_t nufix = 0;
    ULoopStub *stubs = (ULoopStub *)malloc((size_t)(span * 4 + 32) * sizeof(ULoopStub));
    size_t nstubs = 0;
    size_t prefails[64];
    size_t npf = 0;
    if (!ulpcs || !ufix || !stubs) { free(ulpcs); free(ufix); free(stubs); return 0; }

    /* --- Pre-header Phase 1: C validation helpers (before loading live loop registers!) --- */
    /* 1a. Validate hoisted call targets & load any outer-env doubles into temp stack slots */
    for (int i = 0; i < p->ncalls; i++) {
        const ULoopCallSite *cs = &p->calls[i];
        int32_t tmp_env_off = c->off_inline_stk - 8 * (i + 1);
        if (cs->kind == 1) {
            JitGlobalIC *gic = jit_alloc_global_ic(c->ctx);
            if (!gic) { free(ulpcs); free(ufix); free(stubs); return 0; }
            x_sub_ri(a, RSP, 16);
            x_mov_rr(a, RDI, RBX);
            x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)gic);
            x_mov_ri64(a, RDX, (uint64_t)(int64_t)cs->name_or_key);
            x_mov_ri64(a, RCX, (uint64_t)cs->ctmpl);
            x_mov_ri64(a, R8, (uint64_t)(int64_t)(c->tm->code_start + cs->setup_pc));
            x_mov_rr(a, R9, RSP);
            x_call_abs(a, (const void *)jit_h_uloop_check_global_fn);
            x_mov_rm(a, RSI, RSP, 0); /* fobj_pv */
            x_add_ri(a, RSP, 16);
            x_reload_arenas(a);
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_E);
            if (cs->env_depth > 0) {
                x_mov_rr(a, RDI, RBX);
                /* RSI already fobj_pv */
                x_mov_ri64(a, RDX, (uint64_t)cs->ctmpl);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)cs->env_depth);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)cs->env_slot);
                x_lea_rm(a, R9, RBP, tmp_env_off);
                x_call_abs(a, (const void *)jit_h_uloop_closure_env);
                x_test_rr(a, RAX, RAX);
                prefails[npf++] = x_jcc_rel32(a, CC_E);
            }
        } else if (cs->kind == 2) {
            x_mov_rr(a, RDI, RBX);
            x_mov_rm(a, RSI, RBP, c_loc_off(c, cs->name_or_key));
            x_mov_ri64(a, RDX, (uint64_t)cs->ctmpl);
            x_mov_ri64(a, RCX, (uint64_t)(int64_t)cs->env_depth);
            x_mov_ri64(a, R8, (uint64_t)(int64_t)cs->env_slot);
            x_lea_rm(a, R9, RBP, tmp_env_off);
            x_call_abs(a, (const void *)jit_h_uloop_closure_env);
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_E);
        } else if (cs->kind == 3) {
            x_mov_rr(a, RDI, RBX);
            x_mov_rm(a, RSI, RBP, c_loc_off(c, cs->recv_loc));
            x_mov_ri64(a, RDX, (uint64_t)(int64_t)cs->name_or_key);
            x_mov_ri64(a, RCX, (uint64_t)cs->ctmpl);
            x_call_abs(a, (const void *)jit_h_uloop_check_method);
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_E);
        } else if (cs->kind == 4) {
            JitMathIC *gic = jit_alloc_math_ic(c->ctx);
            if (!gic) { free(ulpcs); free(ufix); free(stubs); return 0; }
            x_mov_ri64(a, R11, (uint64_t)(uintptr_t)gic);
            x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, proto_ver));
            x_cmp_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, gic.ver));
            size_t jm1 = x_jcc_rel32(a, CC_NE);
            x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, world));
            x_cmp_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, gic.world));
            size_t jm2 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, gic.kind));
            x_cmp32_ri(a, RAX, 2);
            size_t jm3 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, m_idx));
            x_test_rr(a, RAX, RAX);
            size_t jm4 = x_jcc_rel32(a, CC_S);
            x_movsxd_rm(a, RDX, R11, (int32_t)offsetof(JitMathIC, idx_bytes));
            x_movzx8_rm_sib(a, R10, R13, RDX, 0, (int32_t)offsetof(GsProp, flags));
            x_test32_ri(a, R10, PF_DELETED);
            size_t jm5 = x_jcc_rel32(a, CC_NE);
            x_mov_rm_sib(a, R10, R13, RDX, 0, (int32_t)offsetof(GsProp, v));
            x_cmp_rm(a, R10, R11, (int32_t)offsetof(JitMathIC, m_obj_pv));
            size_t jm6 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, m_idx_bytes));
            x_movzx8_rm_sib(a, R10, R13, RAX, 0, (int32_t)offsetof(GsProp, flags));
            x_test32_ri(a, R10, PF_DELETED);
            size_t jm7 = x_jcc_rel32(a, CC_NE);
            x_mov_rm_sib(a, R10, R13, RAX, 0, (int32_t)offsetof(GsProp, v));
            x_cmp_rm(a, R10, R11, (int32_t)offsetof(JitMathIC, m_fn_pv));
            size_t jm8 = x_jcc_rel32(a, CC_NE);
            size_t jm_ok = x_jmp_rel32(a);

            size_t jm_slow = a->len;
            x_patch_rel32(a, jm1, jm_slow); x_patch_rel32(a, jm2, jm_slow);
            x_patch_rel32(a, jm3, jm_slow); x_patch_rel32(a, jm4, jm_slow);
            x_patch_rel32(a, jm5, jm_slow); x_patch_rel32(a, jm6, jm_slow);
            x_patch_rel32(a, jm7, jm_slow); x_patch_rel32(a, jm8, jm_slow);
            x_mov_rr(a, RDI, RBX);
            x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)gic);
            x_mov_ri64(a, RDX, (uint64_t)(int64_t)cs->name_or_key);
            x_mov_ri64(a, RCX, (uint64_t)(int64_t)cs->recv_loc);
            x_mov_ri64(a, R8, (uint64_t)cs->ctmpl);
            x_mov_ri64(a, R9, (uint64_t)(int64_t)(c->tm->code_start + cs->setup_pc));
            x_call_abs(a, (const void *)jit_h_uloop_check_math);
            x_reload_arenas(a);
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_E);
            x_patch_rel32(a, jm_ok, a->len);
        }
    }
    /* 1b. Alias guard when >= 2 hoisted objects and any prop is written */
    int any_prop_written = 0;
    for (int i = 0; i < p->nhoist_props; i++) if (p->hoist_props[i].written) any_prop_written = 1;
    if (p->nhoist_objs == 2 && any_prop_written) {
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->hoist_objs[0]));
        x_mov_rm(a, RDX, RBP, c_loc_off(c, p->hoist_objs[1]));
        x_cmp_rr(a, RAX, RDX);
        prefails[npf++] = x_jcc_rel32(a, CC_E);
    }
    /* 1c. Validate & resolve byte offsets for all hoisted OC_PLAIN numeric properties */
    for (int i = 0; i < p->nhoist_props; i++) {
        const ULoopHoistProp *hp = &p->hoist_props[i];
        x_mov_rr(a, RDI, RBX);
        x_mov_rm(a, RSI, RBP, c_loc_off(c, p->hoist_objs[hp->obj_idx]));
        x_mov_ri64(a, RDX, (uint64_t)(int64_t)hp->key);
        x_mov_ri64(a, RCX, (uint64_t)(int64_t)hp->written);
        x_call_abs(a, (const void *)jit_h_uloop_hoist_prop);
        x_test_rr(a, RAX, RAX);
        prefails[npf++] = x_jcc_rel32(a, CC_S);
        x_mov_mr(a, RBP, uloop_poff_slot(c, i), RAX);
    }

    /* --- Pre-header Phase 2: Guard & Load Live Loop Registers (ZERO C calls!) --- */
    for (int i = 0; i < p->nnum; i++) {
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->num_locs[i]));
        prefails[npf++] = x_jnot_num(a, RAX, R10);
        if (i < 6) x_movq_xr(a, XMM8 + i, RAX);
        else       x_mov_mr(a, RBP, uloop_extra_off(c, i), RAX);
    }
    for (int i = 0; i < p->nhoist_props; i++) {
        int sl = p->hoist_props[i].slot_idx;
        x_mov_rm(a, R10, RBP, uloop_poff_slot(c, i));
        x_mov_rm_sib(a, RAX, R13, R10, 0, (int32_t)offsetof(GsProp, v));
        if (sl < 6) x_movq_xr(a, XMM8 + sl, RAX);
        else        x_mov_mr(a, RBP, uloop_extra_off(c, sl), RAX);
    }
    for (int i = 0; i < p->ncalls; i++) {
        if (p->calls[i].env_depth > 0) {
            int sl = p->calls[i].env_slot_idx;
            x_mov_rm(a, RAX, RBP, c->off_inline_stk - 8 * (i + 1));
            if (sl < 6) x_movq_xr(a, XMM8 + sl, RAX);
            else        x_mov_mr(a, RBP, uloop_extra_off(c, sl), RAX);
        }
    }
    if (p->int_loc >= 0) {
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->int_loc));
        prefails[npf++] = x_jnot_num(a, RAX, R10);
        x_movq_xr(a, XMM0, RAX);
        x_cvttsd2si32(a, R9, XMM0);
        x_cvtsi2sd32(a, XMM1, R9);
        x_ucomisd(a, XMM0, XMM1);
        prefails[npf++] = x_jcc_rel32(a, CC_NE);
        prefails[npf++] = x_jcc_rel32(a, CC_P);
        x_movsxd_rr(a, R9, R9);
        x_test_rr(a, R9, R9);
        prefails[npf++] = x_jcc_rel32(a, CC_S);
    }
    if (p->bound_loc >= 0) {
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->bound_loc));
        prefails[npf++] = x_jnot_num(a, RAX, R10);
        x_movq_xr(a, XMM0, RAX);
        x_cvttsd2si32(a, RDI, XMM0);
        x_cvtsi2sd32(a, XMM1, RDI);
        x_ucomisd(a, XMM0, XMM1);
        prefails[npf++] = x_jcc_rel32(a, CC_NE);
        prefails[npf++] = x_jcc_rel32(a, CC_P);
        x_movsxd_rr(a, RDI, RDI);
        x_test_rr(a, RDI, RDI);
        prefails[npf++] = x_jcc_rel32(a, CC_S);
    }
    if (p->arr_loc >= 0) {
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->arr_loc));
        prefails[npf++] = x_jnot_obj(a, RAX, R10);
        x_mov32_rr(a, R10, RAX);
        x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
        x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
        x_cmp32_ri(a, RAX, OC_ARRAY);
        prefails[npf++] = x_jcc_rel32(a, CC_NE);
        x_mov32_rm_sib(a, RDI, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
        x_mov32_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, el_cap));
        x_cmp_rr(a, RDI, RAX);
        prefails[npf++] = x_jcc_rel32(a, CC_A); /* el_len > el_cap */
        if (p->arr_written) {
            x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, count));
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_NS);
            x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, pv));
            x_shr_ri(a, RAX, 32);
            x_cmp32_ri(a, RAX, (int32_t)HI_TAG_BOOL);
            prefails[npf++] = x_jcc_rel32(a, CC_E);
        }
        x_mov32_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, el_start));
        x_lea_sib(a, RSI, R14, RAX, 3, 0); /* RSI = &els[el_start] */
    }
    /* Load constants: XMM14 = 1.0, XMM15 = -1.0, R8 = PV_TAG */
    x_mov_ri64(a, RAX, 0x3FF0000000000000ULL); x_movq_xr(a, XMM14, RAX);
    x_mov_ri64(a, RAX, 0xBFF0000000000000ULL); x_movq_xr(a, XMM15, RAX);
    x_mov_ri64(a, R8, PV_TAG);

    /* Align loop header to 16 bytes for clean instruction fetch! */
    while ((a->len & 15) != 0) e8(a, 0x90);

    int const_is_pos_i32[8];
    int32_t const_i32_val[8];
    memset(const_is_pos_i32, 0, sizeof(const_is_pos_i32));
    int32_t xsp = 0;

    #define U_BRANCH(cc_, tgt_, sp_) do { \
        size_t _p = x_jcc_rel32(a, (cc_)); \
        int32_t _t = (tgt_); \
        if (_t >= head && _t <= tail) ufix[nufix++] = (Fixup){ _p, _t }; \
        else stubs[nstubs++] = (ULoopStub){ _p, _t, (sp_), 0 }; \
    } while (0)
    #define U_BAIL(cc_, pc_, sp_) do { \
        stubs[nstubs++] = (ULoopStub){ x_jcc_rel32(a, (cc_)), (pc_), (sp_), 1 }; \
    } while (0)

    for (int32_t pc = head; pc <= tail; ) {
        DecInsn *in = &insns[pc];
        ulpcs[pc - head] = a->len;
        if (in->is_target) { memset(const_is_pos_i32, 0, sizeof(const_is_pos_i32)); xsp = in->vsp; }
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        /* Check if pc is a skipped call-setup or compile-time object arg */
        int skip_now = 0;
        for (int ci = 0; ci < p->ncalls; ci++) {
            if (pc >= p->calls[ci].setup_pc && pc < p->calls[ci].skip_end_pc) { skip_now = 1; break; }
        }
        if (skip_now || (pc - head < 256 && p->pc_is_obj_arg[pc - head])) {
            pc += in->len;
            continue;
        }
        int32_t sp = xsp;
        switch (in->op) {
            case OP_NOP: case OP_PLUS: case OP_TO_NUMERIC: break;
            case OP_POP: xsp--; break;
            case OP_DUP:
                x_movsd_xx(a, XMM0 + sp, XMM0 + sp - 1);
                const_is_pos_i32[sp] = const_is_pos_i32[sp - 1];
                const_i32_val[sp] = const_i32_val[sp - 1];
                xsp++;
                break;
            case OP_CONST: {
                uint64_t u = c->ctx->consts[in->a];
                x_mov_ri64(a, RAX, u);
                x_movq_xr(a, XMM0 + sp, RAX);
                double d = pv_f64(u);
                int32_t iv = (int32_t)d;
                if (iv >= 1 && (double)iv == d) { const_is_pos_i32[sp] = 1; const_i32_val[sp] = iv; }
                else const_is_pos_i32[sp] = 0;
                xsp++;
                break;
            }
            case OP_GET_LOCAL: {
                if (in->a == p->int_loc) {
                    x_cvtsi2sd64(a, XMM0 + sp, R9);
                } else if (in->a == p->bound_loc) {
                    x_cvtsi2sd64(a, XMM0 + sp, RDI);
                } else {
                    uloop_load_slot(c, XMM0 + sp, uloop_find_num(p, in->a));
                }
                const_is_pos_i32[sp] = 0;
                xsp++;
                break;
            }
            case OP_SET_LOCAL:
            case OP_SET_LOCAL_POP: {
                uloop_store_slot(c, uloop_find_num(p, in->a), XMM0 + sp - 1);
                if (in->op == OP_SET_LOCAL_POP) xsp--;
                break;
            }
            case OP_INC_LOCAL:
                if (in->a == p->int_loc) x_add_ri(a, R9, 1);
                else uloop_add_slot(c, uloop_find_num(p, in->a), XMM14);
                break;
            case OP_DEC_LOCAL:
                uloop_add_slot(c, uloop_find_num(p, in->a), XMM15);
                break;
            case OP_ADD_LOCAL_LOCAL: {
                int sl_a = uloop_find_num(p, in->a);
                if (in->b == p->int_loc) { x_cvtsi2sd64(a, XMM7, R9); uloop_add_slot(c, sl_a, XMM7); }
                else if (in->b == p->bound_loc) { x_cvtsi2sd64(a, XMM7, RDI); uloop_add_slot(c, sl_a, XMM7); }
                else {
                    int sl_b = uloop_find_num(p, in->b);
                    if (sl_b < 6) uloop_add_slot(c, sl_a, XMM8 + sl_b);
                    else { uloop_load_slot(c, XMM6, sl_b); uloop_add_slot(c, sl_a, XMM6); }
                }
                break;
            }
            case OP_SUB_LOCAL_LOCAL: {
                int sl_a = uloop_find_num(p, in->a);
                uloop_load_slot(c, XMM6, sl_a);
                if (in->b == p->int_loc) { x_cvtsi2sd64(a, XMM7, R9); x_subsd(a, XMM6, XMM7); }
                else if (in->b == p->bound_loc) { x_cvtsi2sd64(a, XMM7, RDI); x_subsd(a, XMM6, XMM7); }
                else { uloop_load_slot(c, XMM7, uloop_find_num(p, in->b)); x_subsd(a, XMM6, XMM7); }
                uloop_store_slot(c, sl_a, XMM6);
                break;
            }
            case OP_STEP: {
                int32_t target = pc + in->len + (in->c >= 0 ? in->c : -in->c);
                if (in->b == p->int_loc && in->c > 0) x_add_ri(a, R9, 1);
                else uloop_add_slot(c, uloop_find_num(p, in->b), in->c > 0 ? XMM14 : XMM15);
                pc = target;
                continue;
            }
            case OP_ADD_PROP_POP: {
                int oi = uloop_find_hoist_obj(p, in->a);
                int pi = uloop_find_hoist_prop(p, oi, in->b);
                uloop_add_slot(c, p->hoist_props[pi].slot_idx, XMM0 + sp - 1);
                xsp--;
                break;
            }
            case OP_CALL: {
                const ULoopCallSite *cs = NULL;
                for (int ci = 0; ci < p->ncalls; ci++) {
                    if (p->calls[ci].call_pc == pc) { cs = &p->calls[ci]; break; }
                }
                int32_t arg_base = sp - cs->n_num_args;
                if (cs->kind == 4) {
                    int rx = XMM0 + arg_base;
                    if (cs->ctmpl == 606)      x_sqrtsd(a, rx, rx);
                    else if (cs->ctmpl == 601) x_roundsd(a, rx, rx, 0x09);
                    else if (cs->ctmpl == 602) x_roundsd(a, rx, rx, 0x0A);
                    else if (cs->ctmpl == 604) x_roundsd(a, rx, rx, 0x0B);
                    else if (cs->ctmpl == 600) { x_movq_rx(a, RAX, rx); x_btr64_ri(a, RAX, 63); x_movq_xr(a, rx, RAX); }
                } else {
                    uloop_emit_callee(c, p, cs, arg_base);
                }
                xsp = arg_base + 1;
                const_is_pos_i32[arg_base] = 0;
                break;
            }
            case OP_ADD:
                x_addsd(a, XMM0 + sp - 2, XMM0 + sp - 1);
                const_is_pos_i32[sp - 2] = 0;
                xsp--;
                break;
            case OP_SUB:
                x_subsd(a, XMM0 + sp - 2, XMM0 + sp - 1);
                const_is_pos_i32[sp - 2] = 0;
                xsp--;
                break;
            case OP_MUL:
                x_mulsd(a, XMM0 + sp - 2, XMM0 + sp - 1);
                const_is_pos_i32[sp - 2] = 0;
                xsp--;
                break;
            case OP_DIV:
                x_divsd(a, XMM0 + sp - 2, XMM0 + sp - 1);
                const_is_pos_i32[sp - 2] = 0;
                xsp--;
                break;
            case OP_MOD: {
                int sa = XMM0 + sp - 2, sb = XMM0 + sp - 1;
                if (const_is_pos_i32[sp - 1]) {
                    int32_t D = const_i32_val[sp - 1];
                    x_cvttsd2si64(a, RAX, sa);
                    x_cvtsi2sd64(a, XMM7, RAX);
                    x_ucomisd(a, sa, XMM7);
                    U_BAIL(CC_NE, pc, sp);
                    U_BAIL(CC_P, pc, sp);
                    x_mov_ri64(a, R11, 0x7FFFFFFFULL);
                    x_cmp_rr(a, RAX, R11);
                    U_BAIL(CC_A, pc, sp);
                    if (D == 1) {
                        x_xorpd_xx(a, sa, sa);
                    } else if ((D & (D - 1)) == 0) {
                        x_and_ri(a, RAX, D - 1);
                        x_cvtsi2sd64(a, sa, RAX);
                    } else {
                        /* 4-instruction exact Barrett magic-multiply unsigned mod! */
                        uint64_t M = (uint64_t)((((__uint128_t)1 << 64) + (uint64_t)D - 1) / (uint64_t)D);
                        x_mov_rr(a, R10, RAX);
                        x_mov_ri64(a, RCX, M);
                        x_mul64_r(a, RCX); /* RDX = floor(x / D) */
                        x_imul_rri(a, RDX, RDX, D);
                        x_sub_rr(a, R10, RDX);
                        x_cvtsi2sd64(a, sa, R10);
                    }
                } else {
                    x_cvttsd2si64(a, RAX, sa);
                    x_cvtsi2sd64(a, XMM7, RAX);
                    x_ucomisd(a, sa, XMM7);
                    U_BAIL(CC_NE, pc, sp); U_BAIL(CC_P, pc, sp);
                    x_mov_ri64(a, R11, 0x7FFFFFFFULL);
                    x_cmp_rr(a, RAX, R11);
                    U_BAIL(CC_A, pc, sp);
                    x_cvttsd2si64(a, RCX, sb);
                    x_cvtsi2sd64(a, XMM7, RCX);
                    x_ucomisd(a, sb, XMM7);
                    U_BAIL(CC_NE, pc, sp); U_BAIL(CC_P, pc, sp);
                    x_test_rr(a, RCX, RCX);
                    U_BAIL(CC_LE, pc, sp);
                    x_cmp_rr(a, RCX, R11);
                    U_BAIL(CC_A, pc, sp);
                    x_cdq(a);
                    x_idiv32(a, RCX);
                    x_cvtsi2sd32(a, sa, RDX);
                }
                const_is_pos_i32[sp - 2] = 0;
                xsp--;
                break;
            }
            case OP_NEG:
                x_mov_ri64(a, RAX, 0x8000000000000000ULL);
                x_movq_xr(a, XMM7, RAX);
                x_xorpd_xx(a, XMM0 + sp - 1, XMM7);
                const_is_pos_i32[sp - 1] = 0;
                break;
            case OP_INC:
                x_addsd(a, XMM0 + sp - 1, XMM14);
                const_is_pos_i32[sp - 1] = 0;
                break;
            case OP_DEC:
                x_addsd(a, XMM0 + sp - 1, XMM15);
                const_is_pos_i32[sp - 1] = 0;
                break;
            case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR: case OP_SHR: {
                int sa = XMM0 + sp - 2, sb = XMM0 + sp - 1;
                x_cvttsd2si64(a, RAX, sa);
                x_mov_ri64(a, R11, 0x8000000000000000ULL);
                x_cmp_rr(a, RAX, R11); U_BAIL(CC_E, pc, sp);
                x_cvttsd2si64(a, RCX, sb);
                x_cmp_rr(a, RCX, R11); U_BAIL(CC_E, pc, sp);
                if (in->op == OP_BAND)      { x_and32_rr(a, RAX, RCX); x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_BOR)  { x_or32_rr(a, RAX, RCX);  x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_BXOR) { x_xor32_rr(a, RAX, RCX); x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_SHL)  { x_shl32_cl(a, RAX);      x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_SAR)  { x_sar32_cl(a, RAX);      x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_SHR)  { x_shr32_cl(a, RAX); }
                x_cvtsi2sd64(a, sa, RAX);
                const_is_pos_i32[sp - 2] = 0;
                xsp--;
                break;
            }
            case OP_BNOT: {
                int sa = XMM0 + sp - 1;
                x_cvttsd2si64(a, RAX, sa);
                x_mov_ri64(a, R11, 0x8000000000000000ULL);
                x_cmp_rr(a, RAX, R11); U_BAIL(CC_E, pc, sp);
                x_not32(a, RAX);
                x_movsxd_rr(a, RAX, RAX);
                x_cvtsi2sd64(a, sa, RAX);
                const_is_pos_i32[sp - 1] = 0;
                break;
            }
            case OP_LT_LOCAL_JF:
            case OP_LE_LOCAL_JF:
                if (in->a == p->int_loc && in->b == p->bound_loc) {
                    x_cmp_rr(a, R9, RDI);
                    U_BRANCH(in->op == OP_LT_LOCAL_JF ? CC_GE : CC_G, in->c, sp);
                } else {
                    if (in->a == p->int_loc) x_cvtsi2sd64(a, XMM6, R9);
                    else if (in->a == p->bound_loc) x_cvtsi2sd64(a, XMM6, RDI);
                    else uloop_load_slot(c, XMM6, uloop_find_num(p, in->a));
                    if (in->b == p->int_loc) x_cvtsi2sd64(a, XMM7, R9);
                    else if (in->b == p->bound_loc) x_cvtsi2sd64(a, XMM7, RDI);
                    else uloop_load_slot(c, XMM7, uloop_find_num(p, in->b));
                    x_ucomisd(a, XMM7, XMM6);
                    U_BRANCH(in->op == OP_LT_LOCAL_JF ? CC_BE : CC_B, in->c, sp);
                }
                break;
            case OP_LT_IMM_JF:
                if (in->a == p->int_loc) {
                    x_cmp_ri(a, R9, in->b);
                    U_BRANCH(CC_GE, in->c, sp);
                } else if (in->a == p->bound_loc) {
                    x_cmp_ri(a, RDI, in->b);
                    U_BRANCH(CC_GE, in->c, sp);
                } else {
                    x_mov_ri64(a, RAX, pv_from_f64((double)in->b));
                    x_movq_xr(a, XMM7, RAX);
                    uloop_load_slot(c, XMM6, uloop_find_num(p, in->a));
                    x_ucomisd(a, XMM7, XMM6);
                    U_BRANCH(CC_BE, in->c, sp);
                }
                break;
            case OP_GT_IMM_JF:
                x_mov_ri64(a, RAX, pv_from_f64((double)in->b));
                x_movq_xr(a, XMM7, RAX);
                if (in->a == p->int_loc) x_cvtsi2sd64(a, XMM6, R9);
                else if (in->a == p->bound_loc) x_cvtsi2sd64(a, XMM6, RDI);
                else uloop_load_slot(c, XMM6, uloop_find_num(p, in->a));
                x_ucomisd(a, XMM6, XMM7);
                U_BRANCH(CC_BE, in->c, sp);
                break;
            case OP_LT_LEN_JF:
                if (in->a == p->int_loc) {
                    x_cmp_rr(a, R9, RDI);
                    U_BRANCH(CC_AE, in->c, sp);
                } else {
                    x_cvtsi2sd64(a, XMM7, RDI);
                    uloop_load_slot(c, XMM6, uloop_find_num(p, in->a));
                    x_ucomisd(a, XMM7, XMM6);
                    U_BRANCH(CC_BE, in->c, sp);
                }
                break;
            case OP_GET_LOCAL_PROP:
                if (in->a == p->arr_loc && in->b == c->ctx->a_length) {
                    x_cvtsi2sd64(a, XMM0 + sp, RDI);
                } else {
                    int oi = uloop_find_hoist_obj(p, in->a);
                    int pi = uloop_find_hoist_prop(p, oi, in->b);
                    uloop_load_slot(c, XMM0 + sp, p->hoist_props[pi].slot_idx);
                }
                const_is_pos_i32[sp] = 0;
                xsp++;
                break;
            case OP_GET_LOCAL_ELEM:
                if (in->b == p->int_loc) {
                    x_cmp_rr(a, R9, RDI);
                    U_BAIL(CC_AE, pc, sp);
                    x_mov_rm_sib(a, RAX, RSI, R9, 3, 0);
                } else {
                    uloop_load_slot(c, XMM6, uloop_find_num(p, in->b));
                    x_cvttsd2si64(a, R10, XMM6);
                    x_cvtsi2sd64(a, XMM7, R10);
                    x_ucomisd(a, XMM6, XMM7);
                    U_BAIL(CC_NE, pc, sp); U_BAIL(CC_P, pc, sp);
                    x_cmp_rr(a, R10, RDI);
                    U_BAIL(CC_AE, pc, sp);
                    x_mov_rm_sib(a, RAX, RSI, R10, 3, 0);
                }
                x_cmp_rr(a, RAX, R8); /* < PV_TAG (also rejects PV_HOLE!) */
                U_BAIL(CC_AE, pc, sp);
                x_movq_xr(a, XMM0 + sp, RAX);
                const_is_pos_i32[sp] = 0;
                xsp++;
                break;
            case OP_SET_LOCAL_ELEM_POP: {
                int idx_reg;
                if (in->b == p->int_loc) {
                    x_cmp_rr(a, R9, RDI);
                    U_BAIL(CC_AE, pc, sp);
                    idx_reg = R9;
                } else {
                    uloop_load_slot(c, XMM6, uloop_find_num(p, in->b));
                    x_cvttsd2si64(a, R10, XMM6);
                    x_cvtsi2sd64(a, XMM7, R10);
                    x_ucomisd(a, XMM6, XMM7);
                    U_BAIL(CC_NE, pc, sp); U_BAIL(CC_P, pc, sp);
                    x_cmp_rr(a, R10, RDI);
                    U_BAIL(CC_AE, pc, sp);
                    idx_reg = R10;
                }
                x_mov_rm_sib(a, RAX, RSI, idx_reg, 3, 0);
                x_mov_ri64(a, R11, PV_HOLE);
                x_cmp_rr(a, RAX, R11);
                U_BAIL(CC_E, pc, sp);
                x_box_f64_canon(a, RAX, XMM0 + sp - 1);
                x_mov_mr_sib(a, RSI, idx_reg, 3, 0, RAX);
                xsp--;
                break;
            }
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE: {
                int32_t npc = pc + in->len;
                uint16_t nop = insns[npc].op;
                int is_jf = (nop == OP_JF || nop == OP_JF_KEEP);
                int32_t tgt = (nop == OP_JF_KEEP || nop == OP_JT_KEEP) ? insns[insns[npc].a].a : insns[npc].a;
                int sa = XMM0 + sp - 2, sb = XMM0 + sp - 1;
                xsp -= 2;
                if (in->op == OP_LT)      { x_ucomisd(a, sb, sa); U_BRANCH(is_jf ? CC_BE : CC_A, tgt, sp - 2); }
                else if (in->op == OP_LE) { x_ucomisd(a, sb, sa); U_BRANCH(is_jf ? CC_B : CC_AE, tgt, sp - 2); }
                else if (in->op == OP_GT) { x_ucomisd(a, sa, sb); U_BRANCH(is_jf ? CC_BE : CC_A, tgt, sp - 2); }
                else if (in->op == OP_GE) { x_ucomisd(a, sa, sb); U_BRANCH(is_jf ? CC_B : CC_AE, tgt, sp - 2); }
                else {
                    int eq_want_jump = (in->op == OP_SEQ) ? !is_jf : is_jf;
                    x_ucomisd(a, sa, sb);
                    if (eq_want_jump) {
                        size_t j_nan = x_jcc_rel32(a, CC_P);
                        U_BRANCH(CC_E, tgt, sp - 2);
                        x_patch_rel32(a, j_nan, a->len);
                    } else {
                        U_BRANCH(CC_P, tgt, sp - 2);
                        U_BRANCH(CC_NE, tgt, sp - 2);
                    }
                }
                pc = npc + insns[npc].len;
                continue;
            }
            case OP_JMP:
            case OP_REDUCE: case OP_REDUCE_RESULT: case OP_SCAN: case OP_SCAN_RESULT: {
                int32_t tgt = uloop_backedge_target(c->ctx, in);
                if (tgt >= head && tgt <= tail) ufix[nufix++] = (Fixup){ x_jmp_rel32(a), tgt };
                else stubs[nstubs++] = (ULoopStub){ x_jmp_rel32(a), tgt, sp, 0 };
                break;
            }
        }
        pc += in->len;
    }
    #undef U_BRANCH
    #undef U_BAIL

    /* Patch internal jumps within unboxed loop */
    for (size_t i = 0; i < nufix; i++) {
        x_patch_rel32(a, ufix[i].patch_at, ulpcs[ufix[i].target_pc - head]);
    }

    /* Emit exit & bailout spill stubs */
    size_t *bpatches = (size_t *)malloc((nstubs + 1) * sizeof(size_t));
    int32_t *bpcs = (int32_t *)malloc((nstubs + 1) * sizeof(int32_t));
    size_t nb = 0;
    for (size_t i = 0; i < nstubs; i++) {
        x_patch_rel32(a, stubs[i].patch_at, a->len);
        uloop_emit_spill(c, p, stubs[i].spill_sp);
        if (stubs[i].is_bail) {
            bpatches[nb] = x_jmp_rel32(a);
            bpcs[nb] = stubs[i].target_pc;
            nb++;
        } else {
            c_add_fixup(c, x_jmp_rel32(a), stubs[i].target_pc);
        }
    }

    *out_bail_patches = bpatches;
    *out_bail_pcs = bpcs;
    *out_nbails = nb;
    for (size_t i = 0; i < npf; i++) out_prefail[i] = prefails[i];
    *out_nprefail = npf;

    free(ulpcs); free(ufix); free(stubs);
    return 1;
}

/* -------------------------------------------------------------------------
 * Unboxed Object-Array Inner-Loop Compiler (records, predicate, choose, mixed, poly-prop)
 * Handles read-only dense OC_ARRAYs of OC_PLAIN objects with:
 * - Hoisted arr ptr/len (RSI/RDI), integer counter R9, unboxed numeric locals XMM8..13
 * - 1-entry validated-object cache (skips OC_PLAIN/seed/contig checks on back-to-back props!)
 * - 4-way inline JitPropIC with cold no-yield C miss helper jit_h_oloop_prop_miss
 * - Fused a[i % a.length] and a[i & mask] GPR indexing
 * - Loop-hoisted monomorphic read-only inlined callees returning UK_NUM or UK_VAL (obj/bool)
 * - Fast interned-string === comparison with 0 C calls
 * - 100% sound start-of-iteration bailout to boxed loop head!
 * ------------------------------------------------------------------------- */
static void oloop_ic_record(JitPropIC *ic, int32_t count, int32_t off) {
    if (!ic) return;
    int32_t bytes = off * (int32_t)sizeof(GsProp);
    if (ic->single_obj < 0) { ic->single_obj = count; ic->single_prop = bytes; }
    else if (ic->single_obj != count || ic->single_prop != bytes) { ic->single_obj = 0; }
    if (count >= 1 && count <= 8 && off >= 0 && off < 127) {
        ic->off_by_cnt[count - 1] = (int8_t)off;
    }
    for (int i = 0; i < 4; i++) if (ic->off[i] == off) return;
    int slot = ic->off_next & 3;
    for (int i = 0; i < 4; i++) if (ic->off[i] < 0) { slot = i; break; }
    ic->off[slot] = off;
    ic->off_next = (slot + 1) & 3;
}

static uint64_t jit_h_oloop_prop_miss(JitCtx *ctx, JitPropIC *ic, uint64_t obj_pv, int32_t key) {
    if (obj_pv < PV_TAG || pv_k(obj_pv) != VK_OBJ) return PV_HOLE;
    int32_t oid = pv_r(obj_pv);
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_PLAIN || o->seed_idx >= 0 || o->first < 0 || o->last - o->first + 1 != o->count) return PV_HOLE;
    const GsProp *props = ctx->props;
    for (int32_t p = o->first; p <= o->last; p++) {
        if (props[p].key == key) {
            if ((props[p].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return PV_HOLE;
            oloop_ic_record(ic, o->count, p - o->first);
            return props[p].v;
        }
    }
    return PV_HOLE;
}

static GsProp *jit_h_oloop_prop_rmw_miss(JitCtx *ctx, JitPropIC *ic, uint64_t obj_pv, int32_t key) {
    if (obj_pv < PV_TAG || pv_k(obj_pv) != VK_OBJ) return NULL;
    int32_t oid = pv_r(obj_pv);
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_PLAIN || o->seed_idx >= 0 || o->first < 0 || o->last - o->first + 1 != o->count) return NULL;
    GsProp *props = ctx->props;
    for (int32_t p = o->first; p <= o->last; p++) {
        if (props[p].key == key) {
            if ((props[p].flags & (PF_WRITE | PF_ACCESSOR | PF_DELETED)) != PF_WRITE) return NULL;
            oloop_ic_record(ic, o->count, p - o->first);
            return &props[p];
        }
    }
    return NULL;
}

static int64_t jit_h_oloop_prop_set_miss(JitCtx *ctx, JitPropIC *ic, uint64_t obj_pv, int32_t key, uint64_t val_pv) {
    if (obj_pv < PV_TAG || pv_k(obj_pv) != VK_OBJ) return 0;
    int32_t oid = pv_r(obj_pv);
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_PLAIN || o->seed_idx >= 0 || o->first < 0 || o->last - o->first + 1 != o->count) return 0;
    GsProp *props = ctx->props;
    for (int32_t p = o->first; p <= o->last; p++) {
        if (props[p].key == key) {
            if ((props[p].flags & (PF_WRITE | PF_ACCESSOR | PF_DELETED)) != PF_WRITE) return 0;
            oloop_ic_record(ic, o->count, p - o->first);
            props[p].v = val_pv;
            return 1;
        }
    }
    return 0;
}

static GsProp *jit_h_oloop_hoist_ptr(JitCtx *ctx, JitPropIC *ic, uint64_t obj_pv, int32_t key, int32_t need_write) {
    if (obj_pv < PV_TAG || pv_k(obj_pv) != VK_OBJ) return NULL;
    int32_t oid = pv_r(obj_pv);
    const GsObj *o = &ctx->objs[oid];
    if (o->cls != OC_PLAIN || o->seed_idx >= 0 || o->first < 0 || o->last - o->first + 1 != o->count) return NULL;
    GsProp *props = ctx->props;
    for (int32_t p = o->first; p <= o->last; p++) {
        if (props[p].key == key) {
            uint8_t fl = props[p].flags;
            if ((fl & (PF_ACCESSOR | PF_DELETED)) != 0) return NULL;
            if (need_write && (fl & PF_WRITE) == 0) return NULL;
            if (props[p].v >= PV_TAG) return NULL;
            oloop_ic_record(ic, o->count, p - o->first);
            return &props[p];
        }
    }
    return NULL;
}

static int oloop_find_val_loc(const UnboxedLoopPlan *p, int32_t loc) {
    for (int i = 0; i < p->nval; i++) if (p->val_locs[i] == loc) return i;
    return -1;
}

/* Decide whether an OP_GET_PROP/OP_GET_LOCAL_PROP result is consumed as UK_VAL (1) or UK_NUM (0) */
static int oloop_prop_wants_val(const DecInsn *insns, int32_t clen, int32_t next_pc, const uint8_t *val_loc_flags) {
    if (next_pc >= clen || !insns[next_pc].reachable) return 0;
    const DecInsn *ni = &insns[next_pc];
    switch (ni->op) {
        case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP: case OP_JNN_KEEP:
        case OP_GET_PROP: case OP_GET_PROP_KEEP:
            return 1;
        case OP_STR: {
            int32_t n2 = next_pc + ni->len;
            if (n2 < clen && (insns[n2].op == OP_SEQ || insns[n2].op == OP_SNE)) return 1;
            return 0;
        }
        case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
            return (val_loc_flags && ni->a >= 0 && ni->a < 256 && val_loc_flags[ni->a]) ? 1 : 0;
        default:
            return 0;
    }
}

/* Analyze read-only callee for object-array unboxed inlining (allowed, cheaper, cap, etc.) */
static int oloop_analyze_callee(JitCtx *ctx, int64_t ctmpl, int argc, const uint8_t arg_is_val[3], uint8_t *out_ret_val) {
    InlineCalleeInfo ci;
    if (!jit_can_inline_callee(ctx, ctmpl, &ci)) return 0;
    const GsTmpl *ct = &ctx->tmpls[ctmpl];
    int32_t ps = ct->param_start, np = ct->nparams;
    if (np != argc || np > 3 || ci.reads_outer_env || ci.uses_this_slot) { free(ci.insns); return 0; }

    /* Param kinds: -1=unused, 0=UK_NUM, 1=UK_VAL */
    int8_t pkind[16];
    for (int i = 0; i < 16; i++) pkind[i] = -1;
    for (int k = 0; k < np && ps >= 0 && ps + k < 16; k++) pkind[ps + k] = (int8_t)arg_is_val[k];

    /* Simple forward type simulation over callee [0..ci.clen) */
    uint8_t stk[256][16];
    uint8_t seen[256];
    if (ci.clen > 256) { free(ci.insns); return 0; }
    memset(seen, 0, (size_t)ci.clen);
    memset(stk, 0, (size_t)ci.clen * 16);
    int32_t q[256]; int qh = 0, qt = 0;
    seen[0] = 1; q[qt++] = 0;
    int ret_kind = -1; /* -1=unseen, 0=UK_NUM, 1=UK_VAL */

    #define C_PROP(tgt_, arr_, n_) do { \
        int32_t _t = (tgt_); \
        if (_t < 0 || _t >= ci.clen) { free(ci.insns); return 0; } \
        if (!seen[_t]) { seen[_t] = 1; memcpy(stk[_t], (arr_), (size_t)(n_)); q[qt++] = _t; } \
        else { for (int _k = 0; _k < (n_); _k++) if (stk[_t][_k] != (arr_)[_k]) { free(ci.insns); return 0; } } \
    } while (0)

    while (qh < qt) {
        int32_t pc = q[qh++];
        DecInsn *in = &ci.insns[pc];
        if (!in->reachable) continue;
        int32_t sp = in->vsp;
        if (sp >= 12) { free(ci.insns); return 0; }
        uint8_t cur[16];
        memcpy(cur, stk[pc], (size_t)sp);
        int32_t next = pc + in->len;
        switch (in->op) {
            case OP_NOP: case OP_PLUS: case OP_TO_NUMERIC:
                if (in->op != OP_NOP && (sp < 1 || cur[sp - 1] != 0)) { free(ci.insns); return 0; }
                C_PROP(next, cur, sp); break;
            case OP_POP: C_PROP(next, cur, sp - 1); break;
            case OP_DUP: cur[sp] = cur[sp - 1]; C_PROP(next, cur, sp + 1); break;
            case OP_CONST:
                if (ctx->consts[in->a] >= PV_TAG) { free(ci.insns); return 0; }
                cur[sp] = 0; C_PROP(next, cur, sp + 1); break;
            case OP_TRUE: case OP_FALSE: case OP_NULL: case OP_UNDEF:
                cur[sp] = 1; C_PROP(next, cur, sp + 1); break;
            case OP_STR:
                if (ctx->strs[in->a].atom < 0) { free(ci.insns); return 0; }
                cur[sp] = 1; C_PROP(next, cur, sp + 1); break;
            case OP_GET_LOCAL:
                if (in->a < 0 || in->a >= 16 || pkind[in->a] < 0) { free(ci.insns); return 0; }
                cur[sp] = (uint8_t)pkind[in->a]; C_PROP(next, cur, sp + 1); break;
            case OP_GET_LOCAL_PROP:
                if (in->a < 0 || in->a >= 16 || pkind[in->a] != 1) { free(ci.insns); return 0; }
                cur[sp] = (uint8_t)oloop_prop_wants_val(ci.insns, ci.clen, next, NULL);
                C_PROP(next, cur, sp + 1); break;
            case OP_GET_PROP:
                if (sp < 1 || cur[sp - 1] != 1) { free(ci.insns); return 0; }
                cur[sp - 1] = (uint8_t)oloop_prop_wants_val(ci.insns, ci.clen, next, NULL);
                C_PROP(next, cur, sp); break;
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV:
                if (sp < 2 || cur[sp - 2] != 0 || cur[sp - 1] != 0) { free(ci.insns); return 0; }
                cur[sp - 2] = 0; C_PROP(next, cur, sp - 1); break;
            case OP_NEG: case OP_INC: case OP_DEC:
                if (sp < 1 || cur[sp - 1] != 0) { free(ci.insns); return 0; }
                C_PROP(next, cur, sp); break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE:
                if (sp < 2 || cur[sp - 2] != 0 || cur[sp - 1] != 0) { free(ci.insns); return 0; }
                if (next < ci.clen && !ci.insns[next].is_target && (ci.insns[next].op == OP_JF || ci.insns[next].op == OP_JT)) {
                    C_PROP(next + ci.insns[next].len, cur, sp - 2);
                    C_PROP(ci.insns[next].a, cur, sp - 2);
                } else {
                    cur[sp - 2] = 1; /* boolean PV_TRUE/PV_FALSE (UK_VAL) */
                    C_PROP(next, cur, sp - 1);
                }
                break;
            case OP_SEQ: case OP_SNE:
                if (sp < 2 || cur[sp - 2] != cur[sp - 1]) { free(ci.insns); return 0; }
                if (next < ci.clen && !ci.insns[next].is_target && (ci.insns[next].op == OP_JF || ci.insns[next].op == OP_JT)) {
                    C_PROP(next + ci.insns[next].len, cur, sp - 2);
                    C_PROP(ci.insns[next].a, cur, sp - 2);
                } else {
                    cur[sp - 2] = 1;
                    C_PROP(next, cur, sp - 1);
                }
                break;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                if (in->a < 0 || in->a >= 16 || pkind[in->a] != 0 || in->b < 0 || in->b >= 16 || pkind[in->b] != 0) { free(ci.insns); return 0; }
                C_PROP(next, cur, sp); C_PROP(in->c, cur, sp); break;
            case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                if (in->a < 0 || in->a >= 16 || pkind[in->a] != 0) { free(ci.insns); return 0; }
                C_PROP(next, cur, sp); C_PROP(in->c, cur, sp); break;
            case OP_JMP: C_PROP(in->a, cur, sp); break;
            case OP_JF: case OP_JT:
                if (sp < 1 || cur[sp - 1] != 1) { free(ci.insns); return 0; }
                C_PROP(next, cur, sp - 1); C_PROP(in->a, cur, sp - 1); break;
            case OP_JF_KEEP: case OP_JT_KEEP:
                if (sp < 1 || cur[sp - 1] != 1) { free(ci.insns); return 0; }
                C_PROP(next, cur, sp - 1); C_PROP(in->a, cur, sp); break;
            case OP_RETURN:
                if (sp != 1) { free(ci.insns); return 0; }
                if (ret_kind < 0) ret_kind = cur[0];
                else if (ret_kind != cur[0]) { free(ci.insns); return 0; }
                break;
            default:
                free(ci.insns); return 0;
        }
    }
    #undef C_PROP
    free(ci.insns);
    if (ret_kind < 0) return 0;
    if (out_ret_val) *out_ret_val = (uint8_t)ret_kind;
    return 1;
}

static int oloop_has_skipped_call(const uint8_t *cur, int32_t sp) {
    for (int32_t k = 0; k < sp; k++) if (cur[k] >= 3) return 1;
    return 0;
}

static int analyze_obj_array_loop(Comp *c, int32_t head, int32_t tail, UnboxedLoopPlan *plan) {
    if (!c->flat_locals || c->has_try || head < 0 || tail <= head || tail >= c->clen) return 0;
    int32_t span = tail - head + 1;
    if (span > 256) return 0;
    DecInsn *insns = c->insns;
    if (!insns[head].reachable || insns[head].vsp != 0) return 0;
    if (!insns[tail].reachable || uloop_backedge_target(c->ctx, &insns[tail]) != head || insns[tail].vsp != 0) return 0;

    /* Verify single-entry innermost loop */
    for (int32_t pc = 0; pc < c->clen; ) {
        DecInsn *in = &insns[pc];
        int in_len = in->len ? in->len : 1;
        if (in->reachable) {
            int inside = (pc >= head && pc <= tail);
            int32_t tgt = -1;
            switch (in->op) {
                case OP_JMP: case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP:
                case OP_JNN_KEEP: case OP_ITER_STEP: case OP_FOR_IN_NEXT:
                case OP_TRY_PUSH: case OP_CATCH_PUSH: case OP_SCAN: case OP_SCAN_RESULT:
                    tgt = in->a; break;
                case OP_REDUCE: case OP_REDUCE_RESULT:
                    tgt = (int32_t)c->ctx->reductions[in->a].top; break;
                case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_LEN_JF:
                case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                    tgt = in->c; break;
                case OP_JNULLISH: tgt = in->b; break;
                case OP_STEP: tgt = pc + in_len + (in->c >= 0 ? in->c : -in->c); break;
                default: break;
            }
            if (tgt >= 0) {
                if (!inside && tgt > head && tgt <= tail) return 0;
                if (inside && pc < tail && tgt <= pc) return 0;
            }
        }
        pc += in_len;
    }

    memset(plan, 0, sizeof(*plan));
    plan->head = head; plan->tail = tail;
    plan->is_obj_array_loop = 1;
    plan->arr_loc = -1; plan->int_loc = -1; plan->bound_loc = -1;

    /* Pass 1: discover arr_loc, val_locs, written_locs, int_loc, bound_loc */
    uint8_t arr_use[256], val_use[256], num_use[256], written_locs[256], int_only[256], int_bad[256];
    memset(arr_use, 0, sizeof(arr_use));
    memset(val_use, 0, sizeof(val_use));
    memset(num_use, 0, sizeof(num_use));
    memset(written_locs, 0, sizeof(written_locs));
    memset(int_only, 0, sizeof(int_only));
    memset(int_bad, 0, sizeof(int_bad));
    int32_t cand_bound_a = -1, cand_bound_b = -1;
    int saw_prop_or_elem = 0;

    for (int32_t pc = head; pc <= tail; ) {
        DecInsn *in = &insns[pc];
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        int32_t next = pc + in->len;
        switch (in->op) {
            case OP_GET_LOCAL_ELEM:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                arr_use[in->a] = 1; num_use[in->b] = 1; saw_prop_or_elem = 1;
                if (next <= tail && !insns[next].is_target &&
                    (insns[next].op == OP_SET_LOCAL || insns[next].op == OP_SET_LOCAL_POP) &&
                    insns[next].a >= 0 && insns[next].a < 256) {
                    val_use[insns[next].a] = 1;
                }
                break;
            case OP_LT_LEN_JF:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                num_use[in->a] = 1; int_only[in->a] = 1; arr_use[in->b] = 1;
                break;
            case OP_GET_LOCAL_PROP:
                if (in->a < 0 || in->a >= 256) return 0;
                if (in->b == c->ctx->a_length) arr_use[in->a] = 1;
                else { val_use[in->a] = 1; saw_prop_or_elem = 1; }
                break;
            case OP_GET_PROP:
            case OP_SET_PROP_POP:
                saw_prop_or_elem = 1;
                break;
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                if (in->a < 0 || in->a >= 256) return 0;
                written_locs[in->a] = 1; int_bad[in->a] = 1;
                break;
            case OP_INC_LOCAL:
                if (in->a < 0 || in->a >= 256) return 0;
                written_locs[in->a] = 1; num_use[in->a] = 1; int_only[in->a] = 1;
                break;
            case OP_DEC_LOCAL:
                if (in->a < 0 || in->a >= 256) return 0;
                written_locs[in->a] = 1; num_use[in->a] = 1; int_bad[in->a] = 1;
                break;
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                written_locs[in->a] = 1; num_use[in->a] = 1; num_use[in->b] = 1; int_bad[in->a] = 1;
                break;
            case OP_STEP:
                if (in->a != 0 || in->b < 0 || in->b >= 256) return 0;
                written_locs[in->b] = 1; num_use[in->b] = 1;
                if (in->c > 0) int_only[in->b] = 1; else int_bad[in->b] = 1;
                pc = pc + in->len + (in->c >= 0 ? in->c : -in->c);
                continue;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                if (in->a < 0 || in->a >= 256 || in->b < 0 || in->b >= 256) return 0;
                num_use[in->a] = 1; num_use[in->b] = 1;
                if (in->op == OP_LT_LOCAL_JF && cand_bound_a < 0) { cand_bound_a = in->a; cand_bound_b = in->b; }
                break;
            case OP_LT_IMM_JF:
                if (in->a < 0 || in->a >= 256) return 0;
                num_use[in->a] = 1; if (in->b >= 0) int_only[in->a] = 1; else int_bad[in->a] = 1;
                break;
            case OP_GT_IMM_JF:
                if (in->a < 0 || in->a >= 256) return 0;
                num_use[in->a] = 1; int_bad[in->a] = 1;
                break;
            case OP_GET_ELEM:
                saw_prop_or_elem = 1;
                break;
            default: break;
        }
        pc += in->len;
    }
    if (!saw_prop_or_elem) return 0;

    for (int i = 0; i < 256; i++) {
        if (arr_use[i]) {
            if (plan->arr_loc >= 0 || written_locs[i] || val_use[i] || num_use[i]) return 0;
            plan->arr_loc = i;
        }
    }
    if (plan->arr_loc < 0) {
        for (int32_t pc = head; pc <= tail; ) {
            DecInsn *in = &insns[pc];
            if (in->reachable && in->op == OP_GET_LOCAL && in->a >= 0 && in->a < 256 &&
                !written_locs[in->a] && !val_use[in->a] && !num_use[in->a]) {
                int32_t arr_sp = in->vsp;
                for (int32_t q = pc + in->len; q <= tail; ) {
                    DecInsn *qi = &insns[q];
                    if (!qi->reachable || qi->is_target) break;
                    if (qi->op == OP_GET_ELEM && qi->vsp == arr_sp + 2) {
                        plan->arr_loc = in->a; arr_use[in->a] = 1; break;
                    }
                    if (qi->vsp <= arr_sp) break;
                    q += qi->len;
                }
                if (plan->arr_loc >= 0) break;
            }
            pc += (in->len ? in->len : 1);
        }
    }
    if (plan->arr_loc < 0) return 0;

    for (int i = 0; i < 256; i++) {
        if (val_use[i]) {
            if (num_use[i] || plan->nval >= 4) return 0;
            plan->oloop_val_written[plan->nval] = written_locs[i];
            plan->val_locs[plan->nval++] = i;
        }
    }
    for (int i = 0; i < 256; i++) {
        if (num_use[i] && int_only[i] && !int_bad[i] && plan->int_loc < 0) plan->int_loc = i;
    }
    if (plan->int_loc >= 0 && cand_bound_a == plan->int_loc && cand_bound_b >= 0 &&
        cand_bound_b != plan->int_loc && !written_locs[cand_bound_b] && !val_use[cand_bound_b] && cand_bound_b != plan->arr_loc) {
        plan->bound_loc = cand_bound_b;
    }

    /* Pass 2: Full typed dataflow + call matching (global JS callees + Math.* intrinsics) + OP_SET_PROP_POP.
     * stk kinds: 0=UK_NUM, 1=UK_VAL, 2=UK_ARR, 3=UK_CALL_FN, 4=UK_CALL_THIS */
    uint8_t stk[256][16];
    int32_t def_pc[256][16];
    uint8_t seen[256];
    uint8_t mutated_at[256];
    memset(seen, 0, (size_t)span);
    memset(mutated_at, 0, (size_t)span);
    int32_t q[256]; int qh = 0, qt = 0;
    seen[0] = 1; q[qt++] = head;

    #define O_PROP(tgt_, arr_, darr_, n_, mut_) do { \
        int32_t _t = (tgt_); \
        if (_t >= head && _t <= tail) { \
            int32_t _ti = _t - head; \
            if (!seen[_ti]) { \
                seen[_ti] = 1; memcpy(stk[_ti], (arr_), (size_t)(n_)); \
                memcpy(def_pc[_ti], (darr_), (size_t)(n_) * sizeof(int32_t)); \
                mutated_at[_ti] = (mut_); q[qt++] = _t; \
            } else { \
                for (int _k = 0; _k < (n_); _k++) if (stk[_ti][_k] != (arr_)[_k]) return 0; \
                if ((mut_) && !mutated_at[_ti] && _t != head) { mutated_at[_ti] = 1; q[qt++] = _t; } \
            } \
        } \
    } while (0)

    while (qh < qt) {
        int32_t pc = q[qh++];
        int32_t pi = pc - head;
        DecInsn *in = &insns[pc];
        if (!in->reachable) continue;
        int32_t sp = in->vsp;
        if (sp >= 14) return 0;
        uint8_t cur[16]; int32_t dcur[16];
        memcpy(cur, stk[pi], (size_t)sp);
        memcpy(dcur, def_pc[pi], (size_t)sp * sizeof(int32_t));
        uint8_t mut = mutated_at[pi];
        int32_t next = pc + in->len;
        int in_call_arg = oloop_has_skipped_call(cur, sp);

        switch (in->op) {
            case OP_NOP: O_PROP(next, cur, dcur, sp, mut); break;
            case OP_POP: O_PROP(next, cur, dcur, sp - 1, mut); break;
            case OP_DUP: cur[sp] = cur[sp - 1]; dcur[sp] = pc; O_PROP(next, cur, dcur, sp + 1, mut); break;
            case OP_CONST:
                if (c->ctx->consts[in->a] >= PV_TAG) return 0;
                cur[sp] = 0; dcur[sp] = pc; O_PROP(next, cur, dcur, sp + 1, mut); break;
            case OP_STR:
                if (c->ctx->strs[in->a].atom < 0) return 0;
                cur[sp] = 1; dcur[sp] = pc; O_PROP(next, cur, dcur, sp + 1, mut); break;
            case OP_TRUE: case OP_FALSE: case OP_NULL: case OP_UNDEF:
                cur[sp] = 1; dcur[sp] = pc; O_PROP(next, cur, dcur, sp + 1, mut); break;
            case OP_GET_LOCAL:
                if (in->a < 0 || in->a >= 256) return 0;
                if (in->a == plan->arr_loc) cur[sp] = 2;
                else if (val_use[in->a]) cur[sp] = 1;
                else { num_use[in->a] = 1; cur[sp] = 0; }
                dcur[sp] = pc;
                O_PROP(next, cur, dcur, sp + 1, mut); break;
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP: {
                if (in->a < 0 || in->a >= 256 || in->a == plan->arr_loc) return 0;
                int nsp = (in->op == OP_SET_LOCAL_POP) ? sp - 1 : sp;
                if (val_use[in->a]) {
                    if (cur[sp - 1] != 1) return 0;
                } else {
                    if (cur[sp - 1] != 0) return 0;
                    num_use[in->a] = 1;
                    mut = 1;
                }
                O_PROP(next, cur, dcur, nsp, mut); break;
            }
            case OP_INC_LOCAL: case OP_DEC_LOCAL:
                mut = 1; O_PROP(next, cur, dcur, sp, mut); break;
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
                mut = 1; O_PROP(next, cur, dcur, sp, mut); break;
            case OP_STEP: {
                int32_t target = next + (in->c >= 0 ? in->c : -in->c);
                mut = 1;
                O_PROP(target, cur, dcur, sp, mut); break;
            }
            case OP_GET_LOCAL_ELEM:
                if ((in_call_arg && mut) || in->a != plan->arr_loc) return 0;
                cur[sp] = 1; dcur[sp] = pc;
                O_PROP(next, cur, dcur, sp + 1, mut); break;
            case OP_GET_ELEM:
                if ((in_call_arg && mut) || sp < 2 || cur[sp - 2] != 2 || cur[sp - 1] != 0) return 0;
                cur[sp - 2] = 1; dcur[sp - 2] = pc;
                O_PROP(next, cur, dcur, sp - 1, mut); break;
            case OP_GET_LOCAL_PROP:
                if (in->a == plan->arr_loc && in->b == c->ctx->a_length) {
                    cur[sp] = 0; dcur[sp] = pc;
                    O_PROP(next, cur, dcur, sp + 1, mut);
                } else if (val_use[in->a]) {
                    if (in_call_arg && mut) return 0;
                    cur[sp] = (uint8_t)oloop_prop_wants_val(insns, c->clen, next, val_use);
                    dcur[sp] = pc;
                    O_PROP(next, cur, dcur, sp + 1, mut);
                } else return 0;
                break;
            case OP_GET_PROP:
                if ((in_call_arg && mut) || sp < 1 || cur[sp - 1] != 1) return 0;
                cur[sp - 1] = (uint8_t)oloop_prop_wants_val(insns, c->clen, next, val_use);
                dcur[sp - 1] = pc;
                O_PROP(next, cur, dcur, sp, mut); break;
            case OP_SET_PROP_POP:
                if (in_call_arg || sp < 2 || cur[sp - 2] != 1 || cur[sp - 1] != 0) return 0;
                mut = 1;
                O_PROP(next, cur, dcur, sp - 2, mut); break;
            case OP_GET_GLOBAL:
                if (next > tail || insns[next].is_target || insns[next].op != OP_GET_METHOD) return 0;
                cur[sp] = 3; dcur[sp] = pc;
                O_PROP(next, cur, dcur, sp + 1, mut); break;
            case OP_GET_METHOD:
                if (sp < 1 || cur[sp - 1] != 3 || dcur[sp - 1] < head || insns[dcur[sp - 1]].op != OP_GET_GLOBAL) return 0;
                cur[sp] = 4; dcur[sp] = dcur[sp - 1]; /* gpc in dcur[sp] */
                cur[sp - 1] = 3; dcur[sp - 1] = pc;   /* mpc in dcur[sp - 1] */
                O_PROP(next, cur, dcur, sp + 1, mut); break;
            case OP_GET_GLOBAL_CALL:
                if (mut) return 0;
                cur[sp] = 3; dcur[sp] = pc;
                cur[sp + 1] = 4; dcur[sp + 1] = pc;
                O_PROP(next, cur, dcur, sp + 2, mut); break;
            case OP_CALL: {
                int32_t argc = in->a;
                int32_t fn_sp = sp - argc - 2;
                if (argc > 3 || fn_sp < 0 || cur[fn_sp] != 3 || cur[fn_sp + 1] != 4) return 0;
                int32_t spc = dcur[fn_sp];
                if (spc < head || spc >= pc) return 0;
                if (insns[spc].op == OP_GET_METHOD) {
                    /* Math.sqrt / abs / floor / ceil / trunc (kind == 4) */
                    int32_t gpc = dcur[fn_sp + 1];
                    if (argc != 1 || cur[fn_sp + 2] != 0 || gpc < head || gpc >= spc ||
                        insns[gpc].op != OP_GET_GLOBAL ||
                        (c->ctx->world & 255) != 0 || c->ctx->global_obj < 0) return 0;
                    int32_t math_atom = insns[gpc].a, m_key = insns[spc].a;
                    int32_t gp = jit_own_prop_fast(c->ctx, (int32_t)c->ctx->global_obj, math_atom);
                    if (gp < 0 || (c->ctx->props[gp].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
                    uint64_t mv = c->ctx->props[gp].v;
                    if (mv < PV_TAG || pv_k(mv) != VK_OBJ) return 0;
                    int32_t mid = pv_r(mv);
                    if (c->ctx->objs[mid].cls != OC_PLAIN || c->ctx->objs[mid].seed_idx >= 0) return 0;
                    int32_t mp = jit_own_prop_fast(c->ctx, mid, m_key);
                    if (mp < 0 || (c->ctx->props[mp].flags & (PF_ACCESSOR | PF_DELETED)) != 0) return 0;
                    uint64_t fv = c->ctx->props[mp].v;
                    if (fv < PV_TAG || pv_k(fv) != VK_OBJ) return 0;
                    const GsObj *fo = &c->ctx->objs[pv_r(fv)];
                    if (fo->cls != OC_NATIVE) return 0;
                    int64_t nid = fo->a;
                    if (nid != 600 && nid != 601 && nid != 602 && nid != 604 && nid != 606) return 0;
                    int ci_idx = -1;
                    for (int k = 0; k < plan->ncalls; k++) if (plan->calls[k].call_pc == pc) { ci_idx = k; break; }
                    if (ci_idx < 0) {
                        if (plan->ncalls >= ULOOP_MAX_CALLS) return 0;
                        ci_idx = plan->ncalls++;
                        ULoopCallSite *cs = &plan->calls[ci_idx];
                        memset(cs, 0, sizeof(*cs));
                        cs->call_pc = pc; cs->setup_pc = gpc; cs->skip_end_pc = spc + insns[spc].len;
                        cs->kind = 4; cs->argc = 1; cs->name_or_key = math_atom; cs->recv_loc = m_key;
                        cs->ctmpl = nid; cs->env_slot_idx = -1; cs->this_obj_idx = -1;
                        plan->oloop_call_ret_val[ci_idx] = 0;
                    }
                    cur[fn_sp] = 0; dcur[fn_sp] = pc;
                    O_PROP(next, cur, dcur, fn_sp + 1, mut); break;
                }
                if (mut || insns[spc].op != OP_GET_GLOBAL_CALL) return 0;
                int64_t ctmpl = uloop_resolve_call_tmpl(c, pc, 1, insns[spc].a);
                if (ctmpl < 0) return 0;
                uint8_t aiv[3] = {0, 0, 0};
                for (int k = 0; k < argc; k++) {
                    uint8_t ak = cur[fn_sp + 2 + k];
                    if (ak != 0 && ak != 1) return 0;
                    aiv[k] = ak;
                }
                uint8_t ret_val = 0;
                if (!oloop_analyze_callee(c->ctx, ctmpl, argc, aiv, &ret_val)) return 0;
                int ci_idx = -1;
                for (int k = 0; k < plan->ncalls; k++) if (plan->calls[k].call_pc == pc) { ci_idx = k; break; }
                if (ci_idx < 0) {
                    if (plan->ncalls >= ULOOP_MAX_CALLS) return 0;
                    ci_idx = plan->ncalls++;
                    ULoopCallSite *cs = &plan->calls[ci_idx];
                    memset(cs, 0, sizeof(*cs));
                    cs->call_pc = pc; cs->setup_pc = spc; cs->skip_end_pc = spc + insns[spc].len;
                    cs->kind = 1; cs->argc = (int8_t)argc; cs->name_or_key = insns[spc].a;
                    cs->recv_loc = -1; cs->ctmpl = ctmpl; cs->env_slot_idx = -1; cs->this_obj_idx = -1;
                    plan->oloop_call_ret_val[ci_idx] = ret_val;
                    for (int k = 0; k < 3; k++) plan->oloop_arg_is_val[ci_idx][k] = aiv[k];
                }
                cur[fn_sp] = ret_val; dcur[fn_sp] = pc;
                O_PROP(next, cur, dcur, fn_sp + 1, mut); break;
            }
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV:
                if (sp < 2 || cur[sp - 2] != 0 || cur[sp - 1] != 0) return 0;
                cur[sp - 2] = 0; dcur[sp - 2] = pc;
                O_PROP(next, cur, dcur, sp - 1, mut); break;
            case OP_MOD: case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR: case OP_SHR:
                if ((in_call_arg && mut) || sp < 2 || cur[sp - 2] != 0 || cur[sp - 1] != 0) return 0;
                cur[sp - 2] = 0; dcur[sp - 2] = pc;
                O_PROP(next, cur, dcur, sp - 1, mut); break;
            case OP_NEG: case OP_INC: case OP_DEC: case OP_PLUS: case OP_TO_NUMERIC:
                if (sp < 1 || cur[sp - 1] != 0) return 0;
                O_PROP(next, cur, dcur, sp, mut); break;
            case OP_LT_LEN_JF:
                if (in->b != plan->arr_loc) return 0;
                O_PROP(next, cur, dcur, sp, mut); O_PROP(in->c, cur, dcur, sp, mut); break;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                O_PROP(next, cur, dcur, sp, mut); O_PROP(in->c, cur, dcur, sp, mut); break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE:
                if (sp < 2 || cur[sp - 2] != 0 || cur[sp - 1] != 0) return 0;
                if (next <= tail && !insns[next].is_target && (insns[next].op == OP_JF || insns[next].op == OP_JT)) {
                    O_PROP(next + insns[next].len, cur, dcur, sp - 2, mut);
                    O_PROP(insns[next].a, cur, dcur, sp - 2, mut);
                } else {
                    cur[sp - 2] = 1; dcur[sp - 2] = pc;
                    O_PROP(next, cur, dcur, sp - 1, mut);
                }
                break;
            case OP_SEQ: case OP_SNE:
                if (sp < 2 || cur[sp - 2] != cur[sp - 1]) return 0;
                if (cur[sp - 1] == 1 && in_call_arg && mut) return 0;
                if (next <= tail && !insns[next].is_target && (insns[next].op == OP_JF || insns[next].op == OP_JT)) {
                    O_PROP(next + insns[next].len, cur, dcur, sp - 2, mut);
                    O_PROP(insns[next].a, cur, dcur, sp - 2, mut);
                } else {
                    cur[sp - 2] = 1; dcur[sp - 2] = pc;
                    O_PROP(next, cur, dcur, sp - 1, mut);
                }
                break;
            case OP_JF: case OP_JT:
                if ((in_call_arg && mut) || sp < 1 || cur[sp - 1] != 1) return 0;
                O_PROP(next, cur, dcur, sp - 1, mut);
                O_PROP(in->a, cur, dcur, sp - 1, mut); break;
            case OP_JF_KEEP: case OP_JT_KEEP:
                if ((in_call_arg && mut) || sp < 1 || cur[sp - 1] != 1) return 0;
                O_PROP(next, cur, dcur, sp - 1, mut);
                O_PROP(in->a, cur, dcur, sp, mut); break;
            case OP_JMP: case OP_REDUCE: case OP_REDUCE_RESULT: case OP_SCAN: case OP_SCAN_RESULT:
                O_PROP(uloop_backedge_target(c->ctx, in), cur, dcur, sp, mut); break;
            default:
                return 0;
        }
    }
    #undef O_PROP

    /* Finalize numeric locals (0..5 in XMM8..XMM13, 6..11 in uloop_extra_off) */
    for (int i = 0; i < 256; i++) {
        if (num_use[i] && i != plan->int_loc && i != plan->bound_loc) {
            if (plan->nnum >= 12) return 0;
            plan->num_locs[plan->nnum++] = i;
        }
    }
    plan->total_slots = plan->nnum;

    /* Determine which num_locs are live-in / used outside loop vs strictly loop-local def-before-use */
    uint8_t used_out[256];
    memset(used_out, 0, sizeof(used_out));
    for (int32_t pc = 0; pc < c->clen; ) {
        DecInsn *in = &insns[pc];
        int il = in->len ? in->len : 1;
        if (in->reachable && (pc < head || pc > tail)) {
            switch (in->op) {
                case OP_GET_LOCAL: case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                case OP_INC_LOCAL: case OP_DEC_LOCAL: case OP_GET_LOCAL_PROP:
                case OP_GET_LOCAL_METHOD: case OP_ADD_PROP_POP:
                case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                    if (in->a >= 0 && in->a < 256) used_out[in->a] = 1;
                    break;
                case OP_GET_LOCAL_ELEM: case OP_SET_LOCAL_ELEM_POP:
                case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
                case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_LEN_JF:
                    if (in->a >= 0 && in->a < 256) used_out[in->a] = 1;
                    if (in->b >= 0 && in->b < 256) used_out[in->b] = 1;
                    break;
                case OP_GET_VAR: case OP_GET_VAR_CHK: case OP_SET_VAR: case OP_STEP:
                    if (in->a == 0 && in->b >= 0 && in->b < 256) used_out[in->b] = 1;
                    break;
                default: break;
            }
        }
        pc += il;
    }

    uint16_t def_at[256];
    uint8_t dseen[256];
    memset(def_at, 0, (size_t)span * sizeof(uint16_t));
    memset(dseen, 0, (size_t)span);
    uint16_t live_in_mask = 0;
    qh = 0; qt = 0;
    dseen[0] = 1; def_at[0] = 0; q[qt++] = head;
    #define D_PROP(tgt_, dm_) do { \
        int32_t _t = (tgt_); \
        if (_t >= head && _t <= tail) { \
            int32_t _ti = _t - head; \
            if (!dseen[_ti]) { dseen[_ti] = 1; def_at[_ti] = (dm_); q[qt++] = _t; } \
            else { uint16_t _nm = (uint16_t)(def_at[_ti] & (dm_)); if (_nm != def_at[_ti]) { def_at[_ti] = _nm; q[qt++] = _t; } } \
        } \
    } while (0)
    #define D_READ(loc_) do { int _ni = uloop_find_num(plan, (loc_)); if (_ni >= 0 && !((dm >> _ni) & 1u)) live_in_mask |= (uint16_t)(1u << _ni); } while (0)
    while (qh < qt) {
        int32_t pc = q[qh++];
        DecInsn *in = &insns[pc];
        if (!in->reachable) continue;
        uint16_t dm = def_at[pc - head];
        int32_t next = pc + in->len;
        switch (in->op) {
            case OP_GET_LOCAL: D_READ(in->a); D_PROP(next, dm); break;
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP: {
                int ni = uloop_find_num(plan, in->a);
                if (ni >= 0) dm |= (uint16_t)(1u << ni);
                D_PROP(next, dm); break;
            }
            case OP_INC_LOCAL: case OP_DEC_LOCAL: D_READ(in->a); D_PROP(next, dm); break;
            case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL: D_READ(in->a); D_READ(in->b); D_PROP(next, dm); break;
            case OP_STEP: D_READ(in->b); D_PROP(next + (in->c >= 0 ? in->c : -in->c), dm); break;
            case OP_GET_LOCAL_ELEM: D_READ(in->b); D_PROP(next, dm); break;
            case OP_LT_LEN_JF: case OP_LT_IMM_JF: case OP_GT_IMM_JF: D_READ(in->a); D_PROP(next, dm); D_PROP(in->c, dm); break;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: D_READ(in->a); D_READ(in->b); D_PROP(next, dm); D_PROP(in->c, dm); break;
            case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP: D_PROP(next, dm); D_PROP(in->a, dm); break;
            case OP_JMP: case OP_REDUCE: case OP_REDUCE_RESULT: case OP_SCAN: case OP_SCAN_RESULT:
                D_PROP(uloop_backedge_target(c->ctx, in), dm); break;
            default: D_PROP(next, dm); break;
        }
    }
    #undef D_PROP
    #undef D_READ
    for (int i = 0; i < plan->nnum; i++) {
        plan->oloop_num_live_in[i] = (((live_in_mask >> i) & 1u) || used_out[plan->num_locs[i]]) ? 1 : 0;
    }

    /* Check if a loop-invariant val_loc can have all its numeric properties hoisted across the loop */
    plan->oloop_hoist_val = -1;
    plan->oloop_nhoist = 0;
    int has_js_call = 0;
    for (int k = 0; k < plan->ncalls; k++) if (plan->calls[k].kind != 4) has_js_call = 1;
    if (!has_js_call) {
        for (int v = 0; v < plan->nval; v++) {
            if (plan->oloop_val_written[v]) continue;
            int32_t vloc = plan->val_locs[v];
            int32_t hkeys[8]; uint8_t hwr[8]; int nh = 0; int ok = 1;
            for (int32_t pc = head; pc <= tail && ok; ) {
                DecInsn *in = &insns[pc];
                if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
                int32_t next = pc + in->len;
                if (in->op == OP_GET_LOCAL_PROP && in->a == vloc) {
                    if (oloop_prop_wants_val(insns, c->clen, next, val_use)) { ok = 0; break; }
                    int hi = -1;
                    for (int k = 0; k < nh; k++) if (hkeys[k] == in->b) { hi = k; break; }
                    if (hi < 0) {
                        if (nh >= 8) { ok = 0; break; }
                        hkeys[nh] = in->b; hwr[nh] = 0; nh++;
                    }
                } else if (in->op == OP_GET_LOCAL && in->a == vloc) {
                    /* Allow OP_GET_LOCAL(v) + OP_DUP + OP_GET_PROP(key) ... OP_SET_PROP_POP(key) */
                    int32_t p1 = next;
                    int32_t p2 = (p1 <= tail) ? p1 + insns[p1].len : tail + 1;
                    if (p1 <= tail && !insns[p1].is_target && insns[p1].op == OP_DUP &&
                        p2 <= tail && !insns[p2].is_target && insns[p2].op == OP_GET_PROP &&
                        !oloop_prop_wants_val(insns, c->clen, p2 + insns[p2].len, val_use)) {
                        int32_t key = insns[p2].a;
                        int32_t tsp = insns[p2].vsp;
                        int matched = 0;
                        for (int32_t qpc = p2 + insns[p2].len; qpc <= tail; ) {
                            DecInsn *qi = &insns[qpc];
                            if (!qi->reachable || qi->is_target || qi->vsp < tsp) break;
                            if (qi->op == OP_SET_PROP_POP) {
                                if (qi->vsp == tsp && qi->a == key) matched = 1;
                                break;
                            }
                            if (qi->op == OP_JMP || qi->op == OP_JF || qi->op == OP_JT ||
                                qi->op == OP_JF_KEEP || qi->op == OP_JT_KEEP ||
                                qi->op == OP_LT_LOCAL_JF || qi->op == OP_LE_LOCAL_JF ||
                                qi->op == OP_LT_LEN_JF || qi->op == OP_LT_IMM_JF || qi->op == OP_GT_IMM_JF ||
                                qi->op == OP_STEP || qi->op == OP_REDUCE || qi->op == OP_REDUCE_RESULT ||
                                qi->op == OP_SCAN || qi->op == OP_SCAN_RESULT) break;
                            int32_t qn = qpc + qi->len;
                            if (qn <= tail && insns[qn].reachable && insns[qn].vsp < tsp) break;
                            qpc = qn;
                        }
                        if (!matched) { ok = 0; break; }
                        int hi = -1;
                        for (int k = 0; k < nh; k++) if (hkeys[k] == key) { hi = k; break; }
                        if (hi < 0) {
                            if (nh >= 8) { ok = 0; break; }
                            hi = nh++; hkeys[hi] = key; hwr[hi] = 0;
                        }
                        hwr[hi] = 1;
                    } else {
                        ok = 0; break;
                    }
                }
                pc += in->len;
            }
            if (ok && nh > 0) {
                plan->oloop_hoist_val = (int8_t)v;
                plan->oloop_nhoist = (int8_t)nh;
                for (int k = 0; k < nh; k++) { plan->oloop_hkeys[k] = hkeys[k]; plan->oloop_hwritten[k] = hwr[k]; }
                break;
            }
        }
    }

    return (plan->int_loc >= 0 || plan->nnum > 0);
}

/* Per-val_loc pre-validated slots + fallback cache + RMW ptr + bound + hoisted-val props + CSE */
#define OLOOP_VAL_PTR(c_, v_) ((c_)->off_uloop_poff - 8 - 16 * (v_))
#define OLOOP_VAL_CNT(c_, v_) ((c_)->off_uloop_poff - 16 - 16 * (v_))
#define OLOOP_C0_PV(c_)       ((c_)->off_uloop_poff - 72)
#define OLOOP_C0_PTR(c_)      ((c_)->off_uloop_poff - 80)
#define OLOOP_C0_CNT(c_)      ((c_)->off_uloop_poff - 88)
#define OLOOP_RMW_PTR(c_)     ((c_)->off_uloop_poff - 96)
#define OLOOP_BOUND(c_)       ((c_)->off_uloop_poff - 104)
#define OLOOP_HV_VAL(c_, k_)  ((c_)->off_uloop_poff - 112 - 8 * (k_))  /* k=0..7 -> -112..-168 */
#define OLOOP_HV_PTR(c_, k_)  ((c_)->off_uloop_poff - 176 - 8 * (k_))  /* k=0..7 -> -176..-232 */
#define OLOOP_CSE_VAL(c_, k_) ((c_)->off_uloop_poff - 240 - 8 * (k_))  /* k=0..3 -> -240..-264 */

typedef struct { size_t patch_at; int32_t target_pc; } OLoopBail;

static void oloop_add_bail(OLoopBail *bails, size_t *nbails, size_t max_bails, size_t patch_at, int32_t target_pc) {
    if (*nbails < max_bails) { bails[*nbails].patch_at = patch_at; bails[*nbails].target_pc = target_pc; (*nbails)++; }
}

/* Validate OC_PLAIN contiguous obj in RDX -> R10 = &ctx->props[first], RCX = count (j_fail jumps on failure) */
static void oloop_emit_validate_obj(AsmBuf *a, OLoopBail *bails, size_t *nbails, size_t max_bails, int32_t bail_pc,
                                    size_t *prefails, size_t *npf) {
    #define OV_FAIL(j_) do { if (prefails) prefails[(*npf)++] = (j_); else oloop_add_bail(bails, nbails, max_bails, (j_), bail_pc); } while (0)
    OV_FAIL(x_jnot_obj(a, RDX, R10));
    x_mov32_rr(a, R10, RDX);
    x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
    x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
    x_cmp32_ri(a, RAX, OC_PLAIN);
    OV_FAIL(x_jcc_rel32(a, CC_NE));
    x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
    x_test_rr(a, RAX, RAX);
    OV_FAIL(x_jcc_rel32(a, CC_NS));
    x_movsxd_rm_sib(a, R10, R12, R11, 0, (int32_t)offsetof(GsObj, first));
    x_test_rr(a, R10, R10);
    OV_FAIL(x_jcc_rel32(a, CC_S));
    x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, last));
    x_sub_rr(a, RAX, R10);
    x_add_ri(a, RAX, 1);
    x_movsxd_rm_sib(a, RCX, R12, R11, 0, (int32_t)offsetof(GsObj, count));
    x_cmp32_rr(a, RAX, RCX);
    OV_FAIL(x_jcc_rel32(a, CC_NE));
    x_imul_rri(a, R10, R10, (int32_t)sizeof(GsProp));
    x_add_rr(a, R10, R13); /* R10 = &ctx->props[first] */
    #undef OV_FAIL
}

/* Obtain R10 = &ctx->props[first], RCX = count for obj at [rbp + obj_rbp_off]
 * known_valid: 0=check VAL_PTR, 1=load VAL_PTR/CNT from frame, 2=R10/RCX ALREADY loaded! */
static void oloop_emit_obj_lookup(Comp *c, int32_t obj_rbp_off, int val_idx, int known_valid,
                                  OLoopBail *bails, size_t *nbails, size_t max_bails, int32_t bail_pc) {
    AsmBuf *a = c->a;
    if (val_idx >= 0) {
        if (known_valid == 2) return;
        x_mov_rm(a, R10, RBP, OLOOP_VAL_PTR(c, val_idx));
        if (!known_valid) {
            x_test_rr(a, R10, R10);
            size_t j_hit = x_jcc_rel32(a, CC_NE);
            x_mov_rm(a, RDX, RBP, obj_rbp_off);
            oloop_emit_validate_obj(a, bails, nbails, max_bails, bail_pc, NULL, NULL);
            x_mov_mr(a, RBP, OLOOP_VAL_PTR(c, val_idx), R10);
            x_mov_mr(a, RBP, OLOOP_VAL_CNT(c, val_idx), RCX);
            size_t j_done = x_jmp_rel32(a);
            x_patch_rel32(a, j_hit, a->len);
            x_mov_rm(a, RCX, RBP, OLOOP_VAL_CNT(c, val_idx));
            x_patch_rel32(a, j_done, a->len);
        } else {
            x_mov_rm(a, RCX, RBP, OLOOP_VAL_CNT(c, val_idx));
        }
        return;
    }
    x_mov_rm(a, RDX, RBP, obj_rbp_off);
    x_cmp_rm(a, RDX, RBP, OLOOP_C0_PV(c));
    size_t j_m0 = x_jcc_rel32(a, CC_NE);
    x_mov_rm(a, R10, RBP, OLOOP_C0_PTR(c));
    x_mov_rm(a, RCX, RBP, OLOOP_C0_CNT(c));
    size_t j_hit0 = x_jmp_rel32(a);

    x_patch_rel32(a, j_m0, a->len);
    oloop_emit_validate_obj(a, bails, nbails, max_bails, bail_pc, NULL, NULL);
    x_mov_mr(a, RBP, OLOOP_C0_PV(c), RDX);
    x_mov_mr(a, RBP, OLOOP_C0_PTR(c), R10);
    x_mov_mr(a, RBP, OLOOP_C0_CNT(c), RCX);
    x_patch_rel32(a, j_hit0, a->len);
}

static void oloop_emit_prop_get(Comp *c, int32_t obj_rbp_off, int val_idx, int known_valid,
                                int32_t key, int expect_num, int rmw_write,
                                OLoopBail *bails, size_t *nbails, size_t max_bails, int32_t bail_pc) {
    AsmBuf *a = c->a;
    JitPropIC *ic = jit_alloc_prop_ic(c->ctx);
    if (!ic) { oloop_add_bail(bails, nbails, max_bails, x_jmp_rel32(a), bail_pc); return; }

    oloop_emit_obj_lookup(c, obj_rbp_off, val_idx, known_valid, bails, nbails, max_bails, bail_pc);

    /* Ultra-fast monomorphic pre-scaled mono_bytes probe (ZERO imul, ZERO bounds check!) */
    x_mov_ri64(a, R11, (uint64_t)(uintptr_t)ic);
    x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitPropIC, single_obj));
    x_cmp32_rr(a, RCX, RAX);
    size_t j_m1 = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitPropIC, single_prop));
    x_movsxd_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, key));
    x_cmp32_ri(a, RDX, key);
    size_t j_m2 = x_jcc_rel32(a, CC_NE);
    x_movzx8_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, flags));
    size_t j_m3;
    if (rmw_write) {
        x_and_ri(a, RDX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
        x_cmp32_ri(a, RDX, PF_WRITE);
        j_m3 = x_jcc_rel32(a, CC_NE);
        x_lea_sib(a, RDX, R10, RAX, 0, 0);
        x_mov_mr(a, RBP, OLOOP_RMW_PTR(c), RDX);
    } else {
        x_test32_ri(a, RDX, PF_ACCESSOR | PF_DELETED);
        j_m3 = x_jcc_rel32(a, CC_NE);
    }
    x_mov_rm_sib(a, RAX, R10, RAX, 0, (int32_t)offsetof(GsProp, v));
    size_t j_m_hit = x_jmp_rel32(a);

    /* Polymorphic direct-mapped off_by_cnt[count - 1] probe */
    size_t dm_lbl = a->len;
    x_patch_rel32(a, j_m1, dm_lbl); x_patch_rel32(a, j_m2, dm_lbl); x_patch_rel32(a, j_m3, dm_lbl);
    x_lea_rm(a, RAX, RCX, -1);
    x_cmp32_ri(a, RAX, 7);
    size_t j_dm1 = x_jcc_rel32(a, CC_A);
    x_movsx8_rm_sib(a, RAX, R11, RAX, 0, (int32_t)offsetof(JitPropIC, off_by_cnt));
    x_cmp32_rr(a, RAX, RCX);
    size_t j_dm2 = x_jcc_rel32(a, CC_AE);
    x_imul_rri(a, RAX, RAX, (int32_t)sizeof(GsProp));
    x_movsxd_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, key));
    x_cmp32_ri(a, RDX, key);
    size_t j_dm3 = x_jcc_rel32(a, CC_NE);
    x_movzx8_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, flags));
    size_t j_dm4;
    if (rmw_write) {
        x_and_ri(a, RDX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
        x_cmp32_ri(a, RDX, PF_WRITE);
        j_dm4 = x_jcc_rel32(a, CC_NE);
        x_lea_sib(a, RDX, R10, RAX, 0, 0);
        x_mov_mr(a, RBP, OLOOP_RMW_PTR(c), RDX);
    } else {
        x_test32_ri(a, RDX, PF_ACCESSOR | PF_DELETED);
        j_dm4 = x_jcc_rel32(a, CC_NE);
    }
    x_mov_rm_sib(a, RAX, R10, RAX, 0, (int32_t)offsetof(GsProp, v));
    size_t j_dm_hit = x_jmp_rel32(a);

    /* Fallback 4-way polymorphic off[0..3] probe */
    size_t fb4_lbl = a->len;
    x_patch_rel32(a, j_dm1, fb4_lbl); x_patch_rel32(a, j_dm2, fb4_lbl);
    x_patch_rel32(a, j_dm3, fb4_lbl); x_patch_rel32(a, j_dm4, fb4_lbl);
    size_t j_dones[4], j_misses[4];
    int nd = 0, nm = 0;
    for (int i = 0; i < 4; i++) {
        x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitPropIC, off[0]) + i * 4);
        x_test_rr(a, RAX, RAX);
        j_misses[nm++] = x_jcc_rel32(a, CC_S);
        x_cmp32_rr(a, RAX, RCX);
        size_t j_n1 = x_jcc_rel32(a, CC_AE);
        x_imul_rri(a, RAX, RAX, (int32_t)sizeof(GsProp));
        x_movsxd_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, key));
        x_cmp32_ri(a, RDX, key);
        size_t j_n2 = x_jcc_rel32(a, CC_NE);
        x_movzx8_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, flags));
        size_t j_n3;
        if (rmw_write) {
            x_and_ri(a, RDX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
            x_cmp32_ri(a, RDX, PF_WRITE);
            j_n3 = x_jcc_rel32(a, CC_NE);
            x_lea_sib(a, RDX, R10, RAX, 0, 0);
            x_mov_mr(a, RBP, OLOOP_RMW_PTR(c), RDX);
        } else {
            x_test32_ri(a, RDX, PF_ACCESSOR | PF_DELETED);
            j_n3 = x_jcc_rel32(a, CC_NE);
        }
        x_mov_rm_sib(a, RAX, R10, RAX, 0, (int32_t)offsetof(GsProp, v));
        j_dones[nd++] = x_jmp_rel32(a);
        size_t nl = a->len;
        x_patch_rel32(a, j_n1, nl); x_patch_rel32(a, j_n2, nl); x_patch_rel32(a, j_n3, nl);
    }

    /* Cold IC miss */
    size_t miss_lbl = a->len;
    for (int i = 0; i < nm; i++) x_patch_rel32(a, j_misses[i], miss_lbl);
    x_push(a, RSI); x_push(a, RDI); x_push(a, R8); x_push(a, R9);
    x_sub_ri(a, RSP, 112);
    for (int k = 0; k < 6; k++) x_movsd_mx(a, RSP, k * 8, XMM0 + k);
    for (int k = 0; k < 8; k++) x_movsd_mx(a, RSP, 48 + k * 8, XMM8 + k);
    x_mov_rm(a, RDX, RBP, obj_rbp_off);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
    x_mov_ri64(a, RCX, (uint64_t)(int64_t)key);
    x_call_abs(a, rmw_write ? (const void *)jit_h_oloop_prop_rmw_miss : (const void *)jit_h_oloop_prop_miss);
    for (int k = 0; k < 6; k++) x_movsd_xm(a, XMM0 + k, RSP, k * 8);
    for (int k = 0; k < 8; k++) x_movsd_xm(a, XMM8 + k, RSP, 48 + k * 8);
    x_add_ri(a, RSP, 112);
    x_pop(a, R9); x_pop(a, R8); x_pop(a, RDI); x_pop(a, RSI);
    if (rmw_write) {
        x_test_rr(a, RAX, RAX);
        oloop_add_bail(bails, nbails, max_bails, x_jcc_rel32(a, CC_E), bail_pc);
        x_mov_mr(a, RBP, OLOOP_RMW_PTR(c), RAX);
        x_mov_rm(a, RAX, RAX, (int32_t)offsetof(GsProp, v));
    } else {
        x_mov_ri64(a, R10, PV_HOLE);
        x_cmp_rr(a, RAX, R10);
        oloop_add_bail(bails, nbails, max_bails, x_jcc_rel32(a, CC_E), bail_pc);
    }
    if (val_idx >= 0) {
        x_mov_rm(a, R10, RBP, OLOOP_VAL_PTR(c, val_idx));
        x_mov_rm(a, RCX, RBP, OLOOP_VAL_CNT(c, val_idx));
    }

    size_t done_lbl = a->len;
    x_patch_rel32(a, j_m_hit, done_lbl);
    x_patch_rel32(a, j_dm_hit, done_lbl);
    for (int i = 0; i < nd; i++) x_patch_rel32(a, j_dones[i], done_lbl);
    if (expect_num) {
        x_cmp_rr(a, RAX, R8); /* < PV_TAG */
        oloop_add_bail(bails, nbails, max_bails, x_jcc_rel32(a, CC_AE), bail_pc);
    }
}

static void oloop_emit_prop_set(Comp *c, int32_t obj_rbp_off, int val_idx, int known_valid,
                                int32_t key, int val_xmm,
                                OLoopBail *bails, size_t *nbails, size_t max_bails, int32_t bail_pc) {
    AsmBuf *a = c->a;
    JitPropIC *ic = jit_alloc_prop_ic(c->ctx);
    if (!ic) { oloop_add_bail(bails, nbails, max_bails, x_jmp_rel32(a), bail_pc); return; }

    oloop_emit_obj_lookup(c, obj_rbp_off, val_idx, known_valid, bails, nbails, max_bails, bail_pc);

    /* Ultra-fast monomorphic pre-scaled mono_bytes store */
    x_mov_ri64(a, R11, (uint64_t)(uintptr_t)ic);
    x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitPropIC, single_obj));
    x_cmp32_rr(a, RCX, RAX);
    size_t j_m1 = x_jcc_rel32(a, CC_NE);
    x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitPropIC, single_prop));
    x_movsxd_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, key));
    x_cmp32_ri(a, RDX, key);
    size_t j_m2 = x_jcc_rel32(a, CC_NE);
    x_movzx8_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, flags));
    x_and_ri(a, RDX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
    x_cmp32_ri(a, RDX, PF_WRITE);
    size_t j_m3 = x_jcc_rel32(a, CC_NE);
    x_box_f64_canon(a, RDX, val_xmm);
    x_mov_mr_sib(a, R10, RAX, 0, (int32_t)offsetof(GsProp, v), RDX);
    size_t j_m_hit = x_jmp_rel32(a);

    /* Fast direct-mapped off_by_cnt[count - 1] writable data prop store */
    size_t dm_lbl = a->len;
    x_patch_rel32(a, j_m1, dm_lbl); x_patch_rel32(a, j_m2, dm_lbl); x_patch_rel32(a, j_m3, dm_lbl);
    x_lea_rm(a, RAX, RCX, -1);
    x_cmp32_ri(a, RAX, 7);
    size_t j_dm1 = x_jcc_rel32(a, CC_A);
    x_movsx8_rm_sib(a, RAX, R11, RAX, 0, (int32_t)offsetof(JitPropIC, off_by_cnt));
    x_cmp32_rr(a, RAX, RCX);
    size_t j_dm2 = x_jcc_rel32(a, CC_AE);
    x_imul_rri(a, RAX, RAX, (int32_t)sizeof(GsProp));
    x_movsxd_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, key));
    x_cmp32_ri(a, RDX, key);
    size_t j_dm3 = x_jcc_rel32(a, CC_NE);
    x_movzx8_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, flags));
    x_and_ri(a, RDX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
    x_cmp32_ri(a, RDX, PF_WRITE);
    size_t j_dm4 = x_jcc_rel32(a, CC_NE);
    x_box_f64_canon(a, RDX, val_xmm);
    x_mov_mr_sib(a, R10, RAX, 0, (int32_t)offsetof(GsProp, v), RDX);
    size_t j_dm_hit = x_jmp_rel32(a);

    /* Fallback 4-way polymorphic off[0..3] store */
    size_t fb4_lbl = a->len;
    x_patch_rel32(a, j_dm1, fb4_lbl); x_patch_rel32(a, j_dm2, fb4_lbl);
    x_patch_rel32(a, j_dm3, fb4_lbl); x_patch_rel32(a, j_dm4, fb4_lbl);
    size_t j_dones[4], j_misses[4];
    int nd = 0, nm = 0;
    for (int i = 0; i < 4; i++) {
        x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitPropIC, off[0]) + i * 4);
        x_test_rr(a, RAX, RAX);
        j_misses[nm++] = x_jcc_rel32(a, CC_S);
        x_cmp32_rr(a, RAX, RCX);
        size_t j_n1 = x_jcc_rel32(a, CC_AE);
        x_imul_rri(a, RAX, RAX, (int32_t)sizeof(GsProp));
        x_movsxd_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, key));
        x_cmp32_ri(a, RDX, key);
        size_t j_n2 = x_jcc_rel32(a, CC_NE);
        x_movzx8_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, flags));
        x_and_ri(a, RDX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
        x_cmp32_ri(a, RDX, PF_WRITE);
        size_t j_n3 = x_jcc_rel32(a, CC_NE);
        x_box_f64_canon(a, RDX, val_xmm);
        x_mov_mr_sib(a, R10, RAX, 0, (int32_t)offsetof(GsProp, v), RDX);
        j_dones[nd++] = x_jmp_rel32(a);
        size_t nl = a->len;
        x_patch_rel32(a, j_n1, nl); x_patch_rel32(a, j_n2, nl); x_patch_rel32(a, j_n3, nl);
    }

    /* Cold IC miss */
    size_t miss_lbl = a->len;
    for (int i = 0; i < nm; i++) x_patch_rel32(a, j_misses[i], miss_lbl);
    x_push(a, RSI); x_push(a, RDI); x_push(a, R8); x_push(a, R9);
    x_sub_ri(a, RSP, 112);
    for (int k = 0; k < 6; k++) x_movsd_mx(a, RSP, k * 8, XMM0 + k);
    for (int k = 0; k < 8; k++) x_movsd_mx(a, RSP, 48 + k * 8, XMM8 + k);
    x_box_f64_canon(a, R8, val_xmm);
    x_mov_rm(a, RDX, RBP, obj_rbp_off);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)ic);
    x_mov_ri64(a, RCX, (uint64_t)(int64_t)key);
    x_call_abs(a, (const void *)jit_h_oloop_prop_set_miss);
    for (int k = 0; k < 6; k++) x_movsd_xm(a, XMM0 + k, RSP, k * 8);
    for (int k = 0; k < 8; k++) x_movsd_xm(a, XMM8 + k, RSP, 48 + k * 8);
    x_add_ri(a, RSP, 112);
    x_pop(a, R9); x_pop(a, R8); x_pop(a, RDI); x_pop(a, RSI);
    x_test_rr(a, RAX, RAX);
    oloop_add_bail(bails, nbails, max_bails, x_jcc_rel32(a, CC_E), bail_pc);
    if (val_idx >= 0) {
        x_mov_rm(a, R10, RBP, OLOOP_VAL_PTR(c, val_idx));
        x_mov_rm(a, RCX, RBP, OLOOP_VAL_CNT(c, val_idx));
    }

    size_t done_lbl = a->len;
    x_patch_rel32(a, j_m_hit, done_lbl);
    x_patch_rel32(a, j_dm_hit, done_lbl);
    for (int i = 0; i < nd; i++) x_patch_rel32(a, j_dones[i], done_lbl);
}

/* Helper: emit truthy branch on boxed UK_VAL in RAX inside object-array loop */
static void oloop_emit_val_cond(AsmBuf *a, int jump_if_true, size_t *out_jump_patches, int *out_njumps,
                                OLoopBail *bails, size_t *nbails, size_t max_bails, int32_t bail_pc) {
    x_mov_rr(a, R10, RAX);
    x_shr_ri(a, R10, 32);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_BOOL);
    size_t j_nb = x_jcc_rel32(a, CC_NE);
    x_test32_ri(a, RAX, 1);
    out_jump_patches[(*out_njumps)++] = x_jcc_rel32(a, jump_if_true ? CC_NE : CC_E);
    size_t j_d1 = x_jmp_rel32(a);

    x_patch_rel32(a, j_nb, a->len);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
    size_t j_no = x_jcc_rel32(a, CC_NE);
    if (jump_if_true) out_jump_patches[(*out_njumps)++] = x_jmp_rel32(a);
    size_t j_d2 = x_jmp_rel32(a);

    x_patch_rel32(a, j_no, a->len);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
    oloop_add_bail(bails, nbails, max_bails, x_jcc_rel32(a, CC_A), bail_pc);
    x_cmp32_ri(a, R10, (int32_t)HI_TAG_UNDEF);
    oloop_add_bail(bails, nbails, max_bails, x_jcc_rel32(a, CC_B), bail_pc);
    if (!jump_if_true) out_jump_patches[(*out_njumps)++] = x_jmp_rel32(a);

    size_t dl = a->len;
    x_patch_rel32(a, j_d1, dl); x_patch_rel32(a, j_d2, dl);
}

/* Emit read-only callee inside emit_obj_array_loop (supports UK_NUM and UK_VAL args & returns!) */
static void oloop_emit_callee(Comp *c, const UnboxedLoopPlan *p, int call_idx, int32_t fn_sp,
                              const int32_t *arg_xsp, OLoopBail *bails, size_t *nbails, size_t max_bails, int32_t bail_pc) {
    AsmBuf *a = c->a;
    JitCtx *ctx = c->ctx;
    const ULoopCallSite *cs = &p->calls[call_idx];
    InlineCalleeInfo ci;
    if (!jit_can_inline_callee(ctx, cs->ctmpl, &ci)) return;
    const GsTmpl *ct = &ctx->tmpls[cs->ctmpl];
    int32_t ps = ct->param_start, np = ct->nparams;
    uint8_t ret_val = p->oloop_call_ret_val[call_idx];

    /* Store passed args into callee param slots in [rbp + c->off_inline_locs - 8*(ps+k+1)] */
    int8_t pkind[16];
    for (int i = 0; i < 16; i++) pkind[i] = -1;
    for (int k = 0; k < np && ps >= 0 && ps + k < 16; k++) {
        uint8_t is_v = p->oloop_arg_is_val[call_idx][k];
        pkind[ps + k] = (int8_t)is_v;
        int32_t poff = c->off_inline_locs - 8 * (ps + k + 1);
        if (is_v) {
            x_mov_rm(a, RAX, RBP, c_stk_off(c, fn_sp + 2 + k));
            x_mov_mr(a, RBP, poff, RAX);
        } else {
            x_movsd_mx(a, RBP, poff, XMM0 + arg_xsp[k]);
        }
    }

    /* Recompute stack types inside callee */
    uint8_t cstk[256][16];
    memset(cstk, 0, (size_t)ci.clen * 16);
    uint8_t cseen[256]; memset(cseen, 0, (size_t)ci.clen);
    int32_t cq[256]; int qh = 0, qt = 0;
    cseen[0] = 1; cq[qt++] = 0;
    while (qh < qt) {
        int32_t pc = cq[qh++];
        DecInsn *in = &ci.insns[pc];
        if (!in->reachable) continue;
        int32_t sp = in->vsp;
        uint8_t cur[16]; memcpy(cur, cstk[pc], (size_t)sp);
        int32_t next = pc + in->len;
        #define CP(t_, n_) do { if ((t_) < ci.clen && !cseen[(t_)]) { cseen[(t_)] = 1; memcpy(cstk[(t_)], cur, (size_t)(n_)); cq[qt++] = (t_); } } while (0)
        switch (in->op) {
            case OP_NOP: case OP_PLUS: case OP_TO_NUMERIC: case OP_NEG: case OP_INC: case OP_DEC: CP(next, sp); break;
            case OP_POP: CP(next, sp - 1); break;
            case OP_DUP: cur[sp] = cur[sp - 1]; CP(next, sp + 1); break;
            case OP_CONST: cur[sp] = 0; CP(next, sp + 1); break;
            case OP_TRUE: case OP_FALSE: case OP_NULL: case OP_UNDEF: case OP_STR: cur[sp] = 1; CP(next, sp + 1); break;
            case OP_GET_LOCAL: cur[sp] = (uint8_t)pkind[in->a]; CP(next, sp + 1); break;
            case OP_GET_LOCAL_PROP: cur[sp] = (uint8_t)oloop_prop_wants_val(ci.insns, ci.clen, next, NULL); CP(next, sp + 1); break;
            case OP_GET_PROP: cur[sp - 1] = (uint8_t)oloop_prop_wants_val(ci.insns, ci.clen, next, NULL); CP(next, sp); break;
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV: cur[sp - 2] = 0; CP(next, sp - 1); break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE:
                if (next < ci.clen && !ci.insns[next].is_target && (ci.insns[next].op == OP_JF || ci.insns[next].op == OP_JT)) {
                    CP(next + ci.insns[next].len, sp - 2); CP(ci.insns[next].a, sp - 2);
                } else { cur[sp - 2] = 1; CP(next, sp - 1); }
                break;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                CP(next, sp); CP(in->c, sp); break;
            case OP_JMP: CP(in->a, sp); break;
            case OP_JF: case OP_JT: CP(next, sp - 1); CP(in->a, sp - 1); break;
            case OP_JF_KEEP: case OP_JT_KEEP: CP(next, sp - 1); CP(in->a, sp); break;
            default: break;
        }
        #undef CP
    }

    size_t *cpcs = (size_t *)calloc((size_t)(ci.clen + 1), sizeof(size_t));
    Fixup cfix[64]; size_t ncfix = 0;
    size_t ret_jumps[16]; int nret = 0;
    int32_t cx_base = arg_xsp[3];
    #define CXMM(pc_, s_) ({ int _x = cx_base; for (int _k = 0; _k < (s_); _k++) if (cstk[(pc_)][_k] == 0) _x++; XMM0 + _x; })
    #define CSTK(s_) (c->off_inline_stk - 8 * ((s_) + 1))

    for (int32_t pc = 0; pc < ci.clen; ) {
        DecInsn *in = &ci.insns[pc];
        cpcs[pc] = a->len;
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        int32_t sp = in->vsp;
        int32_t next = pc + in->len;
        switch (in->op) {
            case OP_NOP: case OP_POP: case OP_PLUS: case OP_TO_NUMERIC: break;
            case OP_DUP:
                if (cstk[pc][sp - 1] == 0) x_movsd_xx(a, CXMM(pc, sp), CXMM(pc, sp - 1));
                else { x_mov_rm(a, RAX, RBP, CSTK(sp - 1)); x_mov_mr(a, RBP, CSTK(sp), RAX); }
                break;
            case OP_CONST:
                x_mov_ri64(a, RAX, ctx->consts[in->a]);
                x_movq_xr(a, CXMM(pc, sp), RAX);
                break;
            case OP_TRUE: case OP_FALSE: case OP_NULL: case OP_UNDEF: {
                uint64_t v = (in->op == OP_TRUE) ? PV_TRUE : (in->op == OP_FALSE) ? PV_FALSE :
                             (in->op == OP_NULL) ? PV_NULL : PV_UNDEF;
                x_mov_ri64(a, RAX, v); x_mov_mr(a, RBP, CSTK(sp), RAX); break;
            }
            case OP_STR:
                x_mov_ri64(a, RAX, pv_tag(VK_STR, in->a)); x_mov_mr(a, RBP, CSTK(sp), RAX); break;
            case OP_GET_LOCAL: {
                int32_t poff = c->off_inline_locs - 8 * (in->a + 1);
                if (pkind[in->a] == 0) x_movsd_xm(a, CXMM(pc, sp), RBP, poff);
                else { x_mov_rm(a, RAX, RBP, poff); x_mov_mr(a, RBP, CSTK(sp), RAX); }
                break;
            }
            case OP_GET_LOCAL_PROP: {
                int want_val = oloop_prop_wants_val(ci.insns, ci.clen, next, NULL);
                oloop_emit_prop_get(c, c->off_inline_locs - 8 * (in->a + 1), -1, 0, in->b, !want_val, 0, bails, nbails, max_bails, bail_pc);
                if (want_val) x_mov_mr(a, RBP, CSTK(sp), RAX);
                else          x_movq_xr(a, CXMM(pc, sp), RAX);
                break;
            }
            case OP_GET_PROP: {
                int want_val = oloop_prop_wants_val(ci.insns, ci.clen, next, NULL);
                oloop_emit_prop_get(c, CSTK(sp - 1), -1, 0, in->a, !want_val, 0, bails, nbails, max_bails, bail_pc);
                if (want_val) x_mov_mr(a, RBP, CSTK(sp - 1), RAX);
                else          x_movq_xr(a, CXMM(pc, sp - 1), RAX);
                break;
            }
            case OP_ADD: x_addsd(a, CXMM(pc, sp - 2), CXMM(pc, sp - 1)); break;
            case OP_SUB: x_subsd(a, CXMM(pc, sp - 2), CXMM(pc, sp - 1)); break;
            case OP_MUL: x_mulsd(a, CXMM(pc, sp - 2), CXMM(pc, sp - 1)); break;
            case OP_DIV: x_divsd(a, CXMM(pc, sp - 2), CXMM(pc, sp - 1)); break;
            case OP_NEG:
                x_mov_ri64(a, RAX, 0x8000000000000000ULL); x_movq_xr(a, XMM7, RAX);
                x_xorpd_xx(a, CXMM(pc, sp - 1), XMM7); break;
            case OP_INC: x_addsd(a, CXMM(pc, sp - 1), XMM14); break;
            case OP_DEC: x_addsd(a, CXMM(pc, sp - 1), XMM15); break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: {
                int sa = CXMM(pc, sp - 2), sb = CXMM(pc, sp - 1);
                int f_cc, t_cc;
                if (in->op == OP_LT)      { x_ucomisd(a, sb, sa); f_cc = CC_BE; t_cc = CC_A; }
                else if (in->op == OP_LE) { x_ucomisd(a, sb, sa); f_cc = CC_B;  t_cc = CC_AE; }
                else if (in->op == OP_GT) { x_ucomisd(a, sa, sb); f_cc = CC_BE; t_cc = CC_A; }
                else                      { x_ucomisd(a, sa, sb); f_cc = CC_B;  t_cc = CC_AE; }
                if (next < ci.clen && !ci.insns[next].is_target && (ci.insns[next].op == OP_JF || ci.insns[next].op == OP_JT)) {
                    cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, ci.insns[next].op == OP_JF ? f_cc : t_cc), ci.insns[next].a };
                    pc = next + ci.insns[next].len; continue;
                } else {
                    size_t jf = x_jcc_rel32(a, f_cc);
                    x_mov_ri64(a, RAX, PV_TRUE); size_t jd = x_jmp_rel32(a);
                    x_patch_rel32(a, jf, a->len); x_mov_ri64(a, RAX, PV_FALSE);
                    x_patch_rel32(a, jd, a->len);
                    x_mov_mr(a, RBP, CSTK(sp - 2), RAX);
                }
                break;
            }
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                x_movsd_xm(a, XMM6, RBP, c->off_inline_locs - 8 * (in->a + 1));
                x_movsd_xm(a, XMM7, RBP, c->off_inline_locs - 8 * (in->b + 1));
                x_ucomisd(a, XMM7, XMM6);
                cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, in->op == OP_LT_LOCAL_JF ? CC_BE : CC_B), in->c };
                break;
            case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                x_movsd_xm(a, XMM6, RBP, c->off_inline_locs - 8 * (in->a + 1));
                x_mov_ri64(a, RAX, pv_from_f64((double)in->b)); x_movq_xr(a, XMM7, RAX);
                if (in->op == OP_LT_IMM_JF) x_ucomisd(a, XMM7, XMM6);
                else                        x_ucomisd(a, XMM6, XMM7);
                cfix[ncfix++] = (Fixup){ x_jcc_rel32(a, CC_BE), in->c };
                break;
            case OP_JMP:
                cfix[ncfix++] = (Fixup){ x_jmp_rel32(a), in->a }; break;
            case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP: {
                x_mov_rm(a, RAX, RBP, CSTK(sp - 1));
                size_t jps[4]; int njp = 0;
                oloop_emit_val_cond(a, (in->op == OP_JT || in->op == OP_JT_KEEP), jps, &njp, bails, nbails, max_bails, bail_pc);
                for (int k = 0; k < njp; k++) cfix[ncfix++] = (Fixup){ jps[k], in->a };
                break;
            }
            case OP_RETURN:
                if (ret_val) {
                    x_mov_rm(a, RAX, RBP, CSTK(0));
                    x_mov_mr(a, RBP, c_stk_off(c, fn_sp), RAX);
                } else {
                    x_movsd_xx(a, XMM0 + cx_base, CXMM(pc, 0));
                }
                if (nret < 16) ret_jumps[nret++] = x_jmp_rel32(a);
                break;
        }
        pc += in->len;
    }
    for (size_t i = 0; i < ncfix; i++) x_patch_rel32(a, cfix[i].patch_at, cpcs[cfix[i].target_pc]);
    for (int i = 0; i < nret; i++) x_patch_rel32(a, ret_jumps[i], a->len);
    free(cpcs);
    free(ci.insns);
    #undef CXMM
    #undef CSTK
}

static void oloop_load_num(Comp *c, int dst_xmm, int idx) {
    if (idx < 6) x_movsd_xx(c->a, dst_xmm, XMM8 + idx);
    else         x_movsd_xm(c->a, dst_xmm, RBP, uloop_extra_off(c, idx));
}

static void oloop_store_num(Comp *c, int idx, int src_xmm) {
    if (idx < 6) x_movsd_xx(c->a, XMM8 + idx, src_xmm);
    else         x_movsd_mx(c->a, RBP, uloop_extra_off(c, idx), src_xmm);
}

static int emit_obj_array_loop(Comp *c, const UnboxedLoopPlan *p, size_t **out_bail_patches, int32_t **out_bail_pcs, size_t *out_nbails, size_t *out_prefail, size_t *out_nprefail) {
    AsmBuf *a = c->a;
    DecInsn *insns = c->insns;
    int32_t head = p->head, tail = p->tail;
    int32_t span = tail - head + 1;

    /* Recompute exact stk_kind[pc - head][sp] and must_def_mask[pc - head] for codegen & per-PC bailout */
    uint8_t val_use[256]; memset(val_use, 0, sizeof(val_use));
    for (int i = 0; i < p->nval; i++) val_use[p->val_locs[i]] = 1;
    uint8_t stk[256][16]; uint8_t seen[256];
    uint16_t must_def[256];
    memset(stk, 0, (size_t)span * 16); memset(seen, 0, (size_t)span);
    memset(must_def, 0, (size_t)span * sizeof(uint16_t));
    int32_t q[256]; int qh = 0, qt = 0;
    seen[0] = 1; must_def[0] = 0; q[qt++] = head;
    while (qh < qt) {
        int32_t pc = q[qh++];
        DecInsn *in = &insns[pc];
        if (!in->reachable) continue;
        int32_t sp = in->vsp;
        uint8_t cur[16]; memcpy(cur, stk[pc - head], (size_t)sp);
        uint16_t dm = must_def[pc - head];
        int32_t next = pc + in->len;
        #define SP(t_, n_) do { \
            int32_t _t = (t_); \
            if (_t >= head && _t <= tail) { \
                int32_t _ti = _t - head; \
                if (!seen[_ti]) { seen[_ti] = 1; memcpy(stk[_ti], cur, (size_t)(n_)); must_def[_ti] = dm; q[qt++] = _t; } \
                else { uint16_t _nm = (uint16_t)(must_def[_ti] & dm); if (_nm != must_def[_ti]) { must_def[_ti] = _nm; q[qt++] = _t; } } \
            } \
        } while (0)
        switch (in->op) {
            case OP_NOP: case OP_INC_LOCAL: case OP_DEC_LOCAL: case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
            case OP_NEG: case OP_INC: case OP_DEC: case OP_PLUS: case OP_TO_NUMERIC: SP(next, sp); break;
            case OP_STEP: SP(next + (in->c >= 0 ? in->c : -in->c), sp); break;
            case OP_POP: SP(next, sp - 1); break;
            case OP_DUP: cur[sp] = cur[sp - 1]; SP(next, sp + 1); break;
            case OP_CONST: cur[sp] = 0; SP(next, sp + 1); break;
            case OP_STR: case OP_TRUE: case OP_FALSE: case OP_NULL: case OP_UNDEF: cur[sp] = 1; SP(next, sp + 1); break;
            case OP_GET_LOCAL: cur[sp] = (in->a == p->arr_loc) ? 2 : (val_use[in->a] ? 1 : 0); SP(next, sp + 1); break;
            case OP_SET_LOCAL: {
                int ni = uloop_find_num(p, in->a);
                if (ni >= 0) dm |= (uint16_t)(1u << ni);
                SP(next, sp); break;
            }
            case OP_SET_LOCAL_POP: {
                int ni = uloop_find_num(p, in->a);
                if (ni >= 0) dm |= (uint16_t)(1u << ni);
                SP(next, sp - 1); break;
            }
            case OP_GET_LOCAL_ELEM: cur[sp] = 1; SP(next, sp + 1); break;
            case OP_GET_ELEM: cur[sp - 2] = 1; SP(next, sp - 1); break;
            case OP_GET_LOCAL_PROP:
                cur[sp] = (in->a == p->arr_loc && in->b == c->ctx->a_length) ? 0 : (uint8_t)oloop_prop_wants_val(insns, c->clen, next, val_use);
                SP(next, sp + 1); break;
            case OP_GET_PROP:
                cur[sp - 1] = (uint8_t)oloop_prop_wants_val(insns, c->clen, next, val_use); SP(next, sp); break;
            case OP_SET_PROP_POP: SP(next, sp - 2); break;
            case OP_GET_GLOBAL: cur[sp] = 3; SP(next, sp + 1); break;
            case OP_GET_METHOD: cur[sp - 1] = 3; cur[sp] = 4; SP(next, sp + 1); break;
            case OP_GET_GLOBAL_CALL: cur[sp] = 3; cur[sp + 1] = 4; SP(next, sp + 2); break;
            case OP_CALL: {
                int32_t fn_sp = sp - in->a - 2;
                uint8_t rv = 0;
                for (int k = 0; k < p->ncalls; k++) if (p->calls[k].call_pc == pc) { rv = p->oloop_call_ret_val[k]; break; }
                cur[fn_sp] = rv; SP(next, fn_sp + 1); break;
            }
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV: case OP_MOD:
            case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR: case OP_SHR:
                cur[sp - 2] = 0; SP(next, sp - 1); break;
            case OP_LT_LEN_JF: case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                SP(next, sp); SP(in->c, sp); break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: case OP_SEQ: case OP_SNE:
                if (next <= tail && !insns[next].is_target && (insns[next].op == OP_JF || insns[next].op == OP_JT)) {
                    SP(next + insns[next].len, sp - 2); SP(insns[next].a, sp - 2);
                } else { cur[sp - 2] = 1; SP(next, sp - 1); }
                break;
            case OP_JF: case OP_JT: SP(next, sp - 1); SP(in->a, sp - 1); break;
            case OP_JF_KEEP: case OP_JT_KEEP: SP(next, sp - 1); SP(in->a, sp); break;
            case OP_JMP: case OP_REDUCE: case OP_REDUCE_RESULT: case OP_SCAN: case OP_SCAN_RESULT:
                SP(uloop_backedge_target(c->ctx, in), sp); break;
            default: break;
        }
        #undef SP
    }

    size_t *ulpcs = (size_t *)calloc((size_t)(span + 1), sizeof(size_t));
    Fixup *ufix = (Fixup *)malloc((size_t)(span * 6 + 64) * sizeof(Fixup));
    size_t nufix = 0;
    ULoopStub *stubs = (ULoopStub *)malloc((size_t)(span * 6 + 64) * sizeof(ULoopStub));
    size_t nstubs = 0;
    OLoopBail *bails = (OLoopBail *)malloc(1024 * sizeof(OLoopBail));
    size_t nbails = 0;
    size_t prefails[128]; size_t npf = 0;
    if (!ulpcs || !ufix || !stubs || !bails) { free(ulpcs); free(ufix); free(stubs); free(bails); return 0; }

    /* Pre-header Phase 0: guard int_loc, bound_loc, and early-exit if 0 iterations (j >= n on entry!) */
    if (p->int_loc >= 0) {
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->int_loc));
        prefails[npf++] = x_jnot_num(a, RAX, R10);
        x_movq_xr(a, XMM0, RAX);
        x_cvttsd2si32(a, R9, XMM0);
        x_cvtsi2sd32(a, XMM1, R9);
        x_ucomisd(a, XMM0, XMM1);
        prefails[npf++] = x_jcc_rel32(a, CC_NE);
        prefails[npf++] = x_jcc_rel32(a, CC_P);
        x_movsxd_rr(a, R9, R9);
        x_test_rr(a, R9, R9);
        prefails[npf++] = x_jcc_rel32(a, CC_S);
    }
    if (p->bound_loc >= 0) {
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->bound_loc));
        prefails[npf++] = x_jnot_num(a, RAX, R10);
        x_movq_xr(a, XMM0, RAX);
        x_cvttsd2si32(a, R10, XMM0);
        x_cvtsi2sd32(a, XMM1, R10);
        x_ucomisd(a, XMM0, XMM1);
        prefails[npf++] = x_jcc_rel32(a, CC_NE);
        prefails[npf++] = x_jcc_rel32(a, CC_P);
        x_movsxd_rr(a, R10, R10);
        x_test_rr(a, R10, R10);
        prefails[npf++] = x_jcc_rel32(a, CC_S);
        x_mov_mr(a, RBP, OLOOP_BOUND(c), R10);
        /* Fast 0-iteration exit before hoisting/validating Math or bi (e.g. i = n - 1, j = n!) */
        if (p->int_loc >= 0 && insns[head].op == OP_LT_LOCAL_JF &&
            insns[head].a == p->int_loc && insns[head].b == p->bound_loc) {
            x_cmp_rr(a, R9, R10);
            c_add_fixup(c, x_jcc_rel32(a, CC_GE), insns[head].c);
        }
    }

    /* Pre-header Phase 1: validate global call targets & Math.* intrinsics (inline zero-C-call guard!) */
    for (int i = 0; i < p->ncalls; i++) {
        const ULoopCallSite *cs = &p->calls[i];
        if (cs->kind == 4) {
            JitMathIC *gic = jit_alloc_math_ic(c->ctx);
            if (!gic) { free(ulpcs); free(ufix); free(stubs); free(bails); return 0; }
            x_mov_ri64(a, R11, (uint64_t)(uintptr_t)gic);
            x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, proto_ver));
            x_cmp_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, gic.ver));
            size_t jm1 = x_jcc_rel32(a, CC_NE);
            x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, world));
            x_cmp_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, gic.world));
            size_t jm2 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, gic.kind));
            x_cmp32_ri(a, RAX, 2);
            size_t jm3 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, m_idx));
            x_test_rr(a, RAX, RAX);
            size_t jm4 = x_jcc_rel32(a, CC_S);
            x_movsxd_rm(a, RDX, R11, (int32_t)offsetof(JitMathIC, idx_bytes));
            x_movzx8_rm_sib(a, R10, R13, RDX, 0, (int32_t)offsetof(GsProp, flags));
            x_test32_ri(a, R10, PF_DELETED);
            size_t jm5 = x_jcc_rel32(a, CC_NE);
            x_mov_rm_sib(a, R10, R13, RDX, 0, (int32_t)offsetof(GsProp, v));
            x_cmp_rm(a, R10, R11, (int32_t)offsetof(JitMathIC, m_obj_pv));
            size_t jm6 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitMathIC, m_idx_bytes));
            x_movzx8_rm_sib(a, R10, R13, RAX, 0, (int32_t)offsetof(GsProp, flags));
            x_test32_ri(a, R10, PF_DELETED);
            size_t jm7 = x_jcc_rel32(a, CC_NE);
            x_mov_rm_sib(a, R10, R13, RAX, 0, (int32_t)offsetof(GsProp, v));
            x_cmp_rm(a, R10, R11, (int32_t)offsetof(JitMathIC, m_fn_pv));
            size_t jm8 = x_jcc_rel32(a, CC_NE);
            size_t jm_ok = x_jmp_rel32(a);

            size_t jm_slow = a->len;
            x_patch_rel32(a, jm1, jm_slow); x_patch_rel32(a, jm2, jm_slow);
            x_patch_rel32(a, jm3, jm_slow); x_patch_rel32(a, jm4, jm_slow);
            x_patch_rel32(a, jm5, jm_slow); x_patch_rel32(a, jm6, jm_slow);
            x_patch_rel32(a, jm7, jm_slow); x_patch_rel32(a, jm8, jm_slow);
            x_push(a, R9);
            x_sub_ri(a, RSP, 8);
            x_mov_rr(a, RDI, RBX);
            x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)gic);
            x_mov_ri64(a, RDX, (uint64_t)(int64_t)cs->name_or_key);
            x_mov_ri64(a, RCX, (uint64_t)(int64_t)cs->recv_loc);
            x_mov_ri64(a, R8, (uint64_t)cs->ctmpl);
            x_mov_ri64(a, R9, (uint64_t)(int64_t)(c->tm->code_start + cs->setup_pc));
            x_call_abs(a, (const void *)jit_h_uloop_check_math);
            x_add_ri(a, RSP, 8);
            x_pop(a, R9);
            x_reload_arenas(a);
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_E);
            x_patch_rel32(a, jm_ok, a->len);
        } else {
            JitGlobalIC *gic = jit_alloc_global_ic(c->ctx);
            if (!gic) { free(ulpcs); free(ufix); free(stubs); free(bails); return 0; }
            x_push(a, R9);
            x_sub_ri(a, RSP, 8);
            x_mov_rr(a, RDI, RBX);
            x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)gic);
            x_mov_ri64(a, RDX, (uint64_t)(int64_t)cs->name_or_key);
            x_mov_ri64(a, RCX, (uint64_t)cs->ctmpl);
            x_mov_ri64(a, R8, (uint64_t)(int64_t)(c->tm->code_start + cs->setup_pc));
            x_mov_ri64(a, R9, 0);
            x_call_abs(a, (const void *)jit_h_uloop_check_global_fn);
            x_add_ri(a, RSP, 8);
            x_pop(a, R9);
            x_reload_arenas(a);
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_E);
        }
    }

    /* Pre-header Phase 2: guard & load ONLY live-in numeric locals, dense OC_ARRAY, val_locs, and hoisted val_loc props */
    x_mov_ri64(a, R8, PV_TAG);
    for (int i = 0; i < p->nnum; i++) {
        if (!p->oloop_num_live_in[i]) continue;
        x_mov_rm(a, RAX, RBP, c_loc_off(c, p->num_locs[i]));
        prefails[npf++] = x_jnot_num(a, RAX, R10);
        if (i < 6) x_movq_xr(a, XMM8 + i, RAX);
        else       x_mov_mr(a, RBP, uloop_extra_off(c, i), RAX);
    }
    /* Dense OC_ARRAY guard -> RSI = &els[el_start], RDI = el_len */
    x_mov_rm(a, RAX, RBP, c_loc_off(c, p->arr_loc));
    prefails[npf++] = x_jnot_obj(a, RAX, R10);
    x_mov32_rr(a, R10, RAX);
    x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
    x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
    x_cmp32_ri(a, RAX, OC_ARRAY);
    prefails[npf++] = x_jcc_rel32(a, CC_NE);
    x_mov32_rm_sib(a, RDI, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
    x_mov32_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, el_cap));
    x_cmp_rr(a, RDI, RAX);
    prefails[npf++] = x_jcc_rel32(a, CC_A);
    x_mov32_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, el_start));
    x_lea_sib(a, RSI, R14, RAX, 3, 0);

    /* Pre-validate loop-invariant val_locs (e.g. bi!) ONCE in pre-header; zero written val_locs */
    int hv = p->oloop_hoist_val;
    for (int v = 0; v < p->nval; v++) {
        if (!p->oloop_val_written[v]) {
            x_mov_rm(a, RDX, RBP, c_loc_off(c, p->val_locs[v]));
            oloop_emit_validate_obj(a, NULL, NULL, 0, head, prefails, &npf);
            x_mov_mr(a, RBP, OLOOP_VAL_PTR(c, v), R10);
            x_mov_mr(a, RBP, OLOOP_VAL_CNT(c, v), RCX);
        } else {
            x_mov_ri64(a, RAX, 0);
            x_mov_mr(a, RBP, OLOOP_VAL_PTR(c, v), RAX);
        }
    }
    /* Hoist all numeric properties of loop-invariant val_loc hv into stack slots (ZERO probes inside loop!) */
    if (hv >= 0) {
        /* Alias check against any other loop-invariant val_loc */
        for (int v2 = 0; v2 < p->nval; v2++) {
            if (v2 != hv && !p->oloop_val_written[v2]) {
                x_mov_rm(a, RAX, RBP, c_loc_off(c, p->val_locs[v2]));
                x_cmp_rm(a, RAX, RBP, c_loc_off(c, p->val_locs[hv]));
                prefails[npf++] = x_jcc_rel32(a, CC_E);
            }
        }
        x_mov_rm(a, R10, RBP, OLOOP_VAL_PTR(c, hv));
        x_mov_rm(a, RCX, RBP, OLOOP_VAL_CNT(c, hv));
        for (int hk = 0; hk < p->oloop_nhoist; hk++) {
            JitPropIC *hic = jit_alloc_prop_ic(c->ctx);
            if (!hic) { prefails[npf++] = x_jmp_rel32(a); continue; }
            int32_t hkey = p->oloop_hkeys[hk];
            int hwr = p->oloop_hwritten[hk];
            x_mov_ri64(a, R11, (uint64_t)(uintptr_t)hic);
            x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitPropIC, single_obj));
            x_cmp32_rr(a, RCX, RAX);
            size_t jh1 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, RAX, R11, (int32_t)offsetof(JitPropIC, single_prop));
            x_movsxd_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, key));
            x_cmp32_ri(a, RDX, hkey);
            size_t jh2 = x_jcc_rel32(a, CC_NE);
            x_movzx8_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, flags));
            size_t jh3;
            if (hwr) {
                x_and_ri(a, RDX, PF_WRITE | PF_ACCESSOR | PF_DELETED);
                x_cmp32_ri(a, RDX, PF_WRITE);
                jh3 = x_jcc_rel32(a, CC_NE);
            } else {
                x_test32_ri(a, RDX, PF_ACCESSOR | PF_DELETED);
                jh3 = x_jcc_rel32(a, CC_NE);
            }
            x_mov_rm_sib(a, RDX, R10, RAX, 0, (int32_t)offsetof(GsProp, v));
            x_cmp_rr(a, RDX, R8);
            prefails[npf++] = x_jcc_rel32(a, CC_AE);
            x_mov_mr(a, RBP, OLOOP_HV_VAL(c, hk), RDX);
            if (hwr) {
                x_lea_sib(a, RDX, R10, RAX, 0, 0);
                x_mov_mr(a, RBP, OLOOP_HV_PTR(c, hk), RDX);
            }
            size_t jh_ok = x_jmp_rel32(a);

            /* Cold hoist fallback (runs ONCE on call #1 to populate mono_cnt/mono_bytes!) */
            size_t hmiss = a->len;
            x_patch_rel32(a, jh1, hmiss); x_patch_rel32(a, jh2, hmiss); x_patch_rel32(a, jh3, hmiss);
            x_push(a, RSI); x_push(a, RDI); x_push(a, R8); x_push(a, R9);
            x_sub_ri(a, RSP, 48);
            for (int k = 0; k < 6; k++) x_movsd_mx(a, RSP, k * 8, XMM8 + k);
            x_mov_rr(a, RDI, RBX);
            x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)hic);
            x_mov_rm(a, RDX, RBP, c_loc_off(c, p->val_locs[hv]));
            x_mov_ri64(a, RCX, (uint64_t)(int64_t)hkey);
            x_mov_ri64(a, R8, (uint64_t)hwr);
            x_call_abs(a, (const void *)jit_h_oloop_hoist_ptr);
            for (int k = 0; k < 6; k++) x_movsd_xm(a, XMM8 + k, RSP, k * 8);
            x_add_ri(a, RSP, 48);
            x_pop(a, R9); x_pop(a, R8); x_pop(a, RDI); x_pop(a, RSI);
            x_test_rr(a, RAX, RAX);
            prefails[npf++] = x_jcc_rel32(a, CC_E);
            x_mov_rm(a, RDX, RAX, (int32_t)offsetof(GsProp, v));
            x_mov_mr(a, RBP, OLOOP_HV_VAL(c, hk), RDX);
            if (hwr) x_mov_mr(a, RBP, OLOOP_HV_PTR(c, hk), RAX);
            x_mov_rm(a, R10, RBP, OLOOP_VAL_PTR(c, hv));
            x_mov_rm(a, RCX, RBP, OLOOP_VAL_CNT(c, hv));
            x_patch_rel32(a, jh_ok, a->len);
        }
    }
    /* Init fallback 1-entry obj cache PV = 0 (never equals any VK_OBJ!), constants XMM14/15 */
    x_mov_ri64(a, RAX, 0);
    x_mov_mr(a, RBP, OLOOP_C0_PV(c), RAX);
    x_mov_ri64(a, RAX, 0x3FF0000000000000ULL); x_movq_xr(a, XMM14, RAX);
    x_mov_ri64(a, RAX, 0xBFF0000000000000ULL); x_movq_xr(a, XMM15, RAX);
    while ((a->len & 15) != 0) e8(a, 0x90);

    /* Detect straight-line read-modify-write pairs: OP_DUP + OP_GET_PROP(key) ... OP_SET_PROP_POP(key) */
    uint8_t rmw_get[256], rmw_set[256], hv_skip_pc[256];
    int8_t  rmw_set_hv[256]; /* >=0 if paired OP_SET_PROP_POP writes hoisted hk on hv, else -1 */
    memset(rmw_get, 0, sizeof(rmw_get));
    memset(rmw_set, 0, sizeof(rmw_set));
    memset(hv_skip_pc, 0, sizeof(hv_skip_pc));
    memset(rmw_set_hv, -1, sizeof(rmw_set_hv));
    for (int32_t pc0 = head; pc0 <= tail; ) {
        DecInsn *i0 = &insns[pc0];
        if (!i0->reachable) { pc0 += (i0->len ? i0->len : 1); continue; }
        int32_t pc1 = pc0 + i0->len;
        if (i0->op == OP_DUP && pc1 <= tail && insns[pc1].reachable && !insns[pc1].is_target &&
            insns[pc1].op == OP_GET_PROP && insns[pc1].vsp >= 2 &&
            !oloop_prop_wants_val(insns, c->clen, pc1 + insns[pc1].len, val_use)) {
            int32_t target_sp = insns[pc1].vsp;
            int32_t key = insns[pc1].a;
            /* Check if immediately preceded by OP_GET_LOCAL(hv) */
            int8_t is_hv_hk = -1;
            int32_t hv_get_pc = -1;
            if (hv >= 0) {
                for (int32_t prev = head; prev < pc0; ) {
                    int32_t pn = prev + (insns[prev].len ? insns[prev].len : 1);
                    if (pn == pc0 && insns[prev].reachable && !insns[pc0].is_target &&
                        insns[prev].op == OP_GET_LOCAL && insns[prev].a == p->val_locs[hv]) {
                        for (int hk = 0; hk < p->oloop_nhoist; hk++) {
                            if (p->oloop_hkeys[hk] == key) { is_hv_hk = (int8_t)hk; hv_get_pc = prev; break; }
                        }
                        break;
                    }
                    prev = pn;
                }
            }
            for (int32_t qpc = pc1 + insns[pc1].len; qpc <= tail; ) {
                DecInsn *qi = &insns[qpc];
                if (!qi->reachable || qi->is_target || qi->vsp < target_sp) break;
                if (qi->op == OP_SET_PROP_POP) {
                    if (qi->vsp == target_sp && qi->a == key) {
                        rmw_get[pc1 - head] = 1;
                        rmw_set[qpc - head] = 1;
                        rmw_set_hv[qpc - head] = is_hv_hk;
                        if (is_hv_hk >= 0 && hv_get_pc >= head) {
                            /* Check if any instruction between pc1 and qpc can bail (needs hv on stack!) */
                            int can_bail_in_rhs = 0;
                            for (int32_t r = pc1 + insns[pc1].len; r < qpc; r += insns[r].len) {
                                uint16_t rop = insns[r].op;
                                if (rop == OP_GET_LOCAL_ELEM || rop == OP_GET_ELEM || rop == OP_GET_PROP ||
                                    rop == OP_MOD || rop == OP_BAND || rop == OP_BOR || rop == OP_BXOR ||
                                    rop == OP_SHL || rop == OP_SAR || rop == OP_SHR ||
                                    (rop == OP_GET_LOCAL_PROP && insns[r].a != p->val_locs[hv] &&
                                     !(insns[r].a == p->arr_loc && insns[r].b == c->ctx->a_length))) {
                                    can_bail_in_rhs = 1; break;
                                }
                            }
                            if (!can_bail_in_rhs) {
                                hv_skip_pc[hv_get_pc - head] = 1;
                                hv_skip_pc[pc0 - head] = 1;
                            }
                        }
                    }
                    break;
                }
                if (qi->op == OP_JMP || qi->op == OP_JF || qi->op == OP_JT ||
                    qi->op == OP_JF_KEEP || qi->op == OP_JT_KEEP ||
                    qi->op == OP_LT_LOCAL_JF || qi->op == OP_LE_LOCAL_JF ||
                    qi->op == OP_LT_LEN_JF || qi->op == OP_LT_IMM_JF || qi->op == OP_GT_IMM_JF ||
                    qi->op == OP_STEP || qi->op == OP_REDUCE || qi->op == OP_REDUCE_RESULT ||
                    qi->op == OP_SCAN || qi->op == OP_SCAN_RESULT) break;
                if (qi->op == OP_CALL) {
                    int is_math = 0;
                    for (int k = 0; k < p->ncalls; k++) if (p->calls[k].call_pc == qpc && p->calls[k].kind == 4) is_math = 1;
                    if (!is_math) break;
                }
                int32_t qn = qpc + qi->len;
                if (qn <= tail && insns[qn].reachable && insns[qn].vsp < target_sp) break;
                qpc = qn;
            }
        }
        pc0 += i0->len;
    }

    #define OXMM(pi_, s_) ({ int _x = 0; for (int _k = 0; _k < (s_); _k++) if (stk[(pi_)][_k] == 0) _x++; XMM0 + _x; })
    #define O_BRANCH(cc_, tgt_) do { \
        size_t _p = x_jcc_rel32(a, (cc_)); int32_t _t = (tgt_); \
        if (_t >= head && _t <= tail) ufix[nufix++] = (Fixup){ _p, _t }; \
        else stubs[nstubs++] = (ULoopStub){ _p, _t, 0, 0 }; \
    } while (0)
    #define O_BAIL(cc_, bpc_) oloop_add_bail(bails, &nbails, 1024, x_jcc_rel32(a, (cc_)), (bpc_))

    int32_t str_lit_atom[16];
    int8_t stk_val_idx[16];
    uint8_t val_valid_now[4];
    int8_t cse_vi[4]; int32_t cse_key[4]; int cse_next = 0;
    int r10_val_idx = -1;
    for (int i = 0; i < 16; i++) { str_lit_atom[i] = -1; stk_val_idx[i] = -1; }
    for (int v = 0; v < 4; v++) val_valid_now[v] = (v < p->nval && !p->oloop_val_written[v]) ? 1 : 0;
    for (int i = 0; i < 4; i++) { cse_vi[i] = -1; cse_key[i] = -1; }

    for (int32_t pc = head; pc <= tail; ) {
        int32_t pi = pc - head;
        DecInsn *in = &insns[pc];
        ulpcs[pi] = a->len;
        if (in->is_target) {
            for (int i = 0; i < 16; i++) { str_lit_atom[i] = -1; stk_val_idx[i] = -1; }
            for (int v = 0; v < p->nval; v++) if (p->oloop_val_written[v]) val_valid_now[v] = 0;
            for (int i = 0; i < 4; i++) { cse_vi[i] = -1; cse_key[i] = -1; }
            cse_next = 0;
            r10_val_idx = -1;
        }
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        if (hv_skip_pc[pi]) {
            if (in->op == OP_GET_LOCAL && val_use[in->a]) {
                str_lit_atom[in->vsp] = -1; stk_val_idx[in->vsp] = (int8_t)oloop_find_val_loc(p, in->a);
            } else if (in->op == OP_DUP) {
                str_lit_atom[in->vsp] = str_lit_atom[in->vsp - 1]; stk_val_idx[in->vsp] = stk_val_idx[in->vsp - 1];
            }
            pc += in->len;
            continue;
        }
        int32_t sp = in->vsp;
        int32_t next = pc + in->len;
        int32_t cur_bpc = oloop_has_skipped_call(stk[pi], sp) ? head : pc;

        /* Fused peephole 1: a[i % a.length] */
        if (in->op == OP_GET_LOCAL && in->a == p->arr_loc && p->int_loc >= 0) {
            int32_t p1 = next;
            if (p1 <= tail && !insns[p1].is_target && insns[p1].op == OP_GET_LOCAL && insns[p1].a == p->int_loc) {
                int32_t p2 = p1 + insns[p1].len;
                if (p2 <= tail && !insns[p2].is_target && insns[p2].op == OP_GET_LOCAL_PROP &&
                    insns[p2].a == p->arr_loc && insns[p2].b == c->ctx->a_length) {
                    int32_t p3 = p2 + insns[p2].len;
                    if (p3 <= tail && !insns[p3].is_target && insns[p3].op == OP_MOD) {
                        int32_t p4 = p3 + insns[p3].len;
                        if (p4 <= tail && !insns[p4].is_target && insns[p4].op == OP_GET_ELEM) {
                            x_test_rr(a, RDI, RDI); O_BAIL(CC_E, cur_bpc);
                            x_mov_rr(a, RAX, R9);
                            x_xor32_rr(a, RDX, RDX);
                            x_div64_r(a, RDI);
                            x_mov_rm_sib(a, RAX, RSI, RDX, 3, 0);
                            x_mov_ri64(a, R10, PV_HOLE);
                            x_cmp_rr(a, RAX, R10); O_BAIL(CC_E, cur_bpc);
                            x_mov_mr(a, RBP, c_stk_off(c, sp), RAX);
                            str_lit_atom[sp] = -1; stk_val_idx[sp] = -1; r10_val_idx = -1;
                            pc = p4 + insns[p4].len;
                            continue;
                        }
                    }
                }
                /* Fused peephole 2: objs[i & mask] */
                if (p2 <= tail && !insns[p2].is_target && insns[p2].op == OP_CONST) {
                    double d = pv_f64(c->ctx->consts[insns[p2].a]);
                    int32_t mask = (int32_t)d;
                    if (mask >= 0 && (double)mask == d) {
                        int32_t p3 = p2 + insns[p2].len;
                        if (p3 <= tail && !insns[p3].is_target && insns[p3].op == OP_BAND) {
                            int32_t p4 = p3 + insns[p3].len;
                            if (p4 <= tail && !insns[p4].is_target && insns[p4].op == OP_GET_ELEM) {
                                x_mov_rr(a, RAX, R9);
                                x_and_ri(a, RAX, mask);
                                x_cmp_rr(a, RAX, RDI); O_BAIL(CC_AE, cur_bpc);
                                x_mov_rm_sib(a, RAX, RSI, RAX, 3, 0);
                                x_mov_ri64(a, R10, PV_HOLE);
                                x_cmp_rr(a, RAX, R10); O_BAIL(CC_E, cur_bpc);
                                x_mov_mr(a, RBP, c_stk_off(c, sp), RAX);
                                str_lit_atom[sp] = -1; stk_val_idx[sp] = -1; r10_val_idx = -1;
                                pc = p4 + insns[p4].len;
                                continue;
                            }
                        }
                    }
                }
            }
        }

        switch (in->op) {
            case OP_NOP: case OP_POP: case OP_PLUS: case OP_TO_NUMERIC:
            case OP_GET_GLOBAL_CALL: case OP_GET_GLOBAL: case OP_GET_METHOD: break;
            case OP_DUP:
                if (stk[pi][sp - 1] == 0) x_movsd_xx(a, OXMM(pi, sp), OXMM(pi, sp - 1));
                else if (stk[pi][sp - 1] == 1) {
                    x_mov_rm(a, RAX, RBP, c_stk_off(c, sp - 1));
                    x_mov_mr(a, RBP, c_stk_off(c, sp), RAX);
                    str_lit_atom[sp] = str_lit_atom[sp - 1];
                    stk_val_idx[sp] = stk_val_idx[sp - 1];
                }
                break;
            case OP_CONST:
                x_mov_ri64(a, RAX, c->ctx->consts[in->a]);
                x_movq_xr(a, OXMM(pi, sp), RAX);
                break;
            case OP_STR:
                x_mov_ri64(a, RAX, pv_tag(VK_STR, in->a));
                x_mov_mr(a, RBP, c_stk_off(c, sp), RAX);
                str_lit_atom[sp] = c->ctx->strs[in->a].atom;
                stk_val_idx[sp] = -1;
                break;
            case OP_TRUE: case OP_FALSE: case OP_NULL: case OP_UNDEF: {
                uint64_t v = (in->op == OP_TRUE) ? PV_TRUE : (in->op == OP_FALSE) ? PV_FALSE :
                             (in->op == OP_NULL) ? PV_NULL : PV_UNDEF;
                x_mov_ri64(a, RAX, v); x_mov_mr(a, RBP, c_stk_off(c, sp), RAX);
                str_lit_atom[sp] = -1; stk_val_idx[sp] = -1; break;
            }
            case OP_GET_LOCAL:
                if (in->a == p->arr_loc) { /* compile-time UK_ARR */ }
                else if (val_use[in->a]) {
                    x_mov_rm(a, RAX, RBP, c_loc_off(c, in->a));
                    x_mov_mr(a, RBP, c_stk_off(c, sp), RAX);
                    str_lit_atom[sp] = -1;
                    stk_val_idx[sp] = (int8_t)oloop_find_val_loc(p, in->a);
                } else if (in->a == p->int_loc) {
                    x_cvtsi2sd64(a, OXMM(pi, sp), R9);
                } else if (in->a == p->bound_loc) {
                    x_mov_rm(a, RAX, RBP, OLOOP_BOUND(c));
                    x_cvtsi2sd64(a, OXMM(pi, sp), RAX);
                } else {
                    oloop_load_num(c, OXMM(pi, sp), uloop_find_num(p, in->a));
                }
                break;
            case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                if (val_use[in->a]) {
                    int vi = oloop_find_val_loc(p, in->a);
                    x_mov_rm(a, RAX, RBP, c_stk_off(c, sp - 1));
                    x_mov_mr(a, RBP, c_loc_off(c, in->a), RAX);
                    if (vi >= 0) {
                        x_mov_ri64(a, RAX, 0);
                        x_mov_mr(a, RBP, OLOOP_VAL_PTR(c, vi), RAX);
                        val_valid_now[vi] = 0;
                        if (r10_val_idx == vi) r10_val_idx = -1;
                        for (int ci = 0; ci < 4; ci++) if (cse_vi[ci] == vi) { cse_vi[ci] = -1; cse_key[ci] = -1; }
                    }
                } else {
                    oloop_store_num(c, uloop_find_num(p, in->a), OXMM(pi, sp - 1));
                }
                break;
            case OP_INC_LOCAL:
                if (in->a == p->int_loc) x_add_ri(a, R9, 1);
                else {
                    int idx = uloop_find_num(p, in->a);
                    if (idx < 6) x_addsd(a, XMM8 + idx, XMM14);
                    else { x_movsd_xm(a, XMM7, RBP, uloop_extra_off(c, idx)); x_addsd(a, XMM7, XMM14); x_movsd_mx(a, RBP, uloop_extra_off(c, idx), XMM7); }
                }
                break;
            case OP_DEC_LOCAL: {
                int idx = uloop_find_num(p, in->a);
                if (idx < 6) x_addsd(a, XMM8 + idx, XMM15);
                else { x_movsd_xm(a, XMM7, RBP, uloop_extra_off(c, idx)); x_addsd(a, XMM7, XMM15); x_movsd_mx(a, RBP, uloop_extra_off(c, idx), XMM7); }
                break;
            }
            case OP_ADD_LOCAL_LOCAL: {
                int da = uloop_find_num(p, in->a);
                if (in->b == p->int_loc) x_cvtsi2sd64(a, XMM7, R9);
                else if (in->b == p->bound_loc) { x_mov_rm(a, RAX, RBP, OLOOP_BOUND(c)); x_cvtsi2sd64(a, XMM7, RAX); }
                else oloop_load_num(c, XMM7, uloop_find_num(p, in->b));
                if (da < 6) x_addsd(a, XMM8 + da, XMM7);
                else { x_movsd_xm(a, XMM6, RBP, uloop_extra_off(c, da)); x_addsd(a, XMM6, XMM7); x_movsd_mx(a, RBP, uloop_extra_off(c, da), XMM6); }
                break;
            }
            case OP_SUB_LOCAL_LOCAL: {
                int da = uloop_find_num(p, in->a);
                if (in->b == p->int_loc) x_cvtsi2sd64(a, XMM7, R9);
                else if (in->b == p->bound_loc) { x_mov_rm(a, RAX, RBP, OLOOP_BOUND(c)); x_cvtsi2sd64(a, XMM7, RAX); }
                else oloop_load_num(c, XMM7, uloop_find_num(p, in->b));
                if (da < 6) x_subsd(a, XMM8 + da, XMM7);
                else { x_movsd_xm(a, XMM6, RBP, uloop_extra_off(c, da)); x_subsd(a, XMM6, XMM7); x_movsd_mx(a, RBP, uloop_extra_off(c, da), XMM6); }
                break;
            }
            case OP_STEP: {
                int32_t target = next + (in->c >= 0 ? in->c : -in->c);
                if (in->b == p->int_loc && in->c > 0) x_add_ri(a, R9, 1);
                else {
                    int idx = uloop_find_num(p, in->b);
                    int dlt = in->c > 0 ? XMM14 : XMM15;
                    if (idx < 6) x_addsd(a, XMM8 + idx, dlt);
                    else { x_movsd_xm(a, XMM7, RBP, uloop_extra_off(c, idx)); x_addsd(a, XMM7, dlt); x_movsd_mx(a, RBP, uloop_extra_off(c, idx), XMM7); }
                }
                pc = target; continue;
            }
            case OP_GET_LOCAL_ELEM: {
                if (in->b == p->int_loc) {
                    x_cmp_rr(a, R9, RDI); O_BAIL(CC_AE, cur_bpc);
                    x_mov_rm_sib(a, RAX, RSI, R9, 3, 0);
                } else {
                    int ix = (in->b == p->bound_loc) ? -1 : uloop_find_num(p, in->b);
                    if (ix < 0) {
                        x_mov_rm(a, R10, RBP, OLOOP_BOUND(c));
                    } else {
                        oloop_load_num(c, XMM6, ix);
                        x_cvttsd2si64(a, R10, XMM6);
                        x_cvtsi2sd64(a, XMM7, R10);
                        x_ucomisd(a, XMM6, XMM7);
                        O_BAIL(CC_NE, cur_bpc); O_BAIL(CC_P, cur_bpc);
                    }
                    x_cmp_rr(a, R10, RDI); O_BAIL(CC_AE, cur_bpc);
                    x_mov_rm_sib(a, RAX, RSI, R10, 3, 0);
                }
                x_mov_ri64(a, R10, PV_HOLE); x_cmp_rr(a, RAX, R10); O_BAIL(CC_E, cur_bpc);
                if (hv >= 0) {
                    x_cmp_rm(a, RAX, RBP, c_loc_off(c, p->val_locs[hv]));
                    O_BAIL(CC_E, cur_bpc);
                }
                x_mov_mr(a, RBP, c_stk_off(c, sp), RAX);
                str_lit_atom[sp] = -1; stk_val_idx[sp] = -1; r10_val_idx = -1;
                break;
            }
            case OP_GET_ELEM: {
                int ix = OXMM(pi, sp - 1);
                x_cvttsd2si64(a, R10, ix);
                x_cvtsi2sd64(a, XMM7, R10);
                x_ucomisd(a, ix, XMM7);
                O_BAIL(CC_NE, cur_bpc); O_BAIL(CC_P, cur_bpc);
                x_cmp_rr(a, R10, RDI); O_BAIL(CC_AE, cur_bpc);
                x_mov_rm_sib(a, RAX, RSI, R10, 3, 0);
                x_mov_ri64(a, R10, PV_HOLE); x_cmp_rr(a, RAX, R10); O_BAIL(CC_E, cur_bpc);
                if (hv >= 0) {
                    x_cmp_rm(a, RAX, RBP, c_loc_off(c, p->val_locs[hv]));
                    O_BAIL(CC_E, cur_bpc);
                }
                x_mov_mr(a, RBP, c_stk_off(c, sp - 2), RAX);
                str_lit_atom[sp - 2] = -1; stk_val_idx[sp - 2] = -1; r10_val_idx = -1;
                break;
            }
            case OP_GET_LOCAL_PROP:
                if (in->a == p->arr_loc && in->b == c->ctx->a_length) {
                    x_cvtsi2sd64(a, OXMM(pi, sp), RDI);
                } else {
                    int want_val = oloop_prop_wants_val(insns, c->clen, next, val_use);
                    int vi = oloop_find_val_loc(p, in->a);
                    if (hv >= 0 && vi == hv && !want_val) {
                        int hk = -1;
                        for (int k = 0; k < p->oloop_nhoist; k++) if (p->oloop_hkeys[k] == in->b) { hk = k; break; }
                        x_movsd_xm(a, OXMM(pi, sp), RBP, OLOOP_HV_VAL(c, hk));
                    } else if (!want_val && vi >= 0) {
                        int hit = -1;
                        for (int ci = 0; ci < 4; ci++) if (cse_vi[ci] == vi && cse_key[ci] == in->b) { hit = ci; break; }
                        if (hit >= 0) {
                            x_movsd_xm(a, OXMM(pi, sp), RBP, OLOOP_CSE_VAL(c, hit));
                        } else {
                            int kv = (r10_val_idx == vi && val_valid_now[vi]) ? 2 : (val_valid_now[vi] ? 1 : 0);
                            oloop_emit_prop_get(c, c_loc_off(c, in->a), vi, kv, in->b, 1, 0, bails, &nbails, 1024, cur_bpc);
                            val_valid_now[vi] = 1; r10_val_idx = vi;
                            x_movq_xr(a, OXMM(pi, sp), RAX);
                            int slot = cse_next & 3; cse_next++;
                            cse_vi[slot] = (int8_t)vi; cse_key[slot] = in->b;
                            x_mov_mr(a, RBP, OLOOP_CSE_VAL(c, slot), RAX);
                        }
                    } else {
                        int kv = (vi >= 0 && r10_val_idx == vi && val_valid_now[vi]) ? 2 : ((vi >= 0 && val_valid_now[vi]) ? 1 : 0);
                        oloop_emit_prop_get(c, c_loc_off(c, in->a), vi, kv, in->b, !want_val, 0, bails, &nbails, 1024, cur_bpc);
                        if (vi >= 0) { val_valid_now[vi] = 1; r10_val_idx = vi; } else r10_val_idx = -1;
                        if (want_val) { x_mov_mr(a, RBP, c_stk_off(c, sp), RAX); str_lit_atom[sp] = -1; stk_val_idx[sp] = -1; }
                        else          x_movq_xr(a, OXMM(pi, sp), RAX);
                    }
                }
                break;
            case OP_GET_PROP: {
                int want_val = oloop_prop_wants_val(insns, c->clen, next, val_use);
                int vi = stk_val_idx[sp - 1];
                int is_rmw = rmw_get[pi] ? 1 : 0;
                if (hv >= 0 && vi == hv && !want_val && is_rmw) {
                    int hk = -1;
                    for (int k = 0; k < p->oloop_nhoist; k++) if (p->oloop_hkeys[k] == in->a) { hk = k; break; }
                    x_movsd_xm(a, OXMM(pi, sp - 1), RBP, OLOOP_HV_VAL(c, hk));
                } else {
                    int kv = (vi >= 0 && r10_val_idx == vi && val_valid_now[vi]) ? 2 : ((vi >= 0 && val_valid_now[vi]) ? 1 : 0);
                    oloop_emit_prop_get(c, c_stk_off(c, sp - 1), vi, kv, in->a, !want_val, is_rmw, bails, &nbails, 1024, cur_bpc);
                    if (vi >= 0) { val_valid_now[vi] = 1; r10_val_idx = vi; } else r10_val_idx = -1;
                    if (want_val) { x_mov_mr(a, RBP, c_stk_off(c, sp - 1), RAX); str_lit_atom[sp - 1] = -1; stk_val_idx[sp - 1] = -1; }
                    else          x_movq_xr(a, OXMM(pi, sp - 1), RAX);
                }
                break;
            }
            case OP_SET_PROP_POP: {
                for (int ci = 0; ci < 4; ci++) if (cse_key[ci] == in->a) { cse_vi[ci] = -1; cse_key[ci] = -1; }
                if (rmw_set[pi]) {
                    if (rmw_set_hv[pi] >= 0) {
                        x_movsd_mx(a, RBP, OLOOP_HV_VAL(c, rmw_set_hv[pi]), OXMM(pi, sp - 1));
                    } else {
                        x_mov_rm(a, R11, RBP, OLOOP_RMW_PTR(c));
                        x_box_f64_canon(a, RDX, OXMM(pi, sp - 1));
                        x_mov_mr(a, R11, (int32_t)offsetof(GsProp, v), RDX);
                    }
                } else {
                    int vi = stk_val_idx[sp - 2];
                    int kv = (vi >= 0 && r10_val_idx == vi && val_valid_now[vi]) ? 2 : ((vi >= 0 && val_valid_now[vi]) ? 1 : 0);
                    oloop_emit_prop_set(c, c_stk_off(c, sp - 2), vi, kv, in->a, OXMM(pi, sp - 1), bails, &nbails, 1024, pc);
                    if (vi >= 0) { val_valid_now[vi] = 1; r10_val_idx = vi; } else r10_val_idx = -1;
                }
                break;
            }
            case OP_CALL: {
                int ci_idx = -1;
                for (int k = 0; k < p->ncalls; k++) if (p->calls[k].call_pc == pc) { ci_idx = k; break; }
                int32_t argc = in->a;
                int32_t fn_sp = sp - argc - 2;
                if (p->calls[ci_idx].kind == 4) {
                    int rx = OXMM(pi, fn_sp);
                    int64_t nid = p->calls[ci_idx].ctmpl;
                    if (nid == 606)      x_sqrtsd(a, rx, rx);
                    else if (nid == 601) x_roundsd(a, rx, rx, 0x09);
                    else if (nid == 602) x_roundsd(a, rx, rx, 0x0A);
                    else if (nid == 604) x_roundsd(a, rx, rx, 0x0B);
                    else if (nid == 600) { x_movq_rx(a, RAX, rx); x_btr64_ri(a, RAX, 63); x_movq_xr(a, rx, RAX); }
                } else {
                    int32_t arg_xsp[4] = {0, 0, 0, 0};
                    int live_x = 0;
                    for (int k = 0; k < fn_sp; k++) if (stk[pi][k] == 0) live_x++;
                    arg_xsp[3] = live_x;
                    int cur_ax = live_x;
                    for (int k = 0; k < argc; k++) {
                        if (stk[pi][fn_sp + 2 + k] == 0) arg_xsp[k] = cur_ax++;
                    }
                    oloop_emit_callee(c, p, ci_idx, fn_sp, arg_xsp, bails, &nbails, 1024, head);
                    r10_val_idx = -1;
                }
                str_lit_atom[fn_sp] = -1; stk_val_idx[fn_sp] = -1;
                break;
            }
            case OP_ADD: x_addsd(a, OXMM(pi, sp - 2), OXMM(pi, sp - 1)); break;
            case OP_SUB: x_subsd(a, OXMM(pi, sp - 2), OXMM(pi, sp - 1)); break;
            case OP_MUL: x_mulsd(a, OXMM(pi, sp - 2), OXMM(pi, sp - 1)); break;
            case OP_DIV: x_divsd(a, OXMM(pi, sp - 2), OXMM(pi, sp - 1)); break;
            case OP_NEG:
                x_mov_ri64(a, RAX, 0x8000000000000000ULL); x_movq_xr(a, XMM7, RAX);
                x_xorpd_xx(a, OXMM(pi, sp - 1), XMM7); break;
            case OP_INC: x_addsd(a, OXMM(pi, sp - 1), XMM14); break;
            case OP_DEC: x_addsd(a, OXMM(pi, sp - 1), XMM15); break;
            case OP_MOD: {
                int sa = OXMM(pi, sp - 2), sb = OXMM(pi, sp - 1);
                x_cvttsd2si64(a, RAX, sa); x_cvtsi2sd64(a, XMM7, RAX);
                x_ucomisd(a, sa, XMM7); O_BAIL(CC_NE, cur_bpc); O_BAIL(CC_P, cur_bpc);
                x_mov_ri64(a, R11, 0x7FFFFFFFULL); x_cmp_rr(a, RAX, R11); O_BAIL(CC_A, cur_bpc);
                x_cvttsd2si64(a, RCX, sb); x_cvtsi2sd64(a, XMM7, RCX);
                x_ucomisd(a, sb, XMM7); O_BAIL(CC_NE, cur_bpc); O_BAIL(CC_P, cur_bpc);
                x_test_rr(a, RCX, RCX); O_BAIL(CC_LE, cur_bpc);
                x_cmp_rr(a, RCX, R11); O_BAIL(CC_A, cur_bpc);
                x_cdq(a); x_idiv32(a, RCX); x_cvtsi2sd32(a, sa, RDX);
                r10_val_idx = -1;
                break;
            }
            case OP_BAND: case OP_BOR: case OP_BXOR: case OP_SHL: case OP_SAR: case OP_SHR: {
                int sa = OXMM(pi, sp - 2), sb = OXMM(pi, sp - 1);
                x_cvttsd2si64(a, RAX, sa); x_mov_ri64(a, R11, 0x8000000000000000ULL);
                x_cmp_rr(a, RAX, R11); O_BAIL(CC_E, cur_bpc);
                x_cvttsd2si64(a, RCX, sb); x_cmp_rr(a, RCX, R11); O_BAIL(CC_E, cur_bpc);
                if (in->op == OP_BAND)      { x_and32_rr(a, RAX, RCX); x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_BOR)  { x_or32_rr(a, RAX, RCX);  x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_BXOR) { x_xor32_rr(a, RAX, RCX); x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_SHL)  { x_shl32_cl(a, RAX);      x_movsxd_rr(a, RAX, RAX); }
                else if (in->op == OP_SAR)  { x_sar32_cl(a, RAX);      x_movsxd_rr(a, RAX, RAX); }
                else                        { x_shr32_cl(a, RAX); }
                x_cvtsi2sd64(a, sa, RAX);
                r10_val_idx = -1;
                break;
            }
            case OP_LT_LEN_JF:
                if (in->a == p->int_loc) { x_cmp_rr(a, R9, RDI); O_BRANCH(CC_AE, in->c); }
                else { x_cvtsi2sd64(a, XMM7, RDI); oloop_load_num(c, XMM6, uloop_find_num(p, in->a)); x_ucomisd(a, XMM7, XMM6); O_BRANCH(CC_BE, in->c); }
                break;
            case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF:
                if (in->a == p->int_loc && in->b == p->bound_loc) {
                    x_cmp_rm(a, R9, RBP, OLOOP_BOUND(c));
                    O_BRANCH(in->op == OP_LT_LOCAL_JF ? CC_GE : CC_G, in->c);
                } else {
                    if (in->a == p->int_loc) x_cvtsi2sd64(a, XMM6, R9);
                    else if (in->a == p->bound_loc) { x_mov_rm(a, RAX, RBP, OLOOP_BOUND(c)); x_cvtsi2sd64(a, XMM6, RAX); }
                    else oloop_load_num(c, XMM6, uloop_find_num(p, in->a));
                    if (in->b == p->int_loc) x_cvtsi2sd64(a, XMM7, R9);
                    else if (in->b == p->bound_loc) { x_mov_rm(a, RAX, RBP, OLOOP_BOUND(c)); x_cvtsi2sd64(a, XMM7, RAX); }
                    else oloop_load_num(c, XMM7, uloop_find_num(p, in->b));
                    x_ucomisd(a, XMM7, XMM6);
                    O_BRANCH(in->op == OP_LT_LOCAL_JF ? CC_BE : CC_B, in->c);
                }
                break;
            case OP_LT_IMM_JF:
                if (in->a == p->int_loc) { x_cmp_ri(a, R9, in->b); O_BRANCH(CC_GE, in->c); }
                else { x_mov_ri64(a, RAX, pv_from_f64((double)in->b)); x_movq_xr(a, XMM7, RAX);
                       oloop_load_num(c, XMM6, uloop_find_num(p, in->a));
                       x_ucomisd(a, XMM7, XMM6); O_BRANCH(CC_BE, in->c); }
                break;
            case OP_GT_IMM_JF:
                x_mov_ri64(a, RAX, pv_from_f64((double)in->b)); x_movq_xr(a, XMM7, RAX);
                if (in->a == p->int_loc) x_cvtsi2sd64(a, XMM6, R9);
                else oloop_load_num(c, XMM6, uloop_find_num(p, in->a));
                x_ucomisd(a, XMM6, XMM7); O_BRANCH(CC_BE, in->c);
                break;
            case OP_LT: case OP_LE: case OP_GT: case OP_GE: {
                int sa = OXMM(pi, sp - 2), sb = OXMM(pi, sp - 1);
                int f_cc, t_cc;
                if (in->op == OP_LT)      { x_ucomisd(a, sb, sa); f_cc = CC_BE; t_cc = CC_A; }
                else if (in->op == OP_LE) { x_ucomisd(a, sb, sa); f_cc = CC_B;  t_cc = CC_AE; }
                else if (in->op == OP_GT) { x_ucomisd(a, sa, sb); f_cc = CC_BE; t_cc = CC_A; }
                else                      { x_ucomisd(a, sa, sb); f_cc = CC_B;  t_cc = CC_AE; }
                if (next <= tail && !insns[next].is_target && (insns[next].op == OP_JF || insns[next].op == OP_JT)) {
                    O_BRANCH(insns[next].op == OP_JF ? f_cc : t_cc, insns[next].a);
                    pc = next + insns[next].len; continue;
                } else {
                    size_t jf = x_jcc_rel32(a, f_cc);
                    x_mov_ri64(a, RAX, PV_TRUE); size_t jd = x_jmp_rel32(a);
                    x_patch_rel32(a, jf, a->len); x_mov_ri64(a, RAX, PV_FALSE);
                    x_patch_rel32(a, jd, a->len);
                    x_mov_mr(a, RBP, c_stk_off(c, sp - 2), RAX);
                    str_lit_atom[sp - 2] = -1;
                }
                break;
            }
            case OP_SEQ: case OP_SNE: {
                int neg = (in->op == OP_SNE);
                int fused = (next <= tail && !insns[next].is_target && (insns[next].op == OP_JF || insns[next].op == OP_JT));
                int eq_jumps = fused ? ((insns[next].op == OP_JT) ^ neg) : 0;
                int32_t ftgt = fused ? insns[next].a : 0;
                if (stk[pi][sp - 1] == 0) {
                    int sa = OXMM(pi, sp - 2), sb = OXMM(pi, sp - 1);
                    x_ucomisd(a, sa, sb);
                    if (fused) {
                        if (eq_jumps) { size_t jn = x_jcc_rel32(a, CC_P); O_BRANCH(CC_E, ftgt); x_patch_rel32(a, jn, a->len); }
                        else { O_BRANCH(CC_P, ftgt); O_BRANCH(CC_NE, ftgt); }
                        pc = next + insns[next].len; continue;
                    } else {
                        size_t j1 = x_jcc_rel32(a, CC_P), j2 = x_jcc_rel32(a, CC_NE);
                        x_mov_ri64(a, RAX, neg ? PV_FALSE : PV_TRUE); size_t jd = x_jmp_rel32(a);
                        size_t nf = a->len; x_patch_rel32(a, j1, nf); x_patch_rel32(a, j2, nf);
                        x_mov_ri64(a, RAX, neg ? PV_TRUE : PV_FALSE);
                        x_patch_rel32(a, jd, a->len);
                        x_mov_mr(a, RBP, c_stk_off(c, sp - 2), RAX);
                    }
                } else {
                    r10_val_idx = -1;
                    x_mov_rm(a, RAX, RBP, c_stk_off(c, sp - 2));
                    x_mov_rm(a, RDX, RBP, c_stk_off(c, sp - 1));
                    int32_t lat = str_lit_atom[sp - 1];
                    x_cmp_rr(a, RAX, RDX);
                    size_t j_eq1 = x_jcc_rel32(a, CC_E);
                    size_t j_neq1 = 0, j_eq2 = 0, j_neq2 = 0;
                    if (lat >= 0) {
                        x_mov_rr(a, R10, RAX); x_shr_ri(a, R10, 32);
                        x_cmp32_ri(a, R10, (int32_t)HI_TAG_STR);
                        j_neq1 = x_jcc_rel32(a, CC_NE);
                        x_mov32_rr(a, R10, RAX);
                        x_imul_rri(a, R10, R10, (int32_t)sizeof(GsStr));
                        x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, strs));
                        x_movsxd_rm_sib(a, R10, R11, R10, 0, (int32_t)offsetof(GsStr, atom));
                        x_test_rr(a, R10, R10);
                        O_BAIL(CC_S, cur_bpc);
                        x_cmp32_ri(a, R10, lat);
                        j_eq2 = x_jcc_rel32(a, CC_E);
                        j_neq2 = x_jmp_rel32(a);
                    } else {
                        x_cmp_rr(a, RAX, R8); O_BAIL(CC_B, cur_bpc);
                        x_cmp_rr(a, RDX, R8); O_BAIL(CC_B, cur_bpc);
                        x_mov_rr(a, R10, RAX); x_shr_ri(a, R10, 32);
                        x_cmp32_ri(a, R10, (int32_t)HI_TAG_STR); O_BAIL(CC_E, cur_bpc);
                        x_cmp32_ri(a, R10, (int32_t)HI_TAG_BIG); O_BAIL(CC_E, cur_bpc);
                        j_neq1 = x_jmp_rel32(a);
                    }
                    size_t eq_lbl = a->len;
                    x_patch_rel32(a, j_eq1, eq_lbl);
                    if (lat >= 0) x_patch_rel32(a, j_eq2, eq_lbl);
                    if (fused) {
                        if (eq_jumps) {
                            size_t jp = x_jmp_rel32(a);
                            if (ftgt >= head && ftgt <= tail) ufix[nufix++] = (Fixup){ jp, ftgt };
                            else stubs[nstubs++] = (ULoopStub){ jp, ftgt, 0, 0 };
                        }
                        size_t j_sd = x_jmp_rel32(a);
                        size_t neq_lbl = a->len;
                        x_patch_rel32(a, j_neq1, neq_lbl);
                        if (lat >= 0) x_patch_rel32(a, j_neq2, neq_lbl);
                        if (!eq_jumps) {
                            size_t jp = x_jmp_rel32(a);
                            if (ftgt >= head && ftgt <= tail) ufix[nufix++] = (Fixup){ jp, ftgt };
                            else stubs[nstubs++] = (ULoopStub){ jp, ftgt, 0, 0 };
                        }
                        x_patch_rel32(a, j_sd, a->len);
                        pc = next + insns[next].len; continue;
                    } else {
                        x_mov_ri64(a, RAX, neg ? PV_FALSE : PV_TRUE);
                        size_t j_sd = x_jmp_rel32(a);
                        size_t neq_lbl = a->len;
                        x_patch_rel32(a, j_neq1, neq_lbl);
                        if (lat >= 0) x_patch_rel32(a, j_neq2, neq_lbl);
                        x_mov_ri64(a, RAX, neg ? PV_TRUE : PV_FALSE);
                        x_patch_rel32(a, j_sd, a->len);
                        x_mov_mr(a, RBP, c_stk_off(c, sp - 2), RAX);
                        str_lit_atom[sp - 2] = -1;
                    }
                }
                break;
            }
            case OP_JF: case OP_JT: case OP_JF_KEEP: case OP_JT_KEEP: {
                r10_val_idx = -1;
                x_mov_rm(a, RAX, RBP, c_stk_off(c, sp - 1));
                size_t jps[4]; int njp = 0;
                oloop_emit_val_cond(a, (in->op == OP_JT || in->op == OP_JT_KEEP), jps, &njp, bails, &nbails, 1024, cur_bpc);
                for (int k = 0; k < njp; k++) {
                    if (in->a >= head && in->a <= tail) ufix[nufix++] = (Fixup){ jps[k], in->a };
                    else stubs[nstubs++] = (ULoopStub){ jps[k], in->a, 0, 0 };
                }
                break;
            }
            case OP_JMP: case OP_REDUCE: case OP_REDUCE_RESULT: case OP_SCAN: case OP_SCAN_RESULT: {
                int32_t tgt = uloop_backedge_target(c->ctx, in);
                if (tgt >= head && tgt <= tail) ufix[nufix++] = (Fixup){ x_jmp_rel32(a), tgt };
                else stubs[nstubs++] = (ULoopStub){ x_jmp_rel32(a), tgt, 0, 0 };
                break;
            }
        }
        pc += in->len;
    }
    #undef OXMM
    #undef O_BRANCH
    #undef O_BAIL

    for (size_t i = 0; i < nufix; i++) x_patch_rel32(a, ufix[i].patch_at, ulpcs[ufix[i].target_pc - head]);

    /* Per-PC exact bailout stubs (grouped by target_pc so each bailing PC gets 1 compact stub!) */
    int32_t uniq_pcs[256];
    size_t nuniq = 0;
    for (size_t i = 0; i < nbails; i++) {
        int32_t tpc = bails[i].target_pc;
        int found = 0;
        for (size_t j = 0; j < nuniq; j++) if (uniq_pcs[j] == tpc) { found = 1; break; }
        if (!found && nuniq < 256) uniq_pcs[nuniq++] = tpc;
    }
    size_t *bpatches = (size_t *)malloc((nuniq + 1) * sizeof(size_t));
    int32_t *bpcs = (int32_t *)malloc((nuniq + 1) * sizeof(int32_t));
    size_t nb = 0;
    for (size_t u = 0; u < nuniq; u++) {
        int32_t tpc = uniq_pcs[u];
        int32_t tpi = tpc - head;
        size_t blbl = a->len;
        for (size_t i = 0; i < nbails; i++) {
            if (bails[i].target_pc == tpc) x_patch_rel32(a, bails[i].patch_at, blbl);
        }
        /* Spill live-in or already-defined numeric locals */
        uint16_t dm = must_def[tpi];
        for (int i = 0; i < p->nnum; i++) {
            if (!p->oloop_num_live_in[i] && !((dm >> i) & 1u)) continue;
            if (i < 6) x_box_f64_canon(a, RAX, XMM8 + i);
            else { x_movsd_xm(a, XMM7, RBP, uloop_extra_off(c, i)); x_box_f64_canon(a, RAX, XMM7); }
            x_mov_mr(a, RBP, c_loc_off(c, p->num_locs[i]), RAX);
        }
        if (p->int_loc >= 0) {
            x_cvtsi2sd64(a, XMM7, R9);
            x_movq_rx(a, RAX, XMM7);
            x_mov_mr(a, RBP, c_loc_off(c, p->int_loc), RAX);
        }
        /* Write back hoisted val_loc written props before bailing */
        if (hv >= 0) {
            for (int hk = 0; hk < p->oloop_nhoist; hk++) {
                if (!p->oloop_hwritten[hk]) continue;
                x_mov_rm(a, R10, RBP, OLOOP_HV_PTR(c, hk));
                x_movsd_xm(a, XMM7, RBP, OLOOP_HV_VAL(c, hk));
                x_box_f64_canon(a, RAX, XMM7);
                x_mov_mr(a, R10, (int32_t)offsetof(GsProp, v), RAX);
            }
        }
        /* Spill operand stack [0..sp) according to stk[tpi] */
        int32_t tsp = insns[tpc].vsp;
        int xk = 0;
        for (int32_t s = 0; s < tsp; s++) {
            uint8_t k = stk[tpi][s];
            if (k == 0) {
                x_box_f64_canon(a, RAX, XMM0 + xk);
                x_mov_mr(a, RBP, c_stk_off(c, s), RAX);
                xk++;
            } else if (k == 2) {
                x_mov_rm(a, RAX, RBP, c_loc_off(c, p->arr_loc));
                x_mov_mr(a, RBP, c_stk_off(c, s), RAX);
            }
        }
        bpatches[nb] = x_jmp_rel32(a);
        bpcs[nb] = tpc;
        nb++;
    }
    /* Normal loop exits: write back hoisted val_loc props + spill ONLY live-in/used-outside num_locs + int_loc */
    for (size_t i = 0; i < nstubs; i++) {
        x_patch_rel32(a, stubs[i].patch_at, a->len);
        if (hv >= 0) {
            for (int hk = 0; hk < p->oloop_nhoist; hk++) {
                if (!p->oloop_hwritten[hk]) continue;
                x_mov_rm(a, R10, RBP, OLOOP_HV_PTR(c, hk));
                x_movsd_xm(a, XMM7, RBP, OLOOP_HV_VAL(c, hk));
                x_box_f64_canon(a, RAX, XMM7);
                x_mov_mr(a, R10, (int32_t)offsetof(GsProp, v), RAX);
            }
        }
        for (int k = 0; k < p->nnum; k++) {
            if (!p->oloop_num_live_in[k]) continue;
            if (k < 6) x_box_f64_canon(a, RAX, XMM8 + k);
            else { x_movsd_xm(a, XMM7, RBP, uloop_extra_off(c, k)); x_box_f64_canon(a, RAX, XMM7); }
            x_mov_mr(a, RBP, c_loc_off(c, p->num_locs[k]), RAX);
        }
        if (p->int_loc >= 0) {
            x_cvtsi2sd64(a, XMM7, R9);
            x_movq_rx(a, RAX, XMM7);
            x_mov_mr(a, RBP, c_loc_off(c, p->int_loc), RAX);
        }
        c_add_fixup(c, x_jmp_rel32(a), stubs[i].target_pc);
    }

    *out_bail_patches = bpatches;
    *out_bail_pcs = bpcs;
    *out_nbails = nb;
    for (size_t i = 0; i < npf; i++) out_prefail[i] = prefails[i];
    *out_nprefail = npf;

    free(ulpcs); free(ufix); free(stubs); free(bails);
    return 1;
}

/* -------------------------------------------------------------------------
 * Tier-2 Feedback-Driven Loop OSR Helper & Main Template Compiler
 * ------------------------------------------------------------------------- */
static int jit_compile_template_ex(JitCtx *ctx, int64_t tmpl, int32_t osr_head,
                                   const int32_t *fb_pcs, JitCallIC *const *fb_ics, int32_t n_fb);

#define MID_AT(off_) (*(uint64_t *)(rbp + (off_)))
/* Fill the frame at `rbp` from the interpreter's frame, and answer where to go on. */
static void *jit_h_mid_in(JitCtx *ctx, uint8_t *rbp, int64_t tmpl) {
    const JitFunc *jf = &ctx->funcs[tmpl];
    MID_AT(OFF_CUR_ENV) = (uint64_t)ctx->mid_env;
    MID_AT(OFF_ENTRY_ENV) = (uint64_t)ctx->mid_entry_env;
    MID_AT(OFF_OSR_CTR) = 64;
    MID_AT(jf->off_mid) = (uint64_t)(ctx->mid_env_start + 1);
    const uint64_t *locals = ctx->env_vals + ctx->mid_env_start;
    for (int32_t s = 0; s < jf->nslots; s++) MID_AT(jf->off_locals - 8 * (s + 1)) = locals[s];
    const uint64_t *v = ctx->mid_vals;
    for (int64_t i = 0; i < ctx->mid_nstack; i++) MID_AT(jf->off_vstack - 8 * (i + 1)) = *v++;
    if (jf->off_handlers != 0) {
        MID_AT(OFF_HP) = (uint64_t)ctx->mid_ntry;
        for (int64_t h = 0; h < ctx->mid_ntry; h++, v += 3) {
            int64_t rec = jf->off_handlers - 24 * h;
            MID_AT(rec - 8) = v[0];
            MID_AT(rec - 24) = v[1];
            MID_AT(rec - 16) = v[2];
        }
    }
    return ctx->mid_target;
}

/* Let the interpreter run the rest of a frame that began here, as if it was called from
 * here. That one can free memory while it runs. Answers what the frame returns. */
static uint64_t jit_h_finish(JitCtx *ctx, uint8_t *rbp, const JitFunc *jf, int64_t pc, int64_t nstack) {
    int64_t ntry = jf->off_handlers != 0 ? (int64_t)MID_AT(OFF_HP) : 0;
    ctx->mid_want_out = 0;
    if (3 + nstack + 3 * ntry > 64) return JIT_OSR_SKIP;
    int64_t caller = (int64_t)MID_AT(OFF_PREV_TMPL);
    if (caller >= 0 && caller < ctx->funcs_cap) ctx->funcs[caller].calls_finisher = 1;
    int64_t env = (int64_t)MID_AT(OFF_CUR_ENV), entry_env = (int64_t)MID_AT(OFF_ENTRY_ENV);
    int32_t nslots = jf->nslots, off_locals = jf->off_locals, off_vstack = jf->off_vstack, off_handlers = jf->off_handlers;
    if (nslots >= 0) {
        env = jit_h_env_push(ctx, -1, nslots); /* the one around it may not be in the frame, Goose adds it */
        entry_env = -1;
        uint64_t *locals = ctx->env_vals + ctx->envs[env].start;
        for (int32_t s = 0; s < nslots; s++) locals[s] = MID_AT(off_locals - 8 * (s + 1));
    }
    uint64_t *v = ctx->fibers[ctx->fiber_depth - 1].args_out;
    int64_t argc = (int64_t)MID_AT(OFF_ARGC);
    *v++ = argc > 0 ? MID_AT(OFF_ARG0) : PV_UNDEF;
    *v++ = argc > 1 ? MID_AT(OFF_ARG1) : PV_UNDEF;
    *v++ = argc > 2 ? MID_AT(OFF_ARG2) : PV_UNDEF;
    for (int64_t i = 0; i < nstack; i++) *v++ = MID_AT(off_vstack - 8 * (i + 1));
    for (int64_t h = 0; h < ntry; h++, v += 3) {
        int64_t rec = off_handlers - 24 * h;
        v[0] = MID_AT(rec - 8);
        v[1] = MID_AT(rec - 24);
        v[2] = nslots >= 0 ? (uint64_t)env : MID_AT(rec - 16);
    }
    return jit_yield(ctx, JIT_REQ_FINISH, (int64_t)MID_AT(OFF_THIS), pc, env, entry_env, nstack, ntry, NULL, NULL);
}

/* At the loop head `pc`: give the frame at `rbp` back if it came from the interpreter.
 * Answers what to return from the frame, or JIT_OSR_SKIP to go on. */
static uint64_t jit_h_mid_out(JitCtx *ctx, uint8_t *rbp, int64_t tmpl, int64_t pc, int64_t nstack) {
    const JitFunc *jf = &ctx->funcs[tmpl];
    if (jf->off_mid == 0) return JIT_OSR_SKIP; /* its code was dropped meanwhile */
    int64_t mark = (int64_t)MID_AT(jf->off_mid);
    if (mark == 0) return ctx->mid_want_out == 2 ? jit_h_finish(ctx, rbp, jf, pc, nstack) : JIT_OSR_SKIP;
    ctx->mid_want_out = 0;
    uint64_t *locals = ctx->env_vals + (mark - 1);
    for (int32_t s = 0; s < jf->nslots; s++) locals[s] = MID_AT(jf->off_locals - 8 * (s + 1));
    uint64_t *v = ctx->mid_vals;
    for (int64_t i = 0; i < nstack; i++) *v++ = MID_AT(jf->off_vstack - 8 * (i + 1));
    int64_t ntry = jf->off_handlers != 0 ? (int64_t)MID_AT(OFF_HP) : 0;
    for (int64_t h = 0; h < ntry; h++, v += 3) {
        int64_t rec = jf->off_handlers - 24 * h;
        v[0] = MID_AT(rec - 8);
        v[1] = MID_AT(rec - 24);
        v[2] = MID_AT(rec - 16);
    }
    ctx->mid_nstack = nstack;
    ctx->mid_ntry = ntry;
    ctx->mid_pc = pc;
    ctx->mid_env = jf->nslots >= 0 ? -1 : (int64_t)MID_AT(OFF_CUR_ENV);
    return JIT_MID_EXIT;
}
#undef MID_AT

static uint64_t jit_h_osr(JitCtx *ctx, int64_t tmpl, int32_t osr_head,
                          int64_t fobj, uint64_t this_pv, int64_t outer_env,
                          const uint64_t *locals_base) {
    JitFunc *jf = jit_ensure_func(ctx, tmpl);
    if (!jf) return JIT_OSR_SKIP;
    if (jf->osr_status == 1 && jf->osr_pc == osr_head && jf->osr_entry) {
        return es_jit_call_osr(ctx, jf->osr_entry, fobj, this_pv, outer_env, locals_base);
    }
    if (jf->osr_status == -1 || jf->ncalls <= 0) return JIT_OSR_SKIP;

    /* Check if at least one live CallIC recorded a monomorphic inlinable callee! */
    int found_inlinable = 0;
    for (int32_t i = 0; i < jf->ncalls; i++) {
        JitCallIC *ic = jf->call_ics[i];
        if (ic && ic->tmpl >= 0 && jit_can_inline_callee(ctx, ic->tmpl, NULL)) {
            found_inlinable = 1;
            break;
        }
    }
    if (!found_inlinable) {
        jf->osr_status = -1;
        return JIT_OSR_SKIP;
    }

    if (!jit_compile_template_ex(ctx, tmpl, osr_head, jf->call_pcs, jf->call_ics, jf->ncalls) ||
        !jf->osr_entry) {
        jf->osr_status = -1;
        return JIT_OSR_SKIP;
    }
    return es_jit_call_osr(ctx, jf->osr_entry, fobj, this_pv, outer_env, locals_base);
}

static int jit_compile_template(JitCtx *ctx, int64_t tmpl) {
    return jit_compile_template_ex(ctx, tmpl, -1, NULL, NULL, 0);
}

static int jit_tmpl_has_iframe_str(JitCtx *ctx, int64_t tmpl, int depth) {
    if (tmpl < 0 || tmpl >= ctx->tmpls_len || depth > 2) return 0;
    const GsTmpl *tm = &ctx->tmpls[tmpl];
    int32_t clen = tm->code_len, cstart = tm->code_start;
    for (int32_t pc = 0; pc < clen; ) {
        uint16_t op = ctx->code[cstart + pc];
        int ar = op_arity(op);
        if (pc + 1 + ar > clen) break;
        if (op == OP_STR) {
            int32_t sid = decode_op(ctx, cstart + pc + 1);
            if (sid >= 0 && ctx->strs[sid].len == 6) {
                const uint16_t *u = ctx->units + ctx->strs[sid].start;
                if ((u[0] | 32) == 'i' && (u[1] | 32) == 'f' && (u[2] | 32) == 'r' &&
                    (u[3] | 32) == 'a' && (u[4] | 32) == 'm' && (u[5] | 32) == 'e') return 1;
            }
        } else if (op == OP_CLOSURE && depth < 2) {
            int32_t child = decode_op(ctx, cstart + pc + 1);
            if (jit_tmpl_has_iframe_str(ctx, child, depth + 1)) return 1;
        }
        pc += 1 + ar;
    }
    return 0;
}

static int jit_compile_body(JitCtx *ctx, int64_t tmpl, int32_t osr_head,
                            const int32_t *fb_pcs, JitCallIC *const *fb_ics, int32_t n_fb);
/* Note the highest template the code depends on, its own or an inlined one. */
static int jit_compile_template_ex(JitCtx *ctx, int64_t tmpl, int32_t osr_head,
                                   const int32_t *fb_pcs, JitCallIC *const *fb_ics, int32_t n_fb) {
    int64_t outer = ctx->uses_tmpl;
    ctx->uses_tmpl = tmpl;
    int ok = jit_compile_body(ctx, tmpl, osr_head, fb_pcs, fb_ics, n_fb);
    JitFunc *jf = jit_ensure_func(ctx, tmpl);
    if (jf && jf->uses_tmpl < ctx->uses_tmpl) jf->uses_tmpl = ctx->uses_tmpl;
    if (ctx->uses_tmpl < outer) ctx->uses_tmpl = outer;
    return ok;
}
static int jit_compile_body(JitCtx *ctx, int64_t tmpl, int32_t osr_head,
                            const int32_t *fb_pcs, JitCallIC *const *fb_ics, int32_t n_fb) {
    int is_tier2 = (osr_head >= 0);
    JitFunc *jf = jit_ensure_func(ctx, tmpl);
    if (!jf) return 0;
    if (!is_tier2) {
        if (jf->status == 1) return 1;
        if (jf->status == -1) return 0;
    }
    if (ctx->disabled || !jit_init_arenas(ctx) || !jit_ensure_ic_pools(ctx)) return 0;

    const GsTmpl *tm = &ctx->tmpls[tmpl];
    if ((tm->flags & (TF_GEN | TF_ASYNC | TF_DERIVED)) != 0 || tm->code_len <= 0 || tm->code_len > 32768) {
        jf->status = -1;
        return 0;
    }

    int32_t clen = tm->code_len;
    int32_t cstart = tm->code_start;
    size_t need_insns = (size_t)(clen + 1);
    if (need_insns > ctx->scratch_insns_cap) {
        size_t ncap = ctx->scratch_insns_cap ? ctx->scratch_insns_cap * 2 : 512;
        while (ncap < need_insns) ncap *= 2;
        void *p = realloc(ctx->scratch_insns, ncap * sizeof(DecInsn));
        if (!p) return 0;
        ctx->scratch_insns = p;
        ctx->scratch_insns_cap = ncap;
    }
    DecInsn *insns = (DecInsn *)ctx->scratch_insns;
    memset(insns, 0, need_insns * sizeof(DecInsn));
    for (int32_t i = 0; i <= clen; i++) insns[i].vsp = -1;

    for (int32_t pc = 0; pc < clen; ) {
        uint16_t op = ctx->code[cstart + pc];
        int ar = op_arity(op);
        if (pc + 1 + ar > clen) { jf->status = -1; return 0; }
        insns[pc].op = op;
        insns[pc].len = (uint8_t)(1 + ar);
        if (ar >= 1) insns[pc].a = decode_op(ctx, cstart + pc + 1);
        if (ar >= 2) insns[pc].b = decode_op(ctx, cstart + pc + 2);
        if (ar >= 3) insns[pc].c = decode_op(ctx, cstart + pc + 3);
        if (ar >= 4) insns[pc].d = decode_op(ctx, cstart + pc + 4);
        pc += 1 + ar;
    }

    int32_t max_vsp = 0;
    int has_try = 0, has_env = 0, has_loop = 0, has_call = 0;
    if (!analyze_vsp(ctx, insns, clen, &max_vsp, &has_try, &has_env, &has_loop, &has_call)) {
        jf->status = -1;
        return 0;
    }
    jf->has_loop = (int8_t)(has_loop + 1);

    /* Skip compiling cold non-loop one-shot functions on call #1 (compile immediately if loop or small recursive/call) */
    if (!has_loop && !(has_call && clen <= 64) && jf->hits < 2) {
        return 0;
    }

    /* Check closure / outer-env / this-slot / newtarget-slot usage for lean prologue */
    int has_closure = 0, reads_outer_env = 0, uses_this_slot = 0, uses_newtarget_slot = 0;
    for (int32_t pc = 0; pc < clen; pc += (insns[pc].len ? insns[pc].len : 1)) {
        DecInsn *in = &insns[pc];
        if (!in->reachable) continue;
        if (in->op == OP_CLOSURE) has_closure = 1;
        if ((in->op == OP_GET_VAR || in->op == OP_GET_VAR_CHK || in->op == OP_SET_VAR || in->op == OP_STEP) && in->a > 0) {
            reads_outer_env = 1;
        }
        if (tm->this_slot >= 0 || tm->newtarget_slot >= 0) {
            int32_t ts = tm->this_slot;
            int32_t nts = tm->newtarget_slot;
            switch (in->op) {
                case OP_GET_LOCAL: case OP_SET_LOCAL: case OP_SET_LOCAL_POP:
                case OP_INC_LOCAL: case OP_DEC_LOCAL: case OP_GET_LOCAL_PROP:
                case OP_GET_LOCAL_METHOD: case OP_ADD_PROP_POP:
                case OP_LT_IMM_JF: case OP_GT_IMM_JF:
                    if (ts >= 0 && in->a == ts) uses_this_slot = 1;
                    if (nts >= 0 && in->a == nts) uses_newtarget_slot = 1;
                    break;
                case OP_GET_LOCAL_ELEM: case OP_SET_LOCAL_ELEM_POP:
                case OP_ADD_LOCAL_LOCAL: case OP_SUB_LOCAL_LOCAL:
                case OP_LT_LOCAL_JF: case OP_LE_LOCAL_JF: case OP_LT_LEN_JF:
                    if (ts >= 0 && (in->a == ts || in->b == ts)) uses_this_slot = 1;
                    if (nts >= 0 && (in->a == nts || in->b == nts)) uses_newtarget_slot = 1;
                    break;
                case OP_GET_VAR: case OP_GET_VAR_CHK: case OP_SET_VAR: case OP_STEP:
                    if (in->a == 0) {
                        if (ts >= 0 && in->b == ts) uses_this_slot = 1;
                        if (nts >= 0 && in->b == nts) uses_newtarget_slot = 1;
                    }
                    break;
                default: break;
            }
        }
    }
    if (has_closure && tm->newtarget_slot >= 0) uses_newtarget_slot = 1;
    jf->uses_newtarget = (int8_t)uses_newtarget_slot;

    /* Detect pure straight-line field-init constructors (e.g. function Ii(e,t,n,r){this.tag=e;...}) */
    if (!is_tier2 && !has_try && !has_loop && !has_call && !has_closure && !reads_outer_env &&
        !uses_newtarget_slot && (tm->flags & (TF_ARROW | TF_ASYNC | TF_GEN | TF_DERIVED | TF_METHOD | TF_HAS_FIELDS | TF_GETTER | TF_SETTER)) == 0 &&
        (tm->flags & TF_CLOSED) != 0 && tm->this_slot >= 0 && tm->param_start >= 0 && tm->nparams <= 8 && clen <= 512) {
        int32_t ts = tm->this_slot, ps = tm->param_start, np = tm->nparams;
        uint8_t sk[64];
        int8_t ssrc[64];
        uint64_t sval[64];
        int ssp = 0, cn = 0, cok = 1, done = 0;
        int32_t ckeys[SMALL_PROPS];
        int8_t csrcs[SMALL_PROPS];
        uint64_t cvals[SMALL_PROPS];
        for (int32_t pc = 0; pc < clen && cok && !done; ) {
            DecInsn *in = &insns[pc];
            if (!in->reachable || in->len == 0) { cok = 0; break; }
            switch (in->op) {
                case OP_NOP: break;
                case OP_GET_LOCAL:
                    if (ssp >= 64) { cok = 0; break; }
                    if (in->a == ts) { sk[ssp] = 0; ssrc[ssp] = -1; sval[ssp] = 0; ssp++; }
                    else if (in->a >= ps && in->a < ps + np) { sk[ssp] = 1; ssrc[ssp] = (int8_t)(in->a - ps); sval[ssp] = 0; ssp++; }
                    else { cok = 0; }
                    break;
                case OP_NULL: if (ssp >= 64) { cok = 0; break; } sk[ssp] = 2; ssrc[ssp] = -1; sval[ssp++] = PV_NULL; break;
                case OP_UNDEF: if (ssp >= 64) { cok = 0; break; } sk[ssp] = 2; ssrc[ssp] = -1; sval[ssp++] = PV_UNDEF; break;
                case OP_TRUE: if (ssp >= 64) { cok = 0; break; } sk[ssp] = 2; ssrc[ssp] = -1; sval[ssp++] = PV_TRUE; break;
                case OP_FALSE: if (ssp >= 64) { cok = 0; break; } sk[ssp] = 2; ssrc[ssp] = -1; sval[ssp++] = PV_FALSE; break;
                case OP_CONST:
                    if (ssp >= 64 || in->a < 0 || in->a >= ctx->consts_len) { cok = 0; break; }
                    sk[ssp] = 2; ssrc[ssp] = -1; sval[ssp++] = ctx->consts[in->a];
                    break;
                case OP_STR:
                    if (ssp >= 64 || in->a < 0 || in->a >= ctx->strs_cap || ctx->strs[in->a].atom < 0) { cok = 0; break; }
                    sk[ssp] = 2; ssrc[ssp] = -1; sval[ssp++] = pv_tag(VK_STR, ctx->strs[in->a].atom);
                    break;
                case OP_SET_PROP:
                case OP_SET_PROP_POP: {
                    if (ssp < 2 || sk[ssp - 2] != 0 || sk[ssp - 1] == 0 || in->a < 0 || cn >= SMALL_PROPS) { cok = 0; break; }
                    int32_t k = in->a;
                    for (int i = 0; i < cn; i++) if (ckeys[i] == k) { cok = 0; break; }
                    if (!cok) break;
                    ckeys[cn] = k;
                    csrcs[cn] = ssrc[ssp - 1];
                    cvals[cn] = sval[ssp - 1];
                    cn++;
                    if (in->op == OP_SET_PROP) {
                        sk[ssp - 2] = sk[ssp - 1];
                        ssrc[ssp - 2] = ssrc[ssp - 1];
                        sval[ssp - 2] = sval[ssp - 1];
                        ssp--;
                    } else {
                        ssp -= 2;
                    }
                    break;
                }
                case OP_POP:
                    if (ssp < 1) { cok = 0; break; }
                    ssp--;
                    break;
                case OP_RET_UNDEF:
                    done = 1;
                    break;
                case OP_RETURN:
                    if (ssp == 1 && sk[0] == 2 && sval[0] == PV_UNDEF) done = 1;
                    else cok = 0;
                    break;
                default:
                    cok = 0;
                    break;
            }
            pc += in->len;
        }
        if (cok && done && cn > 0) {
            jf->ctor_n = (int8_t)cn;
            jf->ctor_ok_proto = -2;
            jf->ctor_ok_pver = -1;
            for (int i = 0; i < cn; i++) {
                jf->ctor_keys[i] = ckeys[i];
                jf->ctor_src[i] = csrcs[i];
                jf->ctor_vals[i] = cvals[i];
            }
        }
    }

    Comp comp;
    memset(&comp, 0, sizeof(comp));
    if (ctx->scratch_ab_cap < 8192) {
        uint8_t *p = (uint8_t *)realloc(ctx->scratch_ab, 8192);
        if (!p) return 0;
        ctx->scratch_ab = p;
        ctx->scratch_ab_cap = 8192;
    }
    AsmBuf ab = { ctx->scratch_ab, 0, ctx->scratch_ab_cap, 0 };
    if (need_insns > ctx->scratch_pc_off_cap) {
        size_t ncap = ctx->scratch_pc_off_cap ? ctx->scratch_pc_off_cap * 2 : 512;
        while (ncap < need_insns) ncap *= 2;
        size_t *p = (size_t *)realloc(ctx->scratch_pc_off, ncap * sizeof(size_t));
        if (!p) return 0;
        ctx->scratch_pc_off = p;
        ctx->scratch_pc_off_cap = ncap;
    }
    memset(ctx->scratch_pc_off, 0, need_insns * sizeof(size_t));
    comp.ctx = ctx;
    comp.a = &ab;
    comp.tmpl = tmpl;
    comp.tm = tm;
    comp.insns = insns;
    comp.clen = clen;
    comp.flat_locals = ((tm->flags & TF_CLOSED) != 0 && !has_env && !has_closure && tm->nslots <= 256);
    comp.has_try = has_try;
    comp.strict = (tm->flags & TF_STRICT) != 0;
    comp.nslots = tm->nslots;
    comp.max_vsp = max_vsp;
    comp.is_tier2 = is_tier2;
    comp.has_loop = has_loop;
    comp.fb_call_pcs = fb_pcs;
    comp.fb_call_ics = fb_ics;
    comp.n_fb_calls = n_fb;
    comp.pc_off = ctx->scratch_pc_off;
    comp.fixups = (Fixup *)ctx->scratch_fixups;
    comp.capfix = ctx->scratch_fixups_cap;
    comp.exc_jumps = (Fixup *)ctx->scratch_exc;
    comp.capexc = ctx->scratch_exc_cap;

    /* Layout stack frame */
    int32_t off = -112;
    if (has_try) {
        comp.off_handlers = off;
        off -= MAX_TRY_DEPTH * 24;
    }
    if (comp.flat_locals) {
        comp.off_locals = off;
        off -= comp.nslots * 8;
    }
    comp.off_vstack = off;
    off -= comp.max_vsp * 8;
    if (has_call) {
        comp.off_inline_env = off;
        off -= 8;
        comp.off_inline_locs = off;
        off -= 16 * 8;
        comp.off_inline_stk = off;
        off -= 24 * 8;
    }
    if (comp.flat_locals && !has_try && has_loop) {
        comp.off_uloop_extra = off;
        off -= (ULOOP_MAX_SLOTS - 6) * 8;
        comp.off_uloop_poff = off;
        off -= 34 * 8;
    }
    /* Loop heads where a frame can move between the interpreter and this code */
    int32_t mid_pcs[MAX_MID_HEADS];
    size_t mid_jumps[MAX_MID_HEADS], mid_back[MAX_MID_HEADS];
    int nmid = 0;
    if (has_loop && tmpl >= ctx->quiet_tmpls) {
        for (int32_t pc = 0; pc < clen; pc += (insns[pc].len ? insns[pc].len : 1)) {
            const DecInsn *in = &insns[pc];
            if (!in->reachable) continue;
            /* The interpreter keeps the value that a finally block returns in the frame's `this` */
            if (in->op == OP_SET_RET) { nmid = 0; break; }
            if ((in->op != OP_JMP && in->op != OP_JT) || in->a > pc || insns[in->a].vsp > MAX_MID_STACK) continue;
            int seen = 0;
            for (int m = 0; m < nmid; m++) seen |= mid_pcs[m] == in->a;
            if (!seen && nmid < MAX_MID_HEADS) mid_pcs[nmid++] = in->a;
        }
    }
    if (nmid > 0) {
        off -= 8;
        comp.off_mid = off;
        comp.frame_size = ((-off) + 15) & ~15;
    }
    comp.loc_base_off = comp.off_locals;
    comp.stk_base_off = comp.off_vstack;
    comp.env_slot_off = OFF_CUR_ENV;
    comp.frame_size = ((-off) + 15) & ~15;

    AsmBuf *a = &ab;

    /* --- Prologue of entry_generic ---
     * Entry regs: rdi=fobj, rsi=this_pv, rdx=arg0, rcx=arg1, r8=arg2, r9=argc
     *             rbx=ctx, r12=objs, r13=props, r14=els
     */
    size_t generic_off = 0;
    x_push(a, RBP);
    x_mov_rr(a, RBP, RSP);
    x_sub_ri(a, RSP, comp.frame_size);

    /* Stack overflow check */
    x_cmp_rm(a, RSP, RBX, (int32_t)offsetof(JitCtx, stack_limit));
    size_t j_stk_ovf = x_jcc_rel32(a, CC_BE);

    /* Save incoming call state */
    x_mov_mr(a, RBP, OFF_FOBJ, RDI);
    x_mov_mr(a, RBP, OFF_THIS, RSI);
    x_mov_mr(a, RBP, OFF_ARGC, R9);
    x_mov_mr(a, RBP, OFF_ARG0, RDX);
    x_mov_mr(a, RBP, OFF_ARG1, RCX);
    x_mov_mr(a, RBP, OFF_ARG2, R8);
    if (has_try || nmid > 0) {
        x_mov_ri64(a, RAX, 0);
        if (has_try) x_mov_mr(a, RBP, OFF_HP, RAX);
        if (nmid > 0) x_mov_mr(a, RBP, comp.off_mid, RAX);
    }

    /* Optional unboxed i64 fast-path check for self-recursive numeric functions! */
    int32_t self_gname = -1;
    JitGlobalIC *self_gic = NULL;
    size_t j_i64_call_patch = 0;
    int has_i64_entry = 0;
    size_t i64_check_patch = 0;
    if (comp.flat_locals && !has_try && tm->nparams == 1 && tm->param_start >= 0 &&
        tm->args_slot < 0 && clen <= 64) {
        has_i64_entry = 1;
    }

    /* Resolve outer_env only when needed (!flat_locals or reads_outer_env)! */
    if (!comp.flat_locals || reads_outer_env) {
        x_imul_rri(a, R11, RDI, (int32_t)sizeof(GsObj));
        x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, b));
        x_cmp_ri(a, RAX, -2);
        size_t j_env_ok = x_jcc_rel32(a, CC_G);
        x_mov_rr(a, RDX, RDI);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, JIT_REQ_SEED_ENV);
        x_mov_ri64(a, RCX, 0); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
        x_sub_ri(a, RSP, 16);
        x_mov32_mi(a, RSP, 0, cstart);
        x_call_abs(a, (const void *)jit_h_yield_simple);
        x_add_ri(a, RSP, 16);
        x_reload_arenas(a);
        x_patch_rel32(a, j_env_ok, a->len);
    }

    if (comp.flat_locals) {
        if (reads_outer_env) x_mov_mr(a, RBP, OFF_CUR_ENV, RAX);
        /* Initialize non-parameter local slots to PV_UNDEF (params written right below!) */
        int32_t ps = tm->param_start, np = tm->nparams;
        if (comp.nslots > 0) {
            x_mov_ri64(a, RAX, PV_UNDEF);
            for (int32_t s = 0; s < comp.nslots; s++) {
                if (ps >= 0 && np > 0 && s >= ps && s < ps + np) continue;
                x_mov_mr(a, RBP, c_loc_off(&comp, s), RAX);
            }
        }
    } else {
        /* Allocate heap Env(parent = RAX, nslots = comp.nslots) */
        x_mov_rr(a, RSI, RAX);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RDX, (uint64_t)comp.nslots);
        x_call_abs(a, (const void *)jit_h_env_push);
        x_reload_arenas(a);
        x_mov_mr(a, RBP, OFF_CUR_ENV, RAX);
        x_mov_mr(a, RBP, OFF_ENTRY_ENV, RAX);
    }

    /* Bind `this` for non-arrow functions only if actually read (or heap env) */
    if ((tm->flags & TF_ARROW) == 0 && tm->this_slot >= 0 && (!comp.flat_locals || uses_this_slot)) {
        x_mov_rm(a, RAX, RBP, OFF_THIS);
        if (!comp.strict) {
            /* Sloppy mode: if !VK_OBJ: nullish -> this_global, else to_object_in */
            size_t j_is_obj = 0;
            x_mov_rr(a, R10, RAX); x_shr_ri(a, R10, 32);
            x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
            j_is_obj = x_jcc_rel32(a, CC_E);
            x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
            size_t j_prim = x_jcc_rel32(a, CC_A);
            x_cmp32_ri(a, R10, (int32_t)HI_TAG_UNDEF);
            size_t j_num_prim = x_jcc_rel32(a, CC_B);
            /* nullish -> PV_OBJ(ctx->this_global) */
            x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, this_global));
            x_mov32_rr(a, RAX, RAX);
            x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
            x_add_rr(a, RAX, R10);
            size_t j_this_done = x_jmp_rel32(a);
            /* primitive -> JIT_REQ_TO_OBJ */
            size_t prim_lbl = a->len;
            x_patch_rel32(a, j_prim, prim_lbl);
            x_patch_rel32(a, j_num_prim, prim_lbl);
            x_mov_rr(a, RDX, RAX);
            x_mov_rr(a, RDI, RBX);
            x_mov_ri64(a, RSI, JIT_REQ_TO_OBJ);
            x_mov_rm(a, RCX, RBX, (int32_t)offsetof(JitCtx, world));
            x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
            x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, cstart);
            x_call_abs(a, (const void *)jit_h_yield_simple);
            x_add_ri(a, RSP, 16);
            x_reload_arenas(a);
            c_check_exc(&comp, RAX);
            x_patch_rel32(a, j_is_obj, a->len);
            x_patch_rel32(a, j_this_done, a->len);
            x_mov_mr(a, RBP, OFF_THIS, RAX);
        }
        c_store_local(&comp, tm->this_slot, RAX);
    }

    /* Bind home_slot, func_slot, self_slot */
    if ((tm->flags & TF_ARROW) == 0) {
        if (tm->home_slot >= 0) {
            x_mov_rm(a, R10, RBP, OFF_FOBJ);
            x_imul_rri(a, R10, R10, (int32_t)sizeof(GsObj));
            x_mov_rm_sib(a, RAX, R12, R10, 0, (int32_t)offsetof(GsObj, c));
            x_test_rr(a, RAX, RAX);
            size_t j_no_home = x_jcc_rel32(a, CC_S);
            x_mov32_rr(a, RAX, RAX);
            x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
            x_add_rr(a, RAX, R10);
            c_store_local(&comp, tm->home_slot, RAX);
            x_patch_rel32(a, j_no_home, a->len);
        }
        if (tm->func_slot >= 0) {
            x_mov_rm(a, RAX, RBP, OFF_FOBJ);
            x_mov32_rr(a, RAX, RAX);
            x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
            x_add_rr(a, RAX, R10);
            c_store_local(&comp, tm->func_slot, RAX);
        }
        if (tm->args_slot >= 0) {
            /* Materialize arguments object via jit_h_make_args */
            x_mov_rm(a, RCX, RBP, OFF_ARGC);
            /* Copy up to 64 args into stack scratch for jit_h_make_args */
            x_sub_ri(a, RSP, 512);
            x_mov_rm(a, RAX, RBP, OFF_ARG0); x_mov_mr(a, RSP, 0, RAX);
            x_mov_rm(a, RAX, RBP, OFF_ARG1); x_mov_mr(a, RSP, 8, RAX);
            x_mov_rm(a, RAX, RBP, OFF_ARG2); x_mov_mr(a, RSP, 16, RAX);
            x_cmp_ri(a, RCX, 3);
            size_t j_a3_done = x_jcc_rel32(a, CC_LE);
            x_mov_ri64(a, R8, 3);
            size_t aloop = a->len;
            x_mov_rm_sib(a, RAX, RBP, R8, 3, -8); /* [rbp + 16 + 8*(i-3)] = [rbp - 8 + 8*i] */
            x_mov_mr_sib(a, RSP, R8, 3, 0, RAX);
            x_add_ri(a, R8, 1);
            x_cmp_rr(a, R8, RCX);
            x_jcc_to(a, CC_L, aloop);
            x_patch_rel32(a, j_a3_done, a->len);
            x_mov_rr(a, RDI, RBX);
            x_mov_rm(a, RSI, RBP, OFF_FOBJ);
            x_mov_rr(a, RDX, RSP);
            /* RCX already argc */
            x_call_abs(a, (const void *)jit_h_make_args);
            x_add_ri(a, RSP, 512);
            x_reload_arenas(a);
            c_check_exc(&comp, RAX);
            c_store_local(&comp, tm->args_slot, RAX);
        }
    }
    if (tm->self_slot >= 0) {
        x_mov_rm(a, RAX, RBP, OFF_FOBJ);
        x_mov32_rr(a, RAX, RAX);
        x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
        x_add_rr(a, RAX, R10);
        c_store_local(&comp, tm->self_slot, RAX);
    }

    /* Copy parameters into param_start .. param_start + nparams - 1 (fast branch for argc >= nparams) */
    if (tm->param_start >= 0 && tm->nparams > 0) {
        if (comp.flat_locals && tm->nparams <= 3) {
            /* Fast path: callers pass PV_UNDEF in arg0..arg2 for missing args, so for nparams <= 3
             * we can store arg0..arg(nparams-1) UNCONDITIONALLY when argc <= 3 or argc >= nparams!
             * Actually es_jit_call_entry AND c_emit_call ALWAYS pre-fill unused rdx/rcx/r8 with PV_UNDEF! */
            for (int32_t i = 0; i < tm->nparams; i++) {
                if (i == 0)      x_mov_rm(a, RAX, RBP, OFF_ARG0);
                else if (i == 1) x_mov_rm(a, RAX, RBP, OFF_ARG1);
                else             x_mov_rm(a, RAX, RBP, OFF_ARG2);
                c_store_local(&comp, tm->param_start + i, RAX);
            }
        } else {
            x_mov_rm(a, R9, RBP, OFF_ARGC);
            for (int32_t i = 0; i < tm->nparams; i++) {
                x_cmp_ri(a, R9, i);
                size_t j_miss = x_jcc_rel32(a, CC_LE);
                if (i == 0)      x_mov_rm(a, RAX, RBP, OFF_ARG0);
                else if (i == 1) x_mov_rm(a, RAX, RBP, OFF_ARG1);
                else if (i == 2) x_mov_rm(a, RAX, RBP, OFF_ARG2);
                else             x_mov_rm(a, RAX, RBP, 16 + (i - 3) * 8);
                c_store_local(&comp, tm->param_start + i, RAX);
                size_t j_pd = x_jmp_rel32(a);
                x_patch_rel32(a, j_miss, a->len);
                if (comp.flat_locals) {
                    x_mov_ri64(a, RAX, PV_UNDEF);
                    c_store_local(&comp, tm->param_start + i, RAX);
                }
                x_patch_rel32(a, j_pd, a->len);
            }
        }
    }

    /* Save previous ctx->cur_fobj/cur_tmpl and set ours for yield/error context */
    x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, cur_fobj));
    x_mov_mr(a, RBP, OFF_PREV_FOBJ, RAX);
    x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, cur_tmpl));
    x_mov_mr(a, RBP, OFF_PREV_TMPL, RAX);
    x_mov_rm(a, RAX, RBP, OFF_FOBJ);
    x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), RAX);
    x_mov_ri64(a, RAX, (uint64_t)tmpl);
    x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), RAX);

    /* Optional jump to i64 fast-path check stub at end of function */
    if (has_i64_entry) {
        i64_check_patch = x_jmp_rel32(a);
    }
    size_t body_start = a->len;

    /* Discover innermost pure-numeric / dense-array / hoisted-callee loops for unboxed register compilation */
    UnboxedLoopPlan uloops[16];
    int nuloops = 0;
    if (comp.flat_locals && !has_try && has_loop) {
        for (int32_t pc = 0; pc < clen && nuloops < 16; ) {
            DecInsn *in = &insns[pc];
            int32_t btgt = in->reachable ? uloop_backedge_target(ctx, in) : -1;
            if (btgt >= 0 && btgt < pc) {
                UnboxedLoopPlan cand;
                if (analyze_unboxed_loop(&comp, btgt, pc, &cand) ||
                    analyze_obj_array_loop(&comp, btgt, pc, &cand)) {
                    int overlap = 0;
                    for (int u = 0; u < nuloops; u++) {
                        if (!(cand.tail < uloops[u].head || cand.head > uloops[u].tail)) { overlap = 1; break; }
                    }
                    if (!overlap) uloops[nuloops++] = cand;
                }
            }
            pc += (in->len ? in->len : 1);
        }
    }

    /* Discover Tier-1 OSR loop header (for flat_locals loops containing OP_CALLs NOT already unboxed!) */
    int32_t t1_osr_head = -1;
    if (!is_tier2 && comp.flat_locals && !has_try && has_loop && has_call) {
        for (int32_t pc = 0; pc < clen; ) {
            DecInsn *in = &insns[pc];
            int32_t btgt = in->reachable ? uloop_backedge_target(ctx, in) : -1;
            if (btgt >= 0 && btgt < pc && insns[btgt].reachable && insns[btgt].vsp == 0) {
                int already_ul = 0;
                for (int u = 0; u < nuloops; u++) {
                    if (uloops[u].head == btgt) { already_ul = 1; break; }
                }
                if (!already_ul) {
                    int loop_has_call = 0;
                    for (int32_t q = btgt; q <= pc; q += (insns[q].len ? insns[q].len : 1)) {
                        if (insns[q].reachable && insns[q].op == OP_CALL) { loop_has_call = 1; break; }
                    }
                    if (loop_has_call) { t1_osr_head = btgt; break; }
                }
            }
            pc += (in->len ? in->len : 1);
        }
    }
    if (t1_osr_head >= 0) {
        x_mov_ri64(a, RAX, 64);
        x_mov_mr(a, RBP, OFF_OSR_CTR, RAX);
    }
    size_t j_t1_osr_trigger = 0;
    size_t t1_osr_resume = 0;
    int active_ul = -1;
    size_t active_boxed_head = 0;
    size_t *active_bpatches = NULL;
    int32_t *active_bpcs = NULL;
    size_t active_nbails = 0;
    size_t *boxed_pc_off = nuloops > 0 ? (size_t *)calloc((size_t)(clen + 1), sizeof(size_t)) : NULL;
    int32_t gcall_stack[64];
    for (int i = 0; i < 64; i++) gcall_stack[i] = -1;

    /* --- Main Bytecode Compilation Loop --- */
    for (int32_t pc = 0; pc < clen; ) {
        DecInsn *in = &insns[pc];
        if (in->is_target) { for (int i = 0; i < 64; i++) gcall_stack[i] = -1; }
        /* If pc is the head of an unboxed loop plan, emit unboxed loop at comp.pc_off[pc],
         * then fall through to boxed loop at boxed_pc_off[pc]! */
        int started_ul = -1;
        for (int u = 0; u < nuloops; u++) {
            if (uloops[u].head == pc) { started_ul = u; break; }
        }
        if (started_ul >= 0) {
            comp.pc_off[pc] = a->len;
            size_t prefails[128];
            size_t npf = 0;
            if (emit_unboxed_loop(&comp, &uloops[started_ul], &active_bpatches, &active_bpcs, &active_nbails, prefails, &npf)) {
                active_ul = started_ul;
                active_boxed_head = a->len;
                for (size_t k = 0; k < npf; k++) x_patch_rel32(a, prefails[k], active_boxed_head);
            }
            if (boxed_pc_off) boxed_pc_off[pc] = a->len;
        } else {
            comp.pc_off[pc] = a->len;
            if (boxed_pc_off) boxed_pc_off[pc] = a->len;
            if (pc == t1_osr_head) {
                x_sub_mi(a, RBP, OFF_OSR_CTR, 1);
                j_t1_osr_trigger = x_jcc_rel32(a, CC_LE);
                t1_osr_resume = a->len;
            }
        }
        for (int m = 0; m < nmid; m++) {
            if (mid_pcs[m] != pc) continue;
            x_cmp_mi8(a, RBX, (int32_t)offsetof(JitCtx, mid_want_out), 0);
            mid_jumps[m] = x_jcc_rel32(a, CC_NE);
            mid_back[m] = a->len;
        }
        if (!in->reachable) { pc += (in->len ? in->len : 1); continue; }
        int32_t sp = in->vsp;
        int32_t abs_pc = cstart + pc;
        if (has_try) {
            x_mov_ri64(a, R10, (uint64_t)(int64_t)(pc + in->len));
            x_mov_mr(a, RBP, OFF_CUR_RELPC, R10);
        }

        switch (in->op) {
            case OP_NOP: case OP_LOOP_CATCH: break;
            case OP_UNDEF:
                x_mov_ri64(a, RAX, PV_UNDEF);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_NULL:
                x_mov_ri64(a, RAX, PV_NULL);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_TRUE:
                x_mov_ri64(a, RAX, PV_TRUE);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_FALSE:
                x_mov_ri64(a, RAX, PV_FALSE);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_CONST:
                x_mov_ri64(a, RAX, ctx->consts[in->a]);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_STR:
                x_mov_ri64(a, RAX, pv_tag(VK_STR, in->a));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_POP: break;
            case OP_DUP:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_DUP2:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp + 1), RDX);
                break;
            case OP_DUP3:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 3));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp + 1), RDX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp + 2), RCX);
                break;
            case OP_SWAP:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RDX);
                break;
            case OP_ROT3:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 3));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 3), RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RCX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RDX);
                break;
            case OP_ROT4:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 3));
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 4));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 4), RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 3), R8);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RCX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RDX);
                break;
            case OP_ROT5:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 3));
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 4));
                x_mov_rm(a, R9,  RBP, c_stk_off(&comp, sp - 5));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 5), RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 4), R9);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 3), R8);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RCX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RDX);
                break;
            case OP_PICK:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1 - in->a));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_GET_LOCAL:
                c_load_local(&comp, RAX, in->a);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_SET_LOCAL:
            case OP_SET_LOCAL_POP:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                c_store_local(&comp, in->a, RAX);
                break;
            case OP_INC_LOCAL:
            case OP_DEC_LOCAL: {
                c_load_local(&comp, RDX, in->a);
                size_t j_s = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RDX);
                x_mov_ri64(a, RAX, in->op == OP_INC_LOCAL ? 0x3FF0000000000000ULL : 0xBFF0000000000000ULL);
                x_movq_xr(a, XMM1, RAX);
                x_addsd(a, XMM0, XMM1);
                x_box_f64_canon(a, RAX, XMM0);
                c_store_local(&comp, in->a, RAX);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                /* Slow path: to_numeric -> inc/dec */
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_TO_NUM);
                /* RDX already cur */
                x_mov_ri64(a, RCX, 1); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 21);
                x_mov_rr(a, RCX, RAX);
                x_mov_ri64(a, R8, in->op == OP_DEC_LOCAL ? 1 : 0);
                x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                c_store_local(&comp, in->a, RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_ADD_LOCAL_LOCAL:
            case OP_SUB_LOCAL_LOCAL: {
                c_load_local(&comp, RDX, in->a);
                c_load_local(&comp, RCX, in->b);
                size_t j_s1 = x_jnot_num(a, RDX, R10);
                size_t j_s2 = x_jnot_num(a, RCX, R10);
                x_movq_xr(a, XMM0, RDX);
                x_movq_xr(a, XMM1, RCX);
                if (in->op == OP_ADD_LOCAL_LOCAL) x_addsd(a, XMM0, XMM1);
                else x_subsd(a, XMM0, XMM1);
                x_box_f64_canon(a, RAX, XMM0);
                c_store_local(&comp, in->a, RAX);
                size_t j_d = x_jmp_rel32(a);
                size_t sl = a->len;
                x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
                if (in->op == OP_ADD_LOCAL_LOCAL) {
                    x_mov_rr(a, RDI, RBX); x_mov_rr(a, RSI, RDX); x_mov_rr(a, RDX, RCX);
                    x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                    x_call_abs(a, (const void *)jit_h_add_slow);
                } else {
                    x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, OP_SUB);
                    x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
                    x_call_abs(a, (const void *)jit_h_arith_slow);
                }
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                c_store_local(&comp, in->a, RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_STEP: {
                int32_t hops = in->a, slot = in->b, skip = in->c;
                int32_t abs_skip = skip >= 0 ? skip : -skip;
                if (hops == 0 && comp.flat_locals) {
                    c_load_local(&comp, RAX, slot);
                } else {
                    c_resolve_var_slot(&comp, hops, slot);
                    x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                    x_mov_rm_sib(a, RAX, R11, R10, 3, 0);
                }
                size_t j_not_num = x_jnot_num(a, RAX, RDX);
                x_movq_xr(a, XMM0, RAX);
                x_mov_ri64(a, RAX, skip > 0 ? 0x3FF0000000000000ULL : 0xBFF0000000000000ULL);
                x_movq_xr(a, XMM1, RAX);
                x_addsd(a, XMM0, XMM1);
                x_box_f64_canon(a, RAX, XMM0);
                if (hops == 0 && comp.flat_locals) {
                    c_store_local(&comp, slot, RAX);
                } else {
                    x_mov_mr_sib(a, R11, R10, 3, 0, RAX);
                }
                c_add_fixup(&comp, x_jmp_rel32(a), pc + in->len + abs_skip);
                x_patch_rel32(a, j_not_num, a->len);
                break;
            }
            case OP_GET_VAR:
            case OP_GET_VAR_CHK: {
                int32_t hops = in->a, slot = in->b;
                if (hops == 0 && comp.flat_locals) {
                    c_load_local(&comp, RAX, slot);
                    if (in->op == OP_GET_VAR_CHK) {
                        x_mov_ri64(a, RDX, PV_TDZ);
                        x_cmp_rr(a, RAX, RDX);
                        size_t j_ok = x_jcc_rel32(a, CC_NE);
                        x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_THROW_ERR);
                        x_mov_ri64(a, RDX, 1); x_mov_ri64(a, RCX, (uint64_t)(int64_t)in->c); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                        x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                        x_call_abs(a, (const void *)jit_h_yield_simple);
                        x_add_ri(a, RSP, 16);
                        c_add_exc(&comp, x_jmp_rel32(a));
                        x_patch_rel32(a, j_ok, a->len);
                    }
                    x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                } else {
                    c_resolve_var_slot(&comp, hops, slot); /* R10 = env_vals index */
                    x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                    x_mov_rm_sib(a, RAX, R11, R10, 3, 0);
                    /* Check VK_SEED */
                    x_mov_rr(a, RDX, RAX); x_shr_ri(a, RDX, 32);
                    x_cmp32_ri(a, RDX, (int32_t)HI_TAG_SEED);
                    size_t j_no_seed = x_jcc_rel32(a, CC_NE);
                    x_movsxd_rr(a, RCX, RAX); /* seed_ref (signed i32) */
                    x_mov_rr(a, R8, R10);     /* env_val_slot */
                    x_mov_rr(a, RDI, RBX);
                    x_mov_ri64(a, RSI, JIT_REQ_SEED_OBJ);
                    x_mov_rm(a, RDX, RBX, (int32_t)offsetof(JitCtx, world));
                    x_mov_ri64(a, R9, 0);
                    x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                    x_call_abs(a, (const void *)jit_h_yield_simple);
                    x_add_ri(a, RSP, 16);
                    x_reload_arenas(a);
                    c_check_exc(&comp, RAX);
                    x_patch_rel32(a, j_no_seed, a->len);
                    if (in->op == OP_GET_VAR_CHK) {
                        x_mov_ri64(a, RDX, PV_TDZ);
                        x_cmp_rr(a, RAX, RDX);
                        size_t j_ok = x_jcc_rel32(a, CC_NE);
                        x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_THROW_ERR);
                        x_mov_ri64(a, RDX, 1); x_mov_ri64(a, RCX, (uint64_t)(int64_t)in->c); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                        x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                        x_call_abs(a, (const void *)jit_h_yield_simple);
                        x_add_ri(a, RSP, 16);
                        c_add_exc(&comp, x_jmp_rel32(a));
                        x_patch_rel32(a, j_ok, a->len);
                    }
                    x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                }
                break;
            }
            case OP_SET_VAR: {
                int32_t hops = in->a, slot = in->b;
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                if (hops == 0 && comp.flat_locals) {
                    c_store_local(&comp, slot, RAX);
                } else {
                    c_resolve_var_slot(&comp, hops, slot);
                    x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                    x_mov_mr_sib(a, R11, R10, 3, 0, RAX);
                }
                break;
            }
            case OP_ARG_MAP:
                c_load_local(&comp, RSI, in->a);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RSI);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)in->c);
                x_call_abs(a, (const void *)jit_h_arg_map);
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp));
                c_store_local(&comp, in->b, RAX);
                break;
            case OP_ARG_LOAD:
            case OP_ARG_SYNC:
                if (in->a == 0) c_load_local(&comp, RSI, in->b);
                else {
                    c_resolve_var_slot(&comp, in->a, in->b);
                    x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                    x_mov_rm_sib(a, RSI, R11, R10, 3, 0);
                }
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)in->c);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_call_abs(a, in->op == OP_ARG_LOAD ? (const void *)jit_h_arg_load : (const void *)jit_h_arg_sync);
                if (in->op == OP_ARG_LOAD) x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                break;
            case OP_PUSH_ENV:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, OFF_CUR_ENV);
                x_mov_ri64(a, RDX, (uint64_t)in->a);
                x_call_abs(a, (const void *)jit_h_env_push);
                x_reload_arenas(a);
                x_mov_mr(a, RBP, OFF_CUR_ENV, RAX);
                break;
            case OP_POP_ENV:
                x_mov_rm(a, R10, RBP, OFF_CUR_ENV);
                x_imul_rri(a, R10, R10, (int32_t)sizeof(GsEnv));
                x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, envs));
                x_movsxd_rm_sib(a, RAX, R11, R10, 0, (int32_t)offsetof(GsEnv, parent));
                x_mov_mr(a, RBP, OFF_CUR_ENV, RAX);
                break;
            case OP_DROP_ENV:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, OFF_CUR_ENV);
                x_call_abs(a, (const void *)jit_h_env_drop);
                x_mov_mr(a, RBP, OFF_CUR_ENV, RAX);
                break;
            case OP_COPY_ENV:
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_COPY_ENV);
                x_mov_rm(a, RDX, RBP, OFF_CUR_ENV);
                x_mov_ri64(a, RCX, 0); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                x_mov_mr(a, RBP, OFF_CUR_ENV, RAX);
                break;
            case OP_GET_LOCAL_PROP:
                c_load_local(&comp, RDX, in->a);
                c_emit_get_prop(&comp, RDX, in->b, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_GET_LOCAL_METHOD:
                c_load_local(&comp, RDX, in->a);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp + 1), RDX);
                c_emit_get_prop(&comp, RDX, in->b, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_GET_PROP:
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_get_prop(&comp, RDX, in->a, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                break;
            case OP_GET_PROP_KEEP:
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_get_prop(&comp, RDX, in->a, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_GET_METHOD:
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RDX);
                c_emit_get_prop(&comp, RDX, in->a, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                break;
            case OP_SET_PROP:
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_set_prop(&comp, RDX, RCX, in->a, abs_pc);
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                break;
            case OP_SET_PROP_POP:
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_set_prop(&comp, RDX, RCX, in->a, abs_pc);
                break;
            case OP_ADD_PROP_POP:
                c_load_local(&comp, RDX, in->a);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_add_prop_pop(&comp, RDX, RCX, in->b, abs_pc);
                break;
            case OP_GET_LOCAL_ELEM:
                c_load_local(&comp, RSI, in->a);
                c_load_local(&comp, RDX, in->b);
                c_emit_get_elem(&comp, RSI, RDX, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_SET_LOCAL_ELEM_POP:
                c_load_local(&comp, RSI, in->a);
                c_load_local(&comp, RDX, in->b);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_set_elem(&comp, RSI, RDX, RCX, abs_pc);
                break;
            case OP_GET_ELEM:
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_get_elem(&comp, RSI, RDX, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                break;
            case OP_GET_ELEM_KEEP:
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_get_elem(&comp, RSI, RDX, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                break;
            case OP_SET_ELEM:
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 3));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_set_elem(&comp, RSI, RDX, RCX, abs_pc);
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 3), RAX);
                break;
            case OP_SET_ELEM_POP:
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 3));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_set_elem(&comp, RSI, RDX, RCX, abs_pc);
                break;
            case OP_GET_GLOBAL:
                c_emit_get_global(&comp, in->a, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_GET_GLOBAL_CALL:
                c_emit_get_global(&comp, in->a, abs_pc, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                x_mov_ri64(a, RAX, PV_UNDEF);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp + 1), RAX);
                if (sp >= 0 && sp < 64) gcall_stack[sp] = in->a;
                break;
            case OP_SET_GLOBAL:
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_set_global(&comp, in->a, in->b, RCX, abs_pc);
                break;
            case OP_TYPEOF_GLOBAL:
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_TYPEOF_GLOBAL);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)in->a);
                x_mov_rm(a, RCX, RBX, (int32_t)offsetof(JitCtx, world));
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_DECL_GVAR:
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_DECL_GVAR);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)in->a);
                x_mov_rm(a, RCX, RBX, (int32_t)offsetof(JitCtx, world));
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                break;
            case OP_DECL_GLEX:
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_DECL_GLEX);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)in->a);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rm(a, R8, RBX, (int32_t)offsetof(JitCtx, world));
                x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                break;
            case OP_THIS_GLOBAL:
                x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, this_global));
                x_mov32_rr(a, RAX, RAX);
                x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
                x_add_rr(a, RAX, R10);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_NEW_OBJECT: {
                /* Fused Batch Object Literal Allocation: match OP_NEW_OBJECT + 1..6 straight-line
                 * (simple_val + OP_DEFINE_FIELD(distinct non-index key)) -> 1 atomic bump alloc! */
                int32_t b_keys[6], b_val_pcs[6], b_val_end[6];
                int b_val_kind[6]; /* 1=1-insn push, 2=local+const+arith */
                int bk = 0;
                int32_t q = pc + in->len;
                while (bk < 6 && q < clen && !insns[q].is_target && insns[q].reachable) {
                    DecInsn *qi = &insns[q];
                    int32_t qn = q + qi->len;
                    int matched = 0;
                    int32_t def_pc = -1;
                    int vk = 0;
                    if (qi->op == OP_CONST || qi->op == OP_STR || qi->op == OP_NULL || qi->op == OP_UNDEF ||
                        qi->op == OP_TRUE || qi->op == OP_FALSE || qi->op == OP_GET_LOCAL) {
                        if (qn < clen && !insns[qn].is_target && insns[qn].reachable && insns[qn].op == OP_DEFINE_FIELD) {
                            matched = 1; vk = 1; def_pc = qn;
                        } else if (qi->op == OP_GET_LOCAL && qn < clen && !insns[qn].is_target && insns[qn].reachable &&
                                   insns[qn].op == OP_CONST && ctx->consts[insns[qn].a] < PV_TAG) {
                            int32_t q2 = qn + insns[qn].len;
                            if (q2 < clen && !insns[q2].is_target && insns[q2].reachable &&
                                (insns[q2].op == OP_ADD || insns[q2].op == OP_SUB || insns[q2].op == OP_MUL)) {
                                int32_t q3 = q2 + insns[q2].len;
                                if (q3 < clen && !insns[q3].is_target && insns[q3].reachable && insns[q3].op == OP_DEFINE_FIELD) {
                                    matched = 1; vk = 2; def_pc = q3;
                                }
                            }
                        }
                    }
                    if (!matched) break;
                    int32_t fk = insns[def_pc].a;
                    if (fk < 0 || jit_str_index_c(ctx, fk) >= 0) break;
                    int dup = 0;
                    for (int m = 0; m < bk; m++) if (b_keys[m] == fk) { dup = 1; break; }
                    if (dup) break;
                    b_keys[bk] = fk; b_val_pcs[bk] = q; b_val_kind[bk] = vk; b_val_end[bk] = def_pc;
                    bk++;
                    q = def_pc + insns[def_pc].len;
                }
                if (bk >= 1 && sp + 1 + bk <= comp.max_vsp) {
                    /* 1. Evaluate all bk field values into [rbp + c_stk_off(&comp, sp + 1 + m)] */
                    for (int m = 0; m < bk; m++) {
                        DecInsn *vi = &insns[b_val_pcs[m]];
                        int32_t dst_off = c_stk_off(&comp, sp + 1 + m);
                        if (b_val_kind[m] == 1) {
                            switch (vi->op) {
                                case OP_CONST: x_mov_ri64(a, RAX, ctx->consts[vi->a]); break;
                                case OP_STR:   x_mov_ri64(a, RAX, pv_tag(VK_STR, vi->a)); break;
                                case OP_NULL:  x_mov_ri64(a, RAX, PV_NULL); break;
                                case OP_UNDEF: x_mov_ri64(a, RAX, PV_UNDEF); break;
                                case OP_TRUE:  x_mov_ri64(a, RAX, PV_TRUE); break;
                                case OP_FALSE: x_mov_ri64(a, RAX, PV_FALSE); break;
                                case OP_GET_LOCAL: c_load_local(&comp, RAX, vi->a); break;
                            }
                            x_mov_mr(a, RBP, dst_off, RAX);
                        } else {
                            /* local (+|-|*) const_num */
                            int32_t p_c = b_val_pcs[m] + vi->len;
                            int32_t p_op = p_c + insns[p_c].len;
                            uint16_t aop = insns[p_op].op;
                            uint64_t cv = ctx->consts[insns[p_c].a];
                            c_load_local(&comp, RDX, vi->a);
                            size_t j_as = x_jnot_num(a, RDX, R10);
                            x_movq_xr(a, XMM0, RDX);
                            x_mov_ri64(a, RAX, cv);
                            x_movq_xr(a, XMM1, RAX);
                            if (aop == OP_ADD)      x_addsd(a, XMM0, XMM1);
                            else if (aop == OP_SUB) x_subsd(a, XMM0, XMM1);
                            else                    x_mulsd(a, XMM0, XMM1);
                            x_box_f64_canon(a, RAX, XMM0);
                            size_t j_ad = x_jmp_rel32(a);
                            x_patch_rel32(a, j_as, a->len);
                            if (aop == OP_ADD) {
                                x_mov_rr(a, RDI, RBX); x_mov_rr(a, RSI, RDX);
                                x_mov_ri64(a, RDX, cv); x_mov_ri64(a, RCX, (uint64_t)(int64_t)(cstart + p_op));
                                x_call_abs(a, (const void *)jit_h_add_slow);
                            } else {
                                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, aop);
                                x_mov_ri64(a, RCX, cv); x_mov_ri64(a, R8, (uint64_t)(int64_t)(cstart + p_op));
                                x_call_abs(a, (const void *)jit_h_arith_slow);
                            }
                            x_reload_arenas(a);
                            c_check_exc(&comp, RAX);
                            x_patch_rel32(a, j_ad, a->len);
                            x_mov_mr(a, RBP, dst_off, RAX);
                        }
                    }
                    /* 2. Single atomic bump-alloc for 1 GsObj + bk contiguous GsProps! */
                    x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, meta_flags));
                    x_test32_ri(a, RAX, 2);
                    size_t j_bs1 = x_jcc_rel32(a, CC_NE);
                    x_mov_rm(a, RSI, RBX, (int32_t)offsetof(JitCtx, lens));
                    x_mov_rm(a, RAX, RSI, 8 * 8); /* gc_free */
                    x_test_rr(a, RAX, RAX);
                    size_t j_bs2 = x_jcc_rel32(a, CC_NS);
                    x_mov_rm(a, R10, RSI, 0); /* oid = lens[0] */
                    x_cmp_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, objs_cap));
                    size_t j_bs3 = x_jcc_rel32(a, CC_GE);
                    x_mov_rm(a, R9, RSI, 8); /* np = lens[1] */
                    x_lea_rm(a, RAX, R9, bk);
                    x_cmp_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, props_cap));
                    size_t j_bs4 = x_jcc_rel32(a, CC_G);
                    /* Commit lens[0] = oid + 1, lens[1] = np + bk */
                    x_mov_mr(a, RSI, 8, RAX);
                    x_lea_rm(a, RAX, R10, 1);
                    x_mov_mr(a, RSI, 0, RAX);
                    /* Init GsObj[oid] with first=np, last=np+bk-1, count=bk */
                    x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
                    x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, p_object));
                    x_mov32_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, proto), RAX);
                    x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, cls), 0x00000100);
                    x_mov8_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, ctor), 0);
                    x_mov8_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, indexed), 0);
                    x_mov32_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, first), R9);
                    x_lea_rm(a, RAX, R9, bk - 1);
                    x_mov32_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, last), RAX);
                    x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, count), bk);
                    x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, el_start), 0);
                    x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, shape), -1);
                    x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, el_len), 0);
                    x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, el_cap), 0);
                    x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx), -1);
                    x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, owner_realm), -1);
                    x_mov_ri64(a, RAX, (uint64_t)-1LL);
                    x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, a), RAX);
                    x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, b), RAX);
                    x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, c), RAX);
                    x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, d), RAX);
                    x_mov_ri64(a, RAX, PV_UNDEF);
                    x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, pv), RAX);
                    /* Write all bk GsProps directly! */
                    x_imul_rri(a, R8, R9, (int32_t)sizeof(GsProp));
                    for (int m = 0; m < bk; m++) {
                        int32_t base_d = m * (int32_t)sizeof(GsProp);
                        x_mov32_mi_sib(a, R13, R8, 0, base_d + (int32_t)offsetof(GsProp, key), b_keys[m]);
                        x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp + 1 + m));
                        x_mov_mr_sib(a, R13, R8, 0, base_d + (int32_t)offsetof(GsProp, v), RAX);
                        x_mov8_mi_sib(a, R13, R8, 0, base_d + (int32_t)offsetof(GsProp, flags), PF_DEFAULT);
                        if (m < bk - 1) {
                            x_lea_rm(a, RAX, R9, m + 1);
                            x_mov32_mr_sib(a, R13, R8, 0, base_d + (int32_t)offsetof(GsProp, next), RAX);
                        } else {
                            x_mov32_mi_sib(a, R13, R8, 0, base_d + (int32_t)offsetof(GsProp, next), -1);
                        }
                    }
                    x_mov32_rr(a, RAX, R10);
                    x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
                    x_add_rr(a, RAX, R10);
                    size_t j_bdone = x_jmp_rel32(a);

                    /* Slow path: jit_h_new_obj_batch(ctx, keys, vals, bk) */
                    size_t bsl = a->len;
                    x_patch_rel32(a, j_bs1, bsl); x_patch_rel32(a, j_bs2, bsl);
                    x_patch_rel32(a, j_bs3, bsl); x_patch_rel32(a, j_bs4, bsl);
                    x_sub_ri(a, RSP, 80); /* [0..23]=keys[6], [24..71]=vals[6] */
                    for (int m = 0; m < bk; m++) {
                        x_mov32_mi(a, RSP, m * 4, b_keys[m]);
                        x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp + 1 + m));
                        x_mov_mr(a, RSP, 24 + m * 8, RAX);
                    }
                    x_mov_rr(a, RDI, RBX);
                    x_mov_rr(a, RSI, RSP);
                    x_lea_rm(a, RDX, RSP, 24);
                    x_mov_ri64(a, RCX, (uint64_t)bk);
                    x_call_abs(a, (const void *)jit_h_new_obj_batch);
                    x_add_ri(a, RSP, 80);
                    x_reload_arenas(a);

                    x_patch_rel32(a, j_bdone, a->len);
                    x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                    pc = b_val_end[bk - 1];
                    in = &insns[pc];
                    break;
                }
                /* Fall through to single OP_NEW_OBJECT */
            }
            case OP_NEW_ARRAY: {
                int is_arr = (in->op == OP_NEW_ARRAY);
                /* Inline fast bump allocation when single-realm, gc_free < 0, lens[0] < objs_cap */
                x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, meta_flags));
                x_test32_ri(a, RAX, 2);
                size_t j_no_s1 = x_jcc_rel32(a, CC_NE);
                x_mov_rm(a, RSI, RBX, (int32_t)offsetof(JitCtx, lens));
                x_mov_rm(a, RAX, RSI, 8 * 8); /* gc_free */
                x_test_rr(a, RAX, RAX);
                size_t j_no_s2 = x_jcc_rel32(a, CC_NS);
                x_mov_rm(a, R10, RSI, 0); /* oid = lens[0] */
                x_cmp_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, objs_cap));
                size_t j_no_s3 = x_jcc_rel32(a, CC_GE);
                x_lea_rm(a, RAX, R10, 1);
                x_mov_mr(a, RSI, 0, RAX);
                x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
                x_mov_rm(a, RAX, RBX, is_arr ? (int32_t)offsetof(JitCtx, p_array) : (int32_t)offsetof(JitCtx, p_object));
                x_mov32_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, proto), RAX);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, cls), is_arr ? 0x00000101 : 0x00000100);
                x_mov8_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, ctor), 0);
                x_mov8_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, indexed), 0);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, first), -1);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, last), -1);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, count), 0);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, el_start), 0);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, shape), -1);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, el_len), 0);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, el_cap), 0);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx), -1);
                x_mov32_mi_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, owner_realm), -1);
                x_mov_ri64(a, RAX, (uint64_t)-1LL);
                x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, a), RAX);
                x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, b), RAX);
                x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, c), RAX);
                x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, d), RAX);
                x_mov_ri64(a, RAX, PV_UNDEF);
                x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, pv), RAX);
                x_mov32_rr(a, RAX, R10);
                x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
                x_add_rr(a, RAX, R10);
                size_t j_no_done = x_jmp_rel32(a);

                size_t sl = a->len;
                x_patch_rel32(a, j_no_s1, sl); x_patch_rel32(a, j_no_s2, sl); x_patch_rel32(a, j_no_s3, sl);
                x_mov_rr(a, RDI, RBX);
                x_call_abs(a, is_arr ? (const void *)jit_h_new_array : (const void *)jit_h_new_obj);
                x_reload_arenas(a);
                x_patch_rel32(a, j_no_done, a->len);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            }
            case OP_DEFINE_FIELD: {
                /* Inline fast bump-alloc prop onto freshly constructed literal object! */
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2)); /* obj_pv */
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1)); /* val_pv */
                x_mov32_rr(a, R10, RSI);
                x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
                x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
                x_cmp32_ri(a, RAX, OC_PLAIN);
                size_t j_df_s1 = x_jcc_rel32(a, CC_NE);
                x_movsxd_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, count));
                x_cmp32_ri(a, R8, SMALL_PROPS);
                size_t j_df_s2 = x_jcc_rel32(a, CC_GE);
                x_movzx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, indexed));
                x_test_rr(a, RAX, RAX);
                size_t j_df_s3 = x_jcc_rel32(a, CC_NE);
                x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, shape));
                x_cmp32_ri(a, RAX, -1);
                size_t j_df_s4 = x_jcc_rel32(a, CC_NE);
                x_movsxd_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, seed_idx));
                x_test_rr(a, RAX, RAX);
                size_t j_df_s5 = x_jcc_rel32(a, CC_NS);
                /* Check props headroom */
                x_mov_rm(a, RDI, RBX, (int32_t)offsetof(JitCtx, lens));
                x_mov_rm(a, R9, RDI, 8); /* np = lens[1] */
                x_cmp_rm(a, R9, RBX, (int32_t)offsetof(JitCtx, props_cap));
                size_t j_df_s6 = x_jcc_rel32(a, CC_GE);
                /* If count > 0, check existing props don't already contain key */
                x_movsxd_rm_sib(a, RDX, R12, R11, 0, (int32_t)offsetof(GsObj, first));
                x_test_rr(a, RDX, RDX);
                size_t j_df_empty = x_jcc_rel32(a, CC_S);
                size_t dup_loop = a->len;
                x_imul_rri(a, RAX, RDX, (int32_t)sizeof(GsProp));
                x_movsxd_rm_sib(a, R10, R13, RAX, 0, (int32_t)offsetof(GsProp, key));
                x_cmp32_ri(a, R10, in->a);
                size_t j_df_s7 = x_jcc_rel32(a, CC_E);
                x_movsxd_rm_sib(a, RDX, R13, RAX, 0, (int32_t)offsetof(GsProp, next));
                x_test_rr(a, RDX, RDX);
                x_jcc_to(a, CC_NS, dup_loop);
                /* Link old last -> np */
                x_movsxd_rm_sib(a, RDX, R12, R11, 0, (int32_t)offsetof(GsObj, last));
                x_imul_rri(a, RDX, RDX, (int32_t)sizeof(GsProp));
                x_mov32_mr_sib(a, R13, RDX, 0, (int32_t)offsetof(GsProp, next), R9);
                size_t j_df_linked = x_jmp_rel32(a);

                x_patch_rel32(a, j_df_empty, a->len);
                x_mov32_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, first), R9);

                x_patch_rel32(a, j_df_linked, a->len);
                x_mov32_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, last), R9);
                x_add_ri(a, R8, 1);
                x_mov32_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, count), R8);
                x_lea_rm(a, RAX, R9, 1);
                x_mov_mr(a, RDI, 8, RAX); /* lens[1] = np + 1 */
                x_imul_rri(a, R9, R9, (int32_t)sizeof(GsProp));
                x_mov32_mi_sib(a, R13, R9, 0, (int32_t)offsetof(GsProp, key), in->a);
                x_mov_mr_sib(a, R13, R9, 0, (int32_t)offsetof(GsProp, v), RCX);
                x_mov8_mi_sib(a, R13, R9, 0, (int32_t)offsetof(GsProp, flags), PF_DEFAULT);
                x_mov32_mi_sib(a, R13, R9, 0, (int32_t)offsetof(GsProp, next), -1);
                size_t j_df_done = x_jmp_rel32(a);

                size_t sl = a->len;
                x_patch_rel32(a, j_df_s1, sl); x_patch_rel32(a, j_df_s2, sl); x_patch_rel32(a, j_df_s3, sl);
                x_patch_rel32(a, j_df_s4, sl); x_patch_rel32(a, j_df_s5, sl); x_patch_rel32(a, j_df_s6, sl);
                x_patch_rel32(a, j_df_s7, sl);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)in->a);
                x_call_abs(a, (const void *)jit_h_define_field);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_patch_rel32(a, j_df_done, a->len);
                break;
            }
            case OP_ARRAY_PUSH: {
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov32_rr(a, R10, RSI);
                x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
                x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
                x_cmp32_ri(a, RAX, OC_ARRAY);
                size_t j_ap_s1 = x_jcc_rel32(a, CC_NE);
                x_mov32_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
                x_mov32_rm_sib(a, R9, R12, R11, 0, (int32_t)offsetof(GsObj, el_cap));
                x_cmp_rr(a, R8, R9);
                size_t j_ap_s2 = x_jcc_rel32(a, CC_AE);
                x_mov32_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, el_start));
                x_add_rr(a, RAX, R8);
                x_mov_mr_sib(a, R14, RAX, 3, 0, RDX);
                x_add_ri(a, R8, 1);
                x_mov32_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, el_len), R8);
                size_t j_ap_done = x_jmp_rel32(a);

                size_t sl = a->len;
                x_patch_rel32(a, j_ap_s1, sl); x_patch_rel32(a, j_ap_s2, sl);
                x_mov_rr(a, RDI, RBX);
                x_call_abs(a, (const void *)jit_h_array_push_elem);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_patch_rel32(a, j_ap_done, a->len);
                break;
            }
            case OP_CLOSURE:
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, (uint64_t)(int64_t)in->a);
                x_mov_rm(a, RDX, RBP, OFF_CUR_ENV);
                x_call_abs(a, (const void *)jit_h_closure);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_ADD: case OP_SUB: case OP_MUL: case OP_DIV: case OP_MOD: case OP_EXP:
                c_emit_arith_bin(&comp, in->op, sp, abs_pc);
                break;
            case OP_SHL: case OP_SAR: case OP_SHR: case OP_BAND: case OP_BOR: case OP_BXOR:
                c_emit_bit_bin(&comp, in->op, sp, abs_pc);
                break;
            case OP_LT: case OP_GT: case OP_LE: case OP_GE: {
                int32_t next_pc = pc + in->len;
                if (next_pc < clen && !insns[next_pc].is_target && insns[next_pc].reachable &&
                    (insns[next_pc].op == OP_JF || insns[next_pc].op == OP_JT)) {
                    int fmode = (insns[next_pc].op == OP_JF) ? 1 : 2;
                    c_emit_rel_cmp(&comp, in->op, sp, abs_pc, fmode, insns[next_pc].a);
                    pc = next_pc;
                    in = &insns[pc];
                } else {
                    c_emit_rel_cmp(&comp, in->op, sp, abs_pc, 0, 0);
                }
                break;
            }
            case OP_LT_LOCAL_JF:
            case OP_LE_LOCAL_JF: {
                c_load_local(&comp, RDX, in->a);
                c_load_local(&comp, RCX, in->b);
                size_t j_s1 = x_jnot_num(a, RDX, R10);
                size_t j_s2 = x_jnot_num(a, RCX, R10);
                x_movq_xr(a, XMM0, RDX);
                x_movq_xr(a, XMM1, RCX);
                x_ucomisd(a, XMM1, XMM0);
                c_add_fixup(&comp, x_jcc_rel32(a, in->op == OP_LT_LOCAL_JF ? CC_BE : CC_B), in->c);
                size_t j_d = x_jmp_rel32(a);
                size_t sl = a->len;
                x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, in->op == OP_LT_LOCAL_JF ? OP_LT : OP_LE);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_cmp_slow);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_test32_ri(a, RAX, 1);
                c_add_fixup(&comp, x_jcc_rel32(a, CC_E), in->c);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_LT_IMM_JF:
            case OP_GT_IMM_JF: {
                c_load_local(&comp, RDX, in->a);
                size_t j_s1 = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RDX);
                x_mov_ri64(a, RAX, pv_from_f64((double)in->b));
                x_movq_xr(a, XMM1, RAX);
                if (in->op == OP_LT_IMM_JF) { x_ucomisd(a, XMM1, XMM0); c_add_fixup(&comp, x_jcc_rel32(a, CC_BE), in->c); }
                else                        { x_ucomisd(a, XMM0, XMM1); c_add_fixup(&comp, x_jcc_rel32(a, CC_BE), in->c); }
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s1, a->len);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, in->op == OP_LT_IMM_JF ? OP_LT : OP_GT);
                x_mov_ri64(a, RCX, pv_from_f64((double)in->b));
                x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_cmp_slow);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_test32_ri(a, RAX, 1);
                c_add_fixup(&comp, x_jcc_rel32(a, CC_E), in->c);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_LT_LEN_JF: {
                c_load_local(&comp, RSI, in->a);
                c_load_local(&comp, RDX, in->b);
                size_t j_s1 = x_jnot_num(a, RSI, R10);
                x_mov_rr(a, R10, RDX);
                x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
                size_t j_chk_str = x_jcc_rel32(a, CC_NE);
                x_mov32_rr(a, R10, RDX);
                x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
                x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
                x_cmp32_ri(a, RAX, OC_ARRAY);
                size_t j_s3 = x_jcc_rel32(a, CC_NE);
                x_mov32_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, el_len));
                size_t j_cmp = x_jmp_rel32(a);
                x_patch_rel32(a, j_chk_str, a->len);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_STR);
                size_t j_s2 = x_jcc_rel32(a, CC_NE);
                x_mov32_rr(a, R10, RDX);
                x_imul_rri(a, R11, R10, (int32_t)sizeof(GsStr));
                x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, strs));
                x_mov_rm_sib(a, RAX, R10, R11, 0, (int32_t)offsetof(GsStr, len));
                x_patch_rel32(a, j_cmp, a->len);
                x_cvtsi2sd64(a, XMM1, RAX);
                x_movq_xr(a, XMM0, RSI);
                x_ucomisd(a, XMM1, XMM0);
                c_add_fixup(&comp, x_jcc_rel32(a, CC_BE), in->c);
                size_t j_d = x_jmp_rel32(a);
                size_t sl = a->len;
                x_patch_rel32(a, j_s1, sl); x_patch_rel32(a, j_s2, sl); x_patch_rel32(a, j_s3, sl);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_lt_len_slow);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_test_rr(a, RAX, RAX);
                c_add_fixup(&comp, x_jcc_rel32(a, CC_E), in->c);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_SEQ:
            case OP_SNE: {
                int neg = (in->op == OP_SNE);
                int32_t next_pc = pc + in->len;
                int fuse_mode = 0;
                int32_t fuse_tgt = 0;
                if (next_pc < clen && !insns[next_pc].is_target && insns[next_pc].reachable &&
                    (insns[next_pc].op == OP_JF || insns[next_pc].op == OP_JT)) {
                    fuse_mode = (insns[next_pc].op == OP_JF) ? 1 : 2;
                    fuse_tgt = insns[next_pc].a;
                }
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                /* Fast path: both numbers -> ucomisd */
                size_t j_not_n1 = x_jnot_num(a, RSI, R10);
                size_t j_not_n2 = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RSI);
                x_movq_xr(a, XMM1, RDX);
                x_ucomisd(a, XMM0, XMM1);
                if (fuse_mode != 0) {
                    int eq_jumps = (fuse_mode == 2) ^ neg;
                    if (eq_jumps) {
                        size_t j_np = x_jcc_rel32(a, CC_P);
                        c_add_fixup(&comp, x_jcc_rel32(a, CC_E), fuse_tgt);
                        x_patch_rel32(a, j_np, a->len);
                    } else {
                        c_add_fixup(&comp, x_jcc_rel32(a, CC_P), fuse_tgt);
                        c_add_fixup(&comp, x_jcc_rel32(a, CC_NE), fuse_tgt);
                    }
                    size_t j_nd = x_jmp_rel32(a);

                    /* Non-number path (or mixed num/non-num) */
                    size_t tag_l = a->len;
                    x_patch_rel32(a, j_not_n1, tag_l); x_patch_rel32(a, j_not_n2, tag_l);
                    /* Exact bit equality (handles interned strings, objs, bools, null, undef in 1 cmp!) */
                    x_cmp_rr(a, RSI, RDX);
                    size_t j_tneq = x_jcc_rel32(a, CC_NE);
                    if (eq_jumps) c_add_fixup(&comp, x_jmp_rel32(a), fuse_tgt);
                    size_t j_td1 = x_jmp_rel32(a);

                    x_patch_rel32(a, j_tneq, a->len);
                    /* Unequal bits: only possibly equal if BOTH are VK_STR or BOTH are VK_BIG! */
                    x_mov_rr(a, R8, RSI); x_shr_ri(a, R8, 32);
                    x_mov_rr(a, R9, RDX); x_shr_ri(a, R9, 32);
                    x_cmp32_rr(a, R8, R9);
                    size_t j_diff1 = x_jcc_rel32(a, CC_NE);
                    x_cmp32_ri(a, R8, (int32_t)HI_TAG_STR);
                    size_t j_both_str = x_jcc_rel32(a, CC_E);
                    x_cmp32_ri(a, R8, (int32_t)HI_TAG_BIG);
                    size_t j_diff2 = x_jcc_rel32(a, CC_NE);
                    x_patch_rel32(a, j_both_str, a->len);
                    x_mov_rr(a, RDI, RBX);
                    x_call_abs(a, (const void *)jit_h_seq);
                    x_test_rr(a, RAX, RAX);
                    c_add_fixup(&comp, x_jcc_rel32(a, eq_jumps ? CC_NE : CC_E), fuse_tgt);
                    size_t j_td2 = x_jmp_rel32(a);

                    size_t diff_l = a->len;
                    x_patch_rel32(a, j_diff1, diff_l); x_patch_rel32(a, j_diff2, diff_l);
                    if (!eq_jumps) c_add_fixup(&comp, x_jmp_rel32(a), fuse_tgt);

                    size_t sd = a->len;
                    x_patch_rel32(a, j_nd, sd); x_patch_rel32(a, j_td1, sd); x_patch_rel32(a, j_td2, sd);
                    pc = next_pc;
                    in = &insns[pc];
                } else {
                    size_t j_np = x_jcc_rel32(a, CC_P);
                    size_t j_ne = x_jcc_rel32(a, CC_NE);
                    x_mov_ri64(a, RAX, neg ? PV_FALSE : PV_TRUE);
                    size_t j_nd1 = x_jmp_rel32(a);
                    size_t nfl = a->len;
                    x_patch_rel32(a, j_np, nfl); x_patch_rel32(a, j_ne, nfl);
                    x_mov_ri64(a, RAX, neg ? PV_TRUE : PV_FALSE);
                    size_t j_nd2 = x_jmp_rel32(a);

                    size_t tag_l = a->len;
                    x_patch_rel32(a, j_not_n1, tag_l); x_patch_rel32(a, j_not_n2, tag_l);
                    x_cmp_rr(a, RSI, RDX);
                    size_t j_tneq = x_jcc_rel32(a, CC_NE);
                    x_mov_ri64(a, RAX, neg ? PV_FALSE : PV_TRUE);
                    size_t j_td1 = x_jmp_rel32(a);
                    x_patch_rel32(a, j_tneq, a->len);
                    x_mov_rr(a, R8, RSI); x_shr_ri(a, R8, 32);
                    x_mov_rr(a, R9, RDX); x_shr_ri(a, R9, 32);
                    x_cmp32_rr(a, R8, R9);
                    size_t j_df1 = x_jcc_rel32(a, CC_NE);
                    x_cmp32_ri(a, R8, (int32_t)HI_TAG_STR);
                    size_t j_bs = x_jcc_rel32(a, CC_E);
                    x_cmp32_ri(a, R8, (int32_t)HI_TAG_BIG);
                    size_t j_df2 = x_jcc_rel32(a, CC_NE);
                    x_patch_rel32(a, j_bs, a->len);
                    x_mov_rr(a, RDI, RBX);
                    x_call_abs(a, (const void *)jit_h_seq);
                    x_test_rr(a, RAX, RAX);
                    size_t j_heq = x_jcc_rel32(a, CC_NE);
                    size_t df_l = a->len;
                    x_patch_rel32(a, j_df1, df_l); x_patch_rel32(a, j_df2, df_l);
                    x_mov_ri64(a, RAX, neg ? PV_TRUE : PV_FALSE);
                    size_t j_td2 = x_jmp_rel32(a);
                    x_patch_rel32(a, j_heq, a->len);
                    x_mov_ri64(a, RAX, neg ? PV_FALSE : PV_TRUE);

                    size_t sd = a->len;
                    x_patch_rel32(a, j_nd1, sd); x_patch_rel32(a, j_nd2, sd);
                    x_patch_rel32(a, j_td1, sd); x_patch_rel32(a, j_td2, sd);
                    x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                }
                break;
            }
            case OP_EQ:
            case OP_NE:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, RCX, in->op == OP_NE ? 1 : 0);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_loose_eq);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                break;
            case OP_NEG: {
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                size_t j_s = x_jnot_num(a, RDX, R10);
                /* Check NaN before flipping sign bit (keep PV_NAN positive!) */
                x_mov_ri64(a, R10, PV_NAN);
                x_cmp_rr(a, RDX, R10);
                size_t j_nan = x_jcc_rel32(a, CC_E);
                x_mov_ri64(a, R10, 0x8000000000000000ULL);
                /* 64-bit XOR RDX, R10 */
                rex_opt(a, 1, R10, RDX); e8(a, 0x31); modrm_reg(a, R10, RDX);
                x_patch_rel32(a, j_nan, a->len);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RDX);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 20); x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_PLUS:
            case OP_TO_NUMERIC: {
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                size_t j_s = x_jnot_num(a, RDX, R10);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TO_NUM);
                x_mov_ri64(a, RCX, in->op == OP_TO_NUMERIC ? 1 : 0);
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_INC:
            case OP_DEC: {
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                size_t j_s = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RDX);
                x_mov_ri64(a, RAX, in->op == OP_INC ? 0x3FF0000000000000ULL : 0xBFF0000000000000ULL);
                x_movq_xr(a, XMM1, RAX);
                x_addsd(a, XMM0, XMM1);
                x_box_f64_canon(a, RAX, XMM0);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 21); x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, R8, in->op == OP_DEC ? 1 : 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_BNOT: {
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                size_t j_s = x_jnot_num(a, RDX, R10);
                x_movq_xr(a, XMM0, RDX);
                c_emit_to_int32_from_f64(&comp, XMM0, R8);
                x_not32(a, R8);
                x_movsxd_rr(a, R8, R8);
                x_cvtsi2sd64(a, XMM0, R8);
                x_movq_rx(a, RAX, XMM0);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_s, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 0); x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                x_patch_rel32(a, j_d, a->len);
                break;
            }
            case OP_NOT: {
                int32_t next_pc = pc + in->len;
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                if (next_pc < clen && !insns[next_pc].is_target && insns[next_pc].reachable &&
                    (insns[next_pc].op == OP_JF || insns[next_pc].op == OP_JT)) {
                    c_emit_cond_jump(&comp, RAX, insns[next_pc].op == OP_JF ? 1 : 0, insns[next_pc].a);
                    pc = next_pc;
                    in = &insns[pc];
                } else {
                    c_emit_not_val(&comp, RAX, sp - 1);
                }
                break;
            }
            case OP_TYPEOF:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 1));
                x_call_abs(a, (const void *)jit_h_typeof);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                break;
            case OP_TO_STRING: {
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rr(a, R10, RDX); x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_STR);
                size_t j_already = x_jcc_rel32(a, CC_E);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TO_STR);
                x_mov_ri64(a, RCX, 0); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                x_patch_rel32(a, j_already, a->len);
                break;
            }
            case OP_CONCAT: {
                int32_t cnt = in->a;
                int32_t bsz = ((cnt + 1) * 8 + 15) & ~15;
                x_sub_ri(a, RSP, bsz);
                for (int32_t i = 0; i < cnt; i++) {
                    x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - cnt + i));
                    x_mov_mr(a, RSP, i * 8, RAX);
                }
                x_mov_rr(a, RDI, RBX);
                x_mov_rr(a, RSI, RSP);
                x_mov_ri64(a, RDX, (uint64_t)cnt);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_concat);
                x_add_ri(a, RSP, bsz);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - cnt), RAX);
                break;
            }
            case OP_CALL: {
                int inlined = 0;
                int32_t fn_slot = sp - in->a - 2;
                int64_t cand_tmpl = -1;
                /* Priority 1: Tier-2 live CallIC feedback */
                if (is_tier2 && comp.fb_call_pcs) {
                    for (int32_t k = 0; k < comp.n_fb_calls; k++) {
                        if (comp.fb_call_pcs[k] == pc && comp.fb_call_ics[k] && comp.fb_call_ics[k]->tmpl >= 0) {
                            cand_tmpl = comp.fb_call_ics[k]->tmpl;
                            break;
                        }
                    }
                }
                /* Priority 2: Tier-1 static global-call peek (works on call #1 & top-level scripts!) */
                if (cand_tmpl < 0 && fn_slot >= 0 && fn_slot < 64 && gcall_stack[fn_slot] >= 0 &&
                    (ctx->world & 255) == 0 && ctx->global_obj >= 0) {
                    int32_t gname = gcall_stack[fn_slot];
                    int32_t gp = jit_own_prop_fast(ctx, (int32_t)ctx->global_obj, gname);
                    if (gp >= 0 && (ctx->props[gp].flags & (PF_ACCESSOR | PF_DELETED)) == 0) {
                        uint64_t fv = ctx->props[gp].v;
                        if (fv >= PV_TAG && pv_k(fv) == VK_OBJ) {
                            const GsObj *fo = &ctx->objs[pv_r(fv)];
                            if (fo->cls == OC_FUNC && fn_world(fo->pv) == ctx->world) {
                                cand_tmpl = fo->a;
                            }
                        }
                    }
                    /* For top-level scripts defining `function foo(){...}` before calling it:
                     * scan this template's bytecode for OP_CLOSURE(ct) + OP_SET_GLOBAL(gname)! */
                    if (cand_tmpl < 0) {
                        for (int32_t q = 0; q < clen; ) {
                            DecInsn *qi = &insns[q];
                            int32_t qn = q + (qi->len ? qi->len : 1);
                            if (qi->reachable && qi->op == OP_CLOSURE && qn < clen &&
                                insns[qn].reachable && insns[qn].op == OP_SET_GLOBAL && insns[qn].a == gname) {
                                cand_tmpl = qi->a;
                                break;
                            }
                            q = qn;
                        }
                    }
                }
                if (fn_slot >= 0 && fn_slot < 64) gcall_stack[fn_slot] = -1;
                if (cand_tmpl >= 0 && cand_tmpl != tmpl) {
                    inlined = c_emit_inlined_call(&comp, cand_tmpl, sp, in->a, abs_pc, pc);
                }
                if (!inlined) {
                    c_emit_call(&comp, sp, in->a, abs_pc, pc);
                }
                break;
            }
            case OP_NEW: {
                int32_t argc = in->a;
                int32_t fn_slot = sp - argc - 1;
                int32_t bsz = ((argc + 1) * 8 + 15) & ~15;
                x_sub_ri(a, RSP, bsz);
                for (int32_t i = 0; i < argc; i++) {
                    x_mov_rm(a, RAX, RBP, c_stk_off(&comp, fn_slot + 1 + i));
                    x_mov_mr(a, RSP, i * 8, RAX);
                }
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, fn_slot));
                x_mov_rr(a, RDX, RSP);
                x_mov_ri64(a, RCX, (uint64_t)argc);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)(abs_pc + in->len));
                x_call_abs(a, (const void *)jit_h_new);
                x_add_ri(a, RSP, bsz);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, fn_slot), RAX);
                break;
            }
            case OP_JMP:
            case OP_REDUCE:
            case OP_REDUCE_RESULT:
            case OP_SCAN:
            case OP_SCAN_RESULT: {
                int32_t tgt = uloop_backedge_target(ctx, in);
                if (active_ul >= 0 && pc == uloops[active_ul].tail && tgt == uloops[active_ul].head) {
                    /* Boxed fallback loop backedge jumps to boxed_head (not re-entering failed unboxed guard!) */
                    x_jmp_to(a, active_boxed_head);
                    for (size_t k = 0; k < active_nbails; k++) {
                        x_patch_rel32(a, active_bpatches[k], boxed_pc_off[active_bpcs[k]]);
                    }
                    free(active_bpatches); free(active_bpcs);
                    active_bpatches = NULL; active_bpcs = NULL; active_nbails = 0;
                    active_ul = -1;
                } else if (in->op == OP_SCAN && in->b >= 0 && in->a >= 0 && in->a < clen && in->b < clen &&
                           in->c >= 0 && in->c < clen && in->d >= 0 && in->d < clen) {
                    /* Direct C fast scan loop for Array / static NodeList / live NodeList! */
                    const DecInsn *ti = &insns[in->a];
                    const DecInsn *ni = &insns[in->b];
                    int at_ok = 0, at_hops = 0, at_slot = 0;
                    int arr_ok = 0, arr_hops = 0, arr_slot = 0;
                    int nk = 0, n_hops = 0, n_slot = 0;
                    uint64_t n_const = PV_UNDEF;
                    if (ti->op == OP_LT_LEN_JF) {
                        at_ok = 1; at_hops = 0; at_slot = ti->a;
                        arr_ok = 1; arr_hops = 0; arr_slot = ti->b;
                    } else if (ti->op == OP_GET_LOCAL || ti->op == OP_GET_VAR) {
                        at_ok = 1;
                        at_hops = (ti->op == OP_GET_LOCAL) ? 0 : ti->a;
                        at_slot = (ti->op == OP_GET_LOCAL) ? ti->a : ti->b;
                        int32_t apc = in->a + ti->len;
                        if (apc < clen) {
                            const DecInsn *ai = &insns[apc];
                            if (ai->op == OP_GET_LOCAL || ai->op == OP_GET_LOCAL_PROP) {
                                arr_ok = 1; arr_hops = 0; arr_slot = ai->a;
                            } else if (ai->op == OP_GET_VAR) {
                                arr_ok = 1; arr_hops = ai->a; arr_slot = ai->b;
                            }
                        }
                    }
                    if (ni->op == OP_GET_LOCAL) { nk = 1; n_hops = 0; n_slot = ni->a; }
                    else if (ni->op == OP_GET_VAR) { nk = 1; n_hops = ni->a; n_slot = ni->b; }
                    else if (ni->op == OP_CONST && ni->a >= 0 && ni->a < ctx->consts_len) {
                        nk = 2; n_const = ctx->consts[ni->a];
                    }
                    if (at_ok && arr_ok && nk != 0) {
                        /* RSI = &at_slot */
                        if (comp.flat_locals && at_hops == 0) {
                            x_lea_rm(a, RSI, RBP, c_loc_off(&comp, at_slot));
                        } else {
                            c_resolve_var_slot(&comp, at_hops, at_slot);
                            x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                            x_lea_sib(a, RSI, R11, R10, 3, 0);
                        }
                        /* RDX = arr_pv */
                        if (arr_hops == 0) {
                            c_load_local(&comp, RDX, arr_slot);
                        } else {
                            c_resolve_var_slot(&comp, arr_hops, arr_slot);
                            x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                            x_mov_rm_sib(a, RDX, R11, R10, 3, 0);
                        }
                        /* RCX = needle_pv */
                        if (nk == 2) {
                            x_mov_ri64(a, RCX, n_const);
                        } else if (n_hops == 0) {
                            c_load_local(&comp, RCX, n_slot);
                        } else {
                            c_resolve_var_slot(&comp, n_hops, n_slot);
                            x_mov_rm(a, R11, RBX, (int32_t)offsetof(JitCtx, env_vals));
                            x_mov_rm_sib(a, RCX, R11, R10, 3, 0);
                        }
                        x_mov_rr(a, RDI, RBX);
                        x_call_abs(a, (const void *)jit_h_scan_op);
                        x_cmp32_ri(a, RAX, 1);
                        c_add_fixup(&comp, x_jcc_rel32(a, CC_E), in->c);
                        c_add_fixup(&comp, x_jcc_rel32(a, CC_G), in->d);
                        c_add_fixup(&comp, x_jmp_rel32(a), in->a);
                    } else {
                        c_add_fixup(&comp, x_jmp_rel32(a), tgt);
                    }
                } else {
                    c_add_fixup(&comp, x_jmp_rel32(a), tgt);
                }
                break;
            }
            case OP_JF:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_cond_jump(&comp, RAX, 0, in->a);
                break;
            case OP_JT:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_cond_jump(&comp, RAX, 1, in->a);
                break;
            case OP_JF_KEEP:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_cond_jump(&comp, RAX, 0, in->a);
                break;
            case OP_JT_KEEP:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                c_emit_cond_jump(&comp, RAX, 1, in->a);
                break;
            case OP_JNN_KEEP: {
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rr(a, R10, RAX); x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_UNDEF);
                size_t j_nu = x_jcc_rel32(a, CC_E);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
                c_add_fixup(&comp, x_jcc_rel32(a, CC_NE), in->a);
                x_patch_rel32(a, j_nu, a->len);
                break;
            }
            case OP_JNULLISH: {
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rr(a, R10, RAX); x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_UNDEF);
                size_t j_is_n = x_jcc_rel32(a, CC_E);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
                size_t j_not_n = x_jcc_rel32(a, CC_NE);
                x_patch_rel32(a, j_is_n, a->len);
                x_mov_ri64(a, RAX, PV_UNDEF);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - in->a - 1), RAX);
                c_add_fixup(&comp, x_jmp_rel32(a), in->b);
                x_patch_rel32(a, j_not_n, a->len);
                break;
            }
            case OP_GET_ITER:
                x_sub_ri(a, RSP, 16);
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rr(a, RDX, RSP);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_get_iter);
                x_mov_rm(a, RDX, RSP, 0);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RDX);
                break;
            case OP_ITER_STEP: {
                /* Inline fast dense OC_ARRAY iterator path (0 C calls, 0 x_reload_arenas!) */
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2)); /* it_pv */
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1)); /* nx_pv */
                x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, native_iter_next));
                x_mov32_rr(a, RAX, RAX);
                x_mov_ri64(a, R10, PV_TAG | ((uint64_t)VK_OBJ << 32));
                x_add_rr(a, RAX, R10);
                x_cmp_rr(a, RDX, RAX);
                size_t j_is1 = x_jcc_rel32(a, CC_NE);
                size_t j_is2 = x_jnot_obj(a, RSI, R10);
                x_mov32_rr(a, R10, RSI);
                x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj)); /* it offset */
                x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
                x_cmp32_ri(a, RAX, OC_ITER);
                size_t j_is3 = x_jcc_rel32(a, CC_NE);
                x_mov_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, a));
                x_cmp_ri(a, RAX, ITK_ARRAY_VALUES);
                size_t j_is4 = x_jcc_rel32(a, CC_NE);
                x_mov_rm_sib(a, R8, R12, R11, 0, (int32_t)offsetof(GsObj, b)); /* arr_id */
                x_imul_rri(a, R8, R8, (int32_t)sizeof(GsObj));
                x_movsx8_rm_sib(a, RAX, R12, R8, 0, (int32_t)offsetof(GsObj, cls));
                x_cmp32_ri(a, RAX, OC_ARRAY);
                size_t j_is5 = x_jcc_rel32(a, CC_NE);
                x_mov_rm_sib(a, R9, R12, R11, 0, (int32_t)offsetof(GsObj, c)); /* idx */
                x_mov32_rm_sib(a, RCX, R12, R8, 0, (int32_t)offsetof(GsObj, el_len));
                x_cmp_rr(a, R9, RCX);
                size_t j_not_done = x_jcc_rel32(a, CC_L);
                /* Done! Set it->a = ITK_DONE and jump directly to in->a */
                x_mov_ri64(a, RAX, ITK_DONE);
                x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, a), RAX);
                c_add_fixup(&comp, x_jmp_rel32(a), in->a);

                x_patch_rel32(a, j_not_done, a->len);
                x_mov32_rm_sib(a, RAX, R12, R8, 0, (int32_t)offsetof(GsObj, el_cap));
                x_cmp_rr(a, RCX, RAX);
                size_t j_is6 = x_jcc_rel32(a, CC_A); /* el_len > el_cap -> slow */
                x_mov32_rm_sib(a, RAX, R12, R8, 0, (int32_t)offsetof(GsObj, el_start));
                x_add_rr(a, RAX, R9);
                x_mov_rm_sib(a, RAX, R14, RAX, 3, 0); /* eu */
                x_mov_ri64(a, R10, PV_HOLE);
                x_cmp_rr(a, RAX, R10);
                size_t j_is7 = x_jcc_rel32(a, CC_E);
                x_add_ri(a, R9, 1);
                x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, c), R9);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                size_t j_is_done = x_jmp_rel32(a);

                size_t sl = a->len;
                x_patch_rel32(a, j_is1, sl); x_patch_rel32(a, j_is2, sl); x_patch_rel32(a, j_is3, sl);
                x_patch_rel32(a, j_is4, sl); x_patch_rel32(a, j_is5, sl); x_patch_rel32(a, j_is6, sl);
                x_patch_rel32(a, j_is7, sl);
                x_sub_ri(a, RSP, 16);
                x_mov_rr(a, RDI, RBX);
                x_mov_rr(a, RCX, RSP);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_iter_step);
                x_mov_rm(a, RDX, RSP, 0);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_test_rr(a, RDX, RDX);
                c_add_fixup(&comp, x_jcc_rel32(a, CC_NE), in->a);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                x_patch_rel32(a, j_is_done, a->len);
                break;
            }
            case OP_ITER_CLOSE: {
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rr(a, R10, RDX);
                x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
                size_t j_ic_done1 = x_jcc_rel32(a, CC_NE);
                x_mov32_rr(a, R10, RDX);
                x_imul_rri(a, R11, R10, (int32_t)sizeof(GsObj));
                x_movsx8_rm_sib(a, RAX, R12, R11, 0, (int32_t)offsetof(GsObj, cls));
                x_cmp32_ri(a, RAX, OC_ITER);
                size_t j_ic_slow = x_jcc_rel32(a, CC_NE);
                x_mov_ri64(a, RAX, ITK_DONE);
                x_mov_mr_sib(a, R12, R11, 0, (int32_t)offsetof(GsObj, a), RAX);
                size_t j_ic_done2 = x_jmp_rel32(a);
                x_patch_rel32(a, j_ic_slow, a->len);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_ITER_CLOSE);
                /* RDX still has it_pv */
                x_mov_ri64(a, RCX, 0); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                size_t ic_end = a->len;
                x_patch_rel32(a, j_ic_done1, ic_end);
                x_patch_rel32(a, j_ic_done2, ic_end);
                break;
            }
            case OP_FOR_IN:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_for_in);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                break;
            case OP_FOR_IN_NEXT:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 1));
                x_mov32_rr(a, RSI, RSI);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_for_in_next);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_ri64(a, RDX, PV_HOLE);
                x_cmp_rr(a, RAX, RDX);
                c_add_fixup(&comp, x_jcc_rel32(a, CC_E), in->a);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_ARG: {
                int32_t idx = in->a;
                x_mov_rm(a, R9, RBP, OFF_ARGC);
                x_cmp_ri(a, R9, idx);
                size_t j_miss = x_jcc_rel32(a, CC_LE);
                if (idx == 0)      x_mov_rm(a, RAX, RBP, OFF_ARG0);
                else if (idx == 1) x_mov_rm(a, RAX, RBP, OFF_ARG1);
                else if (idx == 2) x_mov_rm(a, RAX, RBP, OFF_ARG2);
                else               x_mov_rm(a, RAX, RBP, 16 + (idx - 3) * 8);
                size_t j_d = x_jmp_rel32(a);
                x_patch_rel32(a, j_miss, a->len);
                x_mov_ri64(a, RAX, PV_UNDEF);
                x_patch_rel32(a, j_d, a->len);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            }
            case OP_COMPLETION:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_mr(a, RBP, c_stk_off(&comp, 0), RAX);
                break;
            case OP_SAVE_COMPLETION:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, 0));
                x_mov_ri64(a, RDX, PV_UNDEF);
                x_mov_mr(a, RBP, c_stk_off(&comp, 0), RDX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_SET_RET:
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_mr(a, RBP, OFF_RETVAL, RAX);
                break;
            case OP_TRY_PUSH:
            case OP_CATCH_PUSH: {
                /* Push handler record { target_pc, env, sp_slot } at handlers[hp++] */
                x_mov_rm(a, R10, RBP, OFF_HP);
                x_imul_rri(a, R11, R10, 24);
                x_lea_rm(a, RAX, RBP, comp.off_handlers);
                x_sub_rr(a, RAX, R11);
                /* Store handler pc index at [RAX - 8], env at [RAX - 16], sp at [RAX - 24] */
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)in->a);
                x_mov_mr(a, RAX, -8, RDX);
                x_mov_rm(a, RDX, RBP, OFF_CUR_ENV);
                x_mov_mr(a, RAX, -16, RDX);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)sp);
                x_mov_mr(a, RAX, -24, RDX);
                x_add_ri(a, R10, 1);
                x_mov_mr(a, RBP, OFF_HP, R10);
                break;
            }
            case OP_TRY_POP:
                x_mov_rm(a, R10, RBP, OFF_HP);
                x_sub_ri(a, R10, 1);
                x_mov_mr(a, RBP, OFF_HP, R10);
                break;
            case OP_THROW:
            case OP_RETHROW:
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_THROW_VAL);
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, RCX, 0); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_add_exc(&comp, x_jmp_rel32(a));
                break;
            case OP_THROW_CONST:
            case OP_THROW_TDZ:
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, JIT_REQ_THROW_ERR);
                x_mov_ri64(a, RDX, in->op == OP_THROW_CONST ? 3 : 1);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)in->a);
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_add_exc(&comp, x_jmp_rel32(a));
                break;
            case OP_INSTANCEOF:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_instanceof);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                break;
            case OP_IN:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_in);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                break;
            case OP_DEL_PROP:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_DEL_PROP);
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)in->a);
                x_mov_ri64(a, R8, (uint64_t)comp.strict); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                break;
            case OP_DEL_ELEM:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, RCX, (uint64_t)comp.strict);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_del_elem);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                break;
            case OP_REGEX:
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, (uint64_t)(int64_t)in->a);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)in->b);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_regex);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_TO_OBJECT: {
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rr(a, R10, RDX); x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_OBJ);
                size_t j_to_ok = x_jcc_rel32(a, CC_E);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TO_OBJ);
                x_mov_rm(a, RCX, RBX, (int32_t)offsetof(JitCtx, world));
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                x_patch_rel32(a, j_to_ok, a->len);
                break;
            }
            case OP_TO_KEY: {
                /* Zero-yield inline fast path: numbers, strings, and symbols are already keys! */
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rr(a, R10, RCX); x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_BASE);
                size_t j_tk_ok1 = x_jcc_rel32(a, CC_B);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_STR);
                size_t j_tk_ok2 = x_jcc_rel32(a, CC_E);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_SYM);
                size_t j_tk_ok3 = x_jcc_rel32(a, CC_E);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 1);
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                size_t tk_done = a->len;
                x_patch_rel32(a, j_tk_ok1, tk_done);
                x_patch_rel32(a, j_tk_ok2, tk_done);
                x_patch_rel32(a, j_tk_ok3, tk_done);
                break;
            }
            case OP_CHECK_OBJ: {
                /* Zero-yield inline fast path: non-nullish values pass destructuring check immediately! */
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rr(a, R10, RCX); x_shr_ri(a, R10, 32);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_UNDEF);
                size_t j_co_nullish = x_jcc_rel32(a, CC_E);
                x_cmp32_ri(a, R10, (int32_t)HI_TAG_NULL);
                size_t j_co_ok = x_jcc_rel32(a, CC_NE);
                x_patch_rel32(a, j_co_nullish, a->len);
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 2);
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1), RAX);
                x_patch_rel32(a, j_co_ok, a->len);
                break;
            }
            case OP_REST_ARGS: {
                x_mov_rm(a, RCX, RBP, OFF_ARGC);
                x_sub_ri(a, RSP, 512);
                x_mov_rm(a, RAX, RBP, OFF_ARG0); x_mov_mr(a, RSP, 0, RAX);
                x_mov_rm(a, RAX, RBP, OFF_ARG1); x_mov_mr(a, RSP, 8, RAX);
                x_mov_rm(a, RAX, RBP, OFF_ARG2); x_mov_mr(a, RSP, 16, RAX);
                x_cmp_ri(a, RCX, 3);
                size_t j_rd = x_jcc_rel32(a, CC_LE);
                x_mov_ri64(a, R8, 3);
                size_t rloop = a->len;
                x_mov_rm_sib(a, RAX, RBP, R8, 3, -8);
                x_mov_mr_sib(a, RSP, R8, 3, 0, RAX);
                x_add_ri(a, R8, 1);
                x_cmp_rr(a, R8, RCX);
                x_jcc_to(a, CC_L, rloop);
                x_patch_rel32(a, j_rd, a->len);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, (uint64_t)(int64_t)in->a);
                x_mov_rr(a, RDX, RSP);
                x_call_abs(a, (const void *)jit_h_rest_args);
                x_add_ri(a, RSP, 512);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            }
            case OP_DEFINE_ELEM:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 4);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 3)); x_mov32_rr(a, RCX, RCX);
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, R9,  RBP, c_stk_off(&comp, sp - 1));
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                break;
            case OP_SPREAD_OBJ:
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2)); x_mov32_rr(a, RSI, RSI);
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_spread_obj);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                break;
            case OP_ARRAY_SPREAD:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 6);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 2)); x_mov32_rr(a, RCX, RCX);
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                break;
            case OP_ARRAY_HOLE:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 7);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1)); x_mov32_rr(a, RCX, RCX);
                x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                break;
            case OP_SET_PROTO_LIT:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 8);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 2)); x_mov32_rr(a, RCX, RCX);
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                break;
            case OP_SET_FN_NAME:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 9);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 2));
                x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                break;
            case OP_SET_HOME_OBJ:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 10);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 2)); x_mov32_rr(a, RCX, RCX);
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 1)); x_mov32_rr(a, R8, R8);
                x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                break;
            case OP_SET_HOME_OBJ_K:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 11);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 3)); x_mov32_rr(a, RCX, RCX);
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, R9,  RBP, c_stk_off(&comp, sp - 1)); x_mov32_rr(a, R9, R9);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                break;
            case OP_DEFINE_ACCESSOR:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 12);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 3)); x_mov32_rr(a, RCX, RCX);
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, R9,  RBP, c_stk_off(&comp, sp - 1)); x_mov32_rr(a, R9, R9);
                x_sub_ri(a, RSP, 32);
                x_mov_ri64(a, RAX, (uint64_t)(int64_t)in->a); x_mov_mr(a, RSP, 0, RAX);
                x_mov_ri64(a, RAX, (uint64_t)(int64_t)in->b); x_mov_mr(a, RSP, 8, RAX);
                x_mov32_mi(a, RSP, 16, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_6);
                x_add_ri(a, RSP, 32);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                break;
            case OP_CALL_SPREAD:
            case OP_NEW_SPREAD: {
                int is_new = (in->op == OP_NEW_SPREAD);
                int32_t fn_slot = is_new ? (sp - 2) : (sp - 3);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, (uint64_t)is_new);
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, fn_slot));
                if (is_new) x_mov_ri64(a, RCX, PV_UNDEF);
                else x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, R8, RBP, c_stk_off(&comp, sp - 1)); x_mov32_rr(a, R8, R8);
                x_mov_ri64(a, R9, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_call_spread);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, fn_slot), RAX);
                break;
            }
            case OP_TEMPLATE_OBJ:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 14);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)abs_pc);
                x_mov_rm(a, R8, RBP, c_stk_off(&comp, sp - 2)); x_mov32_rr(a, R8, R8);
                x_mov_rm(a, R9, RBP, c_stk_off(&comp, sp - 1)); x_mov32_rr(a, R9, R9);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), RAX);
                break;
            case OP_ITER_VALUE: {
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 2));
                x_mov_ri64(a, R10, PV_UNDEF);
                x_cmp_rr(a, RSI, R10);
                size_t j_iv_done_already = x_jcc_rel32(a, CC_E);
                x_sub_ri(a, RSP, 16);
                x_mov_rr(a, RDI, RBX);
                /* RSI already it_pv */
                x_mov_rm(a, RDX, RBP, c_stk_off(&comp, sp - 1));
                x_mov_rr(a, RCX, RSP);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_iter_step);
                x_mov_rm(a, RDX, RSP, 0);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_test_rr(a, RDX, RDX);
                size_t j_nd = x_jcc_rel32(a, CC_E);
                x_mov_ri64(a, R10, PV_UNDEF);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), R10);
                x_patch_rel32(a, j_iv_done_already, a->len);
                x_mov_ri64(a, RAX, PV_UNDEF);
                x_patch_rel32(a, j_nd, a->len);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            }
            case OP_ITER_REST:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 16);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_ri64(a, R10, PV_UNDEF);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 2), R10);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp), RAX);
                break;
            case OP_CLOSE_THROW:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 17);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 3));
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 1));
                x_mov_ri64(a, R9, 0);
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_add_exc(&comp, x_jmp_rel32(a));
                break;
            case OP_COPY_REST: {
                int32_t n = in->a;
                int32_t bsz = ((n + 1) * 8 + 15) & ~15;
                x_sub_ri(a, RSP, bsz);
                for (int32_t i = 0; i < n; i++) {
                    x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - n + i));
                    x_mov_mr(a, RSP, i * 8, RAX);
                }
                x_mov_rr(a, RDI, RBX);
                x_mov_rm(a, RSI, RBP, c_stk_off(&comp, sp - 1 - n));
                x_mov_rr(a, RDX, RSP);
                x_mov_ri64(a, RCX, (uint64_t)n);
                x_mov_ri64(a, R8, (uint64_t)(int64_t)abs_pc);
                x_call_abs(a, (const void *)jit_h_copy_rest);
                x_add_ri(a, RSP, bsz);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 1 - n), RAX);
                break;
            }
            case OP_GET_SUPER:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 23);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 3));
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 2));
                x_mov_rm(a, R9,  RBP, c_stk_off(&comp, sp - 1));
                x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_simple);
                x_add_ri(a, RSP, 16);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 3), RAX);
                break;
            case OP_SET_SUPER:
                x_mov_rr(a, RDI, RBX); x_mov_ri64(a, RSI, JIT_REQ_TYPE_OP);
                x_mov_ri64(a, RDX, 24);
                x_mov_rm(a, RCX, RBP, c_stk_off(&comp, sp - 4));
                x_mov_rm(a, R8,  RBP, c_stk_off(&comp, sp - 3));
                x_mov_rm(a, R9,  RBP, c_stk_off(&comp, sp - 2));
                x_sub_ri(a, RSP, 32);
                x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1)); x_mov_mr(a, RSP, 0, RAX);
                x_mov_ri64(a, RAX, (uint64_t)comp.strict); x_mov_mr(a, RSP, 8, RAX);
                x_mov32_mi(a, RSP, 16, abs_pc);
                x_call_abs(a, (const void *)jit_h_yield_6);
                x_add_ri(a, RSP, 32);
                x_reload_arenas(a);
                c_check_exc(&comp, RAX);
                x_mov_mr(a, RBP, c_stk_off(&comp, sp - 4), RAX);
                break;
            case OP_RETURN:
            case OP_RET_UNDEF:
            case OP_RETURN_RET: {
                if (in->op == OP_RETURN) x_mov_rm(a, RAX, RBP, c_stk_off(&comp, sp - 1));
                else if (in->op == OP_RET_UNDEF) x_mov_ri64(a, RAX, PV_UNDEF);
                else x_mov_rm(a, RAX, RBP, OFF_RETVAL);
                if (!comp.flat_locals && (tm->flags & TF_CLOSED) != 0) {
                    /* Pop closed heap envs matching exec_return_val */
                    x_push(a, RAX); x_sub_ri(a, RSP, 8);
                    x_mov_rr(a, RDI, RBX);
                    x_mov_rm(a, RSI, RBP, OFF_ENTRY_ENV);
                    x_call_abs(a, (const void *)jit_h_env_drop);
                    x_add_ri(a, RSP, 8); x_pop(a, RAX);
                }
                x_mov_rm(a, R10, RBP, OFF_PREV_FOBJ);
                x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), R10);
                x_mov_rm(a, R10, RBP, OFF_PREV_TMPL);
                x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), R10);
                x_mov_rr(a, RSP, RBP);
                x_pop(a, RBP);
                x_ret(a);
                break;
            }
            default:
                ctx->scratch_ab = ab.buf; ctx->scratch_ab_cap = ab.cap;
                ctx->scratch_fixups = comp.fixups; ctx->scratch_fixups_cap = comp.capfix;
                ctx->scratch_exc = comp.exc_jumps; ctx->scratch_exc_cap = comp.capexc;
                free(boxed_pc_off); free(active_bpatches); free(active_bpcs);
                free(comp.rec_call_pcs); free(comp.rec_call_ics);
                jf->status = -1;
                return 0;
        }
        pc += in->len;
    }

    /* Stack overflow cold stub */
    x_patch_rel32(a, j_stk_ovf, a->len);
    x_mov_rr(a, RDI, RBX);
    x_mov_ri64(a, RSI, JIT_REQ_THROW_ERR);
    x_mov_ri64(a, RDX, 0);
    x_mov_ri64(a, RCX, 0); x_mov_ri64(a, R8, 0); x_mov_ri64(a, R9, 0);
    x_sub_ri(a, RSP, 16); x_mov32_mi(a, RSP, 0, cstart);
    x_call_abs(a, (const void *)jit_h_yield_simple);
    x_add_ri(a, RSP, 16);
    x_reload_arenas(a);
    x_mov_ri64(a, RAX, JIT_EXC);
    x_mov_rr(a, RSP, RBP);
    x_pop(a, RBP);
    x_ret(a);

    /* Unwind epilogue (checks local try/catch handlers if has_try, else returns JIT_EXC) */
    size_t unwind_lbl = a->len;
    for (size_t i = 0; i < comp.nexc; i++) x_patch_rel32(a, comp.exc_jumps[i].patch_at, unwind_lbl);
    if (has_try) {
        size_t unwind_loop = a->len;
        x_mov_rm(a, R10, RBP, OFF_HP);
        x_test_rr(a, R10, R10);
        size_t j_no_h = x_jcc_rel32(a, CC_LE);
        x_sub_ri(a, R10, 1);
        x_mov_mr(a, RBP, OFF_HP, R10);
        x_imul_rri(a, R11, R10, 24);
        x_lea_rm(a, RAX, RBP, comp.off_handlers);
        x_sub_rr(a, RAX, R11);
        x_mov_rm(a, RDX, RAX, -8);  /* target_pc */
        x_mov_rm(a, RCX, RAX, -16); /* saved env */
        x_mov_rm(a, R8,  RAX, -24); /* saved sp */
        /* For OP_LOOP_CATCH: skip handler if cur_relpc <= body_pc */
        for (int32_t pc = 0; pc < clen; ) {
            DecInsn *in = &insns[pc];
            if (in->reachable && in->op == OP_TRY_PUSH && in->a < clen && insns[in->a].op == OP_LOOP_CATCH) {
                x_cmp_ri(a, RDX, in->a);
                size_t j_not_lc = x_jcc_rel32(a, CC_NE);
                x_mov_rm(a, R11, RBP, OFF_CUR_RELPC);
                x_cmp_ri(a, R11, insns[in->a].a);
                x_jcc_to(a, CC_LE, unwind_loop);
                x_patch_rel32(a, j_not_lc, a->len);
            }
            pc += (in->len ? in->len : 1);
        }
        x_mov_mr(a, RBP, OFF_CUR_ENV, RCX);
        /* Push ctx->exc_pv at vstack[saved_sp] = [rbp + off_vstack - 8*(saved_sp+1)] */
        x_mov_rm(a, R9, RBX, (int32_t)offsetof(JitCtx, exc_pv));
        x_add_ri(a, R8, 1);
        x_lea_rm(a, R11, RBP, comp.off_vstack);
        x_mov_rr(a, RAX, R8);
        x_imul_rri(a, RAX, RAX, -8);
        x_mov_mr_sib(a, R11, RAX, 0, 0, R9);
        /* Dispatch to target_pc */
        for (int32_t pc = 0; pc < clen; ) {
            DecInsn *in = &insns[pc];
            if (in->reachable && (in->op == OP_TRY_PUSH || in->op == OP_CATCH_PUSH)) {
                x_cmp_ri(a, RDX, in->a);
                c_add_fixup(&comp, x_jcc_rel32(a, CC_E), in->a);
            }
            pc += (in->len ? in->len : 1);
        }
        x_patch_rel32(a, j_no_h, a->len);
    }
    x_mov_rm(a, R10, RBP, OFF_PREV_FOBJ);
    x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), R10);
    x_mov_rm(a, R10, RBP, OFF_PREV_TMPL);
    x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), R10);
    x_mov_ri64(a, RAX, JIT_EXC);
    x_mov_rr(a, RSP, RBP);
    x_pop(a, RBP);
    x_ret(a);

    /* Optional unboxed i64 fast-entry + guard! */
    size_t i64_off = 0;
    if (has_i64_entry) {
        i64_off = try_emit_i64_fast_entry(&comp, &self_gname, &self_gic);
        if (i64_off > 0 && self_gic) {
            x_patch_rel32(a, i64_check_patch, a->len);
            /* Guard:
             * 1. arg0 is exact int32 (RDX < PV_TAG, cvttsd2si32 roundtrip exact)
             * 2. global[self_gname] still points to [rbp + OFF_FOBJ] via self_gic! */
            x_mov_rm(a, RDX, RBP, OFF_ARG0);
            size_t j_fb1 = x_jnot_num(a, RDX, R10);
            x_movq_xr(a, XMM0, RDX);
            x_cvttsd2si32(a, RDI, XMM0);
            x_cvtsi2sd32(a, XMM1, RDI);
            x_ucomisd(a, XMM0, XMM1);
            size_t j_fb2 = x_jcc_rel32(a, CC_NE);
            size_t j_fb3 = x_jcc_rel32(a, CC_P);
            x_movsxd_rr(a, RDI, RDI);
            /* Check global[self_gname] via self_gic (populated on first generic call if empty!) */
            x_mov_ri64(a, RAX, (uint64_t)(uintptr_t)self_gic);
            x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, world));
            x_test32_ri(a, R10, 255);
            size_t j_fb4 = x_jcc_rel32(a, CC_NE);
            x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, world));
            size_t j_fb5 = x_jcc_rel32(a, CC_NE);
            x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, proto_ver));
            x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, ver));
            size_t j_fb6 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, kind));
            x_cmp32_ri(a, R10, 2);
            size_t j_fb7 = x_jcc_rel32(a, CC_NE);
            x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, idx));
            x_imul_rri(a, R10, R10, (int32_t)sizeof(GsProp));
            x_movsxd_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, key));
            x_cmp32_ri(a, R11, self_gname);
            size_t j_fb8 = x_jcc_rel32(a, CC_NE);
            x_movzx8_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, flags));
            x_test32_ri(a, R11, PF_ACCESSOR | PF_DELETED);
            size_t j_fb9 = x_jcc_rel32(a, CC_NE);
            x_mov_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, v));
            x_mov_rm(a, R8, RBP, OFF_FOBJ);
            x_mov32_rr(a, R8, R8);
            x_mov_ri64(a, R9, PV_TAG | ((uint64_t)VK_OBJ << 32));
            x_add_rr(a, R8, R9);
            x_cmp_rr(a, R11, R8);
            size_t j_fb10 = x_jcc_rel32(a, CC_NE);
            /* Fast call entry_i64(RDI) with R10 = 0 invariant! */
            x_mov_ri64(a, R10, 0);
            x_call_rel32_self(a, i64_off);
            x_test_rr(a, R10, R10);
            size_t j_fb11 = x_jcc_rel32(a, CC_NE);
            x_cvtsi2sd64(a, XMM0, RAX);
            x_movq_rx(a, RAX, XMM0);
            x_mov_rm(a, R10, RBP, OFF_PREV_FOBJ);
            x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), R10);
            x_mov_rm(a, R10, RBP, OFF_PREV_TMPL);
            x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), R10);
            x_mov_rr(a, RSP, RBP);
            x_pop(a, RBP);
            x_ret(a);

            /* On first call when self_gic is unpopulated, populate it before falling back! */
            size_t fb_pop = a->len;
            x_patch_rel32(a, j_fb5, fb_pop); x_patch_rel32(a, j_fb6, fb_pop); x_patch_rel32(a, j_fb7, fb_pop);
            x_mov_rr(a, RDI, RBX);
            x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)self_gic);
            x_mov_ri64(a, RDX, (uint64_t)(int64_t)self_gname);
            x_mov_ri64(a, RCX, (uint64_t)(int64_t)cstart);
            x_call_abs(a, (const void *)jit_h_get_global);
            x_reload_arenas(a);
            /* Check if it matched fobj AND arg0 is valid int -> retry i64 immediately! */
            x_mov_rm(a, R8, RBP, OFF_FOBJ);
            x_mov32_rr(a, R8, R8);
            x_mov_ri64(a, R9, PV_TAG | ((uint64_t)VK_OBJ << 32));
            x_add_rr(a, R8, R9);
            x_cmp_rr(a, RAX, R8);
            size_t j_fb12 = x_jcc_rel32(a, CC_NE);
            x_mov_rm(a, RDX, RBP, OFF_ARG0);
            x_movq_xr(a, XMM0, RDX);
            x_cvttsd2si32(a, RDI, XMM0);
            x_movsxd_rr(a, RDI, RDI);
            x_mov_ri64(a, R10, 0);
            x_call_rel32_self(a, i64_off);
            x_test_rr(a, R10, R10);
            size_t j_fb13 = x_jcc_rel32(a, CC_NE);
            x_cvtsi2sd64(a, XMM0, RAX);
            x_movq_rx(a, RAX, XMM0);
            x_mov_rm(a, R10, RBP, OFF_PREV_FOBJ);
            x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), R10);
            x_mov_rm(a, R10, RBP, OFF_PREV_TMPL);
            x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), R10);
            x_mov_rr(a, RSP, RBP);
            x_pop(a, RBP);
            x_ret(a);

            size_t fb = a->len;
            x_patch_rel32(a, j_fb1, fb); x_patch_rel32(a, j_fb2, fb); x_patch_rel32(a, j_fb3, fb);
            x_patch_rel32(a, j_fb4, fb); x_patch_rel32(a, j_fb8, fb); x_patch_rel32(a, j_fb9, fb);
            x_patch_rel32(a, j_fb10, fb); x_patch_rel32(a, j_fb11, fb);
            x_patch_rel32(a, j_fb12, fb); x_patch_rel32(a, j_fb13, fb);
            x_jmp_to(a, body_start);
            (void)j_i64_call_patch;
        } else {
            size_t s1_off = try_emit_self1_fast_entry(&comp, &self_gname, &self_gic);
            if (s1_off > 0 && self_gic) {
                x_patch_rel32(a, i64_check_patch, a->len);
                /* Guard: global[self_gname] still points to [rbp + OFF_FOBJ] via self_gic! */
                x_mov_ri64(a, RAX, (uint64_t)(uintptr_t)self_gic);
                x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, world));
                x_test32_ri(a, R10, 255);
                size_t j_sfb1 = x_jcc_rel32(a, CC_NE);
                x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, world));
                size_t j_sfb2 = x_jcc_rel32(a, CC_NE);
                x_mov_rm(a, R10, RBX, (int32_t)offsetof(JitCtx, proto_ver));
                x_cmp_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, ver));
                size_t j_sfb3 = x_jcc_rel32(a, CC_NE);
                x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, kind));
                x_cmp32_ri(a, R10, 2);
                size_t j_sfb4 = x_jcc_rel32(a, CC_NE);
                x_movsxd_rm(a, R10, RAX, (int32_t)offsetof(JitGlobalIC, idx));
                x_imul_rri(a, R10, R10, (int32_t)sizeof(GsProp));
                x_movsxd_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, key));
                x_cmp32_ri(a, R11, self_gname);
                size_t j_sfb5 = x_jcc_rel32(a, CC_NE);
                x_movzx8_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, flags));
                x_test32_ri(a, R11, PF_ACCESSOR | PF_DELETED);
                size_t j_sfb6 = x_jcc_rel32(a, CC_NE);
                x_mov_rm_sib(a, R11, R13, R10, 0, (int32_t)offsetof(GsProp, v));
                x_mov_rm(a, R8, RBP, OFF_FOBJ);
                x_mov32_rr(a, R8, R8);
                x_mov_ri64(a, R9, PV_TAG | ((uint64_t)VK_OBJ << 32));
                x_add_rr(a, R8, R9);
                x_cmp_rr(a, R11, R8);
                size_t j_sfb7 = x_jcc_rel32(a, CC_NE);
                /* Call entry_s1(RDI=arg0, R8=PV_TAG, R10=0)! */
                x_mov_rm(a, RDI, RBP, OFF_ARG0);
                x_mov_ri64(a, R8, PV_TAG);
                x_mov_ri64(a, R10, 0);
                x_call_rel32_self(a, s1_off);
                x_test_rr(a, R10, R10);
                size_t j_sfb8 = x_jcc_rel32(a, CC_NE);
                x_mov_rm(a, R10, RBP, OFF_PREV_FOBJ);
                x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), R10);
                x_mov_rm(a, R10, RBP, OFF_PREV_TMPL);
                x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), R10);
                x_mov_rr(a, RSP, RBP); x_pop(a, RBP); x_ret(a);

                /* Populate self_gic on first call and retry immediately! */
                size_t sfb_pop = a->len;
                x_patch_rel32(a, j_sfb2, sfb_pop); x_patch_rel32(a, j_sfb3, sfb_pop); x_patch_rel32(a, j_sfb4, sfb_pop);
                x_mov_rr(a, RDI, RBX);
                x_mov_ri64(a, RSI, (uint64_t)(uintptr_t)self_gic);
                x_mov_ri64(a, RDX, (uint64_t)(int64_t)self_gname);
                x_mov_ri64(a, RCX, (uint64_t)(int64_t)cstart);
                x_call_abs(a, (const void *)jit_h_get_global);
                x_reload_arenas(a);
                x_mov_rm(a, R8, RBP, OFF_FOBJ);
                x_mov32_rr(a, R8, R8);
                x_mov_ri64(a, R9, PV_TAG | ((uint64_t)VK_OBJ << 32));
                x_add_rr(a, R8, R9);
                x_cmp_rr(a, RAX, R8);
                size_t j_sfb9 = x_jcc_rel32(a, CC_NE);
                x_mov_rm(a, RDI, RBP, OFF_ARG0);
                x_mov_ri64(a, R8, PV_TAG);
                x_mov_ri64(a, R10, 0);
                x_call_rel32_self(a, s1_off);
                x_test_rr(a, R10, R10);
                size_t j_sfb10 = x_jcc_rel32(a, CC_NE);
                x_mov_rm(a, R10, RBP, OFF_PREV_FOBJ);
                x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), R10);
                x_mov_rm(a, R10, RBP, OFF_PREV_TMPL);
                x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), R10);
                x_mov_rr(a, RSP, RBP); x_pop(a, RBP); x_ret(a);

                size_t sfb = a->len;
                x_patch_rel32(a, j_sfb1, sfb); x_patch_rel32(a, j_sfb5, sfb); x_patch_rel32(a, j_sfb6, sfb);
                x_patch_rel32(a, j_sfb7, sfb); x_patch_rel32(a, j_sfb8, sfb);
                x_patch_rel32(a, j_sfb9, sfb); x_patch_rel32(a, j_sfb10, sfb);
                x_jmp_to(a, body_start);
            } else {
                x_patch_rel32(a, i64_check_patch, body_start);
            }
        }
    }

    /* Tier-1 OSR trigger stub (calls jit_h_osr once hot loop hits 64 iterations!) */
    if (t1_osr_head >= 0) {
        x_patch_rel32(a, j_t1_osr_trigger, a->len);
        /* jit_h_osr(rdi=ctx, rsi=tmpl, rdx=osr_head, rcx=fobj, r8=this_pv, r9=outer_env, [rsp]=locals_base) */
        x_sub_ri(a, RSP, 16);
        x_lea_rm(a, RAX, RBP, comp.off_locals);
        x_mov_mr(a, RSP, 0, RAX);
        x_mov_rr(a, RDI, RBX);
        x_mov_ri64(a, RSI, (uint64_t)tmpl);
        x_mov_ri64(a, RDX, (uint64_t)(int64_t)t1_osr_head);
        x_mov_rm(a, RCX, RBP, OFF_FOBJ);
        x_mov_rm(a, R8, RBP, OFF_THIS);
        if (reads_outer_env) x_mov_rm(a, R9, RBP, OFF_CUR_ENV);
        else                 x_mov_ri64(a, R9, (uint64_t)-1LL);
        if (nmid > 0) {
            x_mov_rm(a, RAX, RBP, comp.off_mid);
            x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, mid_inherit), RAX);
        }
        x_call_abs(a, (const void *)jit_h_osr);
        x_add_ri(a, RSP, 16);
        x_mov_ri64(a, R10, JIT_OSR_SKIP);
        x_cmp_rr(a, RAX, R10);
        size_t j_osr_done = x_jcc_rel32(a, CC_NE);
        /* Skipped OSR -> disable counter and resume Tier-1 loop! */
        x_reload_arenas(a);
        x_mov_ri64(a, RAX, 0x7FFFFFFFULL);
        x_mov_mr(a, RBP, OFF_OSR_CTR, RAX);
        x_jmp_to(a, t1_osr_resume);
        /* OSR completed -> return RAX (or JIT_EXC) straight to caller! */
        x_patch_rel32(a, j_osr_done, a->len);
        x_mov_rm(a, R10, RBP, OFF_PREV_FOBJ);
        x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), R10);
        x_mov_rm(a, R10, RBP, OFF_PREV_TMPL);
        x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), R10);
        x_mov_rr(a, RSP, RBP);
        x_pop(a, RBP);
        x_ret(a);
    }

    /* Tier-2 OSR entry point (copies locals from Tier-1 frame and jumps straight to comp.pc_off[osr_head]!) */
    size_t osr_off = 0;
    if (is_tier2 && osr_head >= 0 && osr_head < clen && comp.flat_locals) {
        while ((a->len & 15) != 0) e8(a, 0x90);
        osr_off = a->len;
        /* Entry regs from es_jit_call_osr: rdi=fobj, rsi=this_pv, rdx=outer_env, rcx=locals_base */
        x_push(a, RBP);
        x_mov_rr(a, RBP, RSP);
        x_sub_ri(a, RSP, comp.frame_size);
        x_mov_mr(a, RBP, OFF_FOBJ, RDI);
        x_mov_mr(a, RBP, OFF_THIS, RSI);
        x_mov_mr(a, RBP, OFF_CUR_ENV, RDX);
        if (nmid > 0) {
            x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, mid_inherit));
            x_mov_mr(a, RBP, comp.off_mid, RAX);
            x_mov_ri64(a, RAX, 0);
            x_mov_mr(a, RBP, OFF_ARGC, RAX); /* only read before a loop */
        }
        for (int32_t s = 0; s < comp.nslots; s++) {
            x_mov_rm(a, RAX, RCX, -8 * (s + 1));
            x_mov_mr(a, RBP, comp.off_locals - 8 * (s + 1), RAX);
        }
        x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, cur_fobj));
        x_mov_mr(a, RBP, OFF_PREV_FOBJ, RAX);
        x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, cur_tmpl));
        x_mov_mr(a, RBP, OFF_PREV_TMPL, RAX);
        x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), RDI);
        x_mov_ri64(a, RAX, (uint64_t)tmpl);
        x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), RAX);
        x_jmp_to(a, comp.pc_off[osr_head]);
    }

    size_t mid_entry_off = 0, mid_heads_off = 0;
    if (nmid > 0) {
        /* The way out: hand the frame to the interpreter, let it finish the frame, or go on */
        size_t to_out[MAX_MID_HEADS];
        for (int m = 0; m < nmid; m++) {
            x_patch_rel32(a, mid_jumps[m], a->len);
            x_mov_rr(a, RDI, RBX);
            x_mov_rr(a, RSI, RBP);
            x_mov_ri64(a, RDX, (uint64_t)tmpl);
            x_mov_ri64(a, RCX, (uint64_t)mid_pcs[m]);
            x_mov_ri64(a, R8, (uint64_t)insns[mid_pcs[m]].vsp);
            x_call_abs(a, (const void *)jit_h_mid_out);
            x_mov_ri64(a, R10, JIT_OSR_SKIP);
            x_cmp_rr(a, RAX, R10);
            to_out[m] = x_jcc_rel32(a, CC_NE);
            x_jmp_to(a, mid_back[m]);
        }
        for (int m = 0; m < nmid; m++) x_patch_rel32(a, to_out[m], a->len);
        x_mov_rm(a, R10, RBP, OFF_PREV_FOBJ);
        x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), R10);
        x_mov_rm(a, R10, RBP, OFF_PREV_TMPL);
        x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), R10);
        x_mov_rr(a, RSP, RBP);
        x_pop(a, RBP);
        x_ret(a);

        /* The way in: same registers as the generic entry */
        while ((a->len & 15) != 0) e8(a, 0x90);
        mid_entry_off = a->len;
        x_push(a, RBP);
        x_mov_rr(a, RBP, RSP);
        x_sub_ri(a, RSP, comp.frame_size);
        x_mov_mr(a, RBP, OFF_FOBJ, RDI);
        x_mov_mr(a, RBP, OFF_THIS, RSI);
        x_mov_mr(a, RBP, OFF_ARGC, R9);
        x_mov_mr(a, RBP, OFF_ARG0, RDX);
        x_mov_mr(a, RBP, OFF_ARG1, RCX);
        x_mov_mr(a, RBP, OFF_ARG2, R8);
        x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, cur_fobj));
        x_mov_mr(a, RBP, OFF_PREV_FOBJ, RAX);
        x_mov_rm(a, RAX, RBX, (int32_t)offsetof(JitCtx, cur_tmpl));
        x_mov_mr(a, RBP, OFF_PREV_TMPL, RAX);
        x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_fobj), RDI);
        x_mov_ri64(a, RDX, (uint64_t)tmpl);
        x_mov_mr(a, RBX, (int32_t)offsetof(JitCtx, cur_tmpl), RDX);
        x_mov_rr(a, RDI, RBX);
        x_mov_rr(a, RSI, RBP);
        x_call_abs(a, (const void *)jit_h_mid_in);
        x_jmp_r(a, RAX);

        while ((a->len & 3) != 0) e8(a, 0x90);
        mid_heads_off = a->len;
        e32(a, (uint32_t)nmid);
        for (int m = 0; m < nmid; m++) {
            e32(a, (uint32_t)mid_pcs[m]);
            e32(a, (uint32_t)(comp.pc_off[mid_pcs[m]] - generic_off));
        }
    }

    /* Patch all bytecode jump fixups */
    for (size_t i = 0; i < comp.nfix; i++) {
        int32_t tpc = comp.fixups[i].target_pc;
        x_patch_rel32(a, comp.fixups[i].patch_at, comp.pc_off[tpc]);
    }

    void *code = NULL;
    if (!ab.oom) code = jit_publish_code(ctx, ab.buf, ab.len);
    ctx->scratch_ab = ab.buf; ctx->scratch_ab_cap = ab.cap;
    ctx->scratch_fixups = comp.fixups; ctx->scratch_fixups_cap = comp.capfix;
    ctx->scratch_exc = comp.exc_jumps; ctx->scratch_exc_cap = comp.capexc;
    free(boxed_pc_off);
    free(active_bpatches);
    free(active_bpcs);

    if (!code) {
        free(comp.rec_call_pcs); free(comp.rec_call_ics);
        if (!is_tier2) jf->status = -1;
        return 0;
    }
    jf->entry = (uint8_t *)code + generic_off;
    jf->entry_i64 = i64_off ? ((uint8_t *)code + i64_off) : NULL;
    jf->mid_entry = nmid > 0 ? (uint8_t *)code + mid_entry_off : NULL;
    jf->mid_heads = nmid > 0 ? (const uint32_t *)((uint8_t *)code + mid_heads_off) : NULL;
    jf->off_mid = comp.off_mid;
    jf->off_locals = comp.off_locals;
    jf->off_vstack = comp.off_vstack;
    jf->off_handlers = comp.off_handlers;
    jf->nslots = comp.flat_locals ? comp.nslots : -1;
    jf->status = 1;
    if (is_tier2) {
        free(comp.rec_call_pcs); free(comp.rec_call_ics);
        if (osr_off > 0) {
            jf->osr_entry = (uint8_t *)code + osr_off;
            jf->osr_pc = osr_head;
            jf->osr_status = 1;
        }
        jf->tier = 2;
    } else {
        free(jf->call_pcs); free(jf->call_ics);
        jf->call_pcs = comp.rec_call_pcs;
        jf->call_ics = comp.rec_call_ics;
        jf->ncalls = comp.n_rec_calls;
        jf->tier = 1;
    }
    return 1;
}

/* -------------------------------------------------------------------------
 * Fiber Entry & Public Goose Foreign Interface
 * ------------------------------------------------------------------------- */
static void es_jit_fiber_main(JitFiber *f) {
    JitCtx *ctx = &g_jit;
    uint64_t rv = es_jit_call_entry(ctx, f->start, f->fobj, f->this_pv, f->args_copy, f->argc);
    f->result_pv = rv;
    f->done_status = (rv == JIT_EXC) ? JIT_DONE_EXC : (rv == JIT_MID_EXIT) ? JIT_DONE_MID : JIT_DONE_OK;
    es_jit_switch(&f->jit_sp, f->host_sp, f->done_status);
}

void es_jit_set_arenas_a(SliceObj objs, SliceProp props, SliceU64 els,
                         SliceEnv envs, SliceU64 env_vals, SliceAccessor accessors) {
    g_jit.objs = objs.data; g_jit.objs_cap = objs.len;
    g_jit.props = props.data; g_jit.props_cap = props.len;
    g_jit.els = els.data; g_jit.els_cap = els.len;
    g_jit.envs = envs.data; g_jit.envs_cap = envs.len;
    g_jit.env_vals = env_vals.data; g_jit.env_vals_cap = env_vals.len;
    g_jit.accessors = accessors.data; g_jit.accessors_len = accessors.len;
}

void es_jit_set_arenas_b(SliceCU16 code, SliceCI32 wide_code, SliceCI32 wide_base,
                         SliceCU64 consts, SliceCTmpl tmpls, SliceCRed reductions) {
    g_jit.code = code.data; g_jit.code_len = code.len;
    g_jit.wide_code = wide_code.data; g_jit.wide_code_len = wide_code.len;
    g_jit.wide_base = wide_base.data; g_jit.wide_base_len = wide_base.len;
    g_jit.consts = consts.data; g_jit.consts_len = consts.len;
    g_jit.tmpls = tmpls.data; g_jit.tmpls_len = tmpls.len;
    g_jit.reductions = reductions.data; g_jit.reductions_len = reductions.len;
}

void es_jit_set_arenas_c(SliceStr strs, SliceU16 units, SliceU8 bytes,
                         SliceMapTab maptabs, SliceMapEnt mapents, SliceI32 map_buckets) {
    g_jit.strs = strs.data; g_jit.strs_cap = strs.len;
    g_jit.units = units.data; g_jit.units_cap = units.len;
    g_jit.bytes = bytes.data; g_jit.bytes_len = bytes.len;
    g_jit.maptabs = maptabs.data; g_jit.maptabs_len = maptabs.len;
    g_jit.mapents = mapents.data; g_jit.mapents_len = mapents.len;
    g_jit.map_buckets = map_buckets.data; g_jit.map_buckets_len = map_buckets.len;
}

void es_jit_set_arenas_d(SliceCI16 tmpl_tier, SliceU64 proto_bits,
                         SlicePMap pmap_slots, SliceCPMap base_pmap,
                         SliceDNode nodes, SliceDAttr attrs) {
    g_jit.tmpl_tier = tmpl_tier.data; g_jit.tmpl_tier_len = tmpl_tier.len;
    g_jit.proto_bits = proto_bits.data; g_jit.proto_bits_len = proto_bits.len;
    g_jit.pmap_slots = pmap_slots.data; g_jit.pmap_slots_len = pmap_slots.len;
    g_jit.base_pmap = base_pmap.data; g_jit.base_pmap_len = base_pmap.len;
    g_jit.nodes = nodes.data; g_jit.nodes_cap = nodes.len;
    g_jit.attrs = attrs.data; g_jit.attrs_cap = attrs.len;
}

void es_jit_sync_str(SliceStr strs, SliceU16 units) {
    g_jit.strs = strs.data; g_jit.strs_cap = strs.len;
    g_jit.units = units.data; g_jit.units_cap = units.len;
}

/* Only called with none left, so the IDs taken are a prefix of the list. */
void es_jit_give_strs(SliceI64 ids) {
    for (int64_t i = 0; i < ids.len; i++) g_jit.free_sid[i] = (int32_t)ids.data[i];
    g_jit.free_at = 0;
    g_jit.free_strs = ids.len;
}
int64_t es_jit_free_strs(void) { return g_jit.free_strs; }

void es_jit_sync_dom(SliceObj objs, SliceStr strs, SliceU16 units, SliceDNode nodes, SliceDAttr attrs) {
    g_jit.objs = objs.data; g_jit.objs_cap = objs.len;
    g_jit.strs = strs.data; g_jit.strs_cap = strs.len;
    g_jit.units = units.data; g_jit.units_cap = units.len;
    g_jit.nodes = nodes.data; g_jit.nodes_cap = nodes.len;
    g_jit.attrs = attrs.data; g_jit.attrs_cap = attrs.len;
}

void es_jit_set_meta(SliceI64 meta, SliceI64 lens) {
    const int64_t *m = meta.data;
    g_jit.lens = lens.data;
    g_jit.proto_ver = m[0];
    g_jit.world = m[1];
    g_jit.global_obj = m[2];
    g_jit.p_object = m[3];
    g_jit.p_array = m[4];
    g_jit.p_function = m[5];
    g_jit.p_string = m[6];
    g_jit.p_number = m[7];
    g_jit.p_boolean = m[8];
    g_jit.p_symbol = m[9];
    g_jit.p_bigint = m[10];
    g_jit.a_length = m[11];
    g_jit.a_prototype = m[12];
    g_jit.a_undefined = m[13];
    g_jit.a_null = m[14];
    g_jit.a_true = m[15];
    g_jit.a_false = m[16];
    g_jit.a_object = m[17];
    g_jit.a_function = m[18];
    g_jit.a_number = m[19];
    g_jit.a_string = m[20];
    g_jit.a_boolean = m[21];
    g_jit.a_symbol = m[22];
    g_jit.a_bigint = m[23];
    g_jit.a_empty = m[24];
    g_jit.native_iter_next = m[25];
    g_jit.array_proto_ver = m[26];
    g_jit.realms_len = m[27];
    g_jit.gc_floor = m[28];
    g_jit.this_global = m[29];
    g_jit.doc_wrap = m[30];
    g_jit.meta_flags = m[31];
    g_jit.quiet_tmpls = (meta.len > 32) ? m[32] : 0;
    if (meta.len > 60) {
        g_jit.dom_doc = m[33];
        g_jit.dom_watch = m[34];
        g_jit.a_name = (meta.len > 61) ? m[61] : -1;
        g_jit.a_last_index = (meta.len > 62) ? m[62] : -1;
        g_jit.p_array_iter = (meta.len > 63) ? m[63] : -1;
        g_jit.sym_has_instance_key = (meta.len > 64) ? m[64] : 0;
        g_jit.fn_has_instance_obj = (meta.len > 65) ? m[65] : -1;
        g_jit.a_value = (meta.len > 66) ? m[66] : -1;
        g_jit.a_writable = (meta.len > 67) ? m[67] : -1;
        g_jit.a_enumerable = (meta.len > 68) ? m[68] : -1;
        g_jit.a_configurable = (meta.len > 69) ? m[69] : -1;
        g_jit.a_get = (meta.len > 70) ? m[70] : -1;
        g_jit.a_set = (meta.len > 71) ? m[71] : -1;
        if (m[34] >= 0) {
            g_jit.dom_doc_prop = m[35];
            g_jit.dom_doc_getter = m[36];
            g_jit.dom_document = m[37];
            g_jit.dom_hp_autofocus = m[38];
            g_jit.dom_damage_len = m[39];
            g_jit.dom_protos_count = m[40];
            if (m[41] >= 0) {
                g_jit.dom_a_class = (int32_t)m[41];
                g_jit.dom_a_text = (int32_t)m[42];
                g_jit.dom_a_form = (int32_t)m[43];
                g_jit.dom_a_select = (int32_t)m[44];
                g_jit.dom_a_video = (int32_t)m[45];
                g_jit.dom_a_audio = (int32_t)m[46];
                g_jit.dom_a_script = (int32_t)m[47];
                g_jit.dom_a_style = (int32_t)m[48];
                g_jit.dom_a_textarea = (int32_t)m[49];
                g_jit.dom_a_geo = (int32_t)m[50];
                g_jit.dom_a_umedia = (int32_t)m[51];
                g_jit.dom_a_install = (int32_t)m[52];
                g_jit.dom_a_link = (int32_t)m[53];
                g_jit.dom_a_img = (int32_t)m[54];
                g_jit.dom_a_iframe = (int32_t)m[55];
                g_jit.dom_a_frame = (int32_t)m[56];
                g_jit.dom_a_object = (int32_t)m[57];
                g_jit.dom_a_meta = (int32_t)m[58];
                g_jit.dom_a_option = (int32_t)m[72];
                g_jit.dom_a_optgroup = (int32_t)m[73];
                g_jit.dom_a_details = (int32_t)m[74];
                g_jit.dom_a_summary = (int32_t)m[75];
            }
            g_jit.dom_doc_ver = m[59];
            g_jit.dom_map_size_ver = m[60];
        }
    }
}

/* Command 4: get ready to take over an interpreter's frame at a loop head.
 * jit_enter_loop in es_jit.goose lays out the request. */
static int jit_mid_take(JitCtx *ctx, const int64_t *req, const uint64_t *vals) {
    int64_t nstack = req[6], ntry = req[7];
    if (ctx->disabled || nstack > MAX_MID_STACK || ntry > MAX_TRY_DEPTH) return 0;
    int64_t tmpl = ctx->objs[req[0]].a;
    JitFunc *jf = jit_ensure_func(ctx, tmpl);
    if (!jf || jf->status == -1) return 0;
    if (jf->status == 0) {
        if (jf->hits < 2) jf->hits = 2;
        if (!jit_should_compile(ctx, tmpl, jf) || !jit_compile_template(ctx, tmpl)) return 0;
    }
    if (!jf->mid_entry || (ntry > 0 && jf->off_handlers == 0)) return 0;
    if (req[8] && jf->calls_finisher) return 0;
    const uint32_t *heads = jf->mid_heads + 1;
    uint32_t n = jf->mid_heads[0], m = 0;
    while (m < n && heads[2 * m] != (uint32_t)req[1]) m++;
    if (m == n) return 0;
    ctx->mid_target = (uint8_t *)jf->entry + heads[2 * m + 1];
    /* Code with its locals in the frame only reads the environment around it */
    ctx->mid_env = jf->nslots >= 0 ? req[5] : req[2];
    ctx->mid_env_start = req[3];
    ctx->mid_entry_env = req[4];
    ctx->mid_nstack = nstack;
    ctx->mid_ntry = ntry;
    memcpy(ctx->mid_vals, vals, (size_t)(nstack + 3 * ntry) * sizeof(uint64_t));
    if (jf->nslots >= 0) {
        for (int64_t i = 0; i < ntry; i++) ctx->mid_vals[nstack + 3 * i + 2] = (uint64_t)ctx->mid_env;
    }
    return 1;
}

/* Tell the interpreter where its frame goes on, after jit_h_mid_out. */
static void jit_mid_give(const JitCtx *ctx, int64_t *req, uint64_t *vals) {
    req[0] = ctx->mid_pc;
    req[1] = ctx->mid_env;
    req[2] = ctx->mid_nstack;
    req[3] = ctx->mid_ntry;
    memcpy(vals, ctx->mid_vals, (size_t)(ctx->mid_nstack + 3 * ctx->mid_ntry) * sizeof(uint64_t));
}

/* Commands: 0 calls a function, 1 goes on after a request, 2 asks if a function should run
 * here, 3 compiles ahead, 4 takes over a frame that 5 then runs, 6 asks such frames to leave. */
int64_t es_jit_run(int64_t cmd, SliceI64 req, SliceU64 args, SliceI64 lens) {
    JitCtx *ctx = &g_jit;
    ctx->lens = lens.data;
    if (cmd == 3) {
        if (ctx->disabled) return JIT_DONE_BAIL;
        int64_t tmpl = req.data[0];
        if (tmpl == -1) {
            jit_ensure_mega_stub(ctx);
            if (ctx->code_used > 0) {
                ctx->code_used = (ctx->code_used + 4095u) & ~4095u;
            }
            ctx->prelude_code_end = ctx->code_used;
            ctx->prelude_prop_ic_end = ctx->prop_ic_used;
            ctx->prelude_global_ic_end = ctx->global_ic_used;
            ctx->prelude_call_ic_end = ctx->call_ic_used;
            ctx->prelude_math_ic_end = ctx->math_ic_used;
            return JIT_DONE_OK;
        }
        if (!ctx->tmpls || tmpl < 0 || tmpl >= ctx->quiet_tmpls || tmpl >= ctx->tmpls_len) return JIT_DONE_BAIL;
        if (tmpl < ctx->tmpl_tier_len && ctx->tmpl_tier[tmpl] < -1) return JIT_DONE_BAIL;
        if (!jit_init_arenas(ctx)) return JIT_DONE_BAIL;
        if (ctx->code_used + 65536u > ctx->code_cap / 2) return JIT_DONE_BAIL;
        JitFunc *jf = jit_ensure_func(ctx, tmpl);
        if (!jf) return JIT_DONE_BAIL;
        if (jf->hits < 2) jf->hits = 2;
        return jit_compile_template(ctx, tmpl) ? JIT_DONE_OK : JIT_DONE_BAIL;
    }
    if (cmd == 2) {
        if (ctx->disabled || ctx->fiber_depth >= MAX_FIBERS) return JIT_DONE_BAIL;
        int64_t tmpl = req.data[0];
        JitFunc *jf = jit_ensure_func(ctx, tmpl);
        if (!jf || jf->status == -1) return JIT_DONE_BAIL;
        if (req.data[2] && jit_tmpl_has_loop(ctx, tmpl, jf)) return JIT_DONE_BAIL;
        if (jf->status == 1) {
            req.data[1] = 0;
            return JIT_DONE_OK;
        }
        /* For prelude templates, enter from interpreter only if pre-compiled (no on-demand child compile) */
        if ((ctx->meta_flags & 16) == 0 && ctx->quiet_tmpls > 0 && tmpl < ctx->quiet_tmpls) {
            return JIT_DONE_BAIL;
        }
        if (!ctx->tmpls || tmpl >= ctx->tmpls_len) {
            req.data[1] = 0;
            return JIT_DONE_OK;
        }
        jf->hits++;
        if (!jit_should_compile(ctx, tmpl, jf)) return JIT_DONE_BAIL;
        req.data[1] = 1;
        return JIT_DONE_OK;
    }
    if (cmd == 4) return jit_mid_take(ctx, req.data, args.data) ? JIT_DONE_OK : JIT_DONE_BAIL;
    if (cmd == 6) {
        ctx->mid_want_out = req.data[0];
        return JIT_DONE_OK;
    }
    if (cmd == 0 || cmd == 5) {
        if (ctx->disabled || ctx->fiber_depth >= MAX_FIBERS) return JIT_DONE_BAIL;
        int64_t fobj = req.data[0];
        uint64_t this_pv = (uint64_t)req.data[1];
        int64_t argc = req.data[2];
        int already_counted = (req.data[4] != 0);
        if (argc < 0 || argc > 64) return JIT_DONE_BAIL;
        int64_t tmpl = ctx->objs[fobj].a;
        JitFunc *jf = jit_ensure_func(ctx, tmpl);
        if (!jf || jf->status == -1) return JIT_DONE_BAIL;
        if (jf->status == 0) {
            if (!already_counted) {
                jf->hits++;
                if (!jit_should_compile(ctx, tmpl, jf)) return JIT_DONE_BAIL;
            }
            if (!jit_compile_template(ctx, tmpl)) return JIT_DONE_BAIL;
        }
        if (!jf->entry) return JIT_DONE_BAIL;

        /* Ensure stack has room for a new fiber */
        if ((uintptr_t)ctx->stack_cur < (uintptr_t)ctx->stack_limit + 65536u) {
            return JIT_DONE_BAIL;
        }
        JitFiber *f = &ctx->fibers[ctx->fiber_depth++];
        f->stack_hi = ctx->stack_cur;
        f->start = cmd == 5 ? jf->mid_entry : jf->entry;
        f->fobj = fobj;
        f->this_pv = this_pv;
        f->argc = argc;
        f->args_copy[0] = PV_UNDEF; f->args_copy[1] = PV_UNDEF; f->args_copy[2] = PV_UNDEF;
        for (int64_t i = 0; i < argc; i++) f->args_copy[i] = args.data[i];
        f->req_out = req.data;
        f->args_out = args.data;
        f->lens_out = lens.data;
        f->saved_world = ctx->world;

        /* Bootstrap fiber stack (16-byte aligned!) */
        uint64_t *sp = (uint64_t *)((uintptr_t)ctx->stack_cur & ~15ULL);
        *--sp = (uint64_t)(uintptr_t)es_jit_fiber_start;
        for (int i = 0; i < 6; i++) *--sp = 0; /* rbp, rbx, r12, r13, r14, r15 */
        f->jit_sp = (void *)sp;

        int64_t st = es_jit_switch(&f->host_sp, f->jit_sp, (int64_t)(uintptr_t)f);
        if (st == JIT_DONE_OK || st == JIT_DONE_EXC || st == JIT_DONE_MID) {
            ctx->stack_cur = f->stack_hi;
            ctx->fiber_depth--;
            if (st == JIT_DONE_OK) req.data[0] = (int64_t)f->result_pv;
            if (st == JIT_DONE_MID) jit_mid_give(ctx, req.data, args.data);
        }
        return st;
    } else {
        /* Resume active top fiber */
        JitFiber *f = &ctx->fibers[ctx->fiber_depth - 1];
        f->req_out = req.data;
        f->args_out = args.data;
        f->lens_out = lens.data;
        int64_t st = es_jit_switch(&f->host_sp, f->jit_sp, 0);
        if (st == JIT_DONE_OK || st == JIT_DONE_EXC || st == JIT_DONE_MID) {
            ctx->stack_cur = f->stack_hi;
            ctx->fiber_depth--;
            if (st == JIT_DONE_OK) req.data[0] = (int64_t)f->result_pv;
            if (st == JIT_DONE_MID) jit_mid_give(ctx, req.data, args.data);
        }
        return st;
    }
}

void es_jit_invalidate(int64_t kind) {
    JitCtx *ctx = &g_jit;
    /* Invalidate only ICs touched in this process to preserve read-only CoW pages for pre-compiled prelude ICs */
    for (size_t i = 0; i < ctx->prop_ic_used; i++) {
        JitPropIC *ic = &ctx->prop_ic_slabs[i >> IC_SLAB_SHIFT][i & IC_SLAB_MASK];
        if (ic->off[0] >= 0 || ic->proto_ver >= 0 || ic->single_obj >= 0) {
            ic->off[0] = ic->off[1] = ic->off[2] = ic->off[3] = -1;
            ic->off_next = 0;
            memset(ic->off_by_cnt, -1, sizeof(ic->off_by_cnt));
            ic->proto = -1; ic->proto_holder = -1; ic->proto_prop = -2; ic->proto_ver = -1;
            ic->single_obj = -1; ic->single_prop = -1; ic->single_env_idx = -1;
            ic->single_elem_env = -1; ic->single_elem_key = -1;
        }
    }
    ctx->proto_cache_ver = -1;
    for (size_t i = 0; i < ctx->global_ic_used; i++) {
        JitGlobalIC *ic = &ctx->global_ic_slabs[i >> IC_SLAB_SHIFT][i & IC_SLAB_MASK];
        if (ic->ver >= 0) {
            ic->ver = -1; ic->world = -1; ic->kind = 0; ic->idx = -1;
        }
    }
    for (size_t i = 0; i < ctx->math_ic_used; i++) {
        JitMathIC *mc = &ctx->math_ics[i];
        mc->gic.ver = -1; mc->gic.world = -1; mc->gic.kind = 0; mc->gic.idx = -1;
        mc->m_idx = -1; mc->m_obj_pv = 0; mc->m_fn_pv = 0;
    }
    for (size_t i = 0; i < ctx->call_ic_used; i++) {
        JitCallIC *ic = &ctx->call_ic_slabs[i >> IC_SLAB_SHIFT][i & IC_SLAB_MASK];
        if (ic->entry != NULL || ic->native_id != -1 || ic->fobj >= 0) {
            ic->tmpl = -1; ic->native_id = -1; ic->fobj = -1;
            ic->fobj_pv = 0; ic->world = -1; ic->entry = NULL;
        }
    }
    ctx->scan_proto = -1; ctx->scan_proto_tier = -1; ctx->scan_proto_ver = -1;
    ctx->typed_len_proto = -1; ctx->typed_len_ok = 0; ctx->typed_len_ver = -1;
    ctx->p_obj_no_enum_ver = -1; ctx->p_obj_no_enum = 0;
    ctx->ois_ver = -1; ctx->ois_world = -1;
    ctx->ois_gprop = -1; ctx->ois_obj = -1;
    ctx->ois_isprop = -1; ctx->ois_is = -1;
    ctx->tojson_atom = -1;
    ctx->dom_tag_proto_ver = -1;
    ctx->regex_cache_ready = 0;
    ctx->dom_tag_proto_cnt = -1;
    for (int k = 0; k < 64; k++) ctx->dom_tag_proto[k].sid = -1;
    if (ctx->str_num_gen) {
        for (int k = 0; k < 1024; k++) ctx->str_num_cache[k].base_sid = -1;
        ctx->str_num_gen = 0;
    }
    if (kind == 1) {
        /* Script compaction only compacts templates >= quiet_tmpls -> keep pre-compiled prelude intact */
        if (ctx->mega_stub && (uint8_t *)ctx->mega_stub >= ctx->code_base + ctx->prelude_code_end) {
            ctx->mega_stub = NULL;
        }
        ctx->code_used = ctx->prelude_code_end;
        ctx->prop_ic_used = ctx->prelude_prop_ic_end;
        ctx->global_ic_used = ctx->prelude_global_ic_end;
        ctx->call_ic_used = ctx->prelude_call_ic_end;
        ctx->math_ic_used = ctx->prelude_math_ic_end;
        if (ctx->funcs) {
            uint8_t *pre_end = ctx->code_base + ctx->prelude_code_end;
            int64_t keep = (ctx->prelude_code_end > 0 && ctx->quiet_tmpls > 0) ? ctx->quiet_tmpls : 0;
            if (keep > ctx->funcs_cap) keep = ctx->funcs_cap;
            for (int64_t i = 0; i < keep; i++) {
                if ((ctx->funcs[i].entry && (uint8_t *)ctx->funcs[i].entry >= pre_end) ||
                    (ctx->funcs[i].entry_i64 && (uint8_t *)ctx->funcs[i].entry_i64 >= pre_end) ||
                    (ctx->funcs[i].osr_entry && (uint8_t *)ctx->funcs[i].osr_entry >= pre_end)) {
                    free(ctx->funcs[i].call_pcs);
                    free(ctx->funcs[i].call_ics);
                    memset(&ctx->funcs[i], 0, sizeof(JitFunc));
                }
            }
            for (int64_t i = keep; i < ctx->funcs_cap; i++) {
                free(ctx->funcs[i].call_pcs);
                free(ctx->funcs[i].call_ics);
            }
            if (ctx->funcs_cap > keep) {
                memset(ctx->funcs + keep, 0, (size_t)(ctx->funcs_cap - keep) * sizeof(JitFunc));
            }
        }
    }
}

/* Templates from `cut` on are gone and their numbers will be used again.
 * Other code stays valid. Its space comes back once half a pool is used. */
void es_jit_drop_from(int64_t cut) {
    JitCtx *ctx = &g_jit;
    if (cut < ctx->quiet_tmpls || ctx->code_used > ctx->code_cap / 2 ||
        ctx->prop_ic_used > MAX_PROP_ICS / 2 || ctx->global_ic_used > MAX_GLOBAL_ICS / 2 ||
        ctx->call_ic_used > MAX_CALL_ICS / 2 || ctx->math_ic_used > MAX_MATH_ICS / 2) {
        es_jit_invalidate(1);
        return;
    }
    es_jit_invalidate(0);
    for (int64_t i = 0; i < ctx->funcs_cap; i++) {
        JitFunc *jf = &ctx->funcs[i];
        if (i < cut && jf->uses_tmpl < cut) continue;
        free(jf->call_pcs);
        free(jf->call_ics);
        memset(jf, 0, sizeof(JitFunc));
    }
}

#else
/* Non-x86-64 / non-Linux fallback stubs */
#include <stdint.h>
typedef struct { void *data; int64_t len; } AnySlice;
void es_jit_set_arenas_a(AnySlice a, AnySlice b, AnySlice c, AnySlice d, AnySlice e, AnySlice f) { (void)a;(void)b;(void)c;(void)d;(void)e;(void)f; }
void es_jit_set_arenas_b(AnySlice a, AnySlice b, AnySlice c, AnySlice d, AnySlice e, AnySlice f) { (void)a;(void)b;(void)c;(void)d;(void)e;(void)f; }
void es_jit_set_arenas_c(AnySlice a, AnySlice b, AnySlice c, AnySlice d, AnySlice e, AnySlice f) { (void)a;(void)b;(void)c;(void)d;(void)e;(void)f; }
void es_jit_set_arenas_d(AnySlice a, AnySlice b, AnySlice c, AnySlice d, AnySlice e, AnySlice f) { (void)a;(void)b;(void)c;(void)d;(void)e;(void)f; }
void es_jit_sync_str(AnySlice a, AnySlice b) { (void)a;(void)b; }
void es_jit_give_strs(AnySlice a) { (void)a; }
int64_t es_jit_free_strs(void) { return 0; }
void es_jit_sync_dom(AnySlice a, AnySlice b, AnySlice c, AnySlice d, AnySlice e) { (void)a;(void)b;(void)c;(void)d;(void)e; }
void es_jit_set_meta(AnySlice a, AnySlice b) { (void)a;(void)b; }
int64_t es_jit_run(int64_t cmd, AnySlice a, AnySlice b, AnySlice c) { (void)cmd;(void)a;(void)b;(void)c; return 2; }
void es_jit_invalidate(int64_t kind) { (void)kind; }
void es_jit_drop_from(int64_t cut) { (void)cut; }
#endif
