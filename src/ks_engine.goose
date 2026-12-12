// The engine process: one page. Reads JSON lines on stdin, writes JSON lines
// on stdout. A "commit" line brings the document; everything else acts on it.
import ks_page;
import es_gc;
import ks_canvas;
import ks_codec;
import os;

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

fn host_clock(es: Es&) { clock_tick(es); }
fn clock_tick(es: Es&) { es.now_ms = (floor((time_ns() as f64) / 1000000.0) - es.wall_ms) as! i64; }

// Run what is due, then tell the host when to wake the page.
recursive fn settle(es: Es&) {
    run_microtasks(es);
    clock_tick(es);
    run_event_loop(es, 0);
    run_microtasks(es);
    report_rejections(es);
    for i in es.slots.len {
        let r = es.slots[i];
        if es.realms[r].gone { continue; }
        es.realm = r;
        hook0(es, "settled");
    }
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
// A new document for the realm that es.realm names.
// (`keep`: but the frame's first, empty one, already there, will do.)
recursive fn commit(es: Es&, msg: Val, keep: bool) {
    let r = es.realm;
    es.realms[r].ctx = param_num(es, msg, "ctx", 1.0) as! i64;
    let met = param(es, msg, "metrics");
    if met.k == VK_OBJ { set_viewport(es, met); }
    let media = param(es, msg, "media");
    if media.k == VK_OBJ { set_media(es, media); }
    let o = plain_obj(es);
    let opts = param(es, msg, "opts");
    var ov = v_obj(o);
    if opts.k == VK_OBJ { ov = opts; }
    es.hp_scripting = !param_true(es, ov, "scriptsDisabled");
    if !keep {
        let s, ok = hook_start(es, param(es, msg, "url"), param(es, msg, "html"), ov);
        if !ok { let e = es.exc; page_error(es, e); }
    }
    out(es, "{\"committed\":true}\n");
    let b = param(es, msg, "bindings");
    if b.k == VK_OBJ { for i in es.objs[b.r].el_len { add_binding(es, el_get(es, b.r, i)); } }
    es.world = r * 2;
    run_list(es, param(es, msg, "scripts"));
    es.world = r * 2 + 1;
    run_list(es, param(es, msg, "worldScripts"));
    es.world = r * 2;
    if !keep { hook0(es, "boot"); }
}
// A document for a frame that shares this process: in the place that the
// line names.
recursive fn enter(es: Es&, msg: Val) {
    let slot = param_num(es, msg, "place", 0.0) as! i64;
    if slot <= 0 || slot >= es.slots.len { return; }
    let was = es.slots[slot];
    let keep = param_true(es, msg, "keep") && !es.realms[was].gone;
    if !keep {
        if !es.realms[was].gone { hook0(es, "leave"); }
        let parent = es.realms[was].parent;
        let r = realm_new(es, slot);
        es.realm = r;
        let h = es.realms[r].hooks;
        // what the frame's element knows of it
        let f = hook_at(es, parent, "frameRealm");
        if is_callable(es, f) && h >= 0 { let x, ok = call2(es, f, v_undef(), v_int(slot), v_obj(h)); }
    }
    show_realm(es, es.realm);
    commit(es, msg, keep);
}
recursive fn hook_start(es: Es&, url: Val, html: Val, o: Val) -> Val, bool { return call3(es, hook_fn(es, "start"), v_undef(), url, html, o); }

recursive fn handle(es: Es&, line: const u8[:]) {
    let msg = parse_line(es, line);
    let t = param_str(es, msg, "t");
    if t < 0 { return; }
    // the document it is for
    let slot = param_num(es, msg, "place", 0.0) as! i64;
    if slot < 0 || slot >= es.slots.len { return; }
    es.realm = es.slots[slot];
    es.world = es.realm * 2;
    if es.realms[es.realm].retired { return; }
    if !es.realms[es.realm].gone {
        show_realm(es, es.realm);
        hook0(es, "wake");
    } else if !str_eq_ascii(es, t, "enter") { return; }
    if str_eq_ascii(es, t, "cdp") {
        let m = param_str(es, msg, "method");
        let id = param_num(es, msg, "id", 0.0) as! i64;
        if m < 0 { return; }
        cdp_call(es, id, m, param(es, msg, "params"));
    } else if str_eq_ascii(es, t, "fetched") {
        hook2(es, "fetched", param(es, msg, "id"), param(es, msg, "r"));
    } else if str_eq_ascii(es, t, "commit") {
        commit(es, msg, false);
    } else if str_eq_ascii(es, t, "enter") {
        enter(es, msg);
    } else if str_eq_ascii(es, t, "leave") {
        realm_end(es, es.realm);
    }
}

// One document, made before the line that says what is in it is read: what
// comes up to there is shared by every engine that comes of this process.
fn main() {
    var line: u8[>..] = [];
    var es = Es {};
    es_init(es);
    es.basics = plain_obj(es);
    copy_props(es, es.global, es.basics);
    dom_init(es);
    es.doc_realm.insert(es.doc, 0);
    es.realms[0].doc = es.doc;
    web_init(es);
    page_natives(es);
    let start = es.src.len;
    // Load the built-ins straight into the source store. The compiler
    // keeps byte offsets here for stack traces and function bodies.
    es.src.append("(() => {\n");
    var path: u8[>..] = [];
    arg(arg_count() - 1, path);
    path.append("/web.js");
    if !read_asset(path[..], es.src) { write_stderr("cannot read web.js\n"); return; }
    es.src.append("\n})();\n");
    es.ktmp.clear();
    es.prelude = compile_source(es, start, es.src.len, false);
    es.quiet_tmpls = es.tmpls.len;
    if es.prelude >= 0 {
        let f = make_closure(es, es.prelude, -1);
        let v, ok = call0(es, v_obj(f), v_obj(es.global));
        if !ok { let e = es.exc; page_error(es, e); out_flush(es); }
    } else { let e = es.exc; page_error(es, e); out_flush(es); }
    world_init(es, 0);
    gc_init(es);
    // Drop the parser and compiler scratch pages before forking. Their
    // high-water marks would otherwise be inherited by every new page.
    let _trimmed = trim_memory();
    if !read_line(line) { return; }
    es.wall_ms = floor((time_ns() as f64) / 1000000.0);
    es.random_state = random_seed() | 1;
    es.hosted = true;
    loop {
        clock_tick(es);
        handle(es, line[..]);
        settle(es);
        gc_idle(es);
        if !next_line(es, line) { return; }
    }
}
