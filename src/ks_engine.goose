// The engine process: one page. Reads JSON lines on stdin, writes JSON lines
// on stdout. A "commit" line brings the document; everything else acts on it.
import ks_page;
import ks_prelude;
import es_gc;
import es_jit;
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
fn host_timer_base(es: Es&) -> i64 { return page_ticks(es) / 10 + 1; }
fn clock_tick(es: Es&) { es.now_ms = page_ticks(es) / 10; }

// Posted messages and immediate navigations need no clock tick. Give each
// task a microtask checkpoint. Bound each turn so a continuous exchange
// also lets timers, network activity and the host make progress.
recursive fn dispatch_tasks(es: Es&) {
    // Amortize the host round trip for bursts already waiting. A handler
    // that keeps posting itself yields after one short group.
    let budget = max(64, min(512, es.page_tasks.len - es.task_head));
    for _ in budget {
        if es.task_head >= es.page_tasks.len { break; }
        let m = es.page_tasks[es.task_head];
        es.task_head += 1;
        if m.callback < 0 { continue; }
        es.realm = m.realm;
        es.realms[m.realm].calm = -1;
        let limit = es.realms[m.realm].task_limit;
        let start = if limit >= 0.0 { page_ticks(es) } else { -1 };
        let prev_trace = es.async_current;
        es.async_current = m.trace;
        if es.objs[m.callback].cls == OC_FINALIZATION {
            if !registry_cleanup(es, m.callback) { let e = es.exc; host_report(es, e); }
        } else {
            let v, ok = call0(es, v_obj(m.callback), v_undef());
            if !ok { let e = es.exc; host_report(es, e); }
        }
        es.async_current = prev_trace;
        run_microtasks(es);
        if start >= 0 { violation(es, "longTask", "", limit, ((page_ticks(es) - start) as f64) / 10.0); }
    }
    if es.task_head == es.page_tasks.len {
        es.page_tasks.resize(0);
        es.task_head = 0;
    } else if es.task_head * 2 >= es.page_tasks.len {
        let n = es.page_tasks.len - es.task_head;
        for i in n { es.page_tasks[i] = es.page_tasks[es.task_head + i]; }
        es.page_tasks.resize(n);
        es.task_head = 0;
    }
}
// Run what is due, then tell the host when to wake the page.
recursive fn settle(es: Es&) {
    run_microtasks(es);
    if es.page_tasks.len > 0 { dispatch_tasks(es); }
    clock_tick(es);
    run_event_loop(es, 0);
    run_microtasks(es);
    // Timers can dispatch load or another event that posts a message.
    if es.page_tasks.len > 0 { dispatch_tasks(es); }
    report_rejections(es);
    // An animation can end while a document is asked. What it tells the page
    // is run here, as nothing else may come, and that can be news again.
    var again = true;
    for pass in 3 {
        if !again { break; }
        again = false;
        for i in es.slots.len {
            let r = slot_realm(es, es.slots[i]);
            if es.realms[r].gone { continue; }
            // With hundreds of frames, only ask those that can have news.
            let own = max(es.render_all, es.realms[r].render_ver) + es.scroll_seq;
            let any = max(own, es.render_tree + es.scroll_seq);
            if es.realms[r].calm == (if es.realms[r].calm_alone { own } else { any }) { continue; }
            es.realm = r;
            let calm, ok = hook0(es, "settled");
            es.realms[r].calm_alone = ok && calm.k == VK_NUM && calm.n == 1.0;
            es.realms[r].calm = if !ok || !truthy(es, calm) { -1 } else if es.realms[r].calm_alone { own } else { any };
            if es.job_head < es.jobs.len {
                run_microtasks(es);
                es.realms[r].calm = -1;
                again = true;
            }
        }
    }
}
// A subscriber can ask to receive the next frame before its callback
// is due. Queue at most one request in the main document and leave
// its animation clock untouched until the next regular page turn.
recursive fn arm_cast(es: Es&, id: i64, options: Val) -> bool {
    if es.realm != 0 || es.cast_params >= 0 { return false; }
    let view = param(es, options, "castViewport");
    if view.k != VK_OBJ { return false; }
    let after = param_num(es, view, "since", 0.0) as! i64;
    if after <= 0 { return false; }
    let frame = capture_frame(es);
    if frame == 0 { return false; }
    if frame == after {
        es.cast_params = options.r;
        es.cast_id = id;
        es.cast_due = es.now_ms + 40;
    } else {
        // The page already advanced while the client was acknowledging
        // its previous picture. Preserve the completed frame's timestamp.
        cdp_call(es, id, atom(es, "Page.captureScreenshot"), options);
    }
    return true;
}
recursive fn present_cast(es: Es&) {
    if es.cast_params < 0 { return; }
    if es.realms[0].gone {
        reply_error(es, es.cast_id, "Execution context was destroyed");
    } else {
        es.realm = 0; es.world = 0;
        show_realm(es, 0);
        let options = v_obj(es.cast_params);
        let view = param(es, options, "castViewport");
        // A render-blocking resource may have postponed the callback.
        if es.now_ms < es.cast_due && capture_frame(es) == param_num(es, view, "since", -1.0) as! i64 { return; }
        cdp_call(es, es.cast_id, atom(es, "Page.captureScreenshot"), options);
        out_flush(es);
    }
    es.cast_params = -1;
}
// Collection may have queued FinalizationRegistry cleanup even when no
// timers or other work remained at the end of the last task.
fn report_idle(es: Es&) {
    clock_tick(es);
    var due: i64 = if es.page_tasks.len > 0 || es.rejects.len > 0 { 0 } else { -1 };
    for t in es.timers { if t.live && (due < 0 || t.due < due) { due = t.due; } }
    if es.cast_params >= 0 && (due < 0 || due > es.cast_due) { due = es.cast_due; }
    out(es, "{\"idle\":");
    if due < 0 { out(es, "-1"); } else { out_int(es, max(0, due - es.now_ms)); }
    out(es, "}\n");
    out_flush(es);
}
// Rejected promises that nothing has handled by now. The page is told in a task
// after the one that rejected them, so what was queued before comes first.
recursive fn report_rejections(es: Es&) {
    let n = es.rejects_noted;
    for i in n {
        let p = es.rejects[i];
        if es.promises[es.objs[p].a].handled { continue; }
        let reason = es.promises[es.objs[p].a].value;
        let r: i64 = es.promises[es.objs[p].a].realm;
        if es.realms[r].gone { continue; }
        es.realm = r;
        hook2(es, "rejected", v_obj(p), reason);
        run_microtasks(es);
    }
    let rest = es.rejects.len - n;
    for i in rest { es.rejects[i] = es.rejects[n + i]; }
    es.rejects.resize(rest);
    es.rejects_noted = rest;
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
    es.realms[r].trace_nodes = param_num(es, msg, "traceNodes", 0.0) as! i32;
    let dm = param(es, msg, "debugMask");
    if dm.k == VK_NUM { es.realms[r].debug_mask = (dm.n as! i32) & 15; }
    let ad = param(es, msg, "asyncDepth");
    if ad.k == VK_NUM { es.realms[r].async_depth = min(32, max(0, ad.n as! i64)) as! i32; }
    set_layout_mode(es, param_true(es, msg, "layoutOff"));
    let met = param(es, msg, "metrics");
    if met.k == VK_OBJ { set_viewport(es, met); }
    let media = param(es, msg, "media");
    if media.k == VK_OBJ { set_media(es, media); }
    let families = param(es, msg, "fontFamilies");
    if families.k == VK_OBJ { set_font_families(es, families); }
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
    es.world = world_make(r, 0);
    run_list(es, param(es, msg, "scripts"));
    let ws = param(es, msg, "worldScripts");
    if ws.k == VK_OBJ && es.objs[ws.r].el_len > 0 {
        for i in es.objs[ws.r].el_len {
            let item = el_get(es, ws.r, i);
            if item.k == VK_STR {
                ensure_world(es, r, 1);
                es.world = world_make(r, 1);
                let _v, ok = eval_str(es, item.r, "", "");
                if !ok { let e = es.exc; page_error(es, e); }
            } else if item.k == VK_OBJ {
                let off = param_num(es, item, "world", 1.0) as! i64;
                let src = param_str(es, item, "source");
                if off > 0 && off < 256 && src >= 0 {
                    ensure_world(es, r, off);
                    es.world = world_make(r, off);
                    let _v, ok = eval_str(es, src, "", "");
                    if !ok { let e = es.exc; page_error(es, e); }
                }
            }
        }
    }
    es.world = world_make(r, 0);
    if !keep { hook0(es, "boot"); }
}
// A document for a frame that shares this process: in the place that the
// line names.
recursive fn enter(es: Es&, msg: Val) {
    let slot = param_num(es, msg, "place", 0.0) as! i64;
    let was = slot_realm(es, slot);
    if was <= 0 { out(es, "{\"committed\":false}\n"); return; }
    let keep = param_true(es, msg, "keep") && !es.realms[was].gone;
    // Scripts in the parent can observe the initial Window while
    // the same-origin response is in flight. Its first commit gives
    // that Window a new Document without replacing the JS global.
    let reuse = !es.realms[was].gone && es.realms[was].ctx == 0 &&
        param_true(es, param(es, msg, "opts"), "initialWindow");
    if !keep && !reuse {
        if !es.realms[was].gone { hook0(es, "leave"); }
        let parent = es.realms[was].parent;
        let r = realm_new(es, slot);
        es.realm = r;
        let h = es.realms[r].hooks;
        // what the frame's element knows of it
        let f = hook_at(es, parent, "frameRealm");
        if is_callable(es, f) && h >= 0 { let x, ok = call2(es, f, v_undef(), v_int(slot), v_obj(h)); }
    }
    // A replacement may have changed both the realm and its built-ins.
    es.world = world_make(es.realm, 0);
    adopt_command(es, msg.r, es.realm);
    show_realm(es, es.realm);
    commit(es, msg, keep);
}
recursive fn hook_start(es: Es&, url: Val, html: Val, o: Val) -> Val, bool { return call3(es, hook_fn(es, "start"), v_undef(), url, html, o); }

// Logical byte counts of the main VM arenas. Element widths follow
// es_core's native records. These exclude allocator slack, hash indexes,
// rendering buffers and the process hosting CDP.
fn heap_slots(es: const Es&) -> i64 {
    return es.seed_objs.len * 85 + es.seed_props.len * 13 + es.seed_vals.len * 8 +
        es.seed_envs.len * 12 + es.seed_entries.len * 16 + es.seed_proto_map.count * 16 +
        (es.seed_dirs.len + es.seed_chunks.len) * 4 +
        (es.seed_refs.len + es.seed_pins.len + es.script_literals.len + es.sel_names.len) * 8 +
        objs_len(es) * 85 + props_len(es) * 17 + accessors_len(es) * 8 +
        (els_len(es) + env_vals_len(es) + es.consts.len) * 8 + envs_len(es) * 12 +
        es.maptabs.len * 12 + mapents_len(es) * 29 + strs_len(es) * 30 +
        es.units.len * 2 + es.bytes.len + es.src.len + es.code.len * 2 + (es.wide_code.len + es.wide_base.len + es.script_refs.len) * 4;
}
fn heap_used(es: const Es&) -> i64 {
    var free: i64 = 0;
    var o = es.gc_free;
    while o >= 0 { free += 1; o = es.objs[o].a; }
    return heap_slots(es) - free * 85 - es.gc_text_free.len * 30;
}
fn heap_report(es: Es&, id: i64, details: bool, reset: bool) {
    let used = heap_used(es);
    let total = heap_slots(es);
    es.heap_peak = max(es.heap_peak, total);
    let peak = es.heap_peak;
    if reset { es.heap_peak = total; }
    let text = es.units.len * 2;
    let buffers = es.bytes.len;
    if details {
        var count: i64 = 0;
        for node in es.nodes { if node.kind != 0 { count += 1; } }
        var active: i64 = 0;
        for image in es.cssi { if image.how != 4 { active += 1; } }
        reply_open(es, id);
        out(es, "{\"domNodes\":"); out_int(es, count);
        out(es, ",\"realmSlots\":"); out_int(es, es.realms.len);
        out(es, ",\"liveRealms\":"); out_int(es, es.realms.len - es.free_realms.len);
        out(es, ",\"collections\":"); out_int(es, es.collections);
        out(es, ",\"textBytes\":"); out_int(es, text);
        out(es, ",\"bufferBytes\":"); out_int(es, buffers);
        out(es, ",\"imageBytes\":"); out_int(es, es.ipix.len);
        out(es, ",\"imageSlots\":"); out_int(es, es.imgs.len);
        out(es, ",\"activeImages\":"); out_int(es, es.img_order.len);
        out(es, ",\"inlineStyles\":"); out_int(es, es.inline_count);
        out(es, ",\"declarations\":"); out_int(es, es.decls.len);
        out(es, ",\"cssImageSlots\":"); out_int(es, es.cssi.len);
        out(es, ",\"activeCSSImages\":"); out_int(es, active);
        out(es, ",\"usedSize\":"); out_int(es, used);
        out(es, ",\"totalSize\":"); out_int(es, total);
        out(es, ",\"peakSize\":"); out_int(es, peak);
        out(es, ",\"initialSize\":"); out_int(es, es.heap_initial);
        var wasm_bytes: i64 = 0;
        for m in es.w_mems { wasm_bytes += m.len; }
        out(es, ",\"wasmBytes\":"); out_int(es, wasm_bytes);
        out(es, ",\"regexProgBytes\":"); out_int(es, es.re_progs.len * 4 + es.re_code.len * 8);
        out(es, ",\"glyphCacheBytes\":"); out_int(es, es.gcov.len);
        out(es, ",\"rasterCacheBytes\":"); out_int(es, es.raster_rgba.len + es.raster_tags.len + es.raster_patches.len);
        out(es, ",\"handleSlots\":"); out_int(es, es.handles.len);
        out(es, ",\"scriptBytes\":"); out_int(es, es.code.len * 2 + es.src.len);
        out(es, ",\"cssSlotCount\":"); out_int(es, es.css_slot.count);
    } else {
        reply_open(es, id);
        out(es, "{\"usedSize\":"); out_int(es, used);
        out(es, ",\"totalSize\":"); out_int(es, total);
        out(es, ",\"embedderHeapUsedSize\":0,\"backingStorageSize\":"); out_int(es, buffers);
    }
    out(es, "}"); reply_close(es);
}

// parse_line builds an acyclic tree of plain JSON objects and dense arrays.
// Adopt it before handing it to a child. This covers nested arguments,
// responses and the bootstrap options held by document callbacks.
recursive fn adopt_command(es: Es&, o: i64, r: i64) {
    if es.objs[o].cls == OC_ARRAY {
        es.objs[o].proto = intrinsic_in(es, r, P_ARRAY) as i32;
        let start = es.objs[o].el_start;
        for i in es.objs[o].el_len {
            let v = es.els[start + i];
            if pv_k(v) == VK_OBJ { adopt_command(es, pv_r(v), r); }
        }
        return;
    }
    es.objs[o].proto = intrinsic_in(es, r, P_OBJECT) as i32;
    var p = es.objs[o].first;
    while p >= 0 {
        let v = es.props[p].v;
        if pv_k(v) == VK_OBJ { adopt_command(es, pv_r(v), r); }
        p = es.props[p].next;
    }
}

recursive fn handle(es: Es&, line: const u8[:]) -> bool {
    // The destination is inside the command. Do not assign new records
    // the prototypes of whichever document happened to run last.
    es.realm = 0;
    es.world = 0;
    let msg = parse_line(es, line);
    let t = param_str(es, msg, "t");
    if t < 0 { return false; }
    // the document it is for
    let slot = param_num(es, msg, "place", 0.0) as! i64;
    let realm = slot_realm(es, slot);
    if realm < 0 || es.realms[realm].retired {
        // A script can remove the frame before its host has sent the
        // initial document. Account for that command in the commit queue.
        if str_eq_ascii(es, t, "enter") { out(es, "{\"committed\":false}\n"); }
        return false;
    }
    es.realm = realm;
    es.realms[realm].calm = -1;
    es.world = world_make(es.realm, 0);
    if realm != 0 && !str_eq_ascii(es, t, "enter") { adopt_command(es, msg.r, realm); }
    let cdp = str_eq_ascii(es, t, "cdp");
    let m = if cdp { param_str(es, msg, "method") } else { -1 };
    if !es.realms[es.realm].gone {
        show_realm(es, es.realm);
        if m >= 0 && str_eq_ascii(es, m, "Page.captureScreenshot") &&
           arm_cast(es, param_num(es, msg, "id", 0.0) as! i64, param(es, msg, "params")) { return false; }
        hook0(es, "wake");
    } else if !str_eq_ascii(es, t, "enter") { return false; }
    if cdp {
        let id = param_num(es, msg, "id", 0.0) as! i64;
        if m < 0 { return false; }
        if str_eq_ascii(es, m, "Runtime.getHeapUsage") { heap_report(es, id, false, false); return false; }
        if str_eq_ascii(es, m, "Kitesurf.getMemoryStats") {
            heap_report(es, id, true, param_true(es, param(es, msg, "params"), "resetPeak"));
            return false;
        }
        let stats = str_eq_ascii(es, m, "Kitesurf.boaForceCollect");
        if stats || str_eq_ascii(es, m, "HeapProfiler.collectGarbage") {
            // Nothing from the parsed message may be read past this point.
            let before = heap_used(es);
            es.gc_finish = true;   // text too, however little there is
            if !gc_collect(es) { reply_error(es, id, "Cannot collect while running script"); return false; }
            if !stats { reply_empty(es, id); return false; }
            let after = heap_used(es);
            reply_open(es, id);
            out(es, "{\"beforeBytes\":"); out_int(es, before);
            out(es, ",\"afterBytes\":"); out_int(es, after);
            out(es, "}"); reply_close(es);
            return false;
        }
        cdp_call(es, id, m, param(es, msg, "params"));
    } else if str_eq_ascii(es, t, "fetched") {
        let burst = param_true(es, msg, "burst");
        hook2(es, "fetched", param(es, msg, "id"), param(es, msg, "r"));
        return burst;
    } else if str_eq_ascii(es, t, "commit") {
        commit(es, msg, false);
    } else if str_eq_ascii(es, t, "enter") {
        enter(es, msg);
    } else if str_eq_ascii(es, t, "leave") {
        // A popup can keep this process alive after the opener navigates.
        // Retire the opener's DOM too, so messages use its new window.
        if es.realm == 0 && !es.realms[0].gone { hook0(es, "leave"); }
        realm_end(es, es.realm);
    }
    return false;
}

// A build-time run records one bit per allocation during web.js setup.
// Only the order of the free slots changes. Real reachability always comes
// from this run's collection, even with an older or incomplete profile.
fn boot_order(es: Es&, first: i64, data: const u8[:]) {
    if data.len == 0 || data.len > 16384 { return; }
    var lo = first;
    var hi = first + data.len * 8;
    es.objs.resize(hi, Obj { cls: -1 });
    var prev: i64 = -1;
    for i in data.len * 8 {
        var slot = lo;
        if ((data[i >> 3] as i64) & (1 << (i & 7))) != 0 { lo += 1; }
        else { hi -= 1; slot = hi; }
        if prev < 0 { es.gc_free = slot; } else { es.objs[prev].a = slot; }
        prev = slot;
    }
}
fn boot_record(es: const Es&, first: i64) {
    var data: u8[>..] = [];
    data.resize((es.objs.len - first + 7) / 8, 0);
    for id in first..es.objs.len {
        if es.objs[id].cls < 0 { continue; }
        let i = id - first;
        data[i >> 3] = ((data[i >> 3] as i64) | (1 << (i & 7))) as! u8;
    }
    write_stdout(data[..]);
}
// One document, made before the line that says what is in it is read: what
// comes up to there is shared by every engine that comes of this process.
fn main() {
    var line: u8[>..] = [];
    sum_wide = HAS_VECTORS;
    var es = Es {};
    es_init(es);
    dom_init(es);
    es.doc_realm.insert(es.doc, 0);
    es.realms[0].doc = es.doc;
    web_init(es);
    let roots = es.objs.len;
    let base = prelude_base(es);
    let start = es.src.len;
    let files = es.srcs.len;
    var path: u8[>..] = [];
    var re_buf = false;
    var record = false;
    var record_prelude = false;
    var record_pages = false;
    if arg_count() == 3 {
        arg(1, path);
        re_buf = path[..] == "--regexp-buffer-boundaries";
        record = path[..] == "--record-startup";
        record_prelude = path[..] == "--record-prelude";
        record_pages = path[..] == "--record-pages";
        path.clear();
    }
    re_buffer_boundaries = re_buf;
    arg(arg_count() - 1, path);
    var web_bytes: u8[>..] = [];
    let dir = path.len;
    path.append("/web.js");
    let found = read_asset(path[..], web_bytes);
    path.resize(dir);
    var used_snapshot = false;
    if !record && !record_prelude && use_snapshot(path[..], web_bytes[..], found, "/web.seal") {
        // Loading writes arena state in place. Never compile on a partial VM.
        if !prelude_load(es, base) {
            write_stderr("cannot restore embedded web prelude\n");
            return;
        }
        used_snapshot = true;
    } else {
        if !found { write_stderr("cannot read web.js\n"); return; }
        if !record {
            path.append("/web.slots");
            var data: u8[>..] = [];
            if read_file(path[..], data) { boot_order(es, roots, data[..]); }
            path.resize(dir);
        }
        es.src.append("(() => {\n");
        es.src.append(web_bytes[..]);
        es.src.append("\n})();\n");
        es.ktmp.clear();
        es.prelude = compile_source(es, start, es.src.len, false);
        es.quiet_tmpls = es.tmpls.len;
        if es.prelude >= 0 {
            // Built-ins have native toString results and no script positions.
            // Keep their bytecode for new realms. Only user scripts need the
            // source text and its matching entry in the source position table.
            es.src.resize(start);
            es.srcs.resize(files);
            let f = make_closure(es, es.prelude, -1);
            let v, ok = call0(es, v_obj(f), v_obj(es.global));
            if !ok {
                if record_prelude || record { write_stderr("cannot initialize web.js\n"); return; }
                let e = es.exc; page_error(es, e); out_flush(es);
            }
        } else {
            if record_prelude || record { write_stderr("cannot compile web.js\n"); return; }
            let e = es.exc; page_error(es, e); out_flush(es);
        }
        world_init(es, 0, 1);
        gc_init(es, roots);
        if record { boot_record(es, roots); return; }
        if record_prelude {
            var sec0: u8[>..] = [];
            var sec1: u8[>..] = [];
            var sec2: u8[>..] = [];
            var sec3: u8[>..] = [];
            if es.prelude < 0 || !encode_program_sections(es, base, es.prelude, sec0, sec1, sec2) ||
               !prelude_encode_heap(es, base, sec3) {
                write_stderr("cannot record prelude\n");
                return;
            }
            let prev_units = es.units.len;
            let prev_strs = es.strs.len;
            let prev_syms = es.syms.len;
            let seed_slot = place_new(es, true);
            let _seed_r = realm_new(es, seed_slot);
            if !prelude_append_seed(es, prev_units, prev_strs, prev_syms, sec3) ||
               !write_program(false, web_bytes[..], sec0[..], sec1[..], sec2[..], sec3[..]) {
                write_stderr("cannot record prelude seed\n");
            }
            return;
        }
    }
    web_bytes.clear();
    // CSSOM, media and @supports can run before the first layout. Share
    // the property tables and UA sheet with each fork of this engine.
    if es.ua_sheet < 0 { css_init(es); }
    // Pre-load common built-in Liberation faces (Sans/Serif Regular & Bold,
    // Mono Regular) and pre-rasterize 14px/16px Sans Regular & Bold ASCII
    // glyph masks before freezing ks_ro_pages so every forked page shares
    // fonts and glyph coverage zero-copy with 0 KiB private dirty RAM.
    const for <F> in [0, 1, 4, 5, 8] {
        face_load(es, F);
        let _ok = ascii_prepare(es, F);
    }
    while (es.fdata.len & 4095) != 0 { es.fdata.push(0); }
    const for <F> in [0, 1] {
        const for <SZ> in [13.0, 14.0, 16.0] {
            for ch in 33..127 {
                let g = face_lookup(es, F, ch);
                if g > 0 {
                    for sub in 4 { let _gi = glyph_image(es, F, g, SZ, sub); }
                }
            }
        }
    }
    es.segs.clear();
    es.acc.clear();
    while (es.gcov.len & 4095) != 0 { es.gcov.push(0); }
    while ((es.gimgs.len * 40) & 4095) != 0 { es.gimgs.push(GImg { at: 0, w: 0, h: 0, left: 0, top: 0 }); }
    // Preserve clean namespace copies for lazy child isolated worlds before any page script runs.
    let jp = own_prop(es, es.global, atom(es, "JSON"));
    if jp >= 0 && pv_k(es.props[jp].v) == VK_OBJ {
        es.clean_json = plain_obj(es);
        copy_props(es, pv_r(es.props[jp].v), es.clean_json);
    }
    let mp = own_prop(es, es.global, atom(es, "Math"));
    if mp >= 0 && pv_k(es.props[mp].v) == VK_OBJ {
        es.clean_math = plain_obj(es);
        copy_props(es, pv_r(es.props[mp].v), es.clean_math);
    }
    let rp = own_prop(es, es.global, atom(es, "Reflect"));
    if rp >= 0 && pv_k(es.props[rp].v) == VK_OBJ {
        es.clean_reflect = plain_obj(es);
        copy_props(es, pv_r(es.props[rp].v), es.clean_reflect);
    }
    if !es.gc_host {
        init_lex_atoms(es);
        es.gc_base_objs = es.objs.len;
        es.gc_base_props = es.props.len;
        es.gc_base_accessors = max(1, es.accessors.len);
        es.gc_base_els = es.els.len;
        es.gc_base_envs = es.envs.len;
        es.gc_base_env_vals = es.env_vals.len;
        es.gc_base_maptabs = es.maptabs.len;
        es.gc_base_mapents = es.mapents.len;
        es.map_rehashed = false;
    }
    es.heap_initial = heap_slots(es);
    if !record_pages && !record_prelude && !record {
        jit_precompile_prelude(es);
    }
    // Drop the parser and compiler scratch pages before forking. Their
    // high-water marks would otherwise be inherited by every new page.
    let _trimmed = trim_memory();
    if record_pages {
        if used_snapshot { ks_prelude_release(-2, 0); }
        return;
    }
    if used_snapshot { ks_prelude_release(-1, 0); }
    else { ks_prelude_release(-3, 0); }
    if !read_line(line) { return; }
    es.start_ticks = ks_clock_ticks();
    es.random_state = random_seed() | 1;
    es.hosted = true;
    var batch: i64 = 0;
    loop {
        clock_tick(es);
        let armed = es.cast_params >= 0;
        let queued = handle(es, line[..]);
        if queued && batch < 7 {
            // Complete each task's microtasks separately. A zero-delay
            // tick lets the host end a short burst without another reply.
            run_microtasks(es);
            report_rejections(es);
            batch += 1;
            out(es, "{\"idle\":0}\n");
            out_flush(es);
        } else {
            batch = 0;
            // Arming a capture ran no page code. Let the regular timer
            // tick advance the timeline and settle its callbacks.
            if armed || es.cast_params < 0 {
                settle(es);
                if armed { present_cast(es); }
            }
            // Deliver completed CDP replies before idle GC so clients do not stall behind compaction.
            if es.out.len > 0 { out_flush(es); }
        }
        es.heap_peak = max(es.heap_peak, heap_slots(es));
        gc_idle(es);
        for id in es.collected_awaits { reply_error(es, id, "Promise was collected"); }
        es.collected_awaits.clear();
        if batch == 0 { report_idle(es); }
        if es.gl_release.len > 0 { graphics_release(es); }
        if !next_line(es, line) { return; }
    }
}
