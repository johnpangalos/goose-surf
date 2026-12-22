// The CDP host runs the shared browser modules on our own VM. The native
// adapter owns file descriptors. Never compile client or page messages here.
import es_lib;
import es_lib2;
import es_lib3;
import es_regex;
import es_run;
import es_gc;
import es_jit;
import ks_encoding;
import ks_prelude;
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
recursive fn host_pause(es: Es&, exception: bool, rejection: bool, handled: i64, bp_pc: i64) {}
fn host_script_event(es: Es&, file: i64, world: i64, failed: bool) {}
fn host_timer_start(es: const Es&) -> i64 { return -1; }
fn host_timer_done(es: Es&, start: i64, repeat: bool) {}
fn host_clock(es: Es&) { es.now_ms = monotonic_ms(); }
fn host_timer_base(es: Es&) -> i64 { return monotonic_ms() + 1; }
fn host_now_ms(es: Es&) -> f64 { return (time_ns() as f64) / 1000000.0; }
fn console_call(es: Es&, id: i64, ab: i64, argc: i64) {}
recursive fn host_report(es: Es&, e: Val) { report_uncaught(es, e); }

var host_in_buf: u8[>..] = [];
var host_out_buf: u8[>..] = [];

fn incoming(es: Es&) -> Val {
    let n = payload_size();
    if n == 0 { return v_str(A_EMPTY); }
    host_in_buf.resize(n, 0);
    copy_payload(host_in_buf[..]);
    let start = es.units.len;
    utf8_to_units(es.units, host_in_buf[..]);
    if n > 262144 { host_in_buf.clear(); }
    return v_str(js_tail(es, start));
}
fn incoming_latin1(es: Es&) -> Val {
    let n = payload_size();
    if n == 0 { return v_str(A_EMPTY); }
    host_in_buf.resize(n, 0);
    copy_payload(host_in_buf[..]);
    let start = es.units.len;
    es.units.resize(start + n, 0);
    for i in n { es.units[start + i] = host_in_buf[i] as u16; }
    if n > 262144 { host_in_buf.clear(); }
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
        let state = if argc > 4 { arg(es, ab, argc, 4).n as! i64 } else { 0 };
        return charset_decode(es, kind, bytes.r, (channel & 1) != 0, (channel & 2) != 0, state), true;
    }
    host_out_buf.clear();
    if data.k == VK_STR {
        if op == 34 && channel == 1 {
            let s = es.strs[data.r];
            host_out_buf.resize(s.len, 0);
            for i in s.len { host_out_buf[i] = es.units[s.start + i] as u8; }
        } else if (op == 37 && (channel & 2) != 0) || op == 39 {
            str_utf8(es, data.r, host_out_buf);
            host_out_buf.push(10);
            let raw = arg(es, ab, argc, 3);
            if raw.k == VK_STR {
                let rs = es.strs[raw.r];
                let base = host_out_buf.len;
                host_out_buf.resize(base + rs.len, 0);
                for i in rs.len { host_out_buf[base + i] = es.units[rs.start + i] as u8; }
            }
        } else {
            str_utf8(es, data.r, host_out_buf);
        }
    }
    let result = transport(op, channel, host_out_buf[..]);
    if host_out_buf.len > 262144 { host_out_buf.clear(); }
    if result == -2 { return incoming(es), true; }
    return v_int(result), true;
}
fn flush_logs(es: Es&) {
    if es.console.len > 0 { write_stderr(es.console[..]); es.console.clear(); }
}
// Compile only. Top-level code reads launch-specific options and must run
// once in the serving process, with a live transport.
// Save the initialized controller like the first window. Launch settings
// such as KS_TOUCH are read by accessors when a page needs them.
recursive fn record_host(es: Es&, source: const u8[:]) -> bool {
    let base = prelude_base(es);
    let start = es.src.len;
    es.src.append(source);
    es.ktmp.clear();
    let entry = compile_source(es, start, es.src.len, false);
    if entry < 0 { return prelude_error("cannot compile host.js"); }
    es.quiet_tmpls = es.tmpls.len;
    es.prelude = entry;
    let f = closure_in_world(es, entry, -1, 0);
    es.objs[f].ctor = false;
    let _v, ran = call0(es, v_obj(f), v_obj(realm_this(es, 0)));
    if !ran { return prelude_error("cannot initialize host.js"); }
    run_microtasks(es);
    let dispatch, found = get(es, v_obj(es.global), atom(es, "dispatch"));
    if !found || dispatch.k != VK_OBJ { return prelude_error("missing host dispatch"); }
    gc_init(es, base.objects);
    return prelude_record(es, base, source);
}
recursive fn start_host(es: Es&, directory: const u8[:], recording: bool, used_snapshot: bool&) -> bool {
    var path: u8[>..] = [];
    path.append(directory);
    path.append("/host.js");
    var src: u8[>..] = [];
    let found = read_file(path[..], src);
    if !recording && use_snapshot(directory, src[..], found, "/host.seal") {
        let base = prelude_base(es);
        if !prelude_load(es, base) {
            write_stderr("ks-serve: cannot restore the embedded controller\n");
            return false;
        }
        used_snapshot = true;
        return true;
    }
    if !found {
        write_stderr("ks-serve: expected host.js or the matching host.seal\n");
        return false;
    }
    if recording { return record_host(es, src[..]); }
    let _v, ran = run_script_text(es, src[..]);
    if ran { let roots = es.objs.len; gc_init(es, roots); }
    return ran;
}
fn main() {
    var dir: u8[>..] = [];
    var mode: u8[>..] = [];
    // Always allocate both pre-Es scratch regions before var es = Es {} so
    // VM region indices match --record-pages regardless of CLI arguments.
    dir.push(0); dir.clear();
    mode.push(0); mode.clear();
    if arg_count() == 3 { arg(1, mode); }
    let recording = mode[..] == "--record-host";
    let record_pages = mode[..] == "--record-pages";
    if recording || record_pages { arg(2, dir); }
    else {
        for i in 1..arg_count() {
            mode.clear();
            arg(i, mode);
            let _arg = transport(-1, i, mode[..]);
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
    var used_snapshot = false;
    let ok = start_host(es, dir[..], recording, used_snapshot);
    flush_logs(es);
    if recording || !ok { return; }
    let dispatch, found = get(es, v_obj(es.global), atom(es, "dispatch"));
    if !found || dispatch.k != VK_OBJ { return; }
    // Release temporary decoding or compiler pages before the first client.
    let _trimmed = trim_memory();
    if record_pages {
        if used_snapshot { ks_prelude_release(-2, 0); }
        return;
    }
    if used_snapshot { ks_prelude_release(-1, 0); }
    else { ks_prelude_release(-3, 0); }
    if transport(1, 0, "") < 0 { return; }
    var gc_spins: i64 = 0;
    loop {
        var due: i64 = -1;
        for t in es.timers { if t.live && (due < 0 || t.due < due) { due = t.due; } }
        var kind = transport(2, due, "");
        if kind < 0 { break; }
        host_clock(es);
        var burst: i64 = 0;
        while kind > 0 {
            let msg = if kind == 17 { incoming_latin1(es) } else { incoming(es) };
            let result, success = call3(es, dispatch, v_undef(), v_int(kind), v_int(event_id()), msg);
            if !success { let e = es.exc; host_report(es, e); }
            run_microtasks(es);
            burst += 1;
            if burst >= 128 { break; }
            kind = transport(31, 0, "");
        }
        run_event_loop(es, 0);
        flush_logs(es);
        gc_spins += 1;
        if kind == 0 || gc_spins >= 32 {
            gc_idle(es);
            gc_spins = 0;
        }
    }
}

fn node_interface(es: Es&, n: i64, nr: i64) -> i64 { return -1; }
