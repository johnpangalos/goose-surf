// Default host hooks for the standalone engine (no DOM).
import es_vm;
import es_run;

fn host_leaf(es: Es&, op: i64, base: i64, argc: i64) -> bool { return false; }
fn host_init(es: Es&) { let _g = es.global; }
recursive fn native_host(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    let _x = id;
    return v_undef(), true;
}
fn console_call(es: Es&, id: i64, ab: i64, argc: i64) { let _i = id; }
recursive fn host_report(es: Es&, e: Val) { report_uncaught(es, e); }
recursive fn host_pause(es: Es&, exception: bool, rejection: bool, handled: i64, bp_pc: i64) {}
fn host_script_event(es: Es&, file: i64, world: i64, failed: bool) {}
fn host_timer_ran(es: Es&) {}
fn host_timer_start(es: const Es&) -> i64 { return -1; }
fn host_timer_done(es: Es&, start: i64, repeat: bool) {}
fn host_clock(es: Es&) {}
fn host_timer_base(es: Es&) -> i64 { return es.now_ms; }
fn host_now_ms(es: Es&) -> f64 { return 1767225600000.0 + (es.now_ms as f64); }

fn node_interface(es: Es&, n: i64, nr: i64) -> i64 { return -1; }
fn vt_forget(es: Es&, i: i64) { }
