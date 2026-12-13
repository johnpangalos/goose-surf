// The marked reader answers which elements changed after an interaction.
// Its fingerprints are diagnostic only. Raster reuse needs exact checks.
import ks_place;
import ks_page;

fn damage_mix(h: u64, v: u64) -> u64 { return (h ^ v) * 1099511628211; }

fn damage_style(es: Es&, start: u64, st: i64) -> u64 {
    if st < 0 { return start; }
    var h = start;
    let at = es.styles[st].values;
    for p in NX {
        let v = es.cvals[at + p];
        h = damage_mix(h, v.k as! u64);
        h = damage_mix(h, f64_bits(v.a));
        h = damage_mix(h, f64_bits(v.b));
        if v.s >= 0 && (v.k == CV_STR || v.k == CV_CALC || v.k == CV_VAR || v.k == CV_SIZE) {
            h = damage_mix(h, str_hash(es, v.s));
        } else { h = damage_mix(h, v.s as! u64); }
    }
    return h;
}

fn damage_signature(es: Es&, n: i64) -> u64 {
    let r = placed_rect(es, n);
    var h = damage_mix(14695981039346656037, f64_bits(r.x));
    h = damage_mix(h, f64_bits(r.y));
    h = damage_mix(h, f64_bits(r.w));
    h = damage_mix(h, f64_bits(r.h));
    let x = es.nodes[n];
    h = damage_mix(h, x.state as! u64);
    let xv = nd_value(es, n);
    if xv >= 0 { h = damage_mix(h, str_hash(es, xv)); }
    if x.style >= 0 {
        h = damage_style(es, h, x.style);
        h = damage_style(es, h, st_before(es, x.style));
        h = damage_style(es, h, st_after(es, x.style));
    }
    var c = x.first;
    while c >= 0 {
        if is_text(es.nodes[c].kind) { h = damage_mix(h, str_hash(es, es.nodes[c].data)); }
        c = es.nodes[c].next;
    }
    let img = es.node_img.get(n);
    if img {
        let m = es.imgs[img];
        h = damage_mix(h, m.w as! u64);
        for i in m.at..m.at + m.w * m.h * 4 { h = damage_mix(h, es.ipix[i] as u64); }
    }
    return h | 1;
}

// A mark is local to the document. Numbering marks separately from a
// realm's reusable slot keeps a new document out of an old report.
fn damage_sample(es: Es&, reset: bool) {
    let mark = es.realms[es.shown].damage_mark;
    let rough = es.realms[es.shown].layout_off;
    es.damage_samples.resize(es.nodes.len, PaintSample {});
    for n in es.nodes.len {
        if es.nodes[n].kind != NK_ELEMENT { continue; }
        let was = es.damage_samples[n];
        let visible = if rough { n < es.rough_rects.len && es.rough_rects[n].h > 0.0 } else { es.nodes[n].box >= 0 };
        if !visible && was.mark != mark { continue; }
        let h = if visible { damage_signature(es, n) } else { 0 as u64 };
        let changed = !reset && (was.mark != mark || was.changed || was.signature != h);
        es.damage_samples[n] = PaintSample { mark: mark, signature: h, changed: changed };
    }
}

fn damage_mark(es: Es&) {
    layout_update(es);
    es.damage_clock += 1;
    es.realms[es.shown].damage_mark = es.damage_clock;
    damage_sample(es, true);
}

// Canvas drawing and image replacement may change pixels with no
// layout invalidation. Sample them at the capture and read boundaries.
fn damage_resolve(es: Es&) {
    let current = es.layout_ver == es.dom_ver;
    layout_update(es);
    if current && es.realms[es.shown].damage_mark > 0 { damage_sample(es, false); }
}

fn damage_read(es: Es&, id: i64, skip: i64) {
    if es.realms[es.shown].damage_mark == 0 { damage_mark(es); }
    else { damage_resolve(es); }
    let mark = es.realms[es.shown].damage_mark;
    reply_open(es, id);
    out(es, "{\"nodeIds\":[");
    var count: i64 = 0;
    var overflow = false;
    for n in min(es.damage_samples.len, es.nodes.len) {
        let sample = es.damage_samples[n];
        if sample.mark != mark || !sample.changed { continue; }
        es.damage_samples[n].changed = false;
        if es.nodes[n].kind != NK_ELEMENT || !node_connected(es, n) { continue; }
        if skip >= 0 && (node_contains(es, skip, n) || node_contains(es, n, skip)) { continue; }
        if count == 256 { overflow = true; continue; }
        if count > 0 { out(es, ","); }
        out_int(es, backend_id(es, n));
        count += 1;
    }
    out(es, "],\"overflow\":");
    out_bool(es, overflow);
    out(es, "}");
    reply_close(es);
}
