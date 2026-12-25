// Native primitives behind the web platform prelude (web.js). They hang off
// one hidden object that only the prelude sees.
import ks_dom;
import ks_realm;
import ks_encoding;
import es_typed;
import ks_image;
import ks_html;
import ks_sel;
import ks_snap;
import es_wasm_run;
import os;

extern fn ks_audio(args: i64[:], data: const u8[:], description: const u8[:], out: u8[:]) -> i64;
extern fn ks_codec(args: i64[:], data: const u8[:], out: u8[:]) -> i64;
extern fn ks_video(id: i64, data: const u8[:], out: u8[:], w: i64, h: i64) -> i64;
extern fn ks_clock_ticks() -> i64;
fn page_ticks(es: const Es&) -> i64 {
    if !es.hosted { return 0; }
    return ks_clock_ticks() - es.start_ticks;
}
fn host_init(es: Es&) { tags_init(es); }
fn host_now_ms(es: Es&) -> f64 { return floor((time_ns() as f64) / 1000000.0); }

const PK_HTML_DEFAULT: i64 = -1;
const PK_SVG: i64 = -2;
const PK_OTHER: i64 = -3;
const PK_SHADOW: i64 = -4;
// -(10 + kind) for non-elements

// Where a realm's prototypes start in Es.protos.
fn proto_base(es: const Es&, n: i64) -> i64 { return node_realm(es, n) << 40; }
// Make the document of realm r the one that es.doc, layout and the rest are about.
fn show_realm(es: Es&, r: i64) {
    let o = es.shown;
    if r == o { return; }
    es.shown = r;
    if es.web_fonts.len > 0 { es.face_of.clear(); font_cache_gen += 1; }
    es.realms[o].doc = es.doc; es.realms[o].focus = es.focus; es.realms[o].hover = es.hover; es.realms[o].focus_part = es.focus_part; es.realms[o].adopted = es.adopted;
    es.realms[o].quirks = es.doc_quirks; es.realms[o].doc_lang = es.doc_lang; es.realms[o].limited = es.doc_limited; es.realms[o].vw = es.vw; es.realms[o].vh = es.vh; es.realms[o].dpr = es.dpr;
    es.realms[o].mobile = es.mobile; es.realms[o].print = es.print; es.realms[o].dark = es.dark; es.realms[o].reduced = es.reduced;
    es.realms[o].media_type = es.media_type; es.realms[o].contrast = es.contrast; es.realms[o].forced_colors = es.forced_colors; es.realms[o].reduced_transparency = es.reduced_transparency; es.realms[o].inverted_colors = es.inverted_colors;
    es.realms[o].sx = es.doc_sx; es.realms[o].sy = es.doc_sy;
    // its parser's stacks make room
    es.realms[o].h = es.h;
    es.realms[o].h_at = es.parsers.len;
    es.realms[o].h_stack = es.hp_stack.len; es.realms[o].h_fmt = es.hp_fmt.len; es.realms[o].h_options = es.hp_options.len; es.realms[o].h_tmodes = es.hp_tmodes.len; es.realms[o].h_into = es.hp_into.len;
    for x in es.hp_stack { es.parsers.push(x); }
    for x in es.hp_fmt { es.parsers.push(x); }
    for x in es.hp_options { es.parsers.push(x); }
    for x in es.hp_tmodes { es.parsers.push(x); }
    for x in es.hp_into { es.parsers.push(x.node); es.parsers.push(x.parent); es.parsers.push(x.start); es.parsers.push(x.end); es.parsers.push(x.kind); es.parsers.push(x.ns); }
    es.hp_into.clear();
    es.hp_stack.clear(); es.hp_fmt.clear(); es.hp_options.clear(); es.hp_tmodes.clear();
    let n = es.realms[r];
    es.doc = n.doc; es.focus = n.focus; es.hover = n.hover; es.focus_part = n.focus_part; es.hover_part = -1; es.press_part = -1; es.adopted = n.adopted;
    es.doc_quirks = n.quirks; es.doc_lang = n.doc_lang; es.doc_limited = n.limited; es.vw = n.vw; es.vh = n.vh; es.dpr = n.dpr;
    es.mobile = n.mobile; es.print = n.print; es.dark = n.dark; es.reduced = n.reduced;
    es.media_type = n.media_type; es.contrast = n.contrast; es.forced_colors = n.forced_colors; es.reduced_transparency = n.reduced_transparency; es.inverted_colors = n.inverted_colors;
    es.doc_sx = n.sx; es.doc_sy = n.sy;
    es.h = n.h;
    var at = n.h_at;
    for i in n.h_stack { es.hp_stack.push(es.parsers[at + i]); }
    at += n.h_stack;
    for i in n.h_fmt { es.hp_fmt.push(es.parsers[at + i]); }
    at += n.h_fmt;
    for i in n.h_options { es.hp_options.push(es.parsers[at + i]); }
    at += n.h_options;
    for i in n.h_tmodes { es.hp_tmodes.push(es.parsers[at + i]); }
    at += n.h_tmodes;
    for i in n.h_into {
        let k = at + i * 6;
        es.hp_into.push(Into { node: es.parsers[k], parent: es.parsers[k + 1], start: es.parsers[k + 2], end: es.parsers[k + 3], kind: es.parsers[k + 4], ns: es.parsers[k + 5] });
    }
    if at + n.h_into * 6 == es.parsers.len { es.parsers.resize(n.h_at, 0); }
    es.style_ver = -1;
    es.raster_ver = -1;
    es.sd_full = true;     // the styles there are of the other document
    es.motion_base.clear();
    es.layout_ver = -1;
    es.dl_ver = -1;
}
// A parent can resize its iframe and synchronously read the child's
// layout in the same task, before the next host frameSize message. Only
// lay out embedding documents that changed since the preceding read.
recursive fn sync_frame_layout(es: Es&, r: i64) {
    if r <= 0 || es.realms[r].gone || es.realms[r].retired || es.realms[r].layout_off { return; }
    let n = es.realms[r].frame_owner;
    let parent = es.realms[r].parent;
    if n < 0 || n >= es.nodes.len || parent < 0 || parent == r || es.realms[parent].retired || es.realms[parent].gone { return; }
    if parent > 0 { sync_frame_layout(es, parent); }
    let version = max(es.render_all, es.realms[parent].render_ver);
    if version == es.realms[r].frame_ver { return; }
    if node_realm(es, n) != parent { es.realms[r].frame_ver = version; return; }
    show_realm(es, parent);
    layout_update(es);
    // Read the sizes of all its frames now. Each would lay the document out
    // again after the engine has shown another one.
    for q in 1..es.realms.len {
        let f = es.realms[q].frame_owner;
        if es.realms[q].parent != parent || es.realms[q].gone || es.realms[q].retired || es.realms[q].layout_off ||
            f < 0 || f >= es.nodes.len || es.realms[q].frame_ver == version || node_realm(es, f) != parent { continue; }
        es.realms[q].frame_ver = version;
        let w, h, z, hidden = frame_metrics(es, f);
        let dpr = es.dpr * z / es.realms[parent].frame_zoom;
        let was = es.realms[q];
        if hidden == was.frame_hidden && (hidden || w == was.vw && h == was.vh && z == was.frame_zoom && dpr == was.dpr) { continue; }
        es.realms[q].frame_hidden = hidden;
        if !hidden {
            es.realms[q].vw = w;
            es.realms[q].vh = h;
            es.realms[q].frame_zoom = z;
            es.realms[q].dpr = dpr;
        }
        es.realms[q].render_ver = es.dom_ver;
    }
}
// The script compiled next is a URL's, from a line of it.
fn source_is(es: Es&, url: Val, line: Val) {
    if url.k == VK_STR { es.src_url = url.r; }
    if line.k == VK_NUM { es.src_line = line.n as! i64; }
}
// The rest of what a page says of the last font: [least and greatest width,
// least and greatest angle, what is left to the file, ascent, descent, line
// gap, scale], and the texts of its axis settings and features.
fn web_font_limits(es: Es&, limits: Val, axes: Val, feats: Val) {
    let i = es.web_fonts.len - 1;
    es.cv_num.clear();
    let at, n = cv_read(es, limits);
    if n < 9 { return; }
    es.web_fonts[i].wide_lo = es.cv_num[at]; es.web_fonts[i].wide_hi = es.cv_num[at + 1];
    es.web_fonts[i].lean_lo = es.cv_num[at + 2]; es.web_fonts[i].lean_hi = es.cv_num[at + 3];
    es.web_fonts[i].auto = es.cv_num[at + 4] as! i64;
    es.web_fonts[i].asc = es.cv_num[at + 5]; es.web_fonts[i].desc = es.cv_num[at + 6]; es.web_fonts[i].gap = es.cv_num[at + 7];
    es.web_fonts[i].scale = es.cv_num[at + 8];
    if axes.k == VK_STR && es.strs[axes.r].len > 0 { es.web_fonts[i].axes = intern(es, axes.r); }
    if feats.k == VK_STR && es.strs[feats.r].len > 0 { es.web_fonts[i].feats = intern(es, feats.r); }
}
fn fonts_changed(es: Es&) {
    es.raster_ver = -1; es.face_of.clear(); font_cache_gen += 1; es.layout_ver = -1; es.dl_ver = -1; es.layout_struct_dirty = true;
    if es.font_unit_used || es.has_math { es.style_ver = -1; for i in es.realms.len { es.realms[i].styled_ver = -1; } }
}
fn realm_has_pending_font(es: const Es&, r: i64) -> bool {
    for i in es.web_fonts.len {
        let w = es.web_fonts[i];
        if w.live && w.face < 0 && !w.wanted && w.realm == r { return true; }
    }
    return false;
}
fn face_has_pending_font(es: const Es&, face: i64, r: i64) -> bool {
    if face < BUILTIN_FACES || face >= es.faces.len { return false; }
    let f = es.faces[face];
    if f.chain < 0 { return false; }
    for k in f.chain_n {
        let x = es.links[f.chain + k];
        if x.face < 0 {
            let w = es.web_fonts[-2 - x.face];
            if w.live && w.face < 0 && !w.wanted && w.realm == r { return true; }
        }
    }
    return false;
}
// Mark unloaded web fonts referenced by rendered text without running a full
// fallback-font layout pass. Falls back to layout_update only if shadow roots,
// form controls, or pseudo-elements might still reference an unrequested font.
fn font_scan_wanted(es: Es&, r: i64) {
    if !realm_has_pending_font(es, r) { return; }
    if es.layout_ver == es.dom_ver { return; }
    if r != es.shown { layout_update(es); return; }
    style_now(es);
    if es.realms[es.shown].frame_hidden || es.realms[es.shown].layout_off || es.doc < 0 { return; }
    let root = doc_element(es);
    if root < 0 { return; }
    var need_fallback = false;
    var cur_parent: i64 = -1;
    var cur_face: i64 = -1;
    var cur_pending = false;
    var n: i64 = root;
    while n >= 0 {
        let q = es.nodes[n];
        if q.kind == NK_ELEMENT {
            if nd_shadow(es, n) >= 0 { need_fallback = true; }
            let st = q.style as i64;
            if st < 0 || s_kw(es, st, X_DISPLAY) == W_NONE {
                n = node_skip(es, n, root);
                continue;
            }
            if q.ns == 1 && q.name == A_SVG {
                svg_text_fonts(es, n);
                if !realm_has_pending_font(es, r) { return; }
                n = node_skip(es, n, root);
                continue;
            }
            if q.ns == 2 { math_want(es, style_face(es, st)); }
            if !need_fallback {
                if q.ns == 0 && (q.name == A_INPUT_TAG || q.name == A_TEXTAREA || q.name == A_SELECT || q.name == A_OPTGROUP || q.name == A_OPTION) {
                    if face_has_pending_font(es, style_face(es, st), r) { need_fallback = true; }
                } else if overflow_mark(es, st) >= 0 && face_has_pending_font(es, style_face(es, st), r) {
                    need_fallback = true; // what stands where a line is cut off
                } else if es.styles[st].extra >= 0 {
                    let pb = st_before(es, st);
                    let pa = st_after(es, st);
                    let pm = st_marker(es, st);
                    let pf = st_first_line(es, st);
                    if (pb >= 0 && face_has_pending_font(es, style_face(es, pb), r)) ||
                       (pa >= 0 && face_has_pending_font(es, style_face(es, pa), r)) ||
                       (pm >= 0 && face_has_pending_font(es, style_face(es, pm), r)) ||
                       (pf >= 0 && face_has_pending_font(es, style_face(es, pf), r)) {
                        need_fallback = true;
                    }
                }
            }
            n = node_next(es, n, root);
            continue;
        }
        if q.kind == NK_TEXT && q.data >= 0 {
            let p = q.parent as i64;
            if p != cur_parent {
                cur_parent = p;
                let pst = if p >= 0 { es.nodes[p].style as i64 } else { -1 };
                cur_face = if pst >= 0 { style_face(es, pst) } else { -1 };
                cur_pending = if cur_face >= 0 { face_has_pending_font(es, cur_face, r) } else { false };
            }
            if cur_pending {
                let s = es.strs[q.data];
                var i: i64 = 0;
                while i < s.len {
                    let cp, step = utf16_scalar(es.units[s.start..s.start + s.len], i);
                    i += step;
                    if cp <= 32 { continue; }
                    let _shown = face_for(es, cur_face, cp);
                    if !face_has_pending_font(es, cur_face, r) {
                        cur_pending = false;
                        if !realm_has_pending_font(es, r) { return; }
                        break;
                    }
                }
            }
        }
        n = node_next(es, n, root);
    }
    if need_fallback && realm_has_pending_font(es, r) { layout_update(es); }
}
fn font_from(es: Es&, t: i64) -> i64 {
    let s = es.strs[t];
    es.isrc.clear();
    for i in s.len { es.isrc.push((es.units[s.start + i] & 255) as! u8); }
    let face = font_add(es);
    es.isrc.clear();
    return face;
}
// Whether what a native answers depends on the document shown.
fn about_document(id: i64) -> bool {
    return (id >= 1684 && id <= 1693 || id == 1674 || id == 1675 || id == 1677 || id == 1678 || id >= 1656 && id <= 1668) || (id >= 1450 && id <= 1461) || (id >= 1475 && id <= 1479) || (id >= 1423 && id <= 1425) || id == 1435 || id == 1436 || (id >= 1444 && id <= 1448) || id == 1485 || id == 1495 || id == 1525 || id == 1526 || id == 1527 || id == 1529 || id == 1515 || id == 1565 || id == 1567 || id == 1572 || id == 1575 || id == 1603 || id == 1609 || id == 1618 || id == 1619 || id == 1620 || id == 1622 || id == 1656;
}
var html_proto_gen: i64 = 0;
var html_proto_count: i64 = -1;
var html_proto_arr: i32[512] = [0; 512];

fn valid_custom_name(es: const Es&, nm: i64) -> bool {
    if nm < 0 { return false; }
    let u = str_units(es, nm);
    if u.len < 2 || u[0] < 'a' || u[0] > 'z' { return false; }
    var dash = false;
    for i in 1..u.len {
        let c = u[i] as i64;
        if c == '-' { dash = true; }
        else if c >= 'A' && c <= 'Z' { return false; }
    }
    if !dash { return false; }
    if str_eq_ascii(es, nm, "annotation-xml") || str_eq_ascii(es, nm, "color-profile") ||
       str_eq_ascii(es, nm, "font-face") || str_eq_ascii(es, nm, "font-face-src") ||
       str_eq_ascii(es, nm, "font-face-uri") || str_eq_ascii(es, nm, "font-face-format") ||
       str_eq_ascii(es, nm, "font-face-name") || str_eq_ascii(es, nm, "missing-glyph") { return false; }
    return true;
}
fn node_interface(es: Es&, n: i64, nr: i64) -> i64 {
    let kind = es.nodes[n].kind;
    let ns = es.nodes[n].ns;
    let nm: i64 = es.nodes[n].name;
    let pb = nr << 40;
    var proto = P_OBJECT;
    if kind == NK_ELEMENT && ns == 0 {
        if pb == 0 && nm >= 0 && nm < 512 {
            if html_proto_gen != proto_cache_gen || html_proto_count != es.protos.count {
                for i in 512 { html_proto_arr[i] = 0; }
                html_proto_gen = proto_cache_gen;
                html_proto_count = es.protos.count;
            }
            let cached = html_proto_arr[nm] as i64;
            if cached > 0 {
                proto = cached - 1;
            } else {
                let hit = es.protos.get(nm);
                if hit { proto = hit; }
                else {
                    let fk = if valid_custom_name(es, nm) { PK_HTML_DEFAULT } else { -6 };
                    let fhit = es.protos.get(fk);
                    if fhit { proto = fhit; }
                }
                html_proto_arr[nm] = (proto + 1) as! i32;
            }
        } else {
            let hit = realm_proto(es, nr, nm);
            if hit >= 0 { proto = hit; }
            else {
                let fk = if valid_custom_name(es, nm) { PK_HTML_DEFAULT } else { -6 };
                let fhit = realm_proto(es, nr, fk);
                if fhit >= 0 { proto = fhit; }
            }
        }
    } else {
        var key: i64 = -(10 + (kind as i64));
        if kind == NK_ELEMENT {
            key = PK_OTHER;
            if ns == 1 {
                es.buf.clear();
                es.buf.append("svg ");
                str_utf8(es, nm, es.buf);
                key = atom(es, es.buf[..]);
                if realm_proto(es, nr, key) < 0 { key = PK_SVG; }
            }
            if ns == 2 { key = -5; }
        }
        if kind == NK_FRAGMENT && nd_host(es, n) >= 0 { key = PK_SHADOW; }
        let hit = realm_proto(es, nr, key);
        if hit >= 0 { proto = hit; }
    }
    return proto;
}

fn node_wrap(es: Es&, n: i64) -> i64 {
    if es.nodes[n].wrap >= 0 { return es.nodes[n].wrap; }
    let kind = es.nodes[n].kind;
    let ns = es.nodes[n].ns;
    let nm: i64 = es.nodes[n].name;
    let proto = node_interface(es, n, node_realm(es, n));
    let o = obj_new(es, proto, OC_NODE);
    es.objs[o].a = n;
    if kind == NK_DOCUMENT { es.objs[o].b = NODE_DOC; }
    else if kind == NK_ELEMENT && ns == 0 {
        if nm == A_FORM { es.objs[o].b = NODE_FORM; }
        else if nm == A_SELECT { es.objs[o].b = NODE_SELECT; }
    }
    es.nodes[n].wrap = o as i32;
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
// Why the parser stopped, for the page's code: null for the end of the source,
// a script, true for a new element, the name and attributes of a custom
// element to make, and lists that start with what they are about.
fn feed_answer(es: Es&, s: i64, records: Val, slots: Val) -> Val {
    es.hp_custom = false;
    es.hp_prebuilt = -1;
    finish_parse_changes(es, records, slots);
    if s == HP_INSERTED { return v_bool(true); }
    if s >= -1 { return v_node(es, s); }
    let l = array_new(es);
    if s == HP_CONSTRUCT || s == HP_JUDGE {
        if s == HP_JUDGE { el_push(es, l, v_int(es.hp_tag_ns)); }
        el_push(es, l, v_str(es.hp_tag));
        for i in es.hp_an.len {
            el_push(es, l, v_str(es.hp_an[i]));
            el_push(es, l, v_str(es.hp_av[i]));
        }
        return v_obj(l);
    }
    if s == HP_SHADOW { el_push(es, l, v_bool(true)); }
    else if s == HP_SHADOW_END { el_push(es, l, v_null()); }
    else {
        el_push(es, l, v_bool(false));
        var n = es.hp_event[0];
        while n >= 0 && n != es.hp_event[1] { el_push(es, l, v_node(es, n)); n = es.nodes[n].next; }
        return v_obj(l);
    }
    el_push(es, l, v_node(es, es.hp_event[0]));
    if s == HP_SHADOW { el_push(es, l, v_node(es, es.hp_event[1])); }
    return v_obj(l);
}
// Only the synchronous HTML parser writes this buffer. Deliver the
// changes in tree-edit order before the parser runs another script.
// The JS layer routes each record through the normal observer queue.
fn finish_parse_changes(es: Es&, list: Val, slots: Val) {
    if !es.hp_observe && !es.hp_slots { return; }
    es.hp_observe = false;
    es.hp_slots = false;
    if list.k == VK_OBJ { el_reserve(es, list.r, es.hp_changes.len * 5); }
    var last: i64 = -1;
    for i in es.hp_changes.len {
        let c = es.hp_changes[i];
        if slots.k == VK_OBJ {
            let root = nd_shadow(es, c.parent);
            if root >= 0 && root != last {
                el_push(es, slots.r, v_node(es, root));
                last = root;
            }
        }
        if list.k != VK_OBJ { continue; }
        el_push(es, list.r, v_node(es, c.parent));
        el_push(es, list.r, v_node(es, c.node));
        if c.node < 0 { el_push(es, list.r, v_str_or_null(c.prev)); } else { el_push(es, list.r, v_node(es, c.prev)); }
        el_push(es, list.r, v_node(es, c.next));
        el_push(es, list.r, v_bool(c.added));
    }
    es.hp_changes.clear();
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
    let methods = obj_new(es, -1, OC_PLAIN);
    sequence_methods(es, methods, true);
    def_value(es, o, "viewMethods", v_obj(methods));
    // Species construction happens on opposite sides of these loops.
    def_fn(es, o, "viewMap", 327 + TYPED_METHOD_OFFSET, 4);
    def_fn(es, o, "viewFilter", 326 + TYPED_METHOD_OFFSET, 2);
    web_fn(es, o, "buffer", 1464);
    web_fn(es, o, "bufferLength", 1465);
    web_fn(es, o, "typed", 1466);
    web_fn(es, o, "typedNumbers", 1614);
    web_fn(es, o, "typedCopyFrom", 1621);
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
    web_fn(es, o, "realm", 1507);
    web_fn(es, o, "incumbent", 1508);
    web_fn(es, o, "symbol", 1509);
    web_fn(es, o, "collatorSort", 1615);
    web_fn(es, o, "cssNumber", 1616);
    web_fn(es, o, "numberMap", 1617);
    web_fn(es, o, "wipe", 1510);
    web_fn(es, o, "realmGone", 1511);
    web_fn(es, o, "addFont", 1520);
    web_fn(es, o, "dropFont", 1521);
    web_fn(es, o, "useFont", 1522);
    def_value(es, o, "brotliStreams", v_bool(ks_has_br_stream() != 0));
    def_value(es, o, "nativeWoff2", v_bool(ks_has_brotli() != 0));
    web_fn(es, o, "fontGot", 1574);
    web_fn(es, o, "fontWants", 1575);
    web_fn(es, o, "zoom", 1576);
    web_fn(es, o, "bitmap", 1530);
    web_fn(es, o, "draw", 1531);
    web_fn(es, o, "strokePath", 1532);
    web_fn(es, o, "inPath", 1533);
    web_fn(es, o, "textPath", 1534);
    web_fn(es, o, "getPixels", 1535);
    web_fn(es, o, "putPixels", 1536);
    web_fn(es, o, "encodeImage", 1537);
    web_fn(es, o, "copyBitmap", 1538);
    web_fn(es, o, "triangles", 1589);
    web_fn(es, o, "graphics", 1610);
    web_fn(es, o, "colorName", 1523);
    web_fn(es, o, "systemColor", 1539);
    web_fn(es, o, "svgInfo", 1512);
    web_fn(es, o, "randomBytes", 1524);
    web_fn(es, o, "cascaded", 1525);
    web_fn(es, o, "computed", 1526);
    web_fn(es, o, "unitPx", 1517);
    web_fn(es, o, "registered", 1519);
    web_fn(es, o, "knowProps", 1518);
    web_fn(es, o, "customs", 1527);
    web_fn(es, o, "wasmModule", 1540);
    web_fn(es, o, "wasmNames", 1541);
    web_fn(es, o, "wasmBytes", 1542);
    web_fn(es, o, "wasmInstance", 1543);
    web_fn(es, o, "wasmLink", 1544);
    web_fn(es, o, "wasmStart", 1545);
    web_fn(es, o, "wasmThing", 1546);
    web_fn(es, o, "wasmFunc", 1547);
    web_fn(es, o, "wasmFuncOf", 1548);
    web_fn(es, o, "wasmFuncObject", 1549);
    web_fn(es, o, "wasmCall", 1550);
    web_fn(es, o, "wasmGlobal", 1551);
    web_fn(es, o, "wasmGlobalGet", 1552);
    web_fn(es, o, "wasmGlobalSet", 1553);
    web_fn(es, o, "wasmTable", 1554);
    web_fn(es, o, "wasmTableDo", 1555);
    web_fn(es, o, "wasmInfo", 1556);
    web_fn(es, o, "wasmMemory", 1557);
    web_fn(es, o, "wasmBuffer", 1558);
    web_fn(es, o, "wasmMemoryGrow", 1559);
    web_fn(es, o, "wasmTag", 1560);
    web_fn(es, o, "wasmException", 1561);
    web_fn(es, o, "wasmExceptionOf", 1562);
    web_fn(es, o, "wasmExceptionGet", 1563);
    web_fn(es, o, "wasmHooks", 1564);
    web_fn(es, o, "place", 1513);
    web_fn(es, o, "embedder", 1514);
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
    return js_tail(es, start);
}
// These native functions read the calling realm. Allocate them once
// before gc_init, alongside the shared language builtins. The prelude
// adds its own JS helpers to a private object for each document.
fn install_web(es: Es&, global: i64) {
    let o = plain_obj(es);
    copy_props(es, es.web_methods, o);
    put_prop(es, global, atom(es, "__ks"), v_obj(o), PF_HIDDEN);
}
fn web_init(es: Es&) {
    let o = plain_obj(es);
    es.web_methods = o;
    web_fn(es, o, "proto", 1400);
    web_fn(es, o, "intrinsicPrototype", 1611);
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
    web_fn(es, o, "lowerDOM", 1587);
    web_fn(es, o, "tryAppend", 1579);
    web_fn(es, o, "argumentCount", 1584);
    web_fn(es, o, "asciiLower", 1585);
    web_fn(es, o, "validAttrName", 1586);
    web_fn(es, o, "tryElement", 1581);
    web_fn(es, o, "tryAppendMany", 1582);
    web_fn(es, o, "tryInitialText", 1583);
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
    web_fn(es, o, "top", 1572);
    web_fn(es, o, "selectedText", 1573);
    web_fn(es, o, "focus", 1435);
    web_fn(es, o, "gestureAt", 1655);
    web_fn(es, o, "hover", 1436);
    web_fn(es, o, "document", 1437);
    web_fn(es, o, "isNode", 1438);
    web_fn(es, o, "backendId", 1588);
    web_fn(es, o, "inspectedNode", 1590);
    web_fn(es, o, "isConstructor", 1591);
    web_fn(es, o, "callbackHook", 1592);
    web_fn(es, o, "nodeFilterCallback", 1612);
    web_fn(es, o, "listSnapshot", 1593);
    web_fn(es, o, "childVersion", 1631);
    web_fn(es, o, "typedCopyWithin", 1632);
    web_fn(es, o, "exoticDefine", 1633);
    web_fn(es, o, "domInspect", 1634);
    web_fn(es, o, "takeDomMuts", 1635);
    web_fn(es, o, "uaCss", 1636);
    web_fn(es, o, "matchInspect", 1637);
    web_fn(es, o, "forcePseudo", 1638);
    web_fn(es, o, "asyncTrace", 1639);
    web_fn(es, o, "interfaceNames", 1596);
    web_fn(es, o, "publishMembers", 1599);
    web_fn(es, o, "publishHandlers", 1600);
    web_fn(es, o, "hasName", 1603);
    web_fn(es, o, "clockTicks", 1604);
    web_fn(es, o, "queueTask", 1605);
    web_fn(es, o, "kids", 1439);
    web_fn(es, o, "post", 1440);
    web_fn(es, o, "run", 1441);
    web_fn(es, o, "video", 1641);
    web_fn(es, o, "videoCodec", 1642);
    web_fn(es, o, "audioCodec", 1643);
    web_fn(es, o, "decodeImage", 1474);
    web_fn(es, o, "rawImage", 1648);
    web_fn(es, o, "imageFrame", 1644);
    web_fn(es, o, "frameDisplay", 1645);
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
    web_fn(es, o, "renderVersion", 1577);
    web_fn(es, o, "walkNext", 1578);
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
    web_fn(es, o, "framePoints", 1622);
    web_fn(es, o, "offset", 1529);
    web_fn(es, o, "hit", 1451);
    web_fn(es, o, "caretAt", 1567);
    web_fn(es, o, "thrownAt", 1569);
    web_fn(es, o, "feedLines", 1570);
    web_fn(es, o, "codec", 1580);
    web_fn(es, o, "codecOpen", 1623);
    web_fn(es, o, "codecStep", 1624);
    web_fn(es, o, "codecClose", 1625);
    web_fn(es, o, "eventListenerHook", 1626);
    web_fn(es, o, "setSlotMode", 1627);
    web_fn(es, o, "setSlotNodes", 1628);
    web_fn(es, o, "immutableProto", 1629);
    web_fn(es, o, "docLang", 1630);
    web_fn(es, o, "dropTimers", 1571);
    web_fn(es, o, "selection", 1568);
    web_fn(es, o, "highlight", 1613);
    web_fn(es, o, "style", 1452);
    web_fn(es, o, "animStyles", 1619);
    web_fn(es,o,"watchMotion",1620);
    web_fn(es, o, "metrics", 1453);
    web_fn(es, o, "scrollTo", 1454);
    web_fn(es, o, "scrollUpdates", 1609);
    web_fn(es, o, "commitFrameLayout", 1646);
    web_fn(es, o, "revealContents", 1647);
    web_fn(es, o, "selectionRange", 1649);
    web_fn(es, o, "skipsContents", 1650);
    web_fn(es, o, "atScrollOrigin", 1651);
    web_fn(es, o, "parserForm", 1652);
    web_fn(es, o, "hasScrollSnap", 1653);
    web_fn(es, o, "hide", 1654);
    web_fn(es, o, "scrollAnchor", 1618);
    web_fn(es, o, "rects", 1455);
    web_fn(es, o, "viewport", 1456);
    web_fn(es, o, "framedSize", 1656);
    web_fn(es, o, "vtTree", 1657);
    web_fn(es, o, "vtNamed", 1658);
    web_fn(es, o, "vtHold", 1659);
    web_fn(es, o, "vtBox", 1660);
    web_fn(es, o, "vtShot", 1661);
    web_fn(es, o, "vtActive", 1662);
    web_fn(es, o, "vtFreeze", 1663);
    web_fn(es, o, "vtRule", 1664);
    web_fn(es, o, "vtTaken", 1665);
    web_fn(es, o, "vtGive", 1666);
    web_fn(es, o, "press", 1667);
    web_fn(es, o, "picker", 1668);
    web_fn(es, o, "contents", 1669);
    web_fn(es, o, "options", 1670);
    web_fn(es, o, "choice", 1671);
    web_fn(es, o, "choose", 1672);
    web_fn(es, o, "selectOf", 1673);
    web_fn(es, o, "locked", 1674);
    web_fn(es, o, "skips", 1675);
    web_fn(es, o, "stir", 1676);
    web_fn(es, o, "cells", 1677);
    web_fn(es, o, "tabStops", 1678);
    web_fn(es, o, "openedDetails", 1679);
    web_fn(es, o, "scriptHost", 1680);
    web_fn(es, o, "streamOpen", 1681);
    web_fn(es, o, "streamFeed", 1682);
    web_fn(es, o, "piAttrs", 1683);
    web_fn(es, o, "scrollParts", 1684);
    web_fn(es, o, "partAt", 1685);
    web_fn(es, o, "partMark", 1686);
    web_fn(es, o, "partInfo", 1687);
    web_fn(es, o, "targetPlaces", 1688);
    web_fn(es, o, "snapTo", 1690);
    web_fn(es, o, "snapNews", 1691);
    web_fn(es, o, "snapHold", 1692);
    web_fn(es, o, "snapAsks", 1693);
    web_fn(es, o, "byId", 1689);
    web_fn(es, o, "media", 1457);
    web_fn(es, o, "motion", 1476);
    web_fn(es, o, "animate", 1477);
    web_fn(es, o, "keyframes", 1478);
    web_fn(es, o, "target", 1565);
    web_fn(es, o, "nsIndex", 1566);
    web_fn(es, o, "imageWants", 1515);
    web_fn(es, o, "imageGot", 1516);
    web_fn(es, o, "longhands", 1479);
    web_fn(es, o, "innerText", 1458);
    web_fn(es, o, "supports", 1459);
    web_fn(es, o, "touch", 1460);
    web_fn(es, o, "rangeRect", 1461);
    web_fn(es, o, "utf8", 1462);
    web_fn(es, o, "unutf8", 1463);
    web_fn(es, o, "decodeText", 1594);
    web_fn(es, o, "encodeText", 1595);
    web_fn(es, o, "encodeInto", 1597);
    web_fn(es, o, "encodedBuffer", 1598);
    web_fn(es, o, "randomBase", 1640);
    native_bytes_install(es, o);
    page_natives(es, o);
    install_web(es, es.global);
}

// String argument as an id (already a string in every prelude call).
recursive fn web_str(es: Es&, v: Val) -> i64 {
    if v.k == VK_STR { return v.r; }
    let s, ok = to_string(es, v);
    if !ok { es.exc = v_undef(); return A_EMPTY; }
    return s;
}

// ------------------------------------------------------------------ realms
// Takes every property off an object.
fn wipe_object(es: Es&, o: i64) {
    proto_touch(es, o);
    if es.objs[o].indexed {
        var p = es.objs[o].first;
        while p >= 0 {
            let pr = es.props[p];
            pmap_remove(es, pkey(o, pr.key));
            p = pr.next;
        }
        es.objs[o].indexed = false;
    }
    es.objs[o].shape = -1;
    es.objs[o].first = -1;
    es.objs[o].last = -1;
    es.objs[o].count = 0;
    es.objs[o].seed_idx = -1;
    es.objs[o].owner_realm = -1;
    es.objs[o].proto = P_OBJECT as i32;
    es.objs[o].extensible = true;
    es.objs[o].immutable_proto = false;
}
fn copy_props(es: Es&, from: i64, to: i64) {
    if es.objs[from].seed_idx >= 0 { seed_materialize_all_props(es, from); }
    var p = es.objs[from].first;
    while p >= 0 {
        let pr = es.props[p];
        p = pr.next;
        let is_acc = (pr.flags & PF_ACCESSOR) != 0;
        add_prop(es, to, pr.key, if is_acc { v_undef() } else { val_unpack(pr.v) }, pr.flags);
        if is_acc {
            let pair = es.accessors[prop_access(pr)];
            set_access(es, es.objs[to].last, pair.getter, pair.setter);
        }
    }
}
fn realm_end(es: Es&, r: i64) {
    if !es.realms[r].gone && es.realms[r].embedded {
        if es.realms[r].seed_dir >= 0 {
            es.gc_retired += (es.realms[r].seed_slots as i64) + 1024;
        } else {
            es.gc_retired += es.seed_objs.len + es.seed_props.len + es.seed_vals.len + es.seed_entries.len;
        }
    }
    es.realms[r].gone = true;
    // Nobody is left to hear of what was rejected here.
    for p in es.rejects { let rec = es.objs[p].a; if es.promises[rec].realm == r { es.promises[rec].handled = true; } }
    if es.vts.len > 0 || es.vt_shots.len > 0 || es.realms[r].vt_page >= 0 { vt_end(es, r); }
    for i in es.task_head..es.page_tasks.len {
        if es.page_tasks[i].realm == r { es.page_tasks[i].callback = -1; }
    }
    for i in es.timers.len { if es.timers[i].realm == r { es.timers[i].live = false; } }
}
// The isolated world of a realm: the standard globals as they are before the
// page can touch them, and whatever the world's own scripts define.
fn world_init(es: Es&, r: i64, off: i64) {
    // An isolated world may be created from another document's stack.
    // Allocate its overlay and namespace copies in the target realm.
    let old_r = es.builtin_realm;
    let old_fp = es.builtin_fp;
    es.builtin_fp = es.fp;
    es.builtin_realm = r;
    world_install(es, r, off);
    es.builtin_realm = old_r;
    es.builtin_fp = old_fp;
}
fn world_install(es: Es&, r: i64, off: i64) {
    let g = es.realms[r].global;
    // Keep globalThis writes on the same overlay as isolated declarations.
    // Inherit DOM accessors, symbol-keyed state (including window listeners)
    // and the current document. Only named globals need the checks below.
    let w = obj_new(es, g, OC_PLAIN);
    // Keep the live viewport getters in the isolated world even if page
    // code shadows its own geometry with data properties.
    let src_g = if off > 1 && es.realms[r].alone >= 0 { es.realms[r].alone } else { g };
    for field in ["innerWidth", "innerHeight", "outerWidth", "outerHeight", "devicePixelRatio"] {
        let key = atom(es, field);
        var p = own_prop(es, src_g, key);
        if p < 0 || (es.props[p].flags & PF_ACCESSOR) == 0 { p = own_prop(es, g, key); }
        if p >= 0 && (es.props[p].flags & PF_ACCESSOR) != 0 {
            let pair = es.accessors[prop_access(es.props[p])];
            put_accessor(es, w, key, pair.getter, pair.setter, es.props[p].flags);
        }
    }
    // Preserve isolated-world self aliases after window/self/frames/parent/top became accessors.
    for name in ["window", "self", "frames"] {
        add_prop(es, w, atom(es, name), v_obj(w), PF_DEFAULT);
    }
    if es.realms[r].slot == 0 {
        for name in ["parent", "top"] {
            add_prop(es, w, atom(es, name), v_obj(w), PF_DEFAULT);
        }
    }
    if es.realms[r].seed_dir >= 0 {
        let so = es.seed_objs[0];
        let sfirst: i64 = so.first;
        let scount: i64 = so.count;
        for i in scount {
            let sp = es.seed_props[sfirst + i];
            if key_is_sym(sp.key) || (sp.flags & PF_ACCESSOR) != 0 || pv_k(sp.v) != VK_OBJ { continue; }
            let ref: i64 = pv_r(sp.v);
            if ref == -2 - SEED_LINKS {
                if es.realms[r].slot == 0 || !(str_eq_ascii(es, sp.key, "parent") || str_eq_ascii(es, sp.key, "top")) {
                    add_prop(es, w, sp.key, v_obj(w), PF_DEFAULT);
                }
                continue;
            }
            if str_eq_ascii(es, sp.key, "JSON") && es.clean_json >= 0 {
                let ns = plain_obj(es);
                copy_props(es, es.clean_json, ns);
                add_prop(es, w, sp.key, v_obj(ns), PF_DEFAULT);
                continue;
            }
            if str_eq_ascii(es, sp.key, "Math") && es.clean_math >= 0 {
                let ns = plain_obj(es);
                copy_props(es, es.clean_math, ns);
                add_prop(es, w, sp.key, v_obj(ns), PF_DEFAULT);
                continue;
            }
            if str_eq_ascii(es, sp.key, "Reflect") && es.clean_reflect >= 0 {
                let ns = plain_obj(es);
                copy_props(es, es.clean_reflect, ns);
                add_prop(es, w, sp.key, v_obj(ns), PF_DEFAULT);
                continue;
            }
            if ref < -1 {
                let local = -2 - ref;
                if local >= SEED_LINKS {
                    let t = es.seed_objs[local - SEED_LINKS];
                    if !(t.cls == OC_NATIVE && t.a == 718) && !t.callable && t.cls != OC_PLAIN { continue; }
                }
            }
            let pr_obj = seed_obj_for(es, r, ref);
            let cls = es.objs[pr_obj].cls;
            if cls == OC_NATIVE && es.objs[pr_obj].a == 718 {
                let eval_fn = make_native(es, 718, "eval", 1);
                es.objs[eval_fn].pv = pv_tag(1, world_make(r, off) as i32);
                add_prop(es, w, sp.key, v_obj(eval_fn), PF_DEFAULT);
            } else if es.objs[pr_obj].callable || cls == OC_PLAIN {
                add_prop(es, w, sp.key, v_obj(pr_obj), PF_DEFAULT);
            }
        }
        if off == 1 { es.realms[r].alone = w; }
        else { let wk = world_make(r, off); es.iso_worlds.insert(wk, w); es.iso_world_keys.push(wk); }
        return;
    }
    var p = es.objs[g].first;
    while p >= 0 {
        let pr = es.props[p];
        p = pr.next;
        if key_is_sym(pr.key) || (pr.flags & PF_ACCESSOR) != 0 || pv_k(pr.v) != VK_OBJ { continue; }
        let pr_obj: i64 = pv_r(pr.v);
        let cls = es.objs[pr_obj].cls;
        if pr_obj == g {
            if es.realms[r].slot == 0 || !(str_eq_ascii(es, pr.key, "parent") || str_eq_ascii(es, pr.key, "top")) {
                add_prop(es, w, pr.key, v_obj(w), PF_DEFAULT);
            }
            continue;
        }
        // Scripts often replace namespace methods in place. Saving just
        // the namespace reference would also replace the client's copy.
        if str_eq_ascii(es, pr.key, "JSON") || str_eq_ascii(es, pr.key, "Math") || str_eq_ascii(es, pr.key, "Reflect") {
            let ns = plain_obj(es);
            copy_props(es, pr_obj, ns);
            add_prop(es, w, pr.key, v_obj(ns), PF_DEFAULT);
        } else if cls == OC_NATIVE && es.objs[pr_obj].a == 718 {
            let eval_fn = make_native(es, 718, "eval", 1);
            es.objs[eval_fn].pv = pv_tag(1, world_make(r, off) as i32);
            add_prop(es, w, pr.key, v_obj(eval_fn), PF_DEFAULT);
        } else if es.objs[pr_obj].callable || cls == OC_PLAIN {
            add_prop(es, w, pr.key, v_obj(pr_obj), PF_DEFAULT);
        }
    }
    if off == 1 { es.realms[r].alone = w; }
    else { let wk = world_make(r, off); es.iso_worlds.insert(wk, w); es.iso_world_keys.push(wk); }
}
fn ensure_world(es: Es&, r: i64, off: i64) {
    if r < 0 || off <= 0 || off >= 256 { return; }
    if off == 1 {
        if es.realms[r].alone < 0 { world_init(es, r, 1); }
    } else if !es.iso_worlds.contains(world_make(r, off)) {
        world_init(es, r, off);
    }
}
fn allocate_realm(es: Es&) -> i64 {
    if es.free_realms.len > 0 {
        let r = es.free_realms[es.free_realms.len - 1];
        es.free_realms.pop();
        return r;
    }
    let r = es.realms.len;
    es.realms.push(Realm {});
    return r;
}
// A place for a frame's documents, with none in it yet.
fn place_new(es: Es&, embedded: bool) -> i64 {
    let slot = es.next_place;
    es.next_place += 1;
    let r = allocate_realm(es);
    es.slots.push(slot);
    es.place_realm.insert(slot, r);
    let g = obj_new(es, P_OBJECT, OC_PLAIN);
    let parent = realm_now(es);
    es.realms[r] = Realm { embedded: embedded, global: g, slot: slot, parent: parent, gone: true, ctx: 0 };
    return slot;
}
// Move the old global's bindings as a unit. The frame element and any
// saved WindowProxy still see the same object. Code from the previous
// document keeps resolving unqualified names in its own environment.
// The outer window alone must not retain every previous environment.
fn detach_bindings(es: Es&, r: i64) {
    if es.realms[r].window_proxy >= 0 || es.realms[r].doc < 0 { return; }
    let g = es.realms[r].global;
    let saved = plain_obj(es);
    es.objs[saved] = es.objs[g];
    wipe_object(es, g);
    if es.objs[saved].indexed {
        var p = es.objs[saved].first;
        while p >= 0 {
            pmap_insert(es, pkey(saved, es.props[p].key), p);
            p = es.props[p].next;
        }
    }
    es.realms[r].global = saved;
    es.realms[r].window_proxy = g;
}
// A new empty document in a place, keeping its outer window.
recursive fn realm_new(es: Es&, slot: i64) -> i64 {
    let was = slot_realm(es, slot);
    let r = if es.realms[was].doc < 0 { was } else { allocate_realm(es) };
    let g = realm_this(es, world_make(was, 0));
    let parent = es.realms[was].parent;
    let embedded = es.realms[was].embedded;
    let owner = es.realms[was].frame_owner;
    realm_end(es, was);
    if r != was {
        detach_bindings(es, was);
        es.realms[was].retired = true;
    }
    wipe_object(es, g);
    es.place_realm.insert(slot, r);
    let d = node_new(es, NK_DOCUMENT, atom(es, "#document"));
    let dpr = if parent == es.shown { es.dpr } else { es.realms[parent].dpr };
    let dark = if parent == es.shown { es.dark } else { es.realms[parent].dark };
    let print = if parent == es.shown { es.print } else { es.realms[parent].print };
    let reduced = if parent == es.shown { es.reduced } else { es.realms[parent].reduced };
    let media_type = if parent == es.shown { es.media_type } else { es.realms[parent].media_type };
    let contrast = if parent == es.shown { es.contrast } else { es.realms[parent].contrast };
    let forced_colors = if parent == es.shown { es.forced_colors } else { es.realms[parent].forced_colors };
    let reduced_transparency = if parent == es.shown { es.reduced_transparency } else { es.realms[parent].reduced_transparency };
    let inverted_colors = if parent == es.shown { es.inverted_colors } else { es.realms[parent].inverted_colors };
    es.realms[r] = Realm { embedded: embedded, frame_owner: owner, layout_off: es.realms[parent].layout_off, global: g, ctx: 0, slot: slot, parent: parent, doc: d, dpr: dpr, print: print, dark: dark, reduced: reduced, media_type: media_type, contrast: contrast, forced_colors: forced_colors, reduced_transparency: reduced_transparency, inverted_colors: inverted_colors };
    es.doc_realm.insert(d, r);
    if embedded && es.seed_valid && seed_restore(es, r) {
        return r;
    }
    jit_flush_spares(es);
    let record = embedded && !es.seed_tried && !es.loading_prelude;
    let base = es.objs.len;
    let env = es.envs.len;
    let pins = es.gc_owned.len;
    let free = es.gc_free;
    if record {
        // Allocate this setup contiguously, so the recorder can tell
        // references to earlier objects from its own allocations.
        es.seed_tried = true;
        es.gc_free = -1;
    }
    // A replacement may be created by a callback in the outgoing
    // document. The new intrinsics must never retain that callback's
    // realm as their owner. Restore the caller before entering JS.
    let old_r = es.builtin_realm;
    let old_fp = es.builtin_fp;
    es.builtin_fp = es.fp;
    es.builtin_realm = r;
    install_language(es, r, g);
    install_web(es, g);
    es.builtin_realm = old_r;
    es.builtin_fp = old_fp;
    // Instantiate fresh closures and globals over the shared prelude.
    let f = closure_in_world(es, es.prelude, -1, world_make(r, 0));
    let prior = es.loading_prelude;
    es.loading_prelude = true;
    let v, ok = call0(es, v_obj(f), v_obj(g));
    es.loading_prelude = prior;
    if record {
        es.gc_free = free;
        if ok && !es.seed_custom { seed_record(es, r, base, env, pins); }
    }
    if !ok { let e = es.exc; page_error(es, e); }
    if record && es.seed_valid {
        // Re-instantiate the first embedded frame lazily too so a long-lived
        // initial frame does not permanently retain all ~13k eager objects.
        for i in pins..es.gc_owned.len { es.protos.remove(es.gc_owned[i].key); }
        es.gc_owned.resize(pins);
        proto_cache_gen += 1;
        wipe_object(es, g);
        es.nodes[d].wrap = -1;
        for i in 4 { es.realms[r].w_hooks[i] = -1; }
        es.realms[r].hooks = -1;
        if seed_restore(es, r) { return r; }
    }
    world_init(es, r, 1);
    return r;
}
recursive fn native_realm(es: Es&, id: i64, a0: Val, a1: Val, a2: Val) -> Val, bool {
    if id == 1507 { // realm(place, frameMetrics) or realm(place, popupWidth, popupHeight)
        if slot_realm(es, a0.n as! i64) < 0 { return v_undef(), true; }
        let r = realm_new(es, a0.n as! i64);
        if a1.k == VK_OBJ {
            let outer = es.realms[r].parent;
            let z = el_get(es, a1.r, 2).n;
            es.realms[r].vw = el_get(es, a1.r, 0).n;
            es.realms[r].vh = el_get(es, a1.r, 1).n;
            es.realms[r].frame_zoom = z;
            es.realms[r].framed = true;
            es.realms[r].frame_hidden = truthy(es, el_get(es, a1.r, 3));
            es.realms[r].dpr *= z / es.realms[outer].frame_zoom;
            es.realms[r].frame_ver = max(es.render_all, es.realms[outer].render_ver);
        } else {
            es.realms[r].vw = a1.n;
            es.realms[r].vh = a2.n;
        }
        return v_obj(es.realms[r].hooks), true;
    }
    if id == 1513 { // place(embedded): popup or iframe and its stable global
        let slot = place_new(es, a0.k == VK_BOOL && a0.r != 0);
        let owner = node_of(es, a1);
        let realm = slot_realm(es, slot);
        es.realms[realm].frame_owner = owner;
        let l = array_new(es);
        el_push(es, l, v_int(slot));
        el_push(es, l, v_obj(es.realms[slot_realm(es, slot)].global));
        return v_obj(l), true;
    }
    if id == 1514 { // embedder(): [hooks of the document around this one, this one's place]
        let r = realm_now(es);
        if es.realms[r].slot == 0 { return v_undef(), true; }
        let l = array_new(es);
        el_push(es, l, v_obj(es.realms[es.realms[r].parent].hooks));
        el_push(es, l, v_int(es.realms[r].slot));
        return v_obj(l), true;
    }
    if id == 1508 { // incumbent(): the global object of the page's code that is running
        var i = es.fp - 1;
        while i >= 0 {
            let t = es.frames[i].tmpl;
            if !is_prelude(es, t) { return v_obj(realm_global(es, es.frames[i].world)), true; }
            // For local postMessage only, stop at the listener invocation.
            // A bound platform method has no page frame of its own. Use
            // its registration global instead of the script dispatching
            // the event. Ordinary page callbacks win above this boundary.
            if a0.k == VK_OBJ && es.frames[i].fobj == a0.r {
                let caller = arg(es, es.frames[i].args, es.frames[i].argc, 0);
                if caller.k == VK_OBJ { return caller, true; }
            }
            i -= 1;
        }
        return v_obj(es.realms[realm_now(es)].global), true;
    }
    if id == 1509 { // symbol(name): the same in every realm
        let k = intern(es, web_str(es, a0));
        let hit = es.hidden_syms.get(k);
        if hit { return v_sym(hit), true; }
        let s = sym_new(es, k);
        es.hidden_syms.insert(k, s);
        return v_sym(s), true;
    }
    if id == 1510 { wipe_object(es, a0.r); return v_undef(), true; }
    if id == 1511 { // realmGone(place)
        let slot = a0.n as! i64;
        let r = slot_realm(es, slot);
        if r < 0 { return v_undef(), true; }
        realm_end(es, r);
        // Keep a slot for a remote window until it navigates back or
        // is removed. Preserve its previous local bindings before wiping.
        if a1.k == VK_BOOL && a1.r != 0 {
            for i in es.realms.len {
                if es.realms[i].slot == slot { es.realms[i].retired = true; }
            }
        } else { detach_bindings(es, r); }
        return v_undef(), true;
    }
    return v_undef(), true;
}
// Ordinary append without removal or JS insertion steps. The caller
// excludes registration-dependent hooks, observers and tracked ranges.
// Fail before touching the tree so insertNode can perform full validation.
fn can_append(es: Es&, parent: i64, child: i64) -> bool {
    if parent < 0 || child < 0 || es.nodes[child].parent >= 0 || es.any_content { return false; }
    let pk = es.nodes[parent].kind;
    let ck = es.nodes[child].kind;
    if pk != NK_ELEMENT && pk != NK_FRAGMENT { return false; }
    if ck != NK_ELEMENT && ck != NK_TEXT && ck != NK_COMMENT && ck != NK_FRAGMENT { return false; }
    // Media element children update a live TextTrackList even when detached.
    if pk == NK_ELEMENT && (es.nodes[parent].name == A_VIDEO || str_eq_ascii(es, es.nodes[parent].name, "audio")) { return false; }
    // An option that is selected takes the choice from the others.
    if ck == NK_ELEMENT && es.nodes[child].name == A_OPTION && (es.nodes[child].state & (NS_SELECTED as u16)) != 0 { return false; }
    if pk == NK_ELEMENT && (es.nodes[parent].name == A_SELECT || es.nodes[parent].name == A_OPTGROUP) &&
        (es.nodes[parent].name == A_SELECT && (es.nodes[parent].state & (NS_SELECTED as u16)) != 0 ||
         ck == NK_FRAGMENT || es.nodes[child].first >= 0 && es.nodes[child].name != A_OPTION) { return false; }
    let root = node_root(es, parent);
    // A detached child can only contain parent if it is parent's root.
    if root == child { return false; }
    if es.nodes[root].kind == NK_FRAGMENT {
        // Template contents and shadow roots have additional ancestors.
        let wrap = es.nodes[root].wrap;
        if nd_host(es, root) >= 0 || wrap < 0 || es.objs[wrap].count != 0 || es.objs[wrap].seed_idx >= 0 { return false; }
    }
    if es.nodes[root].kind == NK_DOCUMENT {
        let name = es.nodes[parent].name;
        if name == A_SCRIPT || name == A_STYLE { return false; }
        // Keep this in sync with inserted() in web/2-dom.js.
        var n = child;
        while n >= 0 {
            if es.nodes[n].kind == NK_ELEMENT {
                let tag = es.nodes[n].name;
                if es.nodes[n].ns != 0 || (es.nodes[n].state & (NS_CHECKED as u16)) != 0 || permission_control(tag) || tag == A_SCRIPT || tag == A_STYLE || tag == A_LINK ||
                    tag == A_IMG || tag == A_IFRAME || tag == A_FRAME || tag == A_OBJECT || tag == A_META ||
                    tag == A_DETAILS && attr_has(es, n, A_OPEN) && attr_has(es, n, A_NAME_ATTR) || attr_has(es, n, es.hp_autofocus) { return false; }
            }
            n = node_next(es, n, child);
        }
    }
    return ck != NK_FRAGMENT || nd_host(es, child) < 0;
}
fn try_append(es: Es&, parent: i64, child: i64) -> bool {
    if !can_append(es, parent, child) { return false; }
    if es.nodes[child].kind == NK_FRAGMENT {
        while es.nodes[child].first >= 0 {
            let c = es.nodes[child].first;
            node_detach(es, c);
            node_append(es, parent, c);
        }
    } else { node_append(es, parent, child); }
    return true;
}
// The list is the prelude's fresh rest array. Validate the entire batch
// before inserting anything. Repeated nodes, moves and fragments require
// the ordinary temporary DocumentFragment and its adoption semantics.
fn append_many(es: Es&, parent: i64, list: Val) -> bool {
    if es.realms.len != 1 || list.k != VK_OBJ || es.objs[list.r].cls != OC_ARRAY { return false; }
    return append_batch(es, parent, list.r, 0, es.objs[list.r].el_len);
}
fn append_batch(es: Es&, parent: i64, list: i64, base: i64, n: i64) -> bool {
    if n < 1 || n > 32 { return false; }
    var kids: i64[32] = [0; 32];
    for i in n {
        let c = node_of(es, if list < 0 { es.stack[base + i] } else { el_get(es, list, i) });
        if c < 0 || es.nodes[c].kind == NK_FRAGMENT || !can_append(es, parent, c) { return false; }
        for j in i { if kids[j] == c { return false; } }
        kids[i] = c;
    }
    for i in n { node_append(es, parent, kids[i]); }
    return true;
}
// A subset of valid HTML names which need no case conversion. Leave
// non-ASCII names, invalid names and custom elements to the prelude.
fn ordinary_tag(es: const Es&, name: i64) -> bool {
    if name >= 0 && name < 512 && ((tag_code_arr[name] as i64) & 65536) != 0 { return true; }
    let s = str_units(es, name);
    if s.len == 0 { return false; }
    for i in s.len {
        let c = s[i];
        if c >= 'a' && c <= 'z' { continue; }
        if i == 0 || c < '0' || c > '9' { return false; }
    }
    return true;
}
// DOM name folding is ASCII-only, including on strings with non-ASCII
// code units. The common already-lowercase case needs no allocation.
fn web_lower(es: Es&, id: i64) -> i64 {
    let s = es.strs[id];
    for i in s.len {
        let c = es.units[s.start + i];
        if c < 'A' || c > 'Z' { continue; }
        let start = es.units.len;
        for j in s.len {
            let v = ascii_lower(es.units[s.start + j] as i64);
            es.units.push(v as! u16);
        }
        return js_tail(es, start);
    }
    return id;
}
fn attr_name_valid(es: const Es&, id: i64) -> bool {
    if es.strs[id].len == 0 { return false; }
    for c in str_units(es, id) {
        if c == 0 || c == 9 || c == 10 || c == 12 || c == 13 ||
            c == ' ' || c == '/' || c == '=' || c == '>' { return false; }
    }
    return true;
}
fn initial_text(es: Es&, parent: i64, text: Val) -> bool {
    if parent < 0 || es.realms.len != 1 || text.k != VK_STR ||
        es.nodes[parent].kind != NK_ELEMENT { return false; }
    let tag = es.nodes[parent].name;
    if es.nodes[parent].ns == 0 && (tag == A_STYLE || tag == A_SCRIPT || tag == A_TEXTAREA) { return false; }
    let f = es.nodes[parent].first;
    let l = es.nodes[parent].last;
    let tlen = es.strs[text.r].len;
    if f < 0 {
        if tlen > 0 {
            let child = text_new(es, text.r);
            node_append(es, parent, child);
        }
        return true;
    }
    if f == l && es.nodes[f].kind == NK_TEXT {
        if tlen > 0 {
            // textContent replaces the Text node. Reuse its storage only
            // while script has no wrapper through which to observe identity.
            if es.nodes[f].wrap >= 0 { return false; }
            change_text(es, f, text.r);
        } else {
            node_detach(es, f);
        }
        return true;
    }
    if tlen == 0 && es.focus < 0 && es.tops_shown.count == 0 && nd_shadow(es, parent) < 0 {
        if es.nodes[parent].name == A_VIDEO || str_eq_ascii(es, es.nodes[parent].name, "audio") { return false; }
        // Fast-clear ordinary subtrees with no frames, styles, scripts, shadows, or special hooks.
        var n: i64 = f;
        while n >= 0 {
            let nk = es.nodes[n].kind;
            if nk == NK_ELEMENT {
                let tag = es.nodes[n].name;
                if es.nodes[n].ns != 0 || nd_shadow(es, n) >= 0 ||
                   tag == A_SCRIPT || tag == A_STYLE || tag == A_LINK || tag == A_IMG ||
                   tag == A_IFRAME || tag == A_FRAME || tag == A_OBJECT || tag == A_EMBED ||
                   tag == A_META || tag == A_SLOT || tag == A_BASE ||
                   tag == A_TEMPLATE || tag == A_FORM || tag == A_INPUT_TAG || tag == A_SELECT ||
                   tag == A_TEXTAREA || tag == A_BUTTON { return false; }
            } else if nk != NK_TEXT && nk != NK_COMMENT { return false; }
            n = node_next(es, n, parent);
        }
        var c: i64 = f;
        while c >= 0 {
            let nx: i64 = es.nodes[c].next;
            node_detach(es, c);
            c = nx;
        }
        return true;
    }
    return false;
}
// Attribute writes with no type-specific follow-up. Keep conversion,
// observer delivery, existing Attr wrappers and custom element reactions
// in JS. Named attribute setters do not dispatch through this.setAttribute.
fn simple_attribute(es: Es&, op: i64, base: i64, argc: i64, n: i64, ws: i64) -> bool {
    let receiver = es.stack[base - 1];
    if es.nodes[n].kind != NK_ELEMENT || es.objs[receiver.r].count != 0 || es.objs[receiver.r].seed_idx >= 0 { return false; }
    let u0 = es.els[ws];
    if u0 < PV_TAG || ((u0 >> 32) & 0xFFFF) != VK_OBJ { return false; }
    let wo: i64 = pv_r(u0);
    if es.objs[wo].cls != OC_ARRAY || es.objs[wo].el_len != 0 { return false; }
    let value = arg(es, base, argc, if op == 6 { 1 } else { 0 });
    if value.k != VK_STR { return false; }
    var key = if op == 7 { A_CLASS } else { A_ID };
    if op == 6 {
        let v = arg(es, base, argc, 0);
        if v.k != VK_STR || !attr_name_valid(es, v.r) { return false; }
        let name = if es.nodes[n].ns == 0 { web_lower(es, v.r) } else { v.r };
        if str_eq_ascii(es, name, "class") { key = A_CLASS; }
        else if str_eq_ascii(es, name, "id") { key = A_ID; }
        else if str_starts_ascii(es, name, "data-") || str_starts_ascii(es, name, "aria-") ||
            str_eq_ascii(es, name, "title") || str_eq_ascii(es, name, "role") { key = intern(es, name); }
        else { return false; }
    }
    // An ID can retarget a custom form control elsewhere in the tree.
    // Only that operation needs the JS path when such callbacks exist.
    if key == A_ID && es.els[ws + 5] != PV_FALSE { return false; }
    text_escape(es, value);
    attr_set(es, n, key, value.r);
    es.stack[base - 2] = v_undef();
    es.sp = base - 1;
    return true;
}
// Only original prelude templates can reach this tier. Method lookup and
// argument evaluation have already run. A guard miss resumes at the JS
// entry point without invoking any getter or mutating the tree.
fn host_leaf(es: Es&, op: i64, base: i64, argc: i64) -> bool {
    // The usual property lookup selected the original getter. A proxy,
    // a live list, or an arbitrary receiver must still run the JS body.
    if op == 4 {
        let v = es.stack[base - 1];
        if v.k != VK_OBJ || es.objs[v.r].cls != OC_ARGUMENTS || es.objs[v.r].d != 1 { return false; }
        es.stack[base - 2] = v_int(es.objs[v.r].el_len);
        es.sp = base - 1;
        return true;
    }
    if op == 10 {
        let n = node_of(es, es.stack[base - 1]);
        if n < 0 { return false; }
        let f = es.nodes[n].first;
        es.stack[base - 2] = if f >= 0 { v_node(es, f) } else { v_null() };
        es.sp = base - 1;
        return true;
    }
    if op >= 11 && op <= 16 {
        let n = node_of(es, es.stack[base - 1]);
        if n < 0 { return false; }
        if op == 11 {
            es.stack[base - 2] = v_int(es.nodes[n].kind as i64);
        } else if op == 12 {
            let nx = es.nodes[n].next;
            es.stack[base - 2] = if nx >= 0 { v_node(es, nx) } else { v_null() };
        } else if op == 13 {
            let pa = es.nodes[n].parent;
            es.stack[base - 2] = if pa >= 0 { v_node(es, pa) } else { v_null() };
        } else if op == 14 {
            let la = es.nodes[n].last;
            es.stack[base - 2] = if la >= 0 { v_node(es, la) } else { v_null() };
        } else if op == 15 {
            let pv = es.nodes[n].prev;
            es.stack[base - 2] = if pv >= 0 { v_node(es, pv) } else { v_null() };
        } else {
            if es.nodes[n].kind != NK_ELEMENT || es.nodes[n].ext >= 0 { return false; }
            es.stack[base - 2] = v_null();
        }
        es.sp = base - 1;
        return true;
    }
    if op == 17 || op == 18 {
        let v = es.stack[base - 1];
        if v.k != VK_OBJ || es.objs[v.r].cls != OC_NODE { return false; }
        let n = node_of(es, v);
        if n < 0 { return false; }
        let k = es.nodes[n].kind;
        if op == 17 && (k == NK_TEXT || k == NK_COMMENT || k == NK_DOCUMENT || k == NK_DOCTYPE || k == NK_FRAGMENT) {
            es.stack[base - 2] = v_str(es.nodes[n].name);
            es.sp = base - 1;
            return true;
        }
        if k == NK_ELEMENT {
            var no_sym = es.objs[v.r].count == 0;
            if !no_sym && !es.objs[v.r].indexed && es.objs[v.r].shape == -1 && es.objs[v.r].count <= 8 {
                no_sym = true;
                var pp: i64 = es.objs[v.r].first;
                while pp >= 0 {
                    if es.props[pp].key < 0 { no_sym = false; break; }
                    pp = es.props[pp].next;
                }
            }
            if no_sym {
                if es.nodes[n].ns != 0 {
                    es.stack[base - 2] = v_str(es.nodes[n].name);
                    es.sp = base - 1;
                    return true;
                }
                if (es.nodes[n].state & 32768) == 0 {
                    let nm = es.nodes[n].name;
                    let s = es.strs[nm];
                    var ub: u8[>..] = [];
                    var all_ascii = true;
                    for i in s.len {
                        let c = es.units[s.start + i] as i64;
                        if c >= 128 { all_ascii = false; break; }
                        ub.push((if c >= 97 && c <= 122 { c - 32 } else { c }) as u8);
                    }
                    if all_ascii {
                        es.stack[base - 2] = v_str(atom(es, ub[..]));
                        es.sp = base - 1;
                        return true;
                    }
                }
            }
        }
        return false;
    }
    if op == 5 || op == 9 { return false; } // guarded in scan_items and host_get
    let w = es.dom_watch;
    if w < 0 || es.realms.len != 1 || es.objs[w].el_len != 6 || es.objs[w].el_cap < 6 { return false; }
    let ws: i64 = es.objs[w].el_start;
    let u4 = es.els[ws + 4];
    if u4 != PV_FALSE && u4 != PV_UNDEF && u4 != PV_NULL && truthy(es, val_unpack(u4)) { return false; }
    let parent = node_of(es, es.stack[base - 1]);
    if parent < 0 { return false; }
    if op >= 6 && op <= 8 { return simple_attribute(es, op, base, argc, parent, ws); }
    let u3 = es.els[ws + 3];
    if u3 < PV_TAG || ((u3 >> 32) & 0xFFFF) != VK_OBJ { return false; }
    let mo: i64 = pv_r(u3);
    if es.objs[mo].cls != OC_MAP || es.maptabs[es.objs[mo].a].size != 0 { return false; }
    // A user-defined Map.size getter must still run in the slow path.
    if es.dom_map_size_ver != es.proto_ver {
        mark_proto(es, P_MAP);
        let p = own_prop(es, P_MAP, A_SIZE);
        if p < 0 || (es.props[p].flags & (PF_DELETED | PF_ACCESSOR)) != PF_ACCESSOR { return false; }
        let g = es.accessors[prop_access(es.props[p])].getter;
        if g < 0 || es.objs[g].cls != OC_NATIVE || es.objs[g].a != 806 { return false; }
        es.dom_map_size_ver = es.proto_ver;
    }
    let v = arg(es, base, argc, 0);
    var result = v_undef();
    if op == 0 {
        if parent != es.doc || v.k != VK_STR || arg(es, base, argc, 1).k != VK_UNDEF || !ordinary_tag(es, v.r) { return false; }
        var d: i64 = es.dom_doc_prop;
        if es.dom_doc_ver != es.proto_ver || d < 0 || es.props[d].key != es.dom_document || (es.props[d].flags & PF_DELETED) != 0 {
            mark_proto(es, es.global);
            d = own_prop(es, es.global, es.dom_document);
            if d < 0 { return false; }
            es.dom_doc_prop = d as i32;
            es.dom_doc_ver = es.proto_ver;
        }
        if (es.props[d].flags & PF_ACCESSOR) != 0 {
            let g = es.accessors[prop_access(es.props[d])].getter;
            if es.dom_doc_getter < 0 || g < 0 || es.objs[g].cls != OC_FUNC || es.objs[g].a != es.dom_doc_getter as i64 { return false; }
        } else {
            let dv = es.props[d].v;
            if dv < PV_TAG || ((dv >> 32) & 0xFFFF) != VK_OBJ || es.objs[pv_r(dv)].cls != OC_NODE || es.objs[pv_r(dv)].a != parent { return false; }
        }
        var name: i64 = v.r;
        if es.strs[name].atom != name {
            text_escape(es, v);
            name = intern(es, name);
        }
        result = v_node(es, node_new(es, NK_ELEMENT, name));
    } else {
        for i in 3 {
            let ui = es.els[ws + i];
            if ui < PV_TAG || ((ui >> 32) & 0xFFFF) != VK_OBJ { return false; }
            let ao: i64 = pv_r(ui);
            if es.objs[ao].cls != OC_ARRAY || es.objs[ao].el_len != 0 { return false; }
        }
        if op == 1 {
            if !try_append(es, parent, node_of(es, v)) { return false; }
            result = v;
        } else if op == 2 {
            if !append_batch(es, parent, -1, base, argc) { return false; }
        } else if !initial_text(es, parent, v) { return false; }
    }
    es.stack[base - 2] = result;
    es.sp = base - 1;
    return true;
}
// A plain, padded Base64 raster can go straight into the decoder.
// Return false for any other syntax so the general data URL parser
// handles whitespace, missing padding and errors.
fn image_base64(es: Es&, text: i64) -> bool {
    let n = es.strs[text].len;
    if n == 0 || n % 4 != 0 { return false; }
    var acc: i64 = 0;
    var bits: i64 = 0;
    for i in n {
        let c = unit_at(es, text, i);
        var d: i64 = 0;
        if c >= 65 && c <= 90 { d = c - 65; }
        else if c >= 97 && c <= 122 { d = c - 71; }
        else if c >= 48 && c <= 57 { d = c + 4; }
        else if c == 43 { d = 62; }
        else if c == 47 { d = 63; }
        else if c == 61 { return i == n - 1 || (i == n - 2 && unit_at(es, text, i+1) == 61); }
        else { return false; }
        acc = ((acc & 255) << 6) | d;
        bits += 6;
        if bits >= 8 { bits -= 8; es.isrc.push(((acc >> bits) & 255) as! u8); }
    }
    return true;
}
// A binding that can save a raw string ID in an untraced native record
// must promote its inputs. Reading a node, copying JS values into a list,
// consuming drawing data or sending a CDP reply has no such side effect.
fn native_text_inputs(es: Es&, id: i64, ab: i64, argc: i64) {
    match id {
        1429, 1438, 1453, 1576, 1578, 1619, 1620, 1622 => { return; }, // connected, isNode, metrics, zoom, walkNext, animStyles, typed bulk
        1486, 1487, 1497, 1498 => { return; }, // list, count, CDP promise replies
        1400, 1510, 1564, 1611 => { return; }, // wrappers and traced prototypes
        1430, 1431, 1433, 1434, 1435, 1436, 1439, 1442 => { return; }, // node reads, focus and state
        1424, 1425, 1444, 1689 => { return; }, // source traced with the compiled selector
        1414, 1482 => { return; }, // attribute lookups keep only the canonical name
        1411, 1583 => { return; }, // gc_text traces text nodes and layout boxes
        1441, 1473 => { return; }, // source copied into the compiler, URL traced by srcs
        1446, 1448 => { return; }, // parser returns its unread input to the JS caller
        1440, 1443, 1605 => { return; }, // synchronous post, traced hooks and queued callbacks
        1450, 1451, 1454, 1455, 1458, 1529 => { return; }, // geometry and text reads
        1579, 1582, 1587, 1588, 1590, 1591, 1592, 1593, 1596, 1599, 1600, 1612, 1626, 1627, 1628, 1629, 1630, 1631, 1632, 1633, 1634, 1635, 1636, 1637, 1638, 1639, 1654 => { return; }, // append and prelude setup
        1477 => { return; }, // gc_text traces each active animation overlay
        1585, 1603 => { return; }, // asciiLower and hasName only read the input
        1462, 1463, 1474, 1531, 1594, 1595, 1597, 1598 => { return; }, // UTF-8 conversion, image decode, draw
        _ => {},
    }
    // The node accessors take an opaque node wrapper first.
    let first = if (id >= 1402 && id <= 1422) || id == 1424 || id == 1425 || id == 1427 { 1 } else { 0 };
    for i in first..argc {
        let v = es.stack[ab+i];
        if v.k == VK_OBJ && es.objs[v.r].cls == OC_NODE { continue; }
        // The collector traces inline styles, their parsed values and
        // the frame URL. Newly generated URL strings can die with the node.
        if id == 1415 && i >= 2 && v.k == VK_STR && es.stack[ab+1].k == VK_STR &&
            (str_eq_ascii(es, es.stack[ab+1].r, "style") ||
            (is_el(es, node_of(es, es.stack[ab]), A_IFRAME) && str_eq_ascii(es, es.stack[ab+1].r, "src"))) { continue; }
        text_escape(es, v);
    }
}
fn pending_images(es: Es&, doc: i64) -> Val {
    let l = array_new(es);
    for i in es.cssi.len {
        let c = es.cssi[i];
        if c.how != 0 || c.doc != doc { continue; }
        es.cssi[i].how = 1;
        let o = array_new(es);
        el_push(es, o, v_int(i));
        el_push(es, o, v_str(c.url));
        if c.filter || c.source >= 0 { el_push(es, o, v_bool(c.filter)); }
        if c.source >= 0 { el_push(es, o, v_str(c.source)); }
        el_push(es, l, v_obj(o));
    }
    return v_obj(l);
}
recursive fn native_host(es: Es&, id: i64, f: i64, this: Val, ab: i64, argc: i64, construct: bool, nt: Val) -> Val, bool {
    // Byte bindings copy data or keep traced buffer/prototype references.
    // They never retain raw string IDs, even when passed a JS object.
    if id == 1614 || id == 1621 || (id >= 1464 && id <= 1472) || (id >= 1500 && id <= 1505) { return native_bytes(es, id, ab, argc); }
    if !text_untracked(es) { native_text_inputs(es, id, ab, argc); }
    let a0 = arg(es, ab, argc, 0);
    if id == 1655 { return v_num(es.gesture_at), true; }
    if id == 1616 && a0.k == VK_NUM {
        let start = es.units.len;
        units_num(es, a0.n);
        return v_str(str_from_tail(es, start)), true;
    }
    if id == 1615 || id == 1617 {
        // Only the prelude can supply a side-effect-free bulk operation.
        let batch = arg(es, ab, argc, 1);
        if a0.k == VK_OBJ && is_callable(es, batch) {
            var key = if id == 1615 { es.sort_key } else { es.number_map_key };
            if key == 0 {
                key = key_sym(es.syms.len);
                es.syms.push(Sym { private_kind: 2 });
                if id == 1615 { es.sort_key = key; }
                else { es.number_map_key = key; }
            }
            put_prop(es, a0.r, key, batch, 0);
        }
        return v_undef(), true;
    }
    // A read of pending image URLs or motion state need not evict
    // another document's current styles. Mutations invalidate styled_ver.
    if id == 1476 || (id == 1515 && a0.k != VK_OBJ) {
        let r = realm_now(es);
        // An explicit getAnimations() must take account of an iframe
        // resize even before the next host viewport notification.
        if id == 1476 && r > 0 && a0.k == VK_BOOL { sync_frame_layout(es, r); }
        if es.realms[r].styled_ver == max(es.render_all, es.realms[r].render_ver) {
            if id == 1476 && !es.css_motion { return v_null(), true; }
            if id == 1515 {
                let doc = if r == es.shown { es.doc } else { es.realms[r].doc };
                if !es.css_decode_bytes.contains(doc) { return pending_images(es, doc), true; }
            }
        }
    }
    if es.realms.len > 1 && about_document(id) {
        // the document of the node asked about, if it is in one
        let k = node_of(es, if id == 1495 { arg(es, ab, argc, 1) } else { a0 });
        let r = if k >= 0 { node_realm(es, k) } else { realm_now(es) };
        if (id >= 1450 && id <= 1458) || id == 1461 || id == 1526 || id == 1529 || id == 1609 || id == 1618 || id == 1619 || id == 1674 || id == 1677 || id == 1678 || id == 1684 || id == 1688 || id >= 1656 && id <= 1668 { sync_frame_layout(es, r); }
        show_realm(es, r);
    }
    if id == 1620 {
        let n = node_of(es,a0);
        if n >= 0 {
            if truthy(es,arg(es,ab,argc,1)) { es.anim_watch.insert(n,0); es.css_motion = true; }
            else { es.anim_watch.remove(n); }
        }
        return v_undef(), true;
    }
    if id == 1619 {
        let n = node_of(es, a0);
        if n < 0 || !in_flat_tree(es, n) { return v_null(), true; }
        style_now(es);
        let st = motion_style(es, n, motion_arg(arg(es, ab, argc, 1)));
        if st < 0 { return v_null(), true; }
        let o = array_new(es);
        for i in 8 { el_push(es, o, v_str(css_value_text(es, st, MOTION_PROPS[i]))); }
        return v_obj(o), true;
    }
    if (id >= 1490 && id < 1500) || id == 1601 || id == 1602 || id == 1606 || id == 1607 || id == 1608 { return native_page(es, id, f, this, ab, argc); }
    if id == 1574 { // fontGot(number, bytes): the file of a font that had none yet; false if it can't be read
        let t = web_str(es, arg(es, ab, argc, 1));
        let face = font_from(es, t);
        if face < 0 { return v_bool(false), true; }
        es.web_fonts[a0.n as! i64].face = face;
        fonts_changed(es);
        return v_bool(true), true;
    }
    // Called directly from a prelude method. The method frame already
    // knows its actual arity, without allocating an arguments object.
    if id == 1587 {
        if a0.k == VK_OBJ && es.objs[a0.r].cls == OC_ARRAY {
            // domWatch[1] and [2] are the Range and NodeIterator lists.
            for i in 1..3 {
                let v = el_get(es, a0.r, i);
                if v.k == VK_OBJ && es.objs[v.r].cls == OC_ARRAY { es.objs[v.r].c = WEAK_RECORDS; }
            }
        }
        if !es.hosted && es.dom_watch < 0 && argc >= 11 && a0.k == VK_OBJ && es.objs[a0.r].cls == OC_ARRAY {
            es.dom_watch = a0.r;
            es.dom_document = atom(es, "document");
            for i in 10 {
                let v = es.stack[ab + 1 + i];
                if v.k == VK_OBJ && es.objs[v.r].cls == OC_FUNC { es.tmpl_tier[es.objs[v.r].a] = (-2 - i) as i16; }
            }
            if argc >= 12 {
                let dg = es.stack[ab + 11];
                if dg.k == VK_OBJ && es.objs[dg.r].cls == OC_FUNC { es.dom_doc_getter = es.objs[dg.r].a as i32; }
            }
            if argc >= 13 {
                for j in 0..min(9, argc - 12) {
                    let gv = es.stack[ab + 12 + j];
                    if gv.k == VK_OBJ && es.objs[gv.r].cls == OC_FUNC { es.tmpl_tier[es.objs[gv.r].a] = (-12 - j) as i16; }
                }
            }
        }
        return v_undef(), true;
    }
    if id == 1611 {
        let key = arg(es, ab, argc, 1);
        if !is_ctor(es, a0) || key.k != VK_NUM || !(key.n >= -116 && key.n <= -100) { return v_undef(), true; }
        let r, ok = constructor_realm(es, a0.r);
        if !ok { return v_undef(), false; }
        let o = realm_proto(es, r, key.n as! i64);
        if o < 0 { return v_undef(), true; }
        return v_obj(o), true;
    }
    if id == 1588 { return v_int(backend_id(es, node_of(es, a0))), true; }
    if id == 1604 { return v_int(page_ticks(es)), true; }
    if id == 1605 {
        let realm = realm_now(es);
        if !es.no_timers && !es.realms[realm].gone && is_callable(es, a0) {
            var tr: i32 = 0;
            if argc >= 2 {
                let t1 = arg(es, ab, argc, 1);
                if t1.k == VK_NUM { tr = t1.n as! i32; }
                else if t1.k == VK_STR {
                    var kind = TRACE_TASK;
                    if str_eq_ascii(es, t1.r, "fetch") { kind = TRACE_NETWORK; }
                    else if str_eq_ascii(es, t1.r, "postMessage") { kind = TRACE_POSTMESSAGE; }
                    else if str_eq_ascii(es, t1.r, "microtask") { kind = TRACE_MICROTASK; }
                    tr = async_schedule(es, kind);
                }
            } else {
                tr = async_schedule(es, TRACE_TASK);
            }
            es.page_tasks.push(PageTask { callback: a0.r, realm: realm as i32, trace: tr });
        }
        return v_undef(), true;
    }
    if id == 1639 {
        var kind = TRACE_TASK;
        if a0.k == VK_STR {
            if str_eq_ascii(es, a0.r, "fetch") { kind = TRACE_NETWORK; }
            else if str_eq_ascii(es, a0.r, "postMessage") { kind = TRACE_POSTMESSAGE; }
            else if str_eq_ascii(es, a0.r, "microtask") { kind = TRACE_MICROTASK; }
        }
        return v_int(async_schedule(es, kind) as i64), true;
    }
    if id == 1603 {
        if es.doc_quirks { return v_bool(true), true; }
        let s = web_str(es, a0);
        let u = str_units(es, s);
        let a = existing_atom(es, u, str_hash_units(u));
        return v_bool(a >= 0 && es.names_used.contains(a)), true;
    }
    if id == 1689 {
        // byId(root, id): the first element below root with exactly this id, or null
        let n = node_of(es, a0);
        let u = str_units(es, web_str(es, arg(es, ab, argc, 1)));
        let k = existing_atom(es, u, str_hash_units(u));
        if n < 0 || k < 0 || u.len == 0 { return v_null(), true; }
        var one = id_holder(es, k, n);
        if one == -2 {
            one = node_next(es, n, n);
            while one >= 0 && !(es.nodes[one].kind == NK_ELEMENT && has_id(es, one, k)) { one = node_next(es, one, n); }
        }
        return v_node(es, one), true;
    }
    if id == 1599 && a0.k == VK_OBJ {
        // Only used on freshly constructed interface prototypes. Update
        // their own class descriptors without materializing JS copies.
        if es.objs[a0.r].seed_idx >= 0 { seed_materialize_all_props(es, a0.r); }
        var p = es.objs[a0.r].first;
        while p >= 0 {
            let item = es.props[p];
            if (item.flags & (PF_CONF | PF_ENUM)) == PF_CONF && !key_is_sym(item.key) {
                let key = str_units(es, item.key);
                if (key.len == 0 || key[0] != 95) && !str_eq_ascii(es, item.key, "constructor") {
                    es.props[p].flags = (item.flags | PF_ENUM) as u8;
                }
            }
            p = item.next;
        }
        return v_undef(), true;
    }
    if id == 1600 && a0.k == VK_OBJ {
        // The prelude supplies a literal with named getter/setter pairs.
        // Each target gets its own descriptors and function identities.
        let source = arg(es, ab, argc, 1);
        if source.k != VK_OBJ { return v_undef(), true; }
        if es.objs[source.r].seed_idx >= 0 { seed_materialize_all_props(es, source.r); }
        var p = es.objs[source.r].first;
        while p >= 0 {
            let item = es.props[p];
            if (item.flags & PF_ACCESSOR) != 0 {
                let pair = es.accessors[prop_access(item)];
                put_accessor(es, a0.r, item.key, pair.getter, pair.setter, item.flags);
            }
            p = item.next;
        }
        return v_undef(), true;
    }
    if id == 1596 && a0.k == VK_OBJ {
        // The prelude also installs accessors with defineProperty. Name
        // those at interface setup, leaving user-defined descriptors alone.
        if es.objs[a0.r].seed_idx >= 0 { seed_materialize_all_props(es, a0.r); }
        var p = es.objs[a0.r].first;
        while p >= 0 {
            let item = es.props[p];
            let acc = prop_access(item);
            if acc > 0 && !key_is_sym(item.key) {
                let pair = es.accessors[acc];
                if pair.getter >= 0 { set_accessor_name(es, pair.getter, item.key, 1); }
                if pair.setter >= 0 { set_accessor_name(es, pair.setter, item.key, 2); }
            }
            p = item.next;
        }
        return v_undef(), true;
    }
    if id == 1631 {
        let n = node_of(es, a0);
        return v_int(if n >= 0 { es.nodes[n].child_ver as i64 } else { es.dom_ver }), true;
    }
    if id == 1632 {
        return typed_copy_within(es, a0, arg(es, ab, argc, 1), arg(es, ab, argc, 2), arg(es, ab, argc, 3)), true;
    }
    if id == 1633 {
        if a0.k == VK_OBJ && es.objs[a0.r].cls == OC_PROXY { es.objs[a0.r].c = -2; }
        return a0, true;
    }
    if id == 1634 {
        let on = truthy(es, a0);
        es.realms[es.realm].dom_inspect = on;
        var any = false;
        for i in es.realms.len { if !es.realms[i].gone && es.realms[i].dom_inspect { any = true; break; } }
        es.any_dom_inspect = any;
        if !on {
            var keep: DomMut[>..] = [];
            for m in es.dom_muts { if m.realm != es.realm as i32 { keep.push(m); } }
            es.dom_muts.clear();
            es.dom_muts.append(keep[..]);
        }
        return v_undef(), true;
    }
    if id == 1635 {
        if es.dom_muts.len == 0 { return v_str(atom(es, "")), true; }
        let r = es.realm as i32;
        var found = false;
        for m in es.dom_muts { if m.realm == r { found = true; break; } }
        if !found { return v_str(atom(es, "")), true; }
        let start = es.out.len;
        out(es, "[");
        var first = true;
        var keep: DomMut[>..] = [];
        for m in es.dom_muts {
            if m.realm != r { keep.push(m); continue; }
            if !first { out(es, ","); }
            first = false;
            out(es, "{\"k\":"); out_int(es, m.kind);
            if m.kind == 1 {
                out(es, ",\"p\":"); out_int(es, backend_id(es, m.parent));
                out(es, ",\"prev\":"); out_int(es, if m.prev >= 0 { backend_id(es, m.prev) } else { 0 });
                var cnt: i64 = 0;
                var ch = es.nodes[m.parent].first;
                while ch >= 0 { cnt += 1; ch = es.nodes[ch].next; }
                out(es, ",\"cnt\":"); out_int(es, cnt);
                out(es, ",\"node\":"); out_node_shallow(es, m.node);
            } else if m.kind == 2 {
                out(es, ",\"p\":"); out_int(es, backend_id(es, m.parent));
                out(es, ",\"id\":"); out_int(es, backend_id(es, m.node));
                var cnt: i64 = 0;
                var ch = es.nodes[m.parent].first;
                while ch >= 0 { cnt += 1; ch = es.nodes[ch].next; }
                out(es, ",\"cnt\":"); out_int(es, cnt);
            } else if m.kind == 3 {
                out(es, ",\"id\":"); out_int(es, backend_id(es, m.node));
                out(es, ",\"name\":"); out_q(es, m.name);
                out(es, ",\"val\":"); out_q(es, m.val);
            } else if m.kind == 4 {
                out(es, ",\"id\":"); out_int(es, backend_id(es, m.node));
                out(es, ",\"name\":"); out_q(es, m.name);
            } else if m.kind == 5 {
                out(es, ",\"id\":"); out_int(es, backend_id(es, m.node));
                out(es, ",\"val\":"); out_q(es, m.val);
            } else if m.kind == 6 {
                out(es, ",\"p\":"); out_int(es, backend_id(es, m.parent));
                out(es, ",\"node\":"); out_node_shallow(es, m.node);
            }
            out(es, "}");
        }
        out(es, "]");
        es.dom_muts.clear();
        es.dom_muts.append(keep[..]);
        return v_str(take_output_string(es, start)), true;
    }
    if id == 1636 {
        var ub: u8[>..] = [];
        ua_css(ub);
        return v_str(str_new(es, ub[..])), true;
    }
    if id == 1637 {
        let n = node_of(es, a0);
        if n < 0 || es.nodes[n].kind != NK_ELEMENT { return v_null(), true; }
        let sel_s = web_str(es, arg(es, ab, argc, 1));
        let pe_v = arg(es, ab, argc, 2);
        var pe: i64 = -1;
        if pe_v.k == VK_STR && es.strs[pe_v.r].len > 0 { pe = intern(es, pe_v.r); }
        let ar_root = node_of(es, arg(es, ab, argc, 3));
        let cont_v = arg(es, ab, argc, 4);
        let scope_v = arg(es, ab, argc, 5);
        let is_ua = argc >= 7 && truthy(es, arg(es, ab, argc, 6));
        style_now(es);
        if cont_v.k == VK_STR && es.strs[cont_v.r].len > 0 { layout_update(es); }
        let saved_any = es.sel_ns_any;
        if is_ua {
            es.sel_ns.clear();
            es.sel_ns_any = 0;
            es.sel_ns.push(atom(es, "svg")); es.sel_ns.push(1);
            es.sel_ns.push(atom(es, "math")); es.sel_ns.push(2);
        }
        let l = sel_compile(es, sel_s);
        if is_ua {
            es.sel_ns.clear();
            es.sel_ns_any = saved_any;
        }
        if l < 0 || es.sel[l] < 1 { return v_null(), true; }
        let c = es.sel[l + 1];
        if es.sel[c + 1] != pe { return v_null(), true; }
        let root = node_root(es, n);
        let host = nd_shadow(es, n);
        let part = es.sel[c + 3] == 'p';
        var slotted = false;
        if part {
            var outer = nd_host(es, root);
            while outer >= 0 && node_root(es, outer) != ar_root { outer = nd_host(es, node_root(es, outer)); }
            if outer < 0 { return v_null(), true; }
        } else if ar_root >= 0 {
            slotted = es.sel[c + 3] == 's';
            if slotted {
                let np = es.nodes[n].parent;
                var at = if np >= 0 && es.nodes[np].kind == NK_ELEMENT && nd_shadow(es, np) >= 0 { slot_of(es, n) } else { -1 };
                while at >= 0 && node_root(es, at) != ar_root { at = slot_of(es, at); }
                if at < 0 { return v_null(), true; }
            } else if ar_root != root && ar_root != host { return v_null(), true; }
        }
        // Evaluate nested @scope chain if provided as [startText, endText, ownerNode, ...].
        var sc_root: i64 = -1;
        var has_scope = false;
        var proximity: i64 = 0;
        if scope_v.k == VK_OBJ && es.objs[scope_v.r].el_len >= 3 {
            has_scope = true;
            let saved_sc = es.scopes.len;
            var up_sc: i64 = -1;
            var si: i64 = 0;
            var ok_sc = true;
            while si + 2 < es.objs[scope_v.r].el_len {
                let st_v = el_get(es, scope_v.r, si);
                let en_v = el_get(es, scope_v.r, si + 1);
                let ow_v = el_get(es, scope_v.r, si + 2);
                var st_sel: i64 = -1;
                var en_sel: i64 = -1;
                if st_v.k == VK_STR && es.strs[st_v.r].len > 0 {
                    st_sel = sel_compile(es, st_v.r);
                    if st_sel < 0 { ok_sc = false; break; }
                }
                if en_v.k == VK_STR && es.strs[en_v.r].len > 0 {
                    en_sel = sel_compile(es, en_v.r);
                    if en_sel < 0 { ok_sc = false; break; }
                }
                let ow = node_of(es, ow_v);
                es.scopes.push(CssScope { start: st_sel as i32, end: en_sel as i32, up: up_sc as i32, owner: ow as i32 });
                up_sc = es.scopes.len - 1;
                si += 3;
            }
            if ok_sc && up_sc >= 0 { sc_root = css_scope_match(es, n, up_sc, ar_root); }
            es.scopes.resize(saved_sc);
            if sc_root < 0 { return v_null(), true; }
            var cur = n;
            let sh_host = if ar_root >= 0 { nd_host(es, ar_root) } else { -1 };
            while cur >= 0 && cur != sc_root {
                proximity += 1;
                let p = es.nodes[cur].parent;
                if p >= 0 && es.nodes[p].kind == NK_ELEMENT { cur = p; }
                else if p == ar_root && sh_host >= 0 { cur = sh_host; }
                else { break; }
            }
        }
        let is_host_rule = !slotted && ar_root >= 0 && ar_root == host;
        if !slotted {
            if is_host_rule && has_scope {
                if sc_root != n || !sel_uses_scope(es, c) { return v_null(), true; }
            } else if is_host_rule || ever_parsed_host {
                if is_host_rule != sel_hosts(es, c, 0) { return v_null(), true; }
            }
        }
        if part { es.part_target_root = ar_root; es.part_matched_host = -1; }
        let match_scope = if has_scope { sc_root } else if part { ar_root } else { root };
        if !sel_complex(es, n, c, 0, match_scope) { return v_null(), true; }
        if cont_v.k == VK_STR && es.strs[cont_v.r].len > 0 {
            let cs = es.strs[cont_v.r];
            var p = cs.start;
            let hi = cs.start + cs.len;
            while p < hi {
                var e = p;
                while e < hi && es.units[e] as i64 != 10 { e += 1; }
                var any_c = false;
                var q = p;
                loop {
                    let comma = css_scan(es, q, e, ',', -1, -1);
                    if cq_one(es, n, q, comma, pe >= 0, false) { any_c = true; break; }
                    if comma >= e { break; }
                    q = comma + 1;
                }
                if !any_c { return v_null(), true; }
                p = e + 1;
            }
        }
        let out_a = array_new(es);
        el_push(es, out_a, v_int(es.sel[c] as i64));
        el_push(es, out_a, v_int(proximity));
        el_push(es, out_a, v_int(if is_host_rule { 1 } else { 0 }));
        el_push(es, out_a, v_int(if slotted { 1 } else { 0 }));
        el_push(es, out_a, v_int(if part { 1 } else { 0 }));
        return v_obj(out_a), true;
    }
    if id == 1640 {
        let n = node_of(es, a0);
        let pe_v = arg(es, ab, argc, 1);
        let pe = if pe_v.k == VK_STR && es.strs[pe_v.r].len > 0 { intern(es, pe_v.r) } else { 0 };
        let elem_scoped = truthy(es, arg(es, ab, argc, 2));
        let dv = arg(es, ab, argc, 3);
        let dashed = if dv.k == VK_STR && es.strs[dv.r].len > 0 { dv.r } else { -1 };
        let uv = arg(es, ab, argc, 4);
        let ua = if uv.k == VK_STR && es.strs[uv.r].len > 0 { uv.r } else { -1 };
        return v_num(css_random_base(es, n, pe, elem_scoped, dashed, ua)), true;
    }
    if id == 1638 {
        let n = node_of(es, a0);
        let mask = arg(es, ab, argc, 1).n as! i64;
        if n >= 0 {
            if mask == 0 { es.forced_pseudo.remove(n); }
            else { es.forced_pseudo.insert(n, mask); }
            touch_document(es, n);
        }
        return v_undef(), true;
    }
    if id == 1593 {
        // Only the prelude can attach a snapshot. The proxy already
        // retains the JS array through the closure, and GC traces pv.
        let a1 = arg(es, ab, argc, 1);
        let a2 = arg(es, ab, argc, 2);
        let handler = arg(es, ab, argc, 3);
        let version = arg(es, ab, argc, 4);
        let owner = node_of(es, arg(es, ab, argc, 5));
        let cur_ver = if owner >= 0 { es.nodes[owner].child_ver as i64 } else { es.dom_ver };
        if a0.k == VK_OBJ && es.objs[a0.r].cls == OC_PROXY &&
           a1.k == VK_OBJ && es.objs[a1.r].cls == OC_ARRAY &&
           a2.k == VK_OBJ && es.objs[a2.r].cls == OC_PLAIN &&
           handler.k == VK_OBJ && es.objs[a0.r].a == a2.r && es.objs[a0.r].b == handler.r &&
           version.k == VK_NUM && version.n == cur_ver as f64 {
            es.objs[a0.r].pv = val_pack(a1);
            es.objs[a0.r].c = owner;
            es.objs[a0.r].d = cur_ver;
        }
        return v_undef(), true;
    }
    if id == 1591 { return v_bool(is_ctor(es, a0)), true; }
    if id == 1612 && a0.k == VK_OBJ {
        let o = es.objs[a0.r];
        var r: i64 = max(0, o.owner_realm);
        if o.cls == OC_FUNC { r = world_realm(fn_world(o.pv)); }
        else if child_builtin(o) { r = world_realm(pv_r(o.pv)); }
        if es.realms[r].gone { return v_undef(), true; }
        return hook_at(es, r, "acceptFilter"), true;
    }
    if id == 1627 {
        let sr = node_of(es, a0);
        if sr >= 0 {
            nd_set_slot_manual(es, sr, truthy(es, arg(es, ab, argc, 1)));
            dom_touch(es);
        }
        return v_undef(), true;
    }
    if id == 1628 {
        let sl = node_of(es, a0);
        let arr = arg(es, ab, argc, 1);
        if sl >= 0 {
            let s0 = nd_slot_start(es, sl);
            let sn = nd_slot_len(es, sl);
            for i in sn {
                let prev = es.slot_pool[s0 + i];
                if prev >= 0 && prev < es.nodes.len && nd_slot_node(es, prev) == sl { nd_set_slot_node(es, prev, -1); }
            }
            let n0 = es.slot_pool.len;
            var nn = 0;
            if arr.k == VK_OBJ {
                for i in es.objs[arr.r].el_len {
                    let c = node_of(es, el_get(es, arr.r, i));
                    if c < 0 { continue; }
                    nd_set_slot_node(es, c, sl);
                    es.slot_pool.push(c);
                    nn += 1;
                }
            }
            nd_set_slot_span(es, sl, n0, nn);
            dom_touch(es);
        }
        return v_undef(), true;
    }
    if id == 1629 {
        if a0.k == VK_OBJ {
            var cur = a0.r;
            var steps = 0;
            while cur >= 0 && steps < 32 {
                if es.objs[cur].cls != OC_PROXY { es.objs[cur].immutable_proto = true; }
                let nxt = es.objs[cur].proto;
                if es.objs[cur].cls == OC_PROXY {
                    let pv, ok = proxy_get_proto(es, cur);
                    if !ok || pv.k != VK_OBJ { break; }
                    cur = pv.r;
                } else { cur = nxt; }
                steps += 1;
            }
        }
        return v_undef(), true;
    }
    if id == 1630 {
        let s = web_str(es, a0);
        es.doc_lang = if es.strs[s].len > 0 { parse_lang_tag(es, s, false) } else { -1 };
        touch_shown(es);
        return v_undef(), true;
    }
    if id == 1626 && a0.k == VK_OBJ {
        var cur: i64 = a0.r;
        var r: i64 = -1;
        while cur >= 0 {
            let o = es.objs[cur];
            if o.cls == OC_FUNC { r = world_realm(fn_world(o.pv)); break; }
            if child_builtin(o) { r = world_realm(pv_r(o.pv)); break; }
            if o.cls == OC_BOUND { cur = o.a; continue; }
            if o.cls == OC_PROXY {
                if o.b < 0 || !is_callable(es, v_obj(cur)) { r = max(0, o.owner_realm); break; }
                cur = o.a;
                continue;
            }
            r = max(0, o.owner_realm);
            break;
        }
        if r < 0 { r = 0; }
        if es.realms[r].gone { return v_undef(), true; }
        return hook_at(es, r, "invokeListener"), true;
    }
    if id == 1592 {
        // Run the relevant prelude hook in the realm of the callback.
        // Follow bound functions and proxies without invoking JS getters.
        if a0.k != VK_OBJ { return v_undef(), true; }
        var target: i64 = a0.r;
        while target >= 0 {
            let cls = es.objs[target].cls;
            if cls == OC_FUNC {
                let r = world_realm(fn_world(es.objs[target].pv));
                // Is the document of the callback gone?
                if arg(es, ab, argc, 1).k == VK_NUM { return v_bool(es.realms[r].gone), true; }
                if truthy(es, arg(es, ab, argc, 1)) { return hook_at(es, r, "deliverMutations"), true; }
                return hook_at(es, r, "report"), true;
            }
            if cls != OC_PROXY && cls != OC_BOUND { break; }
            target = es.objs[target].a;
        }
        return v_undef(), true;
    }
    if id == 1590 {
        if a0.k == VK_NUM && a0.n >= 1.0 && a0.n < es.next_backend as f64 {
            let n = backend_node(es, a0.n as! i64);
            if n >= 0 && node_realm(es, n) == realm_now(es) && (es.nodes[n].kind == NK_ELEMENT || truthy(es, arg(es, ab, argc, 1))) {
                return v_node(es, n), true;
            }
        }
        return v_null(), true;
    }
    if id == 1584 { return v_int(if es.fp > 0 { es.frames[es.fp - 1].argc } else { 0 }), true; }
    if id == 1585 && a0.k == VK_STR { return v_str(web_lower(es, a0.r)), true; }
    if id == 1586 { return v_bool(a0.k == VK_STR && attr_name_valid(es, a0.r)), true; }
    if id == 1581 {
        if a0.k != VK_STR || !ordinary_tag(es, a0.r) { return v_null(), true; }
        let name = intern(es, a0.r);
        return v_node(es, node_new(es, NK_ELEMENT, name)), true;
    }
    if id == 1582 {
        return v_bool(append_many(es, node_of(es, a0), arg(es, ab, argc, 1))), true;
    }
    if id == 1583 {
        return v_bool(initial_text(es, node_of(es, a0), arg(es, ab, argc, 1))), true;
    }
    if id == 1579 {
        return v_bool(try_append(es, node_of(es, a0), node_of(es, arg(es, ab, argc, 1)))), true;
    }
    if id == 1578 {
        // TreeWalker without a callback. Skip unrequested node types
        // without materializing JS wrappers or crossing back into the VM.
        let at = node_of(es, a0);
        let root = node_of(es, arg(es, ab, argc, 1));
        let show = arg(es, ab, argc, 2).n as! i64;
        if show == -4 { return v_bool(es.any_on_attr || es.realms.len > 1), true; }
        if show == -3 { return v_bool(at >= 0 && node_has_on_attr(es, at)), true; }
        if at < 0 || root < 0 { return v_null(), true; }
        var c = node_next(es, at, root);
        if show == -2 {
            while c >= 0 && es.nodes[c].wrap < 0 && nd_shadow(es, c) < 0 && !node_has_on_attr(es, c) {
                c = node_next(es, c, root);
            }
            return v_node(es, c), true;
        }
        while c >= 0 && (show & (1 << (es.nodes[c].kind - 1))) == 0 { c = node_next(es, c, root); }
        return v_node(es, c), true;
    }
    if id == 1577 {
        // renderVersion(1 of any document, 2 with scrolling too): what depends on
        // where things are also changes when anything is scrolled.
        let version = if truthy(es, a0) { es.render_tree } else { es.realms[realm_now(es)].render_ver };
        let moved = if a0.k == VK_NUM && a0.n == 2.0 { es.scroll_seq } else { 0 };
        return v_int(max(es.render_all, version) + moved), true;
    }
    if id == 1576 { // zoom(element): how much bigger than they say its lengths are
        style_now(es);
        let n = node_of(es, a0);
        if n < 0 || es.nodes[n].style < 0 { return v_int(1), true; }
        return v_num(st_zoom(es, es.nodes[n].style)), true;
    }
    if id == 1575 { // fontWants(whether to lay out first): the numbers of fonts without a file that text goes by
        let r = realm_now(es);
        if truthy(es, a0) { font_scan_wanted(es, r); }
        let l = array_new(es);
        for i in es.web_fonts.len {
            let w = es.web_fonts[i];
            if w.live && w.wanted && w.face < 0 && w.realm == r { es.web_fonts[i].wanted = false; el_push(es, l, v_int(i)); }
        }
        return v_obj(l), true;
    }
    if id == 1520 { // addFont(bytes or null, family, lowest weight, highest, slant, characters, limits, axis settings, features, sheet owner, offset): its number or null
        var face: i64 = -1;
        if a0.k != VK_NULL {
            let t = web_str(es, a0);
            face = font_from(es, t);
            if face < 0 { return v_null(), true; }
        }
        let name = intern(es, web_str(es, arg(es, ab, argc, 1)));
        let lo = arg(es, ab, argc, 2).n; let hi = arg(es, ab, argc, 3).n;
        let at = es.font_ranges.len;
        let which = web_str(es, arg(es, ab, argc, 5));
        let z = es.strs[which];
        var num: i64 = -1;
        for i in z.len + 1 {
            let c = if i < z.len { es.units[z.start + i] as i64 } else { 32 };
            if c >= '0' && c <= '9' { num = max(num, 0) * 10 + c - '0'; } else if num >= 0 { es.font_ranges.push(num); num = -1; }
        }
        let owner = node_of(es, arg(es, ab, argc, 9));
        let offset = if owner < 0 { -1 } else { arg(es, ab, argc, 10).n as! i64 };
        es.web_fonts.push(WebFont { family: name, lo: lo, hi: hi, slant: arg(es, ab, argc, 4).n as! i64, face: face, realm: realm_now(es), ranges_at: at, ranges_n: (es.font_ranges.len - at) / 2, owner: owner, offset: offset });
        web_font_limits(es, arg(es, ab, argc, 6), arg(es, ab, argc, 7), arg(es, ab, argc, 8));
        fonts_changed(es);
        return v_int(es.web_fonts.len - 1), true;
    }
    if id == 1522 { // useFont(number, family, lowest weight, highest, slant, characters, limits, axis settings, features): a font again, under another number
        let face = es.web_fonts[a0.n as! i64].face;
        let name = intern(es, web_str(es, arg(es, ab, argc, 1)));
        let lo = arg(es, ab, argc, 2).n; let hi = arg(es, ab, argc, 3).n;
        let at = es.font_ranges.len;
        let which = web_str(es, arg(es, ab, argc, 5));
        let z = es.strs[which];
        var num: i64 = -1;
        for i in z.len + 1 {
            let c = if i < z.len { es.units[z.start + i] as i64 } else { 32 };
            if c >= '0' && c <= '9' { num = max(num, 0) * 10 + c - '0'; } else if num >= 0 { es.font_ranges.push(num); num = -1; }
        }
        es.web_fonts.push(WebFont { family: name, lo: lo, hi: hi, slant: arg(es, ab, argc, 4).n as! i64, face: face, realm: realm_now(es), ranges_at: at, ranges_n: (es.font_ranges.len - at) / 2 });
        web_font_limits(es, arg(es, ab, argc, 6), arg(es, ab, argc, 7), arg(es, ab, argc, 8));
        fonts_changed(es);
        return v_int(es.web_fonts.len - 1), true;
    }
    if id == 1524 { // randomBytes(buffer, from, n), from the system's own source
        let at = es.objs[a0.r].a + (arg(es, ab, argc, 1).n as! i64);
        let n = arg(es, ab, argc, 2).n as! i64;
        var got: u64 = 0;
        for i in n {
            if i % 8 == 0 { got = random_seed(); }
            es.bytes[at + i] = (got & 255) as! u8;
            got = got >> 8;
        }
        return a0, true;
    }
    if id == 1539 { // systemColor(name, dark): 0xRRGGBBAA or -1
        let name = intern(es, web_str(es, a0));
        let dark = arg(es, ab, argc, 1);
        return v_int(col_system(es, name, truthy(es, dark))), true;
    }
    if id == 1523 { // colorName(name): 0xRRGGBBAA or -1
        let hit = es.css_colors.get(intern(es, web_str(es, a0)));
        if hit { return v_int(hit), true; }
        return v_int(-1), true;
    }
    if id == 1521 { es.web_fonts[a0.n as! i64].live = false; fonts_changed(es); return v_undef(), true; }
    if id >= 1540 && id < 1565 { return native_wasm(es, id, ab, argc); }
    if id == 1518 { // knowProps(name): a property only the prelude knows
        let s = web_str(es, a0);
        es.css_known.insert(intern(es, s), 1);
        return v_undef(), true;
    }
    if id == 1519 { // registered(name [, syntax, inherits, initial value or null]): the syntax a custom property is registered with
        // registered(): a number that differs when the registrations do
        if argc == 0 {
            if es.realms.len > 1 { show_realm(es, realm_now(es)); }
            style_update(es);
            var h: i64 = 0;
            for i in es.regs.len {
                let r = es.regs[i];
                for x in [r.name, r.syntax, r.initial, if r.inherits { 1 } else { 0 }] { h = (h * 31 + x + 2) % 4503599627370449; }
            }
            return v_num(h as f64), true;
        }
        let nm = web_str(es, a0);
        let name = intern(es, nm);
        let a = arg(es, ab, argc, 1);
        if a.k == VK_STR {
            let c = arg(es, ab, argc, 3);
            var initial: i64 = -1;
            if c.k == VK_STR { initial = c.r; }
            let b = truthy(es, arg(es, ab, argc, 2));
            es.reg_js.push(CssReg { name: name, syntax: a.r, inherits: b, initial: initial });
            dom_touch(es);
            return v_undef(), true;
        }
        for r in es.reg_js { if r.name == name { return v_str(r.syntax), true; } }
        style_update(es);
        let at = dict_or(es.reg_at, name, -1);
        if at >= 0 { return v_str(es.regs[at].syntax), true; }
        return v_null(), true;
    }
    if id == 1517 { return native_unit_px(es, a0, arg(es, ab, argc, 1), arg(es, ab, argc, 2)); }
    if id == 1526 { return native_computed(es, a0, arg(es, ab, argc, 1), arg(es, ab, argc, 2)); }
    if id == 1529 { return native_layout(es, id, a0, arg(es, ab, argc, 1), arg(es, ab, argc, 2)); }
    if id == 1528 { return v_num(es.dom_ver as f64), true; }
    if id == 1527 { return native_customs(es, a0); }
    if id == 1525 {
        let up = truthy(es, arg(es, ab, argc, 2));
        let mode = arg(es, ab, argc, 4);
        var m: i64 = 0;
        if mode.k == VK_NUM { m = mode.n as! i64; }
        return native_cascaded(es, a0, arg(es, ab, argc, 1), up, arg(es, ab, argc, 3), m);
    }
    if id == 1512 { // svgInfo(element, 0 for its bounding box | 1 for its length | 2 for the point that far along | 3, 4 whether a point is inside or on it, ...)
        let x = arg(es, ab, argc, 2);
        let y = arg(es, ab, argc, 3);
        let n = node_of(es, a0);
        let mode = arg(es, ab, argc, 1).n as! i64;
        if mode == 9 {
            let scale = arg(es, ab, argc, 4).n;
            if n >= 0 && num_is_finite(x.n) && num_is_finite(y.n) && num_is_finite(scale) {
                es.svg_pan.insert(n, SvgPan { x: x.n, y: y.n, scale: scale });
                touch_shown(es);
            }
            return v_undef(), true;
        }
        return svg_info(es, n, mode, x.n, y.n), true;
    }
    if id == 1515 { // imageWants(): images the styles newly mention, [number, text, filter?, source?]
        if a0.k == VK_OBJ { pdf_wants(es, a0); }
        else { style_now(es); }
        return pending_images(es, es.doc), true;
    }
    if id == 1516 { // imageGot(number, image or -1, root of an svg, width, height)
        let i = a0.n as! i64;
        let m = arg(es, ab, argc, 1);
        let n = node_of(es, arg(es, ab, argc, 2));
        es.raster_ver = -1;
        // Markers and generated images can change intrinsic sizes
        // and even the kind of box used for a fallback marker.
        if es.cssi[i].affects_layout && (m.k == VK_NUM && m.n >= 0.0 || n >= 0) {
            es.layout_ver = -1;
            es.dl_ver = -1;
        }
        es.cssi[i].how = 3;
        if m.k == VK_NUM && m.n >= 0.0 {
            let img = m.n as! i64;
            es.cssi[i].how = 2;
            es.cssi[i].img = img;
            let doc = es.cssi[i].doc;
            var bytes = es.imgs[img].room;
            let previous = es.css_decode_bytes.get(doc);
            if previous { bytes += previous; }
            es.css_decode_bytes.insert(doc, bytes);
        }
        else if n >= 0 { let w = arg(es, ab, argc, 3); let h = arg(es, ab, argc, 4); es.cssi[i].how = 2; es.cssi[i].node = n; es.cssi[i].w = w.n; es.cssi[i].h = h.n; }
        return v_undef(), true;
    }
    if (id >= 1530 && id < 1565) || id == 1589 || id == 1610 { return cv_native(es, id, ab, argc); }
    if id >= 1507 && id < 1565 { return native_realm(es, id, a0, arg(es, ab, argc, 1), arg(es, ab, argc, 2)); }
    let a1 = arg(es, ab, argc, 1);
    let a2 = arg(es, ab, argc, 2);
    if id == 1460 {
        if argc >= 1 && truthy(es, a0) && !es.font_unit_used && !es.sd_full && es.realms.len == 1 && es.style_ver == es.dom_ver {
            es.dom_ver += 1;
            es.render_all = es.dom_ver;
            es.style_ver = es.dom_ver;
            es.realms[es.shown].styled_ver = es.dom_ver;
            es.layout_struct_dirty = true;
            es.layout_ver = -1;
            es.raster_ver = -1;
        } else {
            dom_touch(es);
        }
        return v_undef(), true;
    }
    if id == 1506 { // checkpoint(): microtasks run when none of the page's code is on the stack
        for i in es.fp { if !is_prelude(es, es.frames[i].tmpl) { return v_undef(), true; } }
        // A listener dispatched by a promise reaction must finish before
        // the next queued reaction, even if only platform frames remain.
        run_microtasks(es);
        return v_undef(), true;
    }
    if id == 1642 || id == 1643 {
        // Session parameters are copied in both directions. The module
        // borrows the input only for this call and owns no script memory.
        var params: i64[12] = [0; 12];
        if id == 1643 && argc == 0 { return v_int(ks_audio(params[..0], es.bytes[..0], es.bytes[..0], es.itmp[..0])), true; }
        if argc == 0 { return v_int(ks_codec(params[..0], es.bytes[..0], es.itmp[..0])), true; }
        if a0.k != VK_OBJ || es.objs[a0.r].cls != OC_ARRAY { return v_null(), true; }
        for i in min(12, es.objs[a0.r].el_len) { params[i] = el_get(es, a0.r, i).n as! i64; }
        if id == 1643 && a1.k == VK_NULL { return v_int(ks_audio(params[..], es.bytes[..0], es.bytes[..0], es.itmp[..0])), true; }
        if a1.k == VK_NULL { return v_int(ks_codec(params[..], es.bytes[..0], es.itmp[..0])), true; }
        if a1.k != VK_OBJ || es.objs[a1.r].cls != OC_BUFFER || a2.k != VK_OBJ { return v_null(), true; }
        let input = es.objs[a1.r];
        if input.b <= 0 || input.b > 16777216 { return v_null(), true; }
        let area = min(2048, max(0, params[2])) * min(2048, max(0, params[3]));
        let capacity = if id == 1643 { 262144 } else if params[0] == -4 && params[11] == 3 { max(64, area * 6) } else if params[0] < 0 { 6291456 } else { min(4194304, max(input.b, area) * 2 + 65536) };
        es.itmp.resize(capacity, 0);
        var got = 0;
        if id == 1643 {
            let desc = arg(es, ab, argc, 3);
            var start = 0;
            var size = 0;
            if desc.k == VK_OBJ && es.objs[desc.r].cls == OC_BUFFER {
                start = es.objs[desc.r].a;
                size = es.objs[desc.r].b;
                if size < 0 || size > 1048576 { es.itmp.clear(); return v_null(), true; }
            }
            got = ks_audio(params[..], es.bytes[input.a..input.a + input.b], es.bytes[start..start + size], es.itmp[..]);
        } else {
            got = ks_codec(params[..], es.bytes[input.a..input.a + input.b], es.itmp[..]);
        }
        // Audio decoders can consume a priming packet without producing PCM.
        if got < 0 || (got == 0 && id == 1642) || got > capacity { es.itmp.clear(); return v_null(), true; }
        let b = buffer_new(es, 0, a2.r);
        es.bytes.append(es.itmp[..got]);
        es.objs[b].b = got;
        es.itmp.clear();
        let reply = array_new(es);
        el_push(es, reply, v_obj(b));
        for i in 3 { el_push(es, reply, v_int(params[i + 1])); }
        el_push(es, reply, v_int(params[7]));
        return v_obj(reply), true;
    }
    if id == 1641 { // video(buffer, decoder, width, height, image to update)
        if argc == 0 { return v_bool(ks_video(-1, es.bytes[..0], es.ipix[..0], 0, 0) != 0), true; }
        let handle = a1.n as! i64;
        if a0.k == VK_NULL { return v_int(ks_video(handle, es.bytes[..0], es.ipix[..0], 0, 0)), true; }
        if a0.k != VK_OBJ || es.objs[a0.r].cls != OC_BUFFER { return v_null(), true; }
        let input = es.objs[a0.r];
        let w = a2.n as! i64; let h = arg(es, ab, argc, 3).n as! i64;
        if w <= 0 || h <= 0 || w > 2048 || h > 2048 || input.b <= 0 || input.b > 4194304 { return v_null(), true; }
        let key = arg(es, ab, argc, 4);
        let present = key.k == VK_NUM;
        let size = if present { w * h * 4 } else { 0 };
        es.itmp.resize(size, 0);
        let codec = arg(es, ab, argc, 5);
        var got = 0;
        if codec.k == VK_NUM && codec.n > 0.0 {
            // MP4 playback can skip intermediate pictures without copying
            // their planes. The presented sample writes RGBA directly.
            var params: i64[12] = [0; 12];
            params[0] = -(codec.n as! i64); params[1] = handle;
            params[2] = w; params[3] = h; params[11] = if present { 1 } else { 2 };
            let n = ks_codec(params[..], es.bytes[input.a..input.a + input.b], es.itmp[..]);
            got = if n > 0 { params[1] } else { n };
        } else {
            got = ks_video(handle, es.bytes[input.a..input.a + input.b], es.itmp[..], w, h);
        }
        if got <= 0 || !present { es.itmp.clear(); return v_int(got), true; }
        let img = img_new(es, w, h, key.n as! i64);
        let at = es.imgs[img].at;
        es.ipix[at..at + size].copy_from(es.itmp[..size]);
        es.itmp.clear();
        let l = array_new(es);
        es.imgs[img].owner = l;
        el_push(es, l, v_int(img)); el_push(es, l, v_int(got));
        return v_obj(l), true;
    }
    if id == 1645 { // frameDisplay(bitmap, buffer, layout)
        if a1.k != VK_OBJ || a2.k != VK_OBJ || es.objs[a2.r].cls != OC_ARRAY || es.objs[a2.r].el_len != 10 { return v_bool(false), true; }
        var layout: i64[10] = [0; 10];
        for i in 10 { layout[i] = el_get(es, a2.r, i).n as! i64; }
        return v_bool(frame_display(es, a0.n as! i64, a1.r, layout)), true;
    }
    if id == 1644 { // imageFrame(buffer, index, ArrayBuffer.prototype, desiredWidth, desiredHeight)
        if a0.k != VK_OBJ || es.objs[a0.r].cls != OC_BUFFER || a2.k != VK_OBJ { return v_null(), true; }
        let input = es.objs[a0.r];
        if input.b <= 0 || input.b > 67108864 { return v_null(), true; }
        es.isrc.clear();
        es.isrc.append(es.bytes[input.a..input.a + input.b]);
        let before = es.img_order.len;
        let pixels = es.ipix.len;
        let jpeg = es.isrc[0] == 0xFF;
        let planar = jpeg || src_is(es, 0, "RIFF");
        let img = image_decode_frame(es, -1, a1.n as! i64, true);
        let reply = array_new(es);
        if img >= 0 {
            let frame = es.imgs[img];
            let buf = buffer_new(es, 0, a2.r);
            var w = frame.w; var h = frame.h;
            if jpeg && argc >= 5 {
                // JPEG decoders support downsampling in eighths. Select
                // the largest output within the requested pixel budget.
                let dw = arg(es, ab, argc, 3).n as! i64;
                let dh = arg(es, ab, argc, 4).n as! i64;
                if dw > 0 && dh > 0 && dw < 100000000 && dh < 100000000 {
                    var scale = 8;
                    while scale > 1 && w * h > dw * dh {
                        scale -= 1;
                        w = (frame.w * scale + 7) / 8;
                        h = (frame.h * scale + 7) / 8;
                    }
                }
            }
            var format = 0;
            if planar && es.itmp.len > 0 && w == frame.w && h == frame.h {
                es.bytes.append(es.itmp[..]);
                es.objs[buf].b = es.itmp.len;
            } else {
                format = 1;
                let dest = es.bytes.len;
                es.bytes.resize(dest + w * h * 4, 0);
                es.objs[buf].b = w * h * 4;
                for y in h { for x in w {
                    let i = frame.at + ((2 * y + 1) * frame.h / (2 * h) * frame.w + (2 * x + 1) * frame.w / (2 * w)) * 4;
                    let j = dest + (y * w + x) * 4;
                    es.bytes[j] = es.ipix[i + 2]; es.bytes[j + 1] = es.ipix[i + 1];
                    es.bytes[j + 2] = es.ipix[i]; es.bytes[j + 3] = es.ipix[i + 3];
                    if es.ipix[i + 3] != 255 { format = 2; }
                } }
            }
            el_push(es, reply, v_obj(buf));
            el_push(es, reply, v_int(w)); el_push(es, reply, v_int(h));
            el_push(es, reply, v_int(format));
        }
        es.isrc.clear(); es.idat.clear(); es.itmp.clear();
        while es.img_order.len > before {
            let slot = es.img_order[es.img_order.len - 1];
            es.img_order.pop();
            es.imgs[slot] = Img { w: 0, h: 0, at: 0, room: 0 };
            es.img_free.push(slot);
        }
        es.ipix.resize(pixels);
        if img < 0 { return v_null(), true; }
        return v_obj(reply), true;
    }
    if id == 1649 {
        if es.remembered_sizes.len > 0 {
            let end = arg(es, ab, argc, 3);
            selection_overlap(es, node_of(es, a0), a1.n as! i64, node_of(es, a2), end.n as! i64);
        }
        return v_undef(), true;
    }
    if id == 1654 { // hide(o, k, v): non-enumerable writable configurable own property
        if a0.k == VK_OBJ && (a1.k == VK_STR || a1.k == VK_SYM) && es.objs[a0.r].cls != OC_PROXY {
            let key = if a1.k == VK_SYM { key_sym(a1.r) } else { intern(es, a1.r) };
            put_prop(es, a0.r, key, a2, PF_HIDDEN);
            return a2, true;
        }
        if a0.k != VK_OBJ { return v_undef(), throw_type(es, "hide requires object"); }
        let key, ok = to_key(es, a1);
        if !ok { return v_undef(), false; }
        if es.objs[a0.r].cls == OC_PROXY {
            // Define through the proxy so its target owns the property.
            // Reads go to the target and never see one on the proxy itself.
            let hidden: Val[6] = [v_bool(false), v_bool(true), a2, v_bool(true), v_hole(), v_hole()];
            let defined, called = apply_descriptor(es, a0.r, key, hidden);
            if !called { return v_undef(), false; }
            if !defined { return v_undef(), throw_type(es, "Cannot define hidden property"); }
            return a2, true;
        }
        put_prop(es, a0.r, key, a2, PF_HIDDEN);
        return a2, true;
    }
    if id == 1648 {
        let i = a0.n as! i64;
        if i < 0 || i >= es.imgs.len { return v_null(), true; }
        return v_int(raw_image(es, i)), true;
    }
    if id == 1474 { // decodeImage(bytes, reuse, base64, opaque): [id, width, height, orientation?]
        let t = web_str(es, a0);
        let s = es.strs[t];
        es.isrc.clear();
        if a2.k == VK_BOOL && a2.r != 0 {
            if !image_base64(es, t) { es.isrc.clear(); return v_null(), true; }
        } else {
            for i in s.len { es.isrc.push((es.units[s.start + i] & 255) as! u8); }
        }
        var reuse: i64 = -1;
        if a1.k == VK_NUM { reuse = a1.n as! i64; }
        let before = es.img_order.len;
        let pixels = es.ipix.len;
        let img = image_decode(es, reuse);
        es.isrc.clear(); es.idat.clear(); es.itmp.clear();
        if img < 0 {
            // Decoders can fail after reserving a recycled descriptor.
            while es.img_order.len > before {
                let slot = es.img_order[es.img_order.len - 1];
                es.img_order.pop();
                es.imgs[slot] = Img { w: 0, h: 0, at: 0, room: 0 };
                es.img_free.push(slot);
            }
            es.ipix.resize(pixels);
            return v_null(), true;
        }
        let l = array_new(es);
        // Opaque images must always retain their embedded orientation.
        if argc >= 4 && truthy(es, arg(es, ab, argc, 3)) { es.imgs[img].orientation = 1; }
        es.imgs[img].owner = l;
        el_push(es, l, v_int(img)); el_push(es, l, v_int(es.imgs[img].w)); el_push(es, l, v_int(es.imgs[img].h));
        if es.imgs[img].orientation != 1 { el_push(es, l, v_int(es.imgs[img].orientation)); }
        return v_obj(l), true;
    }
    if id == 1475 { // showImage(element, image, frag?)
        es.raster_ver = -1;
        let n = node_of(es, a0);
        let g = node_of(es, a1);
        if n >= 0 && g >= 0 {
            es.node_img.remove(n); es.node_svg.insert(n, g);
            if argc >= 3 && a2.k == VK_STR && es.strs[a2.r].len > 0 { es.node_svg_frag.insert(n, a2.r); }
            else { let _f = es.node_svg_frag.remove(n); }
        }
        else if n >= 0 && a1.n < 0.0 { let _a = es.node_img.remove(n); let _b = es.node_svg.remove(n); let _f = es.node_svg_frag.remove(n); es.layout_ver = -1; touch_shown(es); }
        else if n >= 0 { es.node_svg.remove(n); let _f = es.node_svg_frag.remove(n); es.node_img.insert(n, a1.n as! i64); }
        return v_undef(), true;
    }
    if id == 1473 {
        // module(source, url, line, notify, host): [function, requests, imports, exports, async], see
        // compile_module_source
        let sid = web_str(es, a0);
        let start = es.src.len;
        let su = es.strs[sid];
        units_to_utf8(es.src, es.units[su.start..su.start + su.len]);
        let end = es.src.len;
        source_is(es, a1, arg(es, ab, argc, 2));
        let host = arg(es, ab, argc, 4);
        if host.k == VK_NUM { es.src_host = host.n as! i64; }
        let file = es.srcs.len;
        let world = world_make(realm_now(es), 0);
        es.compile_world = world;
        let t = compile_module_source(es, start, end);
        es.compile_world = 0;
        if t < 0 {
            if (es.realms[realm_now(es)].debug_mask & 8) != 0 && es.srcs.len > file {
                host_script_event(es, file, world, true);
            }
            return v_undef(), false;
        }
        let notify = arg(es, ab, argc, 3);
        if is_callable(es, notify) {
            let serial, ok = call3(es, notify, v_undef(), a0, a1, arg(es, ab, argc, 2));
            if !ok { return v_undef(), false; }
            if serial.k == VK_NUM && es.srcs.len > file { es.srcs[file].script_id = -(serial.n as! i64); }
        }
        return v_obj(module_value(es, t)), true;
    }
    if id == 1445 {
        // document.open can replace an unfinished network parser.
        if truthy(es, arg(es, ab, argc, 1)) { h_close(es); }
        html_open(es, node_of(es, a0));
        es.h.srcdoc = truthy(es, a2);
        es.doc_quirks = false; es.doc_limited = false;
        return v_undef(), true;
    }
    if id == 1462 { let t = web_str(es, a0); return fresh_text_result(es, utf8_of(es, t)), true; }
    if id == 1463 { let t = web_str(es, a0); return charset_decode(es, ENC_UTF8, t, false, false, 0), true; }
    if id == 1597 || id == 1598 {
        let dst = arg(es, ab, argc, 1);
        if a0.k != VK_STR || dst.k != VK_OBJ { return v_null(), true; }
        if id == 1598 {
            let buffer = buffer_new(es, 0, dst.r);
            let start = es.bytes.len;
            units_to_utf8(es.bytes, str_units(es, a0.r));
            es.objs[buffer].b = es.bytes.len - start;
            return v_obj(buffer), true;
        }
        let v = es.objs[dst.r];
        if v.cls != OC_HOST || v.a != TK_U8 { return v_null(), true; }
        let n = typed_len(es, dst.r);
        let start = if n > 0 { es.objs[v.b].a + v.c } else { 0 };
        let read, written = utf8_into(str_units(es, a0.r), es.bytes[start..start + n]);
        let result = plain_obj(es);
        let r = atom(es, "read");
        let w = atom(es, "written");
        put_prop(es, result, r, v_int(read), PF_DEFAULT);
        put_prop(es, result, w, v_int(written), PF_DEFAULT);
        return v_obj(result), true;
    }
    if id == 1595 { return charset_encode(es, a0, arg(es, ab, argc, 1)), true; }
    if id == 1594 {
        let bytes = arg(es, ab, argc, 1);
        if a0.k != VK_STR { return v_null(), true; }
        let kind = charset_kind(es, a0.r);
        let fatal = arg(es, ab, argc, 2).r != 0;
        let stream = arg(es, ab, argc, 3).r != 0;
        let state = arg(es, ab, argc, 4).n as! i64;
        if bytes.k == VK_STR { return charset_decode(es, kind, bytes.r, fatal, stream, state), true; }
        if bytes.k != VK_OBJ { return v_null(), true; }
        let v = es.objs[bytes.r];
        var s = TextInput { start: 0, len: 0, state: state, buffer: true };
        if v.cls == OC_BUFFER { s.start = v.a; s.len = v.b; }
        else if v.cls == OC_HOST {
            s.start = es.objs[v.b].a + v.c;
            s.len = typed_len(es, bytes.r) * typed_size(v.a);
        } else { return v_null(), true; }
        return charset_read(es, kind, s, fatal, stream), true;
    }
    if id == 1446 { // feed(html, final, records, hasDefinitions, prepared, slots)
        let records = arg(es, ab, argc, 2);
        let slots = arg(es, ab, argc, 5);
        es.hp_slots = slots.k == VK_OBJ;
        es.hp_observe = records.k == VK_OBJ;
        es.hp_custom = truthy(es, arg(es, ab, argc, 3));
        es.hp_prebuilt = node_of(es, arg(es, ab, argc, 4));
        if es.h.pending >= 0 { h_shadow_made(es, es.hp_prebuilt); es.hp_prebuilt = -1; }
        es.hp_simple = truthy(es, arg(es, ab, argc, 6));
        let s = html_feed(es, web_str(es, a0), truthy(es, a1));
        es.hp_simple = false;
        if s == HP_SHADOW { es.hp_event[0] = es.h.pending; es.hp_event[1] = es.hp_stack[es.hp_stack.len - 2]; }
        else if s == HP_PATCH { h_patch_event(es); }
        else if s == HP_SHADOW_END { es.hp_event[0] = es.h.closed; es.h.closed = -1; }
        return feed_answer(es, s, records, slots), true;
    }
    if id == 1684 {
        // scrollParts(): the groups of scroll markers that show, and the
        // buttons. scrollParts(group): its markers. With an element and a
        // name: that part of it. With an element and true: does it scroll?
        let l = array_new(es);
        style_now(es);
        if a1.k == VK_BOOL {
            let n = node_of(es, a0);
            return v_bool(n >= 0 && es.nodes[n].style >= 0 && scrolls_itself(es, n, es.nodes[n].style)), true;
        }
        if a0.k != VK_OBJ {
            if es.any_parts {
                for n in es.nodes.len {
                    if es.nodes[n].kind != NK_ELEMENT || es.nodes[n].style < 0 || !part_shown(es, n) { continue; }
                    if es.nodes[n].ns != NS_MARKERS && es.nodes[n].ns != NS_BUTTON && es.nodes[n].ns != 0 { continue; }
                    let p = if es.nodes[n].ns == 0 { n } else { es.nodes[n].parent as i64 };
                    if es.nodes[p].style >= 0 && node_root_shown(es, p) { el_push(es, l, v_node(es, n)); }
                }
            }
            return v_obj(l), true;
        }
        let n = node_of(es, a0);
        if a1.k == VK_STR {
            let ns: i64 = if str_eq_ascii(es, a1.r, "scroll-marker-group") { NS_MARKERS } else { NS_MARKER };
            let p = part_of(es, n, ns, 0);
            return if p >= 0 && part_shown(es, p) { v_node(es, p) } else { v_null() }, true;
        }
        if n >= 0 && es.nodes[n].ns == NS_MARKERS {
            var list: i64[>..] = [];
            markers_in(es, es.nodes[n].parent, list);
            for m in list { if !part_empty(es, m) { el_push(es, l, v_node(es, m)); } }
        }
        return v_obj(l), true;
    }
    if id == 1685 {
        // partAt(which[, part or null]): the part that 0 was hit last, 1 has
        // the pointer on it, 2 is held down, 3 has the focus. Sets it if told.
        let which = a0.n as! i64;
        var now = if which == 0 { es.hit_part } else if which == 1 { es.hover_part } else if which == 2 { es.press_part } else { es.focus_part };
        if a1.k == VK_OBJ || a1.k == VK_NULL {
            let to = if a1.k == VK_OBJ { node_of(es, a1) } else { -1 };
            if to != now {
                if which == 1 { es.hover_part = to; } else if which == 2 { es.press_part = to; } else { es.focus_part = to; }
                now = to;
                touch_shown(es);
            }
        }
        if now >= 0 && (!is_part(es, now) || !part_shown(es, now)) { now = -1; }
        return if now >= 0 { v_node(es, now) } else { v_null() }, true;
    }
    if id == 1686 {
        // partMark(marker, link or button, MARK_CURRENT or the like): is that
        // news? Without a mark: the one it has.
        let n = node_of(es, a0);
        let mark = if a1.k == VK_NUM { a1.n as! i64 } else { 0 };
        if a1.k != VK_NUM { return v_num((if n < 0 { 0 } else { nd_mark(es, n) }) as f64), true; }
        if n < 0 || nd_mark(es, n) == mark { return v_bool(false), true; }
        let x = nd_ext_at(es, n);
        es.node_ext[x].mark = mark as! i8;
        touch_shown(es);
        return v_bool(true), true;
    }
    if id >= 1690 && id <= 1693 { return native_snap(es, id, a0, a1, arg(es, ab, argc, 2), arg(es, ab, argc, 3), arg(es, ab, argc, 4)), true; }
    if id == 1688 {
        // targetPlaces([element or null...]): of each its rectangle in the
        // viewport, its scroll margins, and its scroll-snap-align if it has one
        layout_update(es);
        let l = array_new(es);
        if a0.k != VK_OBJ { return v_obj(l), true; }
        for i in es.objs[a0.r].el_len {
            let n = node_of(es, el_get(es, a0.r, i));
            let st = if n >= 0 { es.nodes[n].style as i64 } else { -1 };
            if st < 0 { for _k in 9 { el_push(es, l, v_num(0.0)); } continue; }
            peek_inside(es, n);
            let r = node_rect(es, n);
            el_push(es, l, v_num(r.x)); el_push(es, l, v_num(r.y)); el_push(es, l, v_num(r.w)); el_push(es, l, v_num(r.h));
            for p in SCROLL_SIDES { el_push(es, l, v_num(s_len(es, st, p, 0.0))); }
            let snap, _which = kept_of(es, st, "scroll-snap-align", "", "", false);
            el_push(es, l, if snap >= 0 { v_str(snap) } else { v_num(0.0) });
        }
        return v_obj(l), true;
    }
    if id == 1687 {
        // partInfo(part): [what it is, its side, tabs, its group]. partInfo():
        // may there be any?
        if a0.k != VK_OBJ { return v_bool(es.any_parts), true; }
        let n = node_of(es, a0);
        if n < 0 || !is_part(es, n) { return v_null(), true; }
        let l = array_new(es);
        let ns = es.nodes[n].ns;
        let side = nd_side(es, n);
        el_push(es, l, v_num((0 - ns) as f64));
        el_push(es, l, v_num((if ns == NS_BUTTON { way_there(es, side, es.nodes[n].parent) } else { side }) as f64));
        let g = if ns == NS_MARKERS { n } else if ns == NS_BUTTON { -1 } else { group_of(es, n) };
        el_push(es, l, v_bool(g >= 0 && es.node_ext[es.nodes[g].ext].tabs));
        el_push(es, l, if g >= 0 { v_node(es, g) } else { v_null() });
        return v_obj(l), true;
    }
    if id == 1683 {
        // piAttrs(pi): the names and values in its data. piAttrs(string, name):
        // can an attribute have that value, or that name?
        if a0.k == VK_STR { return v_bool(xml_fits(es, a0.r, truthy(es, a1))), true; }
        let n = node_of(es, a0);
        if n < 0 || es.nodes[n].kind != 7 { return v_undef(), true; }
        let l = array_new(es);
        var list: i64[>..] = [];
        pi_attributes(es, es.nodes[n].data, list);
        for x in list { el_push(es, l, v_str(x)); }
        return v_obj(l), true;
    }
    if id == 1681 {
        // streamOpen(target, before, context name or null, its namespace, quirks, scripting, runs scripts, form):
        // the state of a new stream's parser
        let ctx = a2;
        return v_obj(stream_open(es, node_of(es, a0), node_of(es, a1), if ctx.k == VK_STR { intern(es, ctx.r) } else { -1 }, arg(es, ab, argc, 3).n as! i64,
            truthy(es, arg(es, ab, argc, 4)), truthy(es, arg(es, ab, argc, 5)), truthy(es, arg(es, ab, argc, 6)), node_of(es, arg(es, ab, argc, 7)))), true;
    }
    if id == 1682 {
        // streamFeed(state, html or null for the end, final, records, hasDefinitions, prepared, slots, rules, keep, simple)
        let records = arg(es, ab, argc, 3);
        let slots = arg(es, ab, argc, 6);
        let rules = arg(es, ab, argc, 7);
        let keep = arg(es, ab, argc, 8);
        es.hp_slots = slots.k == VK_OBJ;
        es.hp_observe = records.k == VK_OBJ;
        es.hp_custom = truthy(es, arg(es, ab, argc, 4));
        es.hp_prebuilt = node_of(es, arg(es, ab, argc, 5));
        if rules.k == VK_OBJ { es.hp_rules = rules.r; }
        if keep.k == VK_OBJ {
            es.hp_judged = true;
            for i in es.objs[keep.r].el_len { es.hp_keep.push(if truthy(es, el_get(es, keep.r, i)) { 1 } else { 0 }); }
        }
        es.hp_simple = truthy(es, arg(es, ab, argc, 9));
        let ends = a1.k != VK_STR;
        let s = stream_feed(es, a0.r, if ends { A_EMPTY } else { a1.r }, truthy(es, a2), es.hp_prebuilt, ends);
        es.hp_rules = -1;
        es.hp_judged = false;
        es.hp_keep.clear();
        es.hp_simple = false;
        return feed_answer(es, s, records, slots), true;
    }
    if id == 1447 { // rest(): the source feed left
        if es.h.end == es.h.pos { return v_str(A_EMPTY), true; }
        let id2 = str_push(es, Str { start: es.h.pos, len: es.h.end - es.h.pos });
        return v_str(manage_result(es, id2)), true;
    }
    if id == 1448 {
        es.hp_slots = a1.k == VK_OBJ;
        es.hp_observe = a0.k == VK_OBJ;
        h_eof(es); h_close(es);
        while es.hp_options.len > 0 {
            es.hp_seen.push(es.hp_options[es.hp_options.len - 1]);
            es.hp_options.resize(es.hp_options.len - 1);
        }
        finish_parse_changes(es, a0, a1);
        return v_undef(), true;
    }
    if id == 1449 {
        let l = array_new(es);
        for i in es.hp_seen.len { el_push(es, l, v_node(es, es.hp_seen[i])); }
        es.hp_seen.clear();
        return v_obj(l), true;
    }
    if id == 1480 {
        if a0.k == VK_BOOL && a0.r != 0 { return v_int(es.element_ver), true; }
        return v_int(es.dom_ver), true;
    }
    if id == 1569 { // thrownAt(error, explicit): reportError has a caller but no throw.
        var pos = es.thrown_pos;
        let explicit = truthy(es, a1);
        if explicit {
            var i = es.fp - 1;
            pos = -1;
            while i >= 0 {
                let frame = es.frames[i];
                if !is_prelude(es, frame.tmpl) { pos = code_pos(es, frame.tmpl, frame.pc); break; }
                i -= 1;
            }
        } else if a0.k == VK_OBJ && a0.r != es.syntax_error { return v_null(), true; }
        let k, line, col = source_place(es, pos);
        if k < 0 && !explicit { return v_null(), true; }
        let l = array_new(es);
        if k >= 0 && es.srcs[k].url >= 0 { el_push(es, l, v_str(es.srcs[k].url)); } else { el_push(es, l, v_str(A_EMPTY)); }
        el_push(es, l, v_int(line)); el_push(es, l, v_int(col));
        // Reporting an arbitrary value must not call its getters or toString.
        if explicit && a0.k == VK_OBJ {
            var message = atom(es, "[object Object]");
            if es.objs[a0.r].cls == OC_ERROR {
                let name = own_text(es, a0.r, A_NAME);
                let detail = own_text(es, a0.r, A_MESSAGE);
                message = if name >= 0 { name } else { ctor_name(es, a0.r) };
                if detail >= 0 && es.strs[detail].len > 0 {
                    if es.strs[message].len > 0 { message = str_concat(es, message, atom(es, ": ")); }
                    message = str_concat(es, message, detail);
                }
            }
            el_push(es, l, v_str(message));
        }
        return v_obj(l), true;
    }
    if id == 1680 {
        // scriptHost(): the number of the running script. scriptHost(true):
        // of the one that threw last. scriptHost(n): the source compiled next
        // belongs to script n.
        if a0.k == VK_NUM { es.src_host = a0.n as! i64; return v_undef(), true; }
        return v_int(if truthy(es, a0) { host_at(es, es.thrown_pos) } else { running_host(es, world_make(realm_now(es), 0)) }), true;
    }
    if id == 1572 { // top(node, on, source): update the top layer and optional popover invoker
        let n = node_of(es, a0);
        // Query the previously rendered box without forcing a layout.
        if argc == 1 { return v_bool(n >= 0 && es.nodes[n].box >= 0), true; }
        var w: i64 = 0;
        for i in es.tops.len { let t = es.tops[i]; if t != n { es.tops[w] = t; w += 1; } }
        es.tops.resize(w);
        es.top_sources.remove(n);
        if truthy(es, a1) {
            es.tops.push(n);
            let source = node_of(es, a2);
            if source >= 0 { es.top_sources.insert(n, source); }
        }
        touch_shown(es);
        return v_undef(), true;
    }
    if id == 1571 { es.no_timers = true; es.timer_seq = 0; for i in es.timers.len { es.timers[i].live = false; } return v_undef(), true; }
    if id == 1580 {
        if a0.k != VK_STR || a1.k != VK_STR { return v_undef(), true; }
        return stream_codec(es, a0.r, a1.r, a2.r != 0, arg(es, ab, argc, 3).r != 0), true;
    }
    if id == 1623 {
        if a0.k != VK_STR { return v_int(-1), true; }
        return v_int(codec_open(es, a0.r, truthy(es, a1))), true;
    }
    if id == 1624 {
        if a1.k != VK_STR { return v_undef(), true; }
        return codec_step(es, a0.n as! i64, a1.r, truthy(es, a2)), true;
    }
    if id == 1625 {
        codec_close(es, a0.n as! i64);
        return v_undef(), true;
    }
    if id == 1570 { return v_int(es.hp_lines), true; } // feedLines(): the lines that the last feed went through
    if id == 1566 { let u = web_str(es, a0); return v_int(ns_index(es, u)), true; }
    if id == 1565 { // target(id before parsing, matched element, or null)
        let r = es.shown;
        if es.targets.contains(r) { let _o = es.targets.remove(r); }
        if a0.k == VK_STR { es.targets.insert(r, web_str(es, a0)); }
        else if a0.k == VK_OBJ {
            let n = node_of(es, a0);
            if n >= 0 { es.targets.insert(r, -2 - n); }
        }
        touch_shown(es);
        return v_undef(), true;
    }
    if id == 1485 { if a0.k == VK_BOOL { es.doc_quirks = truthy(es, a0); touch_shown(es); } return v_bool(es.doc_quirks), true; }
    if id == 1486 { // list(array, prototype, isNodeList): the array's elements in an object that is no array
        if a0.k != VK_OBJ || a1.k != VK_OBJ { return v_undef(), true; }
        let o = obj_new(es, a1.r, OC_ARGUMENTS);
        // Only static NodeLists may take the original NodeList length
        // getter fast path. DOMRectList and FileList use separate brands.
        if truthy(es, a2) { es.objs[o].d = 1; }
        let k = es.objs[a0.r].el_len;
        el_reserve(es, o, k);
        let s = es.objs[o].el_start;
        for i in k { es.els[s + i] = val_pack(el_get(es, a0.r, i)); }
        es.objs[o].el_len = k;
        return v_obj(o), true;
    }
    if id == 1487 { // count(list, requireStaticNodeList)
        if truthy(es, a1) && (a0.k != VK_OBJ || es.objs[a0.r].cls != OC_ARGUMENTS || es.objs[a0.r].d != 1) {
            throw_type(es, "Illegal invocation");
            return v_undef(), false;
        }
        if a0.k == VK_OBJ { return v_int(es.objs[a0.r].el_len), true; }
        return v_int(0), true;
    }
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
                es.attrs[at].ns = a2.n as! i32;
                let lo = intern(es, web_str(es, arg(es, ab, argc, 3)));
                if lo != es.attrs[at].name {
                    es.attrs[at].local = lo as i32;
                    attr_note_bloom(es, lo);
                }
            }
            return v_undef(), true;
        }
        if id == 1483 { es.nodes[n].ns = a1.n as! i32; if es.nodes[n].ns == 2 { math_seen(es); } return v_undef(), true; }
        // doctype(n, public id, system id)
        if a1.k == VK_STR { es.nodes[n].data = a1.r as i32; nd_set_value(es, n, a2.r); }
        let l = array_new(es);
        if es.nodes[n].data >= 0 { el_push(es, l, v_str(es.nodes[n].data)); } else { el_push(es, l, v_str(A_EMPTY)); }
        let nv = nd_value(es, n);
        if nv >= 0 { el_push(es, l, v_str(nv)); } else { el_push(es, l, v_str(A_EMPTY)); }
        return v_obj(l), true;
    }
    if id == 1652 {
        let n = node_of(es, a0);
        if n < 0 { throw_type(es, "Illegal invocation"); return v_undef(), false; }
        return v_node(es, parsed_form_get(es, n)), true;
    }
    if id == 1667 { // press(what a pointer went down on, the same, or null)
        let h = node_of(es, a0);
        es.pressed = h;
        es.pressed_end = if h < 0 { -1 } else if a1.k == VK_NUM { IN_DETAILS } else { pointer_end(es, h, truthy(es, a1)) };
        if es.uses_active { touch_shown(es); }
        return v_undef(), true;
    }
    if id == 1668 { // picker(select): its ::picker(select) if that can show, or null
        let n = node_of(es, a0);
        if n < 0 { return v_null(), true; }
        style_now(es);
        if is_details(es, n) {
            let inside = nd_picker(es, n);
            return if inside >= 0 { v_node(es, inside) } else { v_null() }, true;
        }
        let pick = picker_of(es, n);
        if pick < 0 || !base_control(es, n) || es.nodes[pick].state & (SELECT_BASE as u16) == 0 { return v_null(), true; }
        return v_node(es, pick), true;
    }
    if id == 1679 {
        // openedDetails(): the details elements that the parser made open
        // since the last time, or null.
        if es.parser_opened.len == 0 { return v_null(), true; }
        let l = array_new(es);
        for i in es.parser_opened.len {
            let n = es.parser_opened[i];
            if n < es.nodes.len && is_details(es, n) { el_push(es, l, v_node(es, n)); }
        }
        es.parser_opened.clear();
        return v_obj(l), true;
    }
    if id == 1669 {
        // contents(select): its <selectedcontent> elements that show the option
        // selected in it, or null. With nothing given: is there any at all?
        if a0.k != VK_OBJ { return v_bool(es.any_content), true; }
        let n = node_of(es, a0);
        if n < 0 || !es.any_content { return v_null(), true; }
        let l = array_new(es);
        var c = node_next(es, n, n);
        while c >= 0 {
            if is_el(es, c, A_SELECTEDCONTENT) && content_select(es, c) == n { el_push(es, l, v_node(es, c)); }
            c = node_next(es, c, n);
        }
        return v_obj(l), true;
    }
    if id >= 1670 && id <= 1673 {
        let n = node_of(es, a0);
        if n < 0 { return v_null(), true; }
        if id == 1673 { // selectOf(option): the select it belongs to, or null
            let s, _group = option_owner(es, n);
            return if s >= 0 { v_node(es, s) } else { v_null() }, true;
        }
        if id == 1670 { // options(select)
            let l = array_new(es);
            var c = node_next(es, n, n);
            while c >= 0 {
                if is_option_of(es, c, n) { el_push(es, l, v_node(es, c)); }
                c = node_next(es, c, n);
            }
            return v_obj(l), true;
        }
        if id == 1671 {
            // choice(select, nobody chose, none by itself): the last option that
            // was chosen, or the first that can be.
            let unmarked = truthy(es, a1);
            let bare = truthy(es, a2);
            var first: i64 = -1;
            var last: i64 = -1;
            var c = node_next(es, n, n);
            while c >= 0 && !(unmarked && first >= 0) {
                if is_option_of(es, c, n) {
                    if (es.nodes[c].state & NS_SELECTED) != 0 { last = c; }
                    if first < 0 && !bare && !node_disabled(es, c) { first = c; }
                }
                c = node_next(es, c, n);
            }
            if last >= 0 && !unmarked { first = last; }
            return if first >= 0 { v_node(es, first) } else { v_null() }, true;
        }
        // choose(select, option or null, by hand or script): it and no other
        let one = node_of(es, a1);
        let dirty = if truthy(es, a2) { NS_SEL_DIRTY as u16 } else { 0 as u16 };
        var c = node_next(es, n, n);
        while c >= 0 {
            if is_option_of(es, c, n) {
                es.nodes[c].state = if c == one { es.nodes[c].state | (NS_SELECTED as u16) | dirty } else { es.nodes[c].state & ~(NS_SELECTED as u16) };
            }
            c = node_next(es, c, n);
        }
        touch_document(es, n);
        return v_undef(), true;
    }
    if id >= 1450 { return native_layout(es, id, a0, a1, a2); }
    if id == 1400 {
        var key: i64 = 0;
        if a0.k == VK_STR { key = intern(es, a0.r); } else { key = a0.n as! i64; }
        // A prelude constructor may need the matching intrinsic in
        // the new target's realm when its prototype is a primitive.
        if a2.k == VK_OBJ && es.objs[a2.r].cls == OC_FUNC {
            let name = atom(es, "constructorDefault");
            let prior = es.hidden_syms.get(name);
            var sym: i64 = -1;
            if prior { sym = prior; } else {
                sym = sym_new(es, name);
                es.syms[sym].private_kind = 2;
                es.hidden_syms.insert(name, sym);
            }
            put_prop(es, a2.r, key_sym(sym), v_int(key), 0);
        }
        key += realm_now(es) << 40;
        es.gc_owned.push(RealmRoot { realm: realm_now(es), key: key, obj: a1.r });
        if es.protos.contains(key) { es.protos.update(key, a1.r) { it = a1.r; }; } else { es.protos.insert(key, a1.r); }
        proto_cache_gen += 1;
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
        if a2.k == VK_NUM { es.nodes[n].ns = a2.n as! i32; if es.nodes[n].ns == 2 { math_seen(es); } }
        if kind == NK_TEXT || kind == NK_COMMENT || kind == 4 || kind == 7 { es.nodes[n].data = A_EMPTY as i32; }
        return v_node(es, n), true;
    }
    if id == 1435 {
        let had = es.focus;
        if a1.k == VK_BOOL { es.focus_seen = truthy(es, a1); }
        if a0.k == VK_NULL { es.focus = -1; touch_shown(es); }
        else if a0.k == VK_OBJ { es.focus = node_of(es, a0); touch_shown(es); }
        if es.focus >= 0 && !node_connected(es, es.focus) { es.focus = -1; }
        if es.focus != had { es.focus_part = -1; }
        return v_node(es, es.focus), true;
    }
    if id == 1436 { // hover(what the pointer is on, whether it's on the select's picker)
        let h = node_of(es, a0);
        let end = if h < 0 { -1 } else if a1.k == VK_NUM { IN_DETAILS } else { pointer_end(es, h, truthy(es, a1)) };
        if h != es.hover || end != es.hover_end { es.hover = h; es.hover_end = end; touch_shown(es); }
        return v_undef(), true;
    }
    if id == 1437 {
        let r = realm_now(es);
        if a0.k == VK_BOOL && a0.r != 0 {
            // The first same-origin navigation may reuse its initial
            // Window. Give it a new Document, leaving the old tree intact
            // for script that still holds a reference.
            show_realm(es, r);
            let d = node_new(es, NK_DOCUMENT, atom(es, "#document"));
            es.doc_realm.remove(es.doc);
            es.doc_realm.insert(d, r);
            es.realms[r].doc = d;
            es.doc = d;
            es.focus = -1; es.hover = -1; es.focus_part = -1;
            es.doc_sx = 0.0; es.doc_sy = 0.0;
            touch_shown(es);
        }
        let d = if es.realms.len > 1 { es.realms[r].doc } else { es.doc };
        return v_node(es, if d < 0 { es.doc } else { d }), true;
    }
    if id == 1438 { return v_bool(node_of(es, a0) >= 0), true; }
    if id == 1440 { host_post(es, web_str(es, a0), web_str(es, a1)); return v_undef(), true; }
    if id == 1441 {
        // run(source, url, line, notify, host): evaluate as a global script
        let sid = web_str(es, a0);
        let start = es.src.len;
        let su = es.strs[sid];
        units_to_utf8(es.src, es.units[su.start..su.start + su.len]);
        let end = es.src.len;
        source_is(es, a1, arg(es, ab, argc, 2));
        let host = arg(es, ab, argc, 4);
        if host.k == VK_NUM { es.src_host = host.n as! i64; }
        let file = es.srcs.len;
        let script, world = compile_global(es, start, end);
        if script < 0 {
            if (es.realms[world_realm(world)].debug_mask & 8) != 0 && es.srcs.len > file {
                host_script_event(es, file, world, true);
            }
            return v_undef(), false;
        }
        let notify = arg(es, ab, argc, 3);
        if is_callable(es, notify) {
            let serial, ok = call3(es, notify, v_undef(), a0, a1, arg(es, ab, argc, 2));
            if !ok { return v_undef(), false; }
            if serial.k == VK_NUM && es.srcs.len > file { es.srcs[file].script_id = -(serial.n as! i64); }
        }
        return call0(es, v_obj(script), v_obj(realm_this(es, world)));
    }
    if id == 1443 { if a0.k == VK_OBJ { es.realms[realm_now(es)].hooks = a0.r; } return v_undef(), true; }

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
        1411 => { let ds = web_str(es, a1); if !(es.nodes[n].kind == NK_ELEMENT || es.nodes[n].kind == NK_DOCUMENT || es.nodes[n].kind == NK_FRAGMENT) { change_text(es, n, ds); } return v_undef(), true; },
        1412 => {
            let c = node_of(es, a1);
            if c < 0 { return v_undef(), true; }
            node_detach(es, c);
            node_insert(es, n, c, node_of(es, a2));
            return v_undef(), true;
        },
        1413 => { node_detach(es, n); return v_undef(), true; },
        1414 => { return v_str_or_null(attr_get(es, n, intern(es, web_str(es, a1)))), true; },
        1415 => {
            let nm = intern(es, web_str(es, a1));
            let vl = web_str(es, a2);
            attr_set(es, n, nm, vl);
            if nm == A_STYLE && argc > 3 {
                let resolved = arg(es, ab, argc, 3);
                if resolved.k == VK_STR {
                    let i = attr_find(es, n, nm);
                    es.attrs[i].resolved = resolved.r;
                }
            }
            return v_undef(), true;
        },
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
        1422 => { let scripts = argc < 3 || truthy(es, a2); return v_str(html_of(es, n, truthy(es, a1), scripts)), true; },
        1423 => {
            // parse(target, contextName | null for a document, html, context namespace):
            // whether a document is in quirks mode
            var ctx: i64 = -1;
            if a1.k == VK_STR { ctx = intern(es, a1.r); }
            let ns = arg(es, ab, argc, 3);
            var nsi: i64 = 0;
            if ns.k == VK_NUM { nsi = ns.n as! i64; }
            // Detached documents have their own compatibility mode. Pass
            // it to this parse without changing the active page's mode.
            let mode = arg(es, ab, argc, 5);
            let quirks = if mode.k == VK_BOOL { truthy(es, mode) } else { es.doc_quirks };
            let scripts = argc < 5 || truthy(es, arg(es, ab, argc, 4));
            return v_bool(html_parse(es, web_str(es, a2), n, ctx, nsi, quirks, scripts)), true;
        },
        1424 => {
            let l = sel_compile(es, web_str(es, a1));
            if l < 0 { return v_undef(), true; }
            let all = truthy(es, a2);
            let saved_q = es.doc_quirks;
            if argc >= 4 { es.doc_quirks = truthy(es, arg(es, ab, argc, 3)); }
            let mark = es.sel_out.len;
            sel_query(es, n, l, all);
            es.doc_quirks = saved_q;
            if all { return node_list(es, mark), true; }
            var r: i64 = -1;
            if es.sel_out.len > mark { r = es.sel_out[mark]; }
            es.sel_out.resize(mark);
            return v_node(es, r), true;
        },
        1425 => {
            let l = sel_compile(es, web_str(es, a1));
            if l < 0 { return v_undef(), true; }
            let saved_q = es.doc_quirks;
            if argc >= 3 { es.doc_quirks = truthy(es, a2); }
            let hit = es.nodes[n].kind == NK_ELEMENT && sel_list_match(es, n, l, n);
            es.doc_quirks = saved_q;
            return v_bool(hit), true;
        },
        1444 => {
            let l = sel_compile(es, web_str(es, a1));
            if l < 0 { return v_undef(), true; }
            let saved_q = es.doc_quirks;
            if argc >= 3 { es.doc_quirks = truthy(es, a2); }
            var c = n;
            var hit: i64 = -1;
            while c >= 0 && es.nodes[c].kind == NK_ELEMENT {
                if sel_list_match(es, c, l, n) { hit = c; break; }
                c = es.nodes[c].parent;
            }
            es.doc_quirks = saved_q;
            if hit >= 0 { return v_node(es, hit), true; }
            return v_null(), true;
        },
        1426 => { return v_node(es, template_content(es, n)), true; },
        1427 => {
            if truthy(es, a1) && nd_shadow(es, n) < 0 {
                let fr = node_new(es, NK_FRAGMENT, atom(es, "#document-fragment"));
                nd_set_host(es, fr, n);
                nd_set_shadow(es, n, fr);
                if argc >= 3 && truthy(es, a2) { nd_set_shadow_closed(es, fr, true); }
                touch_document(es, n);
                if es.any_dom_inspect {
                    let r = dom_mut_realm(es, n);
                    if r >= 0 { dom_mut_push(es, r, 6, n, fr, -1, -1, -1); }
                }
            }
            return v_node(es, nd_shadow(es, n)), true;
        },
        1428 => { return v_node(es, nd_host(es, n)), true; },
        1429 => { return v_bool(node_connected(es, n)), true; },
        1430 => { return v_node(es, node_root(es, n)), true; },
        1431 => { return v_str_or_null(nd_value(es, n)), true; },
        1432 => {
            if is_nullish(a1) { nd_set_value(es, n, -1); } else { let vs = web_str(es, a1); nd_set_value(es, n, vs); }
            if es.sheet_base.contains(n) { clear_sheet_sources(es, n); }
            if argc >= 3 && a2.k == VK_STR && es.strs[a2.r].len > 0 {
                es.sheet_base.insert(n, a2.r);
                // Equal text can come from different URLs on a later load.
                let key = ((n + 1) << 32) | nd_value(es, n);
                es.sheet_by_str.remove(key);
                es.sheet_by_str.remove(key | (1 << 31));
                let ranges = arg(es, ab, argc, 3);
                if ranges.k == VK_OBJ && es.objs[ranges.r].cls == OC_ARRAY {
                    let count: i64 = es.objs[ranges.r].el_len;
                    var i: i64 = 0;
                    while i + 2 < count {
                        let lo = el_get(es, ranges.r, i);
                        let hi = el_get(es, ranges.r, i + 1);
                        let url = el_get(es, ranges.r, i + 2);
                        if url.k != VK_STR { break; }
                        es.sheet_sources.insert((n << 32) + i / 3, CssSourceRange { lo: lo.n as! i64, hi: hi.n as! i64, base: url.r });
                        i += 3;
                    }
                }
            }
            touch_document(es, n);
            return v_undef(), true;
        },
        1433 => { return v_int(es.nodes[n].state), true; },
        1434 => {
            es.nodes[n].state = a1.n as! u16;
            if (es.nodes[n].state & (NS_XML_DOC as u16)) != 0 { es.has_xml_docs = true; }
            touch_document(es, n);
            return v_undef(), true;
        },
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
