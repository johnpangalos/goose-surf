# Layout and CSS acceptance

The [739410b run](https://github.com/mewhhaha/goose-surf/actions/runs/50610882069)
produced the `issue-wpt-results` artifact. Counts below intersect its
Node, native and Chromium reports with the [original paths](issue-wpt-6b154a0.tsv).
A dash means the run omitted that selection. For #123 and #124, use
the full-decoration reports, split by the filename prefix
`text-emphasis-`, and the [recorded Chromium 159 column](text-decoration.tsv).
A pass is relative to the file's own assertions or reference page.
Shared failures can have different causes.

| Issue | Node | Native | Chromium | Remaining acceptance checks |
| --- | ---: | ---: | ---: | --- |
| #37 | 1/9 | 1/9 | 0/9 | Separate baseline offsets and static positions from track serialization. The [direct Grid comparisons](grid-references.tsv) include identical pixels for the safe alignment miss. Replay all 53 and keep experimental lanes separate. |
| #40 | — | — | — | [31/32 on both hosts at 6b154a0](issue-wpt-6b154a0.tsv). Recheck the shared tentative subpixel failure, split inline hit targets and the 144 vertical coordinates after reflow. |
| #43 | 12/12 | 12/12 | 12/12 | See the [anchor invalidation checks](anchor-invalidation.md) for live rule, tree and animation edits against fresh pages and the wider 191-file run. |
| #44 | — | — | — | [30/36 on both hosts at d1107fb](column-clips.tsv). Six misses passed Chromium, including positioned descendants in 114 and 115. Check fragment geometry before paint. Keep [print comparisons](print-differences.tsv) and PDF modes separate from screen results. |
| #45 | 24/24 | 24/24 | 9/24 | Keep the Lato, bidi and resize controls. Compare the wider [line and text selection](text-layout.tsv) separately. |
| #46 | 18/18 | 17/17 | 12/18 | Native omitted the HTTPS IDL test. The [ruby probe](issue-review.md#ruby-annotation-geometry-46) still reports different line and child positions. Compare both library versions and cold font selection. |
| #47 | 37/37 | 37/37 | 18/37 | Keep reversed counter math and check dynamic marker geometry against fresh layout in both writing directions. |
| #48 | 2/3 | 2/3 | 0/3 | Signed arithmetic is green. The shared calc-size Typed OM serialization miss needs separate used-value checks. Recheck all 20. |
| #50 | — | — | — | Both hosts passed 18/19 at 6b154a0. See the [variable restyle checks](variable-restyles.md) for shorthand priority during animation, attribute dependencies and the HTML-namespace defaults. |
| #52 | 0/3 | 0/3 | 0/3 | Two shared position harness errors and a shared serialization failure. Keep direct typed-position and identifier probes separate from harness completion. |
| #55 | 7/9 | 7/9 | 4/9 | Shared outline invert and gradient cursor failures. Check declaration validity, computed values, box effects and quirks modes. Two historical quirks reference documents are controls. |
| #62 | 10/10 | 9/10 | 10/10 | Native missed the unused font case. Separate cold and warm results and [Arabic/emoji ink](canvas-directions.tsv) from unsupported Chromium cluster APIs. |
| #123 | 128/144 | 128/144 | 82/144 | All 16 misses shared. Compare mark placement separately from the [ruby reference](issue-review.md#emphasis-mark-shape-versus-ruby-reference-123). |
| #124 | 239/243 | 239/243 | 217/243 | Three shared misses. The fourth is the [selection color discrepancy](issue-review.md#selection-decoration-invalidation-124). Preserve each passing path, including skip-spaces cases lacking a Chromium implementation. |

## Independent screen checks

The [baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50613058220)
used unchanged engine sources at 739410b. Both hosts passed 319/343,
including 30/36 [one-axis clipping cases](column-clips.tsv). Chromium
passed all six clipping cases Goose missed. The original and baseline reports record the same engine SHA-256,
`a14266460fc9f0ea48dbe3374f6c9d8ae2a6ab91d485f9842ad45b0757c2adda`.
The 387 decoration paths on each host had the same 367 passes as the original PR run.

The [column probe](../test-engine-column-insets.mjs) removes the WPT
instruction text, which accounts for 2,488 differing pixels in the first
four otherwise matching pages. It compares every viewport pixel, every
client rectangle of the target boxes and a hit target in each piece.
Twelve of the initial 20 variants differed before the fix. In
`out-of-flow-in-multicolumn-114`, the parent starts 20px into the second
100px-tall column. A top inset of −50px places the first piece 70px into
the previous column. The marker moved from (108, 20) to (58, 120).
The 10,000px box splits into pieces of 30px and 9,970px. In 115,
size containment keeps the box intact at the same starting point.

The [first implementation](https://github.com/mewhhaha/goose-surf/actions/runs/50613664267)
passed 32/32 direct cases and recovered 114, 115, `overflow-clip-015`
and `overflow-clip-016`. It also recovered `out-of-flow-in-multicolumn-001`
and `-012` in the [column](column-fragmentation.tsv) and
[flex](flex-fragmentation.tsv) union. Checking every previous path
identified a 100-pixel loss in each of the flex and Grid Lanes tests
`multi-line-column-flex-fragmentation-016` and
`column-multi-lane-fragmentation-030`. These containers already project
the first fragment themselves.

The [second comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50614320562)
reached 36/36 in the WPT clip selection. In `overflow-clip-017` the
first 30px of the flow root fit before the deferred float. The remainder
starts below the float in column two. In
`abspos-multicol-in-second-outer-clipped` the nested flow continues
in the second outer column. This run still had the two wider regressions.
Two additional direct cases with a 315px inner flow showed 45px in a
fourth column where Chromium kept a 135px last piece in column three.
The standalone marker control produced no image change. These findings
kept the direct checks red.

## Issue results on the 343-file selection

The second run above used the same 343-file subset inside the larger
screen run. Node and native agreed on all 343 outcomes. Both passed
325 files, six more than the baseline. The following counts exclude
the extra clipping paths. Chromium results use the default shell.

| Issue | Each Goose host | Chromium | What the remaining results mean |
| --- | ---: | ---: | --- |
| #37 | 45/53 | 15/53 | Seven shared reftest failures. The six baseline cases have different pixel counts. Both engines pass 37 of the 42 content-sized track assertions. |
| #40 | 31/32 | 13/32 | The tentative file sets only width but expects vertical overflow. Horizontal scrolling for a 5.1px box stops at 44.90625px in Goose and 45px in Chromium. The assertion requires 44.9px. |
| #43 | 12/12 | 12/12 | Includes all three Kitesurf-expected passes. Anchor removal and invalidation are checked independently. |
| #44 | 15/15 | 12/15 | Screen files only. The six clipping recoveries are additional tests. |
| #45 | 24/24 | 9/24 | Both Kitesurf-expected files pass. First-line width changes also pass `firstLineAfterReflow`. |
| #46 | 17/17 | 12/17 | The run used Ubuntu 24.04 with ICU 74. The [font and ruby comparison](ruby-metrics.md) also covers ICU 78, face selection and painted annotations. |
| #47 | 37/37 | 18/37 | `reversedCounterMath` separately checks explicit seeds, omission, zero, hidden and boxless content. |
| #48 | 19/20 | 8/20 | All six expected passes retained. The shared calc-size file passes 18/19 assertions. The extra parentheses affect serialization. The [numeric checks](numeric-stages.md) verify the intrinsic widths and cover all 20 paths. |
| #50 | 15/16 | 9/16 | The shared file passes 37/48 in Goose and 34/48 in Chromium. All 11 Goose misses concern defaults on HTML-namespace rectangles. The four SVG attribute checks pass. |
| #52 | 6/10 | 1/10 | Three harness errors, including the missing position helper and the joined identifier ranges. The serialization check passes 696/697 in Goose. The remaining outline invert expectation conflicts with the pinned invalid-value tests. |
| #55 | 41/43 | 23/43 | Shared 15 outline and three gradient-cursor misses. [Mode and resize checks](display-modes.md) cover all 45 original URLs. |
| #62 | 27/28 | 11/28 | In separate single-worker runs all three engines failed the unused-font test cold and passed both files with the loading fixture first. [Matched ink and cluster checks](canvas-metrics.md) separate standard and experimental Chromium. |

The 387-file decoration run kept every previous pass. For #123 all
16 misses also fail Chromium. For #124 the color, dotted and rounding
misses also fail Chromium. The selection comparison differs by 4,449
pixels on both hosts. The [selection control](issue-review.md#selection-decoration-invalidation-124)
distinguishes a highlight color disagreement from stale pixels.

## Screen and canvas verification at 3aad7e3

[The hosted comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50615174090)
restored both 100-pixel regressions. Both hosts passed all 294 flex
and 493 of 526 column files. With 99 files in common the combined
result is **688/721**, up from 684. Of the 33 remaining misses, 28
pass Chromium and five fail both. Both hosts passed **36/36** clip
files, up from 30. There are eight distinct WPT gains across these
two collections. The full 387-file decoration selection preserved
exactly the same 367 passes on each host.

* All 40 direct inset cases matched Chromium in rectangles, hit
  targets and pixels. The six previously failing clip pages matched
  Chromium's measured div rectangles. The instruction text still
  accounts for 2,488 differing cross-browser pixels on each page.
* The 48 existing clip layouts and 6,000 hit tests, 4,260 flex
  column layouts, 61 experimental Grid Lanes layouts, 114 Grid item
  layouts and 60 fragmented Grid layouts matched Chromium. The 11
  offline ruby fixtures also matched in geometry and pixels.
* Both hosts passed all 34 selected Playwright checks. The explicit
  selection color control matched exactly. The upper paragraph had
  no differences, and the lower one had 4,449. Emphasis style 002
  had the same first-character geometry as its reference. The glyph
  width for 008 differed by 0.010009765625px.
* All 113 canvas text files passed in the separate run on each host.
  Chromium passed 92. The isolated font test still failed on all three
  engines. With the loading fixture first, all three passed 2/2.
* The [24 directional samples](canvas-directions.tsv) now agree with
  Chromium in advance and with the Goose DOM. In both directions
  `سَلَام` measured 66px, previously 68px. The summed absolute alpha
  error against Chromium fell from 90,445 to 18,877. Ink placement,
  including emoji fallback, still differs. Each host retained the
  vowel marks and source cluster boundaries in 12 marked samples.

This run failed its overall gate. Native timed out before receiving
the 692 assertions from `/quirks/hashless-hex-color/quirks.html`.
The original 739410b run passed the file on both hosts. Node passed
1,003/1,054 and native 1,002/1,054 on this first attempt. Chromium also
produced unchanged images for the combination of an HTML list value
edit and a custom marker using `counter(list-item)`. That comparison
cannot establish whether the mutation was rendered correctly.

## Independent controls and paper output

[The next hosted run](https://github.com/mewhhaha/goose-surf/actions/runs/50616118508)
used the same patched engine. Both list directions now check two
independent changes. The native list marker uses the HTML value
attribute. The authored marker reads a separately named CSS counter
with an explicit set. Both the Goose and Chromium screenshots had to
change in each case, and each edited image had to equal its freshly
parsed final image. All eight [live edits](../test-engine-layout-restyles.mjs)
passed, including the four list checks, anchor removal, a changing
column origin, shorthand substitution with mixed units, and clip resize.
The [new vertical test](../test-engine-vertical-insets.mjs) matched all
144 positions and hit targets after changing direction and inline size.
These are fresh controls, separate from the historical 144 positions.

See the [#44 follow-up](fragmentation-acceptance.md) for the new forced-break
controls and measurements at page edges.

Both hosts passed all 15 positive print pairs from #44 in sheet counts
and 96 dpi page images. The extra mismatch reference differed as expected.
The [print runner](../test/print-checks.mjs) requests streamed and inline
PDFs for the same inputs. Every page raster agreed across delivery modes.
All 1,098 generated PDFs passed the qpdf syntax and stream check.

| Pinned print group | Node | Native | Independent content checks per host |
| --- | ---: | ---: | ---: |
| CSS Break | 70/70 | 70/70 | 8/8 |
| CSS Page | 177/180 | 177/180 | 11/11 |

The two hosts produced the same page hashes. As in the
[earlier comparison](print-differences.tsv), three CSS Page results
differ. The two-page fixed iframe and three-page page-box-005 files
have matching sheet counts and maximum channel differences of one.
The named-page absolute-positioning test has two sheets against one
in the reference. These three cases also differed in the recorded
Chromium comparison. Chromium was not rerun for paper output.

For the native quirks timeout an isolated, fresh 31-second run passed
all 692 assertions. A three-worker, 60-second replay of the full
selection passed 1,004/1,054. Only the quirks file and the cache-sensitive
unused font case changed from the previous native run.

## Exact baseline and native timing

[The paired native run](https://github.com/mewhhaha/goose-surf/actions/runs/50616244547)
built 739410b and the patched source on the same runner. With one
worker, fresh contexts and a 31-second timeout, all three attempts on
each build passed the 692 assertions in `hashless-hex-color/quirks.html`.
The order was base first, patched first, base first. Both builds also
passed that file in the 1,054-path selection with five workers, reused
contexts and the same timeout.

| Native paired run | Baseline | Patched |
| --- | ---: | ---: |
| Screen passes | 995/1,054 | 1,002/1,054 |
| One-axis clipping | 30/36 | 36/36 |
| Column fragmentation | 489/526 | 493/526 |
| Flex fragmentation | 294/294 | 294/294 |
| Test files with a timeout | 0 | 1 |

The eight gains are the same eight column and clipping cases above.
In this paired run, `hashless-hex-color/limited-quirks.html` timed out
on the patched build before returning any assertions. It passed all 684
on the baseline, in the previous patched five-worker run, and in the
three-worker patched replay. Neither timeout was a failed CSS assertion.
The cause remains unresolved. Keep both five-worker results separate
from the longer replay.

To compare the paired reports with [the existing tool](../tools/compare-wpt.py),
run `python3 tools/compare-wpt.py screen-base-1.json screen-current-1.json`
from the repository root with the paths adjusted to the unpacked artifact.

## Wider layout replay

For both Node and native, all 2,585 per-file result records were
identical between the [739410b checkout](https://github.com/mewhhaha/goose-surf/actions/runs/50616816699)
and the [patched checkout](https://github.com/mewhhaha/goose-surf/actions/runs/50616118508).
Both passed 2,535 files and missed 50. The issue-specific sets below
overlap. The wider selection also includes Kitesurf's pinned Grid paths.

| Selection | Files passed on each build and host |
| --- | ---: |
| [Grid tracks](grid-tracks.tsv) | 727/731 |
| [Grid alignment](grid-alignment.tsv) | 720/729 |
| [Text layout](text-layout.tsv) | 709/734 |
| [Anchor positioning](position-area.tsv) | 180/191 |
| [Inline alignment](inline-edge-alignment.tsv) | 161/163 |

Compared with the older 263f373 text column, both hosted builds missed
five previously passing files and gained two. The five are
`pre-wrap-018`, `word-break-break-all-007`, `word-break-break-all-008`,
`word-break-normal-bo-000` and `word-break-normal-hi-000`. The matched
comparison found no change on those files. The direct comparisons
also matched Chromium on 288 fractional Grid, 324 percentage Grid,
312 subgrid and 84 positioned layouts.

## Hosted runs and tested revisions

All runs used manual dispatch on the isolated layout branch. The
workflow used for diagnosis can be viewed at each tested commit.

| Run | Tested revision | Scope |
| --- | --- | --- |
| [50613058220](https://github.com/mewhhaha/goose-surf/actions/runs/50613058220) | `2b2b82c9f2423192109aef84f4ead103333ec890` | Unchanged engine baseline |
| [50613664267](https://github.com/mewhhaha/goose-surf/actions/runs/50613664267) | `a1768ba3d3d62af652e96c2356817a7447b808f8` | First column corrections |
| [50614320562](https://github.com/mewhhaha/goose-surf/actions/runs/50614320562) | `92dc9270a15d8338568e5657551f144525eed77e` | Floats, nested columns and Arabic shaping |
| [50615174090](https://github.com/mewhhaha/goose-surf/actions/runs/50615174090) | `3aad7e3191c3bf005d36f01fa981f4a1dc139d09` | Prior pass checks, terminal column overflow, live edits and canvas |
| [50616118508](https://github.com/mewhhaha/goose-surf/actions/runs/50616118508) | `865abedca555e80089d4f2f11a1aa779f3a69218` | Visible marker edits, wider layout checks, native replay and print |
| [50616244547](https://github.com/mewhhaha/goose-surf/actions/runs/50616244547) | `8c0ac133eb073c871be1f745fefd2596e4c3de1d` and `739410b` | Native quirks comparisons |
| [50616816699](https://github.com/mewhhaha/goose-surf/actions/runs/50616816699) | `739410b74f0e332a82552ed4277d94d7030b14fa` | Wider layout baseline checked out by the diagnostic workflow |

## Reproduce the comparison

Follow the pinned build and WPT environment in
[browser-regressions.yml](../.github/workflows/browser-regressions.yml).
The hosted runs use WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817`,
Kitesurf `7c050cb21480ae52cc9a811806bcdf9bc76f69be`, Playwright 1.65.1
and Chromium 159.0.8154.6.

```sh
mkdir -p out/layout
python3 tools/layout-acceptance.py --tests out/layout/tests.json
export TESTS="$PWD/out/layout/tests.json" VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000
for host in node native chromium; do
  export RESULTS="$PWD/out/layout/$host.json" SUMMARY="$PWD/out/layout/$host-summary.json"
  status=0
  case "$host" in
    node) KS_HOST= WPT_LOOPBACK_SITES=0 node test/wpt-suite.mjs --list || status=$? ;;
    native) KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1 node test/wpt-suite.mjs --list || status=$? ;;
    chromium) KS_HOST= WPT_LOOPBACK_SITES=0 node test/wpt-suite.mjs --list --chromium || status=$? ;;
  esac
  test "$status" -le 1 || exit "$status"
done
node test-engine-column-insets.mjs examples/node_modules/playwright-core "$CHROMIUM"
node test-engine-layout-restyles.mjs examples/node_modules/playwright-core "$CHROMIUM"
node test-engine-vertical-insets.mjs examples/node_modules/playwright-core "$CHROMIUM"
node tools/compare-canvas-directions.mjs examples/node_modules/playwright-core "$CHROMIUM"
KS_HOST=out/ks-serve CHROMIUM= KITESURF_TEST_DEPS="$PWD/examples" node test/print-checks.mjs
```

Use the existing full-decoration step for both Goose hosts. Put its
`full-decoration-*.json` files in `out/layout` and run
`python3 tools/layout-acceptance.py --results out/layout`. To audit the
[baseline ledger](layout-misses.tsv), add `--before out/baseline` with
the unpacked 343-file baseline artifact. The check compares all 343
and 387 paths to those hosted results and the 721 fragmentation paths
to d27cb43. The 1,054 screen paths are a
union with overlaps. Chromium decoration counts use the recorded ledger.
Print, the HTTPS IDL case, three attribute security tests and two
standalone quirks reference documents are outside the screen selection.
