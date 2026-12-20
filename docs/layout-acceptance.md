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
| #43 | 12/12 | 12/12 | 12/12 | Preserve animated invalidation and shadow scope checks. Compare fresh and incremental placement after changing rules. |
| #44 | — | — | — | [30/36 on both hosts at d1107fb](column-clips.tsv). Six misses passed Chromium, including positioned descendants in 114 and 115. Check fragment geometry before paint. Keep [print comparisons](print-differences.tsv) and PDF modes separate from screen results. |
| #45 | 24/24 | 24/24 | 9/24 | Keep the Lato, bidi and resize controls. Compare the wider [line and text selection](text-layout.tsv) separately. |
| #46 | 18/18 | 17/17 | 12/18 | Native omitted the HTTPS IDL test. The [ruby probe](issue-review.md#ruby-annotation-geometry-46) still reports different line and child positions. Compare both library versions and cold font selection. |
| #47 | 37/37 | 37/37 | 18/37 | Keep reversed counter math and check dynamic marker geometry against fresh layout in both writing directions. |
| #48 | 2/3 | 2/3 | 0/3 | Signed arithmetic is green. The shared calc-size Typed OM serialization miss needs separate used-value checks. Recheck all 20. |
| #50 | — | — | — | Both hosts passed 18/19 at 6b154a0. Compare the shared SVG presentation attribute miss with a fresh restyle and retain attribute restrictions. |
| #52 | 0/3 | 0/3 | 0/3 | Two shared position harness errors and a shared serialization failure. Keep direct typed-position and identifier probes separate from harness completion. |
| #55 | 7/9 | 7/9 | 4/9 | Shared outline invert and gradient cursor failures. Check declaration validity, computed values, box effects and quirks modes. Two historical quirks reference documents are controls. |
| #62 | 10/10 | 9/10 | 10/10 | Native missed the unused font case. Separate cold and warm results and [Arabic/emoji ink](canvas-directions.tsv) from unsupported Chromium cluster APIs. |
| #123 | 128/144 | 128/144 | 82/144 | All 16 misses shared. Compare mark placement separately from the [ruby reference](issue-review.md#emphasis-mark-shape-versus-ruby-reference-123). |
| #124 | 239/243 | 239/243 | 217/243 | Three shared misses. The fourth is the [selection color discrepancy](issue-review.md#selection-decoration-invalidation-124). Preserve each passing path, including skip-spaces cases lacking a Chromium implementation. |
