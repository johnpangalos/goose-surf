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
fn host_timer_ran(es: Es&) {}
fn vt_forget(es: Es&, i: i64) {}
fn host_timer_start(es: const Es&) -> i64 { return -1; }
fn host_timer_done(es: Es&, start: i64, repeat: bool) {}
fn host_clock(es: Es&) { es.now_ms = monotonic_ms(); }
fn host_timer_base(es: Es&) -> i64 { return monotonic_ms() + 1; }
fn host_now_ms(es: Es&) -> f64 { return (time_ns() as f64) / 1000000.0; }
fn console_call(es: Es&, id: i64, ab: i64, argc: i64) {}
recursive fn host_report(es: Es&, e: Val) { report_uncaught(es, e); }

var host_in_buf: u8[>..] = [];
var host_out_buf: u8[>..] = [];

// Cached atoms for host-side fast ASCII HTTP(S) URL parser (ks-serve only).
var hu_init: bool = false;
var hu_scheme: i64 = -1; var hu_user: i64 = -1; var hu_pass: i64 = -1;
var hu_host: i64 = -1; var hu_port: i64 = -1; var hu_path: i64 = -1;
var hu_p: i64 = -1; var hu_query: i64 = -1; var hu_frag: i64 = -1;
var hu_orig: i64 = -1; var hu_href: i64 = -1; var hu_ro: i64 = -1;
var hu_http: i64 = -1; var hu_https: i64 = -1; var hu_slash: i64 = -1;

fn host_url_atoms_init(es: Es&) {
    if hu_init { return; }
    hu_scheme = atom(es, "scheme");
    hu_user = atom(es, "username");
    hu_pass = atom(es, "password");
    hu_host = atom(es, "host");
    hu_port = atom(es, "port");
    hu_path = atom(es, "path");
    hu_p = atom(es, "_p");
    hu_query = atom(es, "query");
    hu_frag = atom(es, "fragment");
    hu_orig = atom(es, "_orig");
    hu_href = atom(es, "_href");
    hu_ro = atom(es, "_ro");
    hu_http = atom(es, "http");
    hu_https = atom(es, "https");
    hu_slash = atom(es, "/");
    hu_init = true;
}
inline fn url_is_host(c: i64) -> bool { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-'; }
inline fn url_is_path(c: i64) -> bool {
    return c >= 33 && c <= 126 && c != 34 && c != 35 && c != 37 && c != 60 && c != 62 && c != 63 && c != 92 && c != 94 && c != 96 && c != 123 && c != 125;
}
inline fn url_is_query(c: i64) -> bool {
    return c >= 33 && c <= 126 && c != 34 && c != 35 && c != 39 && c != 60 && c != 62;
}
inline fn url_is_frag(c: i64) -> bool {
    return c >= 33 && c <= 126 && c != 34 && c != 60 && c != 62 && c != 96;
}
fn host_url_host_ok(es: const Es&, lo: i64, hi: i64) -> bool {
    var last_dot = -1;
    var k = hi - 1;
    while k >= lo {
        if es.units[k] as i64 == '.' { last_dot = k; break; }
        k -= 1;
    }
    let first_c = es.units[if last_dot >= 0 { last_dot + 1 } else { lo }] as i64;
    if first_c < '0' || first_c > '9' { return true; }
    // Numeric last label: require strict 4-octet decimal IPv4 (no leading zeros, <= 255).
    var p = lo;
    for oct in 4 {
        if p >= hi { return false; }
        let c0 = es.units[p] as i64;
        if c0 < '0' || c0 > '9' { return false; }
        var v = c0 - '0';
        var digits = 1;
        p += 1;
        if c0 != '0' {
            while p < hi && digits < 3 {
                let c = es.units[p] as i64;
                if c < '0' || c > '9' { break; }
                v = v * 10 + (c - '0');
                digits += 1;
                p += 1;
            }
        }
        if v > 255 { return false; }
        if oct < 3 {
            if p >= hi || es.units[p] as i64 != '.' { return false; }
            p += 1;
        }
    }
    return p == hi;
}
fn host_make_url_obj(es: Es&, scheme: Val, user: Val, pass: Val, host: Val, port: Val, p_val: Val, query: Val, frag: Val, orig: Val, href: Val) -> Val {
    let o = obj_new(es, es.realms[0].intrinsics[P_OBJECT], OC_PLAIN);
    let _ = add_prop(es, o, hu_scheme, scheme, PF_DEFAULT);
    let _ = add_prop(es, o, hu_user, user, PF_DEFAULT);
    let _ = add_prop(es, o, hu_pass, pass, PF_DEFAULT);
    let _ = add_prop(es, o, hu_host, host, PF_DEFAULT);
    let _ = add_prop(es, o, hu_port, port, PF_DEFAULT);
    let _ = add_prop(es, o, hu_path, v_null(), PF_DEFAULT);
    let _ = add_prop(es, o, hu_p, p_val, PF_DEFAULT);
    let _ = add_prop(es, o, hu_query, query, PF_DEFAULT);
    let _ = add_prop(es, o, hu_frag, frag, PF_DEFAULT);
    let _ = add_prop(es, o, hu_orig, orig, PF_DEFAULT);
    let _ = add_prop(es, o, hu_href, href, PF_DEFAULT);
    let _ = add_prop(es, o, hu_ro, v_bool(false), PF_DEFAULT);
    return v_obj(o);
}
fn host_parse_fast_http(es: Es&, input_id: i64, base_v: Val) -> Val {
    host_url_atoms_init(es);
    let st = es.strs[input_id];
    let u0 = st.start;
    let slen = st.len;
    if slen <= 0 { return v_undef(); }
    let c0 = es.units[u0] as i64;
    if c0 == 'h' && slen >= 8 {
        var i: i64 = -1;
        var is_https = false;
        if es.units[u0 + 1] == 't' && es.units[u0 + 2] == 't' && es.units[u0 + 3] == 'p' {
            if es.units[u0 + 4] == ':' && es.units[u0 + 5] == '/' && es.units[u0 + 6] == '/' {
                i = 7;
            } else if es.units[u0 + 4] == 's' && es.units[u0 + 5] == ':' && es.units[u0 + 6] == '/' && es.units[u0 + 7] == '/' {
                i = 8; is_https = true;
            }
        }
        if i < 0 { return v_undef(); }
        let h_start = i;
        var lbl: i64 = 0;
        while i < slen {
            let ch = es.units[u0 + i] as i64;
            if url_is_host(ch) { lbl += 1; i += 1; }
            else if ch == '.' { if lbl == 0 { return v_undef(); } lbl = 0; i += 1; }
            else { break; }
        }
        if lbl == 0 { return v_undef(); }
        let h_end = i;
        var has_port = false;
        var pv: i64 = 0;
        var p_start: i64 = -1;
        if i < slen && es.units[u0 + i] as i64 == ':' {
            i += 1;
            p_start = i;
            while i < slen {
                let ch = es.units[u0 + i] as i64;
                if ch >= '0' && ch <= '9' { pv = pv * 10 + (ch - '0'); i += 1; }
                else { break; }
            }
            let pd = i - p_start;
            if pd < 1 || pd > 5 { return v_undef(); }
            if pv > 65535 { return v_bool(false); }
            let def_p = if is_https { 443 } else { 80 };
            if pv != def_p { has_port = true; }
        }
        var path_start: i64 = -1;
        var path_end: i64 = -1;
        if i < slen && es.units[u0 + i] as i64 == '/' {
            path_start = i;
            var prev: i64 = '/';
            i += 1;
            while i < slen {
                let ch = es.units[u0 + i] as i64;
                if url_is_path(ch) {
                    if ch == '.' && prev == '/' { return v_undef(); }
                    prev = ch; i += 1;
                } else { break; }
            }
            path_end = i;
        }
        var q_start: i64 = -1; var q_end: i64 = -1;
        if i < slen && es.units[u0 + i] as i64 == '?' {
            i += 1; q_start = i;
            while i < slen && url_is_query(es.units[u0 + i] as i64) { i += 1; }
            q_end = i;
        }
        var f_start: i64 = -1; var f_end: i64 = -1;
        if i < slen && es.units[u0 + i] as i64 == '#' {
            i += 1; f_start = i;
            while i < slen && url_is_frag(es.units[u0 + i] as i64) { i += 1; }
            f_end = i;
        }
        if i != slen { return v_undef(); }
        if !host_url_host_ok(es, u0 + h_start, u0 + h_end) { return v_undef(); }
        let host_s = str_slice(es, input_id, h_start, h_end);
        let p_s = if path_start >= 0 && path_end > path_start { str_slice(es, input_id, path_start, path_end) } else { hu_slash };
        let q_v = if q_start >= 0 { v_str(str_slice(es, input_id, q_start, q_end)) } else { v_null() };
        let f_v = if f_start >= 0 { v_str(str_slice(es, input_id, f_start, f_end)) } else { v_null() };
        let sch_id = if is_https { hu_https } else { hu_http };
        let port_v = if has_port { v_int(pv) } else { v_null() };
        var orig_id: i64 = -1;
        if !has_port {
            orig_id = str_slice(es, input_id, 0, h_end);
        } else if es.units[u0 + p_start] as i64 != '0' {
            orig_id = str_slice(es, input_id, 0, if path_start >= 0 { path_start } else if q_start >= 0 { q_start - 1 } else if f_start >= 0 { f_start - 1 } else { slen });
        } else {
            let base_o = str_slice(es, input_id, 0, h_end);
            let colon_p = str_concat_num(es, str_concat(es, base_o, atom(es, ":")), pv as f64);
            orig_id = colon_p;
        }
        let href_v = if path_start >= 0 && path_end > path_start && (p_start < 0 || (has_port && es.units[u0 + p_start] as i64 != '0')) { v_str(input_id) } else { v_undef() };
        return host_make_url_obj(es, v_str(sch_id), v_str(A_EMPTY), v_str(A_EMPTY), v_str(host_s), port_v, v_str(p_s), q_v, f_v, v_str(orig_id), href_v);
    }
    if c0 == '/' && base_v.k == VK_OBJ && (slen == 1 || (es.units[u0 + 1] as i64 != '/' && es.units[u0 + 1] as i64 != '\\')) {
        let bo = base_v.r;
        let ps = own_prop(es, bo, hu_scheme);
        if ps < 0 || (es.props[ps].flags & PF_ACCESSOR) != 0 { return v_undef(); }
        let sch_v = val_unpack(es.props[ps].v);
        if sch_v.k != VK_STR || (sch_v.r != hu_http && sch_v.r != hu_https && !str_eq_ascii(es, sch_v.r, "http") && !str_eq_ascii(es, sch_v.r, "https")) { return v_undef(); }
        var i: i64 = 1;
        var prev: i64 = '/';
        while i < slen {
            let ch = es.units[u0 + i] as i64;
            if url_is_path(ch) {
                if ch == '.' && prev == '/' { return v_undef(); }
                prev = ch; i += 1;
            } else { break; }
        }
        let path_end = i;
        var q_start: i64 = -1; var q_end: i64 = -1;
        if i < slen && es.units[u0 + i] as i64 == '?' {
            i += 1; q_start = i;
            while i < slen && url_is_query(es.units[u0 + i] as i64) { i += 1; }
            q_end = i;
        }
        var f_start: i64 = -1; var f_end: i64 = -1;
        if i < slen && es.units[u0 + i] as i64 == '#' {
            i += 1; f_start = i;
            while i < slen && url_is_frag(es.units[u0 + i] as i64) { i += 1; }
            f_end = i;
        }
        if i != slen { return v_undef(); }
        let po = own_prop(es, bo, hu_orig);
        if po < 0 || (es.props[po].flags & PF_ACCESSOR) != 0 { return v_undef(); }
        let orig_v = val_unpack(es.props[po].v);
        if orig_v.k != VK_STR { return v_undef(); }
        let pu = own_prop(es, bo, hu_user);
        let pp = own_prop(es, bo, hu_pass);
        let ph = own_prop(es, bo, hu_host);
        let ppt = own_prop(es, bo, hu_port);
        if pu < 0 || pp < 0 || ph < 0 || ppt < 0 { return v_undef(); }
        let user_v = val_unpack(es.props[pu].v);
        let pass_v = val_unpack(es.props[pp].v);
        let host_v = val_unpack(es.props[ph].v);
        let port_v = val_unpack(es.props[ppt].v);
        let p_s = if path_end == slen { input_id } else { str_slice(es, input_id, 0, path_end) };
        let q_v = if q_start >= 0 { v_str(str_slice(es, input_id, q_start, q_end)) } else { v_null() };
        let f_v = if f_start >= 0 { v_str(str_slice(es, input_id, f_start, f_end)) } else { v_null() };
        let no_auth = user_v.k == VK_STR && es.strs[user_v.r].len == 0 && pass_v.k == VK_STR && es.strs[pass_v.r].len == 0;
        let href_v = if no_auth { v_str(str_concat(es, orig_v.r, input_id)) } else { v_undef() };
        return host_make_url_obj(es, sch_v, user_v, pass_v, host_v, port_v, v_str(p_s), q_v, f_v, orig_v, href_v);
    }
    return v_undef();
}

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
    if op == 40 {
        if data.k != VK_STR { return v_undef(), true; }
        let base_v = if channel != 0 && argc > 3 { arg(es, ab, argc, 3) } else { v_null() };
        return host_parse_fast_http(es, data.r, base_v), true;
    }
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
