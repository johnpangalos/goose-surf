// Zero-import JIT stub for the Wasm AOT backend (KS_ENGINE_BACKEND=aot).
import es_vm;

const HAS_JIT = false;
const HAS_VECTORS = false;
fn jit_on_gc() {}
fn jit_free_strs() -> i64 { return 0; }
fn jit_on_script_gc() {}
fn jit_on_script_cut(cut: i64) { let _c = cut; }
fn jit_precompile_prelude(es: Es&) { let _e = es.realm; }
fn jit_try_call(es: Es&, f: i64, argbase: i64, argc: i64) -> bool, bool {
    let _e = es.realm; let _f = f; let _a = argbase; let _n = argc;
    return false, true;
}
const JIT_DONE_OK: i64 = 0;
const JIT_DONE_EXC: i64 = 1;
const JIT_DONE_BAIL: i64 = 2;
const JIT_DONE_MID: i64 = 3;
fn jit_enter_loop(es: Es&, pc: i64, env: i64, can_pause: bool, limit: i64) -> i64 {
    let _e = es.realm; let _p = pc; let _n = env; let _c = can_pause; let _l = limit;
    return JIT_DONE_BAIL;
}
