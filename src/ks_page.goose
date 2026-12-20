// The page side of the engine: output lines, prelude hooks, remote objects
// and the CDP domains that act on a document.
import ks_web;
import es_gc;
import ks_canvas;
import ks_svg;
import ks_layout;
import ks_paint;
import ks_pdf;
import es_lib;
import es_lib2;
import es_lib3;
import es_regex;
import es_run;
import os;

// ------------------------------------------------------------------ output
// Output is JSON lines collected in es.out and flushed after each step.
fn out(es: Es&, s: const u8[:]) { es.out.append(s); }
fn out_unit(es: Es&, c: i64) {
    if c == '"' { es.out.append("\\\""); }
    else if c == '\\' { es.out.append("\\\\"); }
    else if c == 10 { es.out.append("\\n"); }
    else if c == 13 { es.out.append("\\r"); }
    else if c == 9 { es.out.append("\\t"); }
    else if c < 32 { es.out.append("\\u00"); out_hex(es, c >> 4); out_hex(es, c & 15); }
    else { push_utf8_cp(es.out, c); }
}
fn out_hex(es: Es&, d: i64) { if d < 10 { es.out.push((48 + d) as! u8); } else { es.out.push((87 + d) as! u8); } }
// String value as a JSON string literal.
fn out_q(es: Es&, s: i64) {
    es.out.push('"');
    if s >= 0 {
        let st = es.strs[s];
        var i: i64 = 0;
        while i < st.len {
            let c = es.units[st.start + i] as i64;
            if c >= 0xD800 && c < 0xE000 {
                if c < 0xDC00 && i + 1 < st.len {
                    let d = es.units[st.start + i + 1] as i64;
                    if d >= 0xDC00 && d < 0xE000 { push_utf8_cp(es.out, ((c - 0xD800) << 10) + (d - 0xDC00) + 0x10000); i += 2; continue; }
                }
                es.out.append("\\u");
                out_hex(es, c >> 12); out_hex(es, (c >> 8) & 15); out_hex(es, (c >> 4) & 15); out_hex(es, c & 15);
            } else { out_unit(es, c); }
            i += 1;
        }
    }
    es.out.push('"');
}
// String value as raw text (already JSON).
fn out_raw(es: Es&, s: i64) {
    let st = es.strs[s];
    units_to_utf8(es.out, es.units[st.start..st.start + st.len]);
}
fn out_bytes_q(es: Es&, b: const u8[:]) { let s = str_new(es, b); out_q(es, s); }
fn out_int(es: Es&, n: i64) { out_num(es, n as f64); }
fn out_num(es: Es&, n: f64) {
    if !num_is_finite(n) { out(es, "0"); return; }
    // Protocol counters and coordinates never need JS string identities.
    if n > -9007199254740992.0 && n < 9007199254740992.0 && n == floor(n) {
        format(es.out, n as! i64);
        return;
    }
    let start = es.units.len;
    var scratch: u8[>..] = [];
    num_to_units(es.units, n, scratch);
    units_to_utf8(es.out, es.units[start..]);
    es.units.resize(start);
}
fn out_bool(es: Es&, b: bool) { if b { out(es, "true"); } else { out(es, "false"); } }
fn out_flush(es: Es&) {
    if es.out.len > 0 { write_stdout(es.out[..]); es.out.clear(); }
    flush_stdout();
}
fn event_open(es: Es&, name: const u8[:]) { line_open(es); out(es, "{\"event\":\""); out(es, name); out(es, "\",\"params\":"); }
// The next line of output is about the realm that is running; the host takes
// lines to be about the same one until it hears otherwise.
fn line_open(es: Es&) {
    let slot = es.realms[realm_now(es)].slot;
    if slot == es.out_slot { return; }
    es.out_slot = slot;
    out(es, "{\"realm\":"); out_int(es, slot); out(es, "}\n");
}
fn event_close(es: Es&) { out(es, "}\n"); }

// The prelude asks the host for something (fetch, navigate, cookie...).
fn host_post(es: Es&, kind: i64, json: i64) {
    line_open(es);
    out(es, "{\"post\":");
    out_q(es, kind);
    out(es, ",\"data\":");
    out_raw(es, json);
    out(es, "}\n");
}

// ----------------------------------------------------------------- prelude
fn hook_fn(es: Es&, name: const u8[:]) -> Val { return hook_at(es, es.realm, name); }
fn hook_at(es: Es&, r: i64, name: const u8[:]) -> Val {
    let o = es.realms[r].hooks;
    if o < 0 { return v_undef(); }
    let p = own_prop(es, o, atom(es, name));
    if p < 0 { return v_undef(); }
    return val_unpack(es.props[p].v);
}
recursive fn hook0(es: Es&, name: const u8[:]) -> Val, bool { return hook_call(es, hook_fn(es, name), v_undef(), v_undef()); }
recursive fn hook1(es: Es&, name: const u8[:], a: Val) -> Val, bool { return hook_call(es, hook_fn(es, name), a, v_undef()); }
recursive fn hook2(es: Es&, name: const u8[:], a: Val, b: Val) -> Val, bool { return hook_call(es, hook_fn(es, name), a, b); }
// Call a prelude hook; failures are reported as page errors.
recursive fn hook_call(es: Es&, f: Val, a: Val, b: Val) -> Val, bool {
    if !is_callable(es, f) { return v_undef(), true; }
    let r, ok = call2(es, f, v_undef(), a, b);
    // Callers consume the return value before leaving the command.
    if !ok { let e = es.exc; page_error(es, e); return v_undef(), false; }
    return r, true;
}
// An exception nothing caught: window.onerror first, then Runtime.exceptionThrown.
recursive fn host_report(es: Es&, e: Val) {
    let f = hook_fn(es, "report");
    if is_callable(es, f) { call1(es, f, v_undef(), e); } else { page_error(es, e); }
}
recursive fn page_error(es: Es&, e: Val) {
    event_open(es, "Runtime.exceptionThrown");
    out(es, "{\"timestamp\":");
    out_num(es, host_now_ms(es));
    out(es, ",\"exceptionDetails\":");
    out_exception(es, e, A_EMPTY);
    out(es, "}");
    event_close(es);
}

fn symbol_text(es: Es&, sym: i64) -> i64 {
    let start = es.units.len;
    push_ascii(es.units, "Symbol(");
    let desc = es.syms[sym].desc;
    if desc >= 0 { units_add(es, desc); }
    es.units.push(41);
    return str_from_tail(es, start);
}
// CDP retains the format string. Only convert symbols for %s and numeric
// placeholders, leaving object previews and unformatted arguments intact.
fn console_format_code(es: const Es&, fmt: Str, pos: i64&) -> i64 {
    while pos + 1 < fmt.len {
        let c = es.units[fmt.start + pos];
        pos += 1;
        if c != '%' { continue; }
        let code = es.units[fmt.start + pos] as i64;
        if code == '%' { pos += 1; continue; }
        if code == 's' || code == 'd' || code == 'i' || code == 'f' || code == 'o' || code == 'O' || code == 'c' {
            pos += 1;
            return code;
        }
    }
    return 0;
}
// Console calls become Runtime.consoleAPICalled with live arguments.
recursive fn console_call(es: Es&, id: i64, ab: i64, argc: i64) {
    if id == 1202 && argc > 0 && truthy(es, es.stack[ab]) { return; }
    var kind: const u8[:] = "log";
    if id == 1201 { kind = "warning"; }
    else if id == 1202 { kind = "assert"; }
    else if id == 1204 { kind = "error"; }
    else if id == 1205 { kind = "info"; }
    else if id == 1206 { kind = "debug"; }
    else if id == 1207 { kind = "trace"; }
    else if id == 1208 { kind = "dir"; }
    else if id == 1209 { kind = "table"; }
    else if id == 1210 { kind = "clear"; }
    else if id == 1211 { kind = "count"; }
    else if id == 1212 { kind = "startGroup"; }
    else if id == 1213 { kind = "startGroupCollapsed"; }
    else if id == 1214 { kind = "endGroup"; }
    else if id == 1215 { kind = "timeEnd"; }
    else if id == 1216 { kind = "dirxml"; }
    let held = es.world;
    if world_realm(es.world) != realm_now(es) { es.world = world_make(realm_now(es), 0); }
    event_open(es, "Runtime.consoleAPICalled");
    out(es, "{\"type\":\""); out(es, kind); out(es, "\",\"args\":[");
    var first: i64 = 0;
    if id == 1202 { first = 1; }
    let group = atom(es, "console");
    // what's said with nothing says what it is
    if argc <= first {
        var what: const u8[:] = "";
        if id == 1202 { what = "console.assert"; }
        else if id == 1207 { what = "console.trace"; }
        else if id == 1210 { what = "console.clear"; }
        else if id == 1212 { what = "console.group"; }
        else if id == 1213 { what = "console.groupCollapsed"; }
        else if id == 1214 { what = "console.groupEnd"; }
        if what.len > 0 { let w = atom(es, what); out_remote_preview(es, v_str(w), group); }
    }
    var fmt = Str { start: 0, len: 0 };
    if argc > first + 1 && es.stack[ab + first].k == VK_STR && id != 1208 && id != 1209 && id != 1216 {
        fmt = es.strs[es.stack[ab + first].r];
    }
    var cursor: i64 = 0;
    for i in first..argc {
        var value = es.stack[ab + i];
        if i > first {
            out(es, ",");
            let spec = console_format_code(es, fmt, cursor);
            if value.k == VK_SYM {
                if spec == 's' { value = v_str(symbol_text(es, value.r)); }
                else if spec == 'd' || spec == 'i' || spec == 'f' { value = v_num(0.0 / 0.0); }
            }
        }
        out_remote_preview(es, value, group);
    }
    out(es, "],\"executionContextId\":"); out_int(es, realm_ctx(es));
    out(es, ",\"timestamp\":"); out_num(es, host_now_ms(es));
    out(es, ",\"stackTrace\":{\"callFrames\":[");
    es.ubuf.clear();
    push_stack(es, es.ubuf, es.fp - 1);
    let t = str_new_units(es, es.ubuf[..]);
    out_frames(es, es.strs[t]);
    out(es, "]");
    if id == 1201 || id == 1202 || id == 1204 || id == 1207 { out_async_parents(es); }
    out(es, "}}");
    event_close(es);
    es.world = held;
}

// Raw monotonic ticks are tenths of a millisecond. Do not advance
// document time to measure a callback, even when it throws.
fn host_timer_start(es: const Es&) -> i64 {
    let r = es.realm;
    if es.realms[r].timer_limit < 0.0 && es.realms[r].task_limit < 0.0 { return -1; }
    return page_ticks(es);
}
fn host_timer_done(es: Es&, start: i64, repeat: bool) {
    let elapsed = ((page_ticks(es) - start) as f64) / 10.0;
    let r = es.realm;
    if repeat { violation(es, "recurringHandler", "setInterval", es.realms[r].timer_limit, elapsed); }
    else { violation(es, "recurringHandler", "setTimeout", es.realms[r].timer_limit, elapsed); }
    violation(es, "longTask", "", es.realms[r].task_limit, elapsed);
}
fn violation(es: Es&, name: const u8[:], label: const u8[:], limit: f64, elapsed: f64) {
    if limit < 0.0 || elapsed < limit { return; }
    line_open(es);
    out(es, "{\"post\":\"violation\",\"data\":{\"name\":\""); out(es, name);
    out(es, "\",\"label\":\""); out(es, label);
    out(es, "\",\"duration\":"); out_num(es, elapsed); out(es, "}}\n");
}

recursive fn native_page(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64) -> Val, bool {
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    let a2 = arg(es, ab, argc, 2);
    match id {
        1608 => {
            if a0.k == VK_NUM { es.realms[realm_now(es)].debug_mask = (a0.n as! i32) & 15; }
            return v_undef(), true;
        },
        1607 => {
            let r = realm_now(es);
            let depth = if a0.k == VK_NUM { max(0.0, min(a0.n, 32.0)) as i32 } else { 0 };
            es.realms[r].async_depth = depth;
            if depth == 0 {
                for i in es.async_traces.len {
                    if es.async_traces[i].realm == r { es.async_traces[i].text = -1; }
                }
            }
            return v_undef(), true;
        },
        1606 => {
            let r = realm_now(es);
            es.realms[r].task_limit = param_num(es, a0, "longTask", -1.0);
            es.realms[r].layout_limit = param_num(es, a0, "longLayout", -1.0);
            es.realms[r].timer_limit = param_num(es, a0, "recurringHandler", -1.0);
            return v_undef(), true;
        },
        1490 => { page_error(es, a0); return v_undef(), true; },
        1491 => { return page_dialog(es, web_str(es, a0), web_str(es, a1), web_str(es, a2)); },
        1492 => {
            event_open(es, "Page.fileChooserOpened");
            out(es, "{\"mode\":");
            if truthy(es, a1) { out(es, "\"selectMultiple\""); } else { out(es, "\"selectSingle\""); }
            out(es, ",\"backendNodeId\":"); out_int(es, backend_id(es, node_of(es, a0))); out(es, "}");
            event_close(es);
            return v_undef(), true;
        },
        1493 => {
            line_open(es);
            out(es, "{\"lifecycle\":"); out_q(es, web_str(es, a0));
            // Same-origin frames can replace a document in the same slot
            // while its previous load notification is still in the pipe.
            let r = realm_now(es);
            if es.realms[r].slot != 0 { out(es, ",\"ctx\":"); out_int(es, es.realms[r].ctx); }
            out(es, "}\n");
            return v_undef(), true;
        },
        1494 => {
            line_open(es); out(es, "{\"sameDocument\":"); out_q(es, web_str(es, a0));
            out(es, ",\"how\":"); out_int(es, a1.n as! i64);
            // Equal URLs can occupy different session history entries.
            if a2.k == VK_NUM { out(es, ",\"delta\":"); out_int(es, a2.n as! i64); }
            let position = arg(es, ab, argc, 3);
            if position.k == VK_NUM { out(es, ",\"position\":"); out_int(es, position.n as! i64); }
            out(es, "}\n");
            return v_undef(), true;
        },
        1495 => {
            let ad = web_str(es, a0);
            let at = node_of(es, a1);
            if at >= 0 && at != es.doc { es.shadow_sheets.insert(at, ad); } else { es.adopted = ad; }
            touch_shown(es);
            return v_undef(), true;
        },
        1496 => {
            let n = node_of(es, a0);
            // natural(node, width, height) or natural(node, svgRoot,
            // cssWidth, cssHeight, cssFontSize). A standalone SVG can
            // also report its intrinsic geometry to its embedding object.
            if n < 0 && a1.k != VK_OBJ { return v_undef(), true; }
            // natural(node, null, failed) distinguishes fallback text
            // from an image that is still waiting for its dimensions.
            if a1.k == VK_NULL {
                if truthy(es, a2) { es.img_size.insert(n, ImageSize { w: 0.0, h: 0.0, failed: true }); }
                else { es.img_size.remove(n); }
                let _light = touch_node(es, n);
                return v_undef(), true;
            }
            var size = ImageSize { w: a1.n, h: a2.n };
            if a1.k == VK_OBJ {
                let root = node_of(es, a1);
                if root < 0 { return v_undef(), true; }
                let width = web_str(es, a2);
                let height = web_str(es, arg(es, ab, argc, 3));
                let font = web_str(es, arg(es, ab, argc, 4));
                let frag = if argc >= 6 { web_str(es, arg(es, ab, argc, 5)) } else { -1 };
                let density = if argc >= 7 && arg(es, ab, argc, 6).k == VK_NUM { arg(es, ab, argc, 6).n } else { 1.0 };
                let prev_view = es.svg_view_node;
                es.svg_view_node = if frag >= 0 { svg_view_el(es, root, frag) } else { -1 };
                size = svg_intrinsic_image(es, root, width, height, font, density);
                es.svg_view_node = prev_view;
                if n < 0 {
                    let dims = array_new(es);
                    el_push(es, dims, v_num(size.w)); el_push(es, dims, v_num(size.h));
                    el_push(es, dims, v_num(size.ratio)); el_push(es, dims, v_int(size.flags));
                    return v_obj(dims), true;
                }
            } else if argc == 5 {
                size.ratio = arg(es, ab, argc, 3).n;
                size.flags = arg(es, ab, argc, 4).n as! i64;
            }
            es.img_size.insert(n, size);
            let _light = touch_node(es, n);
            if size.flags < 0 { return v_undef(), true; }
            let arr = array_new(es);
            el_push(es, arr, v_num(floor(size.w + 0.5)));
            el_push(es, arr, v_num(floor(size.h + 0.5)));
            return v_obj(arr), true;
        },
        1497, 1498 => {
            // Settled promise of an awaiting CDP call.
            let w = es.objs[f].b;
            let aw = es.awaits[w];
            es.awaits[w].id = -1;
            es.world = aw.world;
            if id == 1497 { reply_result(es, aw.id, a0, aw.by_value, aw.group, aw.preview); }
            else { reply_exception(es, aw.id, a0, aw.group); }
            return v_undef(), true;
        },
        1601, 1602 => {
            // Private inspector hooks. Children and lazy body getters
            // inherit the inspected handle's world and release group.
            if a0.k != VK_STR { return v_undef(), true; }
            let i = handle_index(es, a0.r);
            if i < 0 || world_realm(es.handle_worlds[i]) != es.realm { return v_undef(), true; }
            if id == 1601 { return es.handles[i], true; }
            let world = es.world;
            es.world = es.handle_worlds[i];
            let start = es.out.len;
            out_remote(es, a1, es.handle_group[i]);
            es.world = world;
            let text = take_output_string(es, start);
            return parse_text(es, text), true;
        },
        1499 => {
            // A binding installed by Runtime.addBinding.
            event_open(es, "Runtime.bindingCalled");
            out(es, "{\"name\":"); out_q(es, es.objs[f].b);
            out(es, ",\"payload\":"); out_q(es, web_str(es, a0));
            out(es, ",\"executionContextId\":"); out_int(es, es.objs[f].c); out(es, "}");
            event_close(es);
            return v_undef(), true;
        },
        _ => { return v_undef(), true; },
    }
}
fn page_natives(es: Es&, o: i64) {
    web_fn(es, o, "report", 1490);
    web_fn(es, o, "dialog", 1491);
    web_fn(es, o, "fileChooser", 1492);
    web_fn(es, o, "lifecycle", 1493);
    web_fn(es, o, "sameDocument", 1494);
    web_fn(es, o, "adopted", 1495);
    web_fn(es, o, "natural", 1496);
    web_fn(es, o, "violationLimits", 1606);
    web_fn(es, o, "asyncDepth", 1607);
    web_fn(es, o, "debugMask", 1608);
    web_fn(es, o, "inspectedValue", 1601);
    web_fn(es, o, "previewRemote", 1602);
}

fn host_script_event(es: Es&, file: i64, world: i64, failed: bool) {
    if file < 0 || file >= es.srcs.len { return; }
    if es.srcs[file].script_id == 0 {
        es.debug_dyn_seq += 1;
        es.srcs[file].script_id = es.debug_dyn_seq;
    }
    let s = es.srcs[file];
    let ctx = es.realms[world_realm(world)].ctx + world_off(world);
    line_open(es);
    if !failed {
        out(es, "{\"post\":\"dynScript\",\"data\":{\"serial\":"); out_int(es, s.script_id);
        out(es, ",\"url\":"); if s.url >= 0 { out_q(es, s.url); } else { out(es, "\"\""); }
        out(es, ",\"line\":"); out_int(es, s.line);
        out(es, ",\"ctx\":"); out_int(es, ctx);
        out(es, ",\"text\":");
        if s.end - s.start <= 1048576 { out_bytes_q(es, es.src[s.start..s.end]); } else { out(es, "\"\""); }
        out(es, "}}\n");
    } else {
        let _k, el, ec = source_place(es, es.thrown_pos);
        var msg: i64 = -1;
        if es.exc.k == VK_OBJ { msg = own_text(es, es.exc.r, A_MESSAGE); }
        out(es, "{\"post\":\"scriptFailed\",\"data\":{\"serial\":"); out_int(es, s.script_id);
        out(es, ",\"url\":"); if s.url >= 0 { out_q(es, s.url); } else { out(es, "\"\""); }
        out(es, ",\"line\":"); out_int(es, s.line);
        out(es, ",\"ctx\":"); out_int(es, ctx);
        out(es, ",\"errorLine\":"); out_int(es, max(0, el - 1));
        out(es, ",\"errorColumn\":"); out_int(es, max(0, ec - 1));
        out(es, ",\"errorMessage\":"); if msg >= 0 { out_q(es, msg); } else { out(es, "\"SyntaxError\""); }
        out(es, ",\"text\":");
        if s.end - s.start <= 1048576 { out_bytes_q(es, es.src[s.start..s.end]); } else { out(es, "\"\""); }
        out(es, "}}\n");
    }
    out_flush(es);
}
fn find_src_by_serial(es: const Es&, serial: i64) -> i64 {
    if serial == 0 { return -1; }
    var i = es.srcs.len;
    while i > 0 {
        i -= 1;
        if es.srcs[i].script_id == serial { return i; }
    }
    return -1;
}
fn find_script_serial(es: const Es&, url: i64, line: i64) -> i64 {
    if url < 0 || es.strs[url].len == 0 { return 0; }
    var i = es.srcs.len;
    var checked: i64 = 0;
    while i > 0 && checked < 256 {
        i -= 1;
        checked += 1;
        let s = es.srcs[i];
        if s.script_id == 0 || s.url < 0 { continue; }
        if s.line <= line && str_eq(es, s.url, url) { return s.script_id; }
    }
    return 0;
}
fn find_bp_pc(es: Es&, serial: i64, line0: i64, col0: i64) -> i64, i64, i64 {
    let k = find_src_by_serial(es, serial);
    if k < 0 { return -1, 0, 0; }
    let s = es.srcs[k];
    var best_pc: i64 = -1;
    var best_l: i64 = 0x7fffffff;
    var best_c: i64 = 0x7fffffff;
    var same_pc: i64 = -1;
    var same_c: i64 = 0x7fffffff;
    for i in es.mark_pc.len {
        let pos = es.mark_pos[i];
        if pos < s.start || pos >= s.end { continue; }
        let _kk, ml, mc = source_place(es, pos);
        let l = ml - 1;
        let c = mc - 1;
        let pc = es.mark_pc[i];
        if l == line0 && c < same_c { same_pc = pc; same_c = c; }
        if l > line0 || (l == line0 && c >= col0) {
            if l < best_l || (l == best_l && c < best_c) {
                best_pc = pc; best_l = l; best_c = c;
            }
        }
    }
    if best_pc >= 0 { return best_pc, best_l, best_c; }
    if same_pc >= 0 { return same_pc, line0, same_c; }
    return -1, 0, 0;
}
fn set_bp_at(es: Es&, pc: i64) {
    if pc < 0 || pc >= es.code.len { return; }
    if !es.debug_bps.contains(pc) {
        es.debug_bps.insert(pc, es.code[pc] as i64);
        es.code[pc] = OP_BREAK as u16;
    }
}
fn remove_bp_at(es: Es&, pc: i64) {
    if es.debug_bps.contains(pc) {
        let orig = dict_or(es.debug_bps, pc, OP_NOP);
        es.debug_bps.remove(pc);
        if pc >= 0 && pc < es.code.len && es.code[pc] == OP_BREAK as u16 { es.code[pc] = orig as u16; }
    }
}
fn out_async_kind(es: Es&, kind: i64) {
    if kind == TRACE_PROMISE { out(es, "Promise.then"); }
    else if kind == TRACE_AWAIT { out(es, "await"); }
    else if kind == TRACE_MICROTASK { out(es, "queueMicrotask"); }
    else if kind == TRACE_NETWORK { out(es, "fetch"); }
    else if kind == TRACE_POSTMESSAGE { out(es, "postMessage"); }
    else if kind == TRACE_TASK { out(es, "Task"); }
    else if kind == 713 { out(es, "setInterval"); }
    else if kind == 719 { out(es, "requestAnimationFrame"); }
    else if kind == 720 { out(es, "setImmediate"); }
    else { out(es, "setTimeout"); }
}
fn out_async_stack(es: Es&) {
    let r = realm_now(es);
    var id = es.async_current;
    var n: i64 = 0;
    while id > 0 && n < es.realms[r].async_depth {
        let t = es.async_traces[((id as i64) - 1) % TRACE_SLOTS];
        if t.id != id || t.text < 0 { break; }
        if n == 0 { out(es, ",\"asyncStackTrace\":{\"description\":\""); }
        else { out(es, ",\"parent\":{\"description\":\""); }
        out_async_kind(es, t.kind);
        out(es, "\",\"callFrames\":[");
        out_frames(es, es.strs[t.text]);
        out(es, "]");
        n += 1;
        id = t.parent;
    }
    for _ in n { out(es, "}"); }
}
fn debug_scope_type_name(kind: i64) -> const u8[:] {
    if kind == 0 { return "local"; }
    if kind == 2 { return "catch"; }
    if kind == 3 { return "with"; }
    if kind == 4 { return "script"; }
    if kind == 5 { return "closure"; }
    return "block";
}
fn debug_has_global_lex(es: const Es&, world: i64) -> bool {
    for lk in es.env_gkeys {
        if (lk >> 40) == world && es.global_lex.contains(lk) { return true; }
    }
    return false;
}
fn debug_register_scope(es: Es&, fi: i64, env: i64, scope_idx: i64, kind: i64, scope_num: i64, world: i64, group: i64) -> i64 {
    let hi = es.handles.len;
    let oid = handle_new(es, v_undef(), group);
    let psi = es.paused_scopes.len;
    es.paused_scopes.push(PausedScope { frame: fi as i32, env: env as i32, scope_idx: scope_idx as i32, kind: kind as i32, scope_num: scope_num as i32, world: world });
    es.paused_scope_handles.insert(hi, psi);
    return oid;
}
recursive fn debug_emit_scopes(es: Es&, fi: i64, pause_group: i64) {
    let f = es.frames[fi];
    let packed = dict_or(es.debug_tmpl_scopes, f.tmpl, -1);
    let rel_pc = f.pc - es.tmpls[f.tmpl].code_start;
    var snum: i64 = 0;
    out(es, ",\"scopeChain\":[");
    if packed >= 0 {
        let s0 = packed >> 20;
        let sn = packed & 0xfffff;
        var best: i64 = -1;
        for si in s0..(s0 + sn) {
            let ds = es.debug_scopes[si];
            if ds.kind == 5 { continue; }
            if si > s0 && ds.parent < 0 && ds.kind == 3 { continue; }
            if ds.pc_start <= rel_pc && rel_pc <= ds.pc_end { best = si; }
        }
        var cur = best;
        var cur_env = f.env;
        while cur >= 0 {
            let ds = es.debug_scopes[cur];
            if ds.kind == 3 {
                if cur_env >= 0 && es.envs[cur_env].len > 0 {
                    let wv = val_unpack(es.env_vals[es.envs[cur_env].start]);
                    if snum > 0 { out(es, ","); }
                    out(es, "{\"type\":\"with\",\"object\":"); out_remote(es, wv, pause_group); out(es, "}");
                    es.paused_scopes.push(PausedScope { frame: fi as i32, env: cur_env as i32, scope_idx: cur as i32, kind: 3, scope_num: snum as i32, world: f.world });
                    snum += 1;
                }
            } else if ds.kind != 4 && cur_env >= 0 && (ds.kind == 0 || ds.bn > 0) {
                let oid = debug_register_scope(es, fi, cur_env, cur, ds.kind, snum, f.world, pause_group);
                if snum > 0 { out(es, ","); }
                out(es, "{\"type\":\""); out(es, debug_scope_type_name(ds.kind));
                out(es, "\",\"object\":{\"type\":\"object\",\"className\":\"Object\",\"description\":\"Object\",\"objectId\":\"");
                out_int(es, oid); out(es, "\"}}");
                snum += 1;
            }
            if ds.materialized && cur_env >= 0 { cur_env = es.envs[cur_env].parent; }
            cur = ds.parent;
        }
        let outer_env = if f.fobj >= 0 { es.objs[f.fobj].b } else { -1 };
        for si in s0..(s0 + sn) {
            let ds = es.debug_scopes[si];
            let is_clo = ds.kind == 5 || (si > s0 && ds.parent < 0 && ds.kind == 3);
            if !is_clo { continue; }
            var ce = outer_env;
            for _h in ds.hops { if ce >= 0 { ce = es.envs[ce].parent; } }
            if ce < 0 { continue; }
            if ds.kind == 3 {
                if es.envs[ce].len > 0 {
                    let wv = val_unpack(es.env_vals[es.envs[ce].start]);
                    if snum > 0 { out(es, ","); }
                    out(es, "{\"type\":\"with\",\"object\":"); out_remote(es, wv, pause_group); out(es, "}");
                    es.paused_scopes.push(PausedScope { frame: fi as i32, env: ce as i32, scope_idx: si as i32, kind: 3, scope_num: snum as i32, world: f.world });
                    snum += 1;
                }
            } else {
                let oid = debug_register_scope(es, fi, ce, si, 5, snum, f.world, pause_group);
                if snum > 0 { out(es, ","); }
                out(es, "{\"type\":\"closure\",\"object\":{\"type\":\"object\",\"className\":\"Object\",\"description\":\"Object\",\"objectId\":\"");
                out_int(es, oid); out(es, "\"}}");
                snum += 1;
            }
        }
    }
    if debug_has_global_lex(es, f.world) {
        let oid = debug_register_scope(es, fi, -1, -1, 4, snum, f.world, pause_group);
        if snum > 0 { out(es, ","); }
        out(es, "{\"type\":\"script\",\"object\":{\"type\":\"object\",\"className\":\"Object\",\"description\":\"Object\",\"objectId\":\"");
        out_int(es, oid); out(es, "\"}}");
        snum += 1;
    }
    if snum > 0 { out(es, ","); }
    out(es, "{\"type\":\"global\",\"object\":");
    out_remote(es, v_obj(realm_this(es, f.world)), pause_group);
    out(es, "}]");
}
// Command lines from stdin, read in blocks. read_line calls fgetc once per
// byte. Every stdin read in the engine goes through here: the C library's
// stdin buffer would hide bytes this buffer has not seen yet.
extern fn ks_stdin_read(dst: u8[:]) -> i64;
var stdin_buf: u8[>..] = [];
var stdin_at: i64 = 0;      // first unread byte in stdin_buf
var stdin_seen: i64 = 0;    // unread bytes already scanned, none a newline
var stdin_done: bool = false;

// Read another block of stdin after the unread bytes.
fn stdin_fill() {
    if stdin_at > 0 {
        var w: i64 = 0;
        for i in stdin_at..stdin_buf.len { stdin_buf[w] = stdin_buf[i]; w += 1; }
        stdin_buf.resize(w);
        stdin_at = 0;
    }
    let old = stdin_buf.len;
    stdin_buf.resize(old + 65536, 0);
    let n = ks_stdin_read(stdin_buf[old..stdin_buf.len]);
    if n <= 0 {
        stdin_buf.resize(old);
        stdin_done = true;
    } else {
        stdin_buf.resize(old + n, 0);
    }
}

// Next line of stdin without its newline, like read_line. A trailing \r
// before a newline is dropped. False only at end of input with nothing left.
fn read_engine_line(line: u8[>..]&) -> bool {
    loop {
        var i = stdin_at + stdin_seen;
        let end = stdin_buf.len;
        while i < end && stdin_buf[i] != '\n' { i += 1; }
        if i < end {
            var stop = i;
            if stop > stdin_at && stdin_buf[stop - 1] == '\r' { stop -= 1; }
            line.append(stdin_buf[stdin_at..stop]);
            stdin_at = i + 1;
            stdin_seen = 0;
            return true;
        }
        stdin_seen = end - stdin_at;
        if stdin_done {
            if stdin_at >= end { return false; }
            line.append(stdin_buf[stdin_at..end]);
            stdin_at = end;
            stdin_seen = 0;
            return true;
        }
        stdin_fill();
    }
}

fn read_pause_line(es: Es&) -> i64 {
    var line: u8[>..] = [];
    if !read_engine_line(line) { return 0; }
    if bytes_start(line[..], "{\"t\":\"dialog\",\"accept\":true") {
        let text = str_new(es, line[..]);
        es.dialog_text = text;
        return 1;
    }
    if bytes_start(line[..], "{\"t\":\"dialog\"") { return 2; }
    if bytes_start(line[..], "{\"t\":\"cdp\",\"paused\":true") {
        let text = str_new(es, line[..]);
        es.dialog_text = text;
        return 4;
    }
    es.inq.append(line[..]);
    es.inq.push('\n');
    return 3;
}
fn queue_dialog_text(es: Es&) {
    if es.dialog_text >= 0 {
        let su = es.strs[es.dialog_text];
        units_to_utf8(es.inq, es.units[su.start..su.start + su.len]);
        es.inq.push('\n');
    }
}
fn is_pause_safe_method(es: const Es&, m: i64) -> bool {
    return str_eq_ascii(es, m, "Runtime.getProperties") ||
        str_eq_ascii(es, m, "Runtime.callFunctionOn") ||
        str_eq_ascii(es, m, "Runtime.releaseObject") ||
        str_eq_ascii(es, m, "Runtime.releaseObjectGroup") ||
        str_eq_ascii(es, m, "Debugger.evaluateOnCallFrame") ||
        str_eq_ascii(es, m, "Debugger.setVariableValue") ||
        str_eq_ascii(es, m, "Debugger.setBreakpoint") ||
        str_eq_ascii(es, m, "Debugger.removeBreakpoint") ||
        str_eq_ascii(es, m, "Debugger.getPossibleBreakpoints") ||
        str_eq_ascii(es, m, "Debugger.pause");
}
fn build_frame_eval_site(es: Es&, fi: i64) -> i64 {
    let f = es.frames[fi];
    let eb_mark = es.eval_binds.len;
    var max_hops: i64 = -1;
    var seen = dictionary<i64, bool> {};
    let packed = dict_or(es.debug_tmpl_scopes, f.tmpl, -1);
    let rel_pc = f.pc - es.tmpls[f.tmpl].code_start;
    if packed >= 0 {
        let s0 = packed >> 20;
        let sn = packed & 0xfffff;
        var best: i64 = -1;
        for si in s0..(s0 + sn) {
            let ds = es.debug_scopes[si];
            if ds.kind == 5 || (si > s0 && ds.parent < 0 && ds.kind == 3) { continue; }
            if ds.pc_start <= rel_pc && rel_pc <= ds.pc_end { best = si; }
        }
        var cur = best;
        var hops: i64 = 0;
        while cur >= 0 {
            let ds = es.debug_scopes[cur];
            for bi in ds.b0..(ds.b0 + ds.bn) {
                let b = es.debug_binds[bi];
                if seen.contains(b.name) { continue; }
                seen.insert(b.name, true);
                es.eval_binds.push(EvalBind { name: b.name, hops: hops as i32, slot: b.slot, kind: b.kind, imported: b.imported });
                if hops > max_hops { max_hops = hops; }
            }
            if ds.materialized {
                if hops > max_hops { max_hops = hops; }
                hops += 1;
            }
            cur = ds.parent;
        }
        let outer_hops = hops;
        for si in s0..(s0 + sn) {
            let ds = es.debug_scopes[si];
            if ds.kind != 5 { continue; }
            let h = outer_hops + ds.hops;
            for bi in ds.b0..(ds.b0 + ds.bn) {
                let b = es.debug_binds[bi];
                if seen.contains(b.name) { continue; }
                seen.insert(b.name, true);
                es.eval_binds.push(EvalBind { name: b.name, hops: h as i32, slot: b.slot, kind: b.kind, imported: b.imported });
                if h > max_hops { max_hops = h; }
            }
        }
    }
    let strict = (es.tmpls[f.tmpl].flags & TF_STRICT) != 0;
    let site_id = es.eval_sites.len;
    es.eval_sites.push(EvalSite { start: eb_mark as i32, count: (es.eval_binds.len - eb_mark) as i32, max_hops: max_hops as i32, strict: strict });
    return site_id;
}
fn out_possible_breakpoints(es: Es&, serial: i64, sl: i64, sc: i64, el: i64, ec: i64) {
    let k = find_src_by_serial(es, serial);
    out(es, "{\"locations\":[");
    if k >= 0 {
        let s = es.srcs[k];
        var seen = dictionary<i64, bool> {};
        var first = true;
        for i in es.mark_pc.len {
            let pos = es.mark_pos[i];
            if pos < s.start || pos >= s.end { continue; }
            let _kk, ml, mc = source_place(es, pos);
            let l = ml - 1;
            let c = mc - 1;
            if l < sl || (l == sl && c < sc) { continue; }
            if l > el || (l == el && c >= ec) { continue; }
            let key = (l << 24) | (c & 0xffffff);
            if seen.contains(key) { continue; }
            seen.insert(key, true);
            if !first { out(es, ","); }
            first = false;
            out(es, "{\"lineNumber\":"); out_int(es, l);
            out(es, ",\"columnNumber\":"); out_int(es, c);
            out(es, ",\"pc\":"); out_int(es, es.mark_pc[i]);
            out(es, "}");
        }
    }
    out(es, "]}");
}
recursive fn cdp_eval_on_frame(es: Es&, id: i64, p: Val) {
    let fi = param_num(es, p, "frameIndex", -1.0) as! i64;
    let src = param_str(es, p, "expression");
    if fi < 0 || fi >= es.fp || src < 0 { reply_error(es, id, "Invalid call frame or expression"); return; }
    let f = es.frames[fi];
    let saved_realm = es.realm;
    let saved_world = es.world;
    let saved_silent = es.debug_silent;
    es.world = f.world;
    es.realm = world_realm(f.world);
    es.debug_silent = true;
    let eb_mark = es.eval_binds.len;
    let es_mark = es.eval_sites.len;
    let site_id = build_frame_eval_site(es, fi);
    var t = compile_direct_eval(es, src, site_id, f.world);
    if t < 0 {
        let su = es.strs[src];
        var k: i64 = 0;
        while k < su.len && is_ws_unit(es.units[su.start + k] as i64) { k += 1; }
        if k < su.len && es.units[su.start + k] as i64 == '{' {
            let u0 = es.units.len;
            es.units.push(40);
            units_add(es, src);
            es.units.push(41);
            let wrapped = str_from_tail(es, u0);
            let t2 = compile_direct_eval(es, wrapped, site_id, f.world);
            if t2 >= 0 { t = t2; }
        }
    }
    var v = v_undef();
    var ok = false;
    if t >= 0 {
        let fn_o = closure_in_world(es, t, f.env, f.world);
        es.objs[fn_o].ctor = false;
        v, ok = call0(es, v_obj(fn_o), f.thisv);
    }
    es.eval_sites.resize(es_mark);
    es.eval_binds.resize(eb_mark);
    let group = group_of(es, p);
    reply_value(es, id, v, ok, param_true(es, p, "returnByValue"), false, group, param_true(es, p, "generatePreview"));
    es.debug_silent = saved_silent;
    es.realm = saved_realm;
    es.world = saved_world;
}
recursive fn cdp_set_var(es: Es&, id: i64, p: Val) {
    let fi = param_num(es, p, "frameIndex", -1.0) as! i64;
    let snum = param_num(es, p, "scopeNumber", -1.0) as! i64;
    let vname = param_str(es, p, "variableName");
    if fi < 0 || fi >= es.fp || snum < 0 || vname < 0 { reply_error(es, id, "Invalid parameters"); return; }
    let val, ok = call_arg(es, param(es, p, "newValue"));
    if !ok { reply_error(es, id, "Invalid newValue"); return; }
    let name = intern(es, vname);
    var found: i64 = -1;
    var max_snum: i64 = -1;
    for i in es.paused_scopes.len {
        let ps = es.paused_scopes[i];
        if ps.frame != fi { continue; }
        if ps.scope_num > max_snum { max_snum = ps.scope_num; }
        if ps.scope_num == snum { found = i; break; }
    }
    if found >= 0 {
        let ps = es.paused_scopes[found];
        if ps.kind == 4 {
            let lk = lex_key(ps.world, name);
            let slot = dict_or(es.global_lex, lk, -1);
            if slot < 0 { reply_error(es, id, "Variable not found"); return; }
            es.env_vals[slot] = val_pack(val);
            reply_empty(es, id);
            return;
        }
        if ps.kind == 3 {
            let wv = val_unpack(es.env_vals[es.envs[ps.env].start]);
            if wv.k == VK_OBJ { let _ok = set_on(es, wv.r, name, val, wv); reply_empty(es, id); return; }
            reply_error(es, id, "Invalid with scope"); return;
        }
        let ds = es.debug_scopes[ps.scope_idx];
        for bi in ds.b0..(ds.b0 + ds.bn) {
            let b = es.debug_binds[bi];
            if b.name != name || b.kind == BK_PSEUDO { continue; }
            if b.kind == BK_CONST || b.kind == BK_IMPORT { reply_error(es, id, "Cannot assign to constant variable"); return; }
            es.env_vals[es.envs[ps.env].start + b.slot] = val_pack(val);
            reply_empty(es, id);
            return;
        }
        reply_error(es, id, "Variable not found");
        return;
    }
    if snum == max_snum + 1 {
        let g = realm_this(es, es.frames[fi].world);
        let _ok = set_on(es, g, name, val, v_obj(g));
        reply_empty(es, id);
        return;
    }
    reply_error(es, id, "Scope not found");
}
recursive fn cdp_debug_call(es: Es&, id: i64, m: i64, p: Val, paused: bool) -> bool {
    if str_eq_ascii(es, m, "Debugger.setBreakpoint") {
        let serial = param_num(es, p, "serial", 0.0) as! i64;
        let line0 = param_num(es, p, "lineNumber", 0.0) as! i64;
        let col0 = param_num(es, p, "columnNumber", 0.0) as! i64;
        let pc, al, ac = find_bp_pc(es, serial, line0, col0);
        if pc < 0 { reply_error(es, id, "Could not resolve breakpoint"); return true; }
        set_bp_at(es, pc);
        reply_open(es, id);
        out(es, "{\"pc\":"); out_int(es, pc);
        out(es, ",\"lineNumber\":"); out_int(es, al);
        out(es, ",\"columnNumber\":"); out_int(es, ac);
        out(es, "}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "Debugger.removeBreakpoint") {
        let pc = param_num(es, p, "pc", -1.0) as! i64;
        remove_bp_at(es, pc);
        reply_empty(es, id);
        return true;
    }
    if str_eq_ascii(es, m, "Debugger.getPossibleBreakpoints") {
        let serial = param_num(es, p, "serial", 0.0) as! i64;
        let sl = param_num(es, p, "startLine", 0.0) as! i64;
        let sc = param_num(es, p, "startColumn", 0.0) as! i64;
        let el = param_num(es, p, "endLine", 1000000000.0) as! i64;
        let ec = param_num(es, p, "endColumn", 1000000000.0) as! i64;
        reply_open(es, id);
        out_possible_breakpoints(es, serial, sl, sc, el, ec);
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "Debugger.pause") {
        if !paused { es.debug_step = 4; }
        reply_empty(es, id);
        return true;
    }
    if str_eq_ascii(es, m, "Debugger.evaluateOnCallFrame") {
        if !paused { reply_error(es, id, "Can only perform operation while paused."); return true; }
        cdp_eval_on_frame(es, id, p);
        return true;
    }
    if str_eq_ascii(es, m, "Debugger.setVariableValue") {
        if !paused { reply_error(es, id, "Can only perform operation while paused."); return true; }
        cdp_set_var(es, id, p);
        return true;
    }
    return false;
}
recursive fn host_pause(es: Es&, exception: bool, rejection_in: bool, handled_override: i64, bp_pc: i64) {
    if es.in_pause_loop || es.fp <= 0 || is_prelude(es, es.frames[es.fp - 1].tmpl) { return; }
    // Runtime evaluations turn a thrown value into exceptionDetails.
    var caught = es.debug_eval;
    var rejection = rejection_in;
    if exception {
        if handled_override >= 0 {
            caught = handled_override != 0;
        } else {
            // An exception leaving an async function becomes a rejection even
            // inside a synchronous caller's try block. A catch within it wins.
            var floor: i64 = 0;
            var i = es.fp;
            var promise: i64 = -1;
            while i > 0 {
                i -= 1;
                let frame = es.frames[i];
                if frame.gen >= 0 && (es.tmpls[frame.tmpl].flags & TF_ASYNC) != 0 {
                    floor = i;
                    promise = es.susp[frame.gen].promise;
                    break;
                }
            }
            if promise < 0 && es.in_jobs && es.job_head > 0 {
                let job = es.jobs[es.job_head - 1];
                if job.kind == JOB_REACTION && job.c.k == VK_OBJ { promise = job.c.r; }
            }
            if promise >= 0 && es.objs[promise].cls == OC_PROMISE {
                rejection = true;
                caught = es.promises[es.objs[promise].a].handled;
            }
            for j in es.hp {
                let h = es.handlers[j];
                if h.frame >= floor && h.is_catch && !is_prelude(es, es.frames[h.frame].tmpl) {
                    caught = true;
                    rejection = false;
                    break;
                }
            }
        }
        let mode = es.realms[world_realm(es.frames[es.fp - 1].world)].debug_mask;
        if (mode & (if caught { 2 } else { 4 })) == 0 { return; }
    }
    let saved_realm = es.realm;
    let saved_world = es.world;
    let saved_silent = es.debug_silent;
    es.in_pause_loop = true;
    es.debug_silent = true;
    es.paused_scopes.clear();
    es.paused_scope_handles.clear();
    let pause_group = atom(es, "debugger-pause");
    let top_fi = es.fp - 1;
    let top_pc = es.frames[top_fi].pc;
    let at_pc = bp_pc >= 0 || bp_pc == -2;
    let top_pos = code_pos(es, es.frames[top_fi].tmpl, if at_pc { top_pc + 1 } else { top_pc });
    let top_file, top_line, top_col = source_place(es, top_pos);
    line_open(es);
    out(es, "{\"dialog\":\"debugger\"");
    if bp_pc >= 0 { out(es, ",\"bpPc\":"); out_int(es, bp_pc); }
    out(es, ",\"frames\":[");
    var fi = es.fp;
    var n: i64 = 0;
    while fi > 0 && n < 64 {
        fi -= 1;
        let f = es.frames[fi];
        if is_prelude(es, f.tmpl) { continue; }
        es.world = f.world;
        es.realm = world_realm(f.world);
        let pos = code_pos(es, f.tmpl, if fi == top_fi && at_pc { f.pc + 1 } else { f.pc });
        let k, line, col = source_place(es, pos);
        if n > 0 { out(es, ","); }
        n += 1;
        out(es, "{\"frameIndex\":"); out_int(es, fi);
        out(es, ",\"functionName\":"); out_q(es, es.tmpls[f.tmpl].name);
        out(es, ",\"this\":"); out_remote(es, f.thisv, pause_group);
        debug_emit_scopes(es, fi, pause_group);
        if k >= 0 {
            // V8 compares blackboxed ranges with the entire function,
            // starting at the parameter list for non-arrow functions.
            let fnc = es.tmpls[f.tmpl];
            var from = max(es.srcs[k].start, fnc.src_start);
            let end = min(es.srcs[k].end, fnc.src_end);
            if from < end && (fnc.flags & TF_ARROW) == 0 &&
               (from != es.srcs[k].start || end != es.srcs[k].end) {
                var j = from;
                while j < end && es.src[j] != '(' && es.src[j] != '{' { j += 1; }
                if j < end && es.src[j] == '(' { from = j; }
            }
            if from < end {
                let _a, sl, sc = source_place(es, from);
                let _b, el, ec = source_place(es, end - 1);
                out(es, ",\"begin\":{\"lineNumber\":"); out_int(es, sl - 1);
                out(es, ",\"columnNumber\":"); out_int(es, sc - 1);
                out(es, "},\"end\":{\"lineNumber\":"); out_int(es, el - 1);
                out(es, ",\"columnNumber\":"); out_int(es, ec); out(es, "}");
            }
            out(es, ",\"serial\":"); out_int(es, es.srcs[k].script_id);
            out(es, ",\"url\":"); out_q(es, es.srcs[k].url);
            out(es, ",\"lineNumber\":"); out_int(es, line - 1);
            out(es, ",\"columnNumber\":"); out_int(es, col - 1);
        }
        out(es, "}");
    }
    out(es, "]");
    es.world = es.frames[top_fi].world;
    es.realm = world_realm(es.world);
    if exception {
        if rejection { out(es, ",\"rejection\":true"); }
        out(es, ",\"exception\":"); out_remote(es, es.exc, pause_group);
        out(es, ",\"uncaught\":"); out_bool(es, !caught);
    }
    out_async_stack(es);
    out(es, "}\n");
    out_flush(es);
    es.debug_step = 0;
    loop {
        let kind = read_pause_line(es);
        if kind == 0 || kind == 2 { break; }
        if kind == 1 {
            let m = parse_text(es, es.dialog_text);
            let cmd = param_str(es, m, "text");
            if cmd >= 0 {
                if str_eq_ascii(es, cmd, "stepInto") {
                    es.debug_step = 1;
                    es.debug_step_fp = es.fp;
                    es.debug_step_file = top_file;
                    es.debug_step_line = top_line;
                    es.debug_step_col = top_col;
                    es.debug_skip_once_pc = if bp_pc >= 0 { bp_pc } else { top_pc };
                } else if str_eq_ascii(es, cmd, "stepOver") {
                    es.debug_step = 2;
                    es.debug_step_fp = es.fp;
                    es.debug_step_file = top_file;
                    es.debug_step_line = top_line;
                    es.debug_step_col = top_col;
                    es.debug_skip_once_pc = if bp_pc >= 0 { bp_pc } else { top_pc };
                } else if str_eq_ascii(es, cmd, "stepOut") {
                    es.debug_step = 3;
                    es.debug_step_fp = es.fp;
                    es.debug_skip_once_pc = if bp_pc >= 0 { bp_pc } else { top_pc };
                } else if str_starts_ascii(es, cmd, "toPc:") {
                    let tail = str_slice(es, cmd, 5, es.strs[cmd].len);
                    let target_pc = str_index(es, tail);
                    if target_pc >= 0 {
                        es.debug_step = 5;
                        es.debug_step_pc = target_pc;
                        es.debug_skip_once_pc = if bp_pc >= 0 { bp_pc } else { top_pc };
                    }
                }
            }
            break;
        }
        if kind == 4 {
            let msg = parse_text(es, es.dialog_text);
            let method = param_str(es, msg, "method");
            if method >= 0 && is_pause_safe_method(es, method) {
                let cid = param_num(es, msg, "id", 0.0) as! i64;
                let cp = param(es, msg, "params");
                if !cdp_debug_call(es, cid, method, cp, true) {
                    if str_eq_ascii(es, method, "Runtime.getProperties") { cdp_get_properties(es, cid, cp); }
                    else if str_eq_ascii(es, method, "Runtime.callFunctionOn") { cdp_call_function(es, cid, cp); }
                    else if str_eq_ascii(es, method, "Runtime.releaseObject") {
                        let hi = handle_index(es, param_str(es, cp, "objectId"));
                        if hi >= 0 { es.handles[hi] = v_undef(); es.handle_group[hi] = -2; es.paused_scope_handles.remove(hi); }
                        reply_empty(es, cid);
                    } else if str_eq_ascii(es, method, "Runtime.releaseObjectGroup") {
                        let g = group_of(es, cp);
                        for hi in es.handles.len { if es.handle_group[hi] == g { es.handles[hi] = v_undef(); es.handle_group[hi] = -2; es.paused_scope_handles.remove(hi); } }
                        reply_empty(es, cid);
                    }
                }
                out_flush(es);
            } else {
                queue_dialog_text(es);
            }
        }
    }
    for hi in es.handles.len {
        if es.handle_group[hi] == pause_group { es.handles[hi] = v_undef(); es.handle_group[hi] = -2; }
    }
    es.paused_scopes.clear();
    es.paused_scope_handles.clear();
    es.in_pause_loop = false;
    es.debug_silent = saved_silent;
    es.realm = saved_realm;
    es.world = saved_world;
}

// alert/confirm/prompt block the page until the host answers; other input
// lines wait in es.inq.
recursive fn page_dialog(es: Es&, kind: i64, msg: i64, def: i64) -> Val, bool {
    line_open(es);
    out(es, "{\"dialog\":"); out_q(es, kind);
    out(es, ",\"message\":"); out_q(es, msg);
    out(es, ",\"defaultPrompt\":"); out_q(es, def);
    out(es, "}\n");
    out_flush(es);
    var answer: Val = v_null();
    loop {
        let line = read_dialog_line(es);
        if line == 0 { break; }
        if line == 1 {
            let m = parse_text(es, es.dialog_text);
            answer = param(es, m, "text");
            break;
        }
        if line == 2 { break; }
    }
    return answer, true;
}
fn take_output_string(es: Es&, start: i64) -> i64 {
    var data: u8[>..] = [];
    data.append(es.out[start..]);
    es.out.resize(start);
    return str_new(es, data[..]);
}
recursive fn parse_line(es: Es&, line: const u8[:]) -> Val {
    es.wire_text.clear();
    utf8_to_units(es.wire_text, line);
    var p = JsonP { s: -1, pos: 0, len: es.wire_text.len };
    let v, ok = json_value(es, p, 0);
    es.wire_text.clear();
    if !ok { return v_undef(); }
    return v;
}
recursive fn parse_text(es: Es&, s: i64) -> Val {
    var p = JsonP { s: s, pos: 0, len: es.strs[s].len };
    let v, ok = json_value(es, p, 0);
    if !ok { return v_undef(); }
    return v;
}
// 0 end of input, 1 accepted (text in es.dialog_text), 2 dismissed, 3 something else.
fn read_dialog_line(es: Es&) -> i64 {
    var line: u8[>..] = [];
    if !read_engine_line(line) { return 0; }
    if bytes_start(line[..], "{\"t\":\"dialog\",\"accept\":true") {
        let text = str_new(es, line[..]);
        es.dialog_text = text;
        return 1;
    }
    if bytes_start(line[..], "{\"t\":\"dialog\"") { return 2; }
    es.inq.append(line[..]);
    es.inq.push('\n');
    return 3;
}
fn bytes_start(b: const u8[:], p: const u8[:]) -> bool {
    if b.len < p.len { return false; }
    for c, i in p { if b[i] != c { return false; } }
    return true;
}

// ----------------------------------------------------------- remote objects
// An objectId is the document's context id and an index into es.handles, so
// ids do not outlive the document. Released handles have group -2.
// The context of the realm that a CDP call is about.
fn realm_ctx(es: const Es&) -> i64 { return es.realms[world_realm(es.world)].ctx; }
fn handle_new(es: Es&, v: Val, group: i64) -> i64 {
    es.handles.push(v);
    es.handle_group.push(group);
    es.handle_worlds.push(es.world);
    return realm_ctx(es) * 16777216 + es.handles.len - 1;
}
// Index of an objectId, or -1 when there is no such object.
fn handle_index(es: const Es&, s: i64) -> i64 {
    if s < 0 { return -1; }
    let st = es.strs[s];
    let n = units_to_num(es.units[st.start..st.start + st.len]);
    if n != n || n < 0.0 || n > 1.0e15 { return -1; }
    let i = (n as! i64) & 16777215;
    if i >= es.handles.len || es.handle_group[i] == -2 { return -1; }
    let r = world_realm(es.handle_worlds[i]);
    if es.realms[r].gone || es.realms[r].ctx != (n as! i64) >> 24 { return -1; }
    return i;
}
// Does the call name a context of another document?
recursive fn stale_context(es: Es&, p: Val, name: const u8[:]) -> bool {
    let ctx = es.realms[es.realm].ctx;
    let c = param_num(es, p, name, ctx as f64);
    return c < (ctx as f64) || c >= ((ctx + 1000) as f64);
}
// Does the number need unserializableValue? 0 no, 1 NaN, 2 Infinity, 3 -Infinity, 4 -0.
fn odd_number(n: f64) -> i64 {
    if n != n { return 1; }
    if n - n != 0.0 { if n > 0.0 { return 2; } return 3; }
    if n == 0.0 && 1.0 / n < 0.0 { return 4; }
    return 0;
}
fn out_type_name(es: Es&, v: Val) {
    if v.k == VK_UNDEF || v.k == VK_HOLE || v.k == VK_TDZ { out(es, "undefined"); }
    else if v.k == VK_BOOL { out(es, "boolean"); }
    else if v.k == VK_NUM { out(es, "number"); }
    else if v.k == VK_STR { out(es, "string"); }
    else if v.k == VK_BIG { out(es, "bigint"); }
    else if v.k == VK_SYM { out(es, "symbol"); }
    else if v.k == VK_OBJ && es.objs[v.r].callable && es.objs[v.r].cls != OC_PROXY { out(es, "function"); }
    else { out(es, "object"); }
}
fn subtype_of(es: const Es&, o: i64) -> const u8[:] {
    let c = es.objs[o].cls;
    if c == OC_ARRAY { return "array"; }
    if c == OC_NODE { return "node"; }
    if c == OC_ERROR { return "error"; }
    if c == OC_REGEXP { return "regexp"; }
    if c == OC_DATE { return "date"; }
    if c == OC_HOST { return "typedarray"; }
    if c == OC_BUFFER { return "arraybuffer"; }
    if c == OC_MAP { return "map"; }
    if c == OC_SET { return "set"; }
    if c == OC_WEAKMAP { return "weakmap"; }
    if c == OC_WEAKSET { return "weakset"; }
    if c == OC_PROMISE { return "promise"; }
    if c == OC_PROXY { return "proxy"; }
    if c == OC_GENERATOR { return "generator"; }
    return "";
}
// Inspector access must not invoke proxy traps or accessor properties.
fn preview_target(es: const Es&, o: i64) -> i64 {
    var p = o;
    while es.objs[p].cls == OC_PROXY {
        if es.objs[p].b < 0 { return -1; }
        p = es.objs[p].a;
    }
    return p;
}
fn own_text(es: Es&, o: i64, key: i64) -> i64 {
    let p = own_prop(es, o, key);
    if p < 0 || (es.props[p].flags & PF_ACCESSOR) != 0 || pv_k(es.props[p].v) != VK_STR { return -1; }
    return pv_r(es.props[p].v);
}
// DOMException exposes its text through Web IDL getters. Follow shadowing
// descriptors, but only read the private record for a known built-in getter.
fn error_text(es: Es&, o: i64, key: i64) -> i64 {
    let slot = es.hidden_syms.get(atom(es, "exception"));
    if !slot { return own_text(es, o, key); }
    let record = own_prop(es, o, key_sym(slot));
    if record < 0 || pv_k(es.props[record].v) != VK_OBJ { return own_text(es, o, key); }
    var obj = o;
    while obj >= 0 && es.objs[obj].cls != OC_PROXY {
        let p = own_prop(es, obj, key);
        if p >= 0 {
            if (es.props[p].flags & PF_ACCESSOR) == 0 { return own_text(es, obj, key); }
            let getter = es.accessors[prop_access(es.props[p])].getter;
            let marker = es.hidden_syms.get(atom(es, "exception field"));
            if getter < 0 || !marker { return -1; }
            let field = own_text(es, getter, key_sym(marker));
            if field < 0 { return -1; }
            return own_text(es, pv_r(es.props[record].v), intern(es, field));
        }
        obj = es.objs[obj].proto;
    }
    return -1;
}
// Debugger frames come from the captured trace, never a user-supplied stack.
fn debug_stack(es: Es&, o: i64) -> i64 {
    let trace = es.objs[o].pv;
    return if pv_k(trace) == VK_STR { pv_r(trace) } else { -1 };
}
recursive fn out_description(es: Es&, o: i64) {
    let c = es.objs[o].cls;
    if c == OC_PROXY {
        let target = preview_target(es, o);
        if target < 0 { out(es, "\"Proxy(null)\""); return; }
        let name = ctor_name(es, target);
        let start = es.units.len;
        push_ascii(es.units, "Proxy("); units_add(es, name); es.units.push(41);
        out_q(es, str_from_tail(es, start));
        return;
    }
    if es.objs[o].callable { let s = function_source(es, o); out_q(es, s); return; }
    if c == OC_ERROR {
        // CDP formats the current name and message, then appends just the
        // frame lines. Never invoke a user-installed stack getter.
        let name = error_text(es, o, A_NAME);
        let nm = if name >= 0 && es.strs[name].len > 0 && !str_eq_ascii(es, name, "Error") { name } else { ctor_name(es, o) };
        let msg = error_text(es, o, A_MESSAGE);
        var stack: i64 = -1;
        if own_prop(es, o, A_STACK) >= 0 { stack = own_text(es, o, A_STACK); }
        else if es.objs[o].a != 1 { stack = debug_stack(es, o); }
        var frames: i64 = -1;
        if stack >= 0 {
            let at = str_find(es, stack, atom(es, "\n    at "), 0);
            if at >= 0 { frames = str_slice(es, stack, at, es.strs[stack].len); }
        }
        let u0 = es.units.len;
        units_add(es, nm);
        if msg >= 0 && es.strs[msg].len > 0 {
            push_ascii(es.units, ": ");
            units_add(es, msg);
        }
        if frames >= 0 { units_add(es, frames); }
        out_q(es, str_from_tail(es, u0));
        return;
    }
    if c == OC_NODE {
        let n = es.objs[o].a;
        let u0 = es.units.len;
        units_add(es, es.nodes[n].name);
        let id = attr_get(es, n, A_ID_ATTR(es));
        if id >= 0 { es.units.push('#'); units_add(es, id); }
        let s = str_from_tail(es, u0);
        out_q(es, s);
        return;
    }
    if c == OC_DATE || c == OC_REGEXP {
        let s, ok = to_string(es, v_obj(o));
        if ok { out_q(es, s); } else { out(es, "\"\""); }
        return;
    }
    let nm = ctor_name(es, o);
    if c == OC_ARRAY {
        let l = num_to_str(es, es.objs[o].el_len as f64);
        var b: u8[>..] = [];
        str_utf8(es, nm, b);
        b.push('(');
        str_utf8(es, l, b);
        b.push(')');
        out_bytes_q(es, b[..]);
        return;
    }
    out_q(es, nm);
}
fn A_ID_ATTR(es: Es&) -> i64 { return atom(es, "id"); }

// A RemoteObject; objects get a handle.
recursive fn out_remote(es: Es&, v: Val, group: i64) {
    out(es, "{\"type\":\"");
    out_type_name(es, v);
    out(es, "\"");
    if v.k == VK_NULL { out(es, ",\"subtype\":\"null\",\"value\":null"); }
    else if v.k == VK_BOOL { out(es, ",\"value\":"); out_bool(es, v.r != 0); }
    else if v.k == VK_STR { out(es, ",\"value\":"); out_q(es, v.r); }
    else if v.k == VK_NUM {
        let odd = odd_number(v.n);
        if odd == 0 { out(es, ",\"value\":"); out_num(es, v.n); out(es, ",\"description\":\""); out_num(es, v.n); out(es, "\""); }
        else {
            var t: const u8[:] = "NaN";
            if odd == 2 { t = "Infinity"; }
            else if odd == 3 { t = "-Infinity"; }
            else if odd == 4 { t = "-0"; }
            out(es, ",\"unserializableValue\":\""); out(es, t);
            out(es, "\",\"description\":\""); out(es, t); out(es, "\"");
        }
    }
    else if v.k == VK_BIG {
        let t = big_text(es, v.r, 10);
        out(es, ",\"unserializableValue\":\""); out_raw(es, t);
        out(es, "n\",\"description\":\""); out_raw(es, t); out(es, "n\"");
    }
    else if v.k == VK_SYM {
        out(es, ",\"description\":"); out_q(es, symbol_text(es, v.r));
        out(es, ",\"objectId\":\"");
        out_int(es, handle_new(es, v, group));
        out(es, "\"");
    }
    else if v.k == VK_OBJ {
        let sub = subtype_of(es, v.r);
        if sub.len > 0 && (!es.objs[v.r].callable || es.objs[v.r].cls == OC_PROXY) { out(es, ",\"subtype\":\""); out(es, sub); out(es, "\""); }
        out(es, ",\"className\":"); out_q(es, ctor_name(es, v.r));
        out(es, ",\"description\":"); out_description(es, v.r);
        out(es, ",\"objectId\":\""); out_int(es, handle_new(es, v, group)); out(es, "\"");
    }
    out(es, "}");
}
// RemoteObject with a preview of its properties.
recursive fn out_remote_preview(es: Es&, v: Val, group: i64) {
    out_remote(es, v, group);
    if v.k != VK_OBJ { return; }
    let target = preview_target(es, v.r);
    if target < 0 { return; }
    let cls = es.objs[target].cls;
    if cls != OC_PLAIN && cls != OC_ARRAY && cls != OC_ERROR { return; }
    var limit: i64 = 5;
    if cls == OC_ARRAY { limit = 100; }
    es.out.resize(es.out.len - 1);
    out(es, ",\"preview\":{\"type\":\"object\"");
    let sub = subtype_of(es, v.r);
    if sub.len > 0 { out(es, ",\"subtype\":\""); out(es, sub); out(es, "\""); }
    out(es, ",\"description\":"); out_description(es, v.r);
    let mark = es.ktmp.len;
    own_keys_prefix(es, target, true, false, cls != OC_ERROR, limit+1);
    let n = es.ktmp.len - mark;
    out(es, ",\"overflow\":"); out_bool(es, n > limit);
    out(es, ",\"properties\":[");
    for i in min(n, limit) {
        let key = es.ktmp[mark + i];
        if i > 0 { out(es, ","); }
        out(es, "{\"name\":"); out_q(es, key);
        var x = v_undef();
        var accessor = false;
        let idx = str_index(es, key);
        if cls == OC_ARRAY && idx >= 0 { x = el_get(es, target, idx); }
        else {
            let p = own_prop(es, target, key);
            if p >= 0 {
                let pr = es.props[p];
                let acc = prop_access(pr);
                x = if (pr.flags & PF_ACCESSOR) != 0 { v_undef() } else { val_unpack(pr.v) };
                accessor = es.accessors[acc].getter >= 0 || es.accessors[acc].setter >= 0;
            }
        }
        out(es, ",\"type\":\"");
        if accessor { out(es, "accessor\"}"); continue; }
        out_type_name(es, x);
        out(es, "\"");
        if x.k == VK_NULL { out(es, ",\"subtype\":\"null\""); }
        out(es, ",\"value\":");
        if x.k == VK_OBJ {
            if es.objs[x.r].callable { out(es, "\"\""); } else { out_description(es, x.r); }
            let sub = subtype_of(es, x.r);
            if sub.len > 0 && !es.objs[x.r].callable { out(es, ",\"subtype\":\""); out(es, sub); out(es, "\""); }
        } else if x.k == VK_SYM { out_q(es, symbol_text(es, x.r)); }
        else {
            let s, ok = to_string(es, x);
            if ok { out_q(es, s); } else { out(es, "\"\""); }
        }
        out(es, "}");
    }
    es.ktmp.resize(mark);
    out(es, "]}}");
}
// RemoteObject carrying its value. False when it cannot be serialized.
recursive fn out_by_value(es: Es&, v: Val, group: i64) -> bool {
    if v.k != VK_OBJ { out_remote(es, v, group); return true; }
    let s, ok = json_stringify(es, v, v_undef(), v_undef(), true);
    if !ok { return false; }
    out(es, "{\"type\":\""); out_type_name(es, v); out(es, "\"");
    let sub = subtype_of(es, v.r);
    if sub.len > 0 && (!es.objs[v.r].callable || es.objs[v.r].cls == OC_PROXY) { out(es, ",\"subtype\":\""); out(es, sub); out(es, "\""); }
    out(es, ",\"className\":"); out_q(es, ctor_name(es, v.r));
    out(es, ",\"description\":"); out_description(es, v.r);
    out(es, ",\"value\":");
    if s.k == VK_STR { out_raw(es, s.r); } else { out(es, "{}"); }
    out(es, "}");
    return true;
}
// The line of a stack's text from i on: what's called, the URL, the line and the
// column (0: there's no such), and where the line ends.
fn frame_at(es: Es&, s: Str, i: i64) -> i64, i64, i64, i64, i64 {
    let end = s.start + s.len;
    var z = i;
    while z < end && es.units[z] as i64 != 10 { z += 1; }
    var a = i;
    while a < z && es.units[a] as i64 == 32 { a += 1; }
    if z - a < 4 || es.units[a] as i64 != 97 || es.units[a + 1] as i64 != 116 || es.units[a + 2] as i64 != 32 { return -1, -1, 0, 0, z; }
    a += 3;
    var e = z;
    var name: i64 = -1;
    if es.units[e - 1] as i64 == 41 {
        var o = a;
        while o + 1 < e && !(es.units[o] as i64 == 32 && es.units[o + 1] as i64 == 40) { o += 1; }
        if o + 1 < e { name = str_part(es, a, o); a = o + 2; e -= 1; }
    }
    // from the back, :line:column
    var at = e;
    var got: i64[2] = [0; 2];
    var k: i64 = 0;
    while k < 2 {
        var d = at - 1;
        var v: i64 = 0;
        var m: i64 = 1;
        while d > a && es.units[d] as i64 >= 48 && es.units[d] as i64 <= 57 { v += m * ((es.units[d] as i64) - 48); m = m * 10; d -= 1; }
        if d <= a || d == at - 1 || es.units[d] as i64 != 58 { break; }
        got[k] = v;
        at = d;
        k += 1;
    }
    if k < 2 { return name, -1, 0, 0, z; }
    if name < 0 { name = A_EMPTY; }
    let url = str_part(es, a, at);
    if str_eq_ascii(es, url, "<anonymous>") { return name, A_EMPTY, got[1], got[0], z; }
    return name, url, got[1], got[0], z;
}
// A string of what's already in es.units.
fn str_part(es: Es&, a: i64, z: i64) -> i64 { es.strs.push(Str { start: a, len: z - a }); return es.strs.len - 1; }
fn frame_first(es: Es&, s: Str) -> i64, i64, i64 {
    var i = s.start;
    while i < s.start + s.len {
        let name, url, line, col, next = frame_at(es, s, i);
        if line > 0 { let _n = name; return url, line, col; }
        i = next + 1;
    }
    return -1, 0, 0;
}
// A stack's text, as the protocol's call frames.
fn out_frames(es: Es&, s: Str) {
    // All slices made by frame_at are transient views into the stack text.
    let mark = es.strs.len;
    var i = s.start;
    var first = true;
    while i < s.start + s.len {
        let name, url, line, col, next = frame_at(es, s, i);
        i = next + 1;
        if line == 0 { continue; }
        if !first { out(es, ","); }
        first = false;
        let sid = find_script_serial(es, url, line);
        out(es, "{\"functionName\":"); out_q(es, name); out(es, ",\"scriptId\":\""); out_int(es, sid); out(es, "\",\"url\":"); out_q(es, url);
        out(es, ",\"lineNumber\":"); out_int(es, line - 1); out(es, ",\"columnNumber\":"); out_int(es, col - 1); out(es, "}");
    }
    es.strs.resize(mark);
}
fn out_async_parents(es: Es&) {
    let r = realm_now(es);
    var id = es.async_current;
    var n: i64 = 0;
    while id > 0 && n < es.realms[r].async_depth {
        let t = es.async_traces[((id as i64) - 1) % TRACE_SLOTS];
        if t.id != id || t.text < 0 { break; }
        out(es, ",\"parent\":{\"description\":\"");
        out_async_kind(es, t.kind);
        out(es, "\",\"callFrames\":[");
        out_frames(es, es.strs[t.text]);
        out(es, "]");
        n += 1;
        id = t.parent;
    }
    for _ in n { out(es, "}"); }
}
recursive fn out_exception(es: Es&, e: Val, group: i64) {
    es.exc_seq += 1;
    out(es, "{\"exceptionId\":"); out_int(es, es.exc_seq);
    out(es, ",\"text\":\"Uncaught\"");
    var st: i64 = -1;
    if e.k == VK_OBJ && es.objs[e.r].cls == OC_ERROR { st = debug_stack(es, e.r); }
    let mark = es.units.len;
    var text = Str { start: mark, len: 0 };
    if st >= 0 { text = es.strs[st]; }
    let url, line, col = frame_first(es, text);
    if line > 0 {
        out(es, ",\"lineNumber\":"); out_int(es, line - 1); out(es, ",\"columnNumber\":"); out_int(es, col - 1);
        out(es, ",\"url\":"); out_q(es, url); out(es, ",\"stackTrace\":{\"callFrames\":["); out_frames(es, text); out(es, "]"); out_async_parents(es); out(es, "}");
    } else {
        let k, l, c = source_place(es, es.thrown_pos);
        if k >= 0 {
            out(es, ",\"lineNumber\":"); out_int(es, l - 1); out(es, ",\"columnNumber\":"); out_int(es, c - 1); out(es, ",\"url\":");
            if es.srcs[k].url >= 0 { out_q(es, es.srcs[k].url); } else { out(es, "\"\""); }
        } else { out(es, ",\"lineNumber\":0,\"columnNumber\":0,\"url\":\"\""); }
        out(es, ",\"stackTrace\":{\"callFrames\":[]"); out_async_parents(es); out(es, "}");
    }
    out(es, ",\"exception\":");
    if e.k == VK_OBJ && es.objs[e.r].cls == OC_ERROR { out_remote_preview(es, e, group); }
    else { out_remote(es, e, group); }
    out(es, "}");
}

// ----------------------------------------------------------------- replies
fn reply_open(es: Es&, id: i64) { out(es, "{\"id\":"); out_int(es, id); out(es, ",\"result\":"); }
fn reply_close(es: Es&) { out(es, "}\n"); }
fn reply_empty(es: Es&, id: i64) { reply_open(es, id); out(es, "{}"); reply_close(es); }
fn reply_error(es: Es&, id: i64, msg: const u8[:]) {
    out(es, "{\"id\":"); out_int(es, id); out(es, ",\"error\":{\"code\":-32000,\"message\":");
    out_bytes_q(es, msg);
    out(es, "}}\n");
}
recursive fn reply_result(es: Es&, id: i64, v: Val, by_value: bool, group: i64, preview: bool) {
    let at = es.out.len;
    reply_open(es, id);
    out(es, "{\"result\":");
    if by_value {
        if !out_by_value(es, v, group) {
            es.out.resize(at);
            reply_error(es, id, "Object reference chain is too long");
            return;
        }
    } else if preview { out_remote_preview(es, v, group); }
    else { out_remote(es, v, group); }
    out(es, "}");
    reply_close(es);
}
recursive fn reply_exception(es: Es&, id: i64, e: Val, group: i64) {
    reply_open(es, id);
    out(es, "{\"result\":"); out_remote(es, e, group);
    out(es, ",\"exceptionDetails\":"); out_exception(es, e, group);
    out(es, "}");
    reply_close(es);
}
// Reply now, or once the promise settles when `awaiting`.
recursive fn reply_value(es: Es&, id: i64, v: Val, ok: bool, by_value: bool, awaiting: bool, group: i64, preview: bool) {
    if !ok { let e = es.exc; reply_exception(es, id, e, group); return; }
    if awaiting && v.k == VK_OBJ {
        let p = to_promise(es, v);
        es.awaits.push(Await { id: id, by_value: by_value, group: group, world: es.world, preview: preview });
        let w = es.awaits.len - 1;
        let fa = make_native_anon(es, 1497, 1);
        es.objs[fa].b = w;
        let fb = make_native_anon(es, 1498, 1);
        es.objs[fb].b = w;
        promise_then(es, p, v_obj(fa), v_obj(fb), -1);
        return;
    }
    reply_result(es, id, v, by_value, group, preview);
}

// -------------------------------------------------------------- CDP helpers
recursive fn param(es: Es&, o: Val, name: const u8[:]) -> Val {
    if o.k != VK_OBJ { return v_undef(); }
    let p = own_prop(es, o.r, atom(es, name));
    if p < 0 { return v_undef(); }
    return val_unpack(es.props[p].v);
}
recursive fn param_num(es: Es&, o: Val, name: const u8[:], d: f64) -> f64 { let v = param(es, o, name); if v.k == VK_NUM { return v.n; } return d; }
recursive fn param_true(es: Es&, o: Val, name: const u8[:]) -> bool { let v = param(es, o, name); return v.k == VK_BOOL && v.r != 0; }
recursive fn param_str(es: Es&, o: Val, name: const u8[:]) -> i64 { let v = param(es, o, name); if v.k == VK_STR { return v.r; } return -1; }

// Resolve an objectId parameter.
recursive fn handle_of(es: Es&, o: Val) -> Val, bool {
    let i = handle_index(es, param_str(es, o, "objectId"));
    if i < 0 { return v_undef(), false; }
    return es.handles[i], true;
}
// Node named by objectId, backendNodeId or nodeId; -1 when missing.
recursive fn node_param(es: Es&, p: Val) -> i64 {
    let v, ok = handle_of(es, p);
    if ok { return node_of(es, v); }
    var n = param_num(es, p, "backendNodeId", 0.0);
    if n == 0.0 { n = param_num(es, p, "nodeId", 0.0); }
    return backend_node(es, n as! i64);
}
// A callArgument from Runtime.callFunctionOn.
recursive fn call_arg(es: Es&, a: Val) -> Val, bool {
    let u = param_str(es, a, "unserializableValue");
    if u >= 0 {
        if str_eq_ascii(es, u, "-0") { return v_num(-0.0), true; }
        if str_eq_ascii(es, u, "NaN") { return v_num(0.0 / 0.0), true; }
        if str_eq_ascii(es, u, "Infinity") { return v_num(1.0 / 0.0), true; }
        if str_eq_ascii(es, u, "-Infinity") { return v_num(-1.0 / 0.0), true; }
        let digits = str_slice(es, u, 0, es.strs[u].len - 1);
        let b = big_parse(es, digits);
        if b < 0 { return v_undef(), true; }
        return v_big(b), true;
    }
    if param_str(es, a, "objectId") >= 0 { let v, ok = handle_of(es, a); return v, ok; }
    return param(es, a, "value"), true;
}
fn compile_str(es: Es&, sid: i64, pre: const u8[:], post: const u8[:], unique: bool) -> i64 {
    let start = es.src.len;
    es.src.append(pre);
    let su = es.strs[sid];
    units_to_utf8(es.src, es.units[su.start..su.start + su.len]);
    es.src.append(post);
    let end = es.src.len;
    es.src_line = 1;
    es.compile_world = es.world;
    let file = es.srcs.len;
    let t = if unique || es.debug_script > 0 { compile_source(es, start, end, false) } else { compile_repeated(es, start, end) };
    if es.srcs.len > file { es.srcs[file].script_id = es.debug_script; }
    // Announce a valid expression before any code can pause or log. A
    // persistent script is announced separately after compilation.
    if t >= 0 && !unique && es.debug_script > 0 {
        line_open(es);
        out(es, "{\"post\":\"runtimeScript\",\"data\":"); out_int(es, es.debug_script); out(es, "}\n");
    } else if t < 0 && !es.in_pause_loop && (es.realms[world_realm(es.world)].debug_mask & 8) != 0 && es.srcs.len > file {
        host_script_event(es, file, es.world, true);
    }
    es.compile_world = 0;
    return t;
}
// An ordinary script entered directly by the command dispatcher can
// give control back at loop boundaries. Do not pause a nested native
// call, an async activation, a generator, or a call with borrowed data.
recursive fn call_command(es: Es&, request: Val, f: Val, this: Val, arr: i64) -> Val, bool {
    if request.k != VK_OBJ || es.fp != 0 || es.sp != 0 || es.hp != 0 || es.depth != 0 || es.in_jobs ||
       es.w_fp != 0 || es.w_sp != 0 || f.k != VK_OBJ || es.objs[f.r].cls != OC_FUNC ||
       (es.tmpls[es.objs[f.r].a].flags & (TF_CTOR | TF_GEN | TF_ASYNC)) != 0 {
        if arr < 0 { return call0(es, f, this); }
        return call_with_array(es, f, this, arr);
    }
    push(es, f); push(es, this);
    let argc = if arr < 0 { 0 } else { push_array_args(es, arr) };
    if try_leaf(es, es.objs[f.r].a, 2, argc) { return pop(es), true; }
    if !enter_frame(es, f.r, 2, argc, false, v_undef(), true) { es.sp = 0; return v_undef(), false; }
    es.depth = 1;
    var status = run_loop(es, 0, true);
    while status == VM_COLLECT {
        es.heap_peak = max(es.heap_peak, heap_slots(es));
        gc_paused(es, request);
        status = run_loop(es, 0, true);
    }
    es.depth = 0;
    if status != 0 { es.sp = 0; return v_undef(), false; }
    return pop(es), true;
}
recursive fn eval_str(es: Es&, sid: i64, pre: const u8[:], post: const u8[:]) -> Val, bool {
    return eval_command(es, v_undef(), sid, pre, post);
}
recursive fn eval_command(es: Es&, request: Val, sid: i64, pre: const u8[:], post: const u8[:]) -> Val, bool {
    let t = compile_str(es, sid, pre, post, false);
    if t < 0 { return v_undef(), false; }
    return run_template(es, request, t);
}
recursive fn run_template(es: Es&, request: Val, t: i64) -> Val, bool {
    let f = closure_in_world(es, t, -1, es.world);
    es.objs[f].ctor = false;
    return call_command(es, request, v_obj(f), v_obj(realm_this(es, es.world)), -1);
}
// Which world a call naming an execution context means.
recursive fn world_of(es: Es&, p: Val, name: const u8[:]) -> i64 {
    let ctx = es.realms[es.realm].ctx as f64;
    let off = (param_num(es, p, name, ctx) - ctx) as! i64;
    if off > 0 && off < 256 {
        ensure_world(es, es.realm, off);
        return world_make(es.realm, off);
    }
    return world_make(es.realm, 0);
}
recursive fn group_of(es: Es&, p: Val) -> i64 {
    let g = param_str(es, p, "objectGroup");
    if g < 0 { return A_EMPTY; }
    return intern(es, g);
}

// ------------------------------------------------------------------ Runtime
recursive fn cdp_compile_script(es: Es&, id: i64, p: Val) {
    if stale_context(es, p, "executionContextId") { reply_error(es, id, "Cannot find context with specified id"); return; }
    let src = param_str(es, p, "expression");
    let url = param_str(es, p, "sourceURL");
    if src < 0 || url < 0 || param(es, p, "persistScript").k != VK_BOOL {
        reply_error(es, id, "Invalid parameters"); return;
    }
    es.world = world_of(es, p, "executionContextId");
    es.src_url = url;
    let t = compile_str(es, src, "", "", true);
    if t < 0 {
        let e = es.exc;
        reply_open(es, id);
        out(es, "{\"exceptionDetails\":"); out_exception(es, e, A_EMPTY); out(es, "}");
        reply_close(es);
        return;
    }
    if !param_true(es, p, "persistScript") { reply_empty(es, id); return; }
    // A template has no captured environment. Only create a closure at run time.
    pin_scripts(es);
    es.cdp_scripts.insert(t, realm_ctx(es) * 256 + world_off(es.world));
    reply_open(es, id);
    out(es, "{\"scriptId\":\""); out_int(es, t); out(es, "\"}");
    reply_close(es);
}
recursive fn cdp_run_script(es: Es&, id: i64, p: Val) {
    if stale_context(es, p, "executionContextId") { reply_error(es, id, "Cannot find context with specified id"); return; }
    let key = param_str(es, p, "scriptId");
    var t: i64 = -1;
    if key >= 0 { t = str_index(es, key); }
    es.world = world_of(es, p, "executionContextId");
    if t < 0 || dict_or(es.cdp_scripts, t, -1) != realm_ctx(es) * 256 + world_off(es.world) {
        reply_error(es, id, "No script with given id"); return;
    }
    es.cdp_scripts.remove(t);
    let v, ok = run_template(es, p, t);
    reply_value(es, id, v, ok, param_true(es, p, "returnByValue"), param_true(es, p, "awaitPromise"), group_of(es, p), param_true(es, p, "generatePreview"));
}
recursive fn cdp_evaluate(es: Es&, id: i64, p: Val) {
    if stale_context(es, p, "contextId") { reply_error(es, id, "Cannot find context with specified id"); return; }
    es.world = world_of(es, p, "contextId");
    let src = param_str(es, p, "expression");
    if src < 0 { reply_error(es, id, "expression expected"); return; }
    var v = v_undef();
    var ok = true;
    // Inspector selections are non-enumerable globals only during this
    // evaluation. Leave page bindings alone, including fresh assignments.
    let target = realm_this(es, es.world);
    var keys: i64[5] = [-1; 5];
    var picks: Val[5] = [v_undef(); 5];
    let selections = param_true(es, p, "includeCommandLineAPI") && es.objs[target].extensible;
    let request = if selections { v_undef() } else { p };
    if selections {
        let list = param(es, p, "inspectedNodes");
        let labels: const u8[:][5] = ["$0", "$1", "$2", "$3", "$4"];
        for i in labels.len {
            let key = atom(es, labels[i]);
            let found, checked = has_property(es, target, key);
            if !checked || found { continue; }
            if list.k == VK_OBJ {
                let item = el_get(es, list.r, i);
                if item.k == VK_NUM {
                    let n = backend_node(es, item.n as! i64);
                    if n >= 0 { picks[i] = v_node(es, n); }
                }
            }
            keys[i] = key;
            add_prop(es, target, key, picks[i], PF_HIDDEN);
        }
    }
    // An object literal expression is tried as an expression first, as DevTools does.
    let st = es.strs[src];
    var k: i64 = 0;
    while k < st.len && is_ws_unit(es.units[st.start + k] as i64) { k += 1; }
    if k < st.len && es.units[st.start + k] as i64 == '{' && param_true(es, p, "replMode") {
        v, ok = eval_command(es, request, src, "(", ")");
        if !ok { v, ok = eval_command(es, request, src, "", ""); }
    } else { v, ok = eval_command(es, request, src, "", ""); }
    for i in keys.len {
        if keys[i] < 0 { continue; }
        let slot = own_prop(es, target, keys[i]);
        if slot >= 0 && es.props[slot].flags == PF_HIDDEN && same_value(es, picks[i], val_unpack(es.props[slot].v)) {
            remove_prop(es, target, slot);
        }
    }
    reply_value(es, id, v, ok, param_true(es, p, "returnByValue"), param_true(es, p, "awaitPromise"), group_of(es, p), param_true(es, p, "generatePreview"));
}
recursive fn cdp_call_function(es: Es&, id: i64, p: Val) {
    let decl = param_str(es, p, "functionDeclaration");
    if decl < 0 { reply_error(es, id, "functionDeclaration expected"); return; }
    if stale_context(es, p, "executionContextId") { reply_error(es, id, "Cannot find context with specified id"); return; }
    es.world = world_of(es, p, "executionContextId");
    var this = v_obj(realm_this(es, es.world));
    var group = group_of(es, p);
    if param_str(es, p, "objectId") >= 0 {
        let hi = handle_index(es, param_str(es, p, "objectId"));
        if hi >= 0 { es.world = es.handle_worlds[hi]; }
        let t, found = handle_of(es, p);
        if !found { reply_error(es, id, "Could not find object with given id"); return; }
        this = t;
        if param_str(es, p, "objectGroup") < 0 { group = es.handle_group[hi]; }
    }
    let key = intern(es, decl) + es.world * 1000000000000;
    var f = v_undef();
    let hit = es.fn_cache.get(key);
    if hit && es.debug_script == 0 { f = v_obj(hit); }
    else {
        let v, ok = eval_str(es, decl, "(", "\n)");
        if !ok { let e = es.exc; reply_exception(es, id, e, group); return; }
        if !is_callable(es, v) { reply_error(es, id, "Given expression does not evaluate to a function"); return; }
        f = v;
        if es.debug_script == 0 {
            es.gc_owned.push(RealmRoot { realm: world_realm(es.world), key: key, obj: v.r, cdp: true });
            es.fn_cache.insert(key, v.r);
        }
    }
    let args = param(es, p, "arguments");
    let arr = array_new(es);
    if args.k == VK_OBJ {
        for i in es.objs[args.r].el_len {
            let a, ok = call_arg(es, el_get(es, args.r, i));
            if !ok { reply_error(es, id, "Could not find object with given id"); return; }
            el_push(es, arr, a);
        }
    }
    let v, ok = call_command(es, p, f, this, arr);
    reply_value(es, id, v, ok, param_true(es, p, "returnByValue"), param_true(es, p, "awaitPromise"), group, param_true(es, p, "generatePreview"));
}
recursive fn cdp_get_properties(es: Es&, id: i64, p: Val) {
    let source = handle_index(es, param_str(es, p, "objectId"));
    if source >= 0 && es.paused_scope_handles.contains(source) {
        let psi = dict_or(es.paused_scope_handles, source, -1);
        if psi < 0 || psi >= es.paused_scopes.len { reply_error(es, id, "Could not find object with given id"); return; }
        let ps = es.paused_scopes[psi];
        es.world = ps.world;
        let group = es.handle_group[source];
        let preview = param_true(es, p, "generatePreview");
        reply_open(es, id);
        out(es, "{\"result\":[");
        var n: i64 = 0;
        if ps.kind == 4 {
            let mark = es.ktmp.len;
            for lk in es.env_gkeys {
                if (lk >> 40) == ps.world && es.global_lex.contains(lk) { es.ktmp.push(lk); }
            }
            let end = es.ktmp.len;
            for i in mark..end {
                let lk = es.ktmp[i];
                let slot = dict_or(es.global_lex, lk, -1);
                if slot < 0 { continue; }
                let nm = lk & 0xffffffffff;
                let v = val_unpack(es.env_vals[slot]);
                if n > 0 { out(es, ","); }
                n += 1;
                out(es, "{\"name\":"); out_q(es, nm);
                out(es, ",\"value\":");
                let shown = if v.k == VK_TDZ { v_undef() } else { v };
                if preview { out_remote_preview(es, shown, group); } else { out_remote(es, shown, group); }
                out(es, ",\"writable\":true,\"configurable\":true,\"enumerable\":true,\"isOwn\":true}");
            }
            es.ktmp.resize(mark);
        } else {
            let ds = es.debug_scopes[ps.scope_idx];
            let base = es.envs[ps.env].start;
            let elen = es.envs[ps.env].len;
            for bi in ds.b0..(ds.b0 + ds.bn) {
                let b = es.debug_binds[bi];
                if b.kind == BK_PSEUDO { continue; }
                let st = es.strs[b.name];
                if st.len > 0 && es.units[st.start] == 37 { continue; }
                if b.slot < 0 || b.slot >= elen { continue; }
                var v = val_unpack(es.env_vals[base + b.slot]);
                if v.k == VK_TDZ { v = v_undef(); }
                else if b.kind == BK_IMPORT && b.imported >= 0 && v.k == VK_OBJ {
                    let imp = own_prop(es, v.r, b.imported);
                    if imp >= 0 {
                        if (es.props[imp].flags & PF_ACCESSOR) != 0 {
                            let acc = prop_access(es.props[imp]);
                            let gt = es.accessors[acc].getter;
                            if gt >= 0 {
                                let gv, gok = call0(es, v_obj(gt), v);
                                if gok { v = gv; } else { v = v_undef(); }
                            }
                        } else { v = val_unpack(es.props[imp].v); }
                    }
                }
                if n > 0 { out(es, ","); }
                n += 1;
                out(es, "{\"name\":"); out_q(es, b.name);
                out(es, ",\"value\":");
                if preview { out_remote_preview(es, v, group); } else { out_remote(es, v, group); }
                out(es, ",\"writable\":"); out_bool(es, b.kind != BK_CONST && b.kind != BK_IMPORT);
                out(es, ",\"configurable\":true,\"enumerable\":true,\"isOwn\":true}");
            }
        }
        out(es, "],\"internalProperties\":[]}");
        reply_close(es);
        return;
    }
    if source < 0 || es.handles[source].k != VK_OBJ { reply_error(es, id, "Could not find object with given id"); return; }
    let v = es.handles[source];
    es.world = es.handle_worlds[source];
    let group = es.handle_group[source];
    let preview = param_true(es, p, "generatePreview");
    reply_open(es, id);
    out(es, "{\"result\":[");
    let mark = es.ktmp.len;
    own_keys(es, v.r, true, false, false);
    let end = es.ktmp.len;
    var n: i64 = 0;
    for i in mark..end {
        let key = es.ktmp[i];
        let d, ok = from_property_descriptor(es, v.r, key);
        if !ok || d.k != VK_OBJ { continue; }
        if n > 0 { out(es, ","); }
        n += 1;
        out(es, "{\"name\":"); out_q(es, key);
        let vp = own_prop(es, d.r, A_VALUE);
        if vp >= 0 {
            out(es, ",\"value\":");
            if preview { out_remote_preview(es, val_unpack(es.props[vp].v), group); }
            else { out_remote(es, val_unpack(es.props[vp].v), group); }
            out(es, ",\"writable\":"); out_bool(es, truthy(es, param(es, d, "writable")));
        }
        else {
            out(es, ",\"get\":"); out_remote(es, param(es, d, "get"), group);
            out(es, ",\"set\":"); out_remote(es, param(es, d, "set"), group);
        }
        out(es, ",\"configurable\":"); out_bool(es, truthy(es, param(es, d, "configurable")));
        out(es, ",\"enumerable\":"); out_bool(es, truthy(es, param(es, d, "enumerable")));
        out(es, ",\"isOwn\":true}");
    }
    es.ktmp.resize(mark);
    out(es, "],\"internalProperties\":[]}");
    reply_close(es);
}

// Shallow, non-reentrant node serializer for live DOM mutation events.
fn out_node_shallow(es: Es&, n: i64) {
    let d = es.nodes[n];
    out(es, "{\"nodeId\":"); out_int(es, backend_id(es, n));
    out(es, ",\"backendNodeId\":"); out_int(es, backend_id(es, n));
    if d.parent >= 0 { out(es, ",\"parentId\":"); out_int(es, backend_id(es, d.parent)); }
    out(es, ",\"nodeType\":"); out_int(es, d.kind);
    out(es, ",\"nodeName\":");
    if d.kind == NK_ELEMENT && d.ns == 0 {
        var b: u8[>..] = [];
        str_utf8(es, d.name, b);
        for i in b.len { if b[i] >= 'a' && b[i] <= 'z' { b[i] = b[i] - 32; } }
        out_bytes_q(es, b[..]);
    } else { out_q(es, d.name); }
    out(es, ",\"localName\":");
    if d.kind == NK_ELEMENT { out_q(es, d.name); } else { out(es, "\"\""); }
    out(es, ",\"nodeValue\":"); if d.data >= 0 { out_q(es, d.data); } else { out(es, "\"\""); }
    var kids: i64 = 0;
    var c = d.first;
    while c >= 0 { kids += 1; c = es.nodes[c].next; }
    out(es, ",\"childNodeCount\":"); out_int(es, kids);
    if d.kind == NK_ELEMENT {
        out(es, ",\"attributes\":[");
        var a = d.attr;
        var first = true;
        while a >= 0 {
            if !first { out(es, ","); }
            first = false;
            out_q(es, es.attrs[a].name); out(es, ","); out_q(es, es.attrs[a].val);
            a = es.attrs[a].next;
        }
        out(es, "]");
    }
    if nd_host(es, n) >= 0 {
        out(es, ",\"shadowRootType\":");
        if nd_shadow_closed(es, n) { out(es, "\"closed\""); } else { out(es, "\"open\""); }
    }
    out(es, "}");
}
// ---------------------------------------------------------------------- DOM
recursive fn out_node(es: Es&, n: i64, depth: i64, pierce: bool) {
    let d = es.nodes[n];
    var key: i64 = 0;
    if d.kind == NK_ELEMENT && (d.name == A_IFRAME || d.name == A_OBJECT || d.name == A_FRAME) {
        let kv, found = hook1(es, "frameKey", v_node(es, n));
        if found && kv.k == VK_NUM { key = kv.n as! i64; }
    }
    out(es, "{\"nodeId\":");
    out_int(es, backend_id(es, n));
    out(es, ",\"backendNodeId\":"); out_int(es, backend_id(es, n));
    if d.parent >= 0 { out(es, ",\"parentId\":"); out_int(es, backend_id(es, d.parent)); }
    out(es, ",\"nodeType\":"); out_int(es, d.kind);
    out(es, ",\"nodeName\":");
    if d.kind == NK_ELEMENT && d.ns == 0 {
        var b: u8[>..] = [];
        str_utf8(es, d.name, b);
        for i in b.len { if b[i] >= 'a' && b[i] <= 'z' { b[i] = b[i] - 32; } }
        out_bytes_q(es, b[..]);
    } else { out_q(es, d.name); }
    out(es, ",\"localName\":");
    if d.kind == NK_ELEMENT { out_q(es, d.name); } else { out(es, "\"\""); }
    out(es, ",\"nodeValue\":"); if d.data >= 0 { out_q(es, d.data); } else { out(es, "\"\""); }
    var kids: i64 = 0;
    var c = d.first;
    while c >= 0 { kids += 1; c = es.nodes[c].next; }
    out(es, ",\"childNodeCount\":"); out_int(es, kids);
    if d.kind == NK_ELEMENT {
        out(es, ",\"attributes\":[");
        var a = d.attr;
        var first = true;
        while a >= 0 {
            if !first { out(es, ","); }
            first = false;
            out_q(es, es.attrs[a].name); out(es, ","); out_q(es, es.attrs[a].val);
            a = es.attrs[a].next;
        }
        out(es, "]");
    }
    if key > 0 { out(es, ",\"frameKey\":"); out_int(es, key); }
    if d.kind == NK_DOCUMENT {
        var durl: i64 = -1;
        var burl: i64 = -1;
        let uv, uok = hook0(es, "docUrls");
        if uok && uv.k == VK_OBJ && es.objs[uv.r].el_len >= 2 {
            let v0 = el_get(es, uv.r, 0);
            let v1 = el_get(es, uv.r, 1);
            if v0.k == VK_STR { durl = v0.r; }
            if v1.k == VK_STR { burl = v1.r; }
        }
        out(es, ",\"documentURL\":"); if durl >= 0 { out_q(es, durl); } else { out(es, "\"\""); }
        out(es, ",\"baseURL\":"); if burl >= 0 { out_q(es, burl); } else { out(es, "\"\""); }
        out(es, ",\"xmlVersion\":\"\"");
    }
    if d.kind == NK_DOCTYPE { out(es, ",\"publicId\":\"\",\"systemId\":\"\""); }
    let next_d = if depth < 0 { -1 } else if depth > 0 { depth - 1 } else { 0 };
    let dsh = nd_shadow(es, n);
    if dsh >= 0 {
        let sdepth = if pierce && depth != 0 { next_d } else { 0 };
        out(es, ",\"shadowRoots\":["); out_node(es, dsh, sdepth, pierce); out(es, "]");
    }
    if nd_host(es, n) >= 0 {
        out(es, ",\"shadowRootType\":");
        if nd_shadow_closed(es, n) { out(es, "\"closed\""); } else { out(es, "\"open\""); }
    }
    if d.kind == NK_ELEMENT && d.name == A_TEMPLATE && d.ns == 0 && nd_content(es, n) >= 0 {
        let tdepth = if pierce && depth != 0 { next_d } else { 0 };
        out(es, ",\"templateContent\":"); out_node(es, nd_content(es, n), tdepth, pierce);
    }
    if d.kind == NK_ELEMENT && d.style >= 0 {
        let has_b = st_before(es, d.style) >= 0;
        let has_a = st_after(es, d.style) >= 0;
        let has_m = st_marker(es, d.style) >= 0;
        if has_b || has_a || has_m {
            out(es, ",\"pseudoElements\":[");
            var pf = true;
            if has_b {
                out(es, "{\"nodeId\":0,\"backendNodeId\":0,\"nodeType\":1,\"nodeName\":\"::before\",\"localName\":\"\",\"nodeValue\":\"\",\"pseudoType\":\"before\"}");
                pf = false;
            }
            if has_a {
                if !pf { out(es, ","); }
                out(es, "{\"nodeId\":0,\"backendNodeId\":0,\"nodeType\":1,\"nodeName\":\"::after\",\"localName\":\"\",\"nodeValue\":\"\",\"pseudoType\":\"after\"}");
                pf = false;
            }
            if has_m {
                if !pf { out(es, ","); }
                out(es, "{\"nodeId\":0,\"backendNodeId\":0,\"nodeType\":1,\"nodeName\":\"::marker\",\"localName\":\"\",\"nodeValue\":\"\",\"pseudoType\":\"marker\"}");
            }
            out(es, "]");
        }
    }
    if depth != 0 && kids > 0 {
        out(es, ",\"children\":[");
        c = d.first;
        while c >= 0 {
            if c != d.first { out(es, ","); }
            out_node(es, c, next_d, pierce);
            c = es.nodes[c].next;
        }
        out(es, "]");
    }
    out(es, "}");
}
fn node_tf(es: Es&, n: i64) -> i64 {
    if n < 0 { return -1; }
    let b = es.nodes[n].box;
    if b >= 0 { return bx_tf(es, b); }
    if es.nodes[n].kind == NK_ELEMENT && es.nodes[n].ns == 1 {
        let _r, in_ = svg_bounds(es, n, false);
        if in_ >= 0 { return bx_tf(es, in_); }
    }
    return -1;
}
fn out_tf_quad(es: Es&, tf: i64, px: f64, py: f64, w: f64, h: f64) {
    if tf < 0 {
        out_quad(es, px - es.doc_sx, py - es.doc_sy, w, h);
        return;
    }
    let ax, ay = tf_out(es, tf, px, py);
    let bx, by = tf_out(es, tf, px + w, py);
    let cx, cy = tf_out(es, tf, px + w, py + h);
    let dx, dy = tf_out(es, tf, px, py + h);
    out(es, "["); out_num(es, ax - es.doc_sx); out(es, ","); out_num(es, ay - es.doc_sy);
    out(es, ","); out_num(es, bx - es.doc_sx); out(es, ","); out_num(es, by - es.doc_sy);
    out(es, ","); out_num(es, cx - es.doc_sx); out(es, ","); out_num(es, cy - es.doc_sy);
    out(es, ","); out_num(es, dx - es.doc_sx); out(es, ","); out_num(es, dy - es.doc_sy); out(es, "]");
}
// A display:contents element exposes no DOM box of its own. For CDP
// input use the rendered fragments of the children it contributes.
fn content_quads_collect(es: Es&, root: i64, qout: f64[>..]& ) {
    var n = root;
    while n >= 0 {
        let d = es.nodes[n];
        if d.kind == NK_ELEMENT && d.style >= 0 && s_kw(es, d.style, X_DISPLAY) == W_CONTENTS {
            if d.first >= 0 { n = d.first; continue; }
        } else {
            let tf = node_tf(es, n);
            let mark = es.rect_out.len;
            let was = es.rect_flat;
            es.rect_flat = true;
            placed_rects(es, n);
            es.rect_flat = was;
            var i = mark;
            while i + 3 < es.rect_out.len {
                let px = es.rect_out[i] + es.doc_sx;
                let py = es.rect_out[i + 1] + es.doc_sy;
                let w = es.rect_out[i + 2];
                let h = es.rect_out[i + 3];
                if tf < 0 {
                    qout.push(px - es.doc_sx); qout.push(py - es.doc_sy);
                    qout.push(px + w - es.doc_sx); qout.push(py - es.doc_sy);
                    qout.push(px + w - es.doc_sx); qout.push(py + h - es.doc_sy);
                    qout.push(px - es.doc_sx); qout.push(py + h - es.doc_sy);
                } else {
                    let ax, ay = tf_out(es, tf, px, py);
                    let bx, by = tf_out(es, tf, px + w, py);
                    let cx, cy = tf_out(es, tf, px + w, py + h);
                    let dx, dy = tf_out(es, tf, px, py + h);
                    qout.push(ax - es.doc_sx); qout.push(ay - es.doc_sy);
                    qout.push(bx - es.doc_sx); qout.push(by - es.doc_sy);
                    qout.push(cx - es.doc_sx); qout.push(cy - es.doc_sy);
                    qout.push(dx - es.doc_sx); qout.push(dy - es.doc_sy);
                }
                i += 4;
            }
            es.rect_out.resize(mark);
        }
        while n != root && es.nodes[n].next < 0 { n = es.nodes[n].parent; }
        if n == root { break; }
        n = es.nodes[n].next;
    }
}
fn out_quad(es: Es&, x: f64, y: f64, w: f64, h: f64) {
    out(es, "["); out_num(es, x); out(es, ","); out_num(es, y);
    out(es, ","); out_num(es, x + w); out(es, ","); out_num(es, y);
    out(es, ","); out_num(es, x + w); out(es, ","); out_num(es, y + h);
    out(es, ","); out_num(es, x); out(es, ","); out_num(es, y + h); out(es, "]");
}
// Match the inspector's two levels of child text. Use the same shaped
// fragments and fallback choices as drawing, including space glyphs.
fn cdp_fonts(es: Es&, id: i64, n: i64) {
    display_list(es);
    var ids: i64[>..] = [];
    var counts: i64[>..] = [];
    for k in es.dl.len {
        let d = es.dl[k];
        if d.k != 2 { continue; }
        let f = es.frags[d.f];
        if f.k == 2 || f.n == 0 { continue; }
        let q = es.boxes[f.box];
        if q.node < 0 || es.nodes[q.node].kind != NK_TEXT { continue; }
        let parent = es.nodes[q.node].parent;
        if q.node != n && parent != n && (parent < 0 || es.nodes[parent].parent != n) { continue; }
        let face = style_face(es, q.st);
        let join = s_len(es, q.st, X_LETTER_SPACING, 0.0) == 0.0;
        var pos: i64 = f.s;
        while pos < f.s + f.n {
            let shown, _glyph, used, _cp = next_glyph(es, face, pos, f.s + f.n, join);
            pos += used;
            var i: i64 = 0;
            while i < ids.len && es.faces[ids[i]].names != es.faces[shown].names { i += 1; }
            if i == ids.len { ids.push(shown); counts.push(0); }
            counts[i] += 1;
        }
    }
    reply_open(es, id);
    out(es, "{\"fonts\":[");
    for i in ids.len {
        let face = ids[i];
        var family = face_name(es, face, 16);
        if family < 0 { family = face_name(es, face, 1); }
        let ps = face_name(es, face, 6);
        var custom = false;
        for j in es.web_fonts.len {
            let font = es.web_fonts[j];
            if font.live && font.realm == es.shown && font.face >= 0 && es.faces[font.face].at == es.faces[face].at {
                custom = true;
                if family < 0 { family = font.family; }
                break;
            }
        }
        if i > 0 { out(es, ","); }
        out(es, "{\"familyName\":"); out_q(es, family);
        out(es, ",\"postScriptName\":"); out_q(es, ps);
        out(es, ",\"isCustomFont\":"); out_bool(es, custom);
        out(es, ",\"glyphCount\":"); out_int(es, counts[i]); out(es, "}");
    }
    out(es, "]}");
    reply_close(es);
}

recursive fn cdp_dom(es: Es&, id: i64, m: i64, p: Val) -> bool {
    if str_eq_ascii(es, m, "CSS.getEnvironmentVariables") {
        reply_open(es, id);
        out(es, "{\"environmentVariables\":{");
        for j in CSS_ENV_NAMES.len {
            if j > 0 { out(es, ","); }
            out(es, "\""); out(es, CSS_ENV_NAMES[j]); out(es, "\":");
            let val = css_env_value(es, j);
            out_q(es, val);
        }
        out(es, "}}"); reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.getNodeForLocation") {
        let v, ok = hook2(es, "hitTest", param(es, p, "x"), param(es, p, "y"));
        let hit = node_of(es, v);
        if !ok || hit < 0 { reply_error(es, id, "No node found at given location"); return true; }
        reply_open(es, id);
        out(es, "{\"backendNodeId\":"); out_int(es, backend_id(es, hit));
        out(es, ",\"nodeId\":"); out_int(es, backend_id(es, hit)); out(es, "}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.setNodeStackTracesEnabled") {
        es.realms[es.realm].trace_nodes = if param_true(es, p, "enable") { param_num(es, p, "epoch", 1.0) as! i32 } else { 0 };
        reply_empty(es, id);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.getDocument") {
        style_now(es);
        reply_open(es, id);
        out(es, "{\"root\":");
        out_node(es, es.doc, param_num(es, p, "depth", 2.0) as! i64, param_true(es, p, "pierce"));
        out(es, "}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.querySelector") || str_eq_ascii(es, m, "DOM.querySelectorAll") {
        let n = node_param(es, p);
        let sel = param_str(es, p, "selector");
        if n < 0 || sel < 0 { reply_error(es, id, "Could not find node with given id"); return true; }
        let l = sel_compile(es, sel);
        if l < 0 { reply_error(es, id, "DOM Error while querying"); return true; }
        let all = str_eq_ascii(es, m, "DOM.querySelectorAll");
        let mark = es.sel_out.len;
        sel_query(es, n, l, all);
        reply_open(es, id);
        if all {
            out(es, "{\"nodeIds\":[");
            for i in mark..es.sel_out.len { if i > mark { out(es, ","); } out_int(es, backend_id(es, es.sel_out[i])); }
            out(es, "]}");
        } else {
            out(es, "{\"nodeId\":");
            if es.sel_out.len > mark { out_int(es, backend_id(es, es.sel_out[mark])); } else { out(es, "0"); }
            out(es, "}");
        }
        es.sel_out.resize(mark);
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.getFrameOwner") {
        let owner, found = hook1(es, "frameElement", param(es, p, "key"));
        let at = node_of(es, owner);
        if !found || at < 0 { reply_error(es, id, "Frame with the given id was not found."); return true; }
        reply_open(es, id);
        out(es, "{\"backendNodeId\":"); out_int(es, backend_id(es, at)); out(es, ",\"nodeId\":"); out_int(es, backend_id(es, at)); out(es, "}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.enable") || str_eq_ascii(es, m, "DOM.disable") { reply_empty(es, id); return true; }
    // The rest name one node.
    let n = node_param(es, p);
    if n < 0 { reply_error(es, id, "Could not find node with given id"); return true; }
    if str_eq_ascii(es, m, "DOM.getNodeStackTraces") {
        let t = nd_creation_trace(es, n);
        if t < 0 { reply_empty(es, id); return true; }
        reply_open(es, id);
        out(es, "{\"epoch\":"); out_int(es, nd_trace_epoch(es, n));
        out(es, ",\"creation\":{\"callFrames\":[");
        out_frames(es, es.strs[t]);
        out(es, "]}}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "CSS.getPlatformFontsForNode") { cdp_fonts(es, id, n); return true; }
    let matched = str_eq_ascii(es, m, "CSS.getMatchedStylesForNode");
    if matched || str_eq_ascii(es, m, "CSS.getComputedStyleForNode") || str_eq_ascii(es, m, "CSS.getInlineStylesForNode") {
        if es.nodes[n].kind != NK_ELEMENT { reply_error(es, id, "Node is not an element"); return true; }
        let option = if matched { param(es, p, "prefix") } else { v_bool(str_eq_ascii(es, m, "CSS.getInlineStylesForNode")) };
        let result, ok = hook2(es, "inspectStyle", v_node(es, n), option);
        if !ok || result.k != VK_STR { reply_error(es, id, "Could not read style"); return true; }
        reply_open(es, id);
        out_raw(es, result.r);
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.describeNode") {
        style_now(es);
        reply_open(es, id);
        out(es, "{\"node\":");
        out_node(es, n, param_num(es, p, "depth", 0.0) as! i64, param_true(es, p, "pierce"));
        out(es, "}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.requestNode") { reply_open(es, id); out(es, "{\"nodeId\":"); out_int(es, backend_id(es, n)); out(es, "}"); reply_close(es); return true; }
    if str_eq_ascii(es, m, "DOM.resolveNode") {
        es.world = world_of(es, p, "executionContextId");
        reply_open(es, id);
        out(es, "{\"object\":");
        out_remote(es, v_node(es, n), group_of(es, p));
        out(es, "}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.scrollIntoViewIfNeeded") {
        if !node_connected(es, n) { reply_error(es, id, "Node is detached from document"); return true; }
        layout_update(es);
        // display:contents contributes children to its containing box. Use
        // that box for CDP alignment without inventing DOM client rects.
        var target = n;
        while target >= 0 && es.nodes[target].style >= 0 &&
              s_kw(es, es.nodes[target].style, X_DISPLAY) == W_CONTENTS {
            target = es.nodes[target].parent;
        }
        if target < 0 || !node_has_box(es, target) { reply_error(es, id, "Node does not have a layout object"); return true; }
        let o = plain_obj(es);
        put_named(es, o, "ifNeeded", v_bool(true));
        put_named(es, o, "block", v_str(atom(es, "center")));
        put_named(es, o, "inline", v_str(atom(es, "center")));
        hook2(es, "reveal", v_node(es, target), v_obj(o));
        reply_empty(es, id);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.getContentQuads") {
        layout_update(es);
        var qout: f64[>..] = [];
        if n >= 0 { content_quads_collect(es, n, qout); }
        if qout.len == 0 { reply_error(es, id, "Could not compute content quads."); return true; }
        reply_open(es, id);
        out(es, "{\"quads\":[");
        var i: i64 = 0;
        while i + 7 < qout.len {
            if i > 0 { out(es, ","); }
            out(es, "[");
            for k in 8 {
                if k > 0 { out(es, ","); }
                out_num(es, qout[i + k]);
            }
            out(es, "]");
            i += 8;
        }
        out(es, "]}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.getBoxModel") {
        layout_update(es);
        if !node_has_box(es, n) { reply_error(es, id, "Could not compute box model."); return true; }
        let tf = node_tf(es, n);
        let was_flat = es.rect_flat;
        es.rect_flat = true;
        let r = placed_rect(es, n);
        es.rect_flat = was_flat;
        let px = r.x + es.doc_sx;
        let py = r.y + es.doc_sy;
        let e = node_edges(es, n);
        reply_open(es, id);
        out(es, "{\"model\":{\"content\":");
        out_tf_quad(es, tf, px + e.bl + e.pl, py + e.bt + e.pt, r.w - e.bl - e.br - e.pl - e.pr, r.h - e.bt - e.bb - e.pt - e.pb);
        out(es, ",\"padding\":"); out_tf_quad(es, tf, px + e.bl, py + e.bt, r.w - e.bl - e.br, r.h - e.bt - e.bb);
        out(es, ",\"border\":"); out_tf_quad(es, tf, px, py, r.w, r.h);
        out(es, ",\"margin\":"); out_tf_quad(es, tf, px - e.ml, py - e.mt, r.w + e.ml + e.mr, r.h + e.mt + e.mb);
        out(es, ",\"width\":"); out_num(es, r0(r.w)); out(es, ",\"height\":"); out_num(es, r0(r.h));
        out(es, "}}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.focus") { hook1(es, "focus", v_node(es, n)); reply_empty(es, id); return true; }
    if str_eq_ascii(es, m, "DOM.getOuterHTML") { reply_open(es, id); out(es, "{\"outerHTML\":"); out_q(es, html_of(es, n, true, true)); out(es, "}"); reply_close(es); return true; }
    if str_eq_ascii(es, m, "DOM.getAttributes") {
        reply_open(es, id);
        out(es, "{\"attributes\":[");
        var a = es.nodes[n].attr;
        var first = true;
        while a >= 0 { if !first { out(es, ","); } first = false; out_q(es, es.attrs[a].name); out(es, ","); out_q(es, es.attrs[a].val); a = es.attrs[a].next; }
        out(es, "]}");
        reply_close(es);
        return true;
    }
    if str_eq_ascii(es, m, "DOM.setFileInputFiles") { hook2(es, "setFiles", v_node(es, n), param(es, p, "data")); reply_empty(es, id); return true; }
    return false;
}

// Use the very same display list that screenshots and hit testing use.
// Count native operations before rasterization. A box can produce several
// fills, strokes and glyph runs when painted.
fn scene_stats(es: Es&, id: i64) {
    let begin = time_ns();
    display_list(es);
    let ready = time_ns();
    var ops: i64[6] = [0; 6];
    for item in es.dl {
        if item.k < 6 { ops[item.k] += 1; }
    }
    let end = time_ns();
    reply_open(es, id);
    out(es, "{\"seq\":"); out_int(es, es.dom_ver);
    out(es, ",\"scrollX\":"); out_num(es, es.doc_sx);
    out(es, ",\"scrollY\":"); out_num(es, es.doc_sy);
    out(es, ",\"prepMs\":"); out_num(es, ((ready - begin) as f64) / 1000000.0);
    out(es, ",\"recordMs\":"); out_num(es, ((end - ready) as f64) / 1000000.0);
    out(es, ",\"stats\":{\"opCount\":"); out_int(es, es.dl.len);
    out(es, ",\"opsByKind\":{\"box\":"); out_int(es, ops[1]);
    out(es, ",\"fragment\":"); out_int(es, ops[2]);
    out(es, ",\"transform\":"); out_int(es, ops[3]);
    out(es, ",\"effect\":"); out_int(es, ops[4]);
    out(es, ",\"tableBorder\":"); out_int(es, ops[5]);
    out(es, "},\"viewportWidth\":"); out_num(es, es.vw);
    out(es, ",\"viewportHeight\":"); out_num(es, es.vh);
    out(es, "}}"); reply_close(es);
}

// ----------------------------------------------------------------- dispatch
fn set_layout_mode(es: Es&, off: bool) {
    if es.realms[es.realm].layout_off == off { return; }
    es.realms[es.realm].layout_off = off;
    es.style_ver = -1;
    es.sd_full = true;
    es.layout_ver = -1;
    es.raster_ver = -1;
    es.dl_ver = -1;
    es.flow_checked = false;
    es.placement_pending = false;
}
recursive fn capture_frame(es: Es&) -> i64 {
    let frame, ok = hook0(es, "captureFrame");
    if ok && frame.k == VK_NUM { return frame.n as! i64; }
    return 0;
}
recursive fn cdp_call(es: Es&, id: i64, m: i64, p: Val) {
    if str_eq_ascii(es, m, "Kitesurf.setLayoutMode") {
        set_layout_mode(es, param_true(es, p, "off"));
        reply_empty(es, id);
        return;
    }
    if es.realms[es.realm].layout_off && (str_eq_ascii(es, m, "Page.captureScreenshot") || str_eq_ascii(es, m, "Page.printToPDF") || str_eq_ascii(es, m, "Host.print")) {
        reply_error(es, id, "Rendering requires full layout");
        return;
    }
    if str_eq_ascii(es, m, "Runtime.callFunctionOn") || str_eq_ascii(es, m, "Runtime.evaluate") ||
       str_eq_ascii(es, m, "Runtime.compileScript") || str_eq_ascii(es, m, "Runtime.runScript") {
        es.debug_eval = true;
        if es.realms[es.realm].debug_mask != 0 {
            es.debug_silent = param_true(es, p, "disableBreaks") || param_true(es, p, "silent");
            es.debug_script = param_num(es, p, "debugScript", 0.0) as! i64;
        }
        if str_eq_ascii(es, m, "Runtime.callFunctionOn") { cdp_call_function(es, id, p); }
        else if str_eq_ascii(es, m, "Runtime.evaluate") { cdp_evaluate(es, id, p); }
        else if str_eq_ascii(es, m, "Runtime.compileScript") { cdp_compile_script(es, id, p); }
        else { cdp_run_script(es, id, p); }
        es.debug_eval = false;
        es.debug_silent = false;
        es.debug_script = 0;
        return;
    }
    if str_eq_ascii(es, m, "Runtime.getProperties") { cdp_get_properties(es, id, p); return; }
    if str_eq_ascii(es, m, "Runtime.releaseObject") {
        let i = handle_index(es, param_str(es, p, "objectId"));
        if i >= 0 { es.handles[i] = v_undef(); es.handle_group[i] = -2; }
        reply_empty(es, id);
        return;
    }
    if str_eq_ascii(es, m, "Runtime.releaseObjectGroup") {
        let g = group_of(es, p);
        for i in es.handles.len { if es.handle_group[i] == g { es.handles[i] = v_undef(); es.handle_group[i] = -2; } }
        reply_empty(es, id);
        return;
    }
    if str_eq_ascii(es, m, "Runtime.addBinding") { add_binding(es, p); reply_empty(es, id); return; }
    if str_eq_ascii(es, m, "Runtime.awaitPromise") {
        let source = handle_index(es, param_str(es, p, "promiseObjectId"));
        if source < 0 { reply_error(es, id, "Could not find promise with given id"); return; }
        es.world = es.handle_worlds[source];
        reply_value(es, id, es.handles[source], true, param_true(es, p, "returnByValue"), true, es.handle_group[source], param_true(es, p, "generatePreview"));
        return;
    }
    if str_eq_ascii(es, m, "Runtime.globalLexicalScopeNames") {
        let w = world_of(es, p, "executionContextId");
        reply_open(es, id);
        out(es, "{\"names\":[");
        var first = true;
        for lk in es.env_gkeys {
            if (lk >> 40) != w || !es.global_lex.contains(lk) { continue; }
            if !first { out(es, ","); }
            first = false;
            out_q(es, lk & 0xffffffffff);
        }
        out(es, "]}");
        reply_close(es);
        return;
    }
    if str_eq_ascii(es, m, "Input.dispatchMouseEvent") { hook1(es, "mouse", p); reply_empty(es, id); return; }
    if str_eq_ascii(es, m, "Input.dispatchKeyEvent") { hook1(es, "key", p); reply_empty(es, id); return; }
    if str_eq_ascii(es, m, "Input.insertText") { hook1(es, "insertText", param(es, p, "text")); reply_empty(es, id); return; }
    if str_eq_ascii(es, m, "Input.dispatchTouchEvent") { hook1(es, "touch", p); reply_empty(es, id); return; }
    if str_eq_ascii(es, m, "Input.synthesizeTapGesture") {
        put_named(es, p.r, "button", v_str(atom(es, "left")));
        for k in 3 {
            var t: const u8[:] = "mouseMoved";
            if k == 1 { t = "mousePressed"; }
            else if k == 2 { t = "mouseReleased"; }
            put_prop(es, p.r, atom(es, "type"), v_str(atom(es, t)), PF_DEFAULT);
            put_prop(es, p.r, atom(es, "clickCount"), v_int(1), PF_DEFAULT);
            hook1(es, "mouse", p);
        }
        reply_empty(es, id);
        return;
    }
    if str_eq_ascii(es, m, "Emulation.setDeviceMetricsOverride") { set_viewport(es, p); hook0(es, "resized"); reply_empty(es, id); return; }
    if str_eq_ascii(es, m, "Emulation.setScriptExecutionDisabled") {
        es.hp_scripting = !param_true(es, p, "value");
        hook1(es, "disableScripts", v_bool(!es.hp_scripting));
        dom_touch(es);
        reply_empty(es, id); return;
    }
    if str_eq_ascii(es, m, "Page.setFontFamilies") {
        set_font_families(es, param(es, p, "fontFamilies"));
        reply_empty(es, id); return;
    }
    if str_eq_ascii(es, m, "Emulation.setEmulatedMedia") { set_media(es, p); reply_empty(es, id); return; }
    if str_eq_ascii(es, m, "Emulation.setDefaultBackgroundColorOverride") {
        let c = param(es, p, "color");
        es.clear_back = c.k == VK_OBJ && param_num(es, c, "a", 1.0) == 0.0;
        reply_empty(es, id);
        return;
    }
    if str_eq_ascii(es, m, "Page.getLayoutMetrics") { cdp_layout_metrics(es, id); return; }
    if str_eq_ascii(es, m, "Page.captureScreenshot") {
        let viewport = param(es, p, "castViewport");
        // Check for pending images in the same turn as a live capture.
        if viewport.k == VK_OBJ && param_true(es, p, "checkImages") {
            let pending, ok = hook0(es, "captureImages");
            if ok && truthy(es, pending) {
                reply_open(es, id); out(es, "{\"pendingImages\":true}"); reply_close(es);
                return;
            }
        }
        if viewport.k != VK_OBJ {
            let _, _ = hook0(es, "captureFlush");
        }
        var caret = v_undef();
        if es.focus >= 0 {
            let v, ok = hook0(es, "captureCaret");
            if ok { caret = v; }
        }
        cdp_screenshot(es, id, p, caret);
        return;
    }
    if str_eq_ascii(es, m, "Page.printToPDF") { cdp_pdf(es, id, p, v_undef()); return; }
    if str_eq_ascii(es, m, "Host.print") { cdp_pdf(es, id, param(es, p, "paper"), p); return; }
    if str_eq_ascii(es, m, "Kitesurf.disposeRenderer") {
        release_raster(es);
        reply_empty(es, id);
        return;
    }
    if str_eq_ascii(es, m, "Kitesurf.markPaintDamage") {
        damage_mark(es);
        reply_empty(es, id);
        return;
    }
    if str_eq_ascii(es, m, "Kitesurf.getPaintDamageSince") {
        let skip = node_param(es, p);
        damage_read(es, id, skip);
        return;
    }
    if str_eq_ascii(es, m, "Kitesurf.getSceneStats") { scene_stats(es, id); return; }
    if str_eq_ascii(es, m, "Kitesurf.setControlValue") {
        let n = node_param(es, p);
        let change, ok = hook2(es, "setControlValue", v_node(es, n), param(es, p, "value"));
        if !ok { reply_error(es, id, "Could not set control value"); return; }
        reply_open(es, id);
        out(es, "{\"changed\":"); out_bool(es, truthy(es, param(es, change, "changed")));
        let value = param(es, change, "value");
        if value.k == VK_STR { out(es, ",\"value\":"); out_q(es, value.r); }
        let error = param(es, change, "error");
        if error.k == VK_STR { out(es, ",\"error\":"); out_q(es, error.r); }
        out(es, "}"); reply_close(es);
        return;
    }
    if str_eq_ascii(es, m, "Host.call") {
        let r, ok = hook1(es, "hostCall", p);
        reply_open(es, id);
        out(es, "{\"json\":");
        if ok && r.k == VK_STR { out_q(es, r.r); } else { out(es, "null"); }
        out(es, "}");
        reply_close(es);
        return;
    }
    if str_eq_ascii(es, m, "Page.traverse") { let r, ok = hook1(es, "traverse", param(es, p, "delta")); reply_open(es, id); out(es, "{\"done\":"); out_bool(es, truthy(es, r)); out(es, "}"); reply_close(es); return; }
    if str_eq_ascii(es, m, "Page.setDocumentContent") {
        let doc = v_node(es, es.doc);
        let h = param(es, p, "html");
        let w, ok = get_named(es, doc, "write");
        let o, ok2 = get_named(es, doc, "open");
        let _k = ok && ok2;
        call0(es, o, doc);
        let w2, ok3 = get_named(es, doc, "write");
        if ok3 { call1(es, w2, doc, h); }
        let c, ok4 = get_named(es, doc, "close");
        if ok4 { call0(es, c, doc); }
        let _w = w;
        reply_empty(es, id);
        return;
    }
    let st = es.strs[m];
    if st.len > 9 && str_starts_ascii(es, m, "Debugger.") { if cdp_debug_call(es, id, m, p, false) { return; } }
    if st.len > 4 && (str_starts_ascii(es, m, "DOM.") || str_starts_ascii(es, m, "CSS.")) { if cdp_dom(es, id, m, p) { return; } }
    if st.len > 7 && str_ends_ascii(es, m, ".enable") || str_ends_ascii(es, m, ".disable") { reply_empty(es, id); return; }
    var b: u8[>..] = [];
    b.append("'");
    str_utf8(es, m, b);
    b.append("' wasn't found");
    out(es, "{\"id\":"); out_int(es, id); out(es, ",\"error\":{\"code\":-32601,\"message\":");
    out_bytes_q(es, b[..]);
    out(es, "}}\n");
}
fn str_starts_ascii(es: const Es&, s: i64, p: const u8[:]) -> bool {
    let st = es.strs[s];
    if st.len < p.len { return false; }
    for c, i in p { if es.units[st.start + i] as i64 != c as i64 { return false; } }
    return true;
}
fn str_ends_ascii(es: const Es&, s: i64, p: const u8[:]) -> bool {
    let st = es.strs[s];
    if st.len < p.len { return false; }
    for c, i in p { if es.units[st.start + st.len - p.len + i] as i64 != c as i64 { return false; } }
    return true;
}
recursive fn add_binding(es: Es&, binding: Val) {
    // Older pipe clients send only a name. CDP can request a particular
    // isolated context, which must own the binding and receive its events.
    var name: i64 = binding.r;
    var offset: i64 = 0;
    if binding.k != VK_STR {
        name = param_str(es, binding, "name");
        offset = param_num(es, binding, "world", 0.0) as! i64;
    }
    if name < 0 { return; }
    let k = intern(es, name);
    let f = make_native_anon(es, 1499, 1);
    es.objs[f].b = k;
    if offset > 0 { ensure_world(es, es.realm, offset); }
    let r = es.realms[es.realm];
    es.objs[f].c = r.ctx + offset;
    let target = if offset > 0 { world_iso(es, world_make(es.realm, offset)) } else { r.global };
    put_prop(es, target, k, v_obj(f), PF_DEFAULT);
}
recursive fn set_viewport(es: Es&, p: Val) {
    let w = param_num(es, p, "width", 0.0);
    let h = param_num(es, p, "height", 0.0);
    let d = param_num(es, p, "deviceScaleFactor", 0.0);
    // A hidden child frame can really have a zero-sized viewport.
    // An ordinary CDP override with a zero dimension leaves it alone.
    let z = param_num(es, p, "frameZoom", 0.0);
    if z > 0.0 {
        es.realms[es.shown].frame_zoom = z;
        es.realms[es.shown].frame_hidden = param_true(es, p, "frameHidden");
    }
    if w > 0.0 || w == 0.0 && z > 0.0 { es.vw = w; }
    if h > 0.0 || h == 0.0 && z > 0.0 { es.vh = h; }
    if d > 0.0 && d != es.dpr {
        es.dpr = d;
        // The same CSS image-set may now select another resource.
        es.css_img_seen.clear();
    }
    es.mobile = param_true(es, p, "mobile");
    touch_shown(es);
}
// The shell uses the bundled Courier-compatible face by default.
// A client requesting "Monospace" selects the system generic instead.
recursive fn configured_family(es: Es&, p: Val, key: const u8[:], fallback: i64) -> i64 {
    let name = param_str(es, p, key);
    if name < 0 { return fallback; }
    var text: u8[>..] = [];
    str_utf8(es, str_lower_ascii(es, name), text);
    if (text.len == 9 && has_sub(text[..], "monospace")) || (text.len == 0 && fallback == 2) { return FAMILY_SYSTEM_MONO; }
    let family = family_word(text[..]);
    return if family < 0 { fallback } else { family };
}
recursive fn set_font_families(es: Es&, p: Val) {
    if p.k != VK_OBJ { return; }
    let fixed = configured_family(es, p, "fixed", 2);
    let serif = configured_family(es, p, "serif", 1);
    let sans = configured_family(es, p, "sansSerif", 0);
    let standard = configured_family(es, p, "standard", 1);
    let cursive = configured_family(es, p, "cursive", 1);
    let fantasy = configured_family(es, p, "fantasy", 1);
    let math = configured_family(es, p, "math", 1);
    if fixed == es.generic_fixed && serif == es.generic_serif && sans == es.generic_sans &&
       standard == es.generic_standard && cursive == es.generic_cursive && fantasy == es.generic_fantasy &&
       math == es.generic_math { return; }
    es.generic_standard = standard;
    es.generic_cursive = cursive;
    es.generic_fantasy = fantasy;
    es.generic_math = math;
    es.generic_fixed = fixed;
    es.generic_serif = serif;
    es.generic_sans = sans;
    fonts_changed(es);
    dom_touch(es);
}
recursive fn set_media(es: Es&, p: Val) {
    let m = param_str(es, p, "media");
    var media_type: i64 = -1;
    var print = false;
    if m >= 0 && es.strs[m].len > 0 {
        let s = es.strs[m];
        let u0 = es.units.len;
        for i in s.len { es.units.push(ascii_lower(es.units[s.start + i] as i64) as! u16); }
        media_type = intern(es, str_from_tail(es, u0));
        print = str_eq_ascii(es, media_type, "print");
    }
    var dark = false;
    var reduced = false;
    var contrast: i64 = 0;
    var forced_colors = false;
    var reduced_transparency = false;
    var inverted_colors = false;
    let f = param(es, p, "features");
    if f.k == VK_OBJ {
        for i in es.objs[f.r].el_len {
            let e = el_get(es, f.r, i);
            let n = param_str(es, e, "name");
            let v = param_str(es, e, "value");
            if n < 0 || v < 0 { continue; }
            if str_eq_ascii(es, n, "prefers-color-scheme") { dark = str_eq_ascii(es, v, "dark"); }
            else if str_eq_ascii(es, n, "prefers-reduced-motion") { reduced = str_eq_ascii(es, v, "reduce"); }
            else if str_eq_ascii(es, n, "prefers-contrast") {
                if str_eq_ascii(es, v, "more") { contrast = 1; }
                else if str_eq_ascii(es, v, "less") { contrast = 2; }
                else if str_eq_ascii(es, v, "custom") { contrast = 3; }
                else { contrast = 0; }
            }
            else if str_eq_ascii(es, n, "forced-colors") { forced_colors = str_eq_ascii(es, v, "active"); }
            else if str_eq_ascii(es, n, "prefers-reduced-transparency") { reduced_transparency = str_eq_ascii(es, v, "reduce"); }
            else if str_eq_ascii(es, n, "inverted-colors") { inverted_colors = str_eq_ascii(es, v, "inverted"); }
        }
    }
    es.media_type = media_type;
    es.print = print;
    es.dark = dark;
    es.reduced = reduced;
    es.contrast = contrast;
    es.forced_colors = forced_colors;
    es.reduced_transparency = reduced_transparency;
    es.inverted_colors = inverted_colors;
    for i in es.realms.len {
        es.realms[i].media_type = media_type;
        es.realms[i].print = print;
        es.realms[i].dark = dark;
        es.realms[i].reduced = reduced;
        es.realms[i].contrast = contrast;
        es.realms[i].forced_colors = forced_colors;
        es.realms[i].reduced_transparency = reduced_transparency;
        es.realms[i].inverted_colors = inverted_colors;
    }
    dom_touch(es);
}
fn cdp_layout_metrics(es: Es&, id: i64) {
    layout_update(es);
    reply_open(es, id);
    out(es, "{");
    for k in 2 {
        if k == 1 { out(es, ","); }
        var a: const u8[:] = "\"layoutViewport\"";
        var b: const u8[:] = "\"visualViewport\"";
        var c: const u8[:] = "\"contentSize\"";
        if k == 1 { a = "\"cssLayoutViewport\""; b = "\"cssVisualViewport\""; c = "\"cssContentSize\""; }
        out(es, a); out(es, ":{\"pageX\":"); out_num(es, floor(es.doc_sx)); out(es, ",\"pageY\":"); out_num(es, floor(es.doc_sy));
        out(es, ",\"clientWidth\":"); out_num(es, es.vw); out(es, ",\"clientHeight\":"); out_num(es, es.vh); out(es, "},");
        out(es, b); out(es, ":{\"offsetX\":0,\"offsetY\":0,\"pageX\":"); out_num(es, es.doc_sx); out(es, ",\"pageY\":"); out_num(es, es.doc_sy);
        out(es, ",\"clientWidth\":"); out_num(es, es.vw); out(es, ",\"clientHeight\":"); out_num(es, es.vh); out(es, ",\"scale\":1,\"zoom\":1},");
        out(es, c); out(es, ":{\"x\":0,\"y\":0,\"width\":"); out_num(es, max(es.vw, es.doc_w)); out(es, ",\"height\":"); out_num(es, max(es.vh, es.doc_h)); out(es, "}");
    }
    out(es, "}");
    reply_close(es);
}
