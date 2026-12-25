// Reclaim whole compilation units between commands. This is never called
// by the collector that can interrupt a running bytecode stack.
import es_compile;

struct ScriptSlide { tmpl: i64, code: i64 }

// Remove the old keys before installing any new ones. A moved site can land
// on another site's old PC, and sites are in execution order.
fn gc_move_sites(es: Es&, slides: const ScriptSlide[:]) {
    let base = es.scripts[0].code;
    for site in es.gc_templates {
        if site.pc >= base { es.host_obj_cache.remove(site.pc + 7000000000000); }
    }
    var n: i64 = 0;
    for i in es.gc_templates.len {
        var site = es.gc_templates[i];
        if site.pc >= base {
            var lo: i64 = 0;
            var hi = es.scripts.len;
            while lo + 1 < hi {
                let mid = (lo + hi) / 2;
                if es.scripts[mid].code <= site.pc { lo = mid; } else { hi = mid; }
            }
            if slides[lo].code < 0 { continue; }
            site.pc -= slides[lo].code;
            es.host_obj_cache.insert(site.pc + 7000000000000, site.obj);
        }
        es.gc_templates[n] = site;
        n += 1;
    }
    es.gc_templates.resize(n);
}

// The old and new streams can overlap. Read wide operands in emission
// order, independent of the block index being rebuilt. Relocated indices
// only decrease, so neither output stream can overtake its input.
fn gc_move_code(es: Es&, src: ScriptMark, end: ScriptMark, dst: ScriptMark&) {
    let dt = src.tmpl - dst.tmpl;
    let dc = src.constants - dst.constants;
    let dr = src.reductions - dst.reductions;
    var ref = src.refs;
    var wide = src.wide;
    for pc in src.code..end.code {
        var word = es.code[pc] as i64;
        if word >= CODE_WIDE { word = es.wide_code[wide]; wide += 1; }
        if ref < end.refs && es.script_refs[ref] == pc {
            let op = es.code[pc - 1] as i64;
            if op == OP_CONST { word -= dc; }
            else if op == OP_REDUCE || op == OP_REDUCE_RESULT { word -= dr; }
            else { word -= dt; } // OP_CLOSURE and OP_CLASS
            es.script_refs[dst.refs] = dst.code as i32;
            dst.refs += 1;
            ref += 1;
        }
        if (dst.code & 255) == 0 { es.wide_base[dst.code >> 8] = dst.wide as i32; }
        if word >= 0 && word < CODE_WIDE {
            es.code[dst.code] = word as! u16;
        } else {
            let off = dst.wide - es.wide_base[dst.code >> 8];
            es.code[dst.code] = (CODE_WIDE + off) as! u16;
            es.wide_code[dst.wide] = word as i32;
            dst.wide += 1;
        }
        dst.code += 1;
    }
}

// A lookup must identify rows owned by its template even for the old
// key-only remap. Sliding the arrays additionally needs local parents,
// local binding spans and complete coverage (no inherited holes).
fn gc_check_debug_unit(es: const Es&, src: ScriptMark, end: ScriptMark, move_debug: bool&) -> bool {
    var covered: i64 = 0;
    for t in src.tmpl..end.tmpl {
        let packed = dict_or(es.debug_tmpl_scopes, t, -1);
        if packed < 0 { continue; }
        let first = packed >> 20;
        let n = packed & 0xfffff;
        if first < src.debug_scopes || first + n > end.debug_scopes { return false; }
        for i in first..(first + n) {
            let r = es.debug_scopes[i];
            if r.tmpl != t { return false; }
            if r.parent != -1 && (r.parent < first || r.parent >= i) { move_debug = false; }
            if r.b0 < src.debug_binds || r.bn < 0 || (r.b0 as i64) + r.bn > end.debug_binds { move_debug = false; }
        }
        covered += n;
    }
    // Distinct owners make the lookup ranges disjoint.
    if covered != end.debug_scopes - src.debug_scopes { move_debug = false; }
    return true;
}

fn gc_move_script(es: Es&, src: ScriptMark, end: ScriptMark, dst: ScriptMark&, move_debug: bool) {
    let ds = src.src - dst.src;
    let dp = src.code - dst.code;
    gc_move_code(es, src, end, dst);
    let scopes = if move_debug { src.debug_scopes - dst.debug_scopes } else { 0 };
    if move_debug {
        // Nested functions can emit their scopes before the enclosing
        // template. Copy each shared snapshot once, in physical order.
        let binds = src.debug_binds - dst.debug_binds;
        for i in src.debug_binds..end.debug_binds {
            es.debug_binds[dst.debug_binds] = es.debug_binds[i];
            dst.debug_binds += 1;
        }
        for i in src.debug_scopes..end.debug_scopes {
            var r = es.debug_scopes[i];
            if r.parent >= 0 { r.parent -= scopes as i32; }
            r.b0 -= binds as i32;
            es.debug_scopes[dst.debug_scopes] = r;
            dst.debug_scopes += 1;
        }
    } else {
        // Keep absolute offsets and carry holes until suffix reclamation.
        dst.debug_scopes = end.debug_scopes;
        dst.debug_binds = end.debug_binds;
    }
    for t in src.tmpl..end.tmpl {
        // Template IDs slide down in ascending order, so the destination
        // cannot overwrite an unread key. A template without scopes must
        // also displace any old mapping at its new ID.
        if dst.tmpl != t || scopes != 0 {
            let packed = dict_or(es.debug_tmpl_scopes, t, -1);
            es.debug_tmpl_scopes.remove(dst.tmpl);
            if packed >= 0 {
                let first = (packed >> 20) - scopes;
                let n = packed & 0xfffff;
                es.debug_tmpl_scopes.insert(dst.tmpl, (first << 20) | n);
                for i in first..(first + n) {
                    es.debug_scopes[i].tmpl = dst.tmpl as i32;
                }
            }
        }
        var tm = es.tmpls[t];
        tm.code_start = (tm.code_start - dp) as i32;
        if tm.src_end > 0 { tm.src_start = (tm.src_start - ds) as i32; tm.src_end = (tm.src_end - ds) as i32; }
        es.tmpls[dst.tmpl] = tm;
        es.tmpl_tier[dst.tmpl] = es.tmpl_tier[t];
        dst.tmpl += 1;
    }
    for i in src.marks..end.marks {
        es.mark_pc[dst.marks] = es.mark_pc[i] - dp;
        es.mark_pos[dst.marks] = es.mark_pos[i] - ds;
        dst.marks += 1;
    }
    for i in src.files..end.files {
        var file = es.srcs[i];
        file.start -= ds;
        file.end -= ds;
        es.srcs[dst.files] = file;
        dst.files += 1;
    }
    es.src[dst.src..end.src-ds].copy_from(es.src[src.src..end.src]);
    dst.src += end.src - src.src;
    for i in src.literals..end.literals {
        es.script_literals[dst.literals] = es.script_literals[i];
        dst.literals += 1;
    }
    for i in src.constants..end.constants {
        es.consts[dst.constants] = es.consts[i];
        dst.constants += 1;
    }
    for i in src.reductions..end.reductions {
        es.reductions[dst.reductions] = es.reductions[i];
        dst.reductions += 1;
    }
}

fn gc_pack_scripts(es: Es&) {
    // gc_reclaim already requires empty execution stacks. A debugger pause
    // can also hold absolute scope offsets until its handle group is cleared.
    if es.in_pause_loop || es.paused_scopes.len != 0 || es.paused_scope_handles.count != 0 { return; }
    let base = es.scripts[0].tmpl;
    let end = script_mark(es, es.src.len);
    // Decide once for the whole pack, before updating any live roots.
    var move_debug = end.debug_scopes <= 0x7fffffff && end.debug_binds <= 0x7fffffff;
    es.gc_index.clear();
    es.gc_index.resize(end.tmpl - base, -1);
    // A surviving function can still construct any child of its script.
    for i in es.objs.len {
        if es.gc_live[i] && es.objs[i].cls == OC_FUNC && es.objs[i].a >= base {
            es.gc_index[es.objs[i].a - base] = 0;
        }
    }
    for s in es.susp {
        if s.state != GEN_DONE && s.frame.tmpl >= base { es.gc_index[s.frame.tmpl - base] = 0; }
    }
    var slides: ScriptSlide[>..] = [];
    var dead = ScriptSlide { tmpl: 0, code: 0 };
    var count: i64 = 0;
    for i in es.scripts.len {
        let start = es.scripts[i];
        let stop = if i + 1 < es.scripts.len { es.scripts[i + 1] } else { end };
        if start.debug_scopes < 0 || start.debug_scopes > stop.debug_scopes || stop.debug_scopes > end.debug_scopes ||
            start.debug_binds < 0 || start.debug_binds > stop.debug_binds || stop.debug_binds > end.debug_binds { return; }
        var live = false;
        for t in start.tmpl..stop.tmpl {
            if es.gc_index[t - base] >= 0 { live = true; es.gc_index[t - base] = i; }
        }
        if live {
            if count != i && !gc_check_debug_unit(es, start, stop, move_debug) { return; }
            slides.push(dead);
            count += 1;
        } else {
            slides.push(ScriptSlide { tmpl: -1, code: -1 });
            dead.tmpl += stop.tmpl - start.tmpl;
            dead.code += stop.code - start.code;
        }
    }
    if count == es.scripts.len { return; }
    for i in es.objs.len {
        if es.gc_live[i] && es.objs[i].cls == OC_FUNC && es.objs[i].a >= base {
            es.objs[i].a -= slides[es.gc_index[es.objs[i].a - base]].tmpl;
        }
    }
    for i in es.susp.len {
        let s = es.susp[i];
        if s.state == GEN_DONE || s.frame.tmpl < base { continue; }
        let slide = slides[es.gc_index[s.frame.tmpl - base]];
        es.susp[i].frame.tmpl -= slide.tmpl;
        // A negative PC encodes a pending throw at -1 - pc.
        if s.frame.pc < 0 { es.susp[i].frame.pc += slide.code; }
        else { es.susp[i].frame.pc -= slide.code; }
        for j in s.h_start..s.h_start+s.h_len { es.saved_handlers[j].pc -= slide.code; }
    }
    gc_move_sites(es, slides[..]);
    var dst = es.scripts[0];
    var n: i64 = 0;
    for i in es.scripts.len {
        if slides[i].code < 0 { continue; }
        let start = es.scripts[i];
        let stop = if i + 1 < es.scripts.len { es.scripts[i + 1] } else { end };
        if n == i {
            dst = stop;
        } else {
            dst.entry = if start.entry < 0 { -1 } else { start.entry - slides[i].tmpl };
            es.scripts[n] = dst;
            gc_move_script(es, start, stop, dst, move_debug);
        }
        n += 1;
    }
    truncate_scripts(es, n, dst);
    jit_on_script_gc();
    // Both caches contain absolute positions. Rebuild them lazily.
    es.src_nl.clear();
    for i in es.srcs.len { es.srcs[i].l0 = -1; es.srcs[i].ln = 0; }
    es.thrown_pos = -1;
    es.leaves.clear();
    es.cond_plans.clear();
    for i in es.tmpls.len {
        if es.tmpl_tier[i] >= HOT_CALLS { es.tmpl_tier[i] = (HOT_CALLS - 1) as i16; }
    }
}

fn truncate_scripts(es: Es&, n: i64, cut: ScriptMark) {
    es.scripts.resize(n);
    es.script_refs.resize(cut.refs);
    es.script_literals.resize(cut.literals);
    // Only the between-command collector truncates whole scripts. Drop
    // their lookup keys before a new compilation can reuse the same IDs.
    for t in cut.tmpl..es.tmpls.len { es.debug_tmpl_scopes.remove(t); }
    es.debug_scopes.resize(cut.debug_scopes);
    es.debug_binds.resize(cut.debug_binds);
    es.tmpls.resize(cut.tmpl);
    es.tmpl_tier.resize(cut.tmpl);
    es.code.resize(cut.code);
    es.wide_code.resize(cut.wide);
    es.wide_base.resize((cut.code + 255) / 256);
    es.consts.resize(cut.constants);
    es.reductions.resize(cut.reductions);
    es.cond_plans.clear();
    es.mark_pc.resize(cut.marks);
    es.mark_pos.resize(cut.marks);
    es.src.resize(cut.src);
    es.srcs.resize(cut.files);
}
