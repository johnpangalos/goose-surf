# Inline fragments and writing axes (#40)

[The differential](../test-engine-inline-continuations.mjs) uses the pinned
WPT Ahem font, Chromium 159.0.8154.6 and the Node and native Goose hosts.
It reads layout before a mutation, applies the edit, then checks the final
layout, hit targets and RGB image against a separately parsed final page.
It also reads the rectangles and offsets of the original WPT pages directly.
The WPT runner separately compares each page to its own reference or assertions.

## What failed on main

[Baseline run](https://github.com/mewhhaha/goose-surf/actions/runs/50632087635)
at `10c1343c258447295e31f8ec137d4299f8169218` had the same engine as
`1b44295c9ce74c1ddcab0e55a37c4a5245f41d71`.
Both hosts produced the same measurements.

* In `horizontal-tb ltr shifted`, a relative inset prevented the inline
  from splitting. Its only rectangle was (44,56,160,64). Chromium had
  (60,40,32,16), (44,56,160,32) and (44,88,80,16). The positioned child
  started at (46,110) instead of (62,94). The engine now preserves the
  split and shifts the intervening anonymous block with its two inline
  continuations. The surrounding block's direction aligns the interrupting
  block, as for [anonymous blocks in CSS 2.2](https://www.w3.org/TR/CSS22/visuren.html#anonymous-block-level).
* In `horizontal-tb ltr auto`, the child was at (50,86) in both engines.
  Its reported offset was (18,54) instead of (2,54). The trailing inline
  covered all 64 child pixels and took the hit at its center. The paint
  order now keeps continuations of an auto-z relative inline together
  before its positioned descendants, retaining explicit z-index ordering.
* On all 16 historical vertical pages at least one offset differed despite
  144 matching absolute box rectangles. The first `vlr-ltr-ltr.html`
  mismatch had an absolute box at (249,95), an inline parent at (249,63)
  and an offset of (5,85) instead of (0,32). On the eight additional
  vertical multicolumn pages and ten `position-absolute-in-inline-005`
  through `012` pages, 76 of 116 offset pairs differed despite identical
  containing elements, parent fragments and descendant bounds.
  Using the first inline fragment left nine misses in [the intermediate run](https://github.com/mewhhaha/goose-surf/actions/runs/50631622342).
  A sliced descendant also needs the first border box in flow order.
  The union can start above that box or to its left in RTL columns.

## Acceptance

[Hosted verification](https://github.com/mewhhaha/goose-surf/actions/runs/50632229120)
used `13007f40e78ffb224d07e14799a1166a2f0f804d`. Both hosts passed the
differential and had identical measurements.

| #40 check | Evidence |
| --- | --- |
| Compare containing blocks, fragment bounds and offsets separately from paint | All 260 descendants across 34 pages matched Chromium in containing element class, parent fragments, child fragments, bounding rectangle and offsets. The table below keeps raw pixel differences visible. |
| Reflow and nested direction changes | All 36 edits matched fresh Goose geometry, offsets, hit targets and pixels. Each writing mode (horizontal-tb, vertical-lr, vertical-rl) runs in both directions with six variants. These cover auto insets, a relative shift, an opposite-direction inline, changes to both directions, a reversed inner block, and revealing a percentage-sized child. |
| Hit testing and the previous vertical result | The test samples fragment centers, including both absolute children. It preserves all 144 original box positions and sizes. The separate [vertical controls](../test-engine-vertical-insets.mjs) passed 144 positions and hit targets. [Column controls](../test-engine-column-insets.mjs) passed 40 cases and [layout restyles](../test-engine-layout-restyles.mjs) passed nine. |

For 24 edits both Chromium renderings matched Goose exactly. For the
other 12, Chromium disagreed with itself. After changing direction,
Chromium put the interrupting block on the other side of the line from
a fresh parse. Goose matched the fresh block position. Even fresh
Chromium differed from Goose by 128 pixels for LTR and 1,152 for RTL
on these 12 pages.

The test checks these 12 cases independently. Each engine renders the two
directional isolates as separate paragraphs. The lead, interruption,
tail and auto-positioned child agree across engines in these controls.
The test derives the inset child from the first fragment's inline-start
and the last fragment's block-end, using the inline's own direction per
[CSS Position §2.1](https://drafts.csswg.org/css-position-3/#absolute-cb)
and [Writing Modes](https://drafts.csswg.org/css-writing-modes-4/#intro).
For example, in the horizontal LTR parent the RTL lead spans x=60 to 92.
The 8px child inset by 2px starts at x=82. Chromium uses x=114. The
test asserts the coordinates, hits, offsets and every RGB pixel against
the independent rectangles. It logs both comparisons to Chromium.
This follows the current draft. [CSSWG issue 8284](https://github.com/w3c/csswg-drafts/issues/8284)
tracks how to define the rectangle across multiple lines.

### Residual pixels

These counts compare the same 800×600 test document across engines.
Each WPT reftest also has a separate comparison against its own reference.
Pixel counts alone do not identify a glyph or layout cause. Paths below
are relative to `/css/css-position/`. Each historic vertical page had at
least one offset mismatch on main. The baseline logged its first mismatch
per page. The other pages logged every mismatch.

| Page | Boxes | Incorrect offset pairs on main | Incorrect pairs after | Differing pixels after |
| --- | ---: | ---: | ---: | ---: |
| `multicol/static-position/vlr-ltr-ltr-in-multicol.html` | 6 | ≥1 | 0 | 1838 |
| `multicol/static-position/vlr-ltr-rtl-in-multicol.tentative.html` | 6 | ≥1 | 0 | 1854 |
| `multicol/static-position/vlr-rtl-ltr-in-multicol.tentative.html` | 6 | ≥1 | 0 | 1710 |
| `multicol/static-position/vlr-rtl-rtl-in-multicol.html` | 6 | ≥1 | 0 | 1870 |
| `multicol/static-position/vrl-ltr-ltr-in-multicol.html` | 6 | ≥1 | 0 | 1838 |
| `multicol/static-position/vrl-ltr-rtl-in-multicol.tentative.html` | 6 | ≥1 | 0 | 1854 |
| `multicol/static-position/vrl-rtl-ltr-in-multicol.tentative.html` | 6 | ≥1 | 0 | 1710 |
| `multicol/static-position/vrl-rtl-rtl-in-multicol.html` | 6 | ≥1 | 0 | 1870 |
| `static-position/vlr-ltr-ltr.html` | 12 | ≥1 | 0 | 5070 |
| `static-position/vlr-ltr-rtl.tentative.html` | 12 | ≥1 | 0 | 5070 |
| `static-position/vlr-rtl-ltr.tentative.html` | 12 | ≥1 | 0 | 5070 |
| `static-position/vlr-rtl-rtl.html` | 12 | ≥1 | 0 | 5070 |
| `static-position/vrl-ltr-ltr.html` | 12 | ≥1 | 0 | 5070 |
| `static-position/vrl-ltr-rtl.tentative.html` | 12 | ≥1 | 0 | 5070 |
| `static-position/vrl-rtl-ltr.tentative.html` | 12 | ≥1 | 0 | 5070 |
| `static-position/vrl-rtl-rtl.html` | 12 | ≥1 | 0 | 5070 |
| `multicol/vlr-ltr-ltr-in-multicols.html` | 12 | 4 | 0 | 2926 |
| `multicol/vlr-ltr-rtl-in-multicols.tentative.html` | 12 | 4 | 0 | 2946 |
| `multicol/vlr-rtl-ltr-in-multicols.tentative.html` | 12 | 8 | 0 | 2946 |
| `multicol/vlr-rtl-rtl-in-multicols.html` | 12 | 8 | 0 | 2926 |
| `multicol/vrl-ltr-ltr-in-multicols.html` | 12 | 8 | 0 | 2926 |
| `multicol/vrl-ltr-rtl-in-multicols.tentative.html` | 12 | 8 | 0 | 2946 |
| `multicol/vrl-rtl-ltr-in-multicols.tentative.html` | 12 | 8 | 0 | 2946 |
| `multicol/vrl-rtl-rtl-in-multicols.html` | 12 | 8 | 0 | 2926 |
| `position-absolute-in-inline-005.html` | 2 | 2 | 0 | 1000 |
| `position-absolute-in-inline-006.html` | 2 | 2 | 0 | 1340 |
| `position-absolute-in-inline-007a.html` | 2 | 2 | 0 | 1760 |
| `position-absolute-in-inline-007b.html` | 2 | 2 | 0 | 1360 |
| `position-absolute-in-inline-008a.html` | 2 | 2 | 0 | 2580 |
| `position-absolute-in-inline-008b.html` | 2 | 2 | 0 | 2040 |
| `position-absolute-in-inline-009.html` | 2 | 2 | 0 | 2160 |
| `position-absolute-in-inline-010.html` | 2 | 2 | 0 | 2960 |
| `position-absolute-in-inline-011.html` | 2 | 2 | 0 | 1680 |
| `position-absolute-in-inline-012.html` | 2 | 2 | 0 | 2980 |

## WPT and reproduction

[The wider run](https://github.com/mewhhaha/goose-surf/actions/runs/50632542408)
used `80fe6b6edfcb0a0627f522c685db9c6e19253692`. It differs from
`23275773da584065c40db13db24413622f8ff8b1` only in the temporary Actions
workflow. Both runs use the same engine.

| Selection | Node | Native | Chromium |
| --- | ---: | ---: | ---: |
| Original #40 files | 31/32 | 31/32 | 13/32 |
| Additional historical files | 44/44 | 44/44 | 28/44 |

The additional files include the five CSS2 split-inline hit tests, insertion
and percent sizing, nested absolute children, dynamic relayout, inline
static positions and the 16 vertical pages. The 34 Chromium reftest
failures are the same 34 pages measured above.

The remaining shared `subpixel-sizes-and-offsets.tentative.html` result is
12/15 assertions. Its scroller has a width, but auto height equals the
50px child. Both engines return scrollTop 0. With an explicit matching
height, each engine scrolls equally on both axes. At widths 5.1, 5.5 and
5.9px the horizontal maxima are 44.90625, 44.5 and 44.109375px in Goose
and 45, 44 and 44px in Chromium. The file expects 44.9, 44.5 and 44.1px.
This concerns fractional CSSOM scrolling and the fixture's unconstrained
axis. No scroll rounding behavior was changed for #40.

Use the [pinned checkouts](../test/scorecard-manifest.json) in `WPT_SRC`
and `KITESURF_SRC`, Playwright 1.65.1 in `examples`, Chromium 159.0.8154.6
in `CHROMIUM` and the installed WPT runner dependencies.

```bash
set -e
KS_SPLIT_BROWSER=1 KS_BUILD_TIMINGS=1 bash build.sh --browser
export KITESURF_TEST_DEPS=$PWD/examples VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000
mkdir -p out/inline/node
printf '#!/bin/sh\nexec node "$PWD/host/ks-serve.mjs" --port 0\n' >out/inline/node/ks-serve
chmod +x out/inline/node/ks-serve
export TESTS=$PWD/out/inline/tests.json
node test-engine-inline-continuations.mjs --list >"$TESTS"
for runtime in out out/inline/node; do
  RUNTIME="$runtime" node test-engine-inline-continuations.mjs examples/node_modules/playwright-core "$CHROMIUM"
done
for control in vertical-insets column-insets layout-restyles; do
  node "test-engine-$control.mjs" examples/node_modules/playwright-core "$CHROMIUM"
done
for host in node native chromium; do
  flags=()
  export KS_HOST= WPT_LOOPBACK_SITES=0
  if [ "$host" = native ]; then export KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1; fi
  if [ "$host" = chromium ]; then flags=(--chromium); fi
  code=0
  RESULTS="$PWD/out/inline/$host.json" SUMMARY="$PWD/out/inline/$host-summary.json" \
    node test/wpt-suite.mjs --list "${flags[@]}" || code=$?
  test "$code" -le 1
done
```

Check the manifests, coverage and per-path results in the three reports.
The hosted run used one attempt per file with zero retries or lost contexts.
