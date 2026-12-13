// The CDP host runs the shared browser modules on our own VM. The native
// adapter owns file descriptors. Never compile client or page messages here.
import es_lib;
import es_lib2;
import es_lib3;
import es_regex;
import es_run;
import es_gc;
import ks_encoding;
import os;

extern fn transport(op: i64, id: i64, data: const u8[:]) -> i64;
extern fn copy_payload(dst: u8[:]);
extern fn payload_size() -> i64;
extern fn event_id() -> i64;
extern fn monotonic_ms() -> i64;

fn host_leaf(es: Es&, op: i64, base: i64, argc: i64) -> bool { return false; }
fn host_init(es: Es&) {
    let _f = def_fn(es, es.global, "bridge", 2000, 3);
}
fn host_timer_start(es: const Es&) -> i64 { return -1; }
fn host_timer_done(es: Es&, start: i64, repeat: bool) {}
fn host_clock(es: Es&) { es.now_ms = monotonic_ms(); }
fn host_now_ms(es: Es&) -> f64 { return (time_ns() as f64) / 1000000.0; }
fn console_call(es: Es&, id: i64, ab: i64, argc: i64) {}
recursive fn host_report(es: Es&, e: Val) { report_uncaught(es, e); }

fn incoming(es: Es&) -> Val {
    let n = payload_size();
    if n == 0 { return v_str(A_EMPTY); }
    var bytes: u8[>..] = [];
    bytes.resize(n, 0);
    copy_payload(bytes[..]);
    let start = es.units.len;
    utf8_to_units(es.units, bytes[..]);
    return v_str(js_tail(es, start));
}
recursive fn native_host(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    if id != 2000 { return v_undef(), true; }
    let op = arg(es, ab, argc, 0).n as! i64;
    let channel = arg(es, ab, argc, 1).n as! i64;
    let data = arg(es, ab, argc, 2);
    if op == 29 { return charset_encode(es, data, arg(es, ab, argc, 3)), true; }
    if op == 28 {
        let bytes = arg(es, ab, argc, 3);
        if data.k != VK_STR || bytes.k != VK_STR { return v_null(), true; }
        let kind = charset_kind(es, data.r);
        return charset_decode(es, kind, bytes.r, channel != 0, false, 0), true;
    }
    var buf: u8[>..] = [];
    if data.k == VK_STR { str_utf8(es, data.r, buf); }
    let result = transport(op, channel, buf[..]);
    if result == -2 { return incoming(es), true; }
    return v_int(result), true;
}
fn flush_logs(es: Es&) {
    if es.console.len > 0 { write_stderr(es.console[..]); es.console.clear(); }
}
fn main() {
    var es = Es {};
    es_init(es);
    es.gc_host = true;
    host_clock(es);
    for i in 1..arg_count() {
        var option: u8[>..] = [];
        arg(i, option);
        let _arg = transport(-1, i, option[..]);
    }
    let status = transport(0, 0, "");
    if status < 0 { return; }
    var src: u8[>..] = [];
    src.resize(payload_size(), 0);
    copy_payload(src[..]);
    let _v, ok = run_script_text(es, src[..]);
    flush_logs(es);
    if !ok { return; }
    let dispatch, found = get(es, v_obj(es.global), atom(es, "dispatch"));
    if !found || dispatch.k != VK_OBJ { return; }
    let roots = es.objs.len;
    gc_init(es, roots);
    // The VM owns its copy of host.js. Return the input buffer and the
    // compiler's temporary pages before accepting the first connection.
    src.clear();
    let _trimmed = trim_memory();
    let _listening = transport(1, 0, "");
    loop {
        var due: i64 = -1;
        for t in es.timers { if t.live && (due < 0 || t.due < due) { due = t.due; } }
        let kind = transport(2, due, "");
        if kind < 0 { break; }
        host_clock(es);
        if kind > 0 {
            let msg = incoming(es);
            let result, success = call3(es, dispatch, v_undef(), v_int(kind), v_int(event_id()), msg);
            if !success { let e = es.exc; host_report(es, e); }
        }
        run_event_loop(es, 0);
        flush_logs(es);
        gc_idle(es);
    }
}
