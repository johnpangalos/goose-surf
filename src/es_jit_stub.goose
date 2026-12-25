// Zero-import JIT stub for the Wasm AOT backend (KS_ENGINE_BACKEND=aot).
import es_vm;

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
