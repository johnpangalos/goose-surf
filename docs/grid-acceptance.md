# Grid baselines, positioned items and track declarations

[Issue #37](https://github.com/mewhhaha/goose-surf/issues/37) uses the
53 archived URLs in [the issue list](issue-wpt-6b154a0.tsv). The browser
workflow keeps the 36 track-sizing controls from the [Grid ledger](grid-alignment.tsv)
in the same run. The [report check](../tools/check-grid.py) requires each
recorded pass on its own host, every default Chromium pass on both Goose
hosts and a complete report for each selection.

## Independent checks

| Question | Check |
| --- | --- |
| Where do the first and last baselines fall? | [Solid inline markers](../test-engine-grid-baselines.mjs) expose both lines and an orthogonal sibling. Compare every rectangle, offset and RGB pixel with Chromium. |
| How do positioned and intrinsic items align? | The same fixture covers start, end, stretch, max-content, and absolute children including an oversized item with safe center alignment in horizontal-tb, vertical-rl and vertical-lr, LTR and RTL. |
| Did the original failure return? | The unchanged grid-baseline-001 test and its reference must match on each browser. [Direct comparisons](../test/grid-references.mjs) also measure the eight older misses in the Grid and track selections. |
| Does the declaration survive CSSOM? | [Track checks](../test/grid-contracts.mjs) read specified and computed values on a block. This avoids replacing the declaration with the sizes of laid-out tracks. A line named `subgrid` is distinct from the keyword. A `minmax()` with a fixed bound can be valid in an auto-repeat even when the other bound is intrinsic. |
| How do tracks animate? | Pause animations on each axis at 25%, 50% and 75%. Check continuous lengths, fractional units and repeated lists separately from a discrete change in track count. |
| Which tentative features are enabled? | Probe support, declaration retention and computed values in both Chromium configurations. Exercise actual lane reversal, dense packing and distances on the two Goose hosts and experimental Chromium. |

## Vertical cards in a horizontal Grid

[Issue #183](https://github.com/mewhhaha/goose-surf/issues/183) isolates
the placement of vertical-rl text in a single horizontal Grid column.
[CSS Align](https://drafts.csswg.org/css-align-3/#align-by-baseline)
uses the alignment context's dominant baseline. The horizontal grid's
[default is alphabetic](https://drafts.csswg.org/css-inline-3/#dominant-baseline-property).
Mixed vertical text still aligns its own inline markers centrally.
Sideways text uses alphabetic markers inside the line as well.
The change is scoped to vertical-rl. The opposite flow retains its
central positioning, covered by the six existing
`grid-self-baseline-changes-grid-area-size-007` through `-012` references.

An in-flow item enters a new vertical axis only across an orthogonal
boundary. A vertical grid already turns its in-flow descendants into
logical coordinates, including explicitly vertical children. The fixture
checks a vertical grid and a horizontal flex column with 20 and 40 px
lines. Both keep central markers 20 px from the right edge.

The baseline exported to Grid must stay separate from the one used for
column trimming. A [wrapper comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50789450655)
caught a 6 px shift in the second column and 320 changed pixels when
only the container changed from block to grid. Compare the two wrappers
within each renderer. Chromium places the second column's markers at
90 and 50 px, while the original Goose block places them at 84 and
44 px. The test checks wrapper independence and leaves that separate
trim difference open.

For 20, 40 and 10 px Ahem with a 10 px border on each side, three
lines in the first card and one each in the others, the natural widths
are 80, 60 and 30 px. At zero margins, first baselines are 26, 42 and
18 px from the right (border plus 80% ascent). The [Grid
shims](https://drafts.csswg.org/css-grid-1/#algo-baseline-shims) add
16, 0 and 24 px, so the intrinsic column is 96 px and the shared
alphabetic baseline sits at x = 54. Last baselines are 14, 18 and 12 px
from the left (border plus 20% descent), giving shifts of 4, 0 and 6 px,
a width of 84 px and x = 18. With margins, include only the participating
margin in each distance and both in the outer width.

Run `WPT_SRC=/path/to/pinned/wpt node test/grid-card-baselines.mjs` with
the browser build, example dependencies and pinned `CHROMIUM` below.
The fixture serves the original WPT pair and matched Ahem over loopback,
then measures the same cards at auto, 160 px, 128 px and auto again.
It checks each marker and border box against arithmetic and compares
192 × 180 RGB crops with absolute positions on the same renderer.
`out/grid-card/geometry.json` records the separate comparison with
Chromium. The PNGs include the static controls for each renderer.

In the [focused check](https://github.com/mewhhaha/goose-surf/actions/runs/50790054884),
both hosts matched the arithmetic and static crops in all 64 states.
Chromium 159 matched 16 of 64. Its static controls differed from Goose
by 440 glyph-edge pixels per crop even with matching geometry.
In the unchanged `grid-baseline-justify-001.html`, Goose differed by
[10,426 pixels before](https://github.com/mewhhaha/goose-surf/actions/runs/50779592529)
and 200 after. Chromium differs from its reference by 13,810 pixels
overall. These checks measure placement and pixels only.

### Why the fourth box still differs by 200 pixels

All 200 pixels come from the right border of the absolutely positioned
fourth box in the adjacent comparison example. The [pinned test][card-test]
gives the in-flow fourth item `justify-self: stretch`. The adjacent
`.self.ref > .ref4` instead matches `.self > div` and gets
`justify-self: baseline`. The [pinned reference][card-ref] uses an
inline-block container and omits that rule, leaving `justify-self: auto`.

The [absolute child][card-grid] sits outside Grid track sizing. In both
documents it has `width: auto`, zero left and right insets and a 96 px
containing block. [CSS Alignment][card-align] calls for fit-content
sizing with `baseline`. One 10 px vertical Ahem line plus two 10 px
borders gives a 30 px border box. For actual absolute positioning,
[`auto` behaves as `normal`][card-auto]. With both insets definite,
[CSS Position][card-position] stretches this non-replaced box to 96 px.
The reference therefore assumes different sizing from the test.

The [recorded rectangles][card-run] are viewport coordinates in CSS pixels,
in the order `(x, y, width, height)` at 800 × 600.

| Renderer | Test comparison container | Test fourth box | Reference fourth box |
| --- | --- | --- | --- |
| Goose Node | (120, 70, 102, 86) | (123, 143, 30, 10) | (123, 143, 96, 10) |
| Goose native | (120, 70, 102, 86) | (123, 143, 30, 10) | (123, 143, 96, 10) |
| Chromium 159 | (114, 70, 102, 86) | (117, 143, 30, 10) | (123, 143, 96, 10) |

On both Goose hosts, the test paints the right border at x = 143–152
and the reference paints it at x = 209–218. Both span y = 143–152.
These two 10 × 10 patches account for the entire Goose mismatch.

**The fallback edge remains unresolved.** An [independent pinned
control][card-control] puts a vertical-rl child in a horizontal LTR
40 px container. It expects a 20 px width for `baseline` and 40 px for
`stretch`. It also expects x = 0 for `baseline` and x = 20 for
`self-start`. The [archived results](abspos-checks.tsv#L54) record
passes for Goose and Chromium. The [general first-baseline fallback][card-edge]
is `safe self-start`, which suggests the right edge for this child.
Changing the edge alone cannot explain a 96 px width.

[card-test]: https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-grid/alignment/grid-baseline-justify-001.html#L21-L104
[card-ref]: https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-grid/alignment/references/grid-baseline-justify-001-ref.html#L8-L90
[card-grid]: https://github.com/w3c/csswg-drafts/blob/9c7ee53130057fa90efcc01c80e03478e87a9b9f/css-grid-1/Overview.bs#L3480-L3486
[card-align]: https://github.com/w3c/csswg-drafts/blob/9c7ee53130057fa90efcc01c80e03478e87a9b9f/css-align-3/Overview.bs#L1530-L1573
[card-auto]: https://github.com/w3c/csswg-drafts/blob/9c7ee53130057fa90efcc01c80e03478e87a9b9f/css-align-3/Overview.bs#L1416-L1425
[card-position]: https://github.com/w3c/csswg-drafts/blob/9c7ee53130057fa90efcc01c80e03478e87a9b9f/css-position-3/Overview.bs#L895-L914
[card-run]: https://github.com/mewhhaha/goose-surf/actions/runs/50790054884
[card-control]: https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-align/abspos/justify-self-htb-ltr-vrl.html#L8-L82
[card-edge]: https://github.com/w3c/csswg-drafts/blob/9c7ee53130057fa90efcc01c80e03478e87a9b9f/css-align-3/Overview.bs#L625-L680

## Reference support

On the pinned Chromium 159.0.8154.6 shell, both configurations parse
the repeated column, row and combined gap rule shorthands and compute
the rule style list. These checks cover CSS syntax and computed values.
They make no claim about decoration painting.

The default shell rejects the tested Grid Lanes display, direction,
packing, fit tolerance, shorthand and intrinsic auto-repeat values.
The experimental shell accepts those declarations. On a block it
still computes lane-only repetitions to `none`. The two Goose hosts
are compared with those explicit results. Experimental-only assertions
stay separate from the default WPT score.

[Before the fix](https://github.com/mewhhaha/goose-surf/actions/runs/50659146755/job/156318510956)
both hosts dropped the two named area shorthands and returned `none`
for eight valid fixed-size auto-repeat declarations. The 48 layouts,
ordinary interpolation and the 46, 288 and 324 existing geometry,
fractional and percentage fixtures already agreed with Chromium.
The initial workflow selected the extra Grid URLs before the original
311-case count check and stopped there. The expanded selection now
runs after that check.

## Reproduction

Use the [pinned WPT setup](../ROADMAP.md#animation-checks) and a browser
build from this checkout. Set `CHROMIUM` to 159.0.8154.6 and
`KITESURF_TEST_DEPS` to the absolute path to the installed examples directory.
The following commands run the direct checks without any print fixtures.

```sh
checks="gridDeclarations gridInterpolation gridCapabilities gridTrackFontUnits gridLines"
lanes="gridLaneReversal gridLaneOpenings gridLaneDistances"
KS_HOST= node test/playwright-features.mjs $checks $lanes
KS_HOST=out/ks-serve node test/playwright-features.mjs $checks $lanes
node test/playwright-features.mjs --chromium $checks
node test/playwright-features.mjs --chromium-experimental gridCapabilities $lanes
node test/grid-references.mjs --check-grid --node
KS_HOST=out/ks-serve node test/grid-references.mjs --check-grid
for suite in grid-baselines grid grid-fractions grid-ratios; do
  node "test-engine-$suite.mjs" examples/node_modules/playwright-core "$CHROMIUM"
done
```

Run `python3 tools/check-grid.py out/pr-wpt` on the combined reports.
The standard run uses WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817`
with retries disabled. The experimental checks do not replace default
Chromium results.
