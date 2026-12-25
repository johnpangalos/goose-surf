// Full collection runs between commands. A top-level script may also
// yield its entire bytecode stack for partial collection. Native callers
// can hold unregistered indices until they return. Never pause inside one.
import es_vm;
import es_typed;
import es_script_gc;
import os;
import es_lib3;
import es_lib;

fn gc_slots(es: const Es&) -> i64 {
    return objs_len(es) + props_len(es) + els_len(es) + env_vals_len(es) + mapents_len(es) + es.maptabs.len;
}
fn gc_slot_bytes(es: const Es&) -> i64 {
    return objs_len(es) * 85 + props_len(es) * 17 + els_len(es) * 8 + env_vals_len(es) * 8 +
        envs_len(es) * 12 + mapents_len(es) * 29 + es.maptabs.len * 12;
}
fn gc_budget(es: Es&) {
    es.gc_retired = 0;
    es.gc_tight = false;
    let used = gc_slots(es);
    let slack = if es.gc_host { max(262144, used * 2) } else { max(65536, used) };
    es.gc_next = used + slack;
    // Large pages can reuse object slots while allocating many small
    // properties and values. Avoid tracing the entire live graph on every
    // such burst. Bound additional headroom and keep independent limits
    // for text, images, buffers, frames, nodes and scripts.
    es.gc_bytes_min = 0;
    if !es.gc_host && used >= 131072 {
        let bytes = gc_slot_bytes(es);
        es.gc_bytes_min = bytes + min(33554432, bytes);
    }
    es.gc_node_next = es.nodes.len + max(8192, es.nodes.len);
    es.gc_script_next = es.scripts.len + max(4096, es.scripts.len);
    es.gc_pixel_next = es.ipix.len + max(2097152, es.ipix.len / 4);
    let byte_slack = if es.gc_host { 8388608 } else { 4194304 };
    es.gc_byte_next = es.bytes.len + max(byte_slack, es.bytes.len / 4);
}
// Pre-hash pre-fork strings, resolve twins, and deduplicate identical UTF-16
// storage without changing any string ID. Keeps pre-fork Str pages read-only.
fn gc_boot_text(es: Es&) {
    if es.strs.len == 0 { return; }
    for i in es.strs.len {
        if !es.strs[i].hashed { let _h = str_hash(es, i); }
    }
    for i in es.strs.len {
        let s = es.strs[i];
        if s.atom < 0 {
            let a = existing_atom_h32(es, es.units[s.start..s.start + s.len], s.hash);
            if a >= 0 { es.strs[i].atom = a as i32; }
        }
    }
    var cap: i64 = 64;
    while cap < es.strs.len * 2 { cap *= 2; }
    var seen: i32[>..] = [];
    seen.resize(cap, -1);
    let mask = (cap - 1) as u32;
    for id in es.strs.len {
        let s = es.strs[id];
        if s.len == 0 { continue; }
        var slot = (s.hash & mask) as! i64;
        loop {
            let prev: i64 = seen[slot];
            if prev < 0 { seen[slot] = id as i32; break; }
            let t = es.strs[prev];
            if t.hash == s.hash && t.len == s.len && es.units[t.start..t.start + t.len] == es.units[s.start..s.start + s.len] {
                es.strs[id].start = t.start;
                break;
            }
            slot = (slot + 1) & (cap - 1);
        }
    }
    es.gc_drop.clear();
    es.gc_drop.resize((es.units.len + 63) / 64, ~(0 as u64));
    for id in es.strs.len {
        let s = es.strs[id];
        if s.len > 0 { gc_range(es, s.start, s.start + s.len, false); }
    }
    var n: i64 = 0;
    es.gc_index.clear();
    es.gc_index.resize(es.gc_drop.len, 0);
    for b in es.gc_drop.len {
        let mask_b = es.gc_drop[b];
        es.gc_index[b] = n;
        let start = b * 64;
        let len = min(64, es.units.len - start);
        if mask_b == 0 && n == start { n += len; continue; }
        if mask_b == ~(0 as u64) { continue; }
        for i in len {
            if (mask_b & ((1 as u64) << (i as u64))) != 0 { continue; }
            es.units[n] = es.units[start + i];
            n += 1;
        }
    }
    if n < es.units.len {
        for id in es.strs.len {
            let s = es.strs[id];
            var start: i64 = 0;
            if s.len > 0 {
                let b = s.start / 64;
                let before = s.start % 64;
                let gone = popcount(es.gc_drop[b] & gc_low_bits(before));
                start = es.gc_index[b] + before - (gone as! i64);
            }
            if start != s.start { es.strs[id].start = start; }
        }
        es.rooms.resize(0);
        es.units.resize(n);
    }
    es.gc_drop.clear();
    es.gc_index.clear();
}
fn gc_init(es: Es&, roots: i64) {
    jit_flush_spares(es);
    pin_scripts(es);
    es.gc_floor = roots;
    es.gc_candidates.clear();
    es.gc_text_size = 0;
    es.text_seen = strs_len(es);
    if es.gc_host {
        // Host scripts are compiled once with quiet_tmpls == 0 (no source
        // marks) and do not inspect Function.prototype.toString.
        es.quiet_tmpls = es.tmpls.len;
        es.src.clear();
        es.srcs.clear();
        es.src_nl.clear();
    }
    // The page installs its API with ordinary JavaScript. Keep the native
    // roots, then trace from the window and its hooks before forking. The
    // descriptor objects and scopes used during installation can go away.
    if (roots < es.objs.len || es.gc_host) && gc_reclaim(es) {
        gc_scratch(es);
    }
    gc_boot_text(es);
    es.field_ic.clear();
    es.proto_ic.clear();
    es.global_ic.clear();
    jit_on_gc();
    es.leaves.clear();
    es.cond_plans.clear();
    for i in es.tmpl_tier.len {
        if es.tmpl_tier[i] >= -1 { es.tmpl_tier[i] = 0; }
    }
    es.dom_map_size_ver = -1;
    es.dom_doc_ver = -1;
    es.dom_doc_prop = -1;
    es.recent_text.clear();
    if es.sp == 0 && es.fp == 0 && es.hp == 0 {
        es.stack.clear();
        es.frames.clear();
        es.handlers.clear();
    }
    if !es.gc_host {
        atom_freeze(es);
        pmap_freeze(es);
        es.gc_base_objs = es.objs.len;
        es.gc_base_props = es.props.len;
        es.gc_base_accessors = max(1, es.accessors.len);
        es.gc_base_els = es.els.len;
        es.gc_base_envs = es.envs.len;
        es.gc_base_env_vals = es.env_vals.len;
        es.gc_base_maptabs = es.maptabs.len;
        es.gc_base_mapents = es.mapents.len;
        es.map_rehashed = false;
        es.gc_free = -1;
    }
    gc_budget(es);
}
fn gc_mark(es: Es&, id: i64) {
    if id >= 0 && id < es.objs.len && !es.gc_live[id] && es.objs[id].cls >= 0 {
        es.gc_live[id] = true;
        es.gc_work.push(id);
    }
}
// Substrings share units. Mark only units belonging to dead managed
// results, then subtract every surviving range, including partial words.
fn gc_low_bits(n: i64) -> u64 {
    if n == 64 { return ~(0 as u64); }
    return ((1 as u64) << (n as u64)) - 1;
}
fn gc_range(es: Es&, start: i64, end: i64, discard: bool) {
    for b in (start / 64)..((end + 63) / 64) {
        let mask = gc_low_bits(min(64, end - b * 64)) & ~gc_low_bits(max(0, start - b * 64));
        if discard { es.gc_drop[b] = es.gc_drop[b] | mask; }
        else { es.gc_drop[b] = es.gc_drop[b] & ~mask; }
    }
}
fn gc_union(es: Es&, lo: i64, hi: i64, start: i64, end: i64, discard: bool) -> i64, i64 {
    if start >= hi || end <= lo {
        gc_range(es, start, end, discard);
        return start, end;
    }
    if start < lo { gc_range(es, start, lo, discard); }
    if end > hi { gc_range(es, hi, end, discard); }
    return min(lo, start), max(hi, end);
}
// The same for long text. Strings that are built side by side take turns, and
// every one has the start (or the end) of the one that it was made from. So
// find what was already done by either, not only the last range.
const TEXT_SPANS: i64 = 4096;
fn gc_span_at(at: i64) -> i64 { return ((at as u64) * 2654435761 >> 16 & 4095) as! i64; }
fn gc_union_long(es: Es&, lo: i64, hi: i64, start: i64, end: i64, discard: bool) -> i64, i64 {
    if start < hi && end > lo { return gc_union(es, lo, hi, start, end, discard); }
    if es.gc_spans.len == 0 { es.gc_spans.resize(TEXT_SPANS * 2, TextRange { lo: 0, hi: 0 }); }
    let a = gc_span_at(start);
    let b = TEXT_SPANS + gc_span_at(end);
    var span = es.gc_spans[a];
    if span.hi == 0 || span.lo != start { span = es.gc_spans[b]; }
    if span.hi == 0 || span.lo != start && span.hi != end { gc_range(es, start, end, discard); span = TextRange { lo: start, hi: end }; }
    else { span.lo, span.hi = gc_union(es, span.lo, span.hi, start, end, discard); }
    es.gc_spans[a] = TextRange { lo: span.lo, hi: span.hi };
    es.gc_spans[b] = TextRange { lo: span.lo, hi: span.hi };
    return span.lo, span.hi;
}
fn gc_css_value(es: Es&, v: CVal) {
    if v.k != CV_COLOR { gc_keep_text(es, v.s); }
    if v.source >= 0 { gc_keep_text(es, v.source); }
}
fn gc_keep_text(es: Es&, id: i64) {
    if id >= es.gc_str_min && id <= es.gc_str_max && es.gc_strings[id] { es.gc_strings[id] = false; }
}
// A long value often sits inside a declaration, a URL and its serialized
// attribute. Index the last few possible endpoints of the longer text.
// The signature is only a hint. Require an exact match of the entire range.
fn gc_share_ranges(es: Es&, reverse: bool) {
    es.gc_index.clear();
    es.gc_index.resize(8192, -1);
    for j in es.strs.len {
        let id = if reverse { es.strs.len - 1 - j } else { j };
        let s = es.strs[id];
        if s.len < 512 || s.start + s.len <= es.gc_units_at { continue; }
        let end = s.start + s.len;
        let slot = (str_hash_units(es.units[end-24..end-16]) & 8191) as! i64;
        let prev = es.gc_index[slot];
        if prev >= 0 {
            let other = es.strs[prev >> 4];
            let tail = other.start + other.len - (prev & 15);
            let at = tail - s.len;
            if at == s.start { continue; }
            if at >= other.start && es.units[at..tail] == es.units[s.start..end] {
                gc_range(es, s.start, end, true);
                es.strs[id].start = at;
                continue;
            }
        }
        for k in 16 {
            let tail = end - 15 + k;
            let key = (str_hash_units(es.units[tail-24..tail-16]) & 8191) as! i64;
            es.gc_index[key] = (id << 4) | (15 - k);
        }
    }
}
// Unlink before the slot or its text range can be reused. Other names
// with this hash may remain live, including an earlier colliding name.
// Managed atoms are always allocated after gc_init and live in atom_buckets.
fn gc_unlink_atom(es: Es&, id: i64) {
    if es.atom_buckets.len == 0 { return; }
    let h = es.strs[id].hash;
    let next = es.strs[id].chain;
    let slot = (h & ((es.atom_buckets.len - 1) as u32)) as! i64;
    var cur: i64 = es.atom_buckets[slot];
    if cur == id {
        es.atom_buckets[slot] = next;
        es.atom_count -= 1;
        return;
    }
    while cur >= 0 {
        if es.strs[cur].chain == id {
            es.strs[cur].chain = next;
            es.atom_count -= 1;
            return;
        }
        cur = es.strs[cur].chain;
    }
}
const TEXT_FREE: i32 = -3;  // Str.chain of a free slot
// After much short-lived text the table ends in free slots. Drop them, so that
// the next passes don't walk over them.
fn gc_cut_strs(es: Es&) {
    var end = es.strs.len;
    while end > 0 && es.strs[end - 1].chain == TEXT_FREE { end -= 1; }
    // Compiled code has these.
    for id in es.text_given { end = max(end, id + 1); }
    if es.strs.len - end < 4096 { return; }
    var n: i64 = 0;
    for i in es.gc_text_free.len {
        let id = es.gc_text_free[i];
        if id < end { es.gc_text_free[n] = id; n += 1; }
    }
    es.gc_text_free.resize(n);
    es.strs.resize(end);
    es.text_seen = min(es.text_seen, end);
}
// Text from before the running script stays where it is. Note what is unused
// there, for the first collection that can move it.
fn gc_leave_text(es: Es&, end: i64) {
    var lo: i64 = -1;
    for b in (end + 63) / 64 {
        let mask = es.gc_drop[b];
        if (mask == 0 && lo < 0) || (mask == ~(0 as u64) && lo >= 0 && (b + 1) * 64 <= end) { continue; }
        for i in min(64, end - b * 64) {
            let unused = (mask & ((1 as u64) << (i as u64))) != 0;
            if unused && lo < 0 { lo = b * 64 + i; }
            if !unused && lo >= 0 {
                es.gc_left.push(TextRange { lo: lo, hi: b * 64 + i });
                lo = -1;
            }
        }
    }
    if lo >= 0 { es.gc_left.push(TextRange { lo: lo, hi: end }); }
    gc_range(es, 0, end, false);
}
// Where text that is kept goes.
fn gc_text_at(es: const Es&, at: i64, cut: i64) -> i64 {
    if at < cut { return at; }
    let gone = popcount(es.gc_drop[at / 64] & gc_low_bits(at % 64));
    return es.gc_index[at / 64] + at % 64 - (gone as! i64);
}
// A running script goes on adding to its strings. Without their room each
// would be copied at the next addition, and all of them together can be enough
// for the next collection. So a string that is used up to its end keeps it.
fn gc_rooms(es: Es&) {
    var n: i64 = 0;
    for i in es.rooms.len {
        let r = es.rooms[i];
        let end = r.hi as i64 - 1;
        let used = (es.gc_drop[end / 64] & ((1 as u64) << ((end % 64) as u64))) == 0;
        let keep = used && es.gc_pinned && (es.gc_roomy || r.hi - r.lo >= 1024);
        gc_range(es, r.lo0 as i64, r.lo as i64, !keep);
        gc_range(es, r.hi as i64, r.hi0 as i64, !keep);
        if keep { es.rooms[n] = r; n += 1; }
    }
    es.rooms.resize(n);
}
fn gc_text(es: Es&) {
    let share = !es.gc_pinned && !es.gc_host && es.units.len >= es.gc_units_at + 1048576;
    if es.gc_candidates.len == 0 && !share { return; }
    if es.gc_candidates.len > 0 {
        for i in es.syms.len { gc_keep_text(es, es.syms[i].desc); }
        for i in es.sources.len { gc_keep_text(es, es.sources[i].name); }
        for i in es.srcs.len { gc_keep_text(es, es.srcs[i].url); }
        for id in es.script_literals { gc_keep_text(es, id); }
        for b in es.eval_binds { gc_keep_text(es, b.name); if b.imported >= 0 { gc_keep_text(es, b.imported); } }
        gc_keep_text(es, es.media_type);
        for i in es.realms.len { gc_keep_text(es, es.realms[i].media_type); }
        for t in es.async_traces { gc_keep_text(es, t.text); }
        for id in es.sel_names { gc_keep_text(es, id); }
        for file in es.file_faces { gc_keep_text(es, file.name); }
        let has_over = es.css_over.count > 0;
        let has_sbase = es.sheet_base.count > 0;
        for i in es.nodes.len {
            let node = es.nodes[i];
            if has_over {
                let animated = es.css_over.get(i);
                if animated { gc_keep_text(es, animated); }
                if es.pseudo_motion && node.kind == NK_ELEMENT {
                    for part in 1..MOTION_PARTS {
                        let text = es.css_over.get(motion_key(i, part));
                        if text { gc_keep_text(es, text); }
                    }
                }
            }
            if node.kind != 0 && node.ext >= 0 {
                let ex = es.node_ext[node.ext];
                if ex.creation_trace >= 0 { gc_keep_text(es, ex.creation_trace); }
                gc_keep_text(es, ex.value);
                if has_sbase {
                    let base = es.sheet_base.get(i);
                    if base {
                        gc_keep_text(es, base);
                        var key = i << 32;
                        while true {
                            let range = es.sheet_sources.get(key);
                            if !range { break; }
                            let source: CssSourceRange = range;
                            gc_keep_text(es, source.base);
                            key += 1;
                        }
                    }
                }
            }
            gc_keep_text(es, node.data); gc_keep_text(es, node.csrc);
            // Old spans remain in the class pool until it is cleared. Only a
            // node with a cached class attribute can still read its own span.
            if node.csrc >= 0 {
                for k in node.cn { gc_keep_text(es, es.cls_pool[node.c0 + k]); }
            }
        }
        for a in es.attrs { gc_keep_text(es, a.val); gc_keep_text(es, a.resolved); }
        if !es.gc_host {
            // CSS values can survive an attribute write in the declaration
            // cache, another document, pseudo styles or an animation snapshot.
            // Layout can still hold the previous text after a DOM edit.
            for i in es.boxes.len { gc_keep_text(es, es.boxes[i].txt); }
            for c in es.cssi { gc_keep_text(es, c.url); gc_keep_text(es, c.source); }
            for d in es.decls { gc_keep_text(es, d.base); gc_css_value(es, d.v); }
            for b in es.lazy_decls { if b.d0 < 0 { gc_keep_text(es, b.text); gc_keep_text(es, b.base); } }
            for v in es.cvals { gc_css_value(es, v); }
            for v in es.css_base { gc_css_value(es, v); }
            for v in es.css_base_was { gc_css_value(es, v); }
            for v in es.anim_base { gc_css_value(es, v); }
            for u in es.motion_values { gc_css_value(es, u.value); }
            for v in es.css_prev { gc_css_value(es, v); }
            for m in es.css_moves { gc_keep_text(es, m.was); gc_keep_text(es, m.now); }
            // This memo uses string IDs. Rebuild it on demand after recycling.
            es.css_img_seen.clear();
        }
        // The protocol string cache is weak. Drop entries before the
        // associated IDs can be reassigned to another value.
        for i in es.wire_ids.len {
            let v = es.wire_ids[i];
            if v >= es.gc_str_min && v <= es.gc_str_max && es.gc_strings[v] { es.wire_ids[i] = -1; }
        }
    }
    es.gc_drop.clear();
    es.gc_drop.resize((es.units.len + 63) / 64, 0);
    // Concatenation can leave a series of overlapping prefixes. The
    // bit for each code unit only has to change once per pass.
    // Long ones can alternate with short ones from elsewhere, so they have
    // their own range.
    var lo: i64 = 0;
    var hi: i64 = 0;
    var long_lo: i64 = 0;
    var long_hi: i64 = 0;
    var drop_min: i64 = es.units.len;
    es.gc_spans.clear();
    for id in es.gc_candidates {
        if es.gc_strings[id] {
            let s = es.strs[id];
            if es.inline_by_str.contains(id) || es.sheet_by_str.contains(id) { continue; }
            if es.have_quirks_css {
                let key = id | (1 << 31);
                if es.inline_by_str.contains(key) || es.sheet_by_str.contains(key) { continue; }
            }
            if s.len <= 128 && es.recent_text.len > 0 {
                let at = (s.hash & 8191) as! i64;
                if es.recent_text[at] == id { es.recent_text[at] = -1; }
            }
            if s.atom == id { gc_unlink_atom(es, id); }
            if s.len > 0 {
                if s.start < drop_min { drop_min = s.start; }
                if s.len >= 1024 { long_lo, long_hi = gc_union_long(es, long_lo, long_hi, s.start, s.start + s.len, true); }
                else { lo, hi = gc_union(es, lo, hi, s.start, s.start + s.len, true); }
            }
            es.strs[id] = Str { start: 0, len: 0, chain: TEXT_FREE };
            es.gc_text_free.push(id);
        }
    }
    gc_cut_strs(es);
    // URLs, CSS values and decoded response bodies can have the same
    // immutable contents under different string IDs. Share storage only
    // after comparing the entire range. Never merge IDs or atom chains.
    if share {
        drop_min = 0;
        gc_share_ranges(es, true);
        gc_share_ranges(es, false);
        es.gc_index.clear();
        es.gc_index.resize(8192, -1);
        for id in es.strs.len {
            let s = es.strs[id];
            if s.len < 512 { continue; }
            // The input can contain thousands of overlapping slices of a
            // large document. Bound the work to index each candidate. The
            // content comparison below is authoritative, even on collision.
            let lo = s.start;
            let hi = lo + s.len;
            let middle = lo + s.len / 2;
            let key = str_hash_units(es.units[lo..lo+8]) ^ (str_hash_units(es.units[middle..middle+8]) << 1) ^
                (str_hash_units(es.units[hi-8..hi]) << 2) ^ ((s.len as u64) * 2654435761);
            let slot = (key & 8191) as! i64;
            let prev = es.gc_index[slot];
            if prev >= 0 {
                let t = es.strs[prev];
                if t.start == s.start && t.len == s.len { continue; }
                if t.len == s.len && es.units[t.start..t.start+t.len] == es.units[s.start..s.start+s.len] {
                    gc_range(es, s.start, s.start + s.len, true);
                    es.strs[id].start = t.start;
                    continue;
                }
            }
            es.gc_index[slot] = id;
        }
    }
    while es.gc_left.len > 0 {
        let r = es.gc_left[es.gc_left.len - 1];
        es.gc_left.pop();
        gc_range(es, r.lo, r.hi, true);
        drop_min = min(drop_min, r.lo);
    }
    // Between tasks, compaction closes all growable strings, even without a
    // sharing pass. The ends are looked at after the live ranges.
    for r in es.rooms {
        if r.lo0 < r.lo { drop_min = min(drop_min, r.lo0 as i64); }
        if r.hi < r.hi0 { drop_min = min(drop_min, r.hi as i64); }
    }
    if drop_min < es.units.len {
        lo = 0;
        hi = 0;
        long_lo = 0;
        long_hi = 0;
        es.gc_spans.clear();
        // Most of a long table can be free slots. Walk it once.
        var moved: i32[>..] = [];
        for id in es.strs.len {
            let start = es.strs[id].start;
            let len = es.strs[id].len;
            if len == 0 { if start != 0 { es.strs[id].start = 0; } continue; }
            if start + len > drop_min {
                if len >= 1024 { long_lo, long_hi = gc_union_long(es, long_lo, long_hi, start, start + len, false); }
                else { lo, hi = gc_union(es, lo, hi, start, start + len, false); }
                moved.push(id as i32);
            }
        }
        gc_rooms(es);
        if drop_min < es.gc_pin.units {
            drop_min = es.gc_pin.units;
            gc_leave_text(es, drop_min);
        }
        let b0 = drop_min / 64;
        var n: i64 = b0 * 64;
        es.gc_index.resize(es.gc_drop.len, 0);
        var b: i64 = b0;
        while b < es.gc_drop.len {
            let mask = es.gc_drop[b];
            es.gc_index[b] = n;
            let start = b * 64;
            let len = min(64, es.units.len - start);
            if mask == 0 {
                if n == start { n += len; b += 1; continue; }
                let n0 = n;
                let start0 = start;
                n += len;
                b += 1;
                while b < es.gc_drop.len && es.gc_drop[b] == 0 {
                    es.gc_index[b] = n;
                    let blen = min(64, es.units.len - b * 64);
                    n += blen;
                    b += 1;
                }
                let total = n - n0;
                let gap = start0 - n0;
                if gap >= total {
                    es.units[n0..n0 + total].copy_from(es.units[start0..start0 + total]);
                } else if gap >= 32 {
                    var off: i64 = 0;
                    while off < total {
                        let step = min(gap, total - off);
                        es.units[n0 + off..n0 + off + step].copy_from(es.units[start0 + off..start0 + off + step]);
                        off += step;
                    }
                } else {
                    for k in total { es.units[n0 + k] = es.units[start0 + k]; }
                }
                continue;
            }
            if mask == ~(0 as u64) { b += 1; continue; }
            for i in len {
                if (mask & ((1 as u64) << (i as u64))) != 0 { continue; }
                es.units[n] = es.units[start + i];
                n += 1;
            }
            b += 1;
        }
        if n < es.units.len {
            let cut0 = b0 * 64;
            for id in moved {
                let s = es.strs[id];
                if s.start >= cut0 {
                    let sb = s.start / 64;
                    let before = s.start % 64;
                    let gone = popcount(es.gc_drop[sb] & gc_low_bits(before));
                    let start = es.gc_index[sb] + before - (gone as! i64);
                    if start != s.start { es.strs[id].start = start; }
                }
            }
            for i in es.rooms.len {
                let r = es.rooms[i];
                if (r.hi0 as i64) <= cut0 { continue; }
                es.rooms[i] = Room { lo0: gc_text_at(es, r.lo0 as i64, cut0) as i32, lo: gc_text_at(es, r.lo as i64, cut0) as i32,
                    hi: (gc_text_at(es, r.hi as i64 - 1, cut0) + 1) as i32, hi0: (gc_text_at(es, r.hi0 as i64 - 1, cut0) + 1) as i32 };
            }
            es.units.resize(n);
        }
    }
    if share { es.rooms.resize(0); es.gc_units_at = es.units.len; }
    // Revisit JS results after the last descriptor or JS owner dies.
    var keep: i64 = 0;
    for i in es.gc_candidates.len {
        let id = es.gc_candidates[i];
        if id < es.strs.len && es.strs[id].managed {
            es.gc_candidates[keep] = id;
            keep += 1;
        }
    }
    es.gc_candidates.resize(keep);
    es.gc_text_size = 0;
}
fn gc_val(es: Es&, v: Val) {
    if v.k == VK_OBJ { gc_mark(es, v.r); }
    if v.k == VK_STR { gc_keep_text(es, v.r); }
}
fn gc_pv(es: Es&, u: u64) {
    let tag = u >> 32;
    if tag == 0xFFF80006 { gc_mark(es, pv_r(u)); }
    else if tag == 0xFFF80004 { gc_keep_text(es, pv_r(u)); }
}
// Environments and closures form a graph. Visiting every lexical value as
// a root would pin the entire graph even after the last closure dies.
fn gc_scope(es: Es&, env: i64) {
    var id = env;
    while id >= 0 && es.gc_env[id] < 0 {
        es.gc_env[id] = 0;
        let e = es.envs[id];
        let gk = env_gkey(es, e);
        if gk >= 0 { gc_keep_text(es, gk & 0xFFFFFFFFFF); }
        for i in e.len { gc_pv(es, es.env_vals[e.start + i]); }
        id = e.parent;
    }
}
fn gc_realm(es: Es&, r: Realm) {
    gc_mark(es, r.global); gc_mark(es, r.window_proxy); gc_mark(es, r.alone); gc_mark(es, r.hooks);
    gc_node(es, r.doc); gc_node(es, r.focus); gc_node(es, r.focus_part); gc_node(es, r.hover);
    gc_mark(es, es.realms[r.parent].global);
    for id in r.w_hooks { gc_mark(es, id); }
    for id in r.intrinsics { gc_mark(es, id); }
    if r.seed_dir >= 0 {
        for i in SEED_LINKS { gc_mark(es, r.seed_links[i]); }
        let base: i64 = r.seed_dir;
        for i in es.seed_obj_dir_len {
            let ch: i64 = es.seed_dirs[base + i];
            if ch < 0 { continue; }
            for k in SEED_CHUNK {
                let id: i64 = es.seed_chunks[ch + k];
                if id >= 0 { gc_mark(es, id); }
            }
        }
        let ebase = base + es.seed_obj_dir_len;
        for i in es.seed_env_dir_len {
            let ch: i64 = es.seed_dirs[ebase + i];
            if ch < 0 { continue; }
            for k in SEED_CHUNK {
                let id: i64 = es.seed_chunks[ch + k];
                if id >= 0 { gc_scope(es, id); }
            }
        }
    }
}
// A global lexical binding or cached CDP function is reachable through
// its realm. It cannot by itself keep a detached frame alive.
fn gc_realm_roots(es: Es&) {
    for i in es.envs.len {
        let key = env_gkey(es, es.envs[i]);
        if key >= 0 && es.realms[world_realm(key >> 40)].marked { gc_scope(es, i); }
    }
    if es.iso_world_keys.len > 0 {
        for wk in es.iso_world_keys {
            let r = world_realm(wk);
            if r >= 0 && r < es.realms.len && es.realms[r].marked {
                let obj = dict_or(es.iso_worlds, wk, -1);
                if obj >= 0 { gc_mark(es, obj); }
            }
        }
    }
    // An image can keep a decoded buffer or a parsed SVG alive, but
    // CSS resources of an unreachable document are not roots.
    for c in es.cssi {
        if c.doc < 0 { continue; }
        let r = es.doc_realm.get(c.doc);
        if r { if !es.realms[r].marked { continue; } }
        if c.img >= 0 { gc_mark(es, es.imgs[c.img].owner); }
        gc_node(es, c.node);
    }
    for pin in es.gc_owned { if es.realms[pin.realm].marked { gc_mark(es, pin.obj); } }
}
// A suspended frame is owned by a generator, a pending promise reaction
// or a queued job. Its ID is an index in susp, never a JS object number.
fn gc_suspended(es: Es&, id: i64) {
    if es.gc_susp[id] >= 0 { return; }
    es.gc_susp[id] = 0;
    let s = es.susp[id];
    gc_mark(es, s.promise); gc_mark(es, s.queue_first);
    if s.state == GEN_DONE { return; }
    gc_mark(es, s.frame.fobj);
    gc_scope(es, s.frame.env); gc_scope(es, s.frame.entry_env);
    for j in s.h_len { gc_scope(es, es.saved_handlers[s.h_start + j].env); }
    for j in s.stack_len { gc_val(es, es.saved_stack[s.stack_start + j]); }
    gc_val(es, s.frame.thisv); gc_val(es, s.frame.newtarget); gc_val(es, s.ret);
}
fn gc_reply(o: const Obj&) -> bool {
    return o.cls == OC_NATIVE && (o.a == 1497 || o.a == 1498);
}
// These callbacks are ordinary JS references. The only possible
// owners are a reaction, a queued job or a value still reachable from JS.
fn gc_callback(o: const Obj&) -> bool {
    if o.cls != OC_NATIVE { return false; }
    match o.a {
        NATIVE_RESOLVE_FN, NATIVE_REJECT_FN => { return true; },
        922, 923, 924 => { return true; }, // finally
        926, 927, 928, 929 => { return true; }, // all, allSettled, any
        1152 => { return true; }, // Proxy.revocable
        1499 => { return true; }, // CDP binding owned by its execution context
        _ => { return false; },
    }
}
fn gc_roots(es: Es&) {
    // Conservatively retain the builtins, native wrappers and specialized
    // records. Side tables can own these independently of JS reachability.
    // Built-in iterators have no external owner. Trace their targets only
    // while the iterator itself is reachable (including suspended frames).
    let floor_end = min(es.gc_floor, es.objs.len);
    for i in floor_end { gc_mark(es, i); }
    for i in floor_end..es.objs.len {
        let cls = es.objs[i].cls;
        if cls <= OC_FUNC { continue; } // OC_PLAIN(0), OC_ARRAY(1), OC_FUNC(2), or dead(-1)
        if cls == OC_ARGUMENTS || cls == OC_ITER || cls == OC_ERROR || cls == OC_DATE || cls == OC_STRING ||
            cls == OC_BOOLEAN || cls == OC_NUMBER || cls == OC_SYMBOL || cls == OC_RAW_JSON ||
            cls == OC_PROXY || cls == OC_BOUND || cls == OC_GENERATOR || cls == OC_WEAKREF || cls == OC_FINALIZATION ||
            cls == OC_NODE || cls == OC_BUFFER || cls == OC_HOST || cls == OC_PROMISE || cls == OC_REGEXP ||
            gc_is_collection(cls) { continue; }
        if cls == OC_NATIVE {
            let a = es.objs[i].a;
            if a == 718 || child_builtin(es.objs[i]) || a == 1497 || a == 1498 || gc_callback(es.objs[i]) { continue; }
        }
        gc_mark(es, i);
    }
    for id in es.seed_pins { gc_mark(es, id); }
    for site in es.gc_templates { gc_mark(es, site.obj); }
    // Wasm tables, globals and stack slots use indices into the host
    // value pool. Keep the pool and wrappers stable for the page lifetime
    // while allowing unrelated JavaScript garbage to be collected.
    for v in es.w_hosts { gc_val(es, v); }
    gc_val(es, es.w_susp_val);
    for i in es.w_fns.len {
        let f = es.w_fns[i];
        if f.escaped || (f.inst >= 0 && es.w_insts[f.inst].owner < 0) {
            gc_val(es, f.host);
            gc_mark(es, f.js);
        }
    }
    for i in es.w_mems.len {
        let m = es.w_mems[i];
        if (m.owner < 0 && m.instance < 0) || m.pinned { gc_mark(es, m.owner); gc_mark(es, m.buf); }
    }
    for i in es.w_objs.len { gc_mark(es, es.w_objs[i].js); }
    for i in es.w_exns.len {
        if es.w_exns[i].has { gc_val(es, es.w_exns[i].js); }
    }
    for i in es.realms.len {
        let r = es.realms[i];
        es.realms[i].marked = !r.retired || es.shown == i;
        if es.realms[i].marked { gc_realm(es, r); }
    }
    gc_realm_roots(es);
    gc_mark(es, es.global);
    gc_mark(es, es.clean_json); gc_mark(es, es.clean_math); gc_mark(es, es.clean_reflect);
    gc_val(es, es.exc);
    for i in es.consts.len { gc_pv(es, es.consts[i]); }
    for b in es.debug_binds { if b.name >= 0 { gc_keep_text(es, b.name); } }
    // CDP invalidates remote objects when their execution context
    // disappears. Playwright may never explicitly release these handles.
    for i in es.handles.len {
        if i < es.handle_worlds.len && es.handle_group[i] != -2 {
            let r = world_realm(es.handle_worlds[i]);
            if es.realms[r].gone {
                es.handles[i] = v_undef();
                es.handle_group[i] = -2;
                continue;
            }
            gc_mark(es, es.realms[r].global);
            if world_off(es.handle_worlds[i]) > 0 { gc_mark(es, world_iso(es, es.handle_worlds[i])); }
        }
        gc_val(es, es.handles[i]);
    }
    while es.handles.len > 0 && es.handle_group[es.handles.len - 1] == -2 {
        es.handles.pop();
        es.handle_group.pop();
        if es.handle_worlds.len > es.handles.len { es.handle_worlds.pop(); }
    }
    for i in es.vtmp.len { gc_val(es, es.vtmp[i]); }
    for i in es.timers.len {
        let t = es.timers[i];
        if !t.live { continue; }
        gc_val(es, t.fn_v);
        let extra = es.host_obj_cache.get(t.id + 6000000000000);
        if extra { gc_mark(es, extra); }
    }
    gc_mark(es, es.cast_params);
    for i in es.task_head..es.page_tasks.len { gc_mark(es, es.page_tasks[i].callback); }
    for p in es.rejects { gc_mark(es, p); }
    for i in es.jobs.len {
        let j = es.jobs[i];
        gc_val(es, j.a); gc_val(es, j.b); gc_val(es, j.c);
        if j.kind == JOB_AWAIT { gc_suspended(es, j.d); }
    }
}
// Trace ephemerons by key. If a reachable key has already been marked,
// follow its value now. Otherwise attach the edge to that key's work
// item. This reaches a fixed point even for chains crossing several maps
// without rescanning every table for every newly reachable key.
fn gc_weak_head(es: const Es&, key: i64) -> i64 {
    let edge = es.gc_weak_heads.get(key);
    if edge { return edge; }
    return -1;
}
fn gc_weak_table(es: Es&, tab: i64) {
    if tab < 0 || es.gc_tables[tab] >= 0 { return; }
    es.gc_tables[tab] = 0;
    es.gc_weak_tabs.push(tab);
    var e = es.maptabs[tab].first;
    while e >= 0 {
        let item = es.mapents[e];
        e = item.next;
        if !item.live || item.key == item.v { continue; }
        let key: i64 = pv_r(item.key);
        // Symbols live in a separate arena and have no recyclable object ID.
        if pv_k(item.key) != VK_OBJ || es.gc_live[key] { gc_pv(es, item.v); continue; }
        if pv_k(item.v) != VK_OBJ && pv_k(item.v) != VK_STR { continue; }
        let next = gc_weak_head(es, key);
        let id = es.gc_weak_edges.len;
        es.gc_weak_edges.push(WeakEdge { value: item.v, next: next });
        es.gc_weak_heads.update(key, id) { it = id; };
    }
}
fn gc_follow_weak(es: Es&, key: i64) {
    var id = gc_weak_head(es, key);
    while id >= 0 {
        let edge = es.gc_weak_edges[id];
        gc_pv(es, edge.value);
        id = edge.next;
    }
}
// Only remove keys once marking is complete, including retained frames
// and Wasm buffers. gc_compact_maps rebuilds sizes and the hash index.
fn gc_end_weak(es: Es&) {
    for tab in es.gc_weak_tabs {
        var e = es.maptabs[tab].first;
        while e >= 0 {
            let item = es.mapents[e];
            if item.live && pv_k(item.key) == VK_OBJ && !es.gc_live[pv_r(item.key)] {
                es.mapents[e].live = false;
            }
            e = item.next;
        }
    }
    // Range and NodeIterator wrappers own their records. These lists
    // observe the records only while script or a selection keeps them.
    for id in es.gc_weak_lists {
        let o = es.objs[id];
        var len: i64 = 0;
        for i in min(o.el_len as i64, o.el_cap as i64) {
            let item = es.els[o.el_start + i];
            if pv_k(item) == VK_OBJ && es.gc_live[pv_r(item)] {
                if len != i { es.els[o.el_start + len] = item; }
                len += 1;
            }
        }
        es.objs[id].el_len = len as u32;
    }
    // Queue cleanup as a page task. Running script from the marker
    // could expose dead slots or mutate this registry during the sweep.
    for id in es.gc_registries {
        let o = es.objs[id];
        var i: i64 = 0;
        var pending = false;
        while i < o.el_len {
            let at = (o.el_start as i64) + i;
            let target = es.els[at];
            let token = es.els[at + 2];
            if pv_k(token) == VK_OBJ && !es.gc_live[pv_r(token)] { es.els[at + 2] = PV_UNDEF; }
            if pv_k(target) == VK_OBJ && !es.gc_live[pv_r(target)] {
                es.els[at] = PV_UNDEF;
                pending = true;
            }
            i += 3;
        }
        if pending { registry_schedule(es, id); }
    }
    es.gc_registries.clear();
    es.gc_weak_lists.clear();
    es.gc_weak = false;
    es.gc_weak_tabs.clear();
    es.gc_weak_heads.clear();
    es.gc_weak_edges.clear();
}
// Collection iterators can outlive the wrapper, so trace each table once
// from either owner.
fn gc_collection(es: Es&, tab: i64) {
    if tab < 0 || es.gc_tables[tab] >= 0 { return; }
    es.gc_tables[tab] = 0;
    var e = es.maptabs[tab].first;
    while e >= 0 {
        let item = es.mapents[e];
        if item.live { gc_pv(es, item.key); gc_pv(es, item.v); }
        e = item.next;
    }
}
fn gc_is_collection(cls: i64) -> bool {
    return cls == OC_MAP || cls == OC_SET || cls == OC_WEAKMAP || cls == OC_WEAKSET;
}
fn gc_collection_iterator(o: Obj) -> bool {
    return o.cls == OC_ITER && o.a >= ITK_MAP_ENTRIES && o.a <= ITK_SET_ENTRIES;
}
// Older maps can have got entries since the running script began. Cut these
// off, the compaction links the ones that are left again. Only the entry that
// was last then can lead to a newer one.
fn gc_cut_maps(es: Es&, tabs: i64, ents: i64) {
    for i in tabs {
        if es.maptabs[i].last >= ents { es.maptabs[i].last = -1; }
        if es.maptabs[i].first >= ents { es.maptabs[i].first = -1; }
    }
    for i in ents {
        let item = es.mapents[i];
        if item.next < ents { continue; }
        es.mapents[i].next = -1;
        es.maptabs[item.tab].last = i as i32;
    }
    for i in ents..es.mapents.len {
        let item = es.mapents[i];
        if item.live && item.tab < tabs { es.maptabs[item.tab].size -= 1; }
    }
}
// Preserve insertion order while rebuilding the hash index. A cursor on
// a deleted entry resumes after its closest surviving predecessor, or at
// the beginning (-2) if every earlier entry in this table was deleted.
fn gc_compact_maps(es: Es&) {
    var dirty = false;
    for i in es.gc_tables.len { if es.gc_tables[i] < 0 { dirty = true; break; } }
    if !dirty {
        for i in es.mapents.len { if !es.mapents[i].live { dirty = true; break; } }
    }
    if !dirty { return; }
    let base_mt = min(es.gc_base_maptabs, es.gc_tables.len);
    let base_me = min(es.gc_base_mapents, es.mapents.len);
    var pre_tables_intact = base_mt > 0;
    for i in base_mt { if es.gc_tables[i] < 0 { pre_tables_intact = false; break; } }
    var pre_ents_intact = pre_tables_intact && base_me > 0 && !es.map_rehashed && es.map_buckets.len > 0;
    if pre_ents_intact {
        for i in base_mt {
            if es.maptabs[i].last >= base_me { pre_ents_intact = false; break; }
        }
    }
    if pre_ents_intact {
        for i in base_me {
            if !es.mapents[i].live { pre_ents_intact = false; break; }
        }
    }
    if es.gc_pinned {
        if es.map_buckets.len == 0 { return; }
        gc_cut_maps(es, base_mt, base_me);
        pre_ents_intact = true;
    }
    if pre_ents_intact {
        // Preserve all pre-fork maptabs and mapents in shared RO pages;
        // prune post-fork bucket heads first while old chain links are intact,
        // then compact only post-fork tables and entries and re-insert them.
        for s in es.map_buckets.len {
            var cur: i64 = es.map_buckets[s];
            if cur >= base_me {
                while cur >= base_me { cur = es.mapents[cur].chain; }
                es.map_buckets[s] = cur as i32;
            }
        }
        for i in base_mt { es.gc_tables[i] = i; }
        var count: i64 = base_mt;
        for i in base_mt..es.gc_tables.len {
            if es.gc_tables[i] < 0 { continue; }
            es.gc_tables[i] = count;
            es.maptabs[count] = MapTab {};
            count += 1;
        }
        es.maptabs.resize(count);
        es.gc_index.clear();
        es.gc_index.resize(es.mapents.len, -2);
        for i in base_me { es.gc_index[i] = i; }
        var n: i64 = base_me;
        for i in base_me..es.mapents.len {
            let item = es.mapents[i];
            let tab = es.gc_tables[item.tab];
            if tab < 0 { continue; }
            let last = es.maptabs[tab].last;
            if !item.live {
                if last >= 0 { es.gc_index[i] = last; }
                continue;
            }
            es.gc_index[i] = n;
            es.mapents[n] = MapEnt { key: item.key, v: item.v, tab: tab as i32, chain: -1 };
            if last >= 0 { es.mapents[last].next = n as i32; }
            if es.maptabs[tab].first < 0 { es.maptabs[tab].first = n as i32; }
            es.maptabs[tab].last = n as i32;
            es.maptabs[tab].size += 1;
            n += 1;
        }
        es.mapents.resize(n);
        es.map_live = n;
        if es.gc_pinned { for i in base_me { if !es.mapents[i].live { es.map_live -= 1; } } }
        let mask = (es.map_buckets.len - 1) as u64;
        for i in base_me..n {
            let item = es.mapents[i];
            let slot = (map_slot(item.tab, map_key_hash_pv(es, item.key)) & mask) as! i64;
            es.mapents[i].chain = es.map_buckets[slot];
            es.map_buckets[slot] = i as i32;
        }
        for i in es.objs.len {
            if !es.gc_live[i] { continue; }
            let o = es.objs[i];
            if gc_is_collection(o.cls) && o.a >= base_mt && es.gc_tables[o.a] != o.a { es.objs[i].a = es.gc_tables[o.a]; }
            if gc_collection_iterator(o) {
                if es.gc_tables[o.b] != o.b { es.objs[i].b = es.gc_tables[o.b]; }
                if o.c >= base_me && es.gc_index[o.c] != o.c { es.objs[i].c = es.gc_index[o.c]; }
            }
        }
        return;
    }
    var count: i64 = 0;
    for i in es.gc_tables.len {
        if es.gc_tables[i] < 0 { continue; }
        es.gc_tables[i] = count;
        es.maptabs[count] = MapTab {};
        count += 1;
    }
    es.maptabs.resize(count);
    es.gc_index.clear();
    es.gc_index.resize(es.mapents.len, -2);
    es.map_buckets.clear();
    es.map_rehashed = true;
    var n: i64 = 0;
    for i in es.mapents.len {
        let item = es.mapents[i];
        let tab = es.gc_tables[item.tab];
        if tab < 0 { continue; }
        let last = es.maptabs[tab].last;
        if !item.live {
            if last >= 0 { es.gc_index[i] = last; }
            continue;
        }
        es.gc_index[i] = n;
        es.mapents[n] = MapEnt { key: item.key, v: item.v, tab: tab as i32, chain: -1 };
        if last >= 0 { es.mapents[last].next = n as i32; } else { es.maptabs[tab].first = n as i32; }
        es.maptabs[tab].last = n as i32;
        es.maptabs[tab].size += 1;
        n += 1;
    }
    es.mapents.resize(n);
    es.map_live = n;
    if n > 0 {
        var cap: i64 = 16;
        while cap < n { cap *= 2; }
        es.map_buckets.resize(cap, -1);
        let mask = (cap - 1) as u64;
        for i in n {
            let item = es.mapents[i];
            let slot = (map_slot(item.tab, map_key_hash_pv(es, item.key)) & mask) as! i64;
            es.mapents[i].chain = es.map_buckets[slot];
            es.map_buckets[slot] = i as i32;
        }
    }
    for i in es.objs.len {
        if !es.gc_live[i] { continue; }
        let o = es.objs[i];
        if gc_is_collection(o.cls) && o.a >= 0 && es.gc_tables[o.a] != o.a { es.objs[i].a = es.gc_tables[o.a]; }
        if gc_collection_iterator(o) {
            if es.gc_tables[o.b] != o.b { es.objs[i].b = es.gc_tables[o.b]; }
            if o.c >= 0 && es.gc_index[o.c] != o.c { es.objs[i].c = es.gc_index[o.c]; }
        }
    }
}
// Everything older than the running script counts as used, see gc_task.
fn gc_pin_roots(es: Es&) {
    let pin = es.gc_pin;
    for i in min(pin.objs, es.objs.len) { gc_mark(es, i); }
    for i in min(pin.envs, es.envs.len) { gc_scope(es, i); }
    for i in min(pin.nodes, es.nodes.len) { if es.nodes[i].kind != 0 { gc_node(es, i); } }
    // A frame that is still on the stack knows its own number.
    for i in es.susp.len { if (es.fp > 0 || es.depth > 0) && es.susp[i].state != GEN_DONE { gc_suspended(es, i); } }
}
fn gc_trace(es: Es&, request: Val, mark_text: bool = true) {
    es.gc_susp.clear();
    es.gc_susp.resize(es.susp.len, -1);
    es.gc_await.clear();
    es.gc_await.resize(es.awaits.len, -1);
    es.gc_tables.clear();
    es.gc_tables.resize(es.maptabs.len, -1);
    es.gc_live.resize(0);
    es.gc_live.resize(es.objs.len, false);
    es.gc_env.resize(0);
    es.gc_env.resize(es.envs.len, -1);
    es.gc_strings.resize(0);
    es.gc_str_min = 1;
    es.gc_str_max = 0;
    if mark_text { text_adopt(es); }
    if mark_text && es.gc_candidates.len > 0 {
        es.gc_strings.resize(es.strs.len, false);
        var cmin = es.strs.len;
        var cmax: i64 = -1;
        for id in es.gc_candidates {
            if es.strs[id].managed && id >= es.gc_pin.strs {
                es.gc_strings[id] = true;
                if id < cmin { cmin = id; }
                if id > cmax { cmax = id; }
            }
        }
        es.gc_str_min = cmin;
        es.gc_str_max = cmax;
    }
    es.gc_nodes.clear();
    es.gc_nodes.resize(es.nodes.len, false);
    // gc_realm traces each live browsing context's document. Other
    // documents, including parser results and replaced initial trees,
    // live as long as a wrapper, descendant or client handle reaches them.
    for i in es.nodes.len {
        if es.nodes[i].kind == 0 || es.nodes[i].ext < 0 { continue; }
        let id = nd_backend(es, i);
        if id == 0 { continue; }
        let entry = es.backend_nodes.get(id);
        if entry { if !es.realms[entry.realm].gone { gc_node(es, i); continue; } }
        es.backend_nodes.remove(id);
        nd_set_backend(es, i, 0);
    }
    if es.nodes.len > 0 { gc_node(es, es.doc); }
    gc_node(es, es.focus); gc_node(es, es.hover); gc_node(es, es.pressed);
    gc_node(es, es.focus_part); gc_node(es, es.hover_part); gc_node(es, es.press_part); gc_node(es, es.hit_part);
    // A script can detach an element that a paused parser still has open.
    // A finished parser's stacks are empty, and it must not keep its document.
    for n in es.hp_stack { gc_node(es, n); }
    for n in es.hp_options { gc_node(es, n); }
    for n in es.hp_fmt { gc_node(es, n); }
    for e in es.hp_into { gc_node(es, e.node); gc_node(es, e.parent); gc_node(es, e.start); gc_node(es, e.end); }
    if es.hp_stack.len > 0 { gc_node(es, es.h.form); gc_node(es, es.h.head); gc_node(es, es.h.pending); }
    for r, i in es.realms {
        if i == es.shown || r.gone || r.h_stack == 0 { continue; }
        for k in r.h_stack + r.h_fmt + r.h_options { gc_node(es, es.parsers[r.h_at + k]); }
        let into = r.h_at + r.h_stack + r.h_fmt + r.h_options + r.h_tmodes;
        for i in r.h_into { for k in 4 { gc_node(es, es.parsers[into + i * 6 + k]); } }
        gc_node(es, r.h.form); gc_node(es, r.h.head);
    }
    for m in es.dom_muts {
        if m.realm >= 0 && m.realm < es.realms.len && !es.realms[m.realm].gone {
            if m.parent >= 0 { gc_node(es, m.parent); }
            if m.node >= 0 { gc_node(es, m.node); }
            if m.prev >= 0 { gc_node(es, m.prev); }
            if m.name >= 0 { gc_keep_text(es, m.name); }
            if m.val >= 0 { gc_keep_text(es, m.val); }
        }
    }
    for n in es.tops {
        gc_node(es, n);
        let source = dict_or(es.top_sources, n, -1);
        if source >= 0 { gc_node(es, source); }
    }
    for v in es.vts { gc_node(es, v.root); gc_node(es, v.scope); }
    gc_roots(es);
    if es.fp > 0 {
        gc_val(es, request);
        for i in es.sp { gc_val(es, es.stack[i]); }
        for i in es.fp {
            let frame = es.frames[i];
            gc_mark(es, frame.fobj);
            gc_mark(es, es.realms[world_realm(frame.world)].global);
            if world_off(frame.world) > 0 { gc_mark(es, world_iso(es, frame.world)); }
            gc_scope(es, frame.env); gc_scope(es, frame.entry_env);
            gc_val(es, frame.thisv); gc_val(es, frame.newtarget);
        }
        for i in es.hp { gc_scope(es, es.handlers[i].env); }
    }
    if es.gc_pinned { gc_pin_roots(es); }
    // A paused script may dereference a weak reference again in the
    // same job. Only a command boundary can end that keep-alive period.
    es.gc_weak = es.fp == 0 && !es.gc_pinned;
    gc_drain(es);
    // A window, DOM tree, callback or remote handle can keep a removed
    // frame live. Retain all its globals and prototypes together. Following
    // these edges can in turn discover another removed frame.
    // Standalone WebAssembly.Memory and its current buffer are aliases.
    // Either may be kept by script. A property on one may keep another pair.
    var changed = true;
    while changed {
        changed = false;
        for i in es.realms.len {
            let r = es.realms[i];
            if r.marked || r.global < 0 { continue; }
            if es.gc_live[r.global] || (r.doc >= 0 && es.gc_nodes[r.doc]) ||
               (r.alone >= 0 && es.gc_live[r.alone]) || (r.hooks >= 0 && es.gc_live[r.hooks]) {
                es.realms[i].marked = true;
                gc_realm(es, r);
                changed = true;
            }
        }
        if changed { gc_realm_roots(es); }
        for i in es.w_mems.len {
            let m = es.w_mems[i];
            if m.owner < 0 || m.buf < 0 || es.gc_live[m.owner] == es.gc_live[m.buf] { continue; }
            gc_mark(es, m.owner); gc_mark(es, m.buf);
            changed = true;
        }
        if changed { gc_drain(es); }
    }
    gc_end_weak(es);
    var at: i64 = 0;
    var removed_proto = false;
    for i in es.gc_owned.len {
        let pin = es.gc_owned[i];
        if es.realms[pin.realm].marked { es.gc_owned[at] = pin; at += 1; }
        else if pin.cdp { es.fn_cache.remove(pin.key); }
        else { es.protos.remove(pin.key); removed_proto = true; }
    }
    es.gc_owned.resize(at);
    if removed_proto {
        es.protos.clear();
        for i in es.gc_owned.len {
            let pin = es.gc_owned[i];
            if !pin.cdp {
                if es.protos.contains(pin.key) { es.protos.update(pin.key, pin.obj) { it = pin.obj; }; }
                else { es.protos.insert(pin.key, pin.obj); }
            }
        }
    }
    for i in es.cssi.len {
        let doc = es.cssi[i].doc;
        if doc < 0 { continue; }
        let owner = es.doc_realm.get(doc);
        if owner { if !es.realms[owner].marked { css_release_image(es, i); } }
    }
    for i in es.web_fonts.len {
        if !es.realms[es.web_fonts[i].realm].marked { es.web_fonts[i].live = false; }
    }
    for i in 1..es.realms.len {
        let r = es.realms[i];
        if r.marked || r.global < 0 { continue; }
        if slot_realm(es, r.slot) == i { es.place_realm.remove(r.slot); }
        es.targets.remove(i);
        if r.doc >= 0 {
            es.css_img_seen.clear();
            es.css_decode_bytes.remove(r.doc);
            es.doc_realm.remove(r.doc);
        }
        if r.seed_dir >= 0 { seed_map_free(es, i); }
        es.realms[i] = Realm { retired: true, slot: -1, gone: true };
        es.free_realms.push(i);
    }
    // Preserve creation order for the per-document settlement hooks.
    var alive: i64 = 0;
    for i in es.slots.len {
        let slot = es.slots[i];
        if slot_realm(es, slot) >= 0 { es.slots[alive] = slot; alive += 1; }
    }
    es.slots.resize(alive);
}
// Retain the entire tree for any reachable wrapper, including a detached
// child whose parent or siblings carry listeners. Backend IDs stay stable.
fn gc_node(es: Es&, n: i64) {
    if n < 0 || es.gc_nodes[n] { return; }
    es.gc_nodes[n] = true;
    es.gc_tree.push(n);
}
fn gc_drain(es: Es&) {
    let objs_n = es.objs.len;
    let str_min = es.gc_str_min;
    let str_max = es.gc_str_max;
    let check_strs = str_min <= str_max;
    while es.gc_work.len > 0 || es.gc_tree.len > 0 {
        if es.gc_tree.len > 0 {
            let node = es.gc_tree[es.gc_tree.len - 1];
            let d = es.nodes[node];
            es.gc_tree.pop();
            // Keep the displayed frame alive during a replacement load.
            if es.node_img.count > 0 {
                let img = es.node_img.get(node);
                if img { gc_mark(es, es.imgs[img].owner); }
            }
            if es.hp_fmt_tags.count > 0 {
                let tag = es.hp_fmt_tags.get(node);
                if tag { gc_node(es, tag); }
            }
            if es.node_svg.count > 0 {
                let svg = es.node_svg.get(node);
                if svg { gc_node(es, svg); }
            }
            if es.svg_motion.count > 0 {
                let lists = es.svg_motion.get(node);
                if lists { gc_mark(es, lists); }
            }
            gc_mark(es, d.wrap);
            gc_node(es, d.parent); gc_node(es, d.first); gc_node(es, d.next);
            if d.ext >= 0 { let ex = es.node_ext[d.ext]; gc_node(es, ex.content); gc_node(es, ex.shadow); gc_node(es, ex.picker); gc_node(es, ex.parts); gc_node(es, ex.host); }
            continue;
        }
        let id = es.gc_work[es.gc_work.len - 1];
        es.gc_work.pop();
        let o = es.objs[id];
        if es.gc_weak_edges.len > 0 { gc_follow_weak(es, id); }
        if o.owner_realm > 0 { gc_mark(es, es.realms[o.owner_realm].global); }
        let cls = o.cls;
        if cls == OC_PLAIN {
            if o.proto >= 0 && !es.gc_live[o.proto] && es.objs[o.proto].cls >= 0 {
                es.gc_live[o.proto] = true; es.gc_work.push(o.proto);
            }
            let pvu = o.pv;
            let pvtag = pvu >> 32;
            if pvtag == 0xFFF80006 { gc_mark(es, pv_r(pvu)); }
            else if check_strs && pvtag == 0xFFF80004 {
                let sr = pv_r(pvu);
                if sr >= str_min && sr <= str_max && es.gc_strings[sr] { es.gc_strings[sr] = false; }
            }
            if o.a >= 0 { gc_mark(es, o.a); }
            if o.b >= 0 { gc_mark(es, o.b); }
            if o.c >= 0 { gc_mark(es, o.c); }
            if o.d >= 0 { gc_mark(es, o.d); }
        } else if cls == OC_ARRAY {
            if o.proto >= 0 && !es.gc_live[o.proto] && es.objs[o.proto].cls >= 0 {
                es.gc_live[o.proto] = true; es.gc_work.push(o.proto);
            }
            gc_pv(es, o.pv);
            if o.a >= 0 { gc_mark(es, o.a); }
            if o.b >= 0 { gc_mark(es, o.b); }
            if o.c >= 0 { gc_mark(es, o.c); }
            if o.d >= 0 { gc_mark(es, o.d); }
            if es.gc_weak && o.c == WEAK_RECORDS {
                es.gc_weak_lists.push(id);
            } else {
                let n = min(o.el_len as i64, o.el_cap as i64);
                let s0 = o.el_start as i64;
                if check_strs {
                    for i in n {
                        let u = es.els[s0 + i];
                        let tag = u >> 32;
                        if tag == 0xFFF80006 {
                            let r = pv_r(u);
                            if r >= 0 && r < objs_n && !es.gc_live[r] && es.objs[r].cls >= 0 {
                                es.gc_live[r] = true; es.gc_work.push(r);
                            }
                        } else if tag == 0xFFF80004 {
                            let sr = pv_r(u);
                            if sr >= str_min && sr <= str_max && es.gc_strings[sr] { es.gc_strings[sr] = false; }
                        }
                    }
                } else {
                    for i in n {
                        let u = es.els[s0 + i];
                        if (u >> 32) == 0xFFF80006 {
                            let r = pv_r(u);
                            if r >= 0 && r < objs_n && !es.gc_live[r] && es.objs[r].cls >= 0 {
                                es.gc_live[r] = true; es.gc_work.push(r);
                            }
                        }
                    }
                }
            }
        } else if cls == OC_FUNC {
            if es.w_fns.len > 0 {
                let fnid = es.w_fn_of.get(id);
                if fnid {
                    let inst = es.w_fns[fnid].inst;
                    if inst >= 0 { gc_mark(es, es.w_insts[inst].owner); }
                    else { gc_val(es, es.w_fns[fnid].host); }
                }
            }
            gc_scope(es, o.b);
            let pending = fn_pending(o.pv);
            if pending != 0 {
                gc_keep_text(es, if pending < 0 { -pending - 1 } else { pending - 1 });
            }
            let world = fn_world(o.pv);
            if world > 0 {
                gc_mark(es, es.realms[world_realm(world)].global);
                if world_off(world) > 0 { gc_mark(es, world_iso(es, world)); }
            }
            if o.proto >= 0 && !es.gc_live[o.proto] && es.objs[o.proto].cls >= 0 {
                es.gc_live[o.proto] = true; es.gc_work.push(o.proto);
            }
            if o.c >= 0 { gc_mark(es, o.c); }
            if o.d >= 0 { gc_mark(es, o.d); }
        } else {
            // Only these untagged fields hold string IDs. Other classes
            // use the same words for unrelated object or template indices.
            if cls == OC_REGEXP { gc_keep_text(es, o.a); }
            else if cls == OC_ITER {
                if o.a == ITK_STRING { gc_keep_text(es, o.b); }
                else if o.a == ITK_REGEXP { gc_keep_text(es, o.c); }
            }
            gc_mark(es, o.proto);
            if !(es.gc_weak && cls == OC_WEAKREF) { gc_pv(es, o.pv); }
            // Native records also store untagged object references, including
            // home objects, promise capabilities and proxy targets.
            if cls == OC_PROMISE {
                let promise = es.promises[o.a];
                gc_val(es, promise.value);
                var r = promise.first;
                while r >= 0 {
                    let item = es.reactions[r];
                    if item.kind == RK_AWAIT { gc_suspended(es, item.cap); }
                    else { gc_mark(es, item.cap); }
                    gc_val(es, item.handler);
                    r = item.next;
                }
            }
            else if cls == OC_GENERATOR { gc_suspended(es, o.a); }
            else if gc_reply(o) {
                es.gc_await[o.b] = 0;
                let aw = es.awaits[o.b].world;
                gc_mark(es, es.realms[world_realm(aw)].global);
                if world_off(aw) > 0 { gc_mark(es, world_iso(es, aw)); }
            }
            else if gc_callback(o) {
                // pv above contains the value/thrower or the paired callback.
                // Element indexes and already-called flags are not object IDs.
                match o.a {
                    NATIVE_RESOLVE_FN, NATIVE_REJECT_FN => { gc_mark(es, o.b); gc_mark(es, o.d); },
                    922, 924, 1152 => { gc_mark(es, o.b); },
                    926, 927, 928, 929 => { gc_mark(es, o.c); },
                    1499 => {}, // name atom and context ID, neither is an object
                    _ => {},
                }
            }
            else if cls == OC_NATIVE && (o.a == 718 || child_builtin(o)) {
                let w = pv_r(o.pv);
                if w > 0 {
                    gc_mark(es, es.realms[world_realm(w)].global);
                    if world_off(w) > 0 { gc_mark(es, world_iso(es, w)); }
                }
            }
            else if cls == OC_NODE { gc_node(es, o.a); }
            else if cls == OC_HOST { gc_mark(es, o.b); }
            else if cls == OC_ARGUMENTS && o.a > 0 && o.d != 1 && o.c >= 0 { gc_mark(es, o.c); }
            else if cls == OC_BUFFER || cls == OC_REGEXP { } // offsets, flags and program indices
            else if es.gc_weak && (cls == OC_WEAKMAP || cls == OC_WEAKSET) { gc_weak_table(es, o.a); }
            else if gc_is_collection(cls) { gc_collection(es, o.a); }
            else if gc_collection_iterator(o) { gc_collection(es, o.b); }
            else if cls == OC_ITER {
                // The cursor is an offset. Only array and regexp iterators
                // hold objects, including the receiver of a for-in enumerator.
                if o.a <= ITK_ARRAY_ENTRIES { gc_mark(es, o.b); gc_mark(es, o.d); }
                else if o.a == ITK_REGEXP { gc_mark(es, o.b); }
            }
            else if cls == OC_PROXY {
                // The DOM collection cache stores a version in d. Its array
                // is already traced through pv, leaving the target and handler.
                gc_mark(es, o.a); gc_mark(es, o.b);
            }
            else {
                gc_mark(es, o.a); gc_mark(es, o.b);
                gc_mark(es, o.c); gc_mark(es, o.d);
            }
            if es.gc_weak && cls == OC_FINALIZATION {
                es.gc_registries.push(id);
                var i: i64 = 1;
                while i < o.el_len {
                    gc_pv(es, es.els[o.el_start + i]);
                    i += 3;
                }
            } else if o.el_len > 0 {
                for i in min(o.el_len as i64, o.el_cap as i64) { gc_pv(es, es.els[o.el_start + i]); }
            }
        }
        let pf: i64 = o.first;
        if pf >= 0 {
            let pl: i64 = o.last;
            if !check_strs && pl - pf + 1 == (o.count as i64) {
                for p in pf..pl + 1 {
                    let item = es.props[p];
                    let u = item.v;
                    if (u >> 32) == 0xFFF80006 {
                        let r = pv_r(u);
                        if r >= 0 && r < objs_n && !es.gc_live[r] && es.objs[r].cls >= 0 {
                            es.gc_live[r] = true; es.gc_work.push(r);
                        }
                    } else if (item.flags & PF_ACCESSOR) != 0 {
                        let acc = pv_r(u);
                        if acc > 0 {
                            let pair = es.accessors[acc];
                            gc_mark(es, pair.getter); gc_mark(es, pair.setter);
                        }
                    }
                }
            } else {
                var p: i64 = pf;
                while p >= 0 {
                    let item = es.props[p];
                    let u = item.v;
                    let tag = u >> 32;
                    if tag == 0xFFF80006 {
                        let r = pv_r(u);
                        if r >= 0 && r < objs_n && !es.gc_live[r] && es.objs[r].cls >= 0 {
                            es.gc_live[r] = true; es.gc_work.push(r);
                        }
                    } else if check_strs && tag == 0xFFF80004 {
                        let sr = pv_r(u);
                        if sr >= str_min && sr <= str_max && es.gc_strings[sr] { es.gc_strings[sr] = false; }
                    }
                    if check_strs && item.key >= str_min && item.key <= str_max && es.gc_strings[item.key] {
                        es.gc_strings[item.key] = false;
                    }
                    if (item.flags & PF_ACCESSOR) != 0 {
                        let acc = pv_r(u);
                        if acc > 0 {
                            let pair = es.accessors[acc];
                            gc_mark(es, pair.getter); gc_mark(es, pair.setter);
                        }
                    }
                    p = item.next;
                }
            }
        }
    }
}
// Parents precede children, so each parent already has a new index when
// its child moves. Only live closures and suspended frames need rewriting.
fn gc_scopes(es: Es&) {
    // Keep pre-fork environment slots pinned in place so GC never shifts
    // shared read-only prelude pages or rewrites pre-fork closure env links.
    let base_e = min(es.gc_base_envs, es.envs.len);
    for i in base_e { es.gc_env[i] = i; }
    var n: i64 = base_e;
    var at: i64 = min(es.gc_base_env_vals, es.env_vals.len);
    var ngk: i64 = 0;
    if es.gc_pinned && base_e > 0 {
        // An older environment can have ended since, and its place be taken by one of another size.
        at = (es.envs[base_e - 1].start as i64) + (es.envs[base_e - 1].len as i64);
        // Keep the global names of the environments that stay.
        for i in base_e { if es.envs[i].parent <= -2 { ngk = max(ngk, -1 - (es.envs[i].parent as i64)); } }
    }
    for i in base_e..es.envs.len {
        let old = es.envs[i];
        let gk = env_gkey(es, old);
        if es.gc_env[i] < 0 {
            if gk >= 0 { es.global_lex.remove(gk); es.global_const.remove(gk); }
            continue;
        }
        var e = old;
        es.gc_env[i] = n;
        if e.parent >= 0 { e.parent = es.gc_env[e.parent] as i32; }
        else if gk >= 0 {
            if ngk != (-2 - e.parent) { es.env_gkeys[ngk] = gk; }
            e.parent = (-2 - ngk) as i32;
            ngk += 1;
        }
        if e.start != at {
            for j in e.len { es.env_vals[at+j] = es.env_vals[e.start+j]; }
            if gk >= 0 { es.global_lex.update(gk, at) { it = at; }; }
            e.start = at as i32;
        }
        if n != i || old.start != e.start || old.parent != e.parent { es.envs[n] = e; }
        at += e.len;
        n += 1;
    }
    es.envs.resize(n);
    es.env_gkeys.resize(ngk);
    es.env_vals.resize(at);
    let func_start = min(es.gc_base_objs, es.objs.len);
    for i in func_start..es.objs.len {
        let o = es.objs[i];
        if es.gc_live[i] && o.cls == OC_FUNC && o.b >= base_e && es.gc_env[o.b] != o.b {
            es.objs[i].b = es.gc_env[o.b];
        }
    }
    for r_idx in es.realms.len {
        let r = es.realms[r_idx];
        if !r.marked || r.seed_dir < 0 { continue; }
        let ebase: i64 = (r.seed_dir as i64) + es.seed_obj_dir_len;
        for i in es.seed_env_dir_len {
            let ch: i64 = es.seed_dirs[ebase + i];
            if ch < 0 { continue; }
            for k in SEED_CHUNK {
                let id: i64 = es.seed_chunks[ch + k];
                if id >= 0 && es.gc_env[id] != id {
                    es.seed_chunks[ch + k] = es.gc_env[id] as i32;
                }
            }
        }
    }
    for i in es.fp {
        let f = es.frames[i];
        if f.env >= 0 { es.frames[i].env = es.gc_env[f.env]; }
        if f.entry_env >= 0 { es.frames[i].entry_env = es.gc_env[f.entry_env]; }
    }
    for i in es.hp {
        let env = es.handlers[i].env;
        if env >= 0 { es.handlers[i].env = es.gc_env[env]; }
    }
    for i in es.susp.len {
        let s = es.susp[i];
        if s.state == GEN_DONE { continue; }
        if s.frame.env >= 0 { es.susp[i].frame.env = es.gc_env[s.frame.env]; }
        if s.frame.entry_env >= 0 { es.susp[i].frame.entry_env = es.gc_env[s.frame.entry_env]; }
        for j in s.h_len {
            let at_h = s.h_start + j;
            let env = es.saved_handlers[at_h].env;
            if env >= 0 { es.saved_handlers[at_h].env = es.gc_env[env]; }
        }
    }
}
// A frame can be suspended more than once, with other suspensions in
// between. Visit the surviving stacks in storage order so each copy moves
// down, never across an unvisited range. Handlers were saved in that order too.
fn gc_suspensions(es: Es&) {
    if es.susp.len > 0 {
        es.gc_index.clear();
        es.gc_index.resize(es.saved_stack.len, -1);
        var kept: i64 = 0;
        for i in es.susp.len {
            if es.gc_susp[i] < 0 { continue; }
            es.gc_susp[i] = kept;
            es.susp[kept] = es.susp[i];
            let s = es.susp[kept];
            if s.state != GEN_DONE {
                es.susp[kept].frame.gen = kept;
                if s.stack_len > 0 { es.gc_index[s.stack_start] = kept; }
            }
            kept += 1;
        }
        es.susp.resize(kept);
        var sp: i64 = 0;
        var hp: i64 = 0;
        for i in es.gc_index {
            if i < 0 { continue; }
            let s = es.susp[i];
            for j in s.stack_len { es.saved_stack[sp+j] = es.saved_stack[s.stack_start+j]; }
            for j in s.h_len { es.saved_handlers[hp+j] = es.saved_handlers[s.h_start+j]; }
            es.susp[i].stack_start = sp;
            es.susp[i].h_start = hp;
            sp += s.stack_len;
            hp += s.h_len;
        }
        es.saved_stack.resize(sp);
        es.saved_handlers.resize(hp);
        for i in es.reactions.len {
            if es.reactions[i].kind == RK_AWAIT { es.reactions[i].cap = es.gc_susp[es.reactions[i].cap]; }
        }
        for i in es.jobs.len {
            if es.jobs[i].kind == JOB_AWAIT { es.jobs[i].d = es.gc_susp[es.jobs[i].d]; }
        }
    }
    // Fulfillment and rejection callbacks share one CDP request.
    var n: i64 = 0;
    for i in es.awaits.len {
        if es.gc_await[i] < 0 {
            // Neither reaction survived. Report an unresolved request
            // once, without rooting the promise or its closures.
            if es.awaits[i].id >= 0 { es.collected_awaits.push(es.awaits[i].id); }
            continue;
        }
        es.gc_await[i] = n;
        es.awaits[n] = es.awaits[i];
        n += 1;
    }
    es.awaits.resize(n);
}
// Keep object identities stable. Compact property slots in allocation order
// so cached_field's contiguous-range invariant still holds after collection.
fn gc_sweep(es: Es&) {
    // Keep pre-fork property slots pinned in place so prelude objects,
    // props, and base_pmap stay Shared_Clean across GC cycles.
    let base_p = min(es.gc_base_props, es.props.len);
    let post_p = es.props.len - base_p;
    es.gc_index.resize(0);
    es.gc_index.resize(post_p, -1);
    es.gc_free = -1;
    es.gc_spare = es.gc_text_free.len * 30;
    // A discarded suffix needs no free list entries or tombstone writes.
    // Drop its side table entries before shrinking the object store.
    let min_end = max(es.gc_floor, es.gc_base_objs);
    var end = es.objs.len;
    while end > min_end && !es.gc_live[end - 1] { end -= 1; }
    for i in es.objs.len {
        if !es.gc_live[i] {
            let cls = es.objs[i].cls;
            // Replaying the first frame's snapshot replaces its document
            // wrapper. The discarded wrapper must not unbind the live one.
            if cls == OC_NODE {
                let node = es.objs[i].a;
                if es.nodes[node].wrap == i { es.nodes[node].wrap = -1; }
            } else if cls == OC_PROMISE {
                let rec = es.objs[i].a;
                release_reactions(es, rec);
                es.promises[rec] = PromiseRec { first: es.free_promise };
                es.free_promise = rec;
            }
            if es.objs[i].indexed {
                var p: i64 = es.objs[i].first;
                while p >= 0 {
                    pmap_remove(es, pkey(i, es.props[p].key));
                    p = es.props[p].next;
                }
            }
            if i >= end { continue; }
            // Never place pre-fork object slots on gc_free so runtime
            // allocations stay in private post-fork pages without COW.
            if i < es.gc_base_objs {
                if cls != -1 { es.objs[i] = Obj { cls: -1, a: -1 }; }
                continue;
            }
            if cls != -1 || es.objs[i].a != es.gc_free {
                es.objs[i] = Obj { cls: -1, a: es.gc_free };
            }
            es.gc_free = i;
            es.gc_spare += 85;
            continue;
        }
        let cls = es.objs[i].cls;
        if cls > OC_FUNC {
            if cls == OC_WEAKREF {
                let value = es.objs[i].pv;
                if pv_k(value) == VK_OBJ && !es.gc_live[pv_r(value)] { es.objs[i].pv = PV_UNDEF; }
            } else if cls == OC_GENERATOR {
                es.objs[i].a = es.gc_susp[es.objs[i].a];
            } else if cls == OC_NATIVE && (es.objs[i].a == 1497 || es.objs[i].a == 1498) {
                es.objs[i].b = es.gc_await[es.objs[i].b];
            }
        }
        // Properties append monotonically, so o.last < base_p guarantees
        // every property on this object is pinned in 0..base_p.
        if (es.objs[i].last as i64) >= base_p {
            let pf: i64 = es.objs[i].first;
            let pl: i64 = es.objs[i].last;
            if pf >= 0 && pl - pf + 1 == (es.objs[i].count as i64) {
                let p0 = if pf >= base_p { pf } else { base_p };
                for p in p0..pl + 1 { es.gc_index[p - base_p] = 0; }
            } else {
                var p: i64 = pf;
                while p >= 0 {
                    if p >= base_p { es.gc_index[p - base_p] = 0; }
                    p = es.props[p].next;
                }
            }
        }
    }
    es.objs.resize(end);
    var n: i64 = base_p;
    var first = es.props.len;
    for i in base_p..es.props.len {
        if es.gc_index[i - base_p] < 0 { continue; }
        es.gc_index[i - base_p] = n;
        if i != n {
            if n < first { first = n; }
            es.props[n] = es.props[i];
        }
        n += 1;
    }
    es.props.resize(n);
    es.field_ic.clear();
    es.cond_plans.clear();
    es.global_ic.clear();
    es.dom_map_size_ver = -1;
    es.dom_doc_ver = -1;
    es.dom_doc_prop = -1;
    es.proto_ver += 1;
    es.proto_bits.clear();
    if first < n {
        // Dead objects have lost their entries. When much of the table has
        // moved, translate the remaining slots in order rather than hashing
        // and probing every key again. Frozen entries stay read-only.
        let scan = es.pmap_count > 0 && es.pmap_slots.len <= 4 * (n - first);
        if scan {
            for j in es.pmap_slots.len {
                let p: i64 = es.pmap_slots[j].prop;
                if p >= first { es.pmap_slots[j].prop = es.gc_index[p - base_p] as i32; }
            }
        }
        for i in es.objs.len {
            if !es.gc_live[i] { continue; }
            let o = es.objs[i];
            if (o.last as i64) < first { continue; }
            let last = es.gc_index[(o.last as i64) - base_p];
            // Properties append monotonically. If the last slot stayed put,
            // none of this object's links moved.
            if (o.last as i64) == last { continue; }
            let nf = if (o.first as i64) >= base_p { es.gc_index[(o.first as i64) - base_p] } else { o.first as i64 };
            es.objs[i].first = nf as i32;
            es.objs[i].last = last as i32;
            let was_base = o.shape == -2;
            if was_base { es.objs[i].shape = -1; es.objs[i].indexed = true; }
            var old: i64 = o.first;
            while old >= 0 {
                let p = if old >= base_p { es.gc_index[old - base_p] } else { old };
                let item = es.props[p];
                let nxt: i64 = item.next;
                if nxt >= base_p {
                    let nn = es.gc_index[nxt - base_p];
                    if nn != nxt { es.props[p].next = nn as i32; }
                }
                if was_base || (!scan && o.indexed && p != old) { pmap_insert(es, pkey(i, item.key), p); }
                old = nxt;
            }
        }
    }
    // Remap live accessor pairs before the next collection reuses
    // getter and setter object slots. Index zero denotes a data property.
    let base_a = min(max(1, es.gc_base_accessors), es.accessors.len);
    if es.accessors.len > base_a {
        es.gc_index.clear();
        es.gc_index.resize(es.accessors.len, -1);
        for i in 1..base_a { es.gc_index[i] = i; }
        for p in es.props {
            let a = prop_access(p);
            if a >= base_a { es.gc_index[a] = 0; }
        }
        var keep: i64 = base_a;
        var acc_moved = false;
        for i in base_a..es.accessors.len {
            if es.gc_index[i] < 0 { continue; }
            es.gc_index[i] = keep;
            if keep != i { es.accessors[keep] = es.accessors[i]; acc_moved = true; }
            keep += 1;
        }
        es.accessors.resize(keep);
        if acc_moved {
            for i in es.props.len {
                let a = prop_access(es.props[i]);
                if a >= base_a && es.gc_index[a] != a {
                    es.props[i].v = pv_tag(VK_UNDEF, es.gc_index[a] as i32);
                }
            }
        }
    }
    // Array storage can include abandoned blocks after growth. Copy only
    // occupied post-fork ranges in ascending order, always toward lower addresses.
    var base_el = min(es.gc_base_els, es.els.len);
    if es.gc_pinned {
        // An older array at the end of the store can have grown in place.
        let pin = base_el;
        for i in es.objs.len {
            let o = es.objs[i];
            if es.gc_live[i] && o.el_cap > 0 && (o.el_start as i64) < pin { base_el = max(base_el, (o.el_start as i64) + (o.el_cap as i64)); }
        }
    }
    if es.els.len > base_el {
        let post_el = es.els.len - base_el;
        es.gc_index.resize(0);
        es.gc_index.resize(post_el, -1);
        for i in es.objs.len {
            if !es.gc_live[i] { continue; }
            let o = es.objs[i];
            if o.el_cap > 0 && (o.el_start as i64) >= base_el { es.gc_index[(o.el_start as i64) - base_el] = i; }
        }
        n = base_el;
        for start in base_el..es.els.len {
            let id = es.gc_index[start - base_el];
            if id < 0 { continue; }
            let len = min(es.objs[id].el_len as i64, es.objs[id].el_cap as i64);
            // A running script may be filling a large array, or many small
            // ones in turn. Without their spare room the next elements would
            // double them again, and that alone can be enough for the next
            // collection.
            let cap: i64 = es.objs[id].el_cap;
            let keep = if es.gc_pinned && (es.gc_roomy || len >= 512) && cap <= len * 2 { cap } else { len };
            if n != start {
                es.objs[id].el_start = n as u32;
                for i in len { es.els[n + i] = es.els[start + i]; }
                for i in len..keep { es.els[n + i] = PV_HOLE; }
            }
            if cap != keep { es.objs[id].el_cap = keep as u32; }
            n += keep;
        }
        es.els.resize(n);
    }
}
// Buffers and Wasm memories share a byte arena. Collection requires that
// neither VM holds a borrowed address. Compact in 256-byte blocks so
// overlapping views only need one move and metadata costs 1/32 of the arena.
fn gc_byte_range(es: Es&, start: i64, size: i64) {
    if size <= 0 { return; }
    for i in (start / 256)..((start + size + 255) / 256) { es.gc_index[i] = 1; }
}
fn gc_bytes(es: Es&) {
    // Remove reverse entries before the collector reuses wrapper IDs.
    for i in es.w_fns.len {
        let f = es.w_fns[i];
        if f.host.k == VK_OBJ && !es.gc_live[f.host.r] { es.w_fns[i].host = v_undef(); }
        if f.js >= 0 && !es.gc_live[f.js] {
            es.w_fn_of.remove(f.js);
            es.w_fns[i].js = -1;
        }
    }
    for i in es.w_insts.len {
        let owner = es.w_insts[i].owner;
        if owner >= 0 && !es.gc_live[owner] { es.w_insts[i].owner = -1; }
    }
    var views: i64 = 0;
    for i in es.w_shared_views.len {
        let v = es.w_shared_views[i];
        if es.gc_live[v.buffer] {
            es.w_shared_views[views] = v;
            views += 1;
        }
    }
    es.w_shared_views.resize(views);
    if es.bytes.len == 0 && es.w_mems.len == 0 { return; }
    if !es.gc_finish && es.w_mems.len == 0 && es.bytes.len < es.gc_byte_next && es.bytes.len < 1048576 { return; }
    es.gc_index.clear();
    es.gc_index.resize((es.bytes.len + 255) / 256, 0);
    for i in es.w_mems.len {
        let m = es.w_mems[i];
        // An exported memory is reachable via the instance's exports,
        // or independently via a retained Memory or its current buffer.
        let owner = if m.owner >= 0 { m.owner } else { m.instance };
        if owner >= 0 && !es.gc_live[owner] && !m.pinned {
            es.w_mems[i] = WMem {};
        } else { gc_byte_range(es, m.start, m.cap); }
    }
    gc_byte_range(es, 0, min(es.gc_pin.bytes, es.bytes.len));
    for i in es.objs.len {
        if es.gc_live[i] && es.objs[i].cls == OC_BUFFER {
            let o = es.objs[i];
            gc_byte_range(es, o.a, buffer_capacity(o));
        }
    }
    var n: i64 = 0;
    for i in es.gc_index.len {
        if es.gc_index[i] == 0 { continue; }
        let start = i * 256;
        let size = min(256, es.bytes.len - start);
        es.gc_index[i] = n;
        if n != start { for j in size { es.bytes[n + j] = es.bytes[start + j]; } }
        n += size;
    }
    if n == es.bytes.len { return; }
    for i in es.w_mems.len {
        let m = es.w_mems[i];
        es.w_mems[i].start = if m.cap > 0 { es.gc_index[m.start / 256] + m.start % 256 } else { n };
    }
    for i in es.objs.len {
        if es.gc_live[i] && es.objs[i].cls == OC_BUFFER {
            let o = es.objs[i];
            let na = if buffer_capacity(o) > 0 { es.gc_index[o.a / 256] + o.a % 256 } else { n };
            if na != o.a { es.objs[i].a = na; }
        }
    }
    es.bytes.resize(n);
}

// Canvas snapshots can outlive their source. A JS owner follows the pixels
// through transfers. Decoded images use their JS descriptor as the owner.
fn gc_images(es: Es&) {
    for i in es.gl_owners.len {
        let o = es.gl_owners[i];
        if o >= 0 && !es.gc_live[o] {
            es.gl_release.push(i);
            es.gl_owners[i] = -1;
        }
    }
    var n: i64 = 0;
    // Visit allocations in increasing pixel offset. Recycled descriptor
    // IDs may point past older still-live images, so ID order is unsafe.
    var live: i64 = 0;
    for j in es.img_order.len {
        let i = es.img_order[j];
        let m = es.imgs[i];
        if m.owner >= 0 && !es.gc_live[m.owner] {
            es.imgs[i] = Img { w: 0, h: 0, at: 0, room: 0 };
            es.img_free.push(i);
            continue;
        }
        es.img_order[live] = i;
        live += 1;
        if m.at < es.gc_pin.pixels { n = m.at; }
        if n != m.at {
            es.ipix[n..n+m.room].copy_from(es.ipix[m.at..m.at+m.room]);
            es.imgs[i].at = n;
        }
        n += m.room;
    }
    es.img_order.resize(live);
    es.ipix.resize(n);
}
// Most commands generate only transient code. Trim that suffix without
// moving any live data. Pack older gaps only when enough scripts build up.
fn gc_scripts(es: Es&) {
    if es.scripts.len == 0 { return; }
    var limit = es.quiet_tmpls;
    let func_start = min(es.gc_base_objs, es.objs.len);
    for i in func_start..es.objs.len {
        if es.gc_live[i] && es.objs[i].cls == OC_FUNC { limit = max(limit, es.objs[i].a + 1); }
    }
    for i in es.susp.len {
        if es.susp[i].state != GEN_DONE { limit = max(limit, es.susp[i].frame.tmpl + 1); }
    }
    var n = es.scripts.len;
    while n > 0 && es.scripts[n - 1].tmpl >= limit { n -= 1; }
    if n == es.scripts.len { return; }
    let cut = es.scripts[n];
    // A later script may occupy the same program counters. Its tagged
    // literals must get new arrays, even if a previous array survives.
    var keep: i64 = 0;
    for i in es.gc_templates.len {
        let site = es.gc_templates[i];
        if site.pc >= cut.code { es.host_obj_cache.remove(site.pc + 7000000000000); }
        else { es.gc_templates[keep] = site; keep += 1; }
    }
    es.gc_templates.resize(keep);
    truncate_scripts(es, n, cut);
    jit_on_script_cut(cut.tmpl);
}
// Do not recycle IDs referenced by the previous layout or animation state.
// Free slots have kind zero and use next as a free list link.
fn gc_dom(es: Es&) {
    // Scroll anchors are weak. Drop references before reusing a DOM slot.
    var live = 0;
    for i in es.anchors.len {
        var a = es.anchors[i];
        if !es.gc_nodes[a.doc] || !es.gc_nodes[a.owner] { continue; }
        if a.node >= 0 && !es.gc_nodes[a.node] { a.node = -1; }
        es.anchors[live] = a;
        live += 1;
    }
    es.anchors.resize(live);
    live = 0;
    for i in es.snaps.len {
        var s = es.snaps[i];
        if !es.gc_nodes[s.doc] || !es.gc_nodes[s.owner] { continue; }
        if s.x.node >= 0 && !es.gc_nodes[s.x.node] { s.x.node = -1; }
        if s.y.node >= 0 && !es.gc_nodes[s.y.node] { s.y.node = -1; }
        if s.told_x.node >= 0 && !es.gc_nodes[s.told_x.node] { s.told_x.node = -1; }
        if s.told_y.node >= 0 && !es.gc_nodes[s.told_y.node] { s.told_y.node = -1; }
        es.snaps[live] = s;
        live += 1;
    }
    es.snaps.resize(live);
    live = 0;
    for i in es.snap_ties.len {
        let t = es.snap_ties[i];
        if !es.gc_nodes[t.node] || !es.gc_nodes[t.owner] { continue; }
        es.snap_ties[live] = t;
        live += 1;
    }
    es.snap_ties.resize(live);
    live = 0;
    for i in es.starts.len {
        let t = es.starts[i];
        if !es.gc_nodes[t.doc] || !es.gc_nodes[t.owner] || !es.gc_nodes[t.node] { continue; }
        es.starts[live] = t;
        live += 1;
    }
    es.starts.resize(live);
    es.snap_ver = -1;
    // A detached fragment target is weak. Never transfer its :target
    // state to an unrelated element reusing the same node slot.
    for r in es.realms.len {
        let target = es.targets.get(r);
        if target {
            let n = -2 - target;
            if n >= 0 && !es.gc_nodes[n] { es.targets.remove(r); }
        }
    }
    // Class spans are a lookup cache. The attribute holds the source.
    let classes = es.cls_pool.len > max(2048, es.nodes.len * 4);
    if classes { es.cls_pool.clear(); }
    if es.gcov.len > 4194304 || es.gimgs.len > 8192 {
        es.gcache.clear();
        es.gimgs.clear();
        es.gcov.clear();
    }
    for i in es.nodes.len {
        if classes { es.nodes[i].csrc = -1; }
        if es.gc_nodes[i] { continue; }
        if es.svg_motion.count > 0 { es.svg_motion.remove(i); }
        let d = es.nodes[i];
        if d.kind != NK_ELEMENT && d.kind != NK_TEXT && d.kind != NK_DOCUMENT && d.kind != NK_DOCTYPE { continue; }
        if d.style >= 0 || d.box >= 0 || nd_shadow(es, i) >= 0 || nd_content(es, i) >= 0 { continue; }
        // Evict lingering animation/transition state on unreachable detached nodes.
        if d.parent < 0 {
            let slot = es.css_slot.get(i);
            if slot { es.css_held[slot] = false; es.css_slot.remove(i); }
            es.anim_slot.remove(i);
            es.anim_watch.remove(i);
            es.css_over.remove(i);
            if es.motion_base.count > 0 { es.motion_base.remove(i); }
            if es.pseudo_motion && d.kind == NK_ELEMENT {
                for part in 1..MOTION_PARTS {
                    let key = motion_key(i, part);
                    let pslot = es.css_slot.get(key);
                    if pslot { es.css_held[pslot] = false; es.css_slot.remove(key); }
                    es.anim_slot.remove(key);
                    es.css_over.remove(key);
                }
            }
        } else {
            if es.css_slot.contains(i) || es.anim_slot.contains(i) || es.anim_watch.contains(i) || es.css_over.contains(i) { continue; }
            if es.pseudo_motion && d.kind == NK_ELEMENT {
                var held = false;
                for part in 1..MOTION_PARTS {
                    let key = motion_key(i, part);
                    if es.css_slot.contains(key) || es.anim_slot.contains(key) || es.css_over.contains(key) { held = true; break; }
                }
                if held { continue; }
            }
        }
        var a: i64 = d.attr;
        while a >= 0 {
            let next: i64 = es.attrs[a].next;
            es.attrs[a] = DAttr { name: -1, val: -1, next: es.free_attr as i32 };
            es.free_attr = a;
            a = next;
        }
        es.node_img.remove(i); if es.hp_fmt_tags.count > 0 { es.hp_fmt_tags.remove(i); } es.node_svg.remove(i); es.node_svg_frag.remove(i); es.svg_pan.remove(i); if es.sheet_base.contains(i) { clear_sheet_sources(es, i); }
        es.img_size.remove(i); es.tops_shown.remove(i);
        if es.vt_shot_at.count > 0 {
            let shot = dict_or(es.vt_shot_at, i, -1);
            if shot >= 0 { vt_forget(es, shot); }
        }
        if es.vt_caps.count > 0 { es.vt_caps.remove(i); }
        if es.vt_types.count > 0 { es.vt_types.remove(i); }
        if es.vt_sized.count > 0 { es.vt_sized.remove(i); }
        if es.cq_tried.count > 0 { es.cq_tried.remove(i); }
        if es.try_last.count > 0 {
            for part in 0..MOTION_PARTS { es.try_last.remove(motion_key(i, part)); }
        }
        if d.ext >= 0 { nd_ext_free(es, d.ext); }
        if es.parser_form_pairs.len > 0 && d.kind == NK_ELEMENT {
            parsed_form_remove(es, i);
            // Do not keep a raw index that can later denote a different form.
            var f: i64 = 0;
            while f < es.parser_form_pairs.len {
                if es.parser_form_pairs[f].owner == i { parsed_form_remove_at(es, f); }
                else { f += 1; }
            }
        }
        es.nodes[i] = DNode { kind: 0, next: es.free_node as i32 };
        es.free_node = i;
        if d.sdirty != 0 { es.sd_full = true; }
    }
}
// Inline declarations and permanent stylesheet rules share the same
// arena. Trace ranges from rules and current attributes, including those
// on detached nodes. Computed styles own copies, never arena offsets.
fn gc_declarations(es: Es&) {
    if es.inline_count < es.inline_next && es.inline_units < 65536 { return; }
    es.inline_units = 0;
    es.gc_index.clear();
    es.gc_index.resize(es.decls.len + 1, -1);
    for r in es.rules {
        if r.d0 >= 0 { for j in r.dn { es.gc_index[r.d0 + j] = 0; } }
    }
    for b in es.lazy_decls {
        if b.d0 >= 0 { for j in b.dn { es.gc_index[b.d0 + j] = 0; } }
    }
    var live: i64[>..] = [];
    for a in es.attrs {
        let text = if a.resolved >= 0 { a.resolved } else { a.val };
        for mode in (if es.have_quirks_css { 2 } else { 1 }) {
            let key = text | (mode << 31);
            let hit = es.inline_by_str.get(key);
            if hit {
                live.push(key); live.push(hit);
                for j in (hit & 65535) { es.gc_index[(hit >> 16) + j] = 0; }
                // get borrows the dictionary slot until the last use of hit.
                es.inline_by_str.remove(key);
            }
        }
    }
    var n: i64 = 0;
    for i in es.decls.len {
        let keep = es.gc_index[i] == 0;
        es.gc_index[i] = n;
        if keep {
            if n != i { es.decls[n] = es.decls[i]; }
            n += 1;
        }
    }
    es.gc_index[es.decls.len] = n;
    es.decls.resize(n);
    for i in es.rules.len { if es.rules[i].d0 >= 0 { es.rules[i].d0 = es.gc_index[es.rules[i].d0] as i32; } }
    for i in es.lazy_decls.len { if es.lazy_decls[i].d0 >= 0 { es.lazy_decls[i].d0 = es.gc_index[es.lazy_decls[i].d0] as i32; } }
    es.shared_styles.clear();
    es.shared_at.clear();
    es.shared_rules.clear();
    es.sh_cache_gen += 1;
    es.inline_by_str.clear();
    es.inline_count = live.len / 2;
    for i in es.inline_count {
        let span = live[2*i+1];
        es.inline_by_str.insert(live[2*i], (es.gc_index[span >> 16] << 16) | (span & 65535));
    }
    es.inline_next = es.inline_count + max(256, es.inline_count / 2);
}
// Revisit a group of departed frames once the last one has left.
// With another frame still on screen, bound the accumulated allowance.
fn gc_frames_due(es: const Es&) -> bool {
    if es.gc_retired < 16384 { return false; }
    if es.gc_retired >= RETIRED_FRAME_LIMIT { return true; }
    for i in 1..es.realms.len {
        if es.realms[i].embedded && !es.realms[i].gone { return false; }
    }
    return true;
}
fn gc_idle(es: Es&) {
    let used = gc_slots(es);
    let text_limit = if es.gc_host { 33554432 } else { 4194304 };
    let within = !es.gc_finish && es.inline_next > 0 && !gc_frames_due(es) && text_pending(es) < text_limit && (es.gc_host || es.units.len < es.gc_units_at + 4194304) &&
        es.bytes.len < es.gc_byte_next &&
        es.ipix.len < es.gc_pixel_next && es.scripts.len < es.gc_script_next && es.nodes.len < es.gc_node_next;
    if within && (used < es.gc_next || es.gc_bytes_min > 0 && gc_slot_bytes(es) < es.gc_bytes_min) { return; }
    // The initial DOM is usually live. Allow one further burst before
    // compacting it, regardless of how far the first load overshot the
    // budget. The long-lived host and large text bursts collect promptly.
    if !es.gc_started && !es.gc_host && within {
        es.gc_started = true;
        es.gc_next = used + max(65536, used / 2);
        return;
    }
    let _collected = gc_collect(es);
}
fn gc_scratch(es: Es&) {
    es.gc_index.clear(); es.gc_live.clear(); es.gc_env.clear(); es.gc_tables.clear();
    es.gc_strings.clear(); es.gc_str_min = 1; es.gc_str_max = 0;
    es.gc_susp.clear(); es.gc_await.clear(); es.gc_drop.clear();
    es.gc_nodes.clear();
}
fn gc_weight(es: const Es&) -> i64 {
    return gc_slot_bytes(es) + strs_len(es) * 30 +
        es.units.len * 2 + es.bytes.len + es.ipix.len;
}
fn gc_collect(es: Es&) -> bool {
    let before = gc_weight(es);
    if !gc_reclaim(es) { return false; }
    // Keep scratch resident for small allocations. Give whole pages back
    // after a large document, script, frame group or host burst has gone away.
    let trim_at = 4194304;
    if es.gc_finish || before - gc_weight(es) >= trim_at {
        es.gc_finish = false;
        gc_scratch(es);
        let _trimmed = trim_memory();
    }
    es.gc_started = true;
    gc_budget(es);
    es.collections += 1;
    return true;
}
// The command owns the only live interpreter activation. Leave compiled
// code and text in place. Buffers and images must release dead owner IDs
// before any object slot can be reused.
fn gc_paused(es: Es&, request: Val) {
    jit_flush_spares(es);
    gc_trace(es, request);
    gc_suspensions(es);
    gc_compact_maps(es);
    gc_bytes(es);
    gc_images(es);
    gc_scopes(es);
    gc_sweep(es);
    gc_dom(es);
    jit_on_gc();
    // Reuse storage while the script runs, then trim the whole batch
    // once the stack and command parameters are no longer roots.
    es.gc_retired = 0;
    es.gc_finish = true;
    es.collections += 1;
}
// Free memory in the middle of a script. What the script holds is on the
// interpreter's stack, but the native code that called it may hold anything
// under a bare number, and expects older data to stay in place. All of that is
// from before the script began to run (`since`). So count everything older as
// used, move none of it, and collect only what is newer.
const TASK_SLACK: i64 = 33554432;
// How much a script can allocate before the next collection inside it. Less when
// the page nears the end of its memory: nested scripts each take their share.
fn task_slack(used: i64) -> i64 {
    return max(min(max(TASK_SLACK, used / 2), (TASK_SLACK * 24 - used) / 4), TASK_SLACK / 4);
}
fn task_limit(es: const Es&) -> i64 {
    let used = gc_weight(es);
    return used + task_slack(used);
}
// Answers the weight at which to come again.
fn gc_task(es: Es&, since: HeapMark) -> i64 {
    es.heap_peak = max(es.heap_peak, gc_weight(es));
    jit_flush_spares(es);
    let base = HeapMark { props: es.gc_base_props, accessors: es.gc_base_accessors, els: es.gc_base_els, envs: es.gc_base_envs,
        env_vals: es.gc_base_env_vals, maptabs: es.gc_base_maptabs, mapents: es.gc_base_mapents };
    es.gc_pinned = true;
    es.gc_roomy = gc_weight(es) < TASK_SLACK * 12;
    es.gc_pin = since;
    es.gc_base_props = max(base.props, since.props);
    es.gc_base_accessors = max(base.accessors, since.accessors);
    es.gc_base_els = max(base.els, since.els);
    es.gc_base_envs = max(base.envs, since.envs);
    es.gc_base_env_vals = max(base.env_vals, since.env_vals);
    es.gc_base_maptabs = max(base.maptabs, since.maptabs);
    es.gc_base_mapents = max(base.mapents, since.mapents);
    gc_trace(es, v_undef());
    if es.fp > 0 || es.depth > 0 {
        for i in es.gc_susp.len { es.gc_susp[i] = i; }
        for i in es.gc_await.len { es.gc_await[i] = i; }
    } else { gc_suspensions(es); }
    for i in min(since.maptabs, es.gc_tables.len) { if es.gc_tables[i] < 0 { es.gc_tables[i] = 0; } }
    gc_compact_maps(es);
    gc_text(es);
    gc_bytes(es);
    gc_images(es);
    gc_scopes(es);
    gc_sweep(es);
    gc_dom(es);
    jit_on_gc();
    es.gc_pinned = false;
    es.gc_pin = HeapMark {};
    es.gc_base_props = base.props;
    es.gc_base_accessors = base.accessors;
    es.gc_base_els = base.els;
    es.gc_base_envs = base.envs;
    es.gc_base_env_vals = base.env_vals;
    es.gc_base_maptabs = base.maptabs;
    es.gc_base_mapents = base.mapents;
    es.gc_finish = true;
    es.collections += 1;
    // New objects and strings use free places first, so these are room as well.
    let used = gc_weight(es);
    return used + max(TASK_SLACK / 4, task_slack(used - es.gc_spare) - es.gc_spare);
}
fn gc_reclaim(es: Es&) -> bool {
    if es.fp != 0 || es.depth != 0 || es.sp != 0 || es.in_jobs || es.w_fp != 0 || es.w_sp != 0 { return false; }
    jit_flush_spares(es);
    // At a command boundary there is no unwinding call. Caught values
    // are already in their actual owners (bindings, promises, handles).
    es.exc = v_undef();
    let text_limit = if es.gc_host { 33554432 } else { 4194304 };
    let do_text = es.gc_finish || text_pending(es) >= text_limit / 2 ||
        (!es.gc_host && es.units.len >= es.gc_units_at + 1048576);
    gc_trace(es, v_undef(), do_text);
    gc_suspensions(es);
    gc_scripts(es);
    if !es.gc_host && es.gc_floor > 0 && es.scripts.len >= es.gc_pack_at {
        gc_pack_scripts(es);
        es.gc_pack_at = es.scripts.len + 128;
    }
    gc_compact_maps(es);
    gc_declarations(es);
    if do_text { gc_text(es); }
    gc_bytes(es);
    gc_images(es);
    gc_scopes(es);
    gc_sweep(es);
    gc_dom(es);
    jit_on_gc();
    return true;
}
