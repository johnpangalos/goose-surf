// The engine process: one page. Reads JSON lines on stdin, writes JSON lines
// on stdout. A "commit" line replaces the document; everything else acts on
// the current one.
import ks_page;

// Next input line into `line`; lines set aside during a dialog come first.
fn next_line(es: Es&, line: u8[>..]&) -> bool {
    line.clear();
    if es.inq.len > 0 {
        var n: i64 = 0;
        while es.inq[n] != '\n' { n += 1; }
        line.append(es.inq[0..n]);
        var w: i64 = 0;
        for i in (n + 1)..es.inq.len { es.inq[w] = es.inq[i]; w += 1; }
        es.inq.resize(w);
        return true;
    }
    return read_line(line);
}
fn is_commit(line: const u8[:]) -> bool { return bytes_start(line, "{\"t\":\"commit\""); }

recursive fn parse_line(es: Es&, line: const u8[:]) -> Val {
    let s = str_new(es, line);
    var p = JsonP { s: s, pos: 0, len: es.strs[s].len };
    let v, ok = json_value(es, p, 0);
    if !ok { return v_undef(); }
    return v;
}
fn host_clock(es: Es&) { clock_tick(es); }
fn clock_tick(es: Es&) { es.now_ms = (floor((time_ns() as f64) / 1000000.0) - es.wall_ms) as! i64; }

// Run what is due, then tell the host when to wake the page.
recursive fn settle(es: Es&) {
    run_microtasks(es);
    clock_tick(es);
    run_event_loop(es, 0);
    run_microtasks(es);
    report_rejections(es);
    hook0(es, "settled");
    clock_tick(es);
    var due: i64 = -1;
    for t in es.timers { if t.live && (due < 0 || t.due < due) { due = t.due; } }
    out(es, "{\"idle\":");
    if due < 0 { out(es, "-1"); } else { out_int(es, max(0, due - es.now_ms)); }
    out(es, "}\n");
    out_flush(es);
}
// Rejected promises that nothing has handled by now.
recursive fn report_rejections(es: Es&) {
    var i: i64 = 0;
    while i < es.rejects.len {
        let p = es.rejects[i];
        i += 1;
        if es.promises[es.objs[p].a].handled { continue; }
        let reason = es.promises[es.objs[p].a].value;
        hook2(es, "rejected", v_obj(p), reason);
        run_microtasks(es);
    }
    es.rejects.clear();
}
recursive fn run_list(es: Es&, list: Val) {
    if list.k != VK_OBJ { return; }
    for i in es.objs[list.r].el_len {
        let v = el_get(es, list.r, i);
        if v.k != VK_STR { continue; }
        let r, ok = eval_str(es, v.r, "", "");
        if !ok { let e = es.exc; host_report(es, e); }
        run_microtasks(es);
    }
}
recursive fn commit(es: Es&, msg: Val) {
    es.ctx = param_num(es, msg, "ctx", 1.0) as! i64;
    let met = param(es, msg, "metrics");
    if met.k == VK_OBJ { set_viewport(es, met); }
    let media = param(es, msg, "media");
    if media.k == VK_OBJ { set_media(es, media); }
    let o = plain_obj(es);
    let opts = param(es, msg, "opts");
    var ov = v_obj(o);
    if opts.k == VK_OBJ { ov = opts; }
    let s, ok = hook_start(es, param(es, msg, "url"), param(es, msg, "html"), ov);
    if !ok { let e = es.exc; page_error(es, e); }
    out(es, "{\"committed\":true}\n");
    let b = param(es, msg, "bindings");
    if b.k == VK_OBJ { for i in es.objs[b.r].el_len { add_binding(es, el_get(es, b.r, i).r); } }
    run_list(es, param(es, msg, "scripts"));
    es.world = 1;
    run_list(es, param(es, msg, "worldScripts"));
    es.world = 0;
    hook0(es, "boot");
}
recursive fn hook_start(es: Es&, url: Val, html: Val, o: Val) -> Val, bool { return call3(es, hook_fn(es, "start"), v_undef(), url, html, o); }

recursive fn handle(es: Es&, line: const u8[:]) {
    let msg = parse_line(es, line);
    let t = param_str(es, msg, "t");
    if t < 0 { return; }
    hook0(es, "wake");
    if str_eq_ascii(es, t, "cdp") {
        let m = param_str(es, msg, "method");
        let id = param_num(es, msg, "id", 0.0) as! i64;
        if m < 0 { return; }
        cdp_call(es, id, m, param(es, msg, "params"));
    } else if str_eq_ascii(es, t, "fetched") {
        hook2(es, "fetched", param(es, msg, "id"), param(es, msg, "r"));
    } else if str_eq_ascii(es, t, "commit") {
        commit(es, msg);
    }
}

// The isolated world: the standard globals as they are before the page can
// touch them, and whatever the world's own scripts define.
fn world_init(es: Es&) {
    let w = plain_obj(es);
    var p = es.objs[es.global].first;
    while p >= 0 {
        let pr = es.props[p];
        p = pr.next;
        if (pr.flags & PF_ACCESSOR) != 0 || pr.v.k != VK_OBJ { continue; }
        let cls = es.objs[pr.v.r].cls;
        if pr.v.r == es.global || !(es.objs[pr.v.r].callable || cls == OC_PLAIN) { continue; }
        add_prop(es, w, pr.key, pr.v, PF_DEFAULT);
    }
    es.worlds.push(w);
}
// One document: returns when a commit line for the next one arrives (left in
// `line`), or false at end of input.
fn run_document(line: u8[>..]&, prelude: const u8[:]) -> bool {
    var es = Es {};
    es_init(es);
    es.wall_ms = floor((time_ns() as f64) / 1000000.0);
    es.random_state = random_seed() | 1;
    dom_init(es);
    web_init(es);
    page_natives(es);
    let v, ok = run_script_text(es, prelude);
    if !ok { let e = es.exc; page_error(es, e); out_flush(es); }
    es.quiet_tmpls = es.tmpls.len;
    world_init(es);
    handle(es, line[..]);
    settle(es);
    loop {
        if !next_line(es, line) { return false; }
        if is_commit(line[..]) { return true; }
        handle(es, line[..]);
        settle(es);
    }
    return false;
}

fn main() {
    // kitesurf-engine <asset directory>
    var prelude: u8[>..] = [];
    prelude.append("(() => {\n");
    var path: u8[>..] = [];
    arg(arg_count() - 1, path);
    path.append("/web.js");
    if !read_file(path[..], prelude) { write_stderr("cannot read web.js\n"); return; }
    prelude.append("\n})();\n");
    var line: u8[>..] = [];
    if !read_line(line) { return; }
    loop { if !run_document(line, prelude[..]) { break; } }
}
