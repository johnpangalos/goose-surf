# Text decoration checks for [#124](https://github.com/mewhhaha/goose-surf/issues/124)

## Fixed selection

The [baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50659529294)
checked out `a4bf4960321e57a88be17f80c71d42b148bbec2d`.
The [final comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50661423911)
ran the same 387 [paths](text-decoration.tsv) at `3b3eb3e3001cc0ae2ea1ea3a7ed35b781c0460db`.
Both used WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817`, runner
`7c050cb21480ae52cc9a811806bcdf9bc76f69be` and Chromium 159.0.8154.6.
There were no lost contexts or retries.

| Renderer | Baseline | After | 243 outside text-emphasis, before → after | Lost paths |
| --- | ---: | ---: | ---: | ---: |
| Goose Node | 368 | 369 | 239 → 240 | 0 |
| Goose native | 368 | 369 | 239 → 240 | 0 |
| Chromium | 249 | 249 | 216 → 216 | 0 |

The only changed result is `text-decoration-dotted-002.html`, from 8,884
different pixels to byte equality on both hosts. Chromium still differs by
10,458 pixels. The reference keeps one pattern across a span. The old
painter redistributed the dots independently for each run. The horizontal
painter now uses a shared origin and pitch, clipping each slice of a dot
at the run boundary. The 15 outstanding emphasis paths belong to #123.

## Independent checks

[decorationLines](../test/decoration-lines.mjs) waits for the same Ahem
face, measures boxes and compares RGB against constructed masks. This
catches two matching pages that both omit the line. Coordinates use CSS
pixels at 1× and half-open intervals.

| Requirement | Observable result |
| --- | --- |
| Nested blocks and inline descendants | At 20% thickness and 40% offset, a 40px child block paints eight rows starting at y=66. A 40px inline child of the 20px decorator keeps four rows from y=58. Raised and lowered runs keep a single continuous stripe. An atomic inline interrupts it. |
| Position and invalidation | Changing to `under` with explicit offsets of 8px and 0 moves y=52 to 57 and 49, respectively. Each live image equals a clean render, including after restoring the initial style. |
| Insets and ink | Split HTML spans trim or extend only at their ends. With auto skip-ink, an offset of 3px clips around the three glyphs. Touching the contour at 4px and clearing it at 5px both leave the full stripe. |
| Wavy and dotted lines | Flat and split runs have the same pixels on both hosts. A live overflow clip must preserve the visible pattern and leave the outside white. Chromium also keeps the wave continuous, but its dots change under clipping and splitting. The two wave rasterizers have different curves. |
| SVG | Split and unsplit transparent tspans expose an overline on an 80px advance. The 4px and 8px bands end at y=42. Insetting by 12px and 20px leaves x=[52,100), extending by 10px gives [30,130) and 10% gives [48,112). The [32 SVG pairs](https://github.com/mewhhaha/goose-surf/actions/runs/50660816770) matched. The original two SVG reftests passed even when both pages ignored the inset. This covers contiguous horizontal runs. Rotated and text-path inset behavior remains outside the comparison. |
| Writing axes | [The native comparison](../test/decoration.mjs) matches Chromium on 45 Ahem masks and 45 serif stripe positions and thicknesses across five axes. Generic serif advances differ on all 45 full masks. |

An [automatic-offset experiment](https://github.com/mewhhaha/goose-surf/actions/runs/50659852503)
exposed a 320-pixel conflict in `text-decoration-inset-marked-text-gap.html`.
The selected 80px of a 4px underline takes the explicit green highlight
color while the reference keeps the entire underline blue. Chromium also
fails this pair. This change retains the existing automatic placement.
The direct offset and inset checks require visible ink independently.

## Remaining fixture disagreements

* **Selection invalidation**. The only Chromium-only pass is
  `invalidation/selection-pseudo-with-decoration-invalidation-001.html`.
  The moving selection leaves zero differing pixels in the first
  paragraph. Final selection and paragraph bounds match the reference.
  All 4,449 differing pixels in the second paragraph switch from green to
  black, with equal yellow coverage. The test adds black waves on the
  highlight. Its reference sets highlight color to `currentColor` over
  originating green waves. [CSS Pseudo 4 §3.6.3](https://drafts.csswg.org/css-pseudo-4/#highlight-text)
  preserves those originating colors. Chromium paints both black.
  A separate explicit-black control matches the test byte for byte,
  including the last wave. Partial selection, moving and clearing are
  checked separately from that color difference.
* **Color**. In `text-decoration-color.html`, the [row comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50660979645)
  found 287 differing pixels at y=298 on each Goose host. The last row
  expects the nonstandard WebKit stroke color `LinkText` for a default
  underline. Goose uses black `currentColor` and lacks that stroke
  behavior. A separate black reference control removed all 287
  differences. Chromium's 616-pixel failure includes subscript and
  superscript painting. That diagnostic also failed the initial dotted
  crop check on Chromium. The final check measures the same box before
  and after clipping and requires both Goose hosts to preserve the
  cropped pixels exactly. The original fixtures were unchanged.
* **Rounding**. `text-decoration-thickness-length-rounding-002.html`
  requires flooring 2.7px to 2px. A visible stripe measures 3px in all
  three renderers. The full reference differs by 3,943 pixels in Goose
  and 4,962 in Chromium.

## Reproduction

Use the browser workflow's pinned source, Chromium shell and runner with
`WPT_SRC`, `KITESURF_SRC`, `KITESURF_TEST_DEPS` and `CHROMIUM` set.
The layout step runs the following checks in serial and parallel CI.

```bash
checks=(decorationLines pinnedSelectionDecoration selectionDecorationMoves staticSelectionDecoration selectionWaveOriginComparison)
KS_HOST= node test/playwright-features.mjs "${checks[@]}"
KS_HOST=out/ks-serve node test/playwright-features.mjs "${checks[@]}"
KS_HOST= node test/playwright-features.mjs --chromium "${checks[@]}"
node test/decoration.mjs examples/node_modules/playwright-core "$CHROMIUM"
```

The rendering step generates `out/pr-wpt/full-decoration-tests.json`
from the TSV and checks all 369 required paths individually for each host.
For the same list on Chromium, run the command below after that step.

```bash
KS_HOST= ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1 \
  TESTS="$PWD/out/pr-wpt/full-decoration-tests.json" \
  RESULTS="$PWD/out/pr-wpt/full-decoration-chromium.json" \
  SUMMARY="$PWD/out/pr-wpt/full-decoration-chromium-summary.json" \
  node test/wpt-suite.mjs --chromium --list
```
