// Geometry for Kitesurf's opt-in layout-off mode. Keep the cascade so
// visibility changes still apply, but skip shaping, box layout and paint.
import ks_layout;

struct RoughLine {
    node: i64, child: i64, is_block: bool, assigned: bool = false,
    x: f64, y: f64, width: f64,
    dx: f64 = 0.0, dy: f64 = 0.0, line: f64 = 0.0, widest: f64 = 0.0,
}

fn rough_break(l: RoughLine&) {
    l.widest = max(l.widest, l.dx);
    l.dy += l.line;
    l.dx = 0.0;
    l.line = 0.0;
}

fn rough_children(es: Es&, n: i64) -> i64, bool {
    let root = nd_shadow(es, n);
    if root >= 0 { return es.nodes[root].first, false; }
    if is_el(es, n, A_SLOT) {
        let host = nd_host(es, node_root(es, n));
        if host >= 0 {
            var c = es.nodes[host].first;
            while c >= 0 {
                if slot_of(es, c) == n { return c, true; }
                c = es.nodes[c].next;
            }
        }
    }
    return es.nodes[n].first, false;
}

fn rough_text(es: Es&, l: RoughLine&, n: i64) {
    let s = es.strs[es.nodes[n].data];
    var space = false;
    var count: i64 = 0;
    for i in s.len {
        let white = is_css_space(es.units[s.start + i] as i64);
        if !white || (!space && (count > 0 || l.dx > 0.0)) { count += 1; }
        space = white;
    }
    if count == 0 { return; }
    let w = 8.0 * (count as f64);
    if l.dx > 0.0 && l.dx + w > l.width { rough_break(l); }
    let start = l.dy;
    let x = l.dx;
    let extra = floor((w - 1.0) / l.width);
    if extra > 0.0 {
        l.dy += extra * 16.0;
        l.widest = l.width;
    }
    l.dx += w - extra * l.width;
    l.line = max(l.line, 16.0);
    es.rough_rects[n] = Rect { x: l.x + x, y: l.y + start, w: min(w, l.width), h: l.dy - start + 16.0 };
}

fn rough_layout(es: Es&) {
    es.layout_ver = es.dom_ver;
    es.layout_seq += 1;
    es.placement_pending = false;
    es.flow_checked = false;
    es.flow_reuse = false;
    es.boxes.clear();
    es.b_edges.clear();
    es.b_lay.clear();
    es.b_ext.clear();
    es.frags.clear();
    es.overflow_cuts.clear();
    es.clips.clear();
    es.tforms.clear();
    es.root_box = -1;
    es.quirks = es.doc_quirks;
    es.doc_w = es.vw;
    es.doc_h = es.vh;
    es.doc_back = false; es.doc_up = false;
    es.icb = Rect { x: 0.0, y: 0.0, w: es.vw, h: es.vh };
    es.rough_order.clear();
    es.rough_rects.clear();
    es.rough_rects.resize(es.nodes.len, Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 });
    for i in es.nodes.len { es.nodes[i].box = -1; }
    // A flat stack also handles documents with very deep nesting.
    var stack: RoughLine[>..] = [];
    stack.push(RoughLine { node: es.doc, child: doc_element(es), is_block: true, x: 0.0, y: 0.0, width: max(8.0, es.vw) });
    while stack.len > 0 {
        let k = stack.len - 1;
        var l = stack[k];
        let c = l.child;
        if c < 0 {
            rough_break(l);
            stack.resize(k);
            if k == 0 { es.doc_h = max(es.doc_h, l.dy); break; }
            let w = if l.is_block { l.width } else { l.widest };
            let h = max(16.0, l.dy);
            es.rough_rects[l.node] = Rect { x: l.x, y: l.y, w: w, h: h };
            if l.is_block { stack[k - 1].dy += h; }
            else {
                stack[k - 1].dx += w;
                stack[k - 1].line = max(stack[k - 1].line, h);
            }
            continue;
        }
        l.child = es.nodes[c].next;
        stack[k].child = l.child;
        if l.assigned && slot_of(es, c) != l.node { continue; }
        let node = es.nodes[c];
        if is_text(node.kind) { rough_text(es, l, c); stack[k] = l; continue; }
        if node.kind != NK_ELEMENT || node.style < 0 { continue; }
        let d = s_kw(es, node.style, X_DISPLAY);
        if d == W_NONE { continue; }
        es.rough_order.push(c);
        if node.name == A_BR {
            l.line = max(16.0, l.line);
            rough_break(l);
            stack[k] = l;
            continue;
        }
        let is_block = d != W_INLINE && d != W_INLINE_BLOCK && d != W_INLINE_FLEX && d != W_INLINE_GRID &&
            d != W_INLINE_TABLE && d != W_CONTENTS && d != W_RUBY && d != W_RUBY_TEXT;
        if is_block || l.dx + 8.0 > l.width { rough_break(l); }
        if node.name == A_IMG || node.name == A_CANVAS || node.name == A_IFRAME || node.name == A_INPUT {
            let w = attr_int(es, c, A_WIDTH, 100) as f64;
            let h = attr_int(es, c, A_HEIGHT, if node.name == A_INPUT { 16 } else { 100 }) as f64;
            if l.dx + w > l.width { rough_break(l); }
            es.rough_rects[c] = Rect { x: l.x + l.dx, y: l.y + l.dy, w: w, h: h };
            es.doc_w = max(es.doc_w, l.x + l.dx + w);
            l.dx += w;
            l.line = max(l.line, h);
            if is_block { rough_break(l); }
            stack[k] = l;
            continue;
        }
        stack[k] = l;
        let child, assigned = rough_children(es, c);
        stack.push(RoughLine { node: c, child: child, is_block: is_block, assigned: assigned,
            x: l.x + l.dx, y: l.y + l.dy, width: max(8.0, l.width - l.dx) });
    }
    es.doc_sx = max(0.0, min(es.doc_sx, es.doc_w - es.vw));
    es.doc_sy = max(0.0, min(es.doc_sy, es.doc_h - es.vh));
}

fn rough_hit(es: Es&, x: f64, y: f64) -> i64 {
    var i = es.rough_order.len;
    while i > 0 {
        i -= 1;
        let n = es.rough_order[i];
        let r = es.rough_rects[n];
        if x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h { continue; }
        let st = es.nodes[n].style;
        if s_kw(es, st, X_VISIBILITY) == W_VISIBLE && s_kw(es, st, X_POINTER_EVENTS) != W_NONE { return n; }
    }
    return doc_element(es);
}
