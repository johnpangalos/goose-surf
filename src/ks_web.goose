// Native primitives behind the web platform prelude (web.js). They hang off
// one hidden object that only the prelude sees.
import ks_dom;
import ks_image;
import ks_html;
import ks_sel;
import os;

fn host_init(es: Es&) { tags_init(es); }
fn host_now_ms(es: Es&) -> f64 { return floor((time_ns() as f64) / 1000000.0); }

const PK_HTML_DEFAULT: i64 = -1;
const PK_SVG: i64 = -2;
const PK_OTHER: i64 = -3;
const PK_SHADOW: i64 = -4;
// -(10 + kind) for non-elements

// The JS wrapper object of a node.
fn node_wrap(es: Es&, n: i64) -> i64 {
    if es.nodes[n].wrap >= 0 { return es.nodes[n].wrap; }
    let d = es.nodes[n];
    var key = -(10 + d.kind);
    if d.kind == NK_ELEMENT {
        key = PK_OTHER;
        if d.ns == 1 { key = PK_SVG; }
        if d.ns == 0 {
            key = d.name;
            if !es.protos.contains(key) { key = PK_HTML_DEFAULT; }
        }
    }
    if d.kind == NK_FRAGMENT && d.host >= 0 { key = PK_SHADOW; }
    var proto = P_OBJECT;
    let hit = es.protos.get(key);
    if hit { proto = hit; }
    let o = obj_new(es, proto, OC_NODE);
    es.objs[o].a = n;
    es.nodes[n].wrap = o;
    return o;
}
fn v_node(es: Es&, n: i64) -> Val {
    if n < 0 { return v_null(); }
    return v_obj(node_wrap(es, n));
}
fn node_of(es: const Es&, v: Val) -> i64 {
    if v.k == VK_OBJ && es.objs[v.r].cls == OC_NODE { return es.objs[v.r].a; }
    return -1;
}
fn node_list(es: Es&, mark: i64) -> Val {
    let a = array_new(es);
    for i in mark..es.sel_out.len { el_push(es, a, v_node(es, es.sel_out[i])); }
    es.sel_out.resize(mark);
    return v_obj(a);
}
fn v_str_or_null(id: i64) -> Val { if id < 0 { return v_null(); } return v_str(id); }

fn web_fn(es: Es&, o: i64, name: const u8[:], id: i64) { def_fn(es, o, name, id, 0); }

fn native_bytes_install(es: Es&, o: i64) {
    web_fn(es, o, "buffer", 1464);
    web_fn(es, o, "bufferLength", 1465);
    web_fn(es, o, "typed", 1466);
    web_fn(es, o, "typedInfo", 1467);
    web_fn(es, o, "bytesCopy", 1468);
    web_fn(es, o, "bytesGet", 1469);
    web_fn(es, o, "bytesSet", 1470);
    web_fn(es, o, "latin1", 1471);
    web_fn(es, o, "unlatin1", 1472);
    web_fn(es, o, "bufferInfo", 1500);
    web_fn(es, o, "bufferMark", 1501);
    web_fn(es, o, "bufferResize", 1502);
    web_fn(es, o, "detach", 1503);
    web_fn(es, o, "move", 1504);
    web_fn(es, o, "classOf", 1505);
    web_fn(es, o, "checkpoint", 1506);
}
fn module_value(es: Es&, t: i64) -> i64 {
    let out = array_new(es);
    let f = make_closure(es, t, -1);
    el_push(es, out, v_obj(f));
    var at: i64 = 0;
    for part in 3 {
        var width: i64 = 2;
        if part == 2 { width = 3; }
        let l = array_new(es);
        let n = es.mod_out[at];
        at += 1;
        for i in n {
            let row = array_new(es);
            for j in width {
                let x = es.mod_out[at];
                at += 1;
                // request numbers, and the rest strings
                let number = (part == 1 && j == 0) || (part == 2 && j == 1);
                if number { el_push(es, row, v_int(x)); }
                else if x < 0 { el_push(es, row, v_null()); }
                else { el_push(es, row, v_str(x)); }
            }
            el_push(es, l, v_obj(row));
        }
        el_push(es, out, v_obj(l));
    }
    el_push(es, out, v_bool(es.mod_out[at] == 1));
    return out;
}
// A string's UTF-8 bytes as a string with one unit per byte, and back.
fn utf8_of(es: Es&, t: i64) -> i64 {
    var b: u8[>..] = [];
    str_utf8(es, t, b);
    let start = es.units.len;
    for c in b { es.units.push(c as u16); }
    return str_from_tail(es, start);
}
fn text_of_utf8(es: Es&, t: i64) -> i64 {
    let s = es.strs[t];
    var b: u8[>..] = [];
    for i in s.len { b.push((es.units[s.start + i] & 255) as! u8); }
    return str_new(es, b[..]);
}
fn web_init(es: Es&) {
    let o = plain_obj(es);
    put_prop(es, es.global, atom(es, "__ks"), v_obj(o), PF_HIDDEN);
    web_fn(es, o, "proto", 1400);
    web_fn(es, o, "create", 1401);
    web_fn(es, o, "kind", 1402);
    web_fn(es, o, "name", 1403);
    web_fn(es, o, "ns", 1404);
    web_fn(es, o, "parent", 1405);
    web_fn(es, o, "first", 1406);
    web_fn(es, o, "last", 1407);
    web_fn(es, o, "next", 1408);
    web_fn(es, o, "prev", 1409);
    web_fn(es, o, "data", 1410);
    web_fn(es, o, "setData", 1411);
    web_fn(es, o, "insert", 1412);
    web_fn(es, o, "remove", 1413);
    web_fn(es, o, "attr", 1414);
    web_fn(es, o, "setAttr", 1415);
    web_fn(es, o, "delAttr", 1416);
    web_fn(es, o, "attrNames", 1417);
    web_fn(es, o, "text", 1418);
    web_fn(es, o, "clone", 1419);
    web_fn(es, o, "contains", 1420);
    web_fn(es, o, "order", 1421);
    web_fn(es, o, "html", 1422);
    web_fn(es, o, "parse", 1423);
    web_fn(es, o, "query", 1424);
    web_fn(es, o, "matches", 1425);
    web_fn(es, o, "content", 1426);
    web_fn(es, o, "shadow", 1427);
    web_fn(es, o, "hostOf", 1428);
    web_fn(es, o, "connected", 1429);
    web_fn(es, o, "root", 1430);
    web_fn(es, o, "value", 1431);
    web_fn(es, o, "setValue", 1432);
    web_fn(es, o, "state", 1433);
    web_fn(es, o, "setState", 1434);
    web_fn(es, o, "focus", 1435);
    web_fn(es, o, "hover", 1436);
    web_fn(es, o, "document", 1437);
    web_fn(es, o, "isNode", 1438);
    web_fn(es, o, "kids", 1439);
    web_fn(es, o, "post", 1440);
    web_fn(es, o, "run", 1441);
    web_fn(es, o, "decodeImage", 1474);
    web_fn(es, o, "showImage", 1475);
    web_fn(es, o, "module", 1473);
    web_fn(es, o, "disabled", 1442);
    web_fn(es, o, "hooks", 1443);
    web_fn(es, o, "closest", 1444);
    web_fn(es, o, "parseOpen", 1445);
    web_fn(es, o, "feed", 1446);
    web_fn(es, o, "rest", 1447);
    web_fn(es, o, "parseEnd", 1448);
    web_fn(es, o, "seen", 1449);
    web_fn(es, o, "version", 1480);
    web_fn(es, o, "attrs", 1481);
    web_fn(es, o, "attrNS", 1482);
    web_fn(es, o, "setNS", 1483);
    web_fn(es, o, "doctype", 1484);
    web_fn(es, o, "quirks", 1485);
    web_fn(es, o, "list", 1486);
    web_fn(es, o, "count", 1487);
    web_fn(es, o, "putAttr", 1488);
    web_fn(es, o, "dropAttr", 1489);
    web_fn(es, o, "rect", 1450);
    web_fn(es, o, "hit", 1451);
    web_fn(es, o, "style", 1452);
    web_fn(es, o, "metrics", 1453);
    web_fn(es, o, "scrollTo", 1454);
    web_fn(es, o, "rects", 1455);
    web_fn(es, o, "viewport", 1456);
    web_fn(es, o, "media", 1457);
    web_fn(es, o, "motion", 1476);
    web_fn(es, o, "animate", 1477);
    web_fn(es, o, "keyframes", 1478);
    web_fn(es, o, "longhands", 1479);
    web_fn(es, o, "innerText", 1458);
    web_fn(es, o, "supports", 1459);
    web_fn(es, o, "touch", 1460);
    web_fn(es, o, "rangeRect", 1461);
    web_fn(es, o, "utf8", 1462);
    web_fn(es, o, "unutf8", 1463);
    native_bytes_install(es, o);
}

// String argument as an id (already a string in every prelude call).
recursive fn web_str(es: Es&, v: Val) -> i64 {
    if v.k == VK_STR { return v.r; }
    let s, ok = to_string(es, v);
    if !ok { es.exc = v_undef(); return A_EMPTY; }
    return s;
}

recursive fn native_host(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    if id >= 1490 && id < 1500 { return native_page(es, id, f, this, ab, argc); }
    let a0 = arg(es, ab, argc, 0);
    let a1 = arg(es, ab, argc, 1);
    let a2 = arg(es, ab, argc, 2);
    if id == 1460 { dom_touch(es); return v_undef(), true; }
    if (id >= 1464 && id <= 1472) || (id >= 1500 && id <= 1505) { return native_bytes(es, id, ab, argc); }
    if id == 1506 { // checkpoint(): microtasks run when none of the page's code is on the stack
        for i in es.fp { if es.frames[i].tmpl >= es.quiet_tmpls { return v_undef(), true; } }
        run_microtasks(es);
        return v_undef(), true;
    }
    if id == 1474 { // decodeImage(bytes, image to write over): [image, width, height] or null
        let t = web_str(es, a0);
        let s = es.strs[t];
        es.isrc.clear();
        for i in s.len { es.isrc.push((es.units[s.start + i] & 255) as! u8); }
        var reuse: i64 = -1;
        if a1.k == VK_NUM { reuse = a1.n as! i64; }
        let img = image_decode(es, reuse);
        es.isrc.clear(); es.idat.clear(); es.itmp.clear();
        if img < 0 { return v_null(), true; }
        let l = array_new(es);
        el_push(es, l, v_int(img)); el_push(es, l, v_int(es.imgs[img].w)); el_push(es, l, v_int(es.imgs[img].h));
        return v_obj(l), true;
    }
    if id == 1475 { // showImage(element, image)
        let n = node_of(es, a0);
        if n >= 0 { es.node_img.insert(n, a1.n as! i64); }
        return v_undef(), true;
    }
    if id == 1473 {
        // module(source): [function, requests, imports, exports, async], see
        // compile_module_source
        let sid = web_str(es, a0);
        let start = es.src.len;
        let su = es.strs[sid];
        units_to_utf8(es.src, es.units[su.start..su.start + su.len]);
        let end = es.src.len;
        let t = compile_module_source(es, start, end);
        if t < 0 { return v_undef(), false; }
        return v_obj(module_value(es, t)), true;
    }
    if id == 1445 { html_open(es, node_of(es, a0)); es.doc_quirks = false; return v_undef(), true; }
    if id == 1462 { let t = web_str(es, a0); return v_str(utf8_of(es, t)), true; }
    if id == 1463 { let t = web_str(es, a0); return v_str(text_of_utf8(es, t)), true; }
    if id == 1446 { // feed(html, final): the script to run next, or null
        let s = html_feed(es, web_str(es, a0), truthy(es, a1));
        return v_node(es, s), true;
    }
    if id == 1447 { // rest(): the source feed left
        let start = es.units.len;
        let id2 = es.strs.len;
        es.strs.push(Str { start: es.h.pos, len: es.h.end - es.h.pos });
        return v_str(id2), true;
    }
    if id == 1448 { h_eof(es); h_close(es); return v_undef(), true; }
    if id == 1449 {
        let l = array_new(es);
        for i in es.hp_seen.len { el_push(es, l, v_node(es, es.hp_seen[i])); }
        es.hp_seen.clear();
        return v_obj(l), true;
    }
    if id == 1480 { return v_int(es.dom_ver), true; }
    if id == 1485 { if a0.k == VK_BOOL { es.doc_quirks = truthy(es, a0); dom_touch(es); } return v_bool(es.doc_quirks), true; }
    if id == 1486 { // list(array, prototype): the array's elements in an object that is no array
        if a0.k != VK_OBJ || a1.k != VK_OBJ { return v_undef(), true; }
        let o = obj_new(es, a1.r, OC_ARGUMENTS);
        let k = es.objs[a0.r].el_len;
        el_reserve(es, o, k);
        let s = es.objs[o].el_start;
        let from = es.objs[a0.r].el_start;
        for i in k { es.els[s + i] = es.els[from + i]; }
        es.objs[o].el_len = k;
        return v_obj(o), true;
    }
    if id == 1487 { if a0.k == VK_OBJ { return v_int(es.objs[a0.r].el_len), true; } return v_int(0), true; }
    if id == 1488 || id == 1489 {
        let n = node_of(es, a0);
        if n < 0 { throw_type(es, "Illegal invocation"); return v_undef(), false; }
        if id == 1488 { // putAttr(n, name, value, namespace, local name)
            let nm = intern(es, web_str(es, a1));
            let vl = web_str(es, a2);
            let nsv = arg(es, ab, argc, 3).n as! i64;
            let lo = intern(es, web_str(es, arg(es, ab, argc, 4)));
            attr_put(es, n, nm, vl, nsv, lo);
            return v_undef(), true;
        }
        // dropAttr(n, namespace, local name)
        attr_drop(es, n, a1.n as! i64, intern(es, web_str(es, a2)));
        return v_undef(), true;
    }
    if id >= 1481 && id <= 1484 {
        let n = node_of(es, a0);
        if n < 0 { throw_type(es, "Illegal invocation"); return v_undef(), false; }
        if id == 1481 { // attrs(n): name, local name, namespace and value of each
            let l = array_new(es);
            var a = es.nodes[n].attr;
            while a >= 0 {
                let d = es.attrs[a];
                el_push(es, l, v_str(d.name));
                if d.local >= 0 { el_push(es, l, v_str(d.local)); } else { el_push(es, l, v_str(d.name)); }
                el_push(es, l, v_int(d.ns));
                el_push(es, l, v_str(d.val));
                a = d.next;
            }
            return v_obj(l), true;
        }
        if id == 1482 { // attrNS(n, name, namespace, local name)
            let at = attr_find(es, n, intern(es, web_str(es, a1)));
            if at >= 0 {
                es.attrs[at].ns = a2.n as! i64;
                let lo = intern(es, web_str(es, arg(es, ab, argc, 3)));
                if lo != es.attrs[at].name { es.attrs[at].local = lo; }
            }
            return v_undef(), true;
        }
        if id == 1483 { es.nodes[n].ns = a1.n as! i64; return v_undef(), true; }
        // doctype(n, public id, system id)
        if a1.k == VK_STR { es.nodes[n].data = a1.r; es.nodes[n].value = a2.r; }
        let l = array_new(es);
        if es.nodes[n].data >= 0 { el_push(es, l, v_str(es.nodes[n].data)); } else { el_push(es, l, v_str(A_EMPTY)); }
        if es.nodes[n].value >= 0 { el_push(es, l, v_str(es.nodes[n].value)); } else { el_push(es, l, v_str(A_EMPTY)); }
        return v_obj(l), true;
    }
    if id >= 1450 { return native_layout(es, id, a0, a1, a2); }
    if id == 1400 {
        var key: i64 = 0;
        if a0.k == VK_STR { key = intern(es, a0.r); } else { key = a0.n as! i64; }
        if es.protos.contains(key) { es.protos.update(key, a1.r) { it = a1.r; }; } else { es.protos.insert(key, a1.r); }
        return v_undef(), true;
    }
    if id == 1401 {
        let kind = a0.n as! i64;
        var name: i64 = -1;
        if a1.k == VK_STR { name = intern(es, a1.r); }
        else if kind == NK_TEXT { name = atom(es, "#text"); }
        else if kind == NK_COMMENT { name = atom(es, "#comment"); }
        else if kind == NK_DOCUMENT { name = atom(es, "#document"); }
        else { name = atom(es, "#document-fragment"); }
        let n = node_new(es, kind, name);
        if a2.k == VK_NUM { es.nodes[n].ns = a2.n as! i64; }
        if kind == NK_TEXT || kind == NK_COMMENT || kind == 4 || kind == 7 { es.nodes[n].data = A_EMPTY; }
        return v_node(es, n), true;
    }
    if id == 1435 {
        if a0.k == VK_NULL { es.focus = -1; dom_touch(es); }
        else if a0.k == VK_OBJ { es.focus = node_of(es, a0); dom_touch(es); }
        if es.focus >= 0 && !node_connected(es, es.focus) { es.focus = -1; }
        return v_node(es, es.focus), true;
    }
    if id == 1436 { let h = node_of(es, a0); if h != es.hover { es.hover = h; dom_touch(es); } return v_undef(), true; }
    if id == 1437 { return v_node(es, es.doc), true; }
    if id == 1438 { return v_bool(node_of(es, a0) >= 0), true; }
    if id == 1440 { host_post(es, web_str(es, a0), web_str(es, a1)); return v_undef(), true; }
    if id == 1441 {
        // run(source): evaluate as a global script
        let sid = web_str(es, a0);
        let start = es.src.len;
        let su = es.strs[sid];
        units_to_utf8(es.src, es.units[su.start..su.start + su.len]);
        let end = es.src.len;
        return eval_source(es, start, end, 1);
    }
    if id == 1443 { if a0.k == VK_OBJ { es.hooks = a0.r; } return v_undef(), true; }

    // Everything below takes a node first.
    let n = node_of(es, a0);
    if n < 0 { throw_type(es, "Illegal invocation"); return v_undef(), false; }
    match id {
        1402 => { return v_int(es.nodes[n].kind), true; },
        1403 => { return v_str(es.nodes[n].name), true; },
        1404 => { return v_int(es.nodes[n].ns), true; },
        1405 => { return v_node(es, es.nodes[n].parent), true; },
        1406 => { return v_node(es, es.nodes[n].first), true; },
        1407 => { return v_node(es, es.nodes[n].last), true; },
        1408 => { return v_node(es, es.nodes[n].next), true; },
        1409 => { return v_node(es, es.nodes[n].prev), true; },
        1410 => { if es.nodes[n].kind == NK_DOCTYPE { return v_null(), true; } return v_str_or_null(es.nodes[n].data), true; },
        1411 => { let ds = web_str(es, a1); es.nodes[n].data = ds; dom_touch(es); return v_undef(), true; },
        1412 => {
            let c = node_of(es, a1);
            if c < 0 { return v_undef(), true; }
            node_detach(es, c);
            node_insert(es, n, c, node_of(es, a2));
            return v_undef(), true;
        },
        1413 => { node_detach(es, n); return v_undef(), true; },
        1414 => { return v_str_or_null(attr_get(es, n, intern(es, web_str(es, a1)))), true; },
        1415 => { let nm = intern(es, web_str(es, a1)); let vl = web_str(es, a2); attr_set(es, n, nm, vl); return v_undef(), true; },
        1416 => { attr_del(es, n, intern(es, web_str(es, a1))); return v_undef(), true; },
        1417 => {
            let out = array_new(es);
            var a = es.nodes[n].attr;
            while a >= 0 { el_push(es, out, v_str(es.attrs[a].name)); a = es.attrs[a].next; }
            return v_obj(out), true;
        },
        1418 => { return v_str(text_content(es, n)), true; },
        1419 => { let c = node_clone(es, n, truthy(es, a1)); return v_node(es, c), true; },
        1420 => { let o = node_of(es, a1); return v_bool(o >= 0 && node_contains(es, n, o)), true; },
        1421 => { return v_int(node_order(es, n, node_of(es, a1))), true; },
        1422 => { return v_str(html_of(es, n, truthy(es, a1))), true; },
        1423 => {
            // parse(target, contextName | null for a document, html, context namespace):
            // whether a document is in quirks mode
            var ctx: i64 = -1;
            if a1.k == VK_STR { ctx = intern(es, a1.r); }
            let ns = arg(es, ab, argc, 3);
            var nsi: i64 = 0;
            if ns.k == VK_NUM { nsi = ns.n as! i64; }
            return v_bool(html_parse(es, web_str(es, a2), n, ctx, nsi, es.doc_quirks)), true;
        },
        1424 => {
            let l = sel_compile(es, web_str(es, a1));
            if l < 0 { return v_undef(), true; }
            let all = truthy(es, a2);
            let mark = es.sel_out.len;
            sel_query(es, n, l, all);
            if all { return node_list(es, mark), true; }
            var r: i64 = -1;
            if es.sel_out.len > mark { r = es.sel_out[mark]; }
            es.sel_out.resize(mark);
            return v_node(es, r), true;
        },
        1425 => {
            let l = sel_compile(es, web_str(es, a1));
            if l < 0 { return v_undef(), true; }
            return v_bool(es.nodes[n].kind == NK_ELEMENT && sel_list_match(es, n, l, n)), true;
        },
        1444 => {
            let l = sel_compile(es, web_str(es, a1));
            if l < 0 { return v_undef(), true; }
            var c = n;
            while c >= 0 && es.nodes[c].kind == NK_ELEMENT {
                if sel_list_match(es, c, l, n) { return v_node(es, c), true; }
                c = es.nodes[c].parent;
            }
            return v_null(), true;
        },
        1426 => { return v_node(es, template_content(es, n)), true; },
        1427 => {
            if truthy(es, a1) && es.nodes[n].shadow < 0 {
                let fr = node_new(es, NK_FRAGMENT, atom(es, "#document-fragment"));
                es.nodes[fr].host = n;
                es.nodes[n].shadow = fr;
                dom_touch(es);
            }
            return v_node(es, es.nodes[n].shadow), true;
        },
        1428 => { return v_node(es, es.nodes[n].host), true; },
        1429 => { return v_bool(node_connected(es, n)), true; },
        1430 => { return v_node(es, node_root(es, n)), true; },
        1431 => { return v_str_or_null(es.nodes[n].value), true; },
        1432 => {
            if is_nullish(a1) { es.nodes[n].value = -1; } else { let vs = web_str(es, a1); es.nodes[n].value = vs; }
            dom_touch(es);
            return v_undef(), true;
        },
        1433 => { return v_int(es.nodes[n].state), true; },
        1434 => { es.nodes[n].state = a1.n as! i64; dom_touch(es); return v_undef(), true; },
        1439 => {
            // kids(n, elementsOnly)
            let out = array_new(es);
            let only = truthy(es, a1);
            var c = es.nodes[n].first;
            while c >= 0 {
                if !only || es.nodes[c].kind == NK_ELEMENT { el_push(es, out, v_node(es, c)); }
                c = es.nodes[c].next;
            }
            return v_obj(out), true;
        },
        1442 => { return v_bool(node_disabled(es, n)), true; },
        _ => { return v_undef(), true; },
    }
}
