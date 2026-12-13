// The CDP host runs the shared browser modules on our own VM. The native
// adapter owns file descriptors. Never compile client or page messages here.
import es_lib;
import es_lib2;
import es_lib3;
import es_regex;
import es_run;
import es_gc;
import ks_encoding;
import ks_snapshot;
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
fn host_pause(es: Es&, exception: bool) {}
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
// Compile only. Top-level code reads launch-specific options and must run
// once in the serving process, with a live transport.
fn record_host(es: Es&, source: const u8[:]) -> bool {
    let base = prelude_base(es);
    let start = es.src.len;
    es.src.append(source);
    es.ktmp.clear();
    let entry = compile_source(es, start, es.src.len, false);
    if entry < 0 { return prelude_error("cannot compile host.js"); }
    if es.objs.len != base.objects || es.props.len != base.props ||
       es.accessors.len != base.accessors || es.syms.len != base.syms {
        return prelude_error("unexpected heap mutation during compile");
    }
    if es.script_literals.len != 0 || es.script_refs.len != 0 ||
       es.leaves.len != 0 || es.gc_templates.len != 0 ||
       es.global_lex_env != -1 || es.env_gkeys.len != 0 {
        return prelude_error("unexpected host compile side tables");
    }
    for tier in es.tmpl_tier { if tier != 0 { return prelude_error("host template tier"); } }
    gc_boot_text(es);
    return record_program(es, base, entry, source, "");
}
recursive fn start_host(es: Es&, directory: const u8[:], recording: bool) -> bool {
    var path: u8[>..] = [];
    path.append(directory);
    path.append("/host.js");
    var src: u8[>..] = [];
    let found = read_file(path[..], src);
    if !recording && use_snapshot(directory, src[..], found, "/host.seal") {
        var program = Program {};
        let base = prelude_base(es);
        if !load_program(es, base, HOST_MAGIC, program) {
            write_stderr("ks-serve: cannot restore the embedded controller\n");
            return false;
        }
        let f = closure_in_world(es, program.entry, -1, 0);
        es.objs[f].ctor = false;
        let _v, ran = call0(es, v_obj(f), v_obj(realm_this(es, 0)));
        if !ran { let e = es.exc; report_uncaught(es, e); }
        run_microtasks(es);
        return ran;
    }
    if !found {
        write_stderr("ks-serve: expected host.js or the matching host.seal\n");
        return false;
    }
    if recording { return record_host(es, src[..]); }
    let _v, ran = run_script_text(es, src[..]);
    return ran;
}
fn main() {
    var dir: u8[>..] = [];
    var mode: u8[>..] = [];
    if arg_count() == 3 { arg(1, mode); }
    let recording = mode[..] == "--record-host";
    if recording { arg(2, dir); }
    else {
        for i in 1..arg_count() {
            var option: u8[>..] = [];
            arg(i, option);
            let _arg = transport(-1, i, option[..]);
        }
        let status = transport(0, 0, "");
        if status < 0 { return; }
        dir.resize(payload_size(), 0);
        copy_payload(dir[..]);
    }
    var es = Es {};
    es_init(es);
    es.gc_host = true;
    host_clock(es);
    let ok = start_host(es, dir[..], recording);
    flush_logs(es);
    if recording || !ok { return; }
    let dispatch, found = get(es, v_obj(es.global), atom(es, "dispatch"));
    if !found || dispatch.k != VK_OBJ { return; }
    let roots = es.objs.len;
    gc_init(es, roots);
    // Release temporary decoding or compiler pages before the first client.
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
