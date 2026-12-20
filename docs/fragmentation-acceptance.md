# Column and print fragmentation for #44

The [30 original files](issue-wpt-6b154a0.tsv) use two different runners.
Use the [manifest WPT revision](../test/scorecard-manifest.json) and Chromium
159.0.8154.6. The [baseline at 760a655](https://github.com/mewhhaha/goose-surf/actions/runs/50652282591)
passed all 15 screen files and all 15 PDF pairs on Node and native. Running
the 15 print URLs as screen captures on any of the three hosts instead gave
two matches and 13 failures. That path cannot check pagination.

## Break selection and fragment sizes

The [pinned forced break](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/break-between-force-000.html)
in the [wider column set](column-fragmentation.tsv) failed by 10,000 pixels
on both Goose hosts. A block kept together by `break-inside:avoid` lost
its first child's forced break. In a [smaller reproduction](https://github.com/mewhhaha/goose-surf/actions/runs/50652509619)
all eight column variants differed. Both forced page breaks produced one
sheet where Chromium produced two. The [focused rerun](https://github.com/mewhhaha/goose-surf/actions/runs/50653445463)
matched 75 column layouts with zero pixel differences and produced two
sheets for each forced page break on both hosts.

[Columns](../src/ks_columns.goose) and [pagination](../src/ks_pages.goose)
now propagate a forced break from the first or last in-flow child to the
sibling boundary. The column walk reuses the existing search for avoided
breaks. Pagination carries both decisions during its page-name pass.
An absolute child does not choose the boundary, but its static position can
require a zero-height continuation after the last in-flow child.

* [Column geometry](../test-engine-column-keeps.mjs) compares client rectangles
  and all viewport pixels with Chromium. An oversized 200px block starts in
  the first column and yields two 50 by 100px fragments. Controls cover
  inner columns, hidden overflow, layout containment and positioned children.
* [Sheet measurements](../test/print-fragments.mjs) require an 80px blue
  fragment then a 120px green fragment on separate sheets for either forced
  edge. The unforced avoid group moves both bands together after a 260px
  lead. The pinned multicolumn pair has two 192px green fragments.
* Flex case 063 has six 48px rows distributed 2, 3 and 1 across three
  sheets. Table cases 003a through d repeat 24px headers and footers.
  The gold cell splits into 48, 120 and 24px with sliced decorations or
  12, 48 and 12px with cloned decorations. Transform case 024 has five
  colored panels, each running from y = 48 to 1008px on its sheet.

## Page rules, columns and trimming

The 15 screen files cover page margins, orientation, interpolation, column
parsing and break decisions. Both Goose hosts pass 861 subtests. Chromium
fails five assertions in the orientation, column pseudo-element and
column-span parsing files. The geometry checks also span both columns in
LTR and RTL with 0 and 12px gaps.

Both pinned CSS Inline fixtures explicitly place text away from the sheet
edges. A separate Ahem control waits for fonts and checks both the yellow
line box and black ink on 400px paper. Goose must paint exactly the first
20px of sheet one and the final 20px of sheet two. Chromium shifts the ink
by one pixel and emits a third sheet. The runner records this difference
and verifies that any extra Chromium sheet is entirely blank.

## Page counts, images and delivery

[Print checks](../test/print-checks.mjs) require 40 sheets across the
15 positive cases. Each pair has a fixed count from the [CSS Break
inventory](fragmentation-print.tsv) or its two-sheet CSS Inline fixture.
Poppler compares every RGB pixel at 96 dpi against each browser's own WPT
reference. The frameset mismatch is an additional negative control.
Every test and reference must give identical pages through streamed and
inline CDP delivery. CSS-sized pages must match explicit paper and margins.
The browser workflow also checks PDF structure with qpdf.

Chromium waits for a paint after font readiness before either transfer.
An [isolated replay](https://github.com/mewhhaha/goose-surf/actions/runs/50654539523)
found 19 mismatches in 22 immediate prints of transform 024. Waiting for
two animation frames gave 22 exact matches. The Goose runs still start at
font readiness, and every pixel must match across delivery modes.

Chromium matches all 15 counts but differs from four table references
and transform 024. It also matches the negative reference unexpectedly.
The wider CSS Page set has three shared mismatches on the baseline.
Fixed iframe and page-box-005 differ in pixels. The named-page absolute
position case prints two sheets against one. Keep those in the
[separate report](print-differences.tsv).

## Reproduction

Use the built browser, the workflow's pinned shell in `CHROMIUM`, the
pinned checkout in `WPT_SRC`, Poppler and qpdf. The browser workflow
selects the 15 screen URLs and the forced-break regression on all hosts.
Run the remaining checks from the repository root.

```sh
export KITESURF_TEST_DEPS="$PWD/examples"
node test-engine-column-keeps.mjs examples/node_modules/playwright-core "$CHROMIUM"
CHROMIUM= node test/print-checks.mjs --node --check-pdf
KS_HOST=out/ks-serve node test/print-checks.mjs --check-pdf
```

For the wider comparison, run `node test/page-rules.mjs --breaks` and
`node test/page-rules.mjs --all`. Pass each reported output directory to
`node test/print-content.mjs` with the same flag. Retain both the per-sheet
hashes and the independent content checks, including failed pairs.
