# Font selection and ruby metrics (#46)

The [original inventory](issue-wpt-6b154a0.tsv) has nine font URLs and nine ruby URLs. The [Ubuntu baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50648715461) used libsoup 3.4.4, ICU 74.2 and OpenSSL 3.0.13. The [other Linux baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50649450674) used the Arch Linux package snapshot of 2026-12-17 with libsoup 3.8.2, ICU 78.3 and OpenSSL 4.1.1. Both used the source from `a0d13b0`, with the diagnostic tests added. The second run tests the library versions in the Linux release family on a hosted Ubuntu kernel.

## Acceptance

| Check | Evidence |
| --- | --- |
| Select the right face and test synthesis, loading, fallback and font properties | `fontSynthesisRendering` compares upright ink with synthetic bold and italic, enabled and suppressed, including first-line style. [rubyMetrics](../test/ruby-metrics.mjs) explicitly loads Ahem and Liberation Sans. Distinct advances identify the face chosen for weight, italic and oblique. The pinned files cover palette interpolation, size-adjust interpolation, feature values, palette validation, generic families, source technologies and computed font style. |
| Check overhang, position inheritance, line spacing, breaks and nested modes | Compare line dimensions, base and annotation boxes and separate ink bounds for 13 Ahem cases. They include a forced break at two line heights, nested annotations in horizontal and both vertical modes, start and center alignment and overhang onto spaces. An alternating pair requires 40px for its two 10px annotations and 20px base. Previously the first annotation could extend outside a 30px line. The pinned inheritance and alternate cases cover both orders and explicit RTC overrides. Chromium 159 still reports the initial position as `over` and treats RTC as inline. Its RTC geometry cannot establish the alternating expectation. |
| Match DOM, SVG and canvas measurements across library versions | For the same 20px font and text the three APIs agree on 80px for Ahem and 46px for Liberation Sans. Missing-family fallback gives 29px for Ωπ and 30px for Жд. CSS Fonts [oblique-only](https://drafts.csswg.org/css-fonts-4/#valdef-font-synthesis-style-oblique-only) prevents an italic request from falling back to an oblique face. Switching from `none` to `oblique-only` and back changes DOM and SVG advances from 46 to 80 to 46px. The independent canvas retains its 46px italic shorthand. The original [offline test](../test-engine-ruby.mjs) checks geometry and every viewport RGB pixel for 11 atomic layouts. |

The plain and zero-size `rt` cases in [rubyAnnotationGeometry](../test/playwright-features.mjs) use the same 42×20 inline-block child. With the 12px paragraph margin, the plain annotation originally occupied an 18px line. Reserving space for the child and sharing only the free leading with the preceding line gives 24px, with the child starting 13px above the line. The two annotation rectangles are 9px and 0px high. With explicit 48px line spacing, the three baselines are 29, 77 and 125px.

The Node runner covers 18 files and 1,130 assertions. The native broker intentionally omits the HTTPS IDL URL and covers the other 17 files and 983 assertions. The `fontLoadingIdl` control serves the unchanged IDL page and its dependencies on HTTP loopback and checks all 147 assertions. It does not test native HTTPS. The default Chromium comparison passed 12/18 files. Its misses were font loading IDL, generic family keywords, feature values parsing, ruby inheritance, ruby-merge and alternating positions. The 18 Node files and 17 native files already passed before the changes. The separate oblique-only reftest failed before the change on both hosts and Chromium. With separate slant matching, both Goose hosts now match its reference exactly. Chromium still misses it.

## Wider comparisons

The two baseline runs above covered the 164 WPT files in [the wider comparison](ruby-comparison.tsv). Both Goose hosts passed 149 and Chromium passed 88 on the Ubuntu runner. Thirteen of the 15 Goose misses were shared. The other two involved table-internal controls in ruby and vertical punctuation in `ruby-overhang-spaces-vertical-006`. The latter requests a missing `support/variant-class.js` and uses a font subset without あ. The direct vertical half-metrics control uses 水 and parentheses that the same subset contains. It checks that enabling `vhal` reduces each punctuation advance from 20 to 10px without moving the ink. Disabling it restores the initial positions and pixels. The line is 140px long on all three hosts. Goose rounds its cross size to 31px where Chromium reports 30.5px.

On both hosts the adjacent-line change recovers `line-spacing-on-edges.tentative.html` (1/3 → 3/3 assertions, Chromium 2/3). The previous 149 files still pass. The earlier [47938b7 results](../ROADMAP.md#ruby-annotations) used a different environment. Six of its historical passes already missed on the unmodified baseline here. They are the two Goose-only cases above, `ruby-intrinsic-isize-002`, `ruby-reflow-001-opaqueruby` and vertical overhang 004 and 005. The last four also fail in Chromium here. The other eight remaining files are shared misses from the historical nine. Neither the broader suite nor the 37 overhang references (34 exact Goose matches here) has full parity.

The live probes matched 18/18 tab edits, 142/142 fragment cases, 71/71 cases with a following letter and 32/32 nested-level edits. The eight remaining trailing-space cases out of 40 are [the repeated-annotation difference](../ROADMAP.md#comparing-ruby-layout-with-chromium). Goose hides the repeat and passes all four autohide tests. The display sweep matched all 34 computed triples. The 14 list-item screenshots that differ each have a 23-pixel difference at the marker.

## Reproduce

Use the [pinned setup](../ROADMAP.md#animation-checks) with WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817`, Playwright 1.65.1 and Chromium 159.0.8154.6. Run each library build with `KS_HOST` unset, then with `KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1`. For Chromium, unset both variables and append `--chromium` to the WPT and feature commands. Save each report separately.

```sh
pkg-config --modversion libsoup-3.0 icu-uc openssl fontconfig
bash build.sh --browser
python3 tools/issue-wpt.py docs/issue-wpt-6b154a0.tsv --issue 46 --tests out/46.json
export KITESURF_TEST_DEPS="$PWD/examples"
TESTS="$PWD/out/46.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1 \
  RESULTS=out/fonts.json SUMMARY=out/font-summary.json node test/wpt-suite.mjs --list
node test/playwright-features.mjs fontLoadingIdl rubyMetrics rubyAnnotationGeometry fontSynthesisRendering canvasMetrics
node test-engine-ruby.mjs examples/node_modules/playwright-core "$CHROMIUM"
```

With the native host and Chromium, also run `node test/ruby-display.mjs`, `node test/rendering-references.mjs --ruby` and `node test/ruby-tabs.mjs` alone and separately with `--spaces`, `--levels`, `--fragments` and `--following`. Keep the nonzero comparison exits and inspect the rows for differences.
