#!/bin/sh
# Isolated Goose unit. Compile just the two predicates and the flat
# transform sizing block with a plain-style test double. No engine, assets or raster.
set -eu
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
{
cat <<'GOOSE'
import std;
import math;
import dictionary;
import os;
GOOSE
sed -n '/^struct DNode {/,/^}/p; /^struct LBox {/,/^}/p; /^struct TForm /p; /^struct DItem /p; /^struct CVal /p; /^const NK_ELEMENT:/p; /^const CV_STR:/p' src/es_core.goose
sed -n '/^const BX_REPL:/p; /^fn ceil_f(/p' src/ks_layout.goose
sed -n '/^fn abs_f(/p' src/es_vm.goose
sed -n '/^fn next_el(/,/^}/p' src/ks_dom.goose
sed -n '/^fn vector_svg_layer(/,/^}/p; /^fn reduced_svg_grid(/,/^}/p' src/ks_paint.goose
cat <<'GOOSE'
// Synthetic nodes with neutral styles, no decorations or external paint.
// Atom 1 is svg, 2 is path and 3 is text.
root struct Es {
    p_s: f64 = 1.0, p_x: f64 = 0.0, p_y: f64 = 0.0, print: bool = false,
    nodes: DNode[>..] = [], boxes: LBox[>..] = [], dl: DItem[>..] = [],
    node_img: dictionary<i64, i64> = dictionary<i64, i64> {},
    node_svg: dictionary<i64, i64> = dictionary<i64, i64> {},
    hi_at: dictionary<i64, i64> = dictionary<i64, i64> {},
}
const A_SVG: i64 = 1;
const X_MIX_BLEND_MODE: i64 = 1; const W_NORMAL: i64 = 2; const W_NONE: i64 = 3;
const X_BOX_SHADOW: i64 = 4; const X_BORDER_IMAGE_SOURCE: i64 = 5;
const X_OUTLINE_STYLE: i64 = 6; const X_FILL: i64 = 7; const X_STROKE: i64 = 8;
fn s_kw(es: Es&, st: i64, p: i64) -> i64 { return if p == X_MIX_BLEND_MODE { W_NORMAL } else { W_NONE }; }
fn sv(es: Es&, st: i64, p: i64) -> CVal { return CVal {}; }
fn inner_effects(es: Es&, st: i64) -> bool { return false; }
fn lb_sl_n(es: Es&, q: LBox) -> i64 { return 0; }
fn lb_marker(es: Es&, q: LBox) -> i64 { return -1; }
fn hedge(es: Es&, b: i64) -> f64 { return 0.0; }
fn vedge(es: Es&, b: i64) -> f64 { return 0.0; }
fn has_canvas_paint(es: Es&, b: i64) -> bool { return false; }
fn content_is_image(es: Es&, st: i64) -> bool { return false; }
fn svg_is_shape(es: Es&, n: i64) -> bool { return es.nodes[n].name == 2; }
fn filter_has_url(es: Es&, st: i64, p: i64) -> bool { return false; }
fn svg_marker_ref(es: Es&, n: i64, st: i64, name: const u8[:]) -> i64 { return -1; }
// Evaluate the actual paint_group scale and dimension block for flat transforms.
fn dimensions(es: Es&, t: TForm, x1: f64, y1: f64, ww: i64, hh: i64, zoom: bool, name: const u8[:]) {
    let b: i64 = 0; let lo: i64 = 0; let hi = es.dl.len;
    var x0 = 0.0; var y0 = 0.0;
GOOSE
sed -n '/^recursive fn paint_group(/,/^}/p' src/ks_paint.goose | sed -n '
    /^    let flat =/p
    /^    let uniform_zoom =/p
    /^    let ps = es.p_s; let pdx/p
    /^    var big = max/p
    /^    var k = ps [*] max/,/^    let h = ceil_f/p
'
cat <<'GOOSE'
    if w != ww || h != hh || larger != zoom {
        write_stdout("FAIL dimensions "); write_stdout(name); write_stdout("\n");
    }
}
fn check_grid(es: Es&, t: TForm, w: f64, h: f64, want: bool, sx: f64, sy: f64, name: const u8[:]) {
    let ok, x, y = reduced_svg_grid(es, 0, 0, es.dl.len, t, 0.0, 0.0, w, h);
    if ok != want || abs_f(x - sx) > 0.000001 || abs_f(y - sy) > 0.000001 {
        write_stdout("FAIL "); write_stdout(name); write_stdout("\n");
    }
}
fn main() {
    var es = Es {};
    es.nodes.push(DNode { kind: 1, name: 1, ns: 1, first: 1, style: 0 });
    es.nodes.push(DNode { kind: 1, name: 2, ns: 1, style: 1 });
    es.boxes.push(LBox { node: 0, st: 0, kind: BX_REPL as u8 });
    es.dl.push(DItem { k: 1, box: 0 });
    es.p_s = 1.0;
    let half = TForm { parent: -1, clip: 0, a: 0.5, d: 0.5 };
    let shift = TForm { parent: -1, clip: 0, a: 0.5, d: 0.5, e: 0.25 };
    dimensions(es, TForm { parent: -1, clip: 0 }, 80.0, 80.0, 80, 80, false, "identity");
    dimensions(es, TForm { parent: -1, clip: 0, a: 2.0, d: 2.0 }, 80.0, 80.0, 160, 160, true, "2x");
    dimensions(es, TForm { parent: -1, clip: 0, a: 8.0, d: 8.0 }, 80.0, 80.0, 640, 640, true, "8x in budget");
    dimensions(es, TForm { parent: -1, clip: 0, a: 1.0e8, d: 1.0e8 }, 80.0, 80.0, 320, 320, false, "1e8 fallback");
    dimensions(es, TForm { parent: -1, clip: 0, a: 8.0, d: 8.0 }, 1000.0, 625.0, 4000, 2500, false, "exact 40M legacy falls back");
    dimensions(es, half, 16000.0, 10000.0, 8000, 5000, false, "40M reduced");
    dimensions(es, shift, 16000.0, 10000.0, 8000, 5000, false, "over budget fallback");
    dimensions(es, shift, 80.0, 80.0, 41, 40, false, "fractional phase");
    check_grid(es, half, 16000.0, 10000.0, true, 0.0, 0.0, "8000 x 5000");
    check_grid(es, shift, 16000.0, 10000.0, false, 0.0, 0.0, "alignment adds one column");
    check_grid(es, half, 16001.0, 9999.0, false, 0.0, 0.0, "rounding exceeds cap");
    check_grid(es, half, 20000.0, 10000.0, false, 0.0, 0.0, "over budget");
    check_grid(es, TForm { parent: -1, clip: 0, a: 0.99, d: 0.99, e: 0.5 }, 10.0, 10.0, false, 0.0, 0.0, "no growth");
    check_grid(es, TForm { parent: -1, clip: 0 }, 80.0, 80.0, false, 0.0, 0.0, "identity");
    check_grid(es, TForm { parent: -1, clip: 0, a: 2.0, d: 2.0 }, 80.0, 80.0, false, 0.0, 0.0, "integer zoom");
    check_grid(es, TForm { parent: -1, clip: 0, a: 1.0e8, d: 1.0e8 }, 80.0, 80.0, false, 0.0, 0.0, "large");
    check_grid(es, TForm { parent: -1, clip: 0, a: 0.0, d: 0.0 }, 80.0, 80.0, false, 0.0, 0.0, "zero");
    check_grid(es, TForm { parent: -1, clip: 0, a: 1.0e-8, d: 1.0e-8 }, 80.0, 80.0, false, 0.0, 0.0, "tiny");
    check_grid(es, TForm { parent: -1, clip: 0, a: -0.5, d: -0.5 }, 80.0, 80.0, false, 0.0, 0.0, "flip");
    check_grid(es, TForm { parent: 0, clip: 0, a: 0.5, d: 0.5 }, 80.0, 80.0, false, 0.0, 0.0, "nested");
    check_grid(es, TForm { parent: -1, clip: 0, a: 0.5, d: 0.4 }, 80.0, 80.0, false, 0.0, 0.0, "nonuniform");
    check_grid(es, TForm { parent: -1, clip: 0, a: 0.3, d: 0.3, e: 43.2, f: 38.7 }, 200.0, 200.0, true, -2.0/3.0, -7.0/3.0, "fractional phase");
    check_grid(es, TForm { parent: -1, clip: 0, a: 0.5, b: 0.2, d: 0.5 }, 80.0, 80.0, false, 0.0, 0.0, "skew");
    check_grid(es, TForm { parent: -1, clip: 0, a: 0.5, d: 0.5, g: 0.01 }, 80.0, 80.0, false, 0.0, 0.0, "perspective");
    es.p_s = 2.0;
    check_grid(es, shift, 80.0, 80.0, true, -0.5, 0.0, "device scale");
    es.p_s = 1.0;
    es.p_x = 2.25; es.p_y = -0.75;
    check_grid(es, half, 80.0, 80.0, true, -1.5, -1.5, "destination offset");
    es.p_x = 0.0; es.p_y = 0.0;
    es.print = true;
    check_grid(es, half, 80.0, 80.0, false, 0.0, 0.0, "print");
    es.print = false;
    es.nodes[0].ns = 0;
    check_grid(es, half, 80.0, 80.0, false, 0.0, 0.0, "non-SVG");
    dimensions(es, half, 80.0, 80.0, 80, 80, false, "non-SVG");
    es.nodes[0].ns = 1;
    es.dl.push(DItem { k: 1, box: 0 });
    check_grid(es, half, 80.0, 80.0, false, 0.0, 0.0, "extra paint");
    es.dl[0] = DItem { k: 4, box: 0, f: 2 };
    check_grid(es, half, 80.0, 80.0, true, 0.0, 0.0, "opacity wrapper");
    es.nodes.push(DNode { kind: 1, name: 3, ns: 1, style: 2 });
    es.nodes[1].next = 2;
    check_grid(es, half, 80.0, 80.0, false, 0.0, 0.0, "mixed SVG");
    dimensions(es, half, 80.0, 80.0, 80, 80, false, "mixed SVG");
    write_stdout("SVG grid checks passed\n");
}
GOOSE
} > "$work/check.goose"
"${GOOSEW:-goosew}" "$work/check.goose" --target native -O2 -o "$work/check.c"
"${CC:-cc}" -O0 -w "$work/check.c" -lm -o "$work/check"
result=$("$work/check")
printf '%s\n' "$result"
test "$result" = "SVG grid checks passed"
