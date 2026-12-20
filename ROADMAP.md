# Kitesurf replacement roadmap

[Resume the current rendering work](CONTINUE.MD) with the latest results,
remaining cases and verification commands.

The native Goose browser passes the original local acceptance milestone.
The app loads through HTTP on loopback, executes its own JavaScript, and
accepts input through Playwright and Puppeteer over WebSocket CDP. Use
[the native build instructions](README.md#get-started)
with trusted fixtures. Public browsing and untrusted input remain outside
the verified boundary.

The [alpha 2 scorecard](docs/releases/v0.1.0-alpha.2/README.md) compares both
packages with the development host and lists outstanding cases. Release
checks include the seven local applications, 269 feature checks and a
comparison with Chromium on the pinned Puppeteer selection. The
[roadmap tracker](https://github.com/mewhhaha/goose-surf/issues/1) lists
ongoing work. The [issue review](docs/issue-review.md) links the original
reports to focused reruns, memory measurements and acceptance checks.
The [December 18 recheck](docs/issue-review.md#december-18-issue-recheck)
covers 834 files from 34 open issues at `6b154a0`. After the
[keyboard fix](docs/issue-review.md#keyboard-traversal-through-local-frames)
at `1f00ee7`, both hosts passed all 125 focus and access key assertions
and all 55 applicable headless keyboard and focus tests.
At `b1d6861`, [8,008 animated heights and ratios](docs/issue-review.md#animated-sizes-and-timeline-apis)
matched Chromium 159. At `4273498`, both hosts passed **90/90**
[scroll and view timeline files](docs/issue-review.md#scroll-and-view-timelines)
and **109/111** [related CSS files](docs/scroll-timeline-css.tsv).
Chromium passed 83 and 90 respectively. Both remaining CSS failures
also occur in Chromium. The comparison covers all original tests from
[issue #125](https://github.com/mewhhaha/goose-surf/issues/125).

At `7b93e78`, both hosts passed **78/78**
[scroll-anchoring files](docs/issue-review.md#scroll-anchoring-during-frame-resize),
including two vertical iframe resize tests. Chromium passed 75.

At `db54237`, both hosts passed **1,020 of 1,054** [Grid Lanes files](docs/grid-lanes.tsv),
up from 1,002. Nine gains came from [subgrids](docs/issue-review.md#inherited-lanes-and-computed-tracks)
and nine from [auto-repeat sizing](docs/issue-review.md#auto-repeat-counts-and-image-sizing).
All **177** auto-repeat files passed. All **942 direct layouts** matched
experimental Chromium in geometry and pixels. At `5ce5243`, both hosts passed
**93 of 93** [Grid and replaced-element tests](docs/grid-aspect-ratio.tsv),
up from 71. All [60 direct comparisons](test/replaced-ratios.mjs) matched
Chromium in geometry and pixels. The [wider aspect-ratio comparison](docs/issue-review.md#natural-ratios-intrinsic-limits-and-frame-backgrounds)
rose from 213 to 242, then to **272 of 296** at `d41e059`.
Both hosts passed all **59 Flexbox** and **23 positioned** files.
All [138 direct comparisons](docs/issue-review.md#flexbox-and-positioned-aspect-ratios)
matched Chromium. At `1525c89`, both hosts passed
**[296 of 296](docs/aspect-ratio.tsv)**, including the final 24
[block, float, table and control cases](docs/issue-review.md#block-ratios-tables-and-select-controls).
Chromium passed 292. All [72 additional block comparisons](test-engine-block-ratios.mjs)
matched Chromium in geometry and pixels.
At `8fc35aa` both hosts retained all 296 passes.
[Failed-image sizing and recovery](docs/issue-review.md#failed-images-and-recovery)
now match Chromium in 16 layout checks and nine baseline checks.
The fallback artwork and text pixels still differ. The eight decoded
replacements match pixel for pixel.
At `add85e2` both hosts reached **1,022 of 1,054** Grid Lanes passes.
All [324 percentage Grid layouts and 950 lane layouts](docs/issue-review.md#percentage-grid-rows-and-lane-stretch)
matched the corresponding Chromium configurations.
At `7c2b728` both hosts reached **1,026 of 1,054**. All
[288 fractional Grid comparisons](docs/issue-review.md#spanning-items-and-fractional-rows)
matched Chromium 159.
At `e8ab1df`, [inherited rows and vertical baselines](docs/issue-review.md#inherited-rows-and-vertical-baselines)
took both hosts to **1,034 of 1,054**. All 202 subgrid layouts and
1,034 lane sizing layouts matched experimental Chromium.
At `25e9f4b`, [baseline alignment after placement](docs/issue-review.md#baselines-before-and-after-placement)
brought both hosts to **1,035 of 1,054**, including all 77 intrinsic
sizing files. All 1,106 direct sizing layouts matched Chromium.
At `277d8f7`, [placement and inherited lines](docs/issue-review.md#grid-lanes-placement-and-inherited-lines)
raised the total to **1,039 of 1,054** on both hosts. All 1,155
sizing comparisons matched experimental Chromium.
At `70d8281`, [nested subgrids](docs/issue-review.md#grid-track-sizes-and-nested-subgrids)
matched all 312 direct comparisons. The [wider Grid run](docs/grid-tracks.tsv)
passed 703/731 on native and 702/731 on Node. [Grid area percentages](docs/issue-review.md#grid-area-percentages)
at `3a9145c` brought both hosts to **713/731**. At `4d282a1`,
[row constraints and generated images](docs/issue-review.md#grid-row-constraints-and-generated-images)
brought both hosts to **724/731**. At `be99b96`,
[writing modes and image loading](docs/issue-review.md#grid-sizing-across-writing-modes)
brought both hosts to **727/731**, including all 709 Chromium passes.
The four remaining files fail in both browsers (#37).
Both hosts passed
**720 of 729** [Grid files](docs/grid-alignment.tsv) and all **56**
[scroll and overflow checks](docs/issue-review.md#vertical-grid-scrolling).
These groups overlap.

Chromium 159 passed 143 Grid Lanes files by default and 1,028 with
experimental features enabled. The default configuration treats Grid
Lanes as block layout. [#37](https://github.com/mewhhaha/goose-surf/issues/37)
tracks 14 remaining Grid Lanes files, including three that pass in experimental Chromium.
At `be99b96`, [decoration metrics](docs/issue-review.md#text-decorations-across-blocks)
brought both hosts to **1,040/1,054**.
[Emphasis marks and ruby](docs/issue-review.md#emphasis-marks-and-ruby-across-writing-modes),
[underlines across fragments](docs/issue-review.md#underlines-across-fragments)
and [SVG and decoration shadows](docs/issue-review.md#text-shadows-on-decorations-and-svg)
brought both hosts from 224 to **351/387** [text-decoration files](docs/text-decoration.tsv)
at `2a779e6`. All 82 emphasis cases that pass in Chromium now pass on both hosts.
[#123](https://github.com/mewhhaha/goose-surf/issues/123) tracks 16 shared
misses. [#124](https://github.com/mewhhaha/goose-surf/issues/124) tracks
nine Chromium-only passes and 11 shared misses in other decorations.
The [writing-mode and ruby comparison](docs/writing-modes.tsv)
covers 1,423 files. At `3557f23` both hosts pass **1,200**, including the
same **88 of 89** [form cases](docs/issue-review.md#inline-controls-and-fieldset-captions)
as Chromium 159. Chromium passes 1,255 overall. Both hosts now pass
**122/128** [control layouts](docs/control-layout.tsv), including every
Chromium pass. All 160 paired fieldset layouts and screenshots match.
[#70](https://github.com/mewhhaha/goose-surf/issues/70) tracks remaining
differences including rounded list box edges and shared test failures.
At `bdb9a17` both hosts pass the
[114 overflow and scrolling checks](docs/logical-overflow.tsv).

The [sizing comparison](docs/issue-review.md#subpixel-differences)
shows exact geometry matches rising from 208 to 220 of 292 test pages.
At `2a8b8ee`, [inline text placement](docs/issue-review.md#text-advances-across-inline-boundaries)
raised that count to 246 without changing the Grid Lanes WPT total.
All 1,209 rectangles in the new text comparisons matched Chromium
with the same fonts. Exact agreement rose to 248 at `fb6dd36` and
to 253 at `b65e485`, then to 257 at `db54237` and 267 at `e8ab1df`.
At `05cadb0`, [rounding text before inline boxes](docs/issue-review.md#text-before-inline-boxes)
brought exact matches to 276 of 292 test pages. The [box and pixel
report](docs/grid-inline-changes.tsv) shows 1,340 newly matching boxes
on the tests, with no lost box matches. One test and its reference
each have one more pixel differing from Chromium. The WPT totals
held steady for this change. At `277d8f7`, three more named-line cases
brought exact matches to 279 of 292. At `4d282a1`, applying the maximum
height to flexible rows raised this to **280 of 292**.
A [separate comparison](docs/issue-review.md#checking-both-sides-of-a-reference-test)
found 18 pairs where each browser matched its own reference but
the browsers placed or sized boxes differently.
At `7e63cc3`, both hosts passed **367 of 367** [Flexbox files](docs/flex-baselines.tsv),
up from 352. All 263 original files and 104 additional files passed.
Chromium 159 passed 365. The [direct check](docs/issue-review.md#flexbox-row-baselines-and-wrapping)
for [#111](https://github.com/mewhhaha/goose-surf/issues/111) matched
Chromium on all 60 layouts, up from 14.
At `4532a7f`, [inline alignment and trimming](docs/issue-review.md#button-height-and-inline-alignment)
reached **155 of 163** on both hosts, up from 104. All 11
[text-box parsing files](docs/inline-edge-alignment.tsv) and all
[33 text-edge variants](docs/issue-review.md#text-edges-by-writing-direction)
pass. The variants are a separate comparison.
At `8c79751`, [inline groups and text edges](docs/issue-review.md#inline-groups-and-text-edges)
reached **161 of 163** on both hosts. All 116 Chromium passes and all
33 declared variants passed. The two bare URLs still fail in both
browsers. [#112](https://github.com/mewhhaha/goose-surf/issues/112)
records the distinction.
At `6fb40f4`, [nested column breaks](docs/issue-review.md#nested-column-breaks)
took both hosts from 283 to **298 of 526** on the separate
[column selection](docs/column-fragmentation.tsv). Chromium 159 passed 479.
All 175 line positions in ten geometry tests matched Chromium. A
[separate sweep](test-engine-nested-columns.mjs) found eight differences
with repeated padding.
At `1db836f`, [repeating table headers and footers](docs/issue-review.md#repeated-table-sections-in-columns)
raised both hosts to **322 of 526**. All 27 direct comparisons with
Chromium matched on layout, hit testing and pixels.
At `f3cd463`, [oversized children in columns](docs/issue-review.md#oversized-children-in-columns)
raised both hosts to **337 of 526**. All 25 pinned overflow files
passed. In direct comparisons with Chromium, 18/18 parallel layouts
and 48/56 sequential layouts matched on rectangles and pixels.
At `7be8cac`, [positioned children and constrained blocks](docs/issue-review.md#positioned-children-in-columns)
raised both hosts to **346 of 526**. All 30 direct comparisons passed,
including 12 new layouts. The sequential sweep rose to 50/56.
At `62ff383`, [independent breaks in Grid Lanes](docs/issue-review.md#grid-lanes-across-columns)
raised both hosts to **355 of 526**. All 20 direct layouts matched
Chromium with Grid Lanes enabled. The [41-file comparison](docs/column-lanes.tsv)
records default and experimental Chromium separately.
At `89a31d5`, [nested items and balanced columns](docs/issue-review.md#nested-items-in-grid-lanes)
brought the total to **372 of 526**. The expanded comparison matched
Chromium on all 61 layouts, including the 20 above.
At `81c89b1`, [keeping neighboring fragments together](docs/issue-review.md#keeping-neighboring-fragments-together)
raised both hosts to **393 of 526**. The 44 direct checks went from
eight matches to 44. Goose matched the WPT reference on two Grid Lanes
files where experimental Chromium still differed.
At `20d845d`, [floats and overflow in columns](docs/issue-review.md#floats-and-overflow-in-columns)
raised both hosts to **416 of 526**. All 38 direct float checks and
all 56 sequential layouts match Chromium on geometry and pixels.
At `5ebe100`, [nested columns with repeated edges](docs/issue-review.md#nested-columns-with-repeated-edges)
matched Chromium on all 71 layouts and 1,897 line positions.
At `6b154a0`, [forced flex breaks](docs/issue-review.md#flex-items-at-forced-column-breaks)
raised both hosts to **420 of 526**. All 88 direct flex layouts match
Chromium, including the following block after overflow.
[Gap rule animation](docs/issue-review.md#animating-gap-rules) then
raised both hosts to **421 of 526**. Chromium 159 passed 479, with
391 passes in common.
At `77429c3`, [column rules and nested blocks](docs/issue-review.md#column-rules-and-nested-blocks)
raised both hosts to **429 of 526**. The [direct checks](test-engine-nested-columns.mjs)
improved from 27 to **128 of 128** exact matches on rectangles and pixels.
At `ed02fe7`, [parallel flex items](docs/issue-review.md#parallel-flex-items-in-columns)
raised both hosts to **445/526**. At `6daa9b4`, [breaks before tall items](docs/issue-review.md#keeping-the-start-of-a-tall-item-with-its-neighbor)
raised the [flex checks](docs/flex-fragmentation.tsv) to 254/294.
At `12b9fc6`, [spacing and painting at column edges](docs/issue-review.md#distributed-spacing-at-column-breaks)
raised that to 261/294. At [`3b1edb2`](docs/issue-review.md#flex-margins-and-positions-in-vertical-writing)
the count rose to 269. [Negative margins at forced breaks](docs/issue-review.md#negative-margins-at-forced-column-breaks)
brought it to 271/294 at `a20bb12`. At `5910335`,
[fixed flex heights and balanced columns](docs/issue-review.md#fixed-flex-heights-and-balanced-columns)
raised that to 275/294. At [`76691b2`](docs/issue-review.md#nested-flex-fragmentation)
the flex count rose to 279/294 and the column count to 448/526.
[Flex items with overflowing children](docs/issue-review.md#flex-items-with-overflowing-children)
brought the flex count to 282/294 at `f2e1825`. At `4a0a7ce`, [static positions after flex breaks](docs/issue-review.md#static-positions-after-flex-breaks)
raised the counts to 284/294 and 449/526. [Row alignment and narrow fragments](docs/issue-review.md#row-alignment-and-narrow-fragments)
at `58222eb` brought flex to 285/294 with columns at 449/526.
[Overflow inside fixed flex items](docs/issue-review.md#overflow-inside-fixed-flex-items)
at `addcda0` raised both counts to 286/294 and 450/526.
[Top margins within a flex row](docs/issue-review.md#top-margins-within-a-flex-row)
at `8645ab7` raised them to 287/294 and 451/526.
[Flex items at a column edge](docs/issue-review.md#flex-items-at-a-column-edge)
at `d18849e` brought flex to 291/294 and columns to 453/526.
[Wrapped columns and height limits](docs/issue-review.md#wrapped-columns-and-height-limits)
at `6552e32` brought flex to **294/294** and columns to 457/526.
[Positioned descendants in balanced columns](docs/issue-review.md#positioned-descendants-in-balanced-columns)
at `8e4d995` raised columns to 462/526.
[Nested column rows](docs/issue-review.md#nested-column-rows)
at `9b2444f` brought columns to 465/526.
[Tables across column breaks](docs/issue-review.md#tables-across-column-breaks)
at `65439f7` raised columns to 468/526.
[Nested column spanners](docs/issue-review.md#nested-column-spanners)
at `462f41d` brought columns to 475/526.
[Grid rows across columns](docs/issue-review.md#grid-rows-across-columns)
at `9b92efd` raised columns to 482/526.
[Grid Lanes across column breaks](docs/issue-review.md#grid-lanes-across-column-breaks)
at `61179dc` brought columns to 486/526.
[One-axis clipping](docs/issue-review.md#clipping-across-columns-and-svg-viewports)
at `d27cb43` raised columns to **489/526**. All 99 files in both selections
pass. Across the 721 distinct files, Goose improved from **559 to 684**
and Chromium 159 passed 673.
[#44](https://github.com/mewhhaha/goose-surf/issues/44) tracks 32 files
only Chromium passed, 5 shared misses and the remaining pagination work.
All **4,260** [direct layouts](test-engine-flex-columns.mjs) match Chromium
on rectangles and pixels. Grouped geometry checks cover 1,056 of those
layouts for faster diagnosis of wrapping, height limits, floats,
positioned descendants and nested columns.

At `5c3abb9` the [table and flexbox recheck](docs/issue-review.md#table-decoration)
passed all 386 original files from 18 groups. The print check now covers
foreground images supplied by CSS `content`.
The [CSS scope checks](docs/issue-review.md#css-functions-and-scope)
for #51 passed 251/251 on both hosts. At `dca6ca4`, [border shapes and overflow clips](docs/issue-review.md#border-shape-verification)
rose from 185/245 to **245/245** on native. Node passed all 245 too.
Both hosts passed 145 listed border files, all 64 shape files and
37 overflow clip files, with one file common to the first two groups.
[The #57 recheck](docs/issue-review.md#mask-and-backdrop-verification)
verified the backdrop repaint and kept two reference disagreements
visible. [#55](docs/issue-review.md#overflow-clip-margins) remains open
for [18 line-clamp files](#line-clamping-and-ellipses) and the other display cases.
[Cookie header views](docs/issue-review.md#network-header-views) now
match Chromium on the server echo check. Both hosts pass [all ten
header files](docs/issue-review.md#native-http-headers-and-framing) from #25.
[URL and socket controls](docs/issue-review.md#url-and-websocket-controls)
cover #35, including four proxy-dependent files whose permitted-port
controls still fail in all three browsers. The [observer comparison](docs/issue-review.md#intersection-observers-across-origins)
for #59 passed 149/149 on Node and 136/149 on native. A separate
[native run with two loopback sites](docs/issue-review.md#observer-verification-on-loopback)
passed 145/149. The two-port and nested three-origin checks passed on
both hosts and Chromium.
The [SVG and canvas review](docs/issue-review.md#svg-geometry-and-mathml)
passed 930/930 on both hosts at `7bcb5c0`. After the [canvas text fix](docs/issue-review.md#direction-and-joining-in-canvas-text)
at `99ab977`, native passed 930/930 and Node passed 929/930. The
font cache case remains order-dependent. Canvas widths now match
Chromium on 22/24 directional samples, up from 6/24. Vowel marks
and emoji ink remain under #62.
The [anchor positioning checks](docs/issue-review.md#anchor-positioning)
now pass 26/27 focused files and 198/200 with animations. The original 142
[positioning files](docs/position-area.tsv) improved from 54 passes
to 112 at `776df40`, 119 at `ee963d2` and 130 at `f6b3f53`. Including the [generated
element and popover tests](docs/issue-review.md#generated-elements-and-popover-anchors),
Goose passes 179/191 and Chromium passes 183/191. Issue #43 stays open
for the [12 remaining Goose failures](docs/issue-review.md#fallback-sizing-and-redisplay).
[Gzip and deflate](docs/issue-review.md#streaming-compression) now
avoid full window copies on each small write. The verified checks closed
[#94](https://github.com/mewhhaha/goose-surf/issues/94). At `75e0532`,
the [Brotli stream fix](docs/issue-review.md#brotli-on-the-native-host)
for [#105](https://github.com/mewhhaha/goose-surf/issues/105) raised
the native result from 11/35 to 35/35. Node passed all 37 files,
including two HTTPS files outside the native run.
The [dialog and binding checks](docs/issue-review.md#dialogs-and-web-idl)
cover #71 and #79. The [storage](docs/issue-review.md#indexeddb-and-cookie-store)
and [random value](docs/issue-review.md#css-random-values) checks cover
#34 and #49.
The [row benchmarks](docs/issue-review.md#row-filtering-and-replacement)
for #86 and #87 improved over alpha 1 in two runs. Replacement still
trailed Chromium by 0.63–0.79 ms. At `4b60983` the collected node count
after layout held at 487 from the second through the 24th batch.

Alpha 2 includes the [trial action fix](https://github.com/mewhhaha/goose-surf/issues/2).
Playwright can check whether a target is reachable without firing a click
or changing a checkbox. After the [source build](README.md#build-from-source),
check the native browser and a same-origin frame with

```sh
KITESURF_TEST_DEPS="$PWD/examples" KS_HOST=out/ks-serve node test/playwright-features.mjs trialActions
```

## Rendering and JavaScript after alpha 2

**How to read the scores.** Web Platform Tests (WPT) check each browser
against the assertions or reference page supplied by the test. A higher
count means more passes on that selection. To check Chromium parity,
we also compare the browsers’ geometry, pixels and API results directly.

For a typical rendering reference test, the same browser draws two
pages. One exercises the feature and the other builds the expected
picture another way. The runner compares those two screenshots. Both
browsers use the same pixel tolerances. The pinned Kitesurf runner
ignores a difference of one level per RGBA channel and honors larger
tolerances specified by the test. A pass can still hide a difference
between browsers if it affects both pages equally.

For example, [one Grid test](#absolutely-positioned-boxes) produced
identical pixels in both browsers, yet both failed against the reference.
In the [image decoder tests](#image-decoding), the two browsers decoded
the same AVIF bytes but drew slightly different colors. Only Goose
matched the expected blue in six HDR images.

The [runner](test/wpt-suite.mjs) reports Kitesurf's recorded expectations
only for files on its list. Additional files from the same WPT checkout
are marked `UNLISTED` and still have to pass. In the [audio comparison](#audio-encoders-and-decoders),
for example, both browsers ran 70 additional cases. The results say
nothing about how Kitesurf would perform on those cases.
Hardware support and browser flags can also change the result. In the
[frame upload tests](#video-frames-and-webgl), headless Chromium passed
zero of five with WebGL unavailable and four of five with SwiftShader.

### Same rendering tests in both browsers

The [Web Platform Tests](test/wpt-suite.mjs) supply the expected results.
For a visual test, each browser renders the test and its reference page.
The runner compares those two images within that browser. Other files
check assertions in JavaScript. For a measure of how closely Goose
matches Chromium, see the [direct comparison of screenshots and element
positions](#css-lists-and-direct-pixel-comparisons).

On [the same 2,808 files](docs/rendering-comparison.tsv), Goose Surf
`d1107fb` on the Node host passed **2,768**. We reused the pinned
Chromium 159 run with **2,414** passes. Each file gets one vote. WPT supplies
the assertions or the reference page that each browser must match.
The [direct comparisons](#comparing-line-breaks-directly) measure how
closely the browsers agree. Neither measure covers the whole web.

| First attempt | Files |
| --- | ---: |
| Both passed | 2,414 |
| Only Goose passed | 354 |
| Only Chromium passed | 0 |
| Neither passed | 40 |

One shared pass depends on the [canvas font cache](#canvas-text-and-the-font-cache).
[One-worker checks](docs/issue-review.md#nested-column-rows) reproduced
the same behavior in both browsers. They failed on the first visit and
passed when a previous page had loaded the font.

Of the 354 files only Goose passed, Chromium differed from a reference
image in 208. It failed assertions in 145 more and timed out in one.
The two [new Grid files](docs/issue-review.md#grid-lanes-auto-fit-and-scrollable-overflow)
pass in Chromium with experimental features enabled.
Related tests can give a feature a lot of weight. [CSS Lists](#css-lists-and-direct-pixel-comparisons)
accounted for 90 of those 354 files. [One test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-lists/counter-reset-reversed-display-none.html) asks a reversed CSS counter to number
four rows. One row is hidden and another has no box. Its
[reference page](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-lists/counter-reset-reversed-display-none-ref.html) prints **3** and **1** using fixed labels. Goose matched it byte for byte.
Chromium differed on 218 of 480,000 pixels. A separate check showed that Goose
accepted `counter-reset: reversed(foo)` and Chromium discarded it.
Both browsers repeated their results on three reversed counter tests.

#### How a rendering test earns a pass

The links below open the original 800 × 600 screenshots. Compare
across a row to check a WPT result. Compare down the test column
to see whether the browsers drew the same page.

| Test | Browser | Test screenshot | Reference screenshot | Differing pixels within this browser |
| --- | --- | --- | --- | ---: |
| Reversed list | Goose | [3 and 1](docs/rendering-examples/counter-reset-reversed-display-none/goose.png) | [3 and 1](docs/rendering-examples/counter-reset-reversed-display-none/goose-ref.png) | 0 |
| Reversed list | Chromium | [−1 and −3](docs/rendering-examples/counter-reset-reversed-display-none/chromium.png) | [3 and 1](docs/rendering-examples/counter-reset-reversed-display-none/chromium-ref.png) | 218 |
| Line breaking | Goose | [Test](docs/rendering-examples/line-break-anywhere-001/goose.png) | [Reference](docs/rendering-examples/line-break-anywhere-001/goose-ref.png) | 0 |
| Line breaking | Chromium | [Test](docs/rendering-examples/line-break-anywhere-001/chromium.png) | [Reference](docs/rendering-examples/line-break-anywhere-001/chromium-ref.png) | 0 |

In the [line-break check](docs/line-break-references.tsv), all 2,600
pixels that differed between browsers were in the instructions, in
rows 18 through 33 counting from zero. The green rectangle begins
at row 50. It matched exactly, even though only one of 22 character
rectangles behind it matched. The test checks whether any red ink
escapes the green cover.

To save the same screenshots in `out/rendering-examples/`, use the
pinned WPT checkout and set `CHROMIUM` to the headless shell.

```sh
KS_HOST=out/ks-serve node test/rendering-references.mjs --lists --save=counter-reset-reversed-display-none.html
KS_HOST=out/ks-serve node test/rendering-references.mjs --line-break --save=line-break-anywhere-001.html
```

The runner still checks the full selection. It writes the table to
standard output and reports the bounds of the between-browser pixel
differences on standard error.

#### Test selection and settings

The [runner](test/wpt-suite.mjs) gives both browsers the same files,
including tests Kitesurf expects to fail. It uses the Goose Node host
with touch enabled and Chromium's headless shell with its default input
settings. The Kitesurf column shows its recorded expectations. Of 1,983 expected
passes, Goose matched 1,979 and Chromium matched 1,867. The [historical
table](docs/rendering-checks.tsv) follows 131 cases selected because
Goose had trouble with them. The full comparison includes the other
2,677 cases too. The only change since `4532a7f` was the
[canvas font test](docs/issue-review.md#nested-column-breaks). Chromium
passed it in the recorded run and failed it on a separate cold visit.
The [ruby layout checks](#live-ruby-layout-checks) are separate from this set.

- [Positioning](https://github.com/mewhhaha/goose-surf/issues/40) passed
  **274 of 274** files at `6f62365`. When a block interrupts an inline
  across columns, the outer text fragments now determine the containing
  block. Clicks in the gutter miss the element, including after a resize
  or a direction change. All 144 vertical positions still matched Chromium.
  Four of 32 additional combinations differed when a third column formed
  in vertical writing. Chromium extended the first piece 20 px past the
  column edge when the positioned child came last. The original issue
  covers 32 files, including one CSSOM View case. Of those, 31 passed.
  The tentative subpixel test expects vertical scrolling even though the
  container has auto height and its child fits. It also expects 44.9 px
  horizontally. Goose returns 44.90625 px and Chromium returns 45 px.
- [Lists](https://github.com/mewhhaha/goose-surf/issues/47) passed **183
  of 184** files at `a4f3296`. Closing borders now stay on the line before
  a soft break. Measuring and placing inline edges on the same 1/64 px
  boundary cleared the inline list and bidirectional marker references.
- [Grid](https://github.com/mewhhaha/goose-surf/issues/37) passed **877 of
  888** files. The [baseline checks](#grid-baseline-alignment) cover
  another 42 pairs of items. The [geometry suite](test-engine-grid.mjs) compares
  `self-start` and `self-end` in five writing modes with both directions
  on the container and child. **200 of 200** item rectangles matched
  Chromium, up from 120. In `grid-item-mixed-baseline-001.html` both
  browsers place the horizontal right-to-left item at x = 3 px and the
  reference places it at 60 px. Goose previously used 73 px. The file
  still fails and the pixel difference rose from 528 to 1,584.

Six anonymous table cases now match their reference images byte for byte.
Rounding each cell's intrinsic width up to 1/64 px had shifted later glyphs
relative to the same text on a single line. Keeping the measured width through column
sizing brings [#39](https://github.com/mewhhaha/goose-surf/issues/39)
to 370 of 370 in `/css/CSS2/tables/`. A separate run passed all 21
`/css/css-tables/` files.

A separate paired check of the scripted 500-row workload measured
12.53 ms before the table fix and 12.69 ms after (20 trials each).
The middle halves overlapped at 12.08–12.81 ms and 11.89–12.94 ms.
These timings support no clear speed change.

The gain from `ffafadf` to `02e245b` was 43 files, including Grid fragmentation,
font-relative clips, SVG filters and SVG interfaces.

The table tracks 131 files across eight Goose builds through `5957372`.
The other 2,677 files passed on all eight builds. Since `8256e85` (2,679 passes),
87 files started passing, including eight table tests where the runner
now checks a second permitted reference at the same pixel thresholds.
One file stopped passing. Goose and Chromium 159 resume the outer counter
at 3 in `counter-list-item-2.html`, while the reference expects 2.2.

At `47938b7`, **43 files did not pass** across 15 trackers. There were 39 failures, three
errors and one timeout. The largest groups are print
([#44](https://github.com/mewhhaha/goose-surf/issues/44), 14), Grid
([#36](https://github.com/mewhhaha/goose-surf/issues/36) and
[#37](https://github.com/mewhhaha/goose-surf/issues/37), 11) and CSSOM,
syntax and Typed OM ([#52](https://github.com/mewhhaha/goose-surf/issues/52), 5).

Chromium alone passed `tab-size-inheritance-001.html` in the paired run.
The `5c3abb9 Node` column records a separate run.
It passed **2,764/2,808** on the first attempt. Only the canvas font test
changed from pass to fail. Both Goose hosts and Chromium failed it on a
fresh visit and passed with the font cached. The rerun keeps the failure.
At `dca6ca4`, the Node host repeated the original pass list exactly
(2,765/2,808). That includes the font test, which remains sensitive
to the cache. None of the 60 newly passing border and overflow cases
are in this selection.
At `5f596cd`, the first attempt repeated the `5c3abb9` result
(2,764/2,808). The [separate canvas run](docs/issue-review.md#line-clamp-layout)
passed all 113 text files, including the font case.

At `747348f`, `f230114` and `4532a7f` the [screen check](docs/issue-review.md#trimming-at-column-breaks)
had the same 42 misses as `263f373`. The only change since `16aa82b`
was a pass on the cache-sensitive canvas font test.

At `16aa82b` the screen run had **43 misses** with 39 failures,
three errors and a timeout. The [canvas font case](docs/issue-review.md#nested-lines-and-text-trimming)
was the only change. It also failed on a cold visit in Chromium 159
and the preceding Goose build.

At `263f373` the screen run had **42 misses** with 38 failures,
three errors and a timeout. The tab case now passes with the default
fonts. The canvas font case passed in this run and remains sensitive
to the cache. See the [client comparison](docs/issue-review.md#browser-font-defaults-and-line-wrapping)
for the separate wrapping result that lost a pass.

In the original tab test, both engines put the square 50 px from the left edge of the text block.
Puppeteer's Chromium used Liberation
Mono and placed it one pixel higher. Playwright's Chromium and Goose used
Noto Sans Mono and matched on baseline, line height and tab advance at
11 font sizes. A shared failure can have different causes in each browser.

For example, the pinned `mask-valid.sub.html` omits `mask-border-mode`
from the properties reset by `mask`. Goose resets it and fails two
assertions about unrelated longhands. The separate
`mask-shorthand-subproperties-reset.html` explicitly requires that reset
and passed all 14 assertions. Chromium failed the first file on other
mask border properties. Both files keep their measured results
([#57](https://github.com/mewhhaha/goose-surf/issues/57)).

- Two tests expect `invert` as an outline color. The pinned
  `outline-color-invalid.html` and `outline-invalid.html` require
  rejecting it. Both engines pass those invalid-value tests and fail
  `canonical-order-outline-sub-properties-001.html` and `serialize-values.html`
  ([#55](https://github.com/mewhhaha/goose-surf/issues/55),
  [#52](https://github.com/mewhhaha/goose-surf/issues/52)).
- The three errors occur in the pinned tests. A missing comma joins two
  ranges in `non-ascii-codepoints.html`. The Typed OM helper rejects
  `<position>` for both background and object position.
- The timeout is a reference page run on its own. Its matching test,
  `add-background-attachment-fixed-during-smooth-scroll.html`, passed
  a separate check with a byte-identical screenshot.
- Across the four `grid-item-content-baseline` references, the number
  of differing pixels fell from 46,670 to 8,456 at `0447fc0`. Vertical
  blocks now stack lines in their own direction inside an opposing grid.
  In the first file, 109 of 126 Grid and span rectangles matched the
  reference, up from 99 (800 × 600, Ahem, rounded to 0.01 px). Chromium
  159 matched 14. In the first remaining difference, the glyphs agree
  but the 57 px item reaches the start edge and the 54 px reference
  leaves a 3 px gap. All four files still fail.

The [overflow fix](https://github.com/mewhhaha/goose-surf/issues/50)
resolves `overflow: var(--axes)` on the same pass as its longhands.
The SVG presentation test went from 12 to 11 failed assertions.
[Options and groups](https://github.com/mewhhaha/goose-surf/issues/70)
now keep the list box's inner width when a long option overflows.
The default style check went from 36 to 33 failed assertions. The
315-file check of CSS variables, overflow, widgets, select elements
and form controls kept all 312 previous passes.

The native and Node hosts at `3b40ac7` each passed all 304 Playwright
feature checks with `KS_WEBGL2=1`. The `compressionStreaming` test that timed out at
`6080d40` finished within the same 15-second limit on both hosts.
Both hosts passed
[page selectors](#printed-pages),
[permission controls](#permission-controls),
[worker waits](#worker-waits) and [nested frames](#nested-frames-and-document-domains).
All 28 rendering suites passed against Chromium at `a4f3296`. The expanded Grid suite passed
all 43 fixtures at `5162d03`. The [paired JavaScript trials](docs/benchmarks.md#javascript-interpreter-comparison)
show where the faster interpreter helped and how much memory it used.

The SVG interface check went from 1,423 to **1,685 of 1,685** assertions.
The `svgInterfaces` feature check covers live language lists, rectangular
enclosure, selection across characters and timed opacity changes on a
paused SVG clock. Enclosure checks use bounding boxes. A shadow animation
copies the source timing and effect when created and does not mirror later
changes.

**SVG animation and length APIs** passed all **206 additional
[files](docs/svg-animation-checks.tsv)** at `043bb5a`, up from 167 at
`f0eb5a0`. These files are outside the 2,808 above. Chromium 159 passed
194 on the same checkout. The case list records both outcomes for every
file, including the 12 where the reference browser missed a WPT assertion.

| Group | `bca225a` | `f0eb5a0` | `043bb5a` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| Geometry, paint and timing | 106/107 | 106/107 | 107/107 | 107/107 |
| Marker orientation and angles | 1/15 | 15/15 | 15/15 | 12/15 |
| Lengths | 16/29 | 29/29 | 29/29 | 27/29 |
| Motion paths | 1/28 | 1/28 | 28/28 | 22/28 |
| Timing dependencies | 4/9 | 4/9 | 9/9 | 8/9 |
| Transforms | 3/7 | 3/7 | 7/7 | 7/7 |
| Point lists | 3/5 | 3/5 | 5/5 | 5/5 |
| Other additive types | 6/6 | 6/6 | 6/6 | 6/6 |

The original geometry selection rose from 9 to 81 of 81. All 27 paint
and timing files passed. One file belongs to both groups and counts once
in the first row. A dash in the earliest column of the case list means
the file was outside that geometry baseline.

The SVG clock drives lengths, text positions, class selectors and paint
through repeats, pauses and backward seeks. The feature checks compare
glyph positions, hit targets, captured pixels and underlying style with
Chromium. A live check ran two 250 ms iterations. Both browsers
delivered a repeat event followed by an end event and froze at x = 100.

Marker angles now reflect the authored orientation, including unit
conversions during playback. Lengths use the CSS font and viewport
metrics. Negative dimensions retain the written attribute and fall back
to the element's default length. Chromium disagreed with the pinned tests
on two auto-start-reverse cases, angle unit changes, detached lengths
and invalid dimensions. These API checks do not verify marker pixels.

[Motion paths and timing](https://github.com/mewhhaha/goose-surf/issues/58)
now use the same path geometry as SVG drawing. The timing checks cover
chained starts, dependent stops, cycles and escaped IDs. Chromium missed
six motion files covering referenced shapes, a base URL and a fixed angle,
plus the timing overflow case.

[Geometry and transforms](https://github.com/mewhhaha/goose-surf/issues/60)
now expose separate base and animated lists. In
`additive-type-by-animation.html` the convolution divisor reaches 28.75
halfway through while the base stays at 37.5. The three new Playwright
checks compare captured pixels, coordinates and hit targets with Chromium
after a route change, during a polygon and gradient animation, and while
zooming a filtered shape. The pattern transform file only checks the DOM list.
At `043bb5a`, both engines reported translations of 0 and 10 px but only
Chromium painted the stripes. The `svgPatternPaint` feature check now
compares stripe pixels and a gradient stroke before and after the
translation and on a backward seek.

At `043bb5a` all nine SVG sizing fixtures matched Chromium for geometry
and viewport pixels. All 17 SVG text fixtures matched within 1/16 CSS px
or degree. The related SVG, CSS and animation run passed **440 of 443**
files. The three failures retained the same assertion counts as before.
They cover SVG presentation attributes (11), the animation timeline IDL
(1) and the mask shorthand (2). The 69-file SVG and presentation subset
still passes 68 files.

**SVG paint** passed **45 of 45** [reference tests](docs/svg-paint-checks.tsv)
at `263fab3`. Chromium 159 also passed all 45. One file,
`viewBox-zero-disables-rendering-pattern.svg`, also appears in the main
rendering suite. None overlap the 206 animation and length checks.

| Selection | `043bb5a` | `b689caf` | `263fab3` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| Files containing patterns | 13/26 | 25/26 | 26/26 | 26/26 |
| Non-scaling strokes | 6/15 | 12/15 | 15/15 | 15/15 |
| Context paint | 3/7 | 6/7 | 7/7 | 7/7 |

Three files appear in two rows. A pattern renders once per shape paint
into a transparent tile. Each axis is capped at 2,048 pixels, or 1,024
for nested tiles. Very large patterns can lose detail when resampled.
Fills and strokes resolve their own transforms. Shapes inside
`<use>` and nested markers can share a gradient in the referencing
element’s coordinates.

Embedded SVG images now draw directly into the parent viewport. A
non-scaling stroke stays the same width when the image stretches.
In `non-scaling-stroke-003.html`, the inner SVG now scales around the
specified center and the rectangle starts at 0 instead of −50 px.
The `svgEmbeddedDrawing` and `svgMarkerPaint` feature checks compare
pixels after changing the aspect ratio, removing an image source and
recoloring a path with a marker. The `svgImageSubresources` check
confirms both browsers display an inline image without requesting an
external image or script. Chromium shows a broken-image icon for the
blocked image. Goose leaves the space blank. Inline image nesting stops
after eight levels.

All 206 SVG animation files still passed. The related SVG, CSS and
animation checks passed 163 of 165 files, unchanged. All 9 sizing, 17 text, 23 filter
and 20 object-position fixtures matched Chromium within their existing
tolerances.

**SVG resources** passed **67 of 73** [reference tests](docs/svg-resource-checks.tsv)
at `bf09309`, up from 26 at `b689caf`. Chromium 159 passed 65.
Seven files overlap the paint selection. Two are in the main rendering
suite and both still pass. Across the two SVG selections, Goose passed
**105 of 111 distinct files**, up from 63. Of those files, 43 started
passing and one stopped passing. Chromium passed 103. The wider
selection covers markers, embedded SVG images and conditional
processing attributes from the pinned SVG tree.

- Five `preserveAspectRatio` references failed in both browsers. A direct
  comparison of the five 800 × 600 screenshots found zero differing
  RGB pixels between Goose and Chromium.
- One earlier pass was lost. Goose previously skipped the markers on
  both sides of `marker-005.svg`. The reference adds a second purple
  rectangle inside `amarkerStart`. Goose now differs from the reference
  at 20 pixels and Chromium at 668. Both failures remain recorded.
- Goose passed `marker-006.svg` and `marker-path-023.svg`. Chromium
  differed at 94 and 2,557 pixels respectively.
- Both browsers now pass `requiredextensions-xhtml.tentative.svg`.
  The selected XHTML branch gets a CSS layout inside the SVG viewport.

**HTML inside SVG** passed **28 of 29** [reference tests](docs/svg-foreign-object-checks.tsv)
at `53d234b`, up from 10 at `263fab3`. Chromium 159 passed 25. Goose
passed all 25 plus three more. The selection shares one file with the
73 above and none with the 2,808.

Goose paints HTML children at the position of their `foreignObject`
in SVG drawing order. The `svgForeignObject` check verifies the overlap
with a rectangle, resizes the viewport and clicks an overflowing child.
The `svgViewportPan` check compares pixels, hit targets and coordinates
after changing `currentTranslate` and `currentScale`. Painting stops at
16 nested HTML contexts. The layout belongs to the source element, so
multiple uses of one SVG at different viewport sizes may still disagree.

**Compositing and geometry** improved from **134 to 192 of 202** distinct
files across the 29 above and [two more selections](docs/compositing-checks.tsv).
Two files occur in both the HTML and blend selections. Only
`mask-valid.sub.html` also appears in the main rendering suite.

| Selection | `263fab3` | `bf09309` | `53d234b` | `7c82fbd` | `cbb87a4` | `abba8c7` | Chromium 159 |
|---|---:|---:|---:|---:|---:|---:|---:|
| HTML inside SVG | 10/29 | 28/29 | 28/29 | 28/29 | 28/29 | 28/29 | 25/29 |
| Blending and isolation | 51/63 | 62/63 | 62/63 | 62/63 | 62/63 | 62/63 | 40/63 |
| Related masks, compositing and SVG APIs | 74/112 | 95/112 | 98/112 | 101/112 | 102/112 | 103/112 | 98/112 |

Goose clips each shape before combining it with its siblings. SVG lengths
keep their fractional precision until they reach device coordinates.
This fixed all 11 nested clip and panning references. Page backgrounds
now participate in root opacity and filters, taking those tests from
6/9 to 9/9. Affected pages repaint the full canvas when the root effect
is active. The `rootEffects` check verifies toggling effects on both
propagated body backgrounds and explicit root backgrounds.

At `7c82fbd`, [SVG geometry](https://github.com/mewhhaha/goose-surf/issues/60)
uses the transform chain from painting for screen coordinates. The
padding, transform and empty viewport checks now pass. The 2D matrix
handles rotation and scale. Perspective still uses a bounding rectangle.
The [mask compositor](https://github.com/mewhhaha/goose-surf/issues/57)
combines SVG masks and CSS images on the same shape. CSS image tiles use
nearest-neighbor sampling with a limit of 3,072 pixels on the longer side.

- [Video blending](https://github.com/mewhhaha/goose-surf/issues/73)
  passes with the optional OpenH264 module at `abba8c7`. Goose now
  passes all 163 files that Chromium 159 passed in this selection.
  Both browsers paused the autoplaying clip at time zero with a decoded
  480 × 352 frame. At (30, 90) both showed blue in the blended case
  and white in the reference. Goose previously showed yellow in both.
- Seven files fail in both browsers. For `display-none-mask.html`,
  each browser differs from the reference at 80,000 pixels. Goose
  and Chromium produced identical 800 × 600 RGB images on the test
  and on its reference. All 20 direct mask samples agreed.
  Three additional test-plan documents timed out in both browsers.
- Goose alone passed 29 files. For example, `use-foreignObject.html`
  shows a green square in Goose and a red one in Chromium. The results
  record each browser against the supplied reference. Passing the same
  reference does not guarantee identical screenshots.

At `cbb87a4`, SVG images use the same intrinsic size for painting, bounds,
hit testing and computed dimensions. With only a height of 20 px, a
2∶1 image now reports its painted width of 40 px. Setting the width to
zero removes both the pixels and the hit target. The `svgImageSize`
check covers PNG and SVG sources. Both browsers agree on those checks.
Chromium still fails other assertions in `SVGGraphicsElement.getBBox-03.html`
about shapes with negative sizes.

**Local video and timed text** passed **42 of 43** [media and WebVTT
files](docs/media-checks.tsv), up from 41. Chromium 159 passed 38.
These 43 files are separate from the video blend check. Goose now
updates the same active cue list as playback advances and as scripts
add cues. The remaining `canPlayType.html` file still counts as a
failure. At `3b40ac7` Goose passed 25 assertions, up from 23 with the
addition of AVC Main and High. It lacked 35 optional codec preconditions.
Chromium passed 54, lacked five preconditions and
failed one 3GPP assertion. Its active cue and cue list tests timed out.

The [local playback check](test/video-playback.mjs) uses a worker import
and a real WebVTT response. Both browsers fell back from a truncated
source, advanced the clock, fired cue events, displayed the green frame
at 15 seconds and reproduced the initial blue frame after seeking back.
Both reached the end and rejected invalid data. The packed Goose runtime
also reported no support after the optional module was removed.

At `3a1678e`, [local VP8 and VP9 WebM playback](docs/issue-review.md#local-video-and-recorded-pages)
matched Chromium 159 on frame colors and seeking. Both hosts passed
42 of 43 media files. The remaining codec check passed 32 assertions
and lacked 28 optional preconditions. Of the original 19 files, 17
passed on Node. Web Audio still lacks `AudioContext`.

The [Baseline AVC reader](docs/native.md#local-video) grew the installed
runtime by 22,216 bytes over `cbb87a4`. OpenH264 added 1.62 MiB of
linked libraries. A streaming demuxer with audio and presentation
timestamps could support longer clips and reordered frames. That
requires buffering, synchronization and additional codecs. On this
machine the system FFmpeg decoder, demuxer and scaling libraries would
add an estimated 131.83 MiB including dependencies. They are outside the
measured runtime. [Issue 73](https://github.com/mewhhaha/goose-surf/issues/73)
tracks the remaining media work.

**SVG path animation** passed all 30 [path files](docs/svg-path-checks.tsv)
in Goose at `7c82fbd` and `abba8c7`, and in Chromium 159. The previous 29 passes at `53d234b`
overstated coverage. The test helper compared two computed paths that
could both read as `none`. Exposing path data before adding animation
reduced that count to 9. The [animation engine](https://github.com/mewhhaha/goose-surf/issues/58)
now resolves relative coordinates, interpolates matching commands and
switches between incompatible paths at the halfway point. The
`svgPathAnimation` feature check verifies length, bounds and pixels at
three times and after seeking back to zero. `svgPaintCascade` checks
a gradient override, combined masks and a CSS rule that hides a path.

The same list includes 12 related files. Video blending brought Goose
from 8 to 9 passes, matching Chromium. Both missed three `white-space`
presentation attribute tests. Four path
files overlap the 206 animation tests and four related files overlap
the 202 compositing tests. None overlap the 2,808-file suite.

To reproduce a selection with the pinned WPT checkout, set `CHROMIUM`
to the Chromium executable. The default runs the animation selection.
For a different selection set `CASES` to `docs/svg-paint-checks.tsv`,
`docs/svg-resource-checks.tsv`, `docs/svg-foreign-object-checks.tsv`,
`docs/compositing-checks.tsv`, `docs/media-checks.tsv` or `docs/svg-path-checks.tsv`.

```sh
python3 -c 'import csv,json,sys
with open(sys.argv[1]) as f:
    print(json.dumps([row["path"] for row in csv.DictReader(f, delimiter="\t")]))' \
    "${CASES:-docs/svg-animation-checks.tsv}" > out/svg-tests.json
(
export TESTS=out/svg-tests.json ONCE=1 WORKERS=4 TIMEOUT=31000 VERIFY_MANIFEST=1
KS_HOST=out/ks-serve RESULTS=out/svg-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/svg-chromium.json node test/wpt-suite.mjs --list --chromium
)
```

Canvas now computes glyph advances once for caret placement and selection.
All 64 assertions in the two tentative TextMetrics tests passed. A focused
1,280-character check took a median **3.1 ms** at `d09afd8`, down from
**521.2 ms** at `f34e22e`. Both returned index 524 and a rounded width of
11,913 px. This measures two calls on a previously measured string. To
repeat it, run this in the page and take the median of the three 128 rows.

```js
const ctx = document.createElement('canvas').getContext('2d')
ctx.font = '18px sans-serif'
const samples = [16, 64, 128, 64, 128, 64, 128].map(n => {
  const m = ctx.measureText('Goose 123 '.repeat(n))
  const start = performance.now()
  const index = m.getIndexFromOffset(m.width * 0.41)
  const width = m.getSelectionRects(0, n * 10)[0].width
  return [n, index, Math.round(width), performance.now() - start]
})
console.table(samples)
```

To repeat the [full comparison](docs/rendering-comparison.tsv), use the
[pinned WPT setup](#web-platform-baseline) and set `CHROMIUM` to the
reference executable. The runner reports a nonzero exit status for
misses. Keep both result files, including all failures and timeouts.

```sh
(
export KS_HOST= ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
set -- \
  /html/canvas/element/text/ /html/canvas/element/fill-and-stroke-styles/ \
  /svg/ /css/CSS2/normal-flow/ /css/CSS2/tables/ /css/css-lists/ \
  /css/css-position/ /css/css-grid/ /css/css-text/ /css/css-ui/ \
  /css/css-break/ /css/css-borders/ /css/css-backgrounds/ \
  $(tail -n +2 docs/rendering-checks.tsv | cut -f1)
RESULTS="$PWD/out/rendering-chromium.json" node test/wpt-suite.mjs --chromium --list "$@"
RESULTS="$PWD/out/rendering-checks.json" node test/wpt-suite.mjs --list "$@"
)
```

### CSS Lists and direct pixel comparisons

Of the 184 CSS Lists files, 158 have a visual reference. The other
26 use assertions. Goose alone passed 84 visual tests and six assertion
tests. Of those 84, 60 use reversed numbering. There are 27 with
`<ol reversed>` alone, 18 with `counter-reset: reversed(...)` alone
and 15 with both. These counts describe the fixtures. Individual
failures can also involve other features.

The [direct comparison](docs/list-references.tsv) used native Goose
`ecadaf5` and headless Chromium 159. Each browser drew all 158 tests
and their references at 800 × 600. Within each browser, the results
agreed with the [screen run](docs/rendering-comparison.tsv) on every
file. Both passed 73 pairs and both missed `counter-list-item-2.html`
([#47](https://github.com/mewhhaha/goose-surf/issues/47)).

Across browsers, all 158 test images and all 158 reference images
differed. On the [previous build](https://github.com/mewhhaha/goose-surf/blob/c777849/docs/list-references.tsv)
all measured element rectangles matched on 126 test pages and 140
references. They now match on **131 test pages and 145 references**.
Of the 73 pairs both browsers passed, 69 now match on every measured
test rectangle, up from 64. The 27 remaining differences stay under
[#47](https://github.com/mewhhaha/goose-surf/issues/47).

Three pages gained a match when empty inline fragments stopped enlarging
element bounds. A fourth gained a match when the space after an inside
bullet stopped adding 4 px. On the fifth, a 16 px marker image now
raises the first line from 18 to 20 px. The layout and both screen and
PDF painters use the image dimensions. A separate probe of nine marker
styles with four whitespace variants matched Chromium on text offsets
and line height in 36 of 36 cases, up from 16. The
[feature checks](test/playwright-features.mjs) cover split inline bounds,
nonbreaking spaces, image loading after layout and the marker pixels.

We also tried rounding every inline boundary up to 1/64 px. The number
of matching positions and widths rose from 96 to 206 of 256 elements
in a monospace probe. Only one more of the 32 original problem pages
matched on every rectangle. Four existing reference matches broke,
including lower Greek markers and inline tables. We discarded that
change. The next step is to compare rounding at text run boundaries
and intrinsic table sizing separately.

In [list-marker-alignment.html](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-lists/list-marker-alignment.html),
each browser matched its own reference exactly at the comparison
threshold. Both placed the two 16 × 17 px text ranges at (48, 24) and
(48, 42). The screenshots differed at 233 pixels. In a separate probe,
hiding the marker left 210 differing pixels. Disabling LCD text in
Chromium on the original page reduced 233 to 199. Text rasterization
explains part of the difference.

The first two pixel columns compare each browser with its own reference.
The next two compare the test images across browsers, then the reference
images across browsers. A pixel counts if any RGB channel differs by more
than one level. These diagnostic counts precede any per-test allowance.
The last two columns compare the bounding rectangles of the body and its
descendant elements in document order, including their tag names. Markers
and generated text have no separate element rectangle. A dash means the
lists could not be paired.

Use the same pinned checkout and browser setup as the Grid check below.

```sh
node test/rendering-references.mjs --lists > out/list-references.tsv
diff -u docs/list-references.tsv out/list-references.tsv
```

### Last-line alignment and justification

At `263f373`, both hosts passed [all 24 original #45 files](docs/first-line-rechecks.tsv).
The [expanded line checks](docs/issue-review.md#browser-font-defaults-and-line-wrapping)
reached **836/859**. This includes 102/103 alignment files and 712/734
text layout files. The selections overlap.

Native Goose reached **102 of [103 files](docs/text-alignment.tsv)** at `fdce47e`, up from 64. Builds `c8648ea`, `20cb7bd`, `4d250ad`, `7e7cb4f`, `09a7f14`, `464591e`, `5e07218`, `f9543fa`, `98cc14a` and `47938b7` kept the same passes.
Chromium 159 passed 80. The browsers both passed 79, only Goose passed 23
and only Chromium passed one. All 64 earlier passes held. The gain includes
27 of the 28 cases where only Chromium had passed. Nine files overlap the
2,808 screen tests. All nine already passed in Goose.

Goose now handles inherited `text-align-last`, including forced breaks.
It distributes extra space between adjacent ideographs and leaves spaces
before a preserved tab alone. Text areas use the same spacing for painting,
selection and caret placement.

The [direct check](test/text-alignment.mjs) compares computed alignment and
character rectangles with Chromium. All 84 combinations of text direction,
line ending and alignment matched, as did a Japanese example. Another four
checks use explicit declarations in Chromium to model `justify-all`,
`text-align-all` and the physical edge of a parent after direction changes.
Those four check layout against equivalent styles. They do not measure
whether the browsers parse the same syntax. Four text areas matched in
painted cells, scroll dimensions and 32 caret positions.

[Issue #45](https://github.com/mewhhaha/goose-surf/issues/45) still covers
`text-align-last-justify-block-in-inline.html`. The first line matched.
The next two contained single words with no gaps to expand. Goose centered
them following the [CSS Text justification fallback](https://drafts.csswg.org/css-text-3/#justify-algos).
Chromium and the reference aligned them to the start. Goose differed from
its reference by 4,000 pixels, Chromium by zero. A second test,
`text-align-last-empty-inline.html`, explicitly checks centering when
there are no gaps. Goose passed it and Chromium failed it.

An initial run shared a fixture server with a Grid job and had two timeouts.
The runner now queues Linux jobs that share the WPT ports. The table uses
a new run of the entire group with the same 31-second limit and no retries.

```sh
# Set CHROMIUM to the pinned headless shell and KITESURF_TEST_DEPS to the client install.
KS_HOST=out/ks-serve node test/text-alignment.mjs --fixtures
python3 -c 'import json; print(json.dumps([row.split("\t")[0] for row in open("docs/text-alignment.tsv").readlines()[1:]]))' > out/alignment-files.json
(
  export TESTS="$PWD/out/alignment-files.json" VERIFY_MANIFEST=1 ONCE=1 WORKERS=2 TIMEOUT=31000
  KS_HOST=out/ks-serve RESULTS=out/align-goose.json node test/wpt-suite.mjs --list
  KS_HOST= RESULTS=out/align-chromium.json node test/wpt-suite.mjs --chromium --list
)
```

### Hyphenation and white space

The [text layout results](docs/text-layout.tsv) compare native Linux
builds against the assertions and visual references supplied by WPT.
Chromium 159 ran the same 734 files. Thirteen also appear in the 2,808
screen tests above. The white-space group includes 485 layout files
and 12 hyphenation parsing files. The wrapping group covers 89 `word-break` and 58
`overflow-wrap` files.

| First attempt | Goose `b45a258` | Goose `9db1d92` | Goose `1f641cc` | Goose `1931238` | Goose `a46dfdc` | Goose `82aefdc` | Goose `fdce47e` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hyphenation | 48/48 | 48/48 | 48/48 | 48/48 | 48/48 | 48/48 | 48/48 | 40/48 |
| White space and parsing | 351/497 | 412/497 | 432/497 | 432/497 | 455/497 | 480/497 | 482/497 | 234/497 |
| `line-break: anywhere` | 42/42 | 42/42 | 42/42 | 42/42 | 42/42 | 42/42 | 42/42 | 14/42 |
| Word and overflow wrapping | 112/147 | 112/147 | 112/147 | 140/147 | 140/147 | 140/147 | 140/147 | 96/147 |
| Total | 553/734 | 614/734 | 634/734 | 662/734 | 685/734 | 710/734 | 712/734 | 384/734 |

Builds `c8648ea`, `20cb7bd`, `4d250ad`, `7e7cb4f`, `09a7f14`, `464591e`, `5e07218`, `f9543fa`, `98cc14a` and `47938b7` retained all 712 passes from `fdce47e`. Both browsers passed 381 files,
Goose alone passed 331, Chromium alone passed three and both missed 19.
The [alignment changes](#last-line-alignment-and-justification) fixed
`textarea-pre-wrap-014.html` and `white-space-pre-wrap-justify-004.html` in
this group. Both are outside the 103 dedicated alignment tests.
[Issue #45](https://github.com/mewhhaha/goose-surf/issues/45) tracks
the remaining 15 white space cases and seven wrapping cases.

#### Trimming and hanging spaces

At `82aefdc`, all 25 gains were on tests Chromium 159 also missed. The biggest
group is `white-space-trim`, which that version of Chromium does
not support. Goose passed **20 of 20** layout files, up from one.
The browser used to accept the property but drop its value before
layout. It now trims spaces before measuring and wrapping lines.
A block keeps indentation after the last leading newline. An inline
can discard spaces at its inner edges without changing the text node.

The [direct check](test/white-space-layout.mjs) compares eight live
style changes with equivalent text spaced by hand in Chromium.
The measured widths, heights and text ranges agreed in every state.
The check also verifies computed styles in Goose, including the
effect of `!important`, custom properties and inheritance.
In a separate [22-file parsing check](docs/text-parsing.tsv), Goose
passed all 22 and Chromium passed 18. These files are outside the
734-file table.

Six more references now match. Three cover visible Ogham marks
at the end of a line. Three cover Unicode separators and preserved
spaces that extend beyond the line. The [CSS Text rules](https://drafts.csswg.org/css-text-3/#white-space-phase-2)
distinguish removing a trailing character from keeping it visible
without shifting the rest of the line.

In `trailing-other-space-separators-001`, `003` and `004`, the
reference paints a green block. The test paints green inline
backgrounds over red blocks. Goose covered all the red but painted
128 extra green pixels one row above the reference. Chromium differed
at 2,159 pixels, including 2,032 red pixels. Both browsers failed all
three tests. Run the fixture check below to see the pixel counts.

#### Spaces, tabs and text direction

At `a46dfdc` Goose gained 23 passes, including 18 files that previously passed
only in Chromium. A space hanging off a wrapped line still has a
text range, but no longer widens the scroll area. Tab stops are
measured from the block edge even when a float narrows one line.
Textareas keep the direction of each run across soft breaks.

The [direct comparison](test/white-space-layout.mjs) measures text
and scrolling in the same examples in both browsers. It samples
the center of each cell to check where the letters actually appear.

| Comparison | Goose `1931238` | Goose `a46dfdc` | Chromium 159 |
| --- | ---: | ---: | ---: |
| RTL blocks and textareas matching Chromium | 10/48 | 48/48 | 48/48 |
| Tab positions matching Chromium as a float changes width | 3/8 | 8/8 | 8/8 |
| Scroll width with eight trailing spaces | 220 px | 100 px | 100 px |
| Seven Latin, Arabic and space characters in Hasubi Mono | 86 × 60 px | 84 × 30 px | 84 × 30 px |

The last example exposed two [font issues](https://github.com/mewhhaha/goose-surf/issues/46).
For fonts with whole-pixel advances, spaces and `ch` units now use
the same rounding as glyphs. When a face covers an Arabic letter
but lacks its presentation form, Goose keeps the letter in that face.

Two white space tests passed only in Chromium in the pinned runner.
Loading the original fixtures over HTTP with Playwright produced
the following results in both browsers. The recorded WPT failures
still count.

- In `trailing-space-before-block-in-inline-001.html`, two of four
  assertions failed. After the Ahem font loaded, the three measured
  ranges in both browsers were 20, 20 and 60 px wide.
- In `white-space-pre-wrap-trailing-spaces-021.html`, both browsers
  had a 307 px scroll area and differed from their respective
  reference images at the same 154 pixel positions.

With the pinned headless shell in `CHROMIUM` and WPT checkout in
`WPT_SRC`, run the direct checks and original fixtures with

```sh
KS_HOST=out/ks-serve node test/white-space-layout.mjs --fixtures
```

Eight of the 15 remaining white space files cover tentative segment
break rules. Both browsers missed all eight. Six check East Asian
character widths around a line break. Two also check inline boundaries
or out-of-flow content. A change to how Goose handles adjacent characters
could address up to six files with a small layout change, but could
also introduce differences from Chromium. Resolving segment breaks across
a whole paragraph would cover the other two cases as well. That requires
tracking original DOM offsets across inline boundaries for selections
and hit testing. These are estimates based on the fixtures.

One textarea case remains, `textarea-pre-wrap-012.html`. It checks
right alignment with preserved spaces before a newline and at the end
of the value. The [justified textarea](#last-line-alignment-and-justification)
now passes.

#### Word boundaries

The gains at `1931238` included 24 `word-break` files (83 of 89) and four
`overflow-wrap` files (57 of 58). [CSS Text](https://drafts.csswg.org/css-text-3/#word-break-property)
allows breaks between letters under `break-all` while keeping
punctuation rules. When a word spans styled elements, Goose now
measures the full word before deciding whether to split it.
A wrapping parent can break between two `nowrap` spans.

For scripts such as Thai, the native host uses ICU's line iterator.
The renderer reuses boundaries for up to 32 runs with a combined
limit of 8,192 UTF-16 units. The Node host uses the same service
when available and falls back to word segmentation otherwise.

In the [direct check](test/word-boundaries.mjs), all five samples
matched Chromium's line breaks at zero width, after widening and
narrowing the box, and with wrapping disabled. At `1f641cc`, none
of the five matched at zero width. The minimum widths in CSS pixels
still differ in two samples.

| Text at 24 px | Goose `1931238` | Chromium 159 |
| --- | ---: | ---: |
| Thai, both word orders | 49 | 49 |
| Khmer | 95 | 80 |
| Lao | 59 | 59 |
| Myanmar | 62 | 63 |

Both browsers kept Hangul syllables and a combining accent together
under `break-all`. For Hindi, Goose kept the conjunct intact as in
[Unicode 17 grapheme rule GB9c](https://www.unicode.org/reports/tr29/tr29-47.html#GB9c).
Chromium placed the two parts of the conjunct on different lines.

The [seven remaining files](docs/word-break-references.tsv) record
the text on each line, separated by `|`. The browsers agreed on the
line breaks in four of the seven, even though both failed those four.
Only Chromium passed the Khmer file. Both browsers found the same
three words. The 36 px
text produced a 281 px box in Goose and a 355 px box in Chromium.
Goose placed one word on each line and Chromium fit two on the
first line. Both browsers missed the other six files. In the Lao
and Tai Nüa tests the browsers agreed with each other on line
breaks and differed from the references.

[Issue #46](https://github.com/mewhhaha/goose-surf/issues/46) covers
fallback font metrics. Comparing glyph advances for a single Khmer
word would narrow down the width difference cheaply. Sharing shaped
glyph clusters across sizing, painting and text ranges would cover
more scripts but would also require mapping glyphs back to DOM offsets.

Run these checks with `KS_HOST` set to the packaged host and
`CHROMIUM` set to the pinned headless shell.

```sh
node test/word-boundaries.mjs
node test/word-boundaries.mjs --fixtures > out/word-break-references.tsv
diff -u docs/word-break-references.tsv out/word-break-references.tsv
```

#### Balanced lines

Goose passed **35 of 35** `text-wrap: balance` files, up from 15.
Chromium 159 passed 22. All 20 new Goose passes are outside the
2,808 screen tests. Balancing now uses the widths of shaped words,
the space left by floats, and any extra spacing on the first line.
Clamped paragraphs share a line limit across blocks and leave room
for the ellipsis in the containing block's font.

The [direct check](test/text-balance.mjs) compares computed styles,
heights and word positions with Chromium. Goose went from 4 to **10
of 11** matches. In the remaining example, two groups of six words
are separated by `<br>`. Goose splits both groups 3 + 3. Chromium
splits the first 3 + 3 and the second 5 + 1. The
[WPT for forced breaks](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-text/white-space/text-wrap-balance-004.html)
requires balancing each group separately. The direct check asserts
each browser's observed result and reports the disagreement.

Run `node test/text-balance.mjs` with `CHROMIUM` set to the pinned
headless shell and `KS_HOST` set to the native host. The test uses
Ahem from the pinned WPT checkout.

The planner uses ordinary wrapping beyond six lines or 256 candidate
breaks, and for tabs and discretionary hyphens. A shared line measurement
routine could handle widths that depend on the break, at the cost of
measuring more candidate lines. These 35 files do not establish coverage
of those cases.

#### Line clamping and ellipses

Goose `5f596cd` passed **364 of 382** [CSS Overflow tests](docs/line-clamp.tsv)
on both hosts. It retained every pass from `47938b7`. These files
are separate from the 2,808 screen tests and the 734 text tests.

| First attempt | Goose `9f9b7c0` | Goose `fdce47e` | Goose `c8648ea` | Goose `5f596cd` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parsing and computed style | 10/11 | 11/11 | 11/11 | 11/11 | 7/11 |
| Line clamping | 172/371 | 313/371 | 342/371 | 353/371 | 87/371 |
| Total | 182/382 | 324/382 | 353/382 | 364/382 | 94/382 |

Both browsers passed 94 files, Goose alone passed 270, and both
missed 18. These tests include draft features. In Chromium 159,
`CSS.supports('-webkit-line-clamp: 2')` returned true, while
`CSS.supports('line-clamp: 2')` and `CSS.supports('line-clamp: auto')`
returned false. WPT grades each browser against the test's own
assertions or reference pages.

For a direct comparison, [the live layout check](test/line-clamp.mjs)
changes the line limit, orientation, display and a CSS variable on a
five-line paragraph. All 11 states matched Chromium for the computed
legacy clamp and display, visible height, scroll height, the next
element's position and the position of the fifth line. Pages can use
the difference between scroll height and visible height to decide
whether to show an expand button. A separate Goose screenshot check
verifies that trimming a line preserves a combining accent.

The [11 new matches](docs/issue-review.md#line-clamp-layout) cover
nested margins, float clearance, ruby below the text and positioned
children beyond the last visible line. In `line-clamp-auto-068`, counting
a shared margin twice hid the whole block. Goose now shows the first
line with an ellipsis and matches the 128px reference height.

All six failing mixed-direction `text-overflow` string tests now pass.
Goose reserves space for the marker before aligning the line, shortens
the text in reading order and then reorders the visible characters
for display. With an automatic line limit, it measures the height of
the original lines before balancing the visible text. For a child
with a height limit, the parent counts the height that child occupies.

[Issue #55](https://github.com/mewhhaha/goose-surf/issues/55) tracks
the 18 remaining files. They include two different kinds of disagreement.

- [Test 030](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-overflow/line-clamp/block-ellipsis-030.html)
  sets the boxes to `5ch`. Its [reference](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-overflow/line-clamp/reference/block-ellipsis-029-ref.html)
  uses `5.1ch`. On an 800 × 600 viewport, the two borders differed by
  76 pixels. Setting both widths to `5.1ch` in a separate diagnostic
  eliminated all 76 differences. The original failure stays in the count.
- [Test 013](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-overflow/line-clamp/block-ellipsis-013.html)
  expects only an ellipsis on a long preformatted line. Goose keeps
  characters before it. The [CSS Overflow draft](https://drafts.csswg.org/css-overflow-4/#block-ellipsis)
  describes a fallback to character boundaries when no break fits.
  The score follows the pinned reference.

To repeat the comparison, set `KS_HOST` to the native host and
`CHROMIUM` to the pinned headless shell. Use the same WPT checkout as
the screen tests.

```sh
node test/line-clamp.mjs
cut -f1 docs/line-clamp.tsv | tail -n +2 | python3 -c \
  'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/line-clamp.json
export TESTS="$PWD/out/line-clamp.json" ONCE=1 WORKERS=4 TIMEOUT=31000 VERIFY_MANIFEST=1
RESULTS=out/line-clamp-goose.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/line-clamp-chrome.json node test/wpt-suite.mjs --chromium --list
```

#### Text overflow in paragraphs and form fields

Native Goose `47938b7` retained all [129 additional passes](docs/text-overflow.tsv),
up from 109 at `5f88739`. Chromium 159 passed 79. These runs use the same WPT checkout
and settings as line clamping. To repeat them, use `docs/text-overflow.tsv`
as the list in the commands above and give each browser a separate output file.

| First attempt | Goose `5f88739` | Goose `c8648ea` | Chromium 159 |
| --- | ---: | ---: | ---: |
| Text overflow | 80/100 | 100/100 | 53/100 |
| First line | 29/29 | 29/29 | 26/29 |

Seven of the 20 new passes involve scrolling. Goose keeps the full
text for ranges, hit testing and scroll bounds. Painting and PDF
output use only the visible run. Scrolling an overflowing line with
a marker currently triggers layout. Retaining the positions of the
runs and updating just the marker could reduce work during a scroll.
That would require invalidation when the line or its font changes.

Run `node test/text-overflow.mjs` with the same environment as above.
The [live check](test/text-overflow.mjs) scrolls a single eight-letter
word from 0 to 60 to 120 px and back to 0 in three writing modes.
Each layout has a 120 px viewport and a 240 px range. Both browsers
agreed on all 12 sets of offsets, extents and range rectangles.

Goose matched the explicit visible text in all 12 screenshots.
Chromium matched six. At the final offset Chromium painted a blank
box in all three writing modes. At offset zero both browsers matched
their own references, yet comparing them directly gave 168 differing
pixels horizontally and 300 vertically. No pair matched exactly.

The other passes cover the marker's baseline, color, selection and
hit target, editable text, inherited and anonymous styles, table rows,
ruby bases and character boundaries. Three tests check line breaks
between wide characters inside custom overflow strings.

The earlier [overflow changes](https://github.com/mewhhaha/goose-surf/blob/783719d/docs/text-overflow.tsv)
took Goose from 58 to 80 passes. Thirteen came from changing how
Goose shortens text and positions the marker. The [direct checks](test/line-clamp.mjs) cover eight accented
letters in both directions. Each browser painted the same pixels for
composed and decomposed spellings while keeping the original UTF-16
range offsets. A line with room for three letters and an ellipsis
matched the manually shortened text in each browser.

Nine more files passed after the same marker logic reached form fields.
With 49 letters in a 100 px text area and `white-space: nowrap`, Goose
reported 100 px of scrollable width and wrapped into five lines.
It now reports 470 px, matching Chromium. The direct checks compare
scroll sizes and wrapping on five editor layouts, including one where
wrapping leaves no need for a marker. Each browser also compares its
own output against literal text ending in `…` and `[...]`.

Goose now skips floats and out-of-flow children when finding the first
line. It measures the line in its own font, resolves inline borders
against that font and paints inline blocks in order with adjacent text.
The three WPT files Chromium missed cover first-line opacity, allowed
properties and animation. They remain in the comparison.

[Local checks](test/first-line.mjs) compare each rendering against an
explicitly styled equivalent. Eight cases cover out-of-flow content,
relative borders and overlapping text. Four more change the width or
text of a visible paragraph. With the default fonts, each browser
matched all 12 references. In direct comparisons of the 240 × 100
screenshots, 227 to 755 pixels differed per pair.

With the pinned Ahem font and default rendering, Goose matched 12 of
12 references. Chromium matched 10. Two edits left one column of
16 pixels different in Chromium. With LCD text disabled in Chromium,
both matched all 12 references and 11 screenshot pairs matched directly.

Extending that diagnostic to every integer font size from 8 to 32 px
gave each browser 34 of 34 reference matches and 29 of 34 identical
pairs. At 8, 13, 18, 23 and 28 px, the two square glyphs in Chromium
covered one extra row. At 18 px the green border began at y = 7 in both
browsers. The glyphs began at y = 6 in Chromium and y = 7 in Goose.
The same difference appeared on an ordinary paragraph. Goose aligns
solid one-em cells to whole pixels in [the glyph painter](src/ks_paint.goose).
The diagnostic leaves the WPT runner and its tolerances unchanged.

A small follow-up could compare the same 25 sizes in a shared body
font to see whether this affects ordinary text. Changing rounding for
square glyphs alone could affect at most five of these 34 pairs and
risks breaking references that rely on exact one-em squares. A broader
option is to apply font hinting consistently when measuring and painting
glyphs. That would require work across the font and layout code and
checking for changed line breaks. Its effect on real pages is unmeasured.

Run the default checks first. The second command reports the two
Chromium failures and exits with an error. The last two isolate the
effect of LCD text and extend the range of font sizes.

```sh
export KS_HOST=out/ks-serve CHROMIUM=/path/to/chrome-headless-shell
node test/first-line.mjs
node test/first-line.mjs --ahem
node test/first-line.mjs --ahem --disable-lcd-text
node test/first-line.mjs --ahem --disable-lcd-text --sizes
```

[Issue #45](https://github.com/mewhhaha/goose-surf/issues/45) also
tracks differences in line breaking and bidirectional text.

#### Ruby annotations

The [ruby comparison](docs/ruby-comparison.tsv) uses 164 HTML files in
the pinned WPT `css/css-ruby` directory with a test harness or a match
or mismatch reference. It excludes crash tests. Repeat the line-clamp
commands with this TSV and four workers. These files are separate
from the 2,808 primary rendering checks.

| First attempt | Goose `f9543fa` | Goose `98cc14a` | Goose `47938b7` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| Ruby | 140/164 | 151/164 | 155/164 | 111/164 |

[Earlier scores](https://github.com/mewhhaha/goose-surf/blob/37e1043/ROADMAP.md#ruby-annotations)
start at 58/164 for `c8648ea`. In the latest run both browsers passed
111 files. Goose alone passed 44. Both missed
the [nine remaining files](docs/ruby-comparison.tsv) tracked under
[issue #46](https://github.com/mewhhaha/goose-surf/issues/46).

At `20cb7bd`, Goose retained its 58 passes and gained 36 files for `ruby-overhang: spaces`
and one for `ruby-align: space-between`. [One case](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-ruby/ruby-overhang-spaces-001.html)
places a long annotation above a single Japanese character with a
full-width space on either side. The [layout code](src/ks_ruby.goose)
now measures how much of each space the annotation can use, both when
sizing the column and when placing it. Two annotations can share a gap.
In vertical writing, the annotation and the surrounding text now use
the same central baseline.

#### Comparing ruby spacing directly

Run `node test/rendering-references.mjs --ruby` with the same `KS_HOST`,
`WPT_SRC` and `CHROMIUM` as the other direct comparisons. Of 38 overhang
files, 37 have visual references and one checks assertions.
[All 37 visual tests](docs/ruby-overhang-references.tsv) matched their
reference exactly in both browsers. Comparing the browsers directly at
800 × 600, all 37 screenshots differed. In the first example, the
screenshots differed at 4,419 pixels even though all three boxes agreed
on their horizontal positions relative to the test and their widths.

Across the 37 tests, we measured each test container and its ruby and
annotation elements. Of 474 rectangles, 125 matched in both position
and size, up from seven. The total difference across the images
fell from 418,773 to 388,731 pixels. A shift in the preceding paragraph can move every box
below it. Comparing only the offset from the container and the size
along the writing direction gave 376 exact matches. The pinned checkout
lacks `css/css-ruby/support/variant-class.js`, requested by cases 020 and
vertical-006. Both browsers received a 404 for that script. The direct
runner reports the missing file and checks for unexpected missing assets.

The existing overflow test puts controls and tables inside ruby
bases. Goose keeps these children inline and reserves extra room
below a base only when an annotation needs it. The original layout
was five pixels too tall across 14 lines. The test now matches its
reference.

At `4d250ad`, Goose gained all three `ruby-tab-in-base` tests and
`ruby-align-002` and `002a`. Blocks inside a ruby base now participate
in the surrounding line. A tab in the base advances to the next stop
on that line. For example, with 25 px of preceding text and 100 px
tab stops, the tab now advances 75 px. It previously advanced 100 px.

At `7e7cb4f`, Goose gained 18 visual tests and retained its previous
100 passes. A ruby base can now pair with an annotation whether the
page marks the base explicitly or leaves it as plain text. The layout
aligns bases with different font sizes, keeps in-flow children inline
and hides duplicate annotations when each side is a single text run.

At `09a7f14`, Goose gained five more visual tests. A space between
bases or annotations takes a separate slot, so the next annotation
stays with its base. Empty slots no longer add height. In one Ahem
test, the annotation over the first letter now occupies a 60 px column
instead of centering over all 180 px of text. The paragraph is 90 px tall.

Text directly inside `rtc` and text inside its `rt` child now use the same
default font size. An inline annotation no longer moves when given a
transform. Its inline-block child can still move. In the new
[offline check](test-engine-ruby.mjs), the child's left edge moved from
59 to 9 px, matching Chromium. All 11 fixtures matched on geometry and
every RGB pixel.

At `464591e`, the same 124 ruby files passed and 40 failed. In the [direct geometry
checks](#live-ruby-layout-checks), 82 more layouts matched Chromium.
The first line can now use free space above the base, up to a border,
a new formatting context or the previous text line. A partially paired
ruby segment keeps a separate annotation row. In
`ruby-annotation-pairing-001.html` this matches the WPT reference.
Chromium puts the first annotation in the paragraph margin and
centers it across both bases.

At `5e07218`, Goose gained five files and retained all 124 passes.
The parent paragraph now lays out each line of a wrapped base and
resumes after its final fragment. The annotation can split at a
grapheme boundary or between spans that prohibit internal wrapping.
This fixed three visual tests for wrapping inside a base, including
the case where a Japanese full stop must stay with the preceding text.
Two assertion files also started passing. One checks the priority
of normal and emergency breaks. The other checks leading spaces when
the first ruby has an empty base.

At `2e6a526`, Goose gained ten passes. The paragraph now trims a
space at the end of a ruby base after choosing a line break. Its
first-line and first-letter styles reach the base. Annotation margins
affect the line, while the containers that group each level contribute
no extra edges. Three tests for suppressed line breaks and one for
table cells also started passing. The text overflow checks include
a control styled as a table header inside ruby. It stays inline.

At `f9543fa`, `ruby-bidi-001.html` also passed. Inherited right
alignment moved the annotation inside its container on the reference
page. Centering it relative to its base moved the left edge from 780
to 771.78 px, matching the test page and eliminating a 144-pixel
difference. Chromium renders the same elements inline. Both browsers
pass, yet their test screenshots differ at 1,028 pixels.

At `98cc14a`, eleven more files passed. Five check the same layout
with different combinations of explicit and implied ruby boxes.
Goose now groups adjacent bases and annotations into rows, then pairs
the cells. Text directly inside an annotation container can still
span several bases. In the Japanese example, the second annotation
gets its own column and the reading for two characters spreads over
both bases. The other five cover two alignments, two empty
or out-of-flow bases and an annotation outside its usual container.

At `47938b7`, three more files passed because an explicit ruby base
now stays together when the line wraps. The line can still break
between adjacent bases. In a live edit, a base containing two Japanese
characters in separate spans had a minimum width of 40 px at 20 px
font size. Changing its display to `inline` reduced that to 20 px.
The fourth pass checks how annotations are spaced by language.
Goose distributes the extra space by default, centers Chinese readings
and uses a smaller default size for `zh-TW`.

#### Comparing ruby layout with Chromium

Run `node test/rendering-references.mjs --ruby-all` with the same
settings as above. The [141 visual cases](docs/ruby-references.tsv)
include 139 positive and two negative references. The other 23 files
use assertions. The WPT scores break down as follows.

| WPT files | Goose `47938b7` | Chromium 159 |
| --- | ---: | ---: |
| Visual | 133/141 | 94/141 |
| Assertions | 22/23 | 17/23 |

**Three of 141 screenshots matched across browsers** at 800 × 600.
In 17 cases, the browsers agreed on every measured rectangle. Across
the full set, they agreed on 796 of 2,989 rectangles, down from 814.
All 18 lost matches were in the four newly passing files. Chromium
still misses the WPT reference in each of those files.
The reference pages themselves produced identical screenshots
in only three cases. Both browsers matched their own reference exactly
on 92 positive tests. On 89 of those, the two browsers still produced
different screenshots.

The last four TSV columns compare decoded RGB values exactly. The
pixel counts ignore channel differences of one, as in the pinned runner.
Against [the previous capture](https://github.com/mewhhaha/goose-surf/blob/37e1043/docs/ruby-references.tsv),
six pages moved closer to Chromium, three moved further away and 132
kept the same count. The total fell from 1,191,440 to 1,189,456
differing pixels. The language test now matches its own reference
exactly and differs from Chromium by 7,680 pixels, down from 11,072.
In the first intrinsic sizing test the difference with Chromium grew
from 6,895 to 7,712 pixels as the difference with the WPT reference
fell from 4,581 to zero.

Two files still fail with larger differences from their own references.
The float test went from 3,344 to 3,711 pixels and the whitespace test
from 2,379 to 2,870. Both moved slightly closer to Chromium.

Run `node test/ruby-tabs.mjs --spaces` for the
[direct trailing-space check](docs/ruby-spaces.tsv). It measures
block height and the rectangles of each ruby, annotation and final
character at eight widths. **32 of 40 layouts matched**, up from zero
at `5e07218`. Where the word wraps, the space remains selectable at
zero width. The same space takes 20 px between words on one line.
The check still exits with a failure for all eight layouts where the
annotation repeats its base. Goose hides repeated annotations and
Chromium draws them. Goose passed all four `ruby-autohide` files
and Chromium missed all four.

#### Runner interference with named elements

The [earlier run](https://github.com/mewhhaha/goose-surf/blob/f3f8a66/docs/ruby-comparison.tsv)
on `7e7cb4f` scored 118/164 in Goose and 110/164 in Chromium.
In `ruby-line-breaking-003.html`, the page uses `test.style.width` to resize
the element with `id="test"`. The old runner installed its own `window.test`
before navigation and hid that element. Injecting that helper reproduced
the 4,757 differing pixels in Goose and 5,389 in Chromium. Without it, the
paragraph shrank from 782 to 40 px and both browsers matched their own
references exactly. The browsers still differed at 1,728 pixels.

The [runner patch](test/wpt-exec.patch) now waits for the harness to
expose its completion API before watching test functions. The fixtures
and comparison thresholds are unchanged. Of 199 files checked before and
after in both browsers, only the file above changed result. Every file
kept its assertion count, including 10,920 passes in `Range-set.html` in
Goose. All 2,808 primary and 1,400 additional text file outcomes held
in both browsers. The table counts this as one shared runner correction at `7e7cb4f`.

#### Live ruby layout checks

Run `node test/ruby-display.mjs` to [compare live display changes](docs/ruby-display.tsv)
with Chromium. The test applies 17 edits twice, first with empty content
and then with a colored box. The computed displays of the three elements
matched in all 34 states, up from zero. Exact screenshot matches rose
from 19 to 20. The check still fails on 14 states. Each differs by 23
pixels within the same 7 × 7 px list marker ([#47](https://github.com/mewhhaha/goose-surf/issues/47)).

With the same font in both browsers, `node test/ruby-tabs.mjs` changes
text, indentation and widths while keeping the ruby elements alive.
All [18 layouts](docs/ruby-tabs.tsv) matched, up from 17. At 140 px of
available width both browsers now report an outer ruby width of 275 px
and place the selected letter 137.5 px from the start of the line.

An isolated inside list marker had identical ink bounds in both
browsers at nine font sizes from 12 to 48 px. At 24 px, the 7 × 7 px
disc had different edge shading. Changing the marker offset would
move correctly positioned pixels.

Run `node test/ruby-tabs.mjs --fragments` for the
[width sweep](docs/ruby-fragments.tsv). The same Ahem text stays in
the document while the container grows from 50 through 400 px in 5 px
steps. Each fragment is recorded as x, y, width and height relative
to the container. This check compares vertical positions, letter
height and all fragments in addition to the original horizontal metrics.

| Agreement with Chromium | Single ruby | Nested ruby |
| --- | ---: | ---: |
| Horizontal measurements | 71/71 | 71/71 |
| Number of fragments | 71/71 | 71/71 |
| All measurements | 71/71 | 71/71 |

At `464591e`, **102 of 142** layouts matched, up from
[20 at `09a7f14`](https://github.com/mewhhaha/goose-surf/blob/e6f6058/docs/ruby-fragments.tsv).
Stacking nested annotations and accounting for available space above
the line fixed 67 vertical differences. All 15 other gains involved
leading whitespace. Keeping a tab with the first letter fixed widths
100–120 px. Keeping a preserved space and tab together when the preceding
word already overflowed fixed widths 50–95 px.

Run `node test/ruby-tabs.mjs --levels` to [compare nested annotations](docs/ruby-levels.tsv)
above and below the same base. The check compares both annotations,
both base boxes and the enclosing block in eight layouts for each
combination of sides. Matches rose from 8 to **32 of 32**. With no
margin, the two 13 px annotations above a 25 px base now occupy separate
rows in a 51 px block. With 30 px of top margin the block is 25 px tall.

At `5e07218`, **142 of 142** layouts matched. All 40 changes occurred at
widths where the nested base split over two lines. At 140 px, both
browsers reported two fragments, 275 and 25 px wide.

Run `node test/ruby-tabs.mjs --following` to [repeat the nested sweep
with an adjacent letter](docs/ruby-following.tsv). The last letter in
the base and the first letter outside it form one word. Both must move
together. The check records both rectangles and the block height in
addition to the original fragment measurements. Agreement rose from
21 of 71 widths at `464591e` to **71 of 71**. These measurements cover
horizontal left-to-right text with Ahem. They do not measure ink or
all possible selections.

#### Visible control characters

[CSS Text](https://www.w3.org/TR/css-text-3/#white-space-processing)
requires a visible symbol for control characters except tabs, line
feeds, carriage returns and segment breaks. Goose went from 2 to 63
passes on 63 pinned files. Chromium passed 15. These tests use CSS.
For [U+0001](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-text/white-space/control-chars-001.html)
the reference is blank and the test requires a difference. Goose
previously reserved 31.125 px at a 40 px font size and drew nothing.
It now draws the control picture in 24 px on this machine.

An [independent check](test/control-characters.mjs) inserts text nodes
directly. It includes U+0000, which CSS would replace in an escape.
For the 62 characters requiring a mark, it checks for ink in each cell
and verifies range widths, line wrapping and source text. Tab, LF and
CR occupy separate cells that must stay blank.

| Visible text nodes | Goose `b45a258` | Goose `9db1d92` | Chromium 159 |
| --- | ---: | ---: | ---: |
| Screen | 0/62 | 62/62 | 14/62 |
| PDF at 96 dpi | 33/62 | 62/62 | 14/62 |

The old PDF writer interpreted some codes as WinAnsi punctuation.
The new writer draws the symbol from the text shaper and keeps the
surrounding words selectable. All 14 screen widths where both browsers
drew ink matched exactly. Available system fonts affect the symbols.
Goose uses a square from its bundled fonts when it cannot find a
visible glyph or corresponding control picture.

Run with `CHROMIUM` set as in the Grid comparison and Poppler installed.

```sh
KS_HOST=out/ks-serve node test/control-characters.mjs
```

#### Wrapping and spacing

Goose now keeps nonbreaking spaces with their neighbors, uses the current
font's digit width for a missing figure space, and treats trailing
ideographic spaces as hanging where the white-space mode requires it.
When a line would overflow, an earlier space takes priority over an
emergency break inside a word. The engine reuses its JavaScript Unicode
tables to keep combining marks with their base characters and recognize
letters and numbers for `word-break: keep-all`.

The earlier change at `b45a258` gained 122 passes and lost one. The [optional keep-all
test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-text/overflow-wrap/overflow-wrap-normal-keep-all-001.html)
allows browsers to relax the rule when a word cannot fit. Its reference
puts eight Japanese characters on eight lines in a zero-width box.
Goose and Chromium both keep them on one line. The table counts the
failure in both browsers.

#### Comparing line breaks directly

The [separator check](test/text-separators.mjs) measures 17 spaces in
plain text and again inside inline elements using the pinned Ahem font.
The second part checks five strings at ten widths from 0 to 80 px.

| Exact matches with Chromium 159 | Goose `9d7a100` | Goose `b45a258` |
| --- | ---: | ---: |
| Character assignments to lines | 0/34 | 34/34 |
| All character widths | 28/34 | 34/34 |
| Minimum content width | 24/34 | 34/34 |
| Line counts with `keep-all` | 14/50 | 50/50 |

On the [42 original line-break pages](docs/line-break-references.tsv),
the number of character rectangles matching Chromium rose from
[136](docs/line-break-references-9d7a100.tsv) to
267 of 330. Every character rectangle matched on 34 pages, up from
six. The containing boxes matched on all 42 pages, up from 21. All
42 viewport screenshots still differed between browsers.

The [fourth test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-text/line-break/line-break-anywhere-004.html)
shows why this matters. Both browsers placed the first four characters on
one line and the last two on the next. Their six rectangles matched.
The reference is a solid green square. Goose matched it exactly, while
Chromium differed on 400 pixels. Across all 42 tests, Chromium missed
its visual reference on 25 pages where every measured character
rectangle matched Goose.

The direct check uses Playwright. Chromium matched 15 reference images
in that run. It matched 14 in the main WPT run. The single change was
`line-break-anywhere-002.html`, where one pixel differed in the WPT run.
The table keeps the first-attempt WPT result.

To reproduce the direct comparisons, set `CHROMIUM` as in the Grid
comparison and run

```sh
KS_HOST=out/ks-serve node test/text-separators.mjs
KS_HOST=out/ks-serve node test/rendering-references.mjs --line-break > out/line-break-references.tsv
```

#### Hyphenation and test setup

A soft hyphen takes up space only when the line breaks there. The engine
now measures the whole `hyphenate-character` string when wrapping and
sizing a line. With `pre-wrap`, trailing spaces can hang past the line
without shifting the visible text. For automatic breaks, the engine uses
US English patterns for `en` and modern German patterns for `de`. Other
languages still need pattern data. The [generator](tools/gen-hyphenation.py)
checks the source hashes for groff 1.24.2's `hyphen.en` and `hyphen.den`.
The [tables](src/ks_hyphen_tables.goose) ship with the source, so building
and running the browser require no local copy of groff. See [NOTICE](NOTICE).

An earlier baseline run overlapped another WPT job and reported the
wrong kind of result for 46 files. We discarded that run and measured
the baseline on its own. The [runner](test/wpt-exec.patch) now reports
an error if navigation failed or the page URL differs from the requested
test before a visual comparison. We checked the recorded result types
against the source files for both browsers.

To repeat the four WPT groups, set `CHROMIUM` as in the Grid comparison and
run the browsers one at a time. Each job uses the same WPT server ports.

```sh
(
export ONCE=1 WORKERS=3 TIMEOUT=31000 VERIFY_MANIFEST=1
for group in hyphens spaces anywhere wrapping; do
  export TESTS="$PWD/out/$group.json"
  python3 - "$group" > "$TESTS" <<'PY'
import csv, json, sys
with open('docs/text-layout.tsv') as f:
    paths = [r['path'] for r in csv.DictReader(f, delimiter='\t')]
groups = dict(hyphens=paths[:48], spaces=paths[48:545],
              anywhere=paths[545:587], wrapping=paths[587:])
print(json.dumps(groups[sys.argv[1]]))
PY
  KS_HOST=out/ks-serve RESULTS="$PWD/out/$group-goose.json" node test/wpt-suite.mjs --list
  KS_HOST= RESULTS="$PWD/out/$group-chromium.json" node test/wpt-suite.mjs --chromium --list
done
)
```

### Client rectangles

Native Goose `47938b7` and Chromium 159 passed all [30 CSSOM View
checks](docs/client-rects.tsv) for element and range rectangles. Goose
passed 28 at `ecadaf5`, including all 12 on Kitesurf's list. The two
additional passes are outside the 2,808 screen tests.

- [Line breaking](https://github.com/mewhhaha/goose-surf/issues/45).
  A selected soft hyphen now measures 10 px at a line break and zero
  on an unbroken line. Both browsers also passed a [separate check](test/playwright-features.mjs)
  for a two-character replacement, an empty replacement and resizing.
- [Selection](https://github.com/mewhhaha/goose-surf/issues/63).
  A range through nested `display: contents` wrappers now spans the
  full 60 px of the two blocks, up from 47 px.

To repeat the selection, set `CHROMIUM` as for the Grid comparison.

```sh
tail -n +2 docs/client-rects.tsv | cut -f1 | python3 -c 'import json, sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/client-rects.json
(
export TESTS="$PWD/out/client-rects.json" ONCE=1 WORKERS=3 TIMEOUT=31000
KS_HOST=out/ks-serve RESULTS="$PWD/out/rects-goose.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/rects-chromium.json" node test/wpt-suite.mjs --chromium --list
)
```

### Grid column sizing

Goose and Chromium 159 both passed 37 of the same 42 assertions in
`grid-content-sized-columns-resolution.html` and missed the same five.
An experiment distributing excess width over more tracks fixed those
five but broke `gridAutoMaxContentUnsorted`. The two columns became
40 px and 50 px. The test expects 0 px and 90 px in that grid and 40 px
and 50 px in a narrower container. The experiment stayed out of the
build. This file belongs to [issue #37](https://github.com/mewhhaha/goose-surf/issues/37).

For [issue #36](https://github.com/mewhhaha/goose-surf/issues/36), both
Goose hosts passed 35 of the 36 original files. The [track measurements](docs/issue-review.md#grid-sizing-evidence-for-issue-36)
show why Goose passed all eight gutter assertions and why the final
subgrid screenshot still fails despite a matching green square.

### Grid baseline alignment

At `7fc878b` the [Grid alignment and positioned-item checks](docs/issue-review.md#grid-alignment-and-track-sizing)
rose from 644 to **658 of 665** on both hosts. Chromium 159 passed 643.
All seven remaining files failed in both browsers. The [per-file results](docs/grid-alignment.tsv)
include the original cases for #36 and #37. All 31 gains since `5f596cd`
are outside the 2,808-file screen suite.

The initial vertical stretch layout reused a child's cached size on the
other axis. Measuring again on the parent's axis gives two 125 px tracks
instead of 155 and 95 px. The automatic row in a baseline sizing cycle
now measures 95 px, down from 425 px. Ten baseline files, both vertical
stretch files and two empty Grid cases now pass. All 46 Grid geometry
fixtures matched Chromium within their stated tolerances.

At `36ae576` the same selection rose from 627 to 644 on native.
A nested Grid or flex container now reports the aligned group on
each edge. Columns report their baselines after placing the fragments.
In a three-column example the last baseline moved from 180 px to 90 px,
matching Chromium. Table row spans distribute their height before
collapsed rows are removed. A block table's cells no longer supply
the last line of a surrounding inline block. All 45 Grid geometry
fixtures matched Chromium within their stated tolerances. The eight
reference comparisons below were unchanged.

A [diagnostic copy of the four vertical references](docs/issue-review.md#vertical-margins-in-the-four-grid-baseline-references)
accounted for all 8,456 differing pixels in Goose. The margins on the
first and last baseline edges differ when the writing direction flips.
All four original results still count as failures.

In a separate [Grid Lanes run](docs/issue-review.md#grid-lanes-placement-and-sizing),
Goose improved from **424 to 564 of 1,054** files at `1ca8b2a`.
Chromium 159 passed 143 with its default flags. Each browser ran against the WPT assertions
and reference pages. The [file list](docs/grid-lanes.tsv) marks the 23
cases already in the screen run. These figures overlap.

At `d5fb46e`, [size containment](docs/issue-review.md#size-containment-and-remembered-dimensions)
improved from 87 to **177 of 193** files on native. Node matched all
177 passes. Chromium 159 passed 181. Thirteen gains also count in Grid
Lanes, which reached **577 of 1,054** on both hosts. [#106](https://github.com/mewhhaha/goose-surf/issues/106)
started with 16 size containment failures.

At `3afb32a`, [the follow-up](docs/issue-review.md#fieldsets-controls-and-column-breaks)
reached **186/193** on both hosts. Seven files remain, four of which
pass in Chromium. [Control layout](docs/control-layout.tsv) rose from
88 to **94 of 128** on native. Node passed the same files. In the
[526 additional column and fragmentation tests](docs/column-fragmentation.tsv),
native rose from 186 to **210**. Chromium passed 479. These selections
use the original WPT references. Twelve column files and two control
files also appear in the 2,808-file screen run.

At `1afcb28`, [flex layouts in columns](docs/issue-review.md#flex-layouts-in-columns)
improved from 7 to **51 of 99**. Both hosts passed **257 of 526**
column files, up from 210, and all 17 direct comparisons of flex
geometry and pixels matched Chromium 159. The screen run kept all
2,765 passes. The [print checks](#fragmentation-across-printed-sheets)
kept identical page rasters.

At `9ffd869`, [visible overflow and alignment](docs/issue-review.md#visible-overflow-and-alignment-in-columns)
brought both hosts to **273 of 526** column files, including **65 of 99**
flex cases. All 257 earlier passes held. All **28** direct comparisons
of geometry and pixels matched Chromium 159. The screen and print
results stayed unchanged.

At `b35341a`, [image orientation and crop](docs/issue-review.md#image-orientation-crop-and-fit)
brought size containment to **188 of 193** on both hosts. Chromium passes
two of the five remaining cases. The native host passed **38 of 42**
crop tests and **121 of 193** object fitting tests. Image orientation
reached **38 of 39** with both loopback sites, **30 of 39** with one.
The [full results](docs/issue-review.md#image-orientation-crop-and-fit)
keep both runs and the comparisons with Chromium 159.

At `3a1678e`, [float placement and video sizing](docs/issue-review.md#float-placement-and-video-sizing)
brought both hosts to **190 of 193** size containment files. All six
direct float comparisons matched Chromium. The three remaining files
fail in both browsers, with different focus and selection behavior.

At `87a0733`, [offscreen focus and selection](docs/issue-review.md#offscreen-focus-and-selection)
now match Chromium on those failing assertions. Both hosts kept **190 of
193** size containment passes, including all 181 Chromium passes. Native
gained two passes in the wider run, reaching **421 of 803**.
[List box geometry](docs/issue-review.md#list-box-dimensions-and-paint)
matched on **82 of 82** pages. Default rounded corners still differ on
41 pages under #70. The separate ruby metrics gaps remain under #46.

At `7e346ec`, [option groups](docs/issue-review.md#option-groups-and-form-controls)
matched Chromium in geometry and every RGB pixel on **42/42** additional
pages, up from zero. Empty labels keep their rows. Square list boxes
paint the full border. Both hosts retained **94/128** control passes.
The [19 original form tests](docs/form-controls.tsv) remain separate
from the two text selection variants and manual direction check.

At `136b723`, [embedded SVG fitting and PNG orientation](docs/issue-review.md#embedded-svg-documents-and-png-orientation)
cleared the 76 shared failures in #108. Native passed **193/193**
object fitting tests and Node passed **192/193**. After the runner began
waiting through the image test's reload, both hosts passed **193/193**
on that same engine. The [first runs and follow-up](docs/object-fit.tsv)
remain separate. Both hosts passed **42/42** crop tests, **39/39**
orientation tests and all 2,152 [pointer checks](docs/embedded-svg.tsv).

At `8fa4b22`, both hosts passed **64 of 65** [CSS image selection cases](docs/issue-review.md#image-selection-and-imported-stylesheets),
up from 46. Chromium 159 passed 57. The one remaining Goose failure
expects a negative resolution to be accepted. The linked report keeps
the failing result and describes the separate multi-sheet disagreement
with Chromium.

At `6c300d3`, [computed colors and gradient pixels](docs/issue-review.md#computed-colors-and-gradient-pixels)
for [#53](https://github.com/mewhhaha/goose-surf/issues/53) rose from 117 to
**139 of 143** on native. Node passed the same files, including all 91
gradients. All 48 [gradient edge comparisons](docs/issue-review.md#missing-channels-at-gradient-edges)
matched Chromium within one byte per channel. The [pixel comparison and paint profiler](docs/issue-review.md#measuring-gradient-rendering)
report browser differences and check for changed pixels between builds.
The four remaining color files also fail in Chromium 159.

At `8b95c8f`, the [CSS style map checks](docs/issue-review.md#css-style-maps-and-identifiers)
for [#52](https://github.com/mewhhaha/goose-surf/issues/52) passed **68 of 72**
on both hosts. Appending filter functions now preserves their order.
Three files still stop in the pinned helpers and one requires an outline
value that the invalid-value files reject. Both browsers agree on all
20 computed position strings in the direct comparison.

At `0962493`, [external SVG filters and stylesheet referrers](docs/issue-review.md#external-svg-filters-and-stylesheet-referrers)
raised both hosts from 62 to **67 of 68** [CSS URL checks](docs/css-url-checks.tsv).
Both kept their 64 image selection passes. [#54](https://github.com/mewhhaha/goose-surf/issues/54)
covers 26 passes in 27 original files. The two wider selections share eight
files. Their two remaining failures concern negative resolution and a font
whose response permits cross-origin loading. Chromium 159 fails both too.

The next small step for [#37](https://github.com/mewhhaha/goose-surf/issues/37)
is to measure mixed fixed and intrinsic tracks at the start and end of
an automatic repeat. That can improve repeat counts without changing
other Grid layouts. A larger change would keep the actual free space
along each lane as items are laid out. That would support items of
unequal height and dense packing, but requires coordinating placement,
sizing and subgrids. Neither gain has been measured.

Goose `5184f25` passed all 44 [Grid geometry fixtures](test-engine-grid.mjs)
against Chromium 159. The new fixture compares 42 pairs of items across
horizontal and vertical writing modes. Before the fix, none of the 42
pairs matched on all edges. Now all 42 match. In a separate probe, a centered
item in a 100 px row was 37 px tall at y = 31.5 px. It is now
20 px tall at y = 40 px.

The [alignment rules](https://drafts.csswg.org/css-align-3/#baseline-align-content)
limit which items can share a baseline. Padding used to grow even if
centering, an auto margin or the opposite alignment edge prevented
the items from lining up. Goose now checks the edge before sizing the
tracks. In a separate comparison of 66 pairs, 48 matched Chromium, up
from 12. The other 18 involve items that can share a baseline. Goose
and Chromium still size those differently
([#37](https://github.com/mewhhaha/goose-surf/issues/37)).

The [eight Grid reference comparisons](docs/grid-references.tsv) stayed
unchanged. They include every Grid reference failure in the screen run.
Pixel counts compare each browser with its own reference and the two
test screenshots with each other at 800 × 600. Bounds are inclusive.
Box and text range counts compare rectangles in document order. A dash
means there were no comparable lists of equal length.

- In `grid-item-content-baseline-001.html`, 162 of 180 text ranges matched
  the reference. Swapping the margin edges in the baseline calculation
  changed the first differing item to the reference width but moved its
  text by 3 px. The pixel difference grew from 2,604 to 6,196. We
  discarded that change.
- In `subgrid-item-with-margin-left-auto.html`, both browsers placed
  all three boxes at (8, 50) with size 100 × 100. Both drew all 10,000
  green pixels. Goose differed from its reference only at x = 279–355,
  y = 18–30, where the reference caption adds “and no red”. Chromium
  also differed along the left edge of the square. The pinned result
  stays a failure in both browsers
  ([#36](https://github.com/mewhhaha/goose-surf/issues/36)).

To reproduce the table, build the browser, use the pinned WPT checkout
and set `CHROMIUM` to the headless shell. This diagnostic leaves the
original WPT results intact.

```sh
node test/grid-references.mjs > out/grid-references.tsv
diff -u docs/grid-references.tsv out/grid-references.tsv
```

### Canvas text and the font cache

The [canvas font case](https://github.com/mewhhaha/goose-surf/issues/46)
waits for `document.fonts.ready` before using `CanvasTest` for the first
time. That promise can resolve before this font has been requested.
Both browsers start a load and draw fallback text on a cold visit.
The fallback pixels differ slightly. Explicitly awaiting
`document.fonts.load('67px CanvasTest', 'AA')` before drawing gave
both browsers the expected color at all four points.

With one worker, the same pinned `2d.text.draw.fontface.notinpage.html`
produced these first attempts. The second row runs
`2d.text.draw.fontface.html` first in the same browser.

| Font state | Goose `d822f09` | Goose `02e245b` | Goose `9d7a100` | Goose `b45a258` | Chromium 159 |
| --- | --- | --- | --- | --- | --- |
| Fresh browser | Fail | Fail | Fail | Fail | Fail |
| Previous page loaded the font | Fail | Pass | Pass | Pass | Pass |

At `47938b7`, `98cc14a`, `f9543fa`, `5e07218`, `464591e`, `09a7f14`, `7e7cb4f`, `4d250ad` and `20cb7bd`, the native and Node hosts and Chromium 159 all failed on
a fresh visit and passed when the preceding page had loaded the font.
The previous native package at `c8648ea` gave the same results in a
side-by-side run with one worker. This repeats the result at `82aefdc`.
[Issue #46](https://github.com/mewhhaha/goose-surf/issues/46) tracks this case.

Canvas can now use a fresh same-origin font response from the browser
context's HTTP cache on the first draw. Cache misses load asynchronously.
The [canvasFontCache check](test/playwright-features.mjs) compares text
widths, loading events and repeat visits with and without `no-store`.
Both the packaged browser and the Node host passed all 306 feature
checks with WebGL 2 and Brotli enabled.

To reproduce the two rows on the Node host, use the
[pinned WPT setup](#web-platform-baseline) from the project root.
The cold run reports a failure. Keep both result files.
Repeat with `--chromium` after `--list`, setting `CHROMIUM` to the
headless shell and using separate result paths.

```sh
(
export KS_HOST= ONCE=1 WORKERS=1 TIMEOUT=31000 VERIFY_MANIFEST=1
face=/html/canvas/element/text/2d.text.draw.fontface
RESULTS=out/cold.json node test/wpt-suite.mjs --list "$face.notinpage.html"
RESULTS=out/warm.json node test/wpt-suite.mjs --list "$face.html" "$face.notinpage.html"
)
```

With five workers on the four directories below, Goose gained one
pass. Worker assignment can change which fonts are already cached.
The four [HTTP cache failures](https://github.com/mewhhaha/goose-surf/issues/30)
were the partial response and POST/PATCH cases in windows and workers.

The [response status check for #26](docs/issue-review.md#response-status-and-navigation-events)
passed 83 of 87 Playwright cases on both hosts after isolating test
timeouts. Both hosts now pass the six HTTP/1 files.
The [HTTP/2 fixture](docs/issue-review.md#native-http-headers-and-framing)
passed 14/14 assertions on native and Chromium. The two files still fail
on the ordinary HTTP/1 server. On a [real HTTP/2 WPT server](docs/issue-review.md#http2-uploads-and-response-status),
both browsers passed 43/43 status and upload assertions at `307062a`.
The [connection reuse check for #110](docs/issue-review.md#http-connection-reuse)
went from 840 new connections to zero after warm-up. Median time for
60 loopback requests fell from 62.21 to 59.89 ms.

At `f160160` [routed uploads](docs/issue-review.md#routed-redirects-and-uploads)
keep replacement bytes over 307 and drop the body on 303. Both hosts
passed 341/341 features. The [CORS and MIME results](docs/issue-review.md#cors-and-mime-checks-on-loopback)
include separate window and worker checks on two local ports.
At `2071a66` [open transfers](docs/issue-review.md#aborting-open-transfers)
stay connected until cancellation. Both hosts passed 61/61 abort
assertions and 342/342 features. The native HTTP/2 server run passed
43/43 checks. The four empty FormData files still fail in both Goose
and Chromium because both send a multipart terminator.

The [HTTP cache follow-up](docs/issue-review.md#http-cache-and-reloads)
at `b2c8b3b` cleared three native timeouts and verified 100 conditional
reloads. Both hosts agree on all 32 HTTP files from #30. The same four
files still fail. The [Cache API follow-up for #109](docs/issue-review.md#cache-api-across-documents-and-workers)
at `e69564d` raised the Node selection from 7 to 26 of 26 files. The
native browser tree used 32,345 KiB after 100 replacements and 32,027
KiB after 400. Cached entries survive reloads in the same context.

| WPT directory | Goose `d822f09` | Goose `02e245b` | Chromium 159 |
| --- | ---: | ---: | ---: |
| `/css/css-fonts/` | 127/127 | 127/127 | 112/127 |
| `/css/css-font-loading/` | 5/5 | 5/5 | 4/5 |
| `/html/canvas/element/text/` | 112/113 | 113/113 | 93/113 |
| `/fetch/http-cache/` | 18/22 | 18/22 | 9/22 |
| Total | 262/267 | 263/267 | 218/267 |

### WebCodecs data objects

At `352b51c`, the Node host passed **19 of 23** selected
[WebCodecs files](docs/webcodecs-checks.tsv), up from zero at `5162d03`.
Chromium 159 passed all 23. The native runner passed all 14 HTTP files.
The nine HTTPS files are marked as untested on that host.

Pages and dedicated workers can now copy, convert, clone and transfer
uncompressed audio samples with `AudioData`. The two encoded chunk
classes preserve byte ranges, timestamps and duration. The
[`mediaData` check](test/playwright-features.mjs) got the same samples,
bytes and errors on Chromium and both Goose hosts. The installed
Goose runtime stayed at 13,746,542 bytes.

A separate test of sending encoded video chunks between agent clusters
passed all eight assertions on the Node host. Chromium timed out after
one assertion, so the direct comparison is inconclusive. The 306 related
files covering messaging, structured cloning, workers, history, navigation,
IndexedDB, media and WebVTT kept all 297 previous passes.

At `d822f09`, the Node host passed **23 of 23** files and 764 assertions.
Adding [image decoding](#image-decoding) and exposing the static codec
methods as enumerable cleared the four remaining files. The window and
worker each passed all 315 interface and 14 transfer assertions.
The separate agent cluster file kept all eight passes.

To repeat both groups, set `CHROMIUM` to the pinned browser and run

```sh
(
export ONCE=1 WORKERS=3 TIMEOUT=31000 VERIFY_MANIFEST=1
for group in data cluster; do
  export TESTS="$PWD/out/webcodecs-$group.json"
  python3 -c 'import csv,json,sys; json.dump([r["path"] for r in csv.DictReader(sys.stdin, delimiter="\t") if r["set"] == sys.argv[1]], sys.stdout)' "$group" \
    < docs/webcodecs-checks.tsv > "$TESTS"
  KS_HOST= RESULTS="$PWD/out/$group-node.json" node test/wpt-suite.mjs --list
  KS_HOST= RESULTS="$PWD/out/$group-chrome.json" node test/wpt-suite.mjs --list --chromium
  if [ "$group" = data ]; then
    KS_HOST=out/ks-serve RESULTS="$PWD/out/$group-native.json" node test/wpt-suite.mjs --list
  fi
done
)
```

### Video frames and WebGL

At `3b40ac7`, Goose passed **63 of 64** [video frame tests](docs/video-frame-checks.tsv)
on the Node host, up from 54 at `a6f1e37` and one at `352b51c`.
Chromium 159 passed 38. The score counts each test against its own WPT
expectations. Two additional helper documents timed out when loaded
alone. They have no independent assertions and appear separately in the
table for every browser.

| WPT result | Files |
| --- | ---: |
| Both passed | 38 |
| Only Goose passed | 25 |
| Only Chromium passed | 1 |
| Neither passed | 1 |

The remaining file, `videoFrame-encode-preserves-input.crossOrigin.https.html`,
timed out in both browsers. Its child listens for a message carrying
a frame from another origin. A [two-port check](test/video-codecs.mjs)
confirmed that both browsers dispatch `messageerror` instead when each
origin has its own agent cluster. With `Origin-Agent-Cluster: ?0` on
both documents, the frame arrived in both browsers. The pinned fixture
and its timeout remain unchanged.

The packaged native runner passed **49 of 50** HTTP tests, up from 47.
It does not run the 14 HTTPS tests. Its remaining cross-origin source
file failed to load even the first image. The native runner uses
`127.0.0.1` and lacks the Node runner's WPT hostname mapping.
In a separate [local playback test](test/video-playback.mjs), the packaged
browser and Chromium agreed on all four cross-origin video outcomes,
including the difference between displaying a movie and reading pixels.

The sole pass at `352b51c` was an optional WebRTC test that returns early
without `MediaStreamTrackProcessor`. It still takes that branch. The
new passes include plane layouts, cropping, orientation, cloning and
transfer, opaque pixels, canvas drawing and WebGL texture uploads.
Both [color space tests](docs/video-color-checks.tsv) passed in both
Goose hosts and Chromium. The native host previously failed both.

The [worker test](test/playwright-features.mjs) transfers a rotated
two-pixel frame. It checks the original byte order, the displayed
orientation and the bytes outside the destination view. A separate
[playback test](test/video-playback.mjs) checks the picture reported
by `requestVideoFrameCallback` after seeking to 15 seconds. Goose and
Chromium agreed on both checks.

- [Media](https://github.com/mewhhaha/goose-surf/issues/73) gained six frame
  tests using the codecs and three using MP4 playback. Both WebCodecs
  interface files now pass 101 assertions each, up from 73. Both transfer
  files still pass 10 of 14. All four [files](docs/webcodecs-checks.tsv)
  still count as failures.
- [WebGL](https://github.com/mewhhaha/goose-surf/issues/74) passed all
  five frame upload files with the [graphics module](docs/native.md#software-webgl).
  WebGL 1 now starts the same renderer as WebGL 2 when available.
  In the default Chromium run, all five failed to create a WebGL context.
  A [separate SwiftShader run](docs/video-frame-checks.tsv) passed four.
  Its RGBX test failed nine assertions about opaque pixels.
  Using the graphics module adds a process for WebGL 1 pages. The
  built-in triangle renderer still passed without the module. The context
  pressure test checks that a lost context cannot draw into its replacement.

Both WebGL IDL files still fail in both browsers. Goose passed 2,096
of 2,099 assertions in each. Chromium passed 2,095. In the window
and the worker the pinned `resources/idlharness.js` treats operations
with the same name and argument count as duplicates. The three
shared failures concern `bufferData` and `texImage3D` overloads with
different argument types. Chromium also missed `WebGLObject.label`.
These three assertions check the IDL declarations without invoking those
methods. The failures stay in the totals.

Across 1,126 related files, all 1,118 earlier passes stayed green.
The checks cover canvas, SVG, WebGL, messaging, structured cloning,
media elements and WebVTT. The frame implementation at `a6f1e37` added
12,288 installed bytes.
Raw frames currently copy bytes when sent to another worker. Sharing
the decoder's frame buffers could reduce copies on larger videos, at
the cost of coordinating their lifetime with workers and canvas.

To repeat the comparison, set `CHROMIUM` to the pinned browser. The
commands include the two helper URLs to reproduce the raw results.
For the supplementary WebGL column, set `CHROMIUM` to a wrapper
that passes `--use-gl=angle --use-angle=swiftshader` to the same binary
and select the five WebGL paths in the table.

```sh
(
export ONCE=1 WORKERS=3 TIMEOUT=31000 VERIFY_MANIFEST=1
for group in video-frame video-color; do
  export TESTS="$PWD/out/$group.json"
  python3 -c 'import csv,json,sys; json.dump([r["path"] for r in csv.DictReader(sys.stdin, delimiter="\t")], sys.stdout)' \
    < "docs/$group-checks.tsv" > "$TESTS"
  KS_HOST= RESULTS="$PWD/out/$group-node.json" node test/wpt-suite.mjs --list
  KS_HOST=out/ks-serve RESULTS="$PWD/out/$group-native.json" node test/wpt-suite.mjs --list
  KS_HOST= RESULTS="$PWD/out/$group-chrome.json" node test/wpt-suite.mjs --list --chromium
done
)
```

### Audio encoders and decoders

At `24711b2`, the Node host passed **70 of 70** [audio codec
variants](docs/audio-codec-checks.tsv) and all **529 assertions**, up
from zero files at `3b40ac7`. Chromium 159 passed 66 files and 523
assertions. These are additional tests from the pinned WPT checkout.
None is in Kitesurf's 12,862-file selection.

| Result on these 70 variants | Goose Surf | Chromium 159 |
| --- | ---: | ---: |
| Passed | 70 | 66 |
| Opus encoder file with failed assertions | 0 | 1 |
| Files missing the AAC constant bitrate precondition | 0 | 1 |
| Timed out reading 24-bit PCM samples | 0 | 2 |

Chromium emitted a second 20 ms packet when the test expected the new
60 ms duration, reported 24 kHz where the test expected 48 kHz, and
called the error callback after a reset. Both PCM timeouts repeated in
a separate run. A timeout gives no sample values to compare.
A second full run of Goose during the reporting check passed 69 of 70.
The AAC bitrate assertion timed out. It passed in isolation with the
same deadline. The [case list](docs/audio-codec-checks.tsv) includes
both full runs.

A [separate check](test/audio-codecs.mjs) exchanged real packets on
loopback. Goose and Chromium each recovered the 1 kHz left channel and
2 kHz right channel from the other's Opus output. Chromium also
recovered both channels from Goose's AAC packets. The packaged browser
and Chromium passed all three AAC description checks on loopback.
On plain HTTP at `web-platform.test`, Chromium did not expose the
encoder, so the three checks failed there.

The 64 video codec results held steady. In both the window and worker,
the [WebCodecs interface tests](docs/webcodecs-checks.tsv) improved from
101 to 129 passing assertions each, and the transfer tests improved
from 10 to 11 of 14. All four files still failed at that revision.
[Image decoding](#image-decoding) later cleared those failures
([#73](https://github.com/mewhhaha/goose-surf/issues/73)).

The installed runtime grew by 30,480 bytes. Including all linked
libraries, it grew by 8.35 MiB. The optional module keeps the base
build small. A future streaming resampler could preserve continuity
between input blocks and improve quality over linear interpolation,
at the cost of more processing and buffering.

To repeat the 70 cases, build with the [audio libraries](docs/native.md#audio-codecs)
and set `CHROMIUM` to the reference executable.

```sh
(
export TESTS="$PWD/out/audio-urls.json" ONCE=1 WORKERS=3 TIMEOUT=31000 VERIFY_MANIFEST=1
python3 -c 'import csv,json,sys; json.dump([r["path"] for r in csv.DictReader(sys.stdin, delimiter="\t")],sys.stdout)' < docs/audio-codec-checks.tsv > "$TESTS"
KS_HOST= RESULTS="$PWD/out/audio-goose.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/audio-chromium.json" node test/wpt-suite.mjs --chromium --list
)
```

### Image decoding

At `d822f09`, the Node host passed **7 of 7** [image decoder files](docs/image-decoder-checks.tsv)
and all 118 assertions. The same selection at `24711b2` had no passes.
The files come from the pinned WPT checkout, outside Kitesurf's list.
Chromium 159 passed five files and 106 assertions. The six HLG images
below account for all 12 Chromium misses across the window and worker.

The [direct comparison](test/image-decoder.mjs) with Chromium 159 checks
decoding separately from display. The packaged browser matched metadata
and plane samples in all 23 cases. For ten planar AVIF images, the
full decoded buffers also matched byte for byte. **17 of 23** canvas comparisons
agreed within three levels per channel. On the other six, WPT expects
blue at 255 ± 3. Goose drew 255 and Chromium drew 247. The test command
reports all six differences and exits nonzero. Goose currently converts
the YUV samples to RGB without general HDR tone mapping. A higher WPT
score here establishes agreement with the expected color patches only.

Reusing the raster and AV1 decoders kept the change within existing
libraries. The installed runtime grew by 20,480 bytes. A single Goose
pass now combines color conversion and orientation for packed frames.
The previous conversion path took 18.2 seconds to run these seven files
and timed out in a worker. The final build completed in 5.0 seconds
with three workers. System load varied between runs.

A future color-managed canvas path
could handle transfer functions and display headroom consistently across
images and video. It would also require new reference measurements at
different brightness levels and more processing per pixel.

To repeat, build with [AVIF support](docs/native.md#image-decoding)
and set `CHROMIUM` to the reference executable.

```sh
(
export TESTS="$PWD/out/image-urls.json" ONCE=1 WORKERS=3 TIMEOUT=31000 VERIFY_MANIFEST=1
python3 -c 'import csv,json,sys; json.dump([r["path"] for r in csv.DictReader(sys.stdin, delimiter="\t")],sys.stdout)' < docs/image-decoder-checks.tsv > "$TESTS"
KS_HOST= RESULTS="$PWD/out/image-goose.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/image-chromium.json" node test/wpt-suite.mjs --chromium --list
node test/image-decoder.mjs
)
```

### Video encoders and decoders

The Node host at `3b40ac7` passed **62 of 64** [codec variants](docs/video-codec-checks.tsv)
and 432 assertions. The same selection on `a6f1e37` passed zero.
These are separate from the frame tests above. Each row represents a
window or dedicated worker URL, including the query strings declared
by the pinned WPT files. Chromium 159 passed 60 variants and 428
assertions. The two URLs that passed only in Goose were the window
and worker versions of `video-encoder.https.any.js`. Chromium failed
the reconfiguration and reset assertions in both.

Both browsers failed the optional H.264 High Level 6.2 precondition
in the window and worker. The request is for 7,680 × 4,320 video.
Goose limits each dimension to 2,048 pixels. Both failures count.
[Issue 73](https://github.com/mewhhaha/goose-surf/issues/73) tracks
the remaining media work.

The [interoperability check](test/video-codecs.mjs) sends video both
ways between the packaged browser and Chromium. All ten combinations
passed for VP8, VP9, AV1 and H.264 with either AVC or Annex B framing.
Each receiver decoded three frames and verified dimensions, timestamps
and colors. Without the module, Goose reported all five configurations
as unsupported.

The installed runtime grew by 12,360 bytes from `a6f1e37`. Counting
all linked libraries, the increase was 11.01 MiB, mostly libaom and
libvpx. These [software codecs](docs/native.md#encoding-and-decoding-video)
run one task per operation on the calling thread. A dedicated worker
keeps that work off the page thread. A shared decoder buffer pool could
reduce copying, but would need to coordinate frame lifetimes across
decoding, painting and worker transfers.

To repeat the HTTPS selection with the same WPT checkout and the
reference executable in `CHROMIUM`, run

```sh
(
export TESTS="$PWD/out/video-codec.json" ONCE=1 WORKERS=3 TIMEOUT=31000 VERIFY_MANIFEST=1
python3 -c 'import csv,json,sys; json.dump([r["path"] for r in csv.DictReader(sys.stdin, delimiter="\t")], sys.stdout)' \
  < docs/video-codec-checks.tsv > "$TESTS"
KS_HOST= RESULTS="$PWD/out/video-codec-node.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/video-codec-chrome.json" node test/wpt-suite.mjs --list --chromium
node test/video-codecs.mjs
)
```

### Absolutely positioned boxes

In a [190-file positioning comparison](docs/abspos-checks.tsv) at
`5162d03`, both Goose hosts passed **182 files**, up from **107** on
the Node host at `c1786c1`. No file stopped passing. Chromium 159 passed
181. Goose passed those 181 and `justify-self-static-position-htb-rtl-htb.html`.
Of the 190 files, 80 come from the pinned upstream selection and 110 are
additional cases from the same checkout. The 68 files shared with the
2,808-file screen suite kept their previous results. All 75 gains came
from outside the screen suite.

- [Alignment](https://github.com/mewhhaha/goose-surf/issues/40) gained
  65 passes. The containing block determines which way each axis runs.
  With automatic insets, an inline parent supplies the line height, and
  text in visual order determines which line contains the box.
- [Flexbox](https://github.com/mewhhaha/goose-surf/issues/38) gained eight
  passes, including vertical rows and columns. [Grid](https://github.com/mewhhaha/goose-surf/issues/37)
  gained two when an ancestor outside the grid positioned the item.

Eight files still failed in both browsers. Six reported the same 72
failed assertions for safe alignment. The top-layer popover test differed
from its reference by 10,000 pixels in each browser. In
`grid-abspos-staticpos-align-self-safe-001.html`, the two browser images
matched pixel for pixel at 800 × 600. Each differed from the reference
by 1,386 pixels. The [Grid geometry test](test-engine-grid.mjs) also
checks 24 positioned items with safe and unsafe alignment.

To repeat the comparison, set `CHROMIUM` to the pinned browser and run

```sh
(
export TESTS="$PWD/out/abspos.json" ONCE=1 WORKERS=4 TIMEOUT=31000 VERIFY_MANIFEST=1
python3 -c 'import csv,json,sys; json.dump([r["path"] for r in csv.DictReader(sys.stdin, delimiter="\t")], sys.stdout)' \
  < docs/abspos-checks.tsv > "$TESTS"
KS_HOST= RESULTS="$PWD/out/abspos-node.json" node test/wpt-suite.mjs --list
KS_HOST=out/ks-serve RESULTS="$PWD/out/abspos-native.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/abspos-chromium.json" node test/wpt-suite.mjs --list --chromium
)
```

### Smooth scrolling

On the [scroll selection](docs/smooth-scroll-checks.tsv) Goose went from
**25 to 39 of 39** URLs on the Node host. Both hosts at `18d3aaa` passed
**303 of 303** assertions. Chromium 159 passed 301. Its two misses were
an unresolved promise after iframe removal and a Left key that failed
to interrupt a vertical scroll at the horizontal boundary.

[Scroll requests](https://github.com/mewhhaha/goose-surf/issues/42) now
advance before animation frame callbacks. A new request resolves the
previous promise with `interrupted: true`. Repeating a destination keeps
the animation clock running. For [nested scrollIntoView](https://github.com/mewhhaha/goose-surf/issues/41),
outer scrollports aim at the target's projected position once inner
scrolls finish. The curve approximates Chromium at 60 Hz. A busy page
can delay frames because scrolling shares the page's script thread.

The selection covers 18 CSSOM View files and 21 declared `?include=`
variants of three scrollend files. One of the 39 URLs also appears in
the pinned 151-file scrolling selection. That run stayed at **142 passes,
6 failures and 3 timeouts** on Node. Both browsers failed the three bare
scrollend URLs when all their variants ran in a single document. These
results remain in the pinned totals.

The `smoothScrolling` Playwright check runs two scrollers concurrently
and interrupts one while the other keeps moving. Playwright's own
scroll and mouse wheel selection passed 19 cases on the native host
and skipped one involving `display: contents`. The ten overflow fixtures
matched Chromium in geometry and every viewport pixel.

Use `CASES=docs/smooth-scroll-checks.tsv` in the selection script
above with five workers. Add this Node run inside the same subshell
for the third column. The second command repeats the pinned selection.

```sh
KS_HOST= RESULTS=out/scroll-node.json node test/wpt-suite.mjs --list
(
  unset TESTS
  KS_HOST= RESULTS=out/scroll-pinned.json node test/wpt-suite.mjs --list \
    /css/cssom-view/ /dom/events/scrolling/ /css/css-scroll-snap/ \
    /css/css-scroll-anchoring/ /css/scroll-animations/
)
```

#### Scroll completion and reflow

The [#42 comparison](tools/check-scroll.py) covers 15 pinned files at WPT
`ed5a113c628a2fe255aad1861b2b6e6c230b1817`. The 37 URLs include 21
isolated script variants, seven wheel variants and the combined resize
control. The fixed background document is a pixel reference for the smooth
scroll test. The inner frame is loaded by its parent. Neither support
document has a standalone testharness result.

* [Input traces](test/scroll-events.mjs) check event target, order and
  a single completion after script, wheel, smooth and touch movement.
  They count animation samples separately and check the final offset.
  Unchanged offsets and contained input at the limit produce no completion.
* A rendered wheel target stays latched at the same pointer location
  through resize. Hiding or removing it forces a new hit test. Separate
  CDP wheel commands in Chromium can target a new element after resize.
  At a measured 2× page scale the visual viewport moves independently of
  the layout viewport. The shell may deliver visual wheel completion
  before its scroll callback. Goose delivers scroll first. When one
  pan moves both viewports, Chromium can assign identical timestamps to
  both completions. The report records this as a failed WPT assertion
  and requires strict visual-before-window ordering on both Goose hosts.
* Reflow preserves the mandatory snap area on each axis if it remains
  eligible. Moving or resizing a preceding sibling can move the snapped
  area even when another item now occupies its old offset. A new explicit
  scroll selects a destination again. Active drags and smooth scrolls
  finish before layout snapping. Proximity snapping remains a distance
  heuristic. [CDP input](CDP.md) describes pinch, speed and inertia limits.

The iframe test can time out at a scrollbar gutter click after touch
passes. The report distinguishes this exact stop from a full pass. The
separate frame checks exercise wheel and script delivery to the element
and child document and check that the parent stays still.

```sh
node test/playwright-features.mjs scrollResnap scrollDispatch scrollWheelRetarget \
  scrollViewport scrollGestures scrollPinch touchScroll pinch smoothScrolling \
  scrollSnap scrollEndInLocalFrame scrollEndWheelInExternalFrame
python3 tools/check-scroll.py out/pr-wpt
```

Use `KS_HOST=out/ks-serve` for native or `--chromium` with the pinned
`CHROMIUM` shell for the Playwright command. The Python command reads the
three reports produced by Browser regressions.

### Printed pages

The screenshot runner switches to print media and captures one viewport.
The [print diagnostic](test/print-checks.mjs) prints 16 self-contained
fixtures and their references to PDF. It compares all pages at 96 dpi
within each browser and leaves the PDFs and page images in `out/`.
These measurements are separate from the 2,808-file score above.

| Browser | Matching page counts | All pages pixel-identical to reference | Expected mismatch |
|---|---:|---:|---:|
| Goose Surf `163d648` | 11/15 | 0/15 | Unmeasured |
| Goose Surf `7795303` | 15/15 | 15/15 | 1/1 |
| Goose Surf `53d234b` | 15/15 | 15/15 | 1/1 |
| Goose Surf `cbb87a4` | 15/15 | 15/15 | 1/1 |
| Goose Surf `abba8c7` | 15/15 | 15/15 | 1/1 |
| Goose Surf `18d3aaa` | 15/15 | 15/15 | 1/1 |
| Goose Surf `abdf146` | 15/15 | 15/15 | 1/1 |
| Goose Surf `5d0757a` | 15/15 | 15/15 | 1/1 |
| Goose Surf `df71a01` | 15/15 | 15/15 | 1/1 |
| Goose Surf `6080d40` | 15/15 | 15/15 | 1/1 |
| Goose Surf `1a05530` | 15/15 | 15/15 | 1/1 |
| Goose Surf `c1786c1` | 15/15 | 15/15 | 1/1 |
| Goose Surf `02e245b` | 15/15 | 15/15 | 1/1 |
| Goose Surf `5184f25` | 15/15 | 15/15 | 1/1 |
| Goose Surf `ecadaf5` | 15/15 | 15/15 | 1/1 |
| Goose Surf `9d7a100` | 15/15 | 15/15 | 1/1 |
| Goose Surf `b45a258` | 15/15 | 15/15 | 1/1 |
| Goose Surf `9db1d92` | 15/15 | 15/15 | 1/1 |
| Goose Surf `9f9b7c0` | 15/15 | 15/15 | 1/1 |
| Goose Surf `1f641cc` | 15/15 | 15/15 | 1/1 |
| Goose Surf `1931238` | 15/15 | 15/15 | 1/1 |
| Goose Surf `a46dfdc` | 15/15 | 15/15 | 1/1 |
| Goose Surf `82aefdc` | 15/15 | 15/15 | 1/1 |
| Goose Surf `fdce47e` | 15/15 | 15/15 | 1/1 |
| Goose Surf `81c2f5b` | 15/15 | 15/15 | 1/1 |
| Goose Surf `5f88739` | 15/15 | 15/15 | 1/1 |
| Goose Surf `c8648ea` | 15/15 | 15/15 | 1/1 |
| Goose Surf `20cb7bd` | 15/15 | 15/15 | 1/1 |
| Goose Surf `4d250ad` | 15/15 | 15/15 | 1/1 |
| Goose Surf `7e7cb4f` | 15/15 | 15/15 | 1/1 |
| Goose Surf `09a7f14` | 15/15 | 15/15 | 1/1 |
| Goose Surf `464591e` | 15/15 | 15/15 | 1/1 |
| Goose Surf `5e07218` | 15/15 | 15/15 | 1/1 |
| Goose Surf `f9543fa` | 15/15 | 15/15 | 1/1 |
| Goose Surf `98cc14a` | 15/15 | 15/15 | 1/1 |
| Goose Surf `47938b7` | 15/15 | 15/15 | 1/1 |
| Chromium 159 | 15/15 | 10/15 | 0/1 |

The last fixture compares a table containing a frameset with a blank
document. Both first pages are blank. Goose printed a second page for
the overflowing frameset. Chromium printed one page for each document.
All 14 print cases still failing in the single-viewport runner passed
their separate PDF checks.

Goose now chooses breaks during layout and repeats table headers and
footers. In Chromium, the four table references and one transform
reference had pixel differences. The control specifies 5 × 3 inch or Letter paper with
half-inch margins, or 400 px square paper with zero margins.

When a fixture declares its own paper size, the diagnostic prints it
again with `preferCSSPageSize: true` and no API dimensions or margins.
In both browsers, all 62 page images from 24 CSS-sized PDFs matched
their own explicit-paper controls byte for byte. Goose reproduced 75 of
the 83 explicit-paper rasters from `a8b5ddf`. The eight changed rasters cover the two
`not-at-page-edges` pairs. Each kept an exact match to its reference
and reduced the sum of absolute grayscale differences against Chromium.
The `cssPaper` feature check covers direct and streamed output, CSS variables in
print rules, fixed paper and recovery after invalid margins.

#### Fragmentation across printed sheets

At `d42676a`, Goose passed **70 of 70** pinned CSS Break print cases,
up from 41 at `334f22f`. Chromium 159 passed 60. Each browser prints
the fixture and its reference separately. The [case list](docs/fragmentation-print.tsv)
records all 68 expected matches and both expected differences.
Thirteen files also appear in the screen selection.

The 29 gains cover 18 flex layouts, four tables, four vertical layouts,
a grid, a float and a block inside an inline. Both Goose and Chromium
passed [eight independent content checks](docs/issue-review.md#print-fragmentation).
Goose kept all **177/180** passes in the separate CSS Page suite below.
Chromium also missed the three remaining references.

[#44](https://github.com/mewhhaha/goose-surf/issues/44) remains open.
Both hosts passed all 294 files in the
[expanded flex selection](docs/issue-review.md#wrapped-columns-and-height-limits).
The [column tests](docs/column-fragmentation.tsv) still include 37 misses.
Nested column overflow, positioned descendants and spanning grid items
need further work. The separate CSS Page comparisons still have the
three differences below.

#### Named pages and paper sizes

The [page rule check](test/page-rules.mjs) prints 80 additional pairs from
the pinned CSS Page suite. It compares 96 dpi rasters within each browser,
honoring the test's `reftest-pages` selection when present. Both runs use
`preferCSSPageSize` and print backgrounds. The [case list](docs/page-rule-checks.tsv)
records each result for [#44](https://github.com/mewhhaha/goose-surf/issues/44).

| Paper supplied by the runner | Goose `fb8ed92` | Goose `5d0757a` | Chromium 159 |
|---|---:|---:|---:|
| WPT, 5 × 3 inches with half-inch margins | 25/80 | 79/80 | 73/80 |
| Letter, zero margins | 25/80 | 77/80 | 71/80 |

With WPT paper, 55 cases gained an exact match and one lost it.
In `page-name-abspos-002-print.html`, Goose and Chromium both split
two differently named children of an absolutely positioned block
across two sheets. Its reference keeps them together. The similar
`page-name-003-print.html` leaves the insets automatic and expects two
sheets. Both browsers match that reference. On Letter, both also miss
`page-rule-specificity-002` and `page-size-001`. Their references rely
on landscape paper and half-inch margins respectively.

In both runs Goose matched six references that Chromium missed, covering
cascade layers, flex items, margins and zero-height blocks. Matching a
reference alone does not establish that the browsers render identical pages.

Goose resolves named pages and `:first`, `:left` and `:right` per sheet.
The `pageSelectors` feature check covers nested blocks, direction changes,
a horizontal positioned block in a vertical document and screen layout
after printing. Width changes can trigger up to four layout passes.
Blank sheet insertion, margin boxes and general nested fragmentation
remain open. Rounding can move scaled content by a pixel at 96 dpi.
Selection of outlined font glyphs remains unverified.

#### Page boxes and fixed content

The [expanded print check](docs/print-page-checks.tsv) includes all 180
top-level `*-print.html` files in the pinned `css/css-page` directory.
This includes the 80 above. It serves the original files over loopback
with their fonts, images and child documents. Four pairs require a
pixel or page-count difference. The others require an exact match.

| WPT paper, 96 dpi | Goose `5d0757a` | Goose `df71a01` | Goose `6080d40` | Goose `1a05530` | Goose `c1786c1` | Chromium 159 |
|---|---:|---:|---:|---:|---:|---:|
| All 180 pairs | 130 | 165 | 169 | 172 | 177 | 135 |
| Fixed positioning | 0/14 | 13/14 | 13/14 | 13/14 | 13/14 | 13/14 |
| Page boxes | 1/12 | 11/12 | 11/12 | 11/12 | 11/12 | 8/12 |
| Margins and inherited values | 7/14 | 14/14 | 14/14 | 14/14 | 14/14 | 14/14 |
| Monolithic overflow | 23/31 | 24/31 | 26/31 | 26/31 | 31/31 | 6/31 |
| Print media queries | 0/3 | 0/3 | 1/3 | 3/3 | 3/3 | 3/3 |
| Independent content checks | 0/11 | 2/11 | 9/11 | 11/11 | 11/11 | 11/11 |

The `47938b7`, `98cc14a`, `f9543fa`, `5e07218`, `464591e`, `09a7f14`, `7e7cb4f`, `4d250ad` and `20cb7bd` runs matched `c8648ea` on every pair, including the three
misses. All 11 independent content checks passed. All 337 PDFs passed
`qpdf --check`.

At `c1786c1` all 172 previous passes held. Both paper setups kept every result in the
original 80 pairs. The table compares each browser to its own references.
The numbers do not measure pixel equality between browsers.

Fixed content repeats on each sheet unless a local ancestor establishes
its containing block. Floats stop affecting later fragments at the break.
The PDF writer paints page backgrounds, borders, padding and outlines,
uses opacity for translucent colors and rotates sideways text runs.
Axis-aligned canvas gradients use up to 1,024 bands per sheet.

The [content checks](test/print-content.mjs) caught six pairs that matched
because both PDFs omitted artwork. All six now show the artwork. The
green PNG in `page-background-image-print.html` also matches its reference.
A dash in the case list means there was no independent content check.

- Print-only URLs load before PDF generation. The screen painter draws
  images and [masks](https://github.com/mewhhaha/goose-surf/issues/57)
  in tiles up to 512 × 512 CSS pixels. The PDF stores transparency separately
  and can reuse artwork across pages. The 98 px wide repeating background
  in `page-background-003` matched all 49,000 source pixels across two sheets.
- The [print checks](test/print-checks.mjs) also verify transparency, seams,
  selectable text, background suppression and screen styles after printing.
  At 1× and 2× scale, both browsers used the requested printable area for
  media queries even when CSS selected a different paper size.
- Oversized downloaded glyphs now paint on both sides of a page break.
  Closing contours explicitly removed a one-pixel seam on the 96 dpi
  rasters in `monolithic-overflow-024` and `025`.

The [frame fix](https://github.com/mewhhaha/goose-surf/issues/44) measures
each child after print layout and embeds its drawing commands in a clipped
PDF form. Text stays selectable across origins. Both media-query fixtures
printed 10,000 green pixels and no red in each browser. The nested-frame
check prints after taking a screenshot and verifies the child's new viewport,
text, image opacity, clipping and return to screen layout. Documents with
frames need an extra layout pass and temporarily hold the child resources
until the parent PDF is ready.

Only the five previously failing overflow tests changed their page images
since `1a05530`. All 180 reference images or page sequences stayed identical.

- An oversized cell can run under a repeated header or footer. Text after
  the cell starts below the header and moves to the next page if it
  would overlap the footer. This brought `monolithic-overflow-016`
  from five pages to four and moved the second row in `023` up 30 px.
  The short tail of the table must fit on one sheet. Longer tails and
  page-size changes within a table still need per-row break tracking.
- A wrapper that fits on the next page moves with its first unbreakable
  child. In `018`, this keeps the red background off the third sheet.
  In `031`, the yellow block now extends to the bottom of the fifth
  page without extra copies of the outer border.

At `4532a7f`, the full CSS Page run repeated **177/180** for Goose
and **135/180** for Chromium 159. Both passed all eleven content
checks. The [per-sheet comparison](docs/print-differences.tsv) records
the three Goose misses in both browsers. It gives the number of
pixels that differ, the largest channel difference on a 0–255 scale
and the bounding rectangle, including its endpoints. The
[diagnostic](tools/compare-print.py) reads the original runner hashes
and checks the saved rasters before measuring differences. It keeps
the runner's verdict, including deliberate differences. Pass the
directory printed by `node test/page-rules.mjs --all` as follows.

```sh
python3 tools/compare-print.py "$PRINT_DIR"
python3 tools/compare-print.py "$PRINT_DIR" page-box-005-print.html
```

**Three pairs still fail** in both Goose and Chromium 159. One is the
positioned block described above. The other two differ in raster shading.
The second page of `fixedpos-with-iframe` differed
by one level per RGB channel at two pixels in Goose and three in Chromium.
Both PDFs contained the child's text. A separate 96 dpi render with
`pdftocairo` matched both pages exactly. The pinned `pdftoppm` result
still determines the score. Painting an opaque white sheet removed
the difference in a local experiment but lost the reference's transparency.
In `page-box-005`, only the first sheet differed, by at most one level per
RGB channel in Goose and two in Chromium. A local experiment with an
isolated PDF transparency group removed the two differing pixels in
`fixedpos-with-iframe` but left the page box mismatch. Both failures
still count in the unmodified run.

Use the native build, pinned WPT checkout, Playwright and Poppler's
`pdftoppm` and `pdftotext`. Omit `CHROMIUM` to check Goose alone. Each page rule run
writes PDFs, rasters and JSON under `out/` before returning a nonzero
status if Goose misses an expected comparison. Pass the directory printed
by `--all` to the content checks.

```sh
export KITESURF_TEST_DEPS="$PWD/examples" CHROMIUM=/path/to/chromium
node test/print-checks.mjs
VERIFY_MANIFEST=1 node test/page-rules.mjs
VERIFY_MANIFEST=1 node test/page-rules.mjs --letter
VERIFY_MANIFEST=1 node test/page-rules.mjs --all
node test/print-content.mjs out/page-rules-REPLACE_WITH_RUN_ID
```

## Acceptance record

| Area | Verified result | Evidence |
| --- | --- | --- |
| Browser clients | All three Playwright and all three Puppeteer todo examples pass unchanged | [Upstream client runner](test/upstream-todo.mjs) |
| State and output | Each add action sends one POST, adds a visible third row, changes the count and clears the input. The runner captures both PNG states and checks inline and streamed PDFs. | [Todo acceptance](#first-upstream-browser-acceptance-test) |
| JavaScript and DOM | The native VM runs page scripts, promises and events. Collection preserves closures, active iterators and handles between commands. | [VM differential tests](test-js-engine.py), [collector tests](test-engine-gc.py), [page tests](test-engine-offline.py) |
| Browser APIs | 307 local Playwright cases pass with `KS_WEBGL2=1` on the packaged Linux build and the Node host, covering navigation, evaluation, input, network fixtures, text decoding, storage, frames, workers, observables, downloads, screenshots, PDF, animations and screencasts. | [Feature tests](test/playwright-features.mjs) |
| Platform services | Native tests cover four SHA digests, AES-GCM, AES-CTR, AES-CBC, HMAC, HKDF, symmetric JSON Web Keys, localized display names, numbers, units, dates, ranges, relative times and lists, plural forms, collation and grapheme boundaries. A local comparison of CJK, Arabic, Thai and emoji text with Fontconfig matched Chromium's 190 px content height. | [Native adapter](docs/native.md#networking-and-platform-apis) |
| Streaming | The page reads the first binary chunk before asking the server to send the rest. Reader cancellation closes the pending request. Both hosts and Chromium passed. The native host decodes compressed streams through GIO filters. | [HTTP tests](test/playwright-features.mjs), [encoding comparisons](test/content-encoding.mjs) |
| Resource limits | One native engine slot can be reused after both an oversized reply and an oversized request. The host rejects a second concurrent page at that limit. | [Native limit checks](test/native-limits.mjs) |
| CDP coverage | All 197 pinned commands have handlers or event subscriptions. Some support is partial. | [Command inventory and limitations](CDP.md) |
| Layout and painting | All 28 `test-engine-*.mjs` suites passed, covering text, tables, grid, scrolling, focus, images, layers, filters and SVG. Each suite defines its own checks. | [Native engine checks](#new-engine-offline-checkpoint) |
| Web platform | In alpha 1, on the first attempt 11,442 of 12,862 files passed, including 9,651 of 9,695 expected by Kitesurf. The packaged Linux engine ran with the Node host. | [Full suite and retries](#web-platform-baseline) |
| Animation accuracy | At `499faee`, 123 of 124 selected WPT files passed, including all 116 recorded as passing upstream. Both browsers missed the same interface assertion. | [Animation checks](#animation-checks) |
| Original renderer | The offline renderer and pipe fixtures remain available alongside the native browser. | [Renderer history](#original-renderer-and-protocol-history) |

At `59be815`, the Linux x64 package and Node host each passed
**384 of 422** pinned Puppeteer cases on the first attempt. Twelve failed and 26
were skipped. All 422 outcomes matched the [saved Chromium 159 run](docs/releases/v0.1.0-alpha.2/puppeteer-results.tsv).
Of the 348 cases Kitesurf expects to pass, three still fail in both
browsers. They cover circular objects, attaching a shadow root during a
wait and a client redirect. In the last case the test expects the first
URL and both browsers reported the destination. Two other failures came
from fixtures that try to launch a separate Chrome 156 executable. It was
unavailable, so those results tell us nothing about Goose behavior.

The [debugger](https://github.com/mewhhaha/goose-surf/issues/97) now
preserves the name and message when a page throws a `DOMException` or
rejects a promise with one. This restored one Puppeteer pass since
`5184f25`. A fresh run of the 52 evaluation cases on Chromium 159 matched
both hosts, including five failures and five skips. The inspector reads
the built-in fields without executing page getters. In a separate check
Chromium read a subclass getter during inspection and Goose left it alone.

The [DOM and CSS checks](test/playwright-features.mjs) cover node
inspection, child events, hit testing and style changes on both hosts.
A command with a handler may still lack options or events.

The Playwright page screenshot selection passed all 67 tests, up from 64.
Blinking caret, box shadows and a WebGL triangle strip now pass. The
[software WebGL module](docs/native.md#software-webgl) now draws
textured 3D scenes using Mesa. Both WebGL paths are single-sampled.
Same-origin popup adoption preserves DOM handles and listeners in the
shared VM.

### URL handling and keyboard deletion

[URL compatibility](https://github.com/mewhhaha/goose-surf/issues/35)
at `676f0b9` reached **62 of 62** files and **12,406 of 12,406**
assertions on Linux with ICU 78.3 and on Node 24.19.0 and 26.13.1.
Node 24 previously passed 48 files and the native host passed 59.
ASCII labels now stay in the URL parser. Unicode names use non-transitional
mapping with bidirectional and joiner checks in the optional ICU module.
The native and Node hosts share the fallback for newer characters.
The local WebSocket echo and native origin policy checks passed. Both
WebSocket interface files passed on both hosts. Four Fetch and WebSocket
files passed all 83 blocked-port checks apiece but missed the positive
proxy control on both hosts and Chromium. The runner has no PAC proxy.

At `d84c590` the native HTTP host preserved literal percentages in paths
and queries alongside escapes such as `%20`. All 23 affected CSS border
and shadow variants passed on rerun, up from zero. The initial native
run passed 2,739 of 2,807 HTTP files. One HTTPS file runs only on Node.
The other difference from the Node run was
`same-origin-grand-child-iframe.sub.html`. It timed out on both native
runs because the default WPT server names a second site outside the
native host’s loopback policy. With the same file served by WPT using
`browser_host=localhost` and `alternate_hosts.alt=127.0.0.1`, the native
host loaded all three frames and passed the assertion. This separate
check does not replace the timeout.

[Keyboard deletion](https://github.com/mewhhaha/goose-surf/issues/22)
at `60db233` passed **1,533 of 1,916** input-event checks, up from
**1,322** with no lost passes. Eight of nine files still failed.
Chromium 159 also missed those eight files. Deleting a selection made at a paragraph
or list boundary now preserves the editable text container. When two
items join, the rest of the second item after a line break stays in
its own item. Deleting an inline image now reports its position in
the parent to `beforeinput` listeners.

[List and paragraph deletion](https://github.com/mewhhaha/goose-surf/issues/64)
at `727131a` passed **1,697 of 1,916** input-event checks. The same
eight files still failed. The 164 additional passes include 132 list
checks, 21 forward deletion checks and 11 Backspace checks. No previous
assertion stopped passing. The separate 305 editing, range and selection
files kept all 231 passes and the same 179,408 passing assertions.

A trailing break can hold a caret without adding another line to delete.
Joining paragraphs now preserves a visible break and the width of leading
spaces moved from preformatted text. The editor recomputes the operation
if a `beforeinput` listener moves the caret.

When a whole list has a protected first or last item, the pinned tests
expect one writable item to remain. Chromium 159 sometimes leaves the
list unchanged instead. Goose follows the fixture. Cancel, undo and redo
passed 16 checks on each host, including restoration of the original
protected node. The typing file expects `input` on an empty editor,
where Chromium emits only `beforeinput`. Goose follows the typing fixture.

At `d45d397`, [Backspace and Delete](https://github.com/mewhhaha/goose-surf/issues/22)
passed **1,701 of 1,918** input-event checks in both shared and fresh
contexts. All 1,697 previous passes held. Backspace now reports the
range of the empty paragraph inside a nested editor. Two range checks
started passing and the fixtures ran two additional markup checks.
Eight of nine files still failed. When the only selected list item
is empty, the keyboard fixture expects Delete to remove the list.
Chromium sometimes keeps the empty list.

At `c930beb`, Goose passed **1,760 of 1,918** [input-event checks](docs/input-event-checks.tsv)
in shared and fresh contexts. All 1,701 previous passes held.
[Keyboard deletion](https://github.com/mewhhaha/goose-surf/issues/22)
now outdents a lone empty list marker without consuming the following
item. This recovered 56 checks. Two more passed when a key at a paragraph
boundary stopped reporting an edit. Meta+Delete on Linux no longer
removes text, which recovered one more.

Eight of nine files still failed. Chromium 159 passed 1,314 assertions
and missed all 158 that Goose missed. The messages matched on 105 of
those. For example, when Delete starts just before a horizontal rule,
the fixture targets the rule. Goose extends the range into the following
text and Chromium ends it just before the rule.

The [driver](test/wpt-testdriver.patch) at `774ff95` ends a click sequence
on a non-modifier key. Previously it could turn separate clicks into a
triple-click and select the whole paragraph across typing. Both browser
runs used that fix. Rerunning the previous engine with the updated
driver reproduced all nine files' pass counts and failed assertion names.

Both hosts matched Chromium 159 on **1,327 of 1,327** direct
[editing comparisons](test/editing-keys.mjs). The previous engine matched
1,263 on the expanded suite. The 64 new cases cover keyboard shortcuts,
caret placement, target ranges across inline formatting and undo.

Six further checks use the pinned list expectations. Both hosts passed
all six. Chromium moved the inner ordered item into the previous list in
two cases. The other four check cancellation and history when Delete
targets an empty nested marker. Chromium reported a different target
range in all four, including when a listener canceled the edit.

The wider run retained 235 passing files and 179,442 passing assertions
across editing, ranges and selection. The packaged Linux browser passed
303 of 304 Playwright feature checks. [Streaming compression](https://github.com/mewhhaha/goose-surf/issues/94)
exceeded 15 seconds, including when run alone on both builds. With a
longer diagnostic timeout it finished in 19.97 seconds on `d45d397` and
21.75 seconds on `c930beb`. Those single trials do not establish a speed
change. The timeout remains in the first-run result.

In a separate run under heavy load, the three streaming compression
calls took 26.42 seconds in total. Only 0.37 seconds elapsed inside the
page callbacks, including compression, decompression and cancellation.
To isolate the cost of transferring data, we sent a plain array of
131,072 byte values to an identity function and checked every returned
value. Median round trips over three trials were

| Browser | Playwright `page.evaluate` | CDP `Runtime.callFunctionOn` by value |
| --- | ---: | ---: |
| Goose Surf `c930beb` | 4,912 ms | 401 ms |
| Chromium 159 | 2,834 ms | 120 ms |

These paths use different serializers. The original feature check still
uses Playwright and its 15-second limit.

At `47938b7`, `98cc14a`, `f9543fa`, `5e07218`, `464591e`, `09a7f14`, `7e7cb4f`, `4d250ad`, `20cb7bd`, `c8648ea`, `5f88739`, `81c2f5b`, `fdce47e`, `82aefdc` and `a46dfdc`, all 311 native Playwright feature checks
and all 28 layout suites passed.

At `1931238`, **all 311 Playwright feature checks passed** on native
Linux with WebGL 2 and Brotli enabled. All 28 layout suites passed.
The packaged browser passed all 1,353 Intl402 scripts at the pinned
Test262 revision `feba3add` after the ICU line breaking changes.

At `1f641cc`, all 311 Playwright feature checks passed on native
Linux with WebGL 2 and Brotli enabled. Streaming compression took
11.88 s. All 28 layout suites also passed.

At `9f9b7c0`, all 311 Playwright feature checks passed on native
Linux with WebGL 2 and Brotli enabled. Streaming compression took
7.72 s. All 28 layout suites also passed.

At `9db1d92`, all 311 Playwright feature checks passed on native
Linux with WebGL 2 and Brotli enabled. Streaming compression took
7.57 s in this run.

At `b45a258`, all 311 Playwright feature checks passed on native
Linux with WebGL 2 and Brotli enabled. The runner reported 15.35 s
for streaming compression. Its timing remains close to the limit.

At `9d7a100`, **310 of 311 Playwright feature checks** passed on native
Linux, including the new [soft hyphen check](#client-rectangles).
Streaming compression exceeded the 15-second limit in the full run
and in isolation. The previous package also timed out in a paired
check. In a separate diagnostic, running each format with the original
payload and assertions took 6.49 s for gzip, 4.62 s for deflate and
5.41 s for raw deflate. All three passed separately. The combined
test still counts as a timeout.

At `ecadaf5` all **310 Playwright feature checks** passed on native Linux,
including both new [layout checks](#css-lists-and-direct-pixel-comparisons).
Streaming compression took 13.57 seconds.

At `4b41635` all 308 Playwright feature checks reported a pass on the
native Linux build, including the four optional WebGL 2 and Brotli checks.
Streaming compression completed in 16.95 seconds in the full run. The
JavaScript timer did not enforce a hard deadline. In isolated trials
with the same limit, the new package took 11.67 and 12.04 seconds. The
previous package took 13.31 and 11.55 seconds. Both builds remain
sensitive to machine load.

The [array transfer measurements](docs/benchmarks.md#json-serialization-and-value-comparisons)
show where the time went. Playwright spent much of its client CPU time
validating values. Avoiding unnecessary string conversions in Goose and
speeding up `Object.is` cut median browser CPU per Playwright round trip
from 375 to 260 ms. The two builds split the elapsed-time wins evenly.

### Follow-up on alpha 2 platform failures

The [113 selected URLs](docs/platform-gap-checks.tsv) all missed in
alpha 2. At `abba8c7` the Node host passed 13 and Chromium 159 passed
26. Six passed in both, seven only in Goose and 20 only in Chromium.
Both missed the other 80. Eight of those 20 check permission elements.
[All eight passed at `abdf146`](#permission-controls). With one
[worker wait](#worker-waits), four [frame cases](#nested-frames-and-document-domains)
and both [WebCodecs interface files](#webcodecs-data-objects) now
passing, **15 of the original 20** have passed on follow-up runs.
The other five cover shared memory, sibling frames and
which window runs event listeners or creates broadcast channels.
Nine of the 113 also appear in the rendering suite.

Twelve script tests declared only worker globals. Their window URLs
timed out in both browsers. The [26 declared worker variants](docs/worker-script-checks.tsv)
passed all **56 assertions** in both browsers, covering classic and module
workers, dynamic imports, microtask ordering and `import.meta`.
We count those [module checks](https://github.com/mewhhaha/goose-surf/issues/77)
separately and keep all 12 window timeouts in the original results.

Use the pinned WPT checkout and set `CHROMIUM` to the reference executable.
The four service worker variants use loopback and one worker.

```sh
(
export KS_HOST= ONCE=1 VERIFY_MANIFEST=1 WPT_HOST=web-platform.test
for set in platform-gap named loopback; do
  case $set in
    platform-gap) file=docs/platform-gap-checks.tsv; WORKERS=4; TIMEOUT=31000 ;;
    named) file=docs/worker-script-checks.tsv; WORKERS=5; TIMEOUT=12500 ;;
    loopback) file=docs/worker-script-checks.tsv; WPT_HOST=127.0.0.1; WORKERS=1; TIMEOUT=12500 ;;
  esac
  export WORKERS TIMEOUT WPT_HOST TESTS="out/$set-tests.json"
  python3 -c 'import csv,json,sys
with open(sys.argv[1]) as f:
    rows = csv.DictReader(f, delimiter="\t")
    print(json.dumps([r["path"] for r in rows if r.get("host", "platform-gap") == sys.argv[2]]))' \
    "$file" "$set" > "$TESTS"
  RESULTS="out/$set-node.json" node test/wpt-suite.mjs --list
  RESULTS="out/$set-reference.json" node test/wpt-suite.mjs --list --chromium
done
)
```

### Permission controls

The [21 permission element checks](docs/permission-element-checks.tsv)
went from **0 of 21** on the Node host at `18d3aaa` to **21 of 21** at
`abdf146`. Both Goose hosts and Chromium 159 passed all 235 assertions.
Eight URLs are part of the 20 Chromium-only passes above. The other
13 extend coverage to display values, size bounds, fallback content,
URL reflection and install events.

In the 791-file selection covering permission elements, forms, widgets,
display, ruby, accessibility, DOM events and HTML DOM, the Node host
went from 759 to **767 passes**. Only those same eight files changed.
The other 24 misses include nine timeouts and one harness error.

[Issue #72](https://github.com/mewhhaha/goose-surf/issues/72) covers
these experimental controls. Goose draws a label and icon, exposes a
button to assistive technology and keeps fallback children in the DOM.
On the local comparison page, all three controls matched Chromium's
default width and height. Icon outlines and text antialiasing still
differ. Display changes trigger validation on a rendering frame.
Validation does not cover every visibility or policy check. Location
and media requests use the existing providers on trusted activation.
The browser has no app installation service.

### Worker waits

The [six worker wait checks](docs/worker-wait-checks.tsv) cover four
execution environments. The Node host went from **2 to 4 of 6** URLs
at `c98c98d`. Dedicated and shared workers now pause during
`Atomics.wait`. Windows and service workers still reject blocking waits.
The native runner passed both HTTP URLs and omits the four HTTPS URLs.
Chromium 159 passed five files and timed out on the nested worker
notification.

One of these new passes, the dedicated worker case, also appears in
the [platform comparison](docs/platform-gap-checks.tsv). Together with
the eight permission element cases, that accounts for nine of the 20
files where only Chromium passed at `abba8c7`.

[Cross-process notification](https://github.com/mewhhaha/goose-surf/issues/78)
remains open. Both `waitAsync` files pass the timer assertion in Goose
and fail when a page or worker tries to send a shared buffer. Goose
rejects the send with `DataCloneError`. Supporting it requires shared backing storage and
a wait queue that all participating processes can access. Copying bytes
would leave later writes invisible to other workers.

The `workerAtomics` Playwright check measures a 30 ms wait, checks that
timers cannot run during it and wakes an async waiter through a second
view of the same memory. It passed on both hosts and Chromium. On both
Goose hosts the worker lifetime check counted two child processes with
the page open, three during a long or indefinite wait and two after
termination. Closing the page left one engine parent. The 26 worker
script variants above still passed all 56 assertions on Node.

[Nested workers and requests for #24](docs/issue-review.md#nested-workers-and-script-requests)
passed 23 of 24 pinned worker cases on both hosts at `e69564d`. The
redirect case remains skipped in Playwright. A separate lifecycle check
verified the linked requests and final response, offline worker startup,
cross-worker object URLs and cleanup across 40 registrations.

### Nested frames and document domains

The [29 frame and domain tests](docs/frame-domain-checks.tsv) went
from **13 to 21 passing files** on the Node host between `c98c98d` and
`fb8ed92`. Passing assertions rose from 22 to 38. Chromium 159 passed
27 files and 53 assertions. All 13 original passes held.

- A [grandchild](https://github.com/mewhhaha/goose-surf/issues/11)
  with the same origin as the top page can share its engine across a
  middle frame on another origin. Two tests move nodes across those
  documents and check that listeners still run.
- [Domain checks](https://github.com/mewhhaha/goose-surf/issues/12)
  now distinguish a page that assigned its own hostname from a frame
  that never assigned it. This fixes two nested document tests. Three
  more passes cover domain assignment, sandboxed documents and
  origin-keyed pages. An empty HTML response to an XHR document request
  now yields a document with an empty body.
- Sending a WebAssembly module between two independently sandboxed
  frames now fires `messageerror`. The next ordinary message arrives
  normally.

The three Playwright feature cases also passed in Chromium 159 and on
both Goose hosts. They check window identity through navigation, sibling
removal, event listeners after adoption, storage, message sources and
domain changes.

The broader frame, event, messaging and XHR check went from 596 to
**601 of 628**. All earlier passes held.
Four gains come from the frame changes. The fifth, `shadow-relatedTarget`,
timed out once on the earlier build and passed twice in isolation on each
build. We count it as a variable result. Both hosts passed **161 of 162**
upstream Playwright cases selected for frames, navigation, init scripts
and network requests and responses. The [file URL response](docs/loading-policy.md#local-html-files)
case failed on both.

Six files pass only in Chromium. Goose still separates sibling documents
in different engines and cannot grant access between different origins
through `document.domain`. Resolving those cases needs window identity
and access checks that follow the caller across engines. The current
parent-domain check uses a two-label approximation for public suffixes.
Both browsers also fail two tests that expect a site-keyed default for
a script navigation or a same-origin sandboxed frame. Both return
`originAgentCluster === true` in those fixtures.

### Repeating the permission, worker and frame checks

Set `CHROMIUM` to the reference executable and run these commands against
the pinned WPT checkout. The named hosts and HTTPS cases in the frame
comparison require the Node runner.
Each host writes its results to a separate file. Known misses can
produce a nonzero exit status.

```sh
(
export ONCE=1 VERIFY_MANIFEST=1
for set in permission-element worker-wait frame-domain; do
  case $set in
    permission-element|frame-domain) export WORKERS=4 TIMEOUT=16000 ;;
    worker-wait) export WORKERS=3 TIMEOUT=13000 ;;
  esac
  export TESTS="$PWD/out/$set-tests.json"
  python3 -c 'import csv,json,sys
print(json.dumps([r["path"] for r in csv.DictReader(sys.stdin, delimiter="\t")]))' \
    < "docs/$set-checks.tsv" > "$TESTS"
  KS_HOST= RESULTS="$PWD/out/$set-node.json" node test/wpt-suite.mjs --list
  if [ "$set" != frame-domain ]; then
    KS_HOST=out/ks-serve RESULTS="$PWD/out/$set-native.json" node test/wpt-suite.mjs --list
  fi
  KS_HOST= RESULTS="$PWD/out/$set-chromium.json" node test/wpt-suite.mjs --list --chromium
done
)
node test/worker-lifetime.mjs
node test/worker-lifetime.mjs --node
(
  export ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
  KS_HOST= RESULTS="$PWD/out/frame-regressions.json" node test/wpt-suite.mjs --list \
    /html/browsers/ /html/semantics/embedded-content/the-iframe-element/ \
    /html/semantics/embedded-content/the-object-element/ \
    /html/semantics/embedded-content/the-embed-element/ /webmessaging/ /dom/events/ /xhr/
  for host in node native; do
    export KS_HOST=
    if [ "$host" = native ]; then KS_HOST=out/ks-serve; fi
    WORKERS=3 TIMEOUT=30000 RESULTS="$PWD/out/frame-$host-pw.json" \
      node test/playwright-suite.mjs --list frame page-post-message page-add-init-script \
        page-navigation page-network-request page-network-response
  done
)
```

### Browser API checks after alpha 2

The Node adapter ran the same **788 files** on each first attempt.
The [browser API results](docs/browser-api-checks.tsv) map the 57 files
that missed on at least one run to their trackers. A dash means no
subtests were reported. Chromium 159 ran the original 55 misses separately
from the two CORS cookie redirect cases.

| Build and browser state | Passed files | Failed files | Timeouts | Passed subtests | Other subtests |
| --- | ---: | ---: | ---: | ---: | ---: |
| `5606b23` shared | 733 | 54 | 1 | 26,124 | 2,762 |
| `60db233` shared | 745 | 42 | 1 | 27,223 | 1,663 |
| `80f7807` shared | 749 | 38 | 1 | 27,240 | 1,646 |
| `80f7807` fresh context per file | 752 | 35 | 1 | 27,244 | 1,642 |
| `727131a` shared | 751 | 36 | 1 | 27,407 | 1,479 |
| `727131a` fresh context per file | 752 | 35 | 1 | 27,408 | 1,478 |

A fresh context gives each file its own cookies and storage. The shared
run remains the default. With one worker, both Goose and Chromium passed
**one of four** cookie files in a shared context and **four of four** in
fresh contexts. The first XHR fixture set a nameless cookie. The next
XHR test saw it and left `WK-test=1` for both CORS redirect tests.
Scheduling changes which files inherit that state in the five-worker run.
At `80f7807` the fresh run recovered two XHR files and one CORS redirect file.
At `727131a` the shared run gained one XHR and one CORS redirect file.
Both already passed in isolation. Cookie order accounts for these two
changes. The 164 additional subtests in isolation all cover editing.
In both fresh runs, the worker test for a missing MIME type was the only
upstream pass that Goose missed.

- The two MIME parsing files account for 1,208 non-passing subtests.
  Chromium also missed all 1,208. For example, the fixture
  expects a Blob type to retain an uppercase charset value. Both
  browsers returned lowercase. Both also serialized the closing
  boundary of an empty multipart form where four Fetch files expect
  an empty string.
- The runner starts the server with `--no-h2`. Results for HTTP/2
  fixtures do not establish HTTP/2 support. The missing MIME type
  ORB fixture requests `text.ttf`, which is absent from the pinned
  resources. Goose and Chromium handle the error response differently.
- The pinned [Streams tests](https://github.com/mewhhaha/goose-surf/issues/33)
  expect `ReadableStream.from('abc')` to throw. The [release regression
  check](test/release-regressions.mjs) now verifies both the TypeError for a
  primitive string and character iteration for a wrapped string object.
  Both hosts pass 50/50 in each file. Chromium 159 lacks the method and
  passes 14/50.

[Content decoding](https://github.com/mewhhaha/goose-surf/issues/31) now
rejects oversized Zstandard windows while reading the stream. At `4acd03f`,
the Node adapter passed **19 of 19** encoding files, up from 17. The native
host passed all four HTTP files, up from two. The [48 direct checks](test/content-encoding.mjs)
matched Chromium 159 on Linux, Ubuntu 24.04 and Node, including error
phase, decoded lengths, checksums and response headers.

[Fetch uploads](https://github.com/mewhhaha/goose-surf/issues/29) at
`80f7807` pass **9 of 12** assertions in `request-upload.h2.any.html`,
up from 6. A direct upload now receives the abort reason while a read
is pending. Fetching a data URL no longer waits for the upload to finish.
The last three cases received HTTP 500 from the HTTP/2 echo fixture.
Goose buffers an HTTP/1.1 stream upload. Chromium rejected it in a
separate loopback check. Cancellation through a copied Request also
differs in the reason and lock state seen by the original stream.

For the separate isolation run, add `--fresh-context` after `--list`
and choose another results filename. To reproduce the shared run, use

```sh
ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1 RESULTS=out/api.json \
  node test/wpt-suite.mjs --list /input-events/ /fetch/ /url/ /xhr/ \
  /streams/ /mimesniff/ /websockets/ /FileAPI/ /html/semantics/forms/form-submission-0/
```

### Editing, ranges and selection

At `d45d397`, Goose passed **235 of 305 files** on the first attempt,
including all 146 expected upstream passes. The [editing results](docs/editing-checks.tsv)
show each of the 142 editing files alongside Chromium 159 and link the
remaining work to its tracker. These are development builds. The alpha 2
release counts are unchanged.

| Selection | Files passed | Assertions passed | Outstanding results |
| --- | ---: | ---: | --- |
| Editing | 81 / 142 | 101,027 / 101,383 | 61 failures |
| DOM ranges | 36 / 36 | 44,351 / 44,351 | None |
| Selection | 118 / 127 | 34,064 passed | 6 failures, 2 errors and 1 timeout |

Editing rose from 58 passing files at `5957372`. The last multi-command
file finished within the 31-second limit with 1,075 passes and 17
failures. Those counts match the longer diagnostic run at `ffcd8ea`,
when the first attempt timed out.
The [insertion and deletion tracker](https://github.com/mewhhaha/goose-surf/issues/64)
covers 109 failed assertions in 21 files. The [formatting tracker](https://github.com/mewhhaha/goose-surf/issues/65)
covers 247 in 40.

- At `d45d397`, **15,327 of 15,333** deletion assertions passed, up
  from 15,307. Four more files passed and no assertion regressed.
  Deleting a line before a list leaves the first unselected item in
  place. When two lists of the same kind meet, the following list
  keeps its numbering. Forward Delete stops at the editor boundary.
  Direct comparisons now include 56 more edits covering markup, caret
  position and history. In separate probes, exact matches rose from
  zero to 48 of 48 adjacent-list edits and from 25 to 54 of 54 edits
  at the end of an editor.
- Chromium 159 passed 15,046 deletion assertions. Both browsers missed
  the same six that remain in Goose. Five produced identical failures
  involving `styleWithCSS`, nested empty editors and a grid item.
  The sixth expects `bar` after deleting the first letter of `f\nbar`
  with `white-space: nowrap`. Goose kept the newline and Chromium
  replaced it with a nonbreaking space.
- At `ffcd8ea`, list markers follow the first block's direction. A selection
  ending at the start of the next paragraph leaves that paragraph alone.
  Protected inline content moves with its line. Across six ordered,
  unordered and table-cell list files, Goose passed 3,879 of 3,938
  assertions, up from 3,865 with no lost passes. Chromium 159 passed
  3,098. The two sets of fixtures expect different values for the same
  command. This accounts for 50 of Goose's 59 misses and 566 of
  Chromium's 840. Ten new checks compare list direction, selection
  boundaries, row state, undo and redo with Chromium on both hosts.
- In a separate probe of 90 list edits, full matches with Chromium rose
  from zero to 30. Markup matched in 40, up from ten. Undo and redo
  restored the expected markup in all 90, up from 82. All 24 direction
  checks using adjacent `div` elements matched. All 24 using paragraphs
  differed. For two right-to-left paragraphs, Chromium kept the first
  `p` around the list. Goose put `dir="rtl"` on each list item.
  A shared way to find visible lines for selection and block commands
  could also resolve nested list boundaries. It would affect more
  commands than the focused list changes and needs broader testing.
- At `fbe09b0`, 26 more formatting assertions passed. Subscript and
  superscript clear conflicting vertical alignment on selected text.
  Removing emphasis from part of a word preserves the original tags
  around it. Highlighting text with an explicit size uses the existing
  element so the background follows its font size.
  In a separate 104-case comparison, exact matches with Chromium rose
  from 26 to 50. Markup matched in 60 cases, up from 28. All 104 edits
  restored their original markup on undo and their edited markup on redo
  in Goose. In CSS mode Chromium writes styled spans for subscript and
  superscript where the pinned fixtures expect tags. Both results are
  included in the comparison.
- At `2270824`, all seven checks for redo after a page mutation started
  passing. Undo now reverses the edited nodes and text spans, preserving
  node identity, listeners, selection direction and unrelated page edits.
  Enter and horizontal rules stay inside the editor. In a separate probe
  of 80 command and mutation pairs, Goose matched Chromium on 70 complete
  results, up from zero. The ten remaining differences involved where an
  ordered list goes relative to a paragraph.
- At `bfb9530`, 13 more assertions passed. Typing in a new list now
  stays inside the first item. Selections across table rows produce
  a list in each cell. Selecting the table itself keeps it together.
  Of 28 additional empty-block and table cases, ten matched Chromium's
  markup after typing. For example, Chromium left a completely empty
  paragraph unchanged where the fixtures expected a list.
- At `39d78c6`, ordinary typing within a text node skips repeated whitespace
  and formatting checks. The optimization preserved all 364 outcomes in a
  separate text insertion probe. Of these, 346 matched Chromium. The other
  18 involved newlines, including differences in the first paragraph's
  wrapper.
- From `17bd517` to `24af73d`, 38 more assertions passed with no lost passes.
  Backspace and Delete recovered 28 checks. The browser now tells
  `beforeinput` listeners which blocks it would join across a protected
  list item. Canceling the event leaves the item and both neighbors
  intact. `insertLineBreak` recovered nine checks and one typing
  sequence. In CSS that preserves line breaks, the caret now starts
  in the next text run. HTML `pre` and `listing` keep their `br` behavior.
  Both browsers missed the five remaining `insertlinebreak` assertions.
- From `c59512b` to `17bd517`, 117 more assertions passed with no lost passes.
  Keeping paragraph styles and respecting inline selections recovered
  58 formatting checks. Pasting `X` then `Y` now inserts `XY` at the
  caret. Pasting a list into an empty item keeps the destination list
  type. Paste and typing recovered 14 `insertHTML`, 18 `insertText`
  and 27 multi-command assertions. Both browsers missed the nine
  remaining `insertHTML` and seven remaining `insertText` assertions.
- From `ed2dc3f` to `c59512b`, 218 more editing assertions passed and none regressed.
  Preserving inline styles at the caret and splitting font runs recovered
  74 multi-command, 63 font and color, and 24 text insertion checks.
  Image insertion now passes 961 of 962, up from 942. Both browsers
  missed the initial `styleWithCSS` state check. Removing a link now
  passes all 395 checks, up from 387. Keeping sublists attached when
  changing a parent list's type recovered 20 checks. Deleting whitespace
  as it appears on screen recovered ten more.
- At `fbe09b0`, the [editing comparison](test/editing-keys.mjs) matched
  Chromium 159 on the native and Node hosts for all 1,142 results. Since `24af73d`
  the comparison added 76 history and editor boundary checks, 12 list
  toggles, 80 typing checks and 48 formatting checks. The 558 checks at
  `17bd517` expanded to 594 with 28 keyboard checks across blocks,
  including canceled events, and eight deletion and typing checks after
  preserved newlines. All 36 initially failed. With 332 more checks of line breaks,
  caret placement and empty editors, `817ac85` matched 627 of 926.
- A separate 300-case probe of breaks followed by typing matched
  Chromium on 266 results, up from 29 at `817ac85`. The 34 differences
  involved whitespace around the break, empty inline elements, links
  or paragraph boundaries. For example, breaking at the end of a link
  can leave the next character inside the link in Goose. The probe
  compared the resulting markup, text nodes and caret position.
- Backspace and Delete matched Chromium on 120 of 120 whitespace checks,
  up from 62 at `4bd10e1`. The checks compare markup, caret offset and
  the range announced to `beforeinput` across six CSS whitespace modes.
  For example, two spaces under `white-space: normal` display as one.
  The event targets the first space, and the edit removes both. Under
  `break-spaces`, each space remains separately editable.
- At `ed2dc3f`, the original 160-key sample improved from 49 matches to
  160. In a separate comparison of raw markup and formatting state, 37 of
  58 results matched, up from 11. Fourteen differences involved legacy
  font markup at joins. Seven involved objects, audio, hidden noneditable
  content or links.
- In separate probes, three of 24 edits across formatted text differed
  from Chromium in the placement of a line break or the removal of an
  empty strike element. Unlink also preserves anchors with an ID as
  required by the pinned tests, while Chromium removes them. Legacy
  underline markup can differ after unlinking.
- Some fixture expectations differ from Chromium. For example, when
  adding a strike in CSS mode, Chromium writes `text-decoration-line`
  where many fixtures expect `text-decoration`. Goose keeps the
  shorthand on new wrappers. Some commands expect a selection ending
  in noneditable text to be editable. Enabling them across the board
  recovered six checks but lost 18, so that change was dropped.
- Four nested list checks still disagree about `queryCommandState`.
  When a selection spans a parent and its nested list of the same type,
  the fixtures expect true before a toggle and false just after converting
  to that structure. Goose reports true in both cases. Chromium reports
  false. Toggling a child alone can also move it outside the parent
  in Goose, as some fixtures expect.
- List fixtures disagree about `queryCommandValue`. Across ordered,
  unordered and table-cell lists, 50 assertions expected boolean strings
  where Goose returned an empty string. Chromium returned boolean strings
  in 566 assertions that expected an empty string. For example, before
  converting plain text to an ordered list, Chromium reports `"false"`
  and Goose reports `""`. Each failure stays in its browser's results.
- The `fontSize` event fixture expects an input event for `15px`. In a
  direct check, Chromium accepted the numeric prefixes of `15px`, `2em`,
  `20pt` and `1.`. The font size fixtures require rejection of the last
  three. Goose rejects all four, and the event failure remains counted.
- In the text, password and textarea command fixtures, 12 assertions
  check whether undo or redo is enabled after a value reset but before
  the fixture's setup function creates the transaction. Goose clears
  both stacks on reset. Chromium also missed the six redo checks and
  failed other reset checks. Execution after setup passed in Goose.
- [Caret navigation](https://github.com/mewhhaha/goose-surf/issues/63)
  passed all 20 moves, up from nine. A word split across text nodes and
  inline elements now wraps as one run. The [editing comparison](test-engine-editing.mjs)
  matched Chromium on 432 line heights. At `93a7a6f` all 2,808 rendering
  file outcomes were unchanged from `5957372`. All 28 layout suites and
  275 native feature checks passed.
- Paragraph insertion passed 7,194 of 7,195 assertions, up from 7,096.
  Enter now splits a flex or grid item in place, keeps an earlier hard
  break and preserves visible spaces and formatting at the split.
  The remaining assertion in `insertparagraph.html?1001-2000` expects
  `styleWithCSS` to be off after the fixture explicitly enables it. Both
  browsers returned true. The failure remains in the totals.
- Chromium also missed all 61 outstanding editing files and returned the
  same file statuses on the nine outstanding selection cases. Comparing
  failure names within each editing file, 80 of 356 failures were
  reported only by Goose, down from 462 of 809 at `ed2dc3f`. Both
  browsers failed the other 276 assertions. The three text editor
  fixtures ran ten fewer assertions each in Chromium, so a missing
  failure there does not establish a pass.

The history probe types 24 characters with `execCommand` in the final
paragraph after 2,000 formatted paragraphs, reads the editor's height to
include layout, then undoes the group. These are medians in milliseconds
of five runs after one warmup, using the Node host for Goose.
A zero means the timer could not resolve the duration.

| Browser | Insert and lay out | Undo |
| --- | ---: | ---: |
| Goose `24af73d` | 200.0 | 2584.9 |
| Goose `bfb9530` | 200.8 | 2.3 |
| Goose `39d78c6` | 6.1 | 2.1 |
| Chromium 159 | 23.2 | 0.0 |

This measures commands in one script, without painting between keystrokes.
With no preceding paragraphs the same typing took 3.8 ms in Goose and
0.5 ms in Chromium. A caret beside whitespace or with pending formatting
still goes through the full editing algorithm.

The long-text timing probe sends 20 right-arrow keystrokes after one
warmup in a 32,000-character textarea and checks the final offset.
Times are medians of three local runs in milliseconds, including the
automation round trips. The first column used the new Unicode caret
rules before limiting the text sent to ICU and reusing wrapped rows.

| Repeated character | Before reuse | Goose Surf | Chromium 159 |
| --- | ---: | ---: | ---: |
| a | 30.8 | 26.5 | 11.3 |
| あ | 288.1 | 130.0 | 10.5 |
| आ | 243.3 | 94.2 | 9.7 |

Goose checks the text, width, font and spacing before reusing one
textarea's row breaks. It still copies and compares the text on each
move. Keeping the shaped rows with each control could avoid that work,
at the cost of more memory and invalidation on edits and font changes.

At `ed2dc3f`, avoiding temporary arrays reduced peak engine RSS on
`multitest.html?9001-last` from 867–868 MiB to 782–784 MiB, sampled
every 100 ms in two single-worker runs per build. Elapsed time went
from 6.53–6.58 s to 6.75–6.77 s. This measures a single engine process,
separately from the browser-tree PSS benchmarks.

Use the [pinned setup](#web-platform-baseline) and unset `KS_HOST` to
repeat the development run and its editing comparison.

```sh
ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1 RESULTS="$PWD/out/editing.json" \
  node test/wpt-suite.mjs --list /editing/ /dom/ranges/ /selection/
ONCE=1 WORKERS=5 TIMEOUT=31000 CHROMIUM=/path/to/chrome-headless-shell \
  RESULTS="$PWD/out/editing-chromium.json" node test/wpt-suite.mjs --chromium --list /editing/
CHROMIUM=/path/to/chrome-headless-shell node test/editing-keys.mjs
CHROMIUM=/path/to/chrome-headless-shell node test/editing-keys.mjs --timing
CHROMIUM=/path/to/chrome-headless-shell node test/editing-keys.mjs --history-timing
```

### Playwright follow-up

Native `263f373` passed **2,434 of 2,460** pinned cases with four workers
and a 30-second timeout, including all 1,884 expected passes. Eight
failed and 18 were skipped. The interrupted navigation case passed this
time. Earlier trials below show how its outcome depends on the timeout.
The native Puppeteer run passed 384/422 on the first attempt, with 12
failures, 26 skips and no unreported cases. Both runs verified the
pinned manifests.

At `59be815`, the packaged Linux x64 browser and Node host each passed
**2,433 of 2,460** pinned cases with four workers and a 30-second timeout.
All 1,884 expected passes held. Nine tests failed and 18 were skipped.
Every outcome matched the previous runs at `e0bb4c7` (Node) and `06ea7c1` (native).
The two cases recovered at `e0bb4c7` check error descriptions when the page deletes
or overrides the stack. The debugger retains its own frames. The VM
still passed 410 comparisons with Node and 2,384 selected Test262 scripts.

Both full runs hit a 2 ms timeout inherited from the preceding test in
the interrupted navigation case. In six trials per browser, Chromium
159 and both Goose hosts all reported `net::ERR_ABORTED` with a clean
timeout setting and timed out in all six trials with the inherited limit.

A focused native run at `0443b9b` checked two entries in the
[alpha 2 results](docs/releases/v0.1.0-alpha.2/playwright-remaining.tsv).
The interrupted navigation case passed this time. The custom referrer
case still failed. The Playwright assertion expects a comma-separated
pair of identical URLs. In a separate loopback comparison using
`page.setExtraHTTPHeaders`, `page.route` and `page.goto`, both Chromium
159 and Goose reported one URL to the route and sent one URL to the
server. These two observations leave the release totals unchanged.

```sh
KS_HOST=out/ks-serve WORKERS=1 TIMEOUT=30000 node test/playwright-suite.mjs --verbose \
  'page-goto.spec.ts::should fail when replaced by another navigation' \
  'page-route.spec.ts::should work with custom referer headers'
```

Four further failures use [file URLs](docs/loading-policy.md#local-html-files).
Three reach the [remote Playwright upload limit](docs/native.md#file-inputs-over-cdp)
before the browser receives any data.

### Local application checks

Both Linux packages at `803a908` passed **all seven interactions**.
Each run produced 14 stable screenshots, and the harness reported no
script or action errors.

In seven local applications at `e7852c5` in the fixture workspace,
the packaged Linux browser improved from **3/7 to 7/7**. Chromium passed
all seven. Both runs loaded the original scripts from loopback servers.
The final Goose run also saved stable 1,366 × 840 screenshots before
and after each interaction. The checks came from a separate local
workspace. They are outside the bundled suites.

| Application | Checked behavior | Before | After |
| --- | --- | ---: | ---: |
| Contact Sheet | Three panels reach ready, photo selection updates the flight log | Fail | Pass |
| Photo archive | Select the second photograph | Pass | Pass |
| Flight log | Open a section and close the previous one | Pass | Pass |
| Field notebook | Save a note and restore it from IndexedDB after reload | Fail | Pass |
| Run My Wasm | Reveal the validation error only on submission | Fail | Pass |
| Share | Reach the passkey action by keyboard | Pass | Pass |
| Rotary | Load the model, lift the receiver and dial 4 | Fail | Pass |

On Rotary, the mean absolute RGB channel difference from Chromium was
0.89 out of 255 at rest and 0.65 after dialing. The WebGL 2 change added
75,544 bytes to the packed runtime on this machine, including the 55,056-byte
graphics module. This excludes the system graphics libraries. The
[renderer checks](test/playwright-features.mjs) also verify shader
output, texture layers, buffer views, canvas resize and garbage collection.

A separate comparison with Chromium checked 50 × 50 px rectangular shadows
at nine blur radii from 2 to 48 px. The largest absolute difference in a
color channel fell from 67 to 5 on a scale of 0 to 255. Rounded shadows
still use a distance approximation. Both the viewport and element PNGs
for a fractional offset matched Chromium after rounding each box length
toward zero to a multiple of 1/64 CSS px.

### Recorded site checks

In the [December 17 replay](docs/issue-review.md#compiling-large-scripts-during-replay),
`ebe0242` kept all **20 YouTube results** and **90 Twitch categories**
at both counts. With the same recording and 1 GiB container, `3a1678e`
ran out of memory before the first YouTube count. Sharing debugger
binding descriptions brought that replay's peak to 861.3 MiB.

The largest script still builds about 1.85 million syntax tree nodes.
Compiling nested function bodies on demand could reduce peak memory
further. This would require preserving early syntax errors and source
positions for breakpoints. The benefit is unmeasured. Long sessions
and debugging across clients remain under
[#93](https://github.com/mewhhaha/goose-surf/issues/93) and
[#97](https://github.com/mewhhaha/goose-surf/issues/97).

The older results below used different captures.

Two checks replayed signed-out Chromium recordings inside a Linux
container with external networking disabled. Both ran the sites’ own
scripts. The original harness adjusts the viewport before either count,
waits six seconds, counts items, then counts again two seconds later.

| Recorded page | Chromium | Goose before | Goose `754d475` | Total replay time |
| --- | ---: | --- | ---: | ---: |
| YouTube search | 20 results | Timed out | 20 and 20 | 25.35 s |
| Twitch directory | 90 categories | Script error | 90 and 90 | 10.30 s |

Replay times include container startup and the eight seconds of waits.
Bounded network completion batches let YouTube finish loading while timers
and animation callbacks continued to run. Twitch exercised array construction
on a borrowed method. YouTube reported no script errors. The Twitch recording
lacked a playback worker script in both browsers.

A separate run at `9610324` checked actual viewport changes. At
1366 × 840, 1024 × 768 and 1366 × 840 again, the pages stayed complete
and retained all 20 results and 90 categories. These checks cover
recorded pages. The [local playback check](test/video-playback.mjs)
at `abba8c7` exercises a complete worker import with local test media.
Site playback, sign-in and live browsing remain unverified.

### Resize notifications

The [resize tests](test/playwright-features.mjs) check zero-sized boxes,
switching writing modes, fractional widths, nested SVG viewports and the
difference between a window error event and an exception in a callback.
At `9610324`, 37 of 39 resize observer files passed, up from 24. Chromium
159 also missed the fragmented-element and scrollbar cases on this host.
Across 313 resize, intersection, animation-frame and CSSOM View files,
13 gained a pass and all earlier passes held.

### JavaScript compatibility

#### JSON and value comparisons

At `4b41635` the standalone interpreter passed **2,569 of 2,569** selected
Test262 scripts. The [runner](tools/javascript-checks.py) kept the original
2,384 and added JSON and `Object.is`. The [35 new passes](docs/json-checks.tsv)
resolve [#104](https://github.com/mewhhaha/goose-surf/issues/104).
Node 24.19.0 also passed those 35 cases.

| Additional Test262 scripts | Standalone `13286a2` | Standalone `4b41635` | Native browser `4b41635` | Chromium 159 |
|---|---:|---:|---:|---:|
| Raw JSON and brand checks | 0/16 | 16/16 | 16/16 | 16/16 |
| `JSON.parse` | 63/77 | 77/77 | 77/77 | 77/77 |
| `JSON.stringify` | 60/65 | 65/65 | 65/65 | 65/65 |
| JSON object | 6/6 | 6/6 | 6/6 | 6/6 |
| `Object.is` | 21/21 | 21/21 | 21/21 | 21/21 |

Each browser ran the same synchronous scripts and Test262 helpers in
a fresh iframe per case. The counts cover this selection only.

A JSON reviver can now read the exact input text through `context.source`.
For example, parsing `1.00e+2` gives the number `100` and the original
spelling. A reviver can preserve that spelling with `JSON.rawJSON` or
recover the exact digits of a large integer with `BigInt(context.source)`.
Goose keeps source positions only for parses with a reviver. Replacing
a later object in a callback discards that subtree’s source information.
The [differential fixtures](fixtures/js/json-source.js) exercise nested
calls, duplicate keys and lossless round trips.

#### Earlier results

The browser passed 2,993 of 2,993 selected synchronous Test262 array and
descriptor tests at `7a61d61`. At `71b26e4` it passed 1,093 of 1,353
internationalization tests, up from 933 on the same selection. At `803a908`,
the packaged Linux browser passed **1,279 of 1,353**. Of the [74 remaining
cases](docs/releases/v0.1.0-alpha.1/intl-remaining.tsv), 66 reported a
missing `Temporal` global. These selections cover only part of Test262.

At `e4f1593`, the sealed native Linux build with ICU 78.3 passed **1,353
of 1,353**. The same runner reproduced all 74 alpha failures by name on
the published Linux x64 package. With the locale changes in `b0117ed`,
Ubuntu 24.04 with ICU 74.2 passed **1,349 of 1,353**, up from 1,267 on
its alpha package. The Node development host then passed 1,298
with Node 24.19.0 and 1,318 with Node 26.13.1.

#### Intl results at `5b59874`

Test262 supplies the assertions. Each browser ran the same 1,353 scripts,
each on a fresh page. The selection includes Intl calls with Temporal
arguments and excludes standalone Temporal, asynchronous and negative
tests. The [comparison by script](docs/intl-checks.tsv) lists all 67
scripts that failed in at least one current or baseline configuration.

| Browser or host | Scripts passed |
| --- | ---: |
| Goose Surf Linux, ICU 78.3 | 1,353 |
| Goose Surf Ubuntu 24.04, ICU 74.2 | 1,353 |
| Development host, Node 24.19.0 with ICU adapter | 1,353 |
| Development host, Node 26.13.1 with ICU adapter | 1,353 |
| Development host, Node 24.19.0 fallback | 1,325 |
| Chromium 159.0.8154.6 | 1,320 |

The two “before” columns show Node 24 at `37a413b` with 1,299 passes and
Ubuntu at `0e10337` with 1,349. The development host can now use the
packaged browser's ICU service. On Ubuntu, the update supplies nine missing
decimal digit sets, handles legacy time zone keywords and formats one
thousand as `1K` in Indian English. Ubuntu ran offline without the optional
video codec. The two ICU versions agreed on 1,236 additional comparisons
of the adapter's output, including formatted fields and ranges.

For example, one Test262 assertion expects `Asia/Kolkata` to survive
a round trip through `DateTimeFormat`. Chromium returned `Asia/Calcutta`.
In a separate [browser check](test/playwright-features.mjs), Chromium
split the mathematical bold digits in the exponent of `𝟏E𝟏𝟐` into
unpaired UTF-16 surrogates. Both Goose packages kept the digits intact.
This browser check runs outside the 1,353 scripts.

Both packages and all three development configurations passed the eight
cases named in [#85](https://github.com/mewhhaha/goose-surf/issues/85).
Chromium passed five and differed on calendar fallback, era labels and
the list of supported calendars. The Node 24 fallback still missed 28
other scripts. See [the adapter options](docs/native.md#running-and-packaging)
to select a backend.

To repeat the comparison, use the [test dependencies](#animation-checks)
and the [vendored Test262 snapshot](https://github.com/mewhhaha/scriptw/tree/feba3add9e5c6956027c5bf699adc8099688bf70/test262/vendor/test262)
in a checkout of `scriptw` at the pinned revision. Run from this repository
after building the native browser. The runner writes results even when a
test fails and returns a nonzero exit code for failures.

```sh
TEST262=../scriptw/test262/vendor/test262
node tools/scorecard.mjs --run-intl --test262 "$TEST262" --host out/ks-serve --out out/intl.json
node tools/scorecard.mjs --diff --intl out/intl.json --host out/ks-serve --out out/intl-diff
node tools/scorecard.mjs --run-intl --test262 "$TEST262" --out out/intl-node.json
KS_NODE_INTL=node node tools/scorecard.mjs --run-intl --test262 "$TEST262" --out out/intl-fallback.json
CHROMIUM=/path/to/chrome node tools/scorecard.mjs --run-intl --test262 "$TEST262" --chromium --out out/intl-chromium.json
```

At `f978952`, a fresh browser package passed the seven live app checks
and both recorded site checks above. The standalone interpreter matched
Node on 347 results, including [proxy invariants](fixtures/js/proxy-invariants.js)
and [custom regular expressions](fixtures/js/regexp-matchers.js). Run
`python3 test-js-engine.py` with the standalone binary as its argument.
The [frame checks](test/playwright-features.mjs) also cover constructors
borrowed from another document and a method retained after removing its
iframe.

### Explicit resource management

At `17583a5`, [resource management checks](docs/issue-review.md#javascript-resource-management)
improved from 280 to **350 of 350** standalone runs and from 11 to
**12 of 12** browser modules. The native and Node hosts each passed all
98 Playwright page evaluations. [#76](https://github.com/mewhhaha/goose-surf/issues/76#issuecomment-7803680949)
is closed. The pinned built-in selection passed 2,569 of 2,569.

### Unicode Sets and buffer assertions

At `be4b36d`, [#107](https://github.com/mewhhaha/goose-surf/issues/107#issuecomment-7803903689)
closed with all four Unicode Sets fixes enabled by default. The
[pinned selection and newer grammar](docs/issue-review.md#unicode-sets-and-buffer-assertions)
disagree on three escapes. The default engine passed **2,569/2,569**
pinned and **2,579/2,587** newer scripts. Chromium 159 also rejects the
eight newer cases. With `--regexp-buffer-boundaries` the interpreter
passed **2,587/2,587** newer scripts. The [case list](docs/regexp-checks.tsv)
separates the two modes.

### Regular expressions, strings and errors

At `bf8a36d`, the standalone interpreter passed **2,384 of 2,384** selected
Test262 scripts, up from 2,249 at `86fe910`. The [135 changed results](docs/javascript-checks.tsv)
include the Node 24.19.0 result for each previous miss. The [resource management review](docs/issue-review.md#javascript-resource-management)
reports the later, expanded selection.

| Built-in | Before | After |
|---|---:|---:|
| RegExp | 1,146 | 1,225 |
| String.prototype | 1,048 | 1,071 |
| Error | 55 | 88 |

The regular expression engine walks a prefix tree for Unicode string sets
and matches lookbehind from right to left. The string methods use Unicode
17 case mappings. All 33 error stack tests also failed in Node 24.19.0.
These tests expect an inherited `Error.prototype.stack` accessor. Assigning
a string creates an own property and deleting it reveals the original trace.

On the 11 pinned Web IDL exception files, Goose on the Node host
passed all 11 at `59be815`. Chromium 159 passed nine. It omitted the stack
on a constructed `DOMException` in both the window and worker tests.

Two additional [WPT cases](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/webidl/ecmascript-binding/es-exceptions/DOMException-stack-accessor.any.js)
outside that selection failed in both browsers. They expect calling the
stack setter on `Error.prototype` itself to return normally. The pinned
[Test262 case](https://github.com/mewhhaha/scriptw/blob/feba3add9e5c6956027c5bf699adc8099688bf70/test262/vendor/test262/test/built-ins/Error/prototype/stack/setter-receiver-is-prototype.js)
requires a `TypeError` on that receiver. Goose threw it and passed Test262
in strict and non-strict mode. Chromium 159 had no setter on that prototype.
Both additional WPT failures remain counted separately.

Use the same [vendored test tree](https://github.com/mewhhaha/scriptw/tree/feba3add9e5c6956027c5bf699adc8099688bf70/test262/vendor/test262)
after a full build. The runner writes one result per selected path and runs
Node only on Goose failures.

```sh
python3 tools/javascript-checks.py ../scriptw/test262/vendor/test262
python3 test-js-engine.py
```

The diagnostic runs each positive synchronous script once. It excludes
property-escape sweeps, negative tests, modules, raw scripts and tests
requiring host hooks. The separate differential fixtures compare 418
results with Node. The historical 1,727-file sample reached 1,666 passes
at `f978952`. Its exact file list is unavailable, so the two totals cover
different selections.

## First upstream browser acceptance test

The reference is [Cloudflare Kitesurf 7c050cb](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be/docker/examples).
The runner reads files directly from that Git object. It replaces the app's
listen call to use an ephemeral loopback port and keeps its handler, HTML,
script, and both client suites unchanged. No container or external website is
needed. With Node 24, Git, a local checkout containing that object and the
native browser built, run from this repository's root.

```sh
export KITESURF_SRC=/path/to/cloudflare/kitesurf
export KITESURF_TEST_DEPS="$HOME/.cache/kitesurf-goose-deps"
npm install --prefix "$KITESURF_TEST_DEPS" --ignore-scripts --no-audit --no-fund \
  @playwright/test@1.65.1 puppeteer-core@25.17.0
node test/upstream-todo.mjs
KS_HOST=out/ks-serve node test/playwright-features.mjs
node test/native-limits.mjs
python3 test-engine-gc.py
```

The runner prints its unique directory under `out/`. Compare `before.png`
and `after.png` there. The upstream Puppeteer case saves its PNG and inline
PDF in `puppeteer/output/`. The extra CDP case writes `after.pdf` from
`IO.read` chunks. These checks cover one application and a subset of CDP.

## Web platform baseline

At `803a908`, the packaged page engine passed **89.0%** of the selected
files and **99.5%** of Kitesurf’s expected passes on the first attempt.
Among those expected passes, 39 files failed, four reported errors
and one lost its evaluation context during navigation. The alpha runner counted
that last case as a crash. See the [original results](docs/releases/v0.1.0-alpha.1/wpt-remaining.tsv).

The local runner also sends `TestRendered` on waiting reference-test
documents, following the [WPT executor](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/tools/wptrunner/wptrunner/executors/test-wait.js).
Three tests for dynamic `dir=auto` changes produced byte-identical images
after this runner correction. Their scripts had previously waited for the
event until the screenshot deadline. This is a harness correction and
does not change the published alpha measurements.

The [link error test](https://github.com/mewhhaha/goose-surf/issues/3)
also lost its context in Chromium 159. Both browsers left a completed
document and responded in `about:blank`. The [local runner patch](test/wpt-exec.patch)
checks for this transition in crash tests. It requires a completed test document
without `test-wait` and a successful probe of the replacement. The suite applies
the patch to a temporary copy of Kitesurf's runner. To run the case and the next
link test on one worker, use the [WPT setup](#animation-checks) and run

```sh
ONCE=1 WORKERS=1 node test/wpt-suite.mjs --verbose \
  link-error-handler-triggers-abort-crash.html link-href-attribute-crash.html
```

The [frame checks](https://github.com/mewhhaha/goose-surf/issues/11)
now include a node shared by two live frames and a document replacement.
Run `frameNodeAdoption` in [the Playwright checks](test/playwright-features.mjs)
to compare window indices with the CDP frame tree. The WPT runner now
installs its result collector only in the top window, leaving named elements
in child documents visible. It records the path at document start so a
same-document history change can finish the test. The original alpha counts
above remain unchanged.

The [print capture check](https://github.com/mewhhaha/goose-surf/issues/4)
now completes under the default 1 GiB page limit. At 800 × 600, the
large-transform fixture produces one sheet and the frameset produces two,
as in Chromium 159. The pinned WPT runner compares only the first viewport.
It still reports a mismatch failure for the frameset because both first
viewports are white. To check pagination and capture on the same page, run
`KS_HOST=out/ks-serve node test/playwright-features.mjs printLayers pdf`
with the [client dependencies](#first-upstream-browser-acceptance-test) installed.

At `c82905c`, Goose passed 87.9% of Kitesurf’s 12,862 selected files
on the first attempt, including 99.5% of the expected passes. The
[run record](docs/wpt-frame-callbacks.json) includes the revisions, runner
settings and 46 remaining misses among Kitesurf’s expected passes after retries.
Each file counts once regardless of how many assertions it contains.

| Run | Pass | Fail | Timeout | Error | Crash | Shared with Kitesurf’s 9,695 expected passes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Earlier first attempt](docs/wpt-baseline.json) at `ad4bd89` | 10,932 | 1,626 | 260 | 43 | 1 | 9,513 |
| Earlier run with 115 reruns | 11,041 | 1,626 | 153 | 41 | 1 | 9,611 |
| [First attempt](docs/wpt-vertical.json) at `4d25977` | 11,071 | 1,620 | 129 | 41 | 1 | 9,625 |
| With two results replaced by their rerun | 11,073 | 1,620 | 127 | 41 | 1 | 9,627 |
| [First attempt](docs/wpt-frames.json) at `37da821` | 11,088 | 1,609 | 125 | 39 | 1 | 9,629 |
| [First attempt](docs/wpt-script-loops.json) at `510b37a` | 11,100 | 1,605 | 118 | 38 | 1 | 9,625 |
| With seven results replaced by their rerun | 11,106 | 1,602 | 115 | 38 | 1 | 9,629 |
| [First attempt](docs/wpt-png4.json) at `3b1a7db` | 11,116 | 1,582 | 124 | 39 | 1 | 9,629 |
| With seven results replaced by their rerun | 11,122 | 1,582 | 118 | 39 | 1 | 9,635 |
| [First attempt](docs/wpt-snapshot.json) at `c98db18` | 11,148 | 1,563 | 111 | 39 | 1 | 9,634 |
| With two results replaced by their rerun | 11,150 | 1,562 | 110 | 39 | 1 | 9,636 |
| [First attempt](docs/wpt-alignment.json) at `5521a75` | 11,200 | 1,516 | 107 | 38 | 1 | 9,638 |
| [First attempt](docs/wpt-observables.json) at `a04bdc8` | 11,264 | 1,451 | 108 | 38 | 1 | 9,640 |
| After retrying the focus timeout | 11,265 | 1,451 | 107 | 38 | 1 | 9,641 |
| [First attempt](docs/wpt-script-calls.json) at `3c9b1a8` | 11,265 | 1,437 | 121 | 38 | 1 | 9,637 |
| With nine results replaced by their rerun | 11,270 | 1,435 | 118 | 38 | 1 | 9,641 |
| [First attempt](docs/wpt-navigation.json) at `07076bc` | 11,273 | 1,440 | 109 | 39 | 1 | 9,640 |
| With three results replaced by their rerun | 11,276 | 1,439 | 108 | 38 | 1 | 9,643 |
| [First attempt](docs/wpt-array-species.json) at `26b317a` | 11,273 | 1,434 | 116 | 38 | 1 | 9,639 |
| With four results replaced by their rerun | 11,277 | 1,433 | 113 | 38 | 1 | 9,643 |
| [First attempt](docs/wpt-recorded-sites.json) at `7e1b6d8` | 11,272 | 1,443 | 109 | 37 | 1 | 9,640 |
| With five results replaced by their rerun | 11,276 | 1,441 | 107 | 37 | 1 | 9,643 |
| [First attempt](docs/wpt-position-glyphs.json) at `aa9fdbe` | 11,288 | 1,412 | 126 | 35 | 1 | 9,644 |
| With ten results replaced by their rerun | 11,292 | 1,412 | 122 | 35 | 1 | 9,647 |
| [First attempt](docs/wpt-frame-callbacks.json) at `c82905c` | 11,305 | 1,409 | 112 | 35 | 1 | 9,648 |
| With two results replaced by their rerun | 11,307 | 1,409 | 110 | 35 | 1 | 9,649 |
| [Alpha 1 first attempt](docs/releases/v0.1.0-alpha.1/metrics.json) at `803a908` | 11,442 | 1,279 | 103 | 37 | 1 | 9,651 |

At `c82905c`, the first run used four workers and 59 seconds per file.
A background image interpolation and a WebAssembly SIMD test passed on
retry with two workers and 87 seconds. Comparing both runs after retries,
Goose kept every previous pass and gained 15. Ten involve the placement
of absolutely positioned inline elements. Four cover cross-frame
callbacks, streams and constructors. A SIMD file also recovered.

At `aa9fdbe`, four of ten previously passing files recovered with two
workers and an 87-second limit. The remaining six cover cross-realm
stream results, a cross-realm TreeWalker filter, legacy constructor
properties, timer nesting, SIMD and lazy iframe loading. The first run
used four workers and 59 seconds per file.

At `7e1b6d8`, four of five previously passing files recovered with two
workers and an 87-second timeout after the first run with four workers
and a 59-second limit. The remaining table-cell test uses an iframe
property named `test`. The runner also installs its own `test` accessor
in each frame. In a separate check, limiting the hook to the main frame
let both Chromium and Goose access the table cell. The counts above
retain the unmodified runner’s result.

At `26b317a`, four files that passed in the previous run missed on
the first attempt. Two WebAssembly SIMD files, a redirect cookie check
and a cascade layer test all passed on retry. The first run used four
workers and a 59-second limit. The retry used two workers and 87 seconds.

At `07076bc`, the lazy iframe navigation test passed. The timer test
and both WebAssembly tests mentioned below also passed on the first
attempt. The three files that had passed in the previous run and
missed on this one covered caret placement, cookies and WebMCP.
All three passed with two workers and an 87-second timeout. The
original run used four workers and a 55-second timeout.

At `3c9b1a8`, Goose Surf passed 1,629 files marked fail, timeout, error or
skip by Kitesurf. Nine more CSS Values files passed than at `a04bdc8`.
Four previously passing files still missed after a two-worker retry.
With one worker, both revisions passed the background image interpolation
test and two WebAssembly SIMD arithmetic tests. Both missed the timer
test’s 4 ms bound. These four isolated results are separate from the table.

At `a04bdc8`, compared with `5521a75`, 44 DOM files, 20 CSS files and
one shadow DOM file started passing. Three CSS Typed OM files closed
gaps against Kitesurf. The runner used four workers and allowed 55
seconds per file. One previous pass, `focus-visible-018-2.html`, timed
out and passed alone in 631 ms with an 87-second allowance.

The runner reports a crash for a
link error handler that navigates to `about:blank` because its evaluation
context disappears. All runs used the Node adapter and native page engine.

In the earlier run, 106 of the 109 recovered failures followed an encoding test
that submitted forms into iframes. A late frame request from the previous
document could create a child in the new one. After the host stopped
forwarding those events, all 106 pairs passed in order in one tab
(212 files). The [navigation regression case](test/playwright-features.mjs)
checks both the CDP frame tree and the frames Playwright sees.

To repeat the full run, set the paths described in [Animation checks](#animation-checks)
and build the browser. The runner reports a nonzero exit when expected
passes are missing. Check the count in each output before comparing.

```sh
export ONCE=1 WORKERS=4 TIMEOUT=55000
RESULTS=out/first.json node test/wpt-suite.mjs --groups
# Optional repeat of the two files retried at c98db18
node -p "JSON.stringify(require('./docs/wpt-snapshot.json').rerunTests)" >out/retry-list.json
WORKERS=2 TIMEOUT=87000 TESTS=out/retry-list.json RESULTS=out/retry.json node test/wpt-suite.mjs --groups
```

An absolutely positioned inline now follows the surrounding text run,
including inside a differently directed span. Across the 16 vertical
static-position files in `css/css-position/` and its multicolumn
subdirectory, exact matches for the position and size of the 144
absolute boxes went from 72 to 144 against Chromium 159. The reference
images still differ at antialiased glyph edges, including when Chromium
paints them. The [local geometry test](test-engine-grid.mjs) also exercises
horizontal and vertical text in both directions. Its six new cases
allow up to 2/64 CSS px for rounding across two separate text runs.

## Workers and object URLs

Both Goose hosts passed [all 10 Blob and 12 stream cases](docs/issue-review.md#blob-urls-and-streams)
at `16f9f19`. The two stream failures involved primitive strings passed
to `ReadableStream.from()`. A cross-tab range check also verifies cleanup
on revocation and tab close. Playwright’s WebKit-only Blob interception
test remains skipped.

The [worker selection](test/service-worker-tests.json) passed all 48 files
and 256 individual checks, including all 45 files marked as passing by
Kitesurf. It covers installation, activation, registration changes,
message timing, streamed fetches, storage clearing and object URL lifetime.
This selection overlaps the main suite. The counts are separate.

[Closing and revisiting tabs](test/worker-lifetime.mjs) checks that the
last client releases its shared and service worker engines while preserving
the registration. With a six-engine limit, each of 40 scopes served a
request again on a new visit. The process count returned to the original
single child after the last tab closed. In one Linux run, sampled process
tree PSS went from 11.7 MiB before the first registration to 13.9 MiB
with 40 registrations and no client tabs. The host can restart an idle
worker from the [installed script](docs/native.md#workers).

Use the same WPT checkout as the full run. The process check reads Linux
`/proc` and uses the native adapter. Its `--chromium` mode checks the
results returned to the page without counting child processes.

```sh
KS_MAX_ENGINES=6 ROUNDS=40 node test/worker-lifetime.mjs
ONCE=1 WORKERS=3 TIMEOUT=20000 TESTS=test/service-worker-tests.json \
  RESULTS=out/worker-tests.json node test/wpt-suite.mjs --groups
```

## Alignment and text placement

All 123 files from `css/css-align/` in the pinned selection passed in
a focused run (3,651 assertions), up from 84. This includes both gap
animations. Overshooting a keyframe can bring a gap down to zero.
It can no longer make the browser discard the value and show the
underlying gap for that frame.

The engine accepts both `flex-start` and `flow-start` and computes them
to `flow-start`. The two end keywords follow the same rule. It also
accepts `safe normal` on item and self alignment. This follows the
selected tests. Chromium 159 disagreed on some parsing and serialization
cases, including `safe normal`.

Four local snapshots at 1366 × 840 compared the same static HTML and
embedded images with Chromium 159. The table shows the mean absolute
difference per RGB channel on a 0–255 scale over the full image.
The Google header and YouTube sign-in controls had used the wrong
edge for flow alignment. These captures exclude site scripts, network
requests and interaction.

| Snapshot | Before | After |
| --- | ---: | ---: |
| Google | 1.564 | 0.448 |
| YouTube | 1.830 | 1.052 |
| Hacker News | 2.208 | 2.171 |
| Playdate | 0.088 | 0.088 |

## Animation checks

The [intrinsic sizing check](test-engine-intrinsic-size.mjs) compares
eight samples with Chromium, including a paused animation whose parent
resizes and whose contents change. Geometry, computed values and RGB
pixels matched. The browser resolves `calc-size()` against the current
contents and containing block when it samples a frame.

A focused rerun raised the pinned `css/css-values/calc-size/` result
from 3 to 30 of 32 files. Failed assertions fell from 2,197 to two.
Including 23 extra files in that directory gave 53 passes out of 55.
Chromium 159 reproduced both remaining string differences. It omits
an extra pair of parentheses around `0.5 * size` and retains a `0%`
term in one interpolated width. These focused results are separate from
the [full suite](#acceptance-record).

Set `WPT_SRC` to a checkout of web-platform-tests at
`ed5a113c628a2fe255aad1861b2b6e6c230b1817`. With the pinned Kitesurf
checkout and [runner dependencies](test/wpt-suite.mjs), run the six
groups together.

```sh
ONCE=1 WORKERS=4 TIMEOUT=35000 RESULTS=out/motion-wpt.json node test/wpt-suite.mjs --groups \
  /web-animations/ /css/css-animations/ /css/css-transitions/ /css/css-transforms/ \
  /css/css-easing/ /animation-frames/
KS_HOST=out/ks-serve node tools/bench-browser.mjs goose motion
CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs chromium motion
```

At `b1d6861`, both hosts repeated the result from `499faee` on all
124 files. Chromium 159 passed 120. Goose passed **123**, including
all 116 expected upstream passes and `transform-valid.html`. The remaining
file, `/web-animations/idlharness.window.html`, passed 217 of 218 assertions.
The harness checks `AnimationTimeline.currentTime` against `CSSNumberish`
without loading the Typed OM IDL that defines this union. Chromium 159
threw the same exception on that assertion. In a separate local check
at `5184f25`, adding `css-typed-om` to the IDL dependencies took Goose
from 217 to 218 passes and Chromium from 166 to 167 out of 218. Only
the `currentTime` assertion changed. The pinned file still fails
([#58](https://github.com/mewhhaha/goose-surf/issues/58)). The motion
benchmark measures callback intervals with synchronous geometry reads.
The [screencast check](test/playwright-features.mjs) verifies moving
pixels in a scaled PNG on both hosts and Chromium. It also checks that
the Goose host ignores stale acknowledgements and stops sending frames.

## Measured performance

<!-- benchmarks:measured -->

At `d1107fb` the scripted 500-row page took **14.42 ms** and
**24.91 MiB** of browser-tree PSS. Against saved Chromium and Kitesurf results, Goose Surf was fastest on **24 of 24 local tasks** and used the least
memory on **all 24**. See the [complete table](docs/benchmarks.md#chart-data)
and [individual samples](docs/local-workloads.json).

<!-- /benchmarks:measured -->

#### Checking ruby breaks on the 500-row page

The headline chart compares three browsers. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-breaks-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `98cc14a` | 22.65 ms | 21.94–24.11 ms | 19.49 ms |
| `47938b7` | 22.49 ms | 21.54–24.02 ms | 19.56 ms |

The median change within pairs was -0.34 ms (current minus previous).
The current build took longer in 20 of 48 pairs. The median change
in CPU time within pairs was +0.28 ms. This page measures general
layout cost. It has no ruby annotations.

The [first run](docs/ruby-breaks-repeats.json) put Goose ahead on
16 of 24 tasks against the [saved trials](https://github.com/mewhhaha/goose-surf/blob/37e1043/docs/local-workloads.json).
Median system load before the tasks was 12.9 in the new run and 5.2
in the saved one. In a fresh 12-trial rotation on the scripted page,
Chromium took 104.41 ms compared with its saved 41.07 ms. Goose took
27.09 ms and Kitesurf took 427.74 ms in that rotation. We reran the
full comparison with all three browsers for the charts above.
The one-minute load average before each task ranged from 12.04 to
39.23 on a machine with 16 logical CPUs. Compare browsers within
the same task. Absolute times varied considerably between runs.

#### Checking ruby containers on the 500-row page

The headline chart compares three browsers. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-containers-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `f9543fa` | 13.34 ms | 12.94–13.78 ms | 11.93 ms |
| `98cc14a` | 13.34 ms | 12.82–13.77 ms | 11.86 ms |

The median change within pairs was -0.09 ms (current minus previous).
The current build took longer in 22 of 48 pairs. The median change
in CPU time within pairs was -0.05 ms. This page measures general
layout cost. It has no ruby annotations.

The dashboard uses a fresh run of all three browsers. We refreshed
the cached references after [two 12-trial comparisons](docs/ruby-containers-repeats.json)
of this page gave very different Chromium medians. Goose measured
14.55 and 14.04 ms, Chromium 427.60 and 45.11 ms, and Kitesurf
184.92 and 186.36 ms. Several trials took about 200 ms longer than
adjacent trials. The cause is unknown. The file also includes the
first 48 pairs, where the previous build’s upper quartile reached
219.11 ms. The more stable repeat above shows little change in the
cost of this page between the two Goose builds.

#### Checking ruby styling on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-styling-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `5e07218` | 15.61 ms | 14.94–16.43 ms | 13.48 ms |
| `f9543fa` | 15.61 ms | 15.15–16.30 ms | 13.64 ms |

The median change within pairs was -0.12 ms (current minus previous).
The current build took longer in 23 of 48 pairs. The median change
in CPU time within pairs was +0.16 ms. This page measures general
layout cost. It has no ruby annotations.

In a separate 12-trial comparison rotating the browsers, Goose took
16.19 ms, Chromium 49.97 ms and Kitesurf 215.55 ms.
The dashboard uses saved reference trials.

#### Checking ruby continuations on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-continuations-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `464591e` | 15.31 ms | 14.54–16.03 ms | 13.26 ms |
| `5e07218` | 15.41 ms | 14.83–16.17 ms | 13.27 ms |

The median change within pairs was +0.03 ms (current minus previous).
The current build took longer in 25 of 48 pairs. The median change
in CPU time within pairs was +0.07 ms. This page measures general
layout cost. It has no ruby annotations.

In a separate 12-trial comparison rotating the browsers, Goose took
15.91 ms, Chromium 45.94 ms and Kitesurf 212.74 ms.
The dashboard uses saved reference trials.

#### Checking ruby levels on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-levels-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `09a7f14` | 19.41 ms | 17.36–27.40 ms | 16.71 ms |
| `464591e` | 19.10 ms | 17.80–26.02 ms | 16.34 ms |

The median change within pairs was −0.48 ms in elapsed time and
−0.10 ms in CPU time. The current build took longer in 20 of 48
pairs. The spread in both runs is larger than the median change.
This page measures general layout cost and has no ruby annotations.

In a separate 12-trial comparison rotating the browsers, Goose took
24.89 ms, Chromium 75.11 ms and Kitesurf 301.85 ms.
The dashboard uses saved reference trials.

#### Checking ruby pairing on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-pairing-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `7e7cb4f` | 17.39 ms | 16.56–19.08 ms | 14.65 ms |
| `09a7f14` | 17.21 ms | 16.22–18.33 ms | 14.40 ms |

The median change within pairs was -0.06 ms (current minus previous).
The current build took longer in 23 of 48 pairs. The median change
in CPU time within pairs was -0.06 ms. The page measures general
layout cost and does not isolate ruby performance.

In a separate 12-trial comparison rotating the browsers, Goose took
18.04 ms, Chromium 55.51 ms and Kitesurf 239.64 ms.
The dashboard uses saved reference trials.

#### Checking ruby boxes on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-boxes-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `4d250ad` | 25.88 ms | 23.76–32.56 ms | 19.90 ms |
| `7e7cb4f` | 28.13 ms | 24.12–33.31 ms | 20.10 ms |

The median change within pairs was +0.67 ms (current minus previous).

The middle halves of the two timing distributions overlap. This page
checks general layout cost and does not isolate ruby performance.

In a separate 12-trial comparison rotating the browsers, Goose took
22.86 ms, Chromium 72.19 ms and Kitesurf 300.40 ms.
The dashboard uses saved reference trials.

#### Checking ruby tabs on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-tabs-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `20cb7bd` | 15.67 ms | 14.94–16.60 ms | 13.27 ms |
| `4d250ad` | 15.33 ms | 14.70–16.20 ms | 13.33 ms |

The median change within pairs was -0.47 ms (current minus previous).
The middle halves of the two timing distributions overlap and median
CPU time changed by 0.06 ms. This page checks for general layout costs.
It does not isolate a speed change in ruby text.

In a separate 12-trial comparison rotating the browsers, Goose took
16.45 ms, Chromium 49.59 ms and Kitesurf 218.62 ms. The dashboard uses
saved reference trials. The two sets ran under different loads.

#### Checking ruby overhang on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/ruby-overhang-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `c8648ea` | 18.36 ms | 16.81–20.53 ms | 15.22 ms |
| `20cb7bd` | 18.28 ms | 16.87–20.49 ms | 15.47 ms |

The median change within pairs was -0.38 ms (current minus previous).
The middle halves overlap. This run gives no clear evidence of a
speed change on this workload. In a separate [12-trial comparison](docs/local-workloads.json)
rotating all three browsers, Goose took 16.16 ms, Chromium 49.19 ms
and Kitesurf 220.05 ms. The two sets of trials ran under different loads.

#### Checking text overflow and scrolling on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/overflow-scroll-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `5f88739` | 43.72 ms | 32.64–53.12 ms | 21.50 ms |
| `c8648ea` | 40.18 ms | 33.18–53.42 ms | 20.76 ms |

The new build was 3.51 ms faster at the median within pairs, with
substantial overlap between the timing distributions. In 12 trials
rotating among the three browsers, Goose took 56.83 ms, Chromium
117.45 ms and Kitesurf 523.65 ms. These measurements cover the
scripted page load and screenshot. They do not measure scroll speed.

#### Checking first-line styles on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/first-line-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `81c2f5b` | 21.58 ms | 19.44–23.54 ms | 17.94 ms |
| `5f88739` | 21.23 ms | 19.86–23.80 ms | 17.09 ms |

The median change within pairs was −0.09 ms (current minus previous).
This difference is small compared with the spread of both sets of timings.

#### Checking text overflow changes on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/text-overflow-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `fdce47e` | 26.79 ms | 24.77–29.29 ms | 19.89 ms |
| `81c2f5b` | 27.08 ms | 24.24–29.70 ms | 19.76 ms |

The median change within pairs was -0.54 ms (current minus previous).
The middle halves overlapped and CPU times were close. These samples
show no clear speed change. The chart run measured 55.28 ms under
heavy system load. In a separate [12-trial comparison](docs/local-workloads.json)
that rotated which browser ran first, Goose took 25.21 ms, Chromium
78.47 ms and Kitesurf 365.62 ms. Times include the PNG capture.

#### Checking alignment changes on the 500-row page

The headline chart uses saved reference runs. To isolate changes in
Goose, we alternated the previous and current native packages for
[48 pairs of trials](docs/alignment-script-trials.json) on the scripted page.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `82aefdc` | 27.63 ms | 23.86–29.96 ms | 19.51 ms |
| `fdce47e` | 26.09 ms | 24.31–28.26 ms | 19.40 ms |

The median change within pairs was -0.35 ms (current minus previous).
The middle halves overlapped and CPU times were close. These samples
show no clear speed change. A separate [12-trial comparison](docs/local-workloads.json)
rotated all three browsers. Goose took 35.81 ms, Chromium 115.03 ms and
Kitesurf 500.83 ms. The chart above uses a separate Goose measurement
of 45.93 ms against saved Chromium and Kitesurf runs.

#### Checking trimming and hanging spaces on the 500-row page

The chart went from 17.69 ms to 51.67 ms across separate runs. To
check whether trimming spaces added that much work, we alternated
the two packaged builds for [48 trials each](docs/trim-script-trials.json).

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `a46dfdc` | 57.75 ms | 48.70–83.48 ms | 21.23 ms |
| `82aefdc` | 56.93 ms | 36.02–110.84 ms | 21.06 ms |

The median difference within pairs favored the new build by 9.53 ms.
Elapsed times varied widely and CPU times were close. These trials
give no clear evidence of a speed change. A separate [12-trial run](docs/local-workloads.json)
rotated all three browsers. Goose took 136.77 ms, Chromium 157.08 ms
and Kitesurf 682.82 ms.

#### Checking the white space changes on the 500-row page

The chart measurements went from 50.82 ms to 17.69 ms in separate
runs with different system loads. We [alternated the two packaged
builds](docs/white-space-script-trials.json) for 48 trials each to
measure the effect of the layout changes.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `1931238` | 16.50 ms | 15.84–17.62 ms | 14.05 ms |
| `a46dfdc` | 17.13 ms | 15.45–17.97 ms | 14.14 ms |

The median difference within pairs was 0.04 ms in favor of the new
build. The variation between trials was larger than that difference.
A separate [12-trial comparison](docs/local-workloads.json) rotated
browser order. Goose took 16.55 ms, Chromium 51.79 ms and Kitesurf
231.67 ms.

#### Checking the wrapping changes on the 500-row page

The chart measurements went from 69.93 ms to 50.82 ms in separate
runs. To check how much of that difference came from word wrapping,
we [alternated the two packaged builds](docs/word-wrap-script-trials.json)
for 48 trials each.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `1f641cc` | 23.62 ms | 22.04–39.84 ms | 19.58 ms |
| `1931238` | 24.15 ms | 21.16–40.34 ms | 19.52 ms |

Within pairs, the new build took a median 0.51 ms longer. The spread
of timings makes the small difference inconclusive. In a separate
[12-trial comparison](docs/local-workloads.json) with rotating browser
order, Goose took 22.66 ms, Chromium 72.64 ms and Kitesurf 319.79 ms.

#### Checking the clamping changes on the 500-row page

The separate chart runs measured 22.42 ms at `9f9b7c0` and 69.93 ms at
`1f641cc`. With [48 alternating trials per build](docs/clamp-script-trials.json)
on the same machine, the large difference disappeared.

| Packaged native build | Median time | Middle half of trials | Median CPU time |
| --- | ---: | ---: | ---: |
| `9f9b7c0` | 28.75 ms | 23.97–37.65 ms | 20.79 ms |
| `1f641cc` | 28.08 ms | 25.04–37.47 ms | 21.16 ms |

The new build's median was 0.67 ms lower, but the median difference
within pairs was 1.13 ms slower. There is no clear speed change here.
The chart keeps the original result. In a separate 12-trial comparison
with rotating browser order, Goose took 26.26 ms, Chromium 96.71 ms
and Kitesurf 379.26 ms.

#### Checking the frame changes on the 500-row page

The separate benchmark runs measured 13.18 ms at `c98c98d` and 20.04 ms
at `fb8ed92`. To check the difference, we [alternated the two packaged
builds](docs/frame-script-trials.json) for 51 trials each, then reversed
launch order. Times below are medians in milliseconds.

| CPU placement | First build launched | `c98c98d` | `fb8ed92` |
| --- | --- | ---: | ---: |
| Default | `c98c98d` | 15.75 | 16.23 |
| Default | `fb8ed92` | 17.00 | 18.05 |
| CPU 6 | `c98c98d` | 15.96 | 15.73 |
| CPU 6 | `fb8ed92` | 16.40 | 16.44 |

The new build was 0.47 to 1.05 ms slower with default scheduling.
On the same logical CPU, differences were smaller than the 0.39 ms gap
between two copies of `c98c98d` (16.70 and 16.31 ms). The larger
difference between the separate runs did not repeat. The README keeps
the full-run measurement. The installed runtime grew by 4,096 bytes.

#### Earlier page timings

The 500-row page measured 24.54 ms at `abdf146` and 13.18 ms at
`c98c98d`. The latter change affects worker waits, which this page
doesn't use. These separate runs show how much local timings can vary.

The table below gives local medians from seven measured runs at `6e18bab`.
[Raw measurements](docs/measurements.json) include the starting build as a fourth series.
The columns give elapsed time in milliseconds and browser process tree
PSS in MiB. The [benchmark](tools/bench-browser.mjs) rotates browser
order. Machine load varied, so use the results to prioritize work.

| Workload | Goose native | Chromium 159.0.8154.6 | Kitesurf |
| --- | ---: | ---: | ---: |
| Static HTML, 500 rows including updates and PNG | 23.5 ms / 44.6 MiB | 54.0 ms / 191.6 MiB | 195.6 ms / 525.1 MiB |
| Same page built in JavaScript | 24.6 ms / 44.6 MiB | 57.6 ms / 189.4 MiB | 268.7 ms / 527.4 MiB |
| Animation callback interval with layout | 16.0 ms / 59.7 MiB | 16.7 ms / 171.7 MiB | 18.0 ms / 482.6 MiB |
| Seek and capture a 1280 × 800 PNG of 48 animated boxes | 22.1 ms / 75.4 MiB | 59.1 ms / 186.1 MiB | 20.0 ms / 522.8 MiB |

Use the [comparison instructions](docs/benchmarks.md#benchmark-a-local-page) with
`static`, `script`, `motion` and `paint`. The timing reference used
`ghcr.io/cloudflare/kitesurf@sha256:a2933d7a4f7491203095d300c3dc4b7dff59fda7976df443aed0afc54381e503`.
The source revision for the client and API checks is pinned separately.
Callback timing cannot establish how many frames reach a display.
In the JavaScript row test, the median setup and first layout took
12.2 ms in Goose and 16.2 ms in Chromium. The largest difference was
the final PNG capture at 10.1 ms and 38.6 ms respectively. The total
time ratio is specific to the workload, which includes this capture.

### What an animated screenshot measures

For a scene with moving cards, shadows, blending and backdrop filters,
browser CPU across 14 captures fell from 1,877 to 661 ms between
`5e8830e` and `7811a11`. The renderer reuses unchanged work when source
pixels and effect bounds permit it. The [seven paired trials](docs/engine-comparisons.json)
ran on a busy machine. The [current capture results](docs/benchmarks.md#animation-and-capture)
measure elapsed time per frame in a separate run.

The test pauses 48 Web Animations, sets their times, then asks Playwright
for one PNG. The boxes translate, rotate and change opacity. After two
warmups the benchmark measures 12 captures. All times below are in milliseconds.

| Median across seven runs | Goose native | Chromium | Kitesurf |
| --- | ---: | ---: | ---: |
| Seek | 3.8 | 1.6 | 1.3 |
| Screenshot including PNG transfer | 17.9 | 58.0 | 18.0 |
| 90th percentile of combined seek and capture | 25.6 | 74.5 | 27.8 |
| 90th percentile of callback interval on the separate motion test | 17.0 | 16.7 | 19.0 |

Seek and screenshot medians can come from different frames. A separate comparison
decoded all 14 images and counted pixels with a green channel above 44.
Mean intersection over union of that mask with Chromium was 99.77% for
Goose and 98.72% for Kitesurf. This tests shape placement and coverage.
It does not check every color or establish accuracy on other scenes.

In a focused probe before the opacity change, adding rotation to the
moving boxes raised the screenshot median by 45.8 ms in Goose and
10.4 ms in Kitesurf. The latter uses [Vello CPU in its scene replay
code](https://github.com/cloudflare/kitesurf/blob/7c050cb21480ae52cc9a811806bcdf9bc76f69be/packages/core/src/paint/scene_replay.rs).
Goose painted a separate opacity layer inside a transformed layer and
then resampled the result. In an instrumented Goose run, painting took
69 ms and PNG encoding took 8 ms per screenshot. The comparison localizes
the gap to painting, but does not isolate a particular Vello optimization.

### Live capture during animation

<!-- benchmarks:live -->

The [live comparison](docs/local-workloads.json) used 5 runs of 180 animation
callbacks. Each changed the page while 48 cards moved. The client
acknowledged each PNG and checked the frame counter and progress bar.
CPU per image is the median of each trial’s CPU time divided by the
number of distinct images in that trial.

Goose Surf `d1107fb` was measured on 2026-12-18.
Chromium and Kitesurf use saved results from 2026-12-18 (`addcda0`).
The median one-minute system load before each task was 7.7 for Goose Surf and 13.4 for the saved trials. Differences in load can affect timing.

| Browser | Distinct images | Images/s | 95th percentile gap | CPU per image | PSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Goose Surf | 179 | 60.05 | 18.89 ms | 4.68 ms | 30.30 MiB |
| Chromium 159 | 179 | 60.04 | 19.56 ms | 5.03 ms | 195.31 MiB |
| Kitesurf | 180 | 62.57 | 18.66 ms | 5.48 ms | 569.38 MiB |

<!-- /benchmarks:live -->

[Run this comparison](docs/benchmarks.md#live-animation-capture).

#### Earlier scheduling comparison

Goose Surf delivered 178 distinct images over 180 animation callbacks,
up from 113. After a client acknowledges a frame, the browser can sample
the next completed animation frame. A 40 ms deadline lets static pages
and paused animations keep sending updates.

| Five-run median | Distinct images | Images/s | 95th percentile gap | CPU per image | PSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Goose Surf `a47c5e6` | 113 | 39.5 | 50.4 ms | 12.75 ms | 24.6 MiB |
| Goose Surf `5e8830e` | 178 | 55.8 | 32.7 ms | 7.89 ms | 24.7 MiB |
| Chromium 159 | 179 | 60.1 | 27.7 ms | 5.69 ms | 183.0 MiB |
| Kitesurf | 180 | 62.5 | 24.3 ms | 7.48 ms | 569.4 MiB |

Each callback changed the page, forced layout and advanced 48 animations.
The client decoded the 640 × 360 PNGs and checked the frame number and bar
width. This measures delivery to an acknowledging client. The host was
busy, with a one-minute load average between 47 and 52 at the endpoints.
The [five samples per browser](docs/live-capture.json) show the variation.
Goose Surf cut CPU per image by 38%. Chromium and Kitesurf still delivered
images at shorter intervals and lower CPU cost per image.
[Run this comparison](docs/benchmarks.md#live-animation-capture).

### Distribution size

<!-- benchmarks:size -->

The [runtime measurements](docs/runtime-size.json) count the files needed
for each browser. Goose Surf `d1107fb` includes the engine, native host,
packed assets and optional service modules. Kitesurf includes
123.81 MiB in `/opt/kitesurf` and 148.69 MiB for `workerd`.
Chromium includes the full unpacked headless shell directory.

| Installed files in MiB | Goose Surf | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: |
| Browser runtime | 14.16 | 280.23 | 272.49 |
| With libraries linked to the executables | 33.29 | 298.49 | 275.45 |
| With service libraries too | 104.78 | 298.49 | 275.45 |

<!-- /benchmarks:size -->

These are apparent file sizes. The counts exclude the container base,
external fonts, system data and additional libraries loaded at runtime,
such as graphics drivers. Each shared library counts once.
[Measure the runtimes](docs/benchmarks.md#installed-size-and-shared-libraries).

### Memory over a tab’s lifetime

The `lifetime` workload creates 500,000 unique values padded to 512
UTF-16 units. It then navigates the same tab to 100 short data URLs,
checking the text after each navigation. The table shows browser
process tree PSS in MiB from one run per configuration. Navigation
replaces the page process in Goose.

| Browser | 100k values | 500k values | 20 navigations | 100 navigations |
| --- | ---: | ---: | ---: | ---: |
| Native at cf72c0a | 81.2 | 232.2 | 35.4 | 46.2 |
| Native at cb7dfcd | 49.9 | 50.7 | 37.6 | 40.6 |
| Node adapter at 4b480f5 | 73.6 | 74.6 | 64.2 | 69.8 |
| Chromium | 179.9 | 190.8 | 218.6 | 310.4 |
| Kitesurf | 425.1 | 429.9 | 473.3 | 477.8 |

The collector now recovers exact UTF-16 ranges, preserves shared slices
and reuses dead string records. Host-only collection of temporary slices,
medium-sized strings and regular expression objects reduced growth during
navigation.

An extended run with `NAVIGATIONS=500` checked the text of every page.
The native transport now appends the newline after encoding the JSON.
That lets the VM reclaim the message. The host and page also retain the
newest 50 history entries, matching Chromium in the [navigation test](test/playwright-features.mjs).

| Browser | PSS after 100 pages | PSS after 500 pages |
| --- | ---: | ---: |
| Native at 4607cac | 41.0 MiB | 56.4 MiB |
| Native with transport change at 5943bcd | 37.6 MiB | 40.2 MiB |
| Native with history limit at cda0b1f | 37.5 MiB | 39.7 MiB |
| Chromium | 306.5 MiB | 388.6 MiB |
| Kitesurf | 492.0 MiB | 491.2 MiB |

These are single runs. Growth between the two native samples fell from
15.4 MiB to 2.3 MiB. The small difference between the last two native
builds may include run-to-run variation.

The [HTTP navigation run](docs/benchmarks.md#http-navigation-memory)
loads 80 distinct loopback documents with 32 KiB of padding each. The
native host now releases old CDP response bodies and revisits large
temporary strings after their owners release them.

| Browser | Tree PSS at 10 pages | Tree PSS at 80 pages | Host PSS at 80 pages |
| --- | ---: | ---: | ---: |
| Native at 2664ff2 | 36.8 MiB | 48.8 MiB | 27.3 MiB |
| Native with response eviction and string collection | 38.17 MiB | 38.55 MiB | 15.6 MiB |
| Chromium 159 | 185.3 MiB | 281.2 MiB | 47.8 MiB |

Tree growth fell from 12,219 KiB to 388 KiB between the two samples.
These are single runs on one fixture. The samples exclude the HTTP server.

A separate [collector check](test-engine-gc.py)
dropped 48,000 promise chains while retaining a resolver and a result.
RSS grew by 3.0 MiB between samples, down from 13.4 MiB.

### Weak collections and live DOM ranges

At `7eb8ca3`, nine batches of 4,096 weak keys left **4.75 MB** of live
JavaScript heap, down from **25.25 MB** at `c82905c`. A retained key
kept its value alive. The other 8,190 references in the last batch
cleared even though each value pointed back to its key. The heap stayed
within 170 bytes of its first sample across the remaining eight batches.
These are the engine’s heap estimates after explicit collection. Process
memory includes the host, native arenas and other allocations.

Run `python3 test-engine-gc.py` after building the browser to exercise
this workload. The [browser checks](test/playwright-features.mjs) also
verify that creating 700 temporary ranges and iterators leaves an earlier
live pair tracking DOM edits.

### Locale-aware sorting

Sorting 400 labels with numeric German phonebook collation took 5.75 ms
of browser CPU at `caedac9`, down from 263.85 ms at `0850e80`. The engine
can send a batch of primitive strings to the host and reuse a collator
for a stable sort. The [12 paired trials](docs/engine-comparisons.json)
checked the order against Node. Chromium used 12.40 ms and Kitesurf
226.31 ms of browser CPU per trial.

### Repeated WebAssembly validation

Goose Surf at `754d475` checks whether the bytes through the entire code
section match a previously validated prefix. It still validates later
sections, including the data count. Within a module, adjacent functions
with identical types and bodies can share compiled instructions while
retaining separate function references.

| 96 validations, compilation and one call | Elapsed | Browser CPU |
| --- | ---: | ---: |
| Goose Surf `9610324` | 18.19 ms | 21.00 ms |
| Goose Surf `754d475` | 2.75 ms | 6.28 ms |
| Chromium 159 | 3.66 ms | 29.43 ms |
| Kitesurf | 3.21 ms | 146.58 ms |

The [21 trials per browser](docs/engine-comparisons.json) use a generated
module with repeated functions and changing metadata. This specifically
measures code reuse. CPU includes input preparation, while elapsed time
starts once the input is ready. Both Goose builds passed 188,392 of
188,396 checks in 259 WebAssembly core files. Four assertions in the
64-bit memory and table growth tests failed in both runs.

#### Earlier validation measurements

A page that probes WebAssembly support can validate many modules without
instantiating any of them. The parser now releases the temporary code,
metadata and type groups from each validation or failed compilation.
The browser remembers one validation result for up to 512 KiB of input
and checks the actual bytes before reuse. Compiling identical bytes can
reuse one of the four most recent modules. JavaScript still gets distinct
wrappers, and each instance owns its mutable state.

The generated [benchmark](tools/bench-browser.mjs) validates 48 different
inputs twice each, alternating valid and invalid custom sections. It then
compiles the last input, instantiates it and checks the exported result.
Each value below is a median of seven runs on Linux x86-64. CPU covers
setup and execution in the surviving browser threads. Memory is total
process-tree PSS at the end of each run, before closing the page.
The two Goose builds ran in alternating order. Chromium ran separately.
The machine was busy, so these numbers do not estimate elapsed time.

| Browser | CPU | Memory |
| --- | ---: | ---: |
| Goose Surf before the change | 84.25 ms | 60.8 MiB |
| Goose Surf with temporary storage released and repeated inputs reused | 42.68 ms | 17.2 MiB |
| Chromium 159 | 38.74 ms | 177.8 MiB |

```sh
KS_HOST=out/ks-serve CPU_TIME=1 RUNS=7 node tools/bench-browser.mjs goose wasmValidation
CHROMIUM=/path/to/chrome-headless-shell CPU_TIME=1 RUNS=7 node tools/bench-browser.mjs chromium wasmValidation
```

### Profile-guided build

A build trained on twelve offline pages used less CPU time on all twelve
separate script and page workloads in this run. The page executable
shrank from 6,219,968 to 5,966,688 bytes (4.1%). The host, browser
bindings and packaged fonts were unchanged. The cost is a second
compilation and a local training run.

The [raw CPU samples](docs/profile-build.json) compare two packed native
builds of `f9e4bc1` on Linux x86-64 with Clang 23.1.5. The profiled
build also enabled section collection and LLD's safe code folding.
Each row reports median process-tree CPU time in milliseconds across
21 runs per build after two warmups. The builds alternated order on a
busy machine. These figures measure CPU work. Wall-clock time and memory
can vary with machine load and shared executable pages.

| Workload | Standard | Profiled | CPU saved |
| --- | ---: | ---: | ---: |
| `static` | 20.49 | 19.79 | 3.4% |
| `script` | 19.30 | 17.85 | 7.5% |
| `resize` | 20.99 | 20.42 | 2.7% |
| `app` | 27.11 | 22.72 | 16.2% |
| `dom` | 18.07 | 15.96 | 11.7% |
| `compute` | 12.05 | 11.01 | 8.7% |
| `array` | 3.80 | 3.55 | 6.6% |
| `collections` | 9.03 | 8.32 | 7.9% |
| `typedArrays` | 25.77 | 19.35 | 24.9% |
| `typedInputs` | 47.61 | 37.30 | 21.7% |
| `wasmDecode` | 13.50 | 12.87 | 4.7% |
| `wasmValidation` | 39.05 | 35.87 | 8.1% |

To reproduce the comparison, set up the [native dependencies](docs/native.md#build-requirements)
and build twice from the same checkout.

```bash
pair=$(mktemp -d)
export KS_COMPACT_HOST=1 KS_WEBGL2=1 KS_BROTLI=1
for profile in 0 1; do
  KS_PGO=$profile bash build.sh --browser
  python3 tools/pack-assets.py --runtime out "$pair/$profile"
done
export BASE_HOST="$pair/0/ks-serve" BASE_ENGINE="$pair/0/ks-engine" BASE_ASSETS="$pair/0/assets"
export KS_HOST="$pair/1/ks-serve" KS_ENGINE="$pair/1/ks-engine" KS_ASSETS="$pair/1/assets"
for workload in static script resize app dom compute array collections typedArrays typedInputs wasmDecode wasmValidation; do
  RUNS=21 CPU_TIME=1 node tools/bench-browser.mjs paired "$workload"
done
```

### Paired experiments

Focused experiments measured the impact of the engine changes.

- Tracing map and set entries reduced PSS at 360 animation callbacks
  from 179.3 to 153.5 MiB. Memory still grew during the run.
- Keeping the parent viewport in place when painting transformed layers
  reduced mean browser CPU time per capture from 92.5 to 84.2 ms across
  two runs per build, with two warmups and 12 measured frames per run.
  All 14 PNGs matched the previous build byte for byte. Browser PSS after
  the captures fell by about 8 MiB. CPU time excludes time waiting to run.
- Applying opacity to the transform surface directly saved another
  11.7 ms of CPU per capture in a separate paired run (62.9 to 51.3 ms).
  The 14 PNGs remained identical.
- Reusing recurring short strings reduced page and host PSS from
  153.8 to 60.5 MiB after 360 animation callbacks. A longer run at
  1,080 callbacks used 64.3 MiB on the native host and 90.2 MiB on Node.
  The cache uses 8,192 slots. The lifetime test above covers unique values.
- With a live WebAssembly module, the JavaScript collector now frees
  unrelated cycles. In a 128,000-object test, RSS grew by 36 KiB between
  the first and last samples, down from 28 MiB. The module retained its
  imported closure, exported function, memory and externref table.

A follow-up experiment skipped bilinear interpolation on uniform pixels.
Both builds used 60 ms of browser CPU per capture on a less busy machine.
The extra branch was dropped. In a separate seven-run series under heavy
load at `fea9e4e`, the combined capture medians rose to 131.1, 112.5 and
28.7 ms. Changes in elapsed time across series cannot establish a gain.

A bounded coverage mask now lets transformed solid backgrounds share
shape data. Two runs per build on the 48-box scene averaged 62.9 ms of
browser CPU per capture before and 49.6 ms after, a 21% saving.
All 14 PNGs matched the previous build byte for byte. The
[retained rendering test](test/retained.mjs) also compared 13 frames
through changes to size, clip, content, opacity and styling.
The single mask has a 256 KiB cap. Complex content uses the regular painter.

The earlier README comparison rotated four builds, including `2eb1d4c` as a baseline.
On the 48-box scene the median seek and PNG time fell from 65.7 to 22.1 ms.
Holding the sampled values of paused effects reduced full sampling passes
from 198 to 15 over the 14 captures. Blending fully covered pixels and
projecting the interior of a mask onto each scanline reduced the work
per frame. In separate paired CPU tests the first change to blending
saved 5 ms and the scanline and background changes saved 4.6 ms.
CPU times from different runs cannot be added to predict elapsed time.

### Follow-up on animation cost

At `53d1e09`, the painter skips the transparent corners of rotated solid
boxes. The animation sampler also reuses keyframe tracks and builds
transform text without intermediate arrays. The [retained rendering test](test/retained.mjs)
now covers 17 frames, including a reflection and a skew. All 14 benchmark
PNGs matched the earlier engine byte for byte.

| Seven rotating runs on the same machine | Seek | PNG capture | Combined | Combined p90 |
| --- | ---: | ---: | ---: | ---: |
| Native at 9c3d88e | 2.29 ms | 11.67 ms | 14.02 ms | 17.82 ms |
| Native at 53d1e09 | 2.14 ms | 10.13 ms | 12.28 ms | 13.67 ms |
| Chromium | 0.63 ms | 33.19 ms | 33.97 ms | 36.68 ms |
| Kitesurf | 0.67 ms | 10.77 ms | 11.50 ms | 13.13 ms |

Each column reports its own median. Compare rows within this run. Machine
load differed from the earlier README series. A separate 11-run comparison
of just the sampler change reduced combined time from 14.22 to 13.63 ms.

### Reusing animation composition

When a seek leaves the effects and their targets unchanged, Goose reuses
their order. Single effects build declarations directly. Overlapping
effects still merge by property. Transform plans keep their static text
between samples. In 15 alternating runs against the prior sampler at
`27c26fa`, the median seek fell from 2.10 to 1.78 ms. Combined capture
changed little, from 13.14 to 13.02 ms. All 14 PNGs matched byte for byte.

| Separate seven-run comparison | Seek | PNG capture | Combined | Combined p90 |
| --- | ---: | ---: | ---: | ---: |
| Native at 2664ff2 | 1.61 ms | 9.73 ms | 11.54 ms | 12.75 ms |
| Native with composition reuse | 1.45 ms | 9.22 ms | 11.09 ms | 12.86 ms |
| Chromium 159 | 0.59 ms | 32.62 ms | 33.22 ms | 35.89 ms |
| Kitesurf | 0.61 ms | 10.62 ms | 11.31 ms | 12.14 ms |

Goose and Kitesurf were close on this one scene. Kitesurf had the lower
90th percentile and both reference browsers handled seeks faster.

A later seven-run check at `5350d70` used the same 48-box scene. Each
column reports the median of the seven per-run statistics. Capture includes
both seeking and PNG output, so the component medians need not add up.

| Browser | Seek | PNG | Capture | Capture p90 | Tree PSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Goose Surf | 1.61 ms | 9.59 ms | 11.43 ms | 12.68 ms | 71.9 MiB |
| Chromium 159 | 0.62 ms | 32.74 ms | 33.50 ms | 35.10 ms | 185.7 MiB |
| Kitesurf | 0.64 ms | 10.59 ms | 11.42 ms | 12.22 ms | 522.1 MiB |

A separate prototype passed numeric transform and opacity values to
the style engine. In 11 alternating runs, median seek time fell from
1.39 to 1.23 ms and combined capture fell from 10.15 to 9.65 ms. The
90th percentile changed from 11.27 to 11.18 ms. PSS increased from 70.6
to 72.8 MiB and the prototype needed a separate cascade path. Reusing the
temporary objects slowed capture, so neither version shipped.

### Storage under repeated allocation

Run `KS_HOST=out/ks-serve node tools/bench-browser.mjs goose churn`.
Each stage starts a new document and retains one object from the first
batch. The table shows Linux browser-tree PSS in MiB at batch 30. The
baseline uses the page engine and assets from `5f90507` with the same
native host. Each column is one run. Collection schedules differ.

| Work in each batch | Baseline | Goose | Chromium | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| 20 typed arrays, 64–70 KiB each | 71.9 | 45.5 | 167.1 | 429.3 |
| Replace 300 DOM rows | 52.3 | 51.4 | 181.1 | 457.2 |
| Compile 40 functions | 33.8 | 35.3 | 183.6 | 464.1 |
| 12 standalone Wasm memories | 57.8 | 47.0 | 188.5 | 457.4 |
| 5 canvases, 320 × 200 | 83.7 | 48.7 | 194.8 | 464.3 |

Between batches 10 and 30, Goose grew by under 1 MiB in each of the
typed array, Wasm and canvas workloads. DOM replacement grew by 5.5 MiB
and new functions by 1.3 MiB. The [collector test](test-engine-gc.py)
also checks suspended typed views, memory imports, detached DOM relatives
and transferred canvas pixels across collections.

A longer test compiles 18,000 functions in 60 batches. Trimming discarded
scripts reduced final browser-tree PSS from 64.0 to 48.8 MiB in one paired
run. The standalone collector test records engine RSS and checks a nested
function first invoked after collection and a suspended generator.

Reusing eligible detached elements, text nodes and attributes reduced final
browser-tree PSS from 62.2 to 50.0 MiB after 100 batches of 300 DOM rows.
Growth between batches 60 and 100 fell from 4,808 to 228 KiB. A separate
CDP test resolves a detached node by its original backend ID after 5,760
new elements and their text nodes have been created.

The four DOM groups below cover 442 files with the Node adapter and
the pinned WPT checkout. At `d4fb6ce`, 382 passed in one run, including
all 327 marked passing upstream. Both `Document-characterSet` normalization
tests (654 assertions) passed within 16 seconds. Pseudo-element hit testing
also fixed `click-on-absolute-pseudo.html`.

```sh
ONCE=1 WORKERS=6 TIMEOUT=16000 node test/wpt-suite.mjs --groups /dom/nodes/ /dom/ranges/ /dom/traversal/ /dom/events/
```

The local scroll checks compare touch panning, cancellation, taps and
mandatory horizontal snap positions against Chromium. The multi-touch test
checks per-finger targets and cancellation. The separate scrolling
WPT run passed 17 of 34 files, including all 11 upstream passes. The engine
handles single-finger drags without inertia and uses a third of the viewport
as the proximity snap distance. Mandatory snap areas now retain their
identity across reflow, as covered by the [scroll checks](#smooth-scrolling).

Counting new compilation units instead of every template avoids triggering
a full collection when an iframe copies the page prelude. With one worker,
the two encoding tests fell from 25.0 and 29.0 seconds to 6.3 and 5.9
seconds. In the 36-frame local comparison that change cut elapsed time
from 6.56 to 3.21 seconds. Browser-tree PSS rose from 272 to 285 MiB.
Chromium took 0.26 seconds and used 215 MiB in a separate run of this
fixture. Sharing prelude function definitions across frames then cut PSS
from 283 to 247 MiB in both paired comparisons. Timing was within 2% at
36 frames. In that run Chromium used 215 MiB. Each frame has its own globals,
prototypes and closures. The frame test invokes async callbacks with another
frame as the receiver and checks which document they use after suspension.

### Removing same-origin frames

A second fixture loads and removes six hidden frames per batch. With
the same prelude and two runs in opposite order, the engine at `d546342`
used 246 MiB after 36 removals. Tracing frame globals, proxies and DOM
prototypes brought both runs to 113 MiB. Total batch times fell from
1.18 and 1.16 seconds to 0.87 and 0.81 seconds. Chromium used 192 MiB
and took 0.084 seconds on this fixture. Timing excludes memory sampling.

[Reproduce the test](docs/benchmarks.md#removing-same-origin-frames).
At 120 removals, reusing built-in CSS strings and collecting unused
getter/setter pairs reduced PSS from 168 to 111 MiB in both paired runs.
Time varied from 2.87 to 3.66 seconds before and 2.99 to 3.10 seconds
after. A separate 240-frame run grew from 108 MiB at 120 removals to
126 MiB at 240. The two encoding files still passed all 654 assertions.

Removed frames stay alive
when code retains their windows, callbacks, documents or remote handles.
The test for those references also checks separate consoles. The VM still
shares built-in JavaScript prototypes across same-origin frames.

### Decoded images and isolated WebAssembly instances

The [resources benchmark](docs/benchmarks.md#resource-lifetimes) creates
180 objects per stage. The first object stays reachable and the test checks
its contents after every batch. These are increases in process tree PSS
from batch 1 to batch 30. Both builds used the same native host executable.

| Resource | 99fc6b1 | 60ba571 |
| --- | ---: | ---: |
| 320 × 200 bitmaps from a Blob | 54.2 MiB | 11.5 MiB |
| 320 × 200 images with distinct data URLs | 158.3 MiB | 35.2 MiB |
| Instances with 256 KiB exported memory | 55.5 MiB | 12.4 MiB |

Completed image entries share a 4 MiB estimate and a 64-entry limit per
document. Eviction can cause another fetch or decode. Live elements,
patterns, frames and CSS can still hold pixels. The image stage grew
another 6.5 MiB over the final ten batches. Bitmap and Wasm growth over
those batches was below 0.3 MiB each. This short run cannot establish a
steady limit. The [collector test](test-engine-gc.py) also checks an
exported function kept only by a Wasm table and independently retained
buffers across collection.

### Repeating and mixed animation shapes

The renderer keeps up to 16 resolved coverage masks in 256 KiB. It samples
color and opacity at paint time. In three pairs of 48-frame runs, median
renderer CPU per frame with six different shapes fell from 21.52 to
17.00 ms. With one shape it went from 15.57 to 15.18 ms. All 42
[overlap and invalidation cases](test/retained.mjs) matched forced
repainting, including cache eviction and changes to clip and opacity.

A separate change shares samples of identical linear opacity and transform
tracks. In nine alternating runs on the original 48 boxes, median seek
fell from 2.90 to 2.22 ms and combined capture from 20.11 to 17.46 ms.
The 48 frames from each of the two scenes matched the prior renderer.

The [seven-run comparison](docs/roadmap-measurements.json) at
`9d2d534` ran under variable load. Compare browsers within each row.
The README retains its earlier series and revision.

| Median client time | Goose Surf | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: |
| 500 rows, updates and PNG | 42.11 ms | 146.37 ms | 550.85 ms |
| Capture with one shape | 29.56 ms | 120.09 ms | 28.79 ms |
| Capture with six shapes | 20.63 ms | 51.33 ms | 14.78 ms |

The 500-row run used 45.0 MiB of tree PSS for Goose, 190.9 MiB for
Chromium and 568.3 MiB for Kitesurf. Goose cleared 10× on speed and
memory against Kitesurf for this particular workload. The capture
results and Chromium comparisons show the limits of that result.

### Client and compatibility checks

At `60ba571`, the native and Node adapters passed all 76 feature cases.
The Node adapter passed 195 of 195 selected Playwright tests. Puppeteer
recorded 384 passes, 12 failures and 26 skips. The two misses relative
to upstream were unchanged.

The Node adapter passed 55 of 62 URL files, including 51 of the 52
recorded as passing upstream. Preserving literal ASCII labels fixed
13 files. The animation selection at `9d2d534` passed 122 of 124 with
the same two misses as before. The separate DOM event case in the
same run also passed.

Seven initial timeouts were retried side by side at `99fc6b1` and
`60ba571` with one worker per build. Both passed four and timed out
on `/url/failure.html` and the Wasm SIMD `f32x4` and `f64x2`
`pmin_pmax` suites. Sequential retries varied with machine load.

### Animated cards and resource lifetimes

The [paired measurements](docs/layer-measurements.json) compare the
`f1d1848` engine and assets with `8311706`, using the same native host.
These are client medians in milliseconds from seven runs with browser
order rotated. Each animation has 48 moving boxes. Timing includes
seeking and delivering a 1280 × 800 PNG.

| Workload | Previous Goose | Goose | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| 500 scripted rows, updates and capture | 25.71 | 24.59 | 55.24 | 248.65 |
| Six box shapes | 13.49 | 13.85 | 37.12 | 14.24 |
| Same shapes with text | 35.06 | 21.62 | 49.95 | 17.87 |

Text cards took 38% less time. Reusing the local RGBA layer avoids
painting the text again on each seek. Equal samples in the interior
also skip interpolation. Capture times for plain shapes varied more
than the small difference between builds. [Frame comparisons](test/retained.mjs)
matched 66 images against a fresh paint, including changes to child
content, overlap, clips, scale and opacity.

For the 500-row task, median process tree PSS was 44.1 MiB for Goose,
187.5 MiB for Chromium and 492.9 MiB for Kitesurf. Goose reached 10×
on both time and memory against Kitesurf on this task. On the text
cards, Kitesurf still delivered the PNG 3.75 ms sooner.

The [resource workload](docs/benchmarks.md#resource-lifetimes) used the
`9db33e7` renderer and the same native host for both engines. Increases
in tree PSS below are in MiB from batch 1 to 60. All five stages create
four resources per batch. A negative value can reflect memory released
by the previous stage. Compare within each row.

| Workload | Previous Goose | Goose | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Wasm imported memory | 71.4 | 10.8 | −2.5 | 59.3 |
| Wasm shared memory | 70.9 | 10.4 | −3.0 | 59.4 |
| Wasm imported callback and memory export | 71.7 | 10.5 | −2.8 | 59.2 |
| CSS background with changing URL fragments | 353.1 | 36.3 | −20.0 | 6.0 |
| CSS background with changing pixels | 351.2 | 45.2 | 3.4 | Unscored |

The last Kitesurf check returned white where the PNG should be blue
after five capture attempts. The other three builds also verified that
the changing corner showed the expected color. Goose still grew by
4.7 MiB during the final ten batches with distinct pixels.

### Checking the final build

A separate run with the `531c607` host compared the same baseline,
the `531c607` renderer and Chromium on a busier machine. In seven runs,
text cards took 60.14, 37.56 and 105.97 ms respectively. The 38% gain
over the earlier Goose renderer held. Shapes without text took 14.44,
15.25 and 45.55 ms. This build did not improve plain shapes.

The 500-row result changed with machine load. Seven runs put Goose
at 29.98 ms against its earlier 27.29 ms. A longer 21-run sample put
Goose at 29.55 ms against 32.60 ms, with Chromium at 77.09 ms.
Treat that as inconclusive for the change between Goose builds. In the
longer run the Goose browser used 44.7 MiB of PSS and Chromium used
186.3 MiB. The [raw data](docs/layer-measurements.json) separates this
check from the earlier four-browser comparison.

### Verification on Linux

At `531c607` both hosts passed 82 feature cases. The Playwright selection
passed 195 of 195. Earlier in this series Puppeteer recorded 384 passes, 12 failures and 26 skips,
including 346 of 348 upstream passes. The two remaining upstream misses
are the circular handle and late shadow root cases above. The renderer
passed all 26 Chromium comparison suites. The standalone VM matched 256
JavaScript results from Node. The animation run passed 122 of 124 files
and the additional DOM event test. The Wasm run passed 368 of 450 files,
including 309 of 311 upstream passes. Both large SIMD minimum and maximum
suites hit the test harness deadline.

The CSSOM and cascade selection passed 204 of 227 files, covering all
183 upstream passes and 21 more. The other 23 fail on both engines.
The declaration API keeps `all` in one slot and expands it for conflicting
overrides during serialization. That change let a check that previously
timed out after 90 seconds finish all 11 assertions. Separate tests
cover logical scroll margins in vertical and right-to-left layouts.
Both the absolute and fixed inset suites passed 324 of 324 checks,
up from 108 of 324 each. Automatic offsets now use the placed margin
edges before transforms. Vertical block stacking is limited to containers
with definite height and explicitly sized block children. Inline text,
floats and intrinsic sizing still use the existing layout path.

For `531c607`, the Linux executables and packed assets occupy 9.55 MiB
versus 280.23 MiB for Chromium headless shell. Including distinct
system libraries reported by `ldd`, the totals become 78.66 MiB and
298.49 MiB. The ratios are 29.3× and 3.8× respectively.
Kitesurf's container includes an operating system, so its byte count
does not give a comparable ratio.

### Image replacement, CSS and animation at `715000b`

The [image benchmark](docs/image-lifetime.json) changes a 2 × 2 corner
before each PNG export and checks the newest image on screen after each
batch. Both earlier Goose builds used the same host executable. The last row
repeats the check with the rebuilt release host. No explicit collection
was requested in these runs.

| Browser | After 4 images | After 480 images | PSS growth |
| --- | ---: | ---: | ---: |
| Goose `5165198` | 39.5 MiB | 115.6 MiB | 76.1 MiB |
| Goose `65b7a4a` | 39.6 MiB | 69.1 MiB | 29.5 MiB |
| Chromium 159 | 171.1 MiB | 215.4 MiB | 44.3 MiB |
| Goose `715000b` | 40.3 MiB | 69.8 MiB | 29.5 MiB |

A [separate run](docs/benchmarks.md#resource-lifetimes) sampled the heap
after explicit collections. At 1,040 images, the CSS store went from
1,040 slots to 21 for the same 20 active images. Text storage fell from
20.1 to 9.7 MiB. The page now shares embedded strings, recycles completed
image slots and avoids allocating intermediate PNG strings during
canvas export and image decoding. Process memory still increased from
40.2 to 77.6 MiB over the longer run.

[Seven rotated runs](docs/current-measurements.json) used the same local
fixtures on each browser. Times are medians in milliseconds.

| Workload | Goose `5165198` | Goose `715000b` | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Build, update and capture 500 rows | 23.22 | 23.31 | 55.97 | 235.00 |
| Seek and capture 48 boxes | 10.93 | 10.76 | 33.69 | 11.14 |
| Vary box sizes and corners | 13.67 | 12.14 | 33.62 | 13.47 |
| Add text to each moving box | 21.77 | 21.46 | 50.13 | 17.54 |

The two Goose builds were close on the 500-row and text-card workloads.
In a separate renderer profile of moving cards, painting took about 16 ms
and encoding took 7 ms. Skipping uniform spans barely changed end-to-end
capture time. Unrolling interpolation increased CPU time. Neither experiment
shipped. All 66 [frame comparisons](test/retained.mjs) matched the earlier
build with its own assets and a fresh repaint of the current build.

The [CSSOM and cascade selection](test/wpt-suite.mjs) passed 211 of 227
files, including all 183 upstream passes. The previous checkpoint passed
204. Fixes cover disabled links, import media lists, invalid layer names,
adopted stylesheets and resource timing. The animation selection passed
122 of 124 files. The [Playwright selection](test/playwright-suite.mjs)
passed 195 of 195. Both hosts passed 87 feature cases, all 26 layout
comparison suites passed and the VM matched 258 JavaScript results in Node.

### Capture, memory and CSS at `671b9e9`

The [paired measurements](docs/capture-and-memory.json) alternate the
previous release (`66ad139`) with the new compact host, engine and assets
on the same Linux machine. Each row gives the median of 16 runs. The
500-row task includes load, updates and a screenshot. Animation time is
per seek and capture, measured on the last 12 of 14 frames. CPU time is
for the whole iteration, including setup and all 14 frames.

| Workload | Earlier ms | Current ms | Earlier CPU ms | Current CPU ms |
| --- | ---: | ---: | ---: | ---: |
| 500 rows | 23.76 | 24.45 | 20.67 | 20.28 |
| 48 moving boxes | 11.15 | 10.62 | 178.00 | 161.13 |
| Mixed sizes and corners | 11.95 | 11.52 | 191.61 | 183.36 |
| Moving text cards | 21.84 | 21.55 | 327.36 | 311.08 |

The PNG writer compares eight bytes per match step, emits the length
and distance together and batches checksum arithmetic. Four saved frames
took 21–30% less CPU time to encode. All 66 frame comparisons matched.
Complete animation iterations used 4–9% less CPU. Wall time varied with
load, particularly for text. The 500-row result got slower. With the
lanes swapped for 50 runs, the old build took 24.61 ms and the new one
24.90 ms. This is a local build comparison. The [three-browser
measurements](docs/current-measurements.json) above use the earlier
`715000b` build.

The [string test](test-engine-gc.py) splits and matches 32,000 rows.
Reusing short substrings kept page RSS at 30,108 KiB across four samples.
Before the change it grew from 34,880 to 45,120 KiB. On a longer image
replacement run, the same change reduced logical heap after collection
from 29.06 to 26.40 MB and browser PSS from 77.4 to 75.5 MiB after
1,040 images. PSS was essentially unchanged at 480 images without forced
collection. Each distinct embedded image still needs its own text storage.

The compact build (`KS_COMPACT_HOST=1 bash build.sh --browser`) with
[packed assets](tools/pack-assets.py) occupies 9.29 MiB, or 78.41 MiB
including distinct external libraries reported by `ldd`. Chromium 159
occupies 280.23 and 298.49 MiB respectively on the same machine.

The CSSOM and cascade selection now passes **217 of 227** files, including
all 183 upstream passes. The six additional passes cover caret hit testing,
live keyframe indices, stylesheet base URLs, imports, load events and
template adoption. A separate set of 76 local template testharness files
improved from 21 to 24 passes. Streaming template updates remain a gap.
The animation selection passed 122 of 124 files, the Playwright selection
195 of 195, and both hosts passed 89 feature checks. All 26 layout
comparisons passed and the standalone VM matched 258 Node results.

### Incremental rendering and collection

On a page with 48 text cards, **seeking two moving cards and capturing
the PNG took 15.80 ms**, down from 25.06 ms. The [measurements](docs/incremental-rendering.json)
compare `34639ab` with `47c3bd4`, Chromium 159 and Kitesurf. The runner
rotated the starting browser over eight rounds. Times are medians in ms.
The 500-row task includes load, updates and capture. Animation rows
measure a seek and one 1280 × 800 PNG, excluding the first two frames.

| Workload | Previous Goose | Goose | Chromium | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| 500 rows | 44.99 | 59.30 | 137.82 | 594.76 |
| 2 of 48 cards moving | 25.06 | 15.80 | 86.73 | 27.15 |
| 48 moving text cards | 24.24 | 24.59 | 55.64 | 24.40 |
| 48 boxes with mixed corners | 13.78 | 14.55 | 48.65 | 16.34 |
| 48 identical boxes | 11.32 | 13.45 | 46.59 | 15.02 |

The painter saves the pixels underneath a stationary transformed layer
and the result of drawing it. Before reusing those pixels it checks the
transform, opacity, viewport and every row of the background. Repeated
background rows take one row of storage. The cache uses up to 2 MiB
per renderer. On the two-card workload, process tree PSS went from
96.4 to 98.2 MiB and CPU time per 14-frame iteration fell from 375 to
253 ms. The [90 frame checks](test/retained.mjs) matched fresh paints
and the previous renderer through changes to content, clips and overlap.

When the entire scene moves, the painter still projects every layer.
Opaque glyphs now blend with integer coverage and the painter samples
interior pixels without checking all four edges. A separate 24-frame
test recoloring 32 lines of 20 px Arial dropped from 17.50 to 13.87 ms
of renderer CPU per frame with identical PNGs. Moving text cards saw
little change. Other work on the machine varied during the comparison.
Three paired runs, including one with the two builds swapped, also
showed faster captures for the two moving cards. In the last run,
capture fell from 16.24 to 7.53 ms. The 500-row task took 19.79 and
20.29 ms over 50 iterations, with CPU time nearly unchanged at 17.97
and 17.95 ms. Mixed corners were slower in every run, by 0.47 ms in
the last one. The two-card speedup does not generalize to all scenes.

In the [image replacement test](docs/benchmarks.md#resource-lifetimes),
browser PSS after 480 images fell from 69.9 to 66.3 MiB without forced
collection. In a separate 1,040-image run, PSS before the last collection
fell from 75.9 to 74.1 MiB. After collection, decoded pixels fell from
5,376,000 to 2,304,000 bytes. Nine of 21 image slots remained active,
including the canvas. One cached inline style remained. The collector
reuses image slots, moves pixels in allocation order and compacts CSS
declarations referenced by rules and current attributes. The page still
retained 10.1 MB of text. Unique URLs remain a source of growth.

The CSSOM and cascade selection improved from 217 to **220 of 227**
files, including all 183 upstream passes. The three new passes cover
relative URLs after a base change, evaluating a stylesheet change in
the right window and property descriptors on adopted stylesheets.
The [results](docs/incremental-rendering.json) list the seven remaining
files. Animation passed 122 of 124 files. The Playwright selection passed
195 of 195. Both hosts passed 90 feature tests, 26 layout suites passed
and the script engine matched 261 Node results.

The compact native build with packed assets occupies 9.31 MiB, up from
9.29 MiB. With distinct linked libraries on this machine it occupies
78.43 MiB. Chromium occupies 280.23 MiB and 298.49 MiB respectively.

### Replacing images without reloading

After 1,040 background image changes, **browser memory fell from 74.4 to
63.2 MiB**. Each batch changed four PNGs, read layout after each change
and checked the center and corner pixels in a screenshot. The table shows
browser process tree PSS in MiB with normal collection. Each column is a
single run. The [samples and timings](docs/image-url-collection.json)
compare `413aee9` with `db24bc3` on Linux x64.

| Images replaced | Previous Goose | Goose | Chromium 159 |
| ---: | ---: | ---: | ---: |
| 80 | 60.5 | 60.7 | 182.6 |
| 480 | 68.5 | 61.9 | 218.6 |
| 1,040 | 74.4 | 63.2 | 264.8 |

Kitesurf returned a white center pixel where the test expected blue.
Its memory samples are excluded. [Reproduction steps](docs/benchmarks.md#resource-lifetimes)
include a separate run that forces collection after sampling PSS.
In that run, retained text fell from 10,107,160 to 972,736 bytes at
1,040 images. The logical heap fell from 26.4 to 15.4 MB.

The CSS image cache used to keep every URL permanently. It now checks
the full URL and document on a hash match and releases unused long URLs.
The collector tracks live CSS declarations, animation snapshots and
JavaScript references. A [regression test](test/playwright-features.mjs)
keeps the first URL, a substring and a map entry through 320 replacements
and uses the old image again.

The change saves memory on this workload. The 500-row page used about
1 MiB more in both launch orders. Median time over 50 iterations went
from 24.57 to 25.60 ms in one order and from 22.94 to 22.73 ms in the
other. Mixed corners took 0.05 to 0.12 ms longer per frame. A separate
experiment reusing blended rows and two mask regions took 15.11 ms
instead of 14.90 ms on mixed corners and 13.47 ms instead of 13.17 ms
on identical boxes. We dropped it. Machine load varied between runs.

The compact native build with packed assets uses 9.32 MiB, or 78.44 MiB
including linked libraries. The previous build used 9.31 and 78.43 MiB.

### CSS layer order

Changing layer order now updates list markers and the choice between
loaded fonts. The engine resolves counter styles after activating sheets
and matches font rules to their owning stylesheet and source positions.
The new font test inserts and removes a layer and measures rendered text
at each step. Constructed stylesheets without a DOM owner still lack the
new font ordering.

The CSSOM and cascade selection rose from 220 to **222 of 227 files**.
The separate font and list selections held at 118 of 127 and 164 of 195.
All 434 upstream passes across these selections still pass. Animation
held at 122 of 124 files. The [results](docs/image-url-collection.json)
include the remaining failures. Both hosts passed 92 local feature tests.
The 195 selected Playwright tests, 26 layout suites, 90 retained frame
comparisons and 261 standalone JavaScript comparisons passed.

### Resizing a list

The [resize benchmark](docs/benchmarks.md#benchmark-a-local-page)
alternates a 500-row list between 744 and 720 CSS pixels 20 times.
It checks the last row’s width and the list’s height at every step,
then captures a 1280 × 800 PNG. All engines used full layout. The
table gives medians of 18 runs with rotating browser order. Each
column has its own median. Times are in milliseconds and PSS covers
the browser process tree after capture.

| Browser | Load | 20 resizes | PNG | Total | PSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Goose Surf `6fef331` | 9.92 | 59.54 | 8.86 | 78.69 | 49.0 |
| Goose Surf `a6af835` | 10.19 | 1.99 | 8.91 | 20.89 | 46.6 |
| Chromium 159 | 13.59 | 30.53 | 30.10 | 74.58 | 215.3 |
| Kitesurf | 138.76 | 69.22 | 24.20 | 234.18 | 589.7 |

A change to the container previously recomputed styles across all
1,500 descendants. The engine can keep those styles when an inline
change affects only box dimensions and descendants cannot observe it.
For left-aligned text on a single line, it records how much room the
line needs and reuses the result while the contents still fit.
[Thirty frames](test/retained.mjs) matched fresh layout in pixels and
element geometry across wrapping, alignment and inheritance changes.

The [samples](docs/resize.json) also include 62 alternating runs of
the two Goose builds, with other tests running on the same machine.
Median time for the 20 resizes fell from 62.92 to 1.94 ms. For the
ordinary first-row edits, total time changed from 28.72 to 28.19 ms
with static HTML and from 25.27 to 25.57 ms for a scripted page.

### Long sessions

One tab changed four background images per batch, read layout after each
change and checked the center and corner of each screenshot. The table
shows process tree PSS in MiB with normal collection, once per build.

| Build | 80 images | 1,040 | 2,080 | 4,160 |
| --- | ---: | ---: | ---: | ---: |
| Goose Surf `e79bdb8` | 59.46 | 62.00 | 66.28 | 73.36 |
| Goose Surf `a812f4e` | 59.24 | 59.83 | 59.82 | 59.84 |
| Chrome for Testing 159 | 185.91 | 268.85 | 354.20 | 512.58 |

Between images 80 and 4,160, memory grew by 0.61 MiB, down from
13.90 MiB. In a separate run with explicit collection, growth of the
page’s live heap estimate fell from 3,513,048 to 108,344 bytes. The VM
now releases completed generators and async calls. It keeps short strings
as long as JavaScript or a traced native owner can read them. Repeated
protocol scripts share storage after a full text comparison. After those
changes most remaining growth was in the native host, which now collects
short messages and parsed values too.

After 500 data URL navigations the browser used 36.1 MiB, down from
38.0 MiB. A separate test loads and removes six same-origin iframes
per batch. The table shows whole-browser PSS in MiB with normal collection.

| Build | 36 frames | 120 | 300 | 600 |
| --- | ---: | ---: | ---: | ---: |
| Goose Surf `a812f4e` | 85.35 | 104.38 | 118.95 | 138.30 |
| Goose Surf `e3a15f9` | 83.81 | 84.50 | 85.37 | 86.25 |
| Goose Surf `decb833` | 82.77 | 83.27 | 85.28 | 85.50 |
| Chrome for Testing 159 | 193.51 | 244.09 | 272.96 | 274.25 |

Page realms now share native method handles and precompiled constructor
code. Each document keeps its own JavaScript objects and prototypes.
The collector releases unused promise callbacks and reuses slots for
documents once all live references are gone. Repeated startup scripts
can also share bytecode. In separate runs with explicit collection,
estimated live heap growth between removals 36 and 360 fell from
21,407,984 to 472,864 and then to 30,960 bytes, a **99.9% reduction**.
The [samples](docs/long-session.json) cover one run per configuration.
See the [image](docs/benchmarks.md#resource-lifetimes) and
[iframe](docs/benchmarks.md#removing-same-origin-frames) benchmarks.

### Different documents in one tab

The browser now copies a prepared set of JavaScript interfaces into each
new frame and collects retired globals in batches. Frames can still change
their own prototypes and retain objects from removed documents.
Loading and removing 600 frames took **1.50 s**, down from 7.13 s before
interface reuse. Chromium took 1.08 s. The browser used 51.36 MiB at the
end and 51.65 MiB after 2,400 removals in a longer run.

A second workload assigns each frame its own HTML, stylesheet, function
and text. It checks the computed width and DOM text before removal.
The [samples](docs/frame-lifetime.json) cover one run per configuration,
including loopback HTTP time. PSS covers the browser process tree.

| Browser | 36 frames | 600 | 2,400 | Time for 2,400 |
| --- | ---: | ---: | ---: | ---: |
| Goose Surf `2ff5da8` | 51.57 MiB | 54.37 MiB | 64.87 MiB | 6.21 s |
| Goose Surf `543b1bd` | 51.49 MiB | 52.54 MiB | 56.69 MiB | 6.42 s |
| Chromium 159 | 199.99 MiB | 293.51 MiB | 328.11 MiB | 5.01 s |

With collection forced after each batch, the estimated live heap grew
by 3,211 bytes per removal between frames 36 and 2,400. Releasing script
and document text with its last reader reduced that to 385 bytes.
Rebuilding the stylesheet cache when its budget fills cut it to 298.

The [longer runs](docs/frame-lifetime.json) distinguish two sources of
growth. Releasing unused script and selector names cut page heap growth
between removals 36 and 9,600 from 2,712,590 bytes to 85,272 bytes.
With temporary numbers in template strings also reclaimed, the result
was 85,864 bytes, about 9 bytes per removal across this interval. Cache
eviction makes the measured difference sensitive to the endpoints.

The change to template strings mainly helped the native host. With normal
collection, host PSS grew by 4,859 KiB between removals 2,400 and 38,400
at `3319cbb` and by 70 KiB at `7ba7512`. Total browser PSS at the end
was 60.19 MiB and 55.33 MiB respectively. These are single Linux runs.

### Keeping eight frames live

With four frames kept in place and four navigating on every batch,
Goose Surf completed 2,400 replacements in **4.21 s** of timed page work
and Chromium took **5.33 s**. All eight frames had to keep the correct
text, layout and event state. The benchmark also checked pixels every
50 batches and at the end.

| Four trials per browser | Timed steps | Browser CPU | Median PSS | Peak sampled PSS |
| --- | ---: | ---: | ---: | ---: |
| Goose Surf `3105505` | 4.21 s | 4.86 s | 32.03 MiB | 32.67 MiB |
| Chromium 159 | 5.33 s | 15.34 s | 319.17 MiB | 399.70 MiB |

These are medians of [four trials](docs/engine-comparisons.json) per
browser. Timed steps include initial creation and exclude screenshot
checks and memory sampling. CPU includes the checks. The host's
one-minute load average ranged from 4.24 to 4.63 at the trial boundaries.
The [live frame benchmark](tools/bench-browser.mjs) uses a local HTTP server.
Run it with `BATCHES=600 CPU_TIME=1` and the `live` workload.

#### Earlier allocation measurements

Each new frame now creates built-in objects and closure environments when
its scripts first use them. Across 2,400 replacements the median browser
memory sample fell **43%** and browser CPU time fell **33%**. Each frame
keeps its own JavaScript identity, property order and event handlers.

| Browser | Median PSS | Peak PSS | Browser CPU time |
| --- | ---: | ---: | ---: |
| Goose Surf `db676c9` | 49.40 MiB | 55.97 MiB | 20.65 s |
| Goose Surf `604183a` | 28.13 MiB | 28.49 MiB | 13.84 s |
| Chromium 159 | 262.19 MiB | 300.84 MiB | 26.08 s |

These are medians of [three runs per build](docs/deferred-frames.json)
with normal collection and rotating order. CPU time covers browser threads
still running at the final sample. Machine load varied too much for a
reliable elapsed-time comparison. To repeat the run, use
`KS_HOST=out/ks-serve BATCHES=600 CPU_TIME=1 node tools/bench-browser.mjs goose live`.
In a separate run at `5521a75`, all 49 forced collections through 9,600
replacements left nine live documents. Estimated live heap grew by 57,051
bytes from replacement 1,200 to 9,600. Peak sampled PSS was 28.86 MiB.

#### Earlier measurements

The [live frame benchmark](docs/live-frames.json) keeps four documents
open while four others navigate to new loopback URLs. Each batch checks
all eight event counters and widths. Every 200 replacements it checks
the edge pixels of all eight bars. At `2733d03` the browser still held
129 JavaScript realms after 120 replacements and a forced collection.
At `1d52bd0` only the parent and eight live documents remained at all
49 checks through 9,600 replacements. Estimated live heap grew by 96,742
bytes from replacement 1,200 to 9,600.

These are medians of three runs in rotating order with normal collection.
Times include the HTTP loads, layout and event checks. Memory is process
tree PSS sampled after each batch.

| Browser | 600 replacements | 1,200 | 2,400 | Peak sample | Time for 2,400 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Goose Surf `f429f6d` | 95.07 MiB | 95.14 MiB | 94.69 MiB | 95.31 MiB | 8.90 s |
| Goose Surf `1d52bd0` | 54.67 MiB | 56.11 MiB | 57.67 MiB | 58.90 MiB | 9.44 s |
| Chromium 159 | 305.07 MiB | 335.56 MiB | 560.16 MiB | 619.12 MiB | 5.60 s |

Packing script values and sharing property indexes reduced the final
sample by 39%. The same run took 6% longer. In a separate run with normal
collection, Goose used 55.88 MiB after 9,600 replacements. To repeat the
long test, run `KS_HOST=out/ks-serve BATCHES=2400 node tools/bench-browser.mjs goose live`.
Add `HEAP_STATS=1 HEAP_EVERY=50` for the separate collection checks.

### Creating 72 frames in one script

The engine can collect retired documents at a safe point in a running
loop. In [11 paired runs](docs/frame-lifetime.json) the page process
used **76% less peak memory**. The first command took 9.19 ms longer.
The next DOM read finished 17.94 ms sooner measured from the beginning
of the script, including the intervening cleanup.

| Revision | Script | Script and next read | Peak RSS | Final RSS |
| --- | ---: | ---: | ---: | ---: |
| `bce4091` | 63.47 ms | 94.30 ms | 237.67 MiB | 29.09 MiB |
| `510b37a` | 72.66 ms | 76.36 ms | 56.87 MiB | 23.56 MiB |

These medians cover a single engine process on Linux, excluding the host.
The [collector check](test-engine-gc.py) verifies the document count,
the emptied page and a 96 MiB peak limit. The current safe points apply
to top-level script loops with many retired frames. Other allocations can
still grow until the next collection.

### Partial frame capture

Moving two of 48 cards took **5.50 ms per PNG**, including the seek.
Chromium took 9.25 times as long and Kitesurf took 3.88 times as long
on that workload. The advantage was smaller with all 48 cards moving.
The table shows median times in milliseconds across 12 runs per browser.

| Scene | Goose `a44d5dd` | Goose `fdfc6df` | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Two neighbouring cards | 9.99 | 5.50 | 50.89 | 21.38 |
| Two cards in opposite corners | 10.53 | 6.16 | 50.77 | 21.04 |
| All 48 text cards | 29.44 | 24.39 | 73.57 | 30.86 |
| Solid boxes with mixed corners | 20.63 | 18.92 | 61.24 | 22.35 |
| Identical solid boxes | 17.56 | 17.54 | 58.30 | 21.19 |

The [measurements](docs/partial-rendering.json) include every run,
CPU times and process-tree PSS. Each round rotated which browser ran
first. Other work on the machine varied, so compare builds within a
row. See [the benchmark instructions](docs/benchmarks.md) to reproduce
the five scenes. These are capture timings for paused animations.

The engine tracks the old and new bounds of moving layers. One large
rectangle was expensive when opposite corners changed. It now merges
overlapping rectangles, replays intersecting layers in order and reuses
compressed PNG bands that did not change. The cache keeps at most
512 KiB of compressed data in addition to the current RGB frame. More
than 16 regions, damage covering at least three quarters of the frame,
or an unsupported effect triggers a full repaint. For moving text,
the painter also skips transparent margins and blends uniform stretches
of the source image without sampling four texels for each output pixel.
[Renderer controls](CDP.md#renderer-controls) expose the counters and
can force a full repaint.

### Shaped corners

The [corner comparison](test-engine-corners.mjs) renders 60 examples of
borders and shadows, including notches, scoops, bevels and intermediate
curves. It uses a 960 × 1450 image and counts pixels where at least one
color channel differs from Chromium 159 by more than 100 levels. The
count fell from **156,629 to 526**. The images still differ at edges.
The renderer now projects each endpoint along the corner normal, clips
overlapping contours and extends shallow concave shadows to the edge.

In the 146-file CSS borders and corner-shape selection, 10 additional
files passed and every previous pass held. Goose Surf passed 114 of the
116 files marked passing upstream. The misses were the computed value
of `border-shape` and a dynamic backdrop-filter case.

### Large arrays and the console

The CDP inspector now stops enumerating array elements after enough
entries to display a preview and set its overflow flag. It sends the
original typed arguments without also building a line of terminal text
in the page. A large array of holes or one repeated value can share
one stored entry. A write copies just the 256 entries in its block.
When the blocks and their directory would occupy more than an eighth
of a dense array, the VM switches to contiguous storage. Some operations
including expanding a modified array also need a dense copy.

On Linux, logging `new Array(10000000).fill("x")` in a fresh page
process reached **51.95 MiB peak RSS**, down from 505.56 MiB with only
the preview limit in place. These are individual process peaks including
startup, separate from the browser-tree PSS measurements. The two
`/console/console-log-large-array` web-platform tests also log a
ten-million-element typed array. Both passed on the page and in the
worker. The [array fixtures](fixtures/js/large-arrays.js) check holes,
values, argument lists and mutation against Node. The
[preview test](test/playwright-features.mjs) checks collection around
writes and deletes with both browser hosts and Chromium.

The [scattered updates benchmark](docs/benchmarks.md#scattered-array-updates)
includes 1,024 writes across ten million entries, then checks each write
and both neighbors. Medians of [12 runs](docs/array.json) on Linux follow.
The timer covers one Playwright evaluation in a fresh page. The memory
sample covers all browser processes with the array still live.

| Browser | Evaluation | Browser PSS |
| --- | ---: | ---: |
| Goose Surf with uniform storage only, `377db8a` | 20.49 ms | 264.8 MiB |
| Goose Surf with 256-entry blocks, `9ef98ed` | 4.16 ms | 42.8 MiB |
| Chromium 159 | 10.01 ms | 197.5 MiB |
| Kitesurf | 116.26 ms | 479.5 MiB |

### Searching a changing list

The [collection benchmark](docs/benchmarks.md#searching-a-changing-list)
checks 4,000 searches and 20 moves in a 500-element list. The page test
builds 500 rows in JavaScript, edits the first row 20 times and takes a
PNG. Times are medians of [12 runs](docs/collections.json). PSS covers
the browser process tree after the PNG.

| Browser | List searches | Page to PNG | Page PSS |
| --- | ---: | ---: | ---: |
| Goose Surf `9701e98` | 1,260.39 ms | 18.01 ms | 45.56 MiB |
| Goose Surf `ee039b6` | 5.86 ms | 17.77 ms | 45.66 MiB |
| Chromium 159 | 27.32 ms | 46.70 ms | 186.43 MiB |
| Kitesurf | 55.41 ms | 185.47 ms | 568.49 MiB |

The VM can skip consecutive unequal entries in a strict identity
search. It returns to JavaScript for holes, matches and overrides.
Live lists reuse the same elements until a DOM change invalidates them.
The [regression cases](test/playwright-features.mjs) cover changed
prototypes, getters, moves and removals. This improves repeated lookups.
The page test spends most of its time building the DOM and capturing pixels.

The pinned custom-element set also rose from 20 to 40 passing files
out of 40. Constructors run before the parser inserts attributes or
children. Reactions follow elements between documents and shadow trees.
The broader 634-file selection found a missing slot notification and
two timeouts in list searches. All three passed on focused reruns
after the corresponding fixes.

### Capturing changes to a canvas

A page with a bar chart changes one 64 × 30 px bar before each 1280 × 800
PNG. The renderer records where each image was drawn and which rows of
the source bitmap changed. It redraws the affected PNG bands, including
the background behind transparent pixels. A resize or a reused bitmap
slot gets a fresh identity. Scaled images include adjacent samples at the
edges. If any element needs an unsupported effect, the ordinary painter
handles the whole scene.

The [12-run comparison](docs/capture-bands.json) used `ad4bd89`,
Chromium 159.0.8154.6 and the pinned Kitesurf container. All entries
are medians. CPU time for the canvas includes setup and all 14 frames.
The other rows use one page per run. PSS covers the browser process tree.

| Workload | Earlier Goose | Goose Surf | Chromium | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Move a bar and receive the PNG, ms | 11.25 | 2.10 | 33.20 | 8.34 |
| Canvas CPU per run, ms | 160.46 | 41.81 | 220.37 | 342.87 |
| Canvas PSS, MiB | 35.51 | 32.51 | 186.40 | 746.73 |
| Build 500 rows in JavaScript, edit and capture, ms | 17.63 | 16.54 | 46.19 | 188.43 |
| Same page built from HTML, ms | 16.94 | 16.52 | 44.47 | 146.07 |
| JavaScript page PSS, MiB | 44.82 | 31.43 | 187.36 | 581.49 |
| Search a changing list 4,000 times, ms | 5.76 | 5.56 | 26.71 | 54.86 |

The canvas baseline is `9162350`, after the sizing fix. The other rows
compare with `ee039b6`. The page shares more startup data with the host,
uses 16-byte JavaScript values and can draw text and rectangles directly
into the PNG encoder. The [frame checks](test/retained.mjs) matched full
redraws on all 336 captures, including 72 canvas updates at three device
scales. All 937 selected image, text and canvas WPT files kept their
previous result, including 689 of 691 upstream passes.

## Vertical writing

Documents and embedded sections can use `vertical-lr`, `vertical-rl`,
`sideways-lr` and `sideways-rl`. Block, inline, table, flex, grid and
column layout run on the writing axes. The engine converts boxes and
text fragments to screen coordinates before positioning, scrolling and
hit testing. Upright glyphs use vertical advances and alternates when
the font provides them. The [orientation table](src/ks_vertical.goose)
comes from Unicode 17.0 via a [build-time helper](tools/vertical-orientation.c).

In a separate comparison of 188 CSS test and reference pairs at 800 × 600,
77 pairs initially produced identical pixels. With sideways text, upright
glyphs and static positioning fixes, 123 pairs matched. Chromium matched
132 pairs in the same selection. Of those 132, Goose improved from 42
matches to 97 and kept every earlier match. The
[`verticalFlow` check](test/playwright-features.mjs) exercises character
ranges, the `ch` unit, table cells, floats and top-layer positioning.

In a selection of 1,734 files covering vertical writing, grid, positioning,
selection and overflow, passes rose from 1,384 to 1,407. All earlier
passes held. Of the 1,287 files recorded as passing upstream, 1,272 passed
here. The [grid](test-engine-grid.mjs) and [scrolling](test-engine-overflow-scroll.mjs)
checks compare with Chromium directly. Font metrics, vertical decorations
and nested changes of writing direction still differ. A grid with
orthogonal child tracks can still use physical sizing.

## Scene capture and streaming

On either host, `Kitesurf.recordScene` with `inlineResources: true`
returns a KSC0 scene and its image batch. Use `sinceSeq` to skip a
repeat, or also set `allowPartial: true` and `baseSeq` to receive
changed rows. An intervening capture or a new document forces a full
image when the earlier bands are no longer available.

With `Kitesurf.startSceneStream`, the browser sends a resource batch
before each frame and waits for `Kitesurf.sceneFrameAck`. A client that
lost its image can set `painted: false` to request a complete frame.
[The integration check](test/scene-stream.mjs) covers missing images,
stale acknowledgments, loss of a base frame, navigation and detach.

Clients can get the [Goose player](src/scene_host.goose) through
`Kitesurf.getSceneHostManifest` and `Kitesurf.readSceneHost`.
The build compiles it directly to WebAssembly. The 67,349-byte module
has no runtime imports. It decodes the image batches Goose emits, keeps
one image and one retained frame, and returns PNG, premultiplied RGBA or
a terminal preview using colored half blocks. The test fetches the player
in chunks, checks its SHA-256, applies patches and compares pixels with
a fresh screenshot. The player accepts up to 4,194,304 pixels and 16 MiB
per input. It implements the recorder's image subset of ABI 4.

Moving a 48 × 26 box on an 800 × 520 page reduced the image batch from
14,628 to 2,885 bytes before base64 encoding. Kitesurf's ABI 4 player
decoded the patch and the replacement full scene to the same RGB pixels as
a fresh screenshot. The wire version is 18. The recorder sends the
composited pixels in a single image fill. See [vertical scroll strips](docs/scene-strips.md)
for the opt-in stream extension and recovery checks. Vector paths,
separate glyph runs and terminal-specific layout remain unsupported.

When a label changes length, the painter now compares the unchanged
glyphs at both ends of the paint list. The [nine-run comparison](docs/scene-capture.json)
edited 60 labels on a 500-row page at 1280 × 720. The time includes
the script edits and scene replies. The bytes include both base64
fields, including the first full scene. The players reconstructed all
60 frames with the same pixels as forced full captures.

| Browser | 60 edits and captures | Median capture after the first | Partial replies | Encoded bytes |
| --- | ---: | ---: | ---: | ---: |
| Goose `aed6006` | 344.13 ms | 6.87 ms | 26 | 4,256,252 |
| Goose `cab149b` | 160.94 ms | 2.06 ms | 59 | 625,992 |
| Kitesurf | 130.06 ms | 1.25 ms | 0 | 724,272 |

Kitesurf recorded drawing commands and resource references. Goose sent
compressed pixels. These times exclude client replay and later resource
requests. See the [benchmark instructions](docs/benchmarks.md).

### Editing text in a list

Replacing a label used to rebuild all 500 rows. Goose now reshapes the
affected line and updates widths up to the root. The DOM still reports
the removed and inserted text nodes. Changes to `:empty`, inherited
direction and sibling selectors can trigger a wider style update.
The [12-run comparison](docs/edited-rows.json) used the same scene
workload and two ordinary Playwright tasks. Times are medians in ms.

| Task | Goose `cab149b` | Goose `e1ad18b` | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Edit 60 labels and record each scene | 166.01 | 106.59 | n/a | 131.17 |
| Median scene capture after the first | 2.10 | 1.21 | n/a | 1.24 |
| Create 500 rows, change classes 20 times and capture | 17.84 | 17.48 | 46.74 | 203.85 |
| Load 500 rows, resize 20 times and capture | 17.08 | 16.84 | 62.44 | 187.65 |

Both players reconstructed all 60 frames pixel for pixel. The two
Goose builds sent the same 625,992 bytes. Chromium lacks the scene
command. All 813 selected web-platform files kept their previous
results, including 658 of the 659 files Kitesurf passed.

### Animated layers and live charts

Changing the saturation of a label used to reserve an extra 150 pixels on
every side of the layer. The painter now expands bounds only for filters
that can spread pixels. An animated card can also keep its local pixels
when a label inside it has its own rotation, opacity or colour filter.
Drawing into a canvas invalidates its card even if the CSS is unchanged.

The [nine-run comparison](docs/animated-layers.json) timed a seek and
PNG capture at 1280 × 800. Each run used 48 cards or boxes. Times are
medians in ms per frame after two warmup frames.

| What changed | Goose `e1ad18b` | Goose `eb99f81` | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Two cards move and a third redraws its chart | 288.63 | 4.97 | 50.06 | 20.36 |
| All solid boxes move | 7.61 | 6.66 | 33.41 | 8.93 |
| All boxes with mixed corners move | 8.02 | 7.17 | 33.42 | 9.13 |
| All text cards move | 12.57 | 12.07 | 34.10 | 14.64 |
| Two text cards move | 3.35 | 3.46 | 34.42 | 14.70 |

The chart workload used 93.62 MiB of browser PSS, compared with
194.52 MiB for Chromium and 538.25 MiB for Kitesurf. The simpler
two-card test took 0.11 ms longer than before. All 1,618 selected
web-platform files retained their results. At 125% scale, applying
`saturate(1)` to the nested labels used to change 3,756 pixels.
Both Chromium and the new build left every pixel unchanged.

### Memory while animating

Adding each card used to recalculate styles for every older card because
the browser’s default stylesheet uses `:first-of-type`. Appending
at the end now preserves earlier positions when selectors count from
the start. A full style pass saves only the values still needed to start
transitions. The painter can also blend a solid row once if nothing
overlaps it from behind.

The [nine-run comparison](docs/animation-memory.json) used the same
14-frame workloads and rotated the four browsers. These are medians
of browser process tree PSS after capture, in MiB.

| Workload | Goose `eb99f81` | Goose `a5c76d7` | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Two cards move and a third redraws its chart | 93.61 | 47.50 | 197.40 | 605.07 |
| All solid boxes move | 53.22 | 40.38 | 185.24 | 527.96 |
| All boxes with mixed corners move | 56.52 | 43.72 | 187.63 | 521.81 |
| All text cards move | 76.90 | 50.19 | 189.00 | 548.84 |
| Two text cards move | 72.71 | 40.79 | 188.89 | 547.18 |

The chart case used 49% less memory. Its median seek and capture time
went from 4.97 to 5.07 ms. The solid boxes improved from 6.51 to 6.20 ms,
and all moving text cards from 11.85 to 11.55 ms. In a separate check
against Chromium, replacing a stylesheet and immediately calling
`getAnimations()` exposed a missed transition. Both hosts now find
the transition and agree on the midpoint after 100 width changes.

### Compact script storage

The VM now uses two bytes per instruction word. Large and signed operands
go into a separate table so jumps keep their original addresses. A small,
optional allocation hint groups objects that survive startup together.
The collector checks which objects are still in use before returning
unused space to the system. For large arrays filled with a single value,
an isolated write needs just one slot. A second change within the same
256 entries creates a copy of that region.

The [12-run comparison](docs/compact-vm.json) rotated all four builds
with a fresh page per run. Each cell gives median elapsed time in ms
and median browser process tree PSS in MiB.

| Workload | Goose `a5c76d7` | Goose `8e6d79c` | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Build, change and capture 500 rows | 16.66 / 31.38 | 16.50 / 28.08 | 44.93 / 186.43 | 191.84 / 587.25 |
| Load, resize and capture 500 rows | 17.60 / 32.69 | 16.81 / 29.24 | 62.93 / 218.10 | 190.73 / 578.98 |
| Change and check 1,024 entries out of ten million | 3.24 / 29.99 | 2.51 / 22.04 | 7.99 / 201.46 | 97.36 / 602.40 |
| Search a changing DOM collection 4,000 times | 5.44 / 25.17 | 4.15 / 22.24 | 26.19 / 170.73 | 55.77 / 554.71 |
| Seek and capture two moving text cards | 3.29 / 40.60 | 3.40 / 36.59 | 33.76 / 186.41 | 14.14 / 506.95 |
| Seek and capture cards with a changing chart | 4.99 / 47.38 | 5.13 / 43.26 | 50.27 / 200.15 | 19.83 / 549.52 |

All ten workloads used less memory. The five animation cases took
0.11 to 0.34 ms longer per frame in this run. Capturing 60 edited
scenes took 108.89 ms, up from 106.96 ms. With packed assets the build
occupies 9.48 MiB, or 78.59 MiB including the linked libraries on this
machine. Chromium measured 280.23 and 298.49 MiB respectively.

The [collector checks](test-engine-gc.py) exercise long jumps,
66,000 constants in a script, live closures and sparse writes across
collections. The [animation check](test/playwright-features.mjs)
keeps JavaScript references to earlier frame values while seeking 1,024
times. The current transform stays live and obsolete strings can be freed.

In a separate run with 1,001 screenshots per workload, PSS changed by
at most 4 KiB between frames 501 and 1,001 on each of four pages. The
older build added 456 KiB with all 48 text cards moving. This is one
sample per page and build. The [raw observations](docs/compact-vm.json)
include both PSS and the VM's text allocation count in bytes.

### Launch through the first PNG

For a job that runs just once, startup can take longer than the page
itself. The native engine now starts with the window and compiled
browser scripts it recorded at build time. An edited script still goes
through the compiler. The [startup check](test/prelude.py) compares a
packed build with a development tree and a locally edited script.

| Median of 21 fresh processes | Start and open page | Total through first PNG | PSS after capture |
| --- | ---: | ---: | ---: |
| Goose `2e6a177` | 76.39 ms | 87.78 ms | 25.63 MiB |
| Goose `ed8965d` | 26.63 ms | 39.04 ms | 25.89 MiB |
| Chromium 159 | 65.83 ms | 136.86 ms | 255.43 MiB |

Each browser created 500 rows in JavaScript, changed a class and read
layout 20 times, then returned a 1280 × 800 PNG. Each total includes
launch, CDP connection and page creation. The operating system could
keep files cached. Kitesurf already had a running endpoint, so it has
no comparable launch time here. [Samples](docs/first-png.json) and
[commands](docs/benchmarks.md#starting-a-fresh-browser) include both
Goose revisions.

The native controller now [loads its compiled scripts](docs/native.md#running-and-packaging)
at launch. In a separate [31-pair run](docs/controller-startup.json)
against `5ab7f3d`, the median from launch to the first PNG fell from
42.58 to 32.05 ms. Startup through opening the page fell from 28.54 to
18.97 ms. The packed runtime shrank by 124,779 bytes. The two builds
used the same optional service modules and the same test page. This
machine was busy, so compare within this run. The warm page changed
little, from 13.30 to 12.86 ms.

### Moving labels and effects

On 48 cards with charts, a change to one label now refreshes only the
layers that contain it. Canvas writes, image replacements and child
animations use one revision counter. A child fading out still changes
its parent's pixels. A gradient mask uses the group's own styles.
A translucent group can also keep a filtered backdrop when all its
source pixels come from inside the group.

| Median seek to PNG | Goose `82728c9` | Goose `ed8965d` | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| 48 moving boxes with mixed corners | 6.87 ms | 5.76 ms | 33.26 ms | 9.41 ms |
| 48 moving text cards | 11.88 ms | 8.57 ms | 33.90 ms | 15.18 ms |
| Two moving text cards | 3.41 ms | 3.30 ms | 48.80 ms | 15.23 ms |
| Two moving cards and one updating chart | 4.99 ms | 4.95 ms | 49.89 ms | 19.92 ms |
| Two moving cards and an independently animated label | 8.30 ms | 4.75 ms | 50.12 ms | 19.55 ms |
| Updating chart and gradient masks on the labels | 27.57 ms | 4.54 ms | 50.36 ms | 21.37 ms |
| Updating chart and backdrop filters on the labels | 24.50 ms | 4.60 ms | 49.99 ms | 24.07 ms |

[Each of 12 runs](docs/animated-effects.json) measured 12 frames after
two warm-ups. A separate check removed each effect or rewound the label
and confirmed that the corresponding pixels changed in all three browsers.
The extra retained images raised median process-tree PSS by 1.56 MiB
with masks and 1.45 MiB with backdrop filters. References to other
resources and backdrops that depend on the scene behind a group still
require a fresh draw.

## Remaining release gates

1. **Isolation and loading.** Keep trusted loopback fixtures only. The native
   host can [restrict origins](test/native-origins.mjs) for requests,
   redirects, workers and WebSockets. Linux page startup requires Landlock
   and seccomp. [Process tests](test/process-budgets.py) cover CPU, elapsed
   time, per-child RSS, [combined child RSS](docs/native.md#processes-and-limits)
   and a simulated lack of Landlock. Usage can exceed the budget between
   samples. The native host now supports an optional whole-browser RSS
   budget, including when idle. The [Linux launcher](tools/limited-browser)
   enforces hard limits in a systemd scope. It passed the engine limits
   and recovery test with a 256 MiB cap, two CPUs, no swap and 64 tasks.
   The [loading policy](docs/loading-policy.md) excludes public browsing.
   An independent isolation review remains open.
2. **Long-running pages.** The [image test](#long-sessions) added
   11 KiB between images 1,040 and 4,160. Removing 600 frames now leaves
   51.36 MiB in use. With [distinct documents](#different-documents-in-one-tab)
   the estimated live heap grew by 84 KiB across 9,564 more removals.
   The native host added 70 KiB of PSS across 36,000 more removals in a
   separate run. [Eight live frames](#keeping-eight-frames-live) kept
   their event and layout state through 9,600 replacements. Creating
   built-ins on demand reduced median PSS to 28.13 MiB. A later
   four-trial comparison completed 2,400 replacements in 4.21 s
   against 5.33 s in Chromium. Longer soaks remain useful.
3. **Rendering and timing.** The [618-frame comparison](test/retained.mjs)
   covers scrolling, clips, shape edges and separate changes in opposite
   corners. [Moving labels and effects](#moving-labels-and-effects)
   can reuse local pixels. Group effects that read outside the group
   and multiply blended layers remain expensive. The [live capture test](#live-capture-during-animation)
   checks delivery under sustained script and layout work. Closing the
   gaps in CPU per image and the longest client waits remains open.
4. **Broader compatibility.** The [CDP inventory](CDP.md) records 197
   handlers or subscriptions with varying levels of support. Every pinned
   Kitesurf extension now has a handler. The page reports heap usage, authored styles,
   console history and network errors. [Debugger clients](CDP.md#pausing-javascript)
   can pause on exceptions and debugger statements and resume the page. Crypto, Intl and browser automation
   remain partial. Keep working pages and client behavior as the
   first release criterion. Track elapsed time, memory and installed
   size against both browsers. Report slower workloads alongside wins
   in the [benchmark results](docs/benchmarks.md#chart-data).

## Original renderer and protocol history

The following checkpoints describe the first GooseW → Wasm → Wtime AOT
renderer and its bounded pipe clients. Statements about their scripting
and transport limits refer to those fixtures. The native browser uses
GooseW → C and a separate VM for each page process.

- **Scroll alignment:** the trusted local engine combines target scroll margins
  with scrollport padding when aligning `scrollIntoView()` and fragment targets.
  Reference tests cover both axes, start/end/center, logical declarations,
  percentages and mixed `calc()`, the root viewport, and the `auto` fallback.
  Focus's existing visibility heuristic is unchanged.
  The nearest container option stops at the first scrollport, even when
  already aligned. Compared nested default, explicit all and nearest
  behavior with Chromium, including a non-scrollable overflow: clip box.
  Elements without a layout box do not move a scrollport; a genuine
  zero-sized box still aligns normally.
  Same-document fragment scrolling checks raw IDs and legacy names before
  percent-decoded values, then recognizes a case-insensitive Top fallback.
  History.go coerces deltas to signed 32-bit integers before local traversal.
  Reference fixtures check string, fractional and wrapped deltas, event
  order and URLs, and that state writes do not fire traversal events.
  Back/Forward restore `:target` styling separately from the stored scroll
  position; pushState and replaceState do not themselves change the target.
  Reference tests cover a cleared fragment, the same hash on different
  history paths, and viewport paint.


### Page execution in the trusted-script fixture

An opt-in fixture mode parses a bounded inline JavaScript syntax subset:
leaf text assignment, string concatenation, and explicit button click
listeners. It now inserts list-item nodes with literal text, reads direct
child counts, and reads or clears a text input. A changed script changes
native screenshots without host text writes; default sessions and no-script
controls remain inert. The callback implementation is narrow and synchronous.
Explicit and default browser form-submit buttons now dispatch a synchronous
submit listener; preventDefault suppresses the fallback POST proposal.
The separate offline API serves the upstream-shaped object contract on pipes:
stateless seed GET, and one 201 object for a JSON title POST. Opt-in trusted
inline fetch now consumes real broker replies and runs page-owned DOM
callbacks. Tests relay bytes only, verify delayed updates, exact PNGs, a
changed-source control, an inert no-script control, and exactly two POSTs.
Explicit root/relative classic script sources now resolve to separate bounded
script frames, with no external I/O. The offline broker test also runs from
a separate script resource. The narrow lexical/async subset now runs the
pinned HTML and JavaScript unchanged in the offline test. The native host now runs the pinned clients over loopback. CDN loading and arbitrary sites remain disabled.

### Offline loading and execution gates

A test-only Goose broker now implements the seeded todo route on local pipes.
The renderer's actual button intent drives one state change in the broker.
The test host consumes the real broker reply, sets leaf text for the third
task and count, clears the input, then verifies exact before and after PNGs.
The commands are explicit host calls: the page does not run its own script
and neither process opens a network connection. This is an offline
integration test, not the upstream HTTP, CDP, or scripting acceptance test.

A `post` frame is an untrusted request *proposal*, not authorization to
transmit it. A future host broker should match a fixed synthetic origin,
canonical path and method against an explicit fixture table before looking at
the body. Reject redirects, ambiguous paths, unsupported body formats and
out-of-budget requests. Never derive host destinations from embedded HTML.
Keep the renderer on inherited pipes only with an empty environment and
verified no filesystem or network access; apply process, wall time and
output budgets outside the guest. The current trusted-bundle CLI is not that
isolation boundary. Test the broker and OS boundary separately before adding
live loading or arbitrary script execution.


### Client protocol checkpoints

The offline fixture now exercises actual CDP JSON commands for one target,
flat sessions, a synthetic page, and a base64 PNG. The native test checks the
image against independently rendered pixels. Read-only DOM commands now
report and query the parsed tree that produces the screenshot, with scoped
document-order matches and navigation invalidation. The separate opt-in
scripted protocol fixture now runs the unchanged pinned todo HTML and JS.
It exposes the page's actual list, count and input state to a native
protocol test before and after the broker replies. It uses fixture-only
commands for input and offline request relay, not real browsers' input
dispatch or HTTP transport.

- The pinned Playwright 1.65.1 example connects via WebSocket, reuses the
  default context, opens and closes one page per test, and clears cookies.
  Its flow uses navigation, title, role and label queries, aggregate and
  last-item locators, input fill/click, and screenshot capture.
- The pinned Puppeteer 25.17.0 example also needs query/evaluation handles,
  wait-for-function, keyboard and pointer input, PNG and inline
  `Page.printToPDF`. It does not use PDF streaming in the upstream suite.
### Observed Playwright reference trace

`tools/reference-playwright.mjs` runs the pinned Playwright Core 1.65.1
client against a fresh **Chrome Headless Shell 159.0.8154.6 reference**, never
Kitesurf. It serves the checked-in todo HTML/JS and a seeded GET on loopback,
checks one role locator, and closes the page and disposable browser.

```sh
DEBUG=pw:protocol DEBUG_COLORS=0 node tools/reference-playwright.mjs \
  /path/to/verified/playwright-core /path/to/chrome-headless-shell 2>reference.log
```

The runner uses Chrome's sandbox by default; only in an already isolated
disposable environment for this synthetic data, an explicit
`KITESURF_REFERENCE_NO_SANDBOX=1` permits running the reference without the
Chrome sandbox. Never use a signed-in profile for this test.

- **Connect and attach:** `Browser.getVersion`, browser-level
  `Target.setAutoAttach` and `Target.attachedToTarget`, then frame-tree and
  lifecycle setup, `Runtime.enable`, execution-context creation and an
  isolated world. The trace attaches the initial blank page before opening
  a second page; the Kitesurf fixture currently has only one explicit target.
- **Navigate:** `Page.navigate` is followed by frame/context changes and
  lifecycle events. The trace includes local resource requests and load.
- **Locate:** real Playwright sent `Runtime.evaluate` to install its
  helpers, then `Runtime.callFunctionOn` and `Runtime.releaseObject`.
  Adding more DOM queries does not implement this path.
- **Close:** `Target.closeTarget` and `Target.detachedFromTarget`.

Next implement and verify standard target/session startup on synthetic input.
Record real-client transport/navigation smoke separately from unchanged
locator tests, which need safe runtime and remote object semantics. The
reference run is not evidence that Playwright can connect to Kitesurf.
Keep Kitesurf off sockets and untrusted inputs until isolation and allowlist
tests pass.

The offline pipe fixture now runs the trace-shaped flattened auto-attach
request for one explicitly created blank target, supports target/frame lookups
and a real pause/resume gate, and emits opt-in lifecycle events with a new loader
ID on every navigation. The tests replay the pinned client's parameter shapes,
not the client itself. The test-only two-tab mode now starts with an existing
blank page and allows one more. Tests interleave two sessions of the pinned
app and demonstrate independent DOM, inputs, broker replies and pixels.
These pipe tests exercise separate fixture state. The native browser uses a
separate process for each page and supplies the WebSocket transport.

### Real Playwright navigation over private pipes

`node tools/kitesurf-playwright.mjs PLAYWRIGHT_CORE_DIR` uses unmodified
Playwright Core 1.65.1 and its local `connectOverCDP(transport, {noDefaults:
true})` overload. The transport forwards newline-delimited native CDP
messages over stdin/stdout with no network endpoint and no Chrome process.
The test asserts that Playwright sees the initial tab, opens a separate one,
navigates it to the supplied fixture (no HTTP response), and closes it
without affecting the first tab. Through Playwright's public
`context.newCDPSession(page)`, it queries the DOM and compares the native PNG
byte-for-byte against a separate static render. It checks stale and cross-tab
node IDs, explicit detach, implicit detach on tab close, and sibling survival.
The fixture permits one read-only inspector per tab and no observer mutation
or subscriptions; screenshot limits are shared with the control sessions.
The genuine Playwright input smoke uses `mouse.click()` to focus the input,
`keyboard.insertText()` to paint a draft, and Tab to move to the next control
in the unmodified todo fixture. A
native protocol test drives Tab, text and Enter, verifies exactly one offline
POST and checks the resulting DOM. This is a document-order fixture subset:
no page key listeners, tab indices, selection, editing shortcuts, reverse Tab,
or implicit Enter form submission. Native click tests move the button in the
layout and require a matching primary press and release on a painted control;
they verify exactly one offline POST and no retained press after navigation.
Pointer hit-testing reuses the screenshot layout, not a second geometry model.
The local Playwright `--scroll` variant wheels to the initially below-fold
form, focuses the input, types, and clicks Submit. The per-tab vertical offset
clamps to rendered extent and resets on navigation. PNG, viewport PDF,
viewport-relative CDP quads, and document-space hit tests share that offset.
Chrome confirms the coordinate contract; native tests also check clipping
a colored box across the viewport edge. No nested or horizontal scrolling,
drag, pointer listeners, or general element hit-testing. Read-only observers
can inspect layout metrics but cannot send input.
The two-tab transport publishes auto-attach notifications before acknowledging
startup/creation, matching the reference client ordering even when pipe
reads split between messages.
The private-pipe Playwright test also runs one complete todo submission on
the unchanged pinned app. Ordinary Playwright mouse and keyboard input
focuses, types, and submits. A test-only control relay forwards the real
native broker's request and response bytes without setting DOM state. The
test requires two seeded rows, exactly one POST, no change before either
reply is applied, the third row and cleared input, and byte-identical final
PNG versus an independent static render. This is offline acceptance for
the input-to-render path, not the upstream locator or WebSocket suite.

The two-tab mode parses a bounded set of read-only `Runtime.evaluate`
expressions against its own DOM and live input state. Tests read nested text,
input value, and selector counts, including through an unmodified Playwright
CDP session. CDP and scalar evaluation now share the stylesheet matcher for
bounded descendant and direct-child chains. Invalid selectors, writes, arbitrary calls, and results over 4
KiB are rejected. External URLs are refused. This does not pass the upstream
locator test: there is no general evaluation, isolated-world execution,
remote object support, or WebSocket server. No test transport response is
fabricated by the adapter.


### Offline inline PDF

On a loaded trusted fixture, raw CDP `Page.printToPDF` returns the current
800 × 600 viewport as a single 600 × 450 pt raster PDF. Empty parameters or
`transferMode: "ReturnAsBase64"` are accepted for inline output. Streaming has its own restricted options. It shares the existing process-wide budget of eight
capture commands with PNG, including requests from read-only observers.
Native coverage checks the cross-reference table, exact RGB image, and,
when installed, Poppler's page metadata and raster orientation. Unmodified
Playwright sends the raw command over the private pipe and checks the PDF
image after the todo submission. This does not implement print CSS, layout
beyond the viewport, selectable text, standard letter sizing, or all options exposed by
client PDF helpers.

### Offline streamed PDF

A control session can also open a single forward-only PDF stream and read
up to 256 KiB at a time with `IO.read`, then release it with `IO.close`.
Handles are target-scoped and invalidated on navigation and close. Observer
sessions may still get inline PDF but cannot create or access streams. Both
paths share the eight-capture limit and the same renderer. The native tests
verify chunk reassembly, EOF, limits, stale handles, and tab isolation.

Unmodified Playwright 1.65.1 calls `page.pdf({format: 'Letter',
printBackground: true})` on the submitted offline todo app and gets a one-page
US Letter PDF containing the exact viewport pixels in the top-left corner.
The supported Letter template uses zero margins, scale 1, no headers or
footers, and no tagged PDF, outline, page ranges, or CSS page sizing. Other
profiles fail explicitly. This is a viewport snapshot, not general printing,
pagination, print media styling, or full Puppeteer compatibility.

### Attribute selectors

Stylesheets, CDP DOM queries, and bounded DOM evaluation share attribute
presence and equality matching, covering compounds like
`form > input[name=title]` and `p[data-state="ready" i][data-extra]`.
Attribute names are ASCII case-insensitive, values support explicit ASCII
`i` and case-sensitive `s` flags; the subset defaults to insensitive for
`type` and `method`, sensitive for other names. It decodes the renderer’s
existing five named HTML entities, not the full HTML attribute grammar.
Attribute matching scans the original start tag only, capped at 4 KiB.
Prefix, suffix, substring, word and dash-prefix value operators (`^=`,
`$=`, `*=`, `~=` and `|=`) share the same bounded matcher, including
empty-value, whitespace, and case-flag rules. Namespace selectors, CSS
escapes, and pseudo-classes beyond the structural subset below remain unsupported. This does not add Playwright
locator support.

Run the optional differential check against the pinned disposable Chrome
reference with `node tools/reference-attribute-selectors.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL`.

### Sibling combinators

Stylesheets, CDP and bounded DOM evaluation also share adjacent (`+`) and
general (`~`) sibling matching. Text and comments do not count as elements;
hidden elements do. Sibling and ancestry combinators can be mixed without
greedy matching or exponential backtracking. The same eight-compound bound
applies. The Chrome reference command above also checks ordered sibling
matches and computed styles against the bundled sibling fixture.

### Structural child pseudo-classes

`:first-child`, `:last-child`, and `:only-child` share stylesheet and bounded
DOM matching. They use element siblings, including hidden elements, and
have class specificity. They can be used in compounds and with the
supported combinators. Chrome comparison covers ordered queries and
computed styles; other pseudo-classes and pseudo-elements remain out of scope.

### Explicit block dimensions

Normal-flow blocks now accept integer pixel width and height (0–4096 px),
unitless zero, and auto. Width limits wrapping and is the available width
for auto-width nested blocks. Explicit height determines sibling flow
without clipping overflowing descendants. Raster, SVG and the existing
input hit-testing use the same layout. The synthetic box fixture checks
background bounds, dimensions and wrapping against the pinned Chrome
reference, with the native renderer's usual 24 × 32 px origin offset.
This does not implement padding, borders, margins, box-sizing, percentages,
new display modes, or exact browser font metrics.

Optional reference:
`node tools/reference-block-dimensions.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL`.

### Block padding

The same normal-flow blocks support one-to-four integer-pixel padding
values and the four physical-side properties. Per-side cascade priority
and invalid shorthand handling preserve earlier valid declarations. Auto
width subtracts horizontal padding from the content band, explicit width
and height size the content box, and the background covers the padding.
Tests check nested paint bounds, restored sibling geometry, wrapping, and
a moved control clicked through the real CDP fixture. The pinned Chrome
reference also compares actual box dimensions and all four computed sides.
No inline padding, borders, margins, exact font metrics, or percentages.

### Read-only DOM box geometry

The offline CDP fixture accepts `DOM.getBoxModel` by current document
`nodeId`, including on a read-only observer. It reports box quads from
the same layout traversal that paints and positions inputs, for rendered
normal-flow blocks and plain text inputs. Hidden, unsupported nodes, and
stale or cross-target IDs fail. Block quads match pinned Chrome relative to
the fixture origin; text-input geometry is the renderer's own painted
rectangle. Unmodified Playwright uses the returned input rectangle to
focus and submit a todo over its ordinary mouse and keyboard APIs.
No general JS DOM geometry, remote object IDs, or full CSS box model.

### Bounded node handles

`DOM.resolveNode` issues an opaque element handle in the current
session and document snapshot. `DOM.requestNode` maps it back to a
node ID; `DOM.getBoxModel` accepts it directly. `Runtime.releaseObject`
invalidates it, and each session is limited to eight live handles.
Reloads and projected DOM changes invalidate old handles; an observer
detach cannot transfer its handles to a replacement. No backend IDs,
group aliases, cross-session sharing, JavaScript values, method calls,
or arbitrary execution. Chrome reference verifies real protocol
round trips; actual Playwright uses the handle to locate the input
before clicking, releases it, and completes the offline todo fixture.

The same scoped handles can be returned from a bare read-only
`document.querySelector(...)` through `Runtime.evaluate`. The two-tab mode
returns null when no element matches and does not serialize nodes by value
or execute JavaScript. Playwright uses the returned handle to read the
input box and click the unchanged upstream todo form.

`DOM.getAttributes` now reads bounded source attributes from the current
document. Its scanner is shared with selector matching. Chrome comparisons
cover order, lowercase names, entities, boolean values, and first-wins
duplicates. No attribute writes or unrestricted DOM execution.

### Horizontal block margins

Normal-flow blocks accept physical left/right margins from 0 to 4096 px
or auto. Shorthand is supported when the vertical values are zero or
auto. Auto margins distribute spare whole pixels around fixed-width
blocks; auto width instead uses the space left by explicit margins
and padding. Excess width does not shift the box left in normal
left-to-right flow. The same geometry drives background paint, input
positioning, and the CDP margin quad. Native pixel checks and four
Chrome box-model comparisons cover equal auto margins, right alignment,
fluid width, and overflow. No vertical margin collapse, explicit negative
margins, or subpixel layout.


### Uniform block borders

The bounded CSS border shorthand accepts an explicit integer pixel width,
solid style, and optional color, or none. It respects cascade priority,
includes transparent borders in geometry, and defaults to the element's
computed text color. A block's content, padding, border, and margin quads
are distinct; borders participate in auto-width and centering. SVG/native
pixels verify corners, nested fills, and zero content; five Chrome box
models confirm positions and sizes. No per-side declarations, rounded
corners, other line styles, subpixel widths, or inline borders.

### Block box sizing

Normal-flow blocks support `box-sizing: border-box` and `content-box`
through the author cascade. Border-box declarations subtract the border
and padding from explicit dimensions, clamp content to zero, and center
against the resulting outer size. Auto dimensions still use normal flow.
Nested layout, exact native pixels and six Chrome CDP box models cover
explicit sizing, auto sizing, cascade priority, and sub-inset sizes.
No percentage or intrinsic sizing in this subset.

### Block size limits

The four min/max size properties accept the same bounded pixels in the
author cascade, as well as the usual auto/none resets. Minimums win when
limits conflict. Limits apply to the selected sizing box and can constrain
auto dimensions; resolved horizontal margins and child available width
use the resulting geometry. A capped height changes normal sibling
position without clipping overflow. Native pixels, CDP and Chrome cover
centering, conflicting limits, child overflow, and reset behavior.

### First bundled raster assets

The offline navigation entry points accept explicit canonical P6 RGB
image frames alongside HTML pages. The AOT executable paints an
`img` at intrinsic size as a block, using the same RGB buffer for PPM
and PNG. Relative image references resolve from the selected page's
directory; root paths refer only to bundle entries. Missing or unsupported
URLs produce no image and cannot read files or use the network. The bundle
allows up to 16 images of 128×128 each and at most 65,536 painted source
pixels per render, including repeated use. Native tests exercise screenshot
bytes, navigation/history, clipping, malformed frames, and both budgets.
Scripted offline CDP also paints those assets in PNG and both PDF
formats, with the same geometry for box inspection and hit-testing.
The Playwright image variant checks those outputs byte-for-byte, including
an input shifted by the raster while the upstream script remains unchanged.
General image decoding, inline sizing, SVG export and live resources are
not included yet.


### CSS sizing for bundled raster images

Raster blocks now use bounded CSS width and height, an intrinsic ratio
for a single explicit axis, and the same padding, border, horizontal
margin and box-sizing calculations as normal-flow blocks. The renderer
samples source pixel centers after scaling and clips to the viewport.
The per-render work limit charges the larger of source and scaled pixel
area. Native pixel regressions, Chrome geometry cases and an offline
Playwright path cover scaling, shifted input hit-testing, and exact screenshots/PDFs.
No percentage sizing, other codecs or external fetching.


### Explicit inline raster flow

A local PPM image with `display:inline` is an atomic box in the text
flow. It can wrap on either side, shares a baseline with neighboring
content, and lifts earlier same-line paint and queried input geometry
when it is taller. Padding, border and horizontal margins are retained.
The native regression checks pixels, wrap and raised baselines; an
offline Playwright run clicks an input lifted by the image and verifies
PNG and PDF capture. Chrome comparison checks baseline and wrap
relationships, not exact font ascent or line spacing. Default bundled
placement is still block in this subset; no external resources are enabled.

### Offline block text alignment

Normal-flow blocks support left/start, center, and right/end in the
left-to-right renderer. Completed fitting lines are positioned inside
the content box after wrapping; nested blocks inherit alignment unless
overridden, and `initial` resets it. Alignment does not move the block
background or alter wrapping width. Oversized lines keep their left edge.
Text, inline images and controls use the same paint translation, including
queried control geometry and actual pointer input. No RTL, justification
or browser-exact font metrics. Chrome checks compare alignment relationships.


### Collapsed white-space and no-wrap

The bounded inline layout supports inherited `white-space: normal` and
`white-space: nowrap` with `initial`, `inherit`, and `unset`. Both collapse
spaces and preserve explicit breaks. No-wrap prevents soft wrapping in
uniform no-wrap content, including styled fragments and supported inline
images and fields. This is not a full CSS Text implementation: preformatted
modes, Unicode line breaking, and exact mixed-mode line breaking are out of
scope. The block-dimensions Chrome reference includes six text layout cases.

The same two-tab adapter handles Page Up/Down (525 pixels in its 600-pixel
viewport) and Home/End (root start/end). The separate `--key-scroll` smoke
keeps the existing command cap and checks key release, navigation reset,
and focus. Focused text fields keep Page Up/Down scrolling; Home/End there
would move the caret in Chrome, so the fixture rejects those actions until
it implements caret movement.

### Visibility without layout removal

Trusted fixture CSS separates paint and interaction from geometry for
`visibility: hidden`, even when a descendant is explicitly visible. The
native SVG and bitmaps omit the hidden paint; the box model still reports
dimensions, pointer and Tab skip hidden fields, and session text omits
hidden text. This legacy fixture path does not implement `visibility: collapse`
or table layout; see the native engine table checks below.

Tab and Shift+Tab traverse the supported form controls in both directions.
Hidden and disabled inputs are skipped; leaving either end clears focus
instead of trapping it. Unmodified pointer and keyboard fixture commands
keep their existing behavior.

Tab and Shift+Tab now scroll the newly focused fixture control into view.
The renderer centers fully offscreen controls where the root extent allows,
and moves only as far as needed for partially visible controls. Native
fixtures and Chrome verify the difference, including reverse traversal,
page bounds, tab isolation, and layout after navigation. There is still no
scroll animation or generic focus styling.

## New engine offline checkpoint

The native Goose engine also has a host-free regression test.
`python3 test-engine-offline.py` drives the native executable directly
over stdin/stdout with a synthetic document and no network broker. It
asserts DOM state after a JavaScript microtask, embedded PNG dimensions,
standards/quirks/standards geometry in fresh document processes, and deterministic
96×64 PNG, baseline JPEG, and lossless WebP screenshot outputs.
`node test-engine-input.mjs` exercises forward and reverse keyboard focus,
Unicode editing, and pointer activation through the native CDP pipe. It
checks the exact changed paint pixel and a byte-identical screenshot after
committing a fresh document. Optional pinned Playwright and Chrome paths
compare the same input operations against Chromium without network loads.
`node test-engine-navigation.mjs` checks canceled links, relative URL
proposals, trusted fixture commits, and fragment Back/Forward. The new
engine preserves each same-document entry’s scroll position and respects
manual restoration. The test verifies byte-identical restored screenshots
and optionally compares the behavior with pinned Chrome using only fixture
responses.
Fragment navigation and explicit `scrollIntoView` honor the physical
CSS `scroll-margin-*` longhands. Tests cover start, center, end, signed top
margins, viewport clamping, and two-axis alignment inside a scroll box.
The focus-reveal policy is unchanged.
Both CDP adapters remain experimental. The local acceptance checks above
leave the isolation gates open.

`node test-engine-resource.mjs` verifies XHR completion and abort timing
against an in-memory fixture response. Aborting before send or after
completion emits no abort events. An active abort emits readystatechange,
abort, and loadend, then resets the request. A late host response does
not revive an aborted request. Canceling inside loadstart prevents a host
request from being issued. The pipe test verifies a cancellation frame
for an active request; it does not verify cancellation of an actual
network transfer.

`node test-engine-fetch.mjs` checks page-owned Fetch on a fixed offline
fixture: UTF-8 POST data and DOM updates, cloning buffered responses,
HTTP error responses versus transport errors, aborts, and an empty 204.
Cloning copies response metadata and rejects an already consumed body.
This test does not exercise CORS or live browser networking.
`node test-engine-fetch-stream.mjs` additionally checks the streamed
response protocol over inherited pipes: headers before EOF, split UTF-8
bytes, two cloned readers, cancel after headers, and transport error.
The Chromium reference uses a locally constructed byte stream, not a
network server or the browser's real transport.

Run the pinned Playwright and Chrome paths with
`node test-engine-parser.mjs <playwright-package> <chrome-headless-shell>`
to compare HTML fragment and XML trees through the engine's inherited
pipes. The fixture checks structure, namespaces, attributes and text,
not the browser-specific shape of XML error diagnostics. No network host
or external fixtures are involved.

`node test-engine-frames.mjs <playwright-package> <chrome-headless-shell>`
compares a local iframe's initial blank document, two srcdoc commits,
parent/child DOM and global access, stable window identity, and removal
against Chromium. The frame handshake is driven directly through pipes.
The engine still shares some JavaScript built-ins across same-origin
documents (the fixture observes shared Array constructor identity).
This is not a test of frame rendering, cross-origin isolation, or networking.

`node test-engine-frame-input.mjs <playwright-package> <chrome-headless-shell>`
compares a trusted bordered and padded iframe's hit geometry and pointer
activation with Chromium. It checks the parent pipe's hit and offset
responses and sends translated coordinates to the child pipe, verifying one
click, button focus, and hit removal. It does not launch the network host or
verify compositing, keyboard focus transfer, or cross-origin input.

`node test-engine-frame-paint.mjs <playwright-package> <chrome-headless-shell>`
relays a trusted child-frame PNG through the same pipe command used by the
host. All viewport RGB pixels match Chromium after initial composition,
child repaint, and removal. Removal also restores the original engine PNG
byte-for-byte. The fixture is a single opaque same-origin frame at device
scale 1; it does not exercise the network host or nested/cross-origin frames.

`node test-engine-grid.mjs <playwright-package> <chrome-headless-shell>`
checks 21 trusted local layouts. The fixtures cover track sizing and
repetition, gaps, spanning and named lines, areas, implicit rows,
alignment, aspect ratios, float clearance, vertical grids, columns and
absolute positioning in both vertical directions. Twenty match exact
rectangles. The fractional case matches each edge within 1/64 CSS pixel.
A separate rerun of 888 grid WPT files after the baseline went from 714
to 722 passes, including 673 of the 680 upstream passes. None of the
other 1,352 files selected for float, sizing, alignment, flex, column and
CSS2 checks changed pass status.

`node test-engine-svg.mjs <playwright-package> <chrome-headless-shell>`
compares SVG viewport rectangles and every RGB screenshot pixel on nine
local fixtures. Covers intrinsic sizing from `viewBox`, definite dimensions
from CSS or an attribute, translated origins, meet/stretch/slice behavior,
and column- and row-derived sizing in Grid. The fixtures are axis-aligned
rectangles at device scale 1, not general SVG conformance or a network test.

`node test-engine-container.mjs <playwright-package> <chrome-headless-shell>`
checks named and nearest inline-size container selection, threshold crossings
after style mutations, container-relative lengths and the sibling outside
both containers. Geometry, computed color and every pixel match Chromium in
five states at device scale 1, including a return to the original layout.
This is one trusted local page, not general container-query conformance.

`node test-engine-editing.mjs <playwright-package> <chrome-headless-shell>`
exercises a trusted local contenteditable element. It compares focus, caret,
formatted HTML and input-event order for Unicode insertion, canceled
beforeinput, Backspace, Delete and Tab. The test answers only the synchronous
request for the bundled editing asset; it does not start the network host,
exercise the system clipboard or establish general editing conformance.

`node test-engine-resize-observer.mjs <playwright-package> <chrome-headless-shell>`
compares initial and changed content/border-box measurements, padding-only
changes, unchanged sizes, hide/show, unobserve and disconnect in a trusted
local fixture. Delivery is driven by the engine's own idle deadlines, not
an extra CDP command. No network host or observer conformance claim.

`node test-engine-focus-visible.mjs <playwright-package> <chrome-headless-shell>`
compares keyboard and pointer focus, keyboard use on an already focused box,
programmatic transfers and mouse focus on a text field. It checks matching
elements and every RGB pixel of a solid author outline in nine trusted
local states at device scale 1, not native outlines or all focus heuristics.

`node test-engine-table.mjs <playwright-package> <chrome-headless-shell>`
compares twelve trusted local table fixtures with Chromium: fixed column
hints and first-row widths, colspan, rowspan, two-axis border spacing, and
collapsed border conflicts (including hidden and RTL edges). It checks table,
row and cell rectangles and every viewport RGB pixel at 1×. The fractional
spacing case allows a 1/64 CSS px difference per edge; other rectangles must
match exactly. This is not a full CSS table conformance suite.

`node test-engine-filter.mjs <playwright-package> <chrome-headless-shell>`
compares sixteen trusted offline CSS and SVG filter fixtures at 1×. It checks
SVG offsets and filter-region clipping, SourceAlpha compositing, named
results and merge order, color matrices, morphology, component transfer and
zero-deviation blur. It also checks backdrop reads in transformed parents,
nested layers, sibling painting, CSS brightness, inversion and chain
order. The fractional brightness and filtered opacity cases allow one
level per 8-bit channel. The overlapping opacity case allows two levels.
Other cases require exact viewport RGB equality.
Nonzero blur and general filter conformance are not covered by this suite.

`node test-engine-fieldset.mjs <playwright-package> <chrome-headless-shell>`
compares seven local fieldset fixtures against Chromium. It checks fieldset,
legend and content geometry and every viewport RGB pixel at 1×, including
centered and RTL legends, legend selection and ordering, and a legend
shorter than the top border. It does not cover border images or legend text.

`node test-engine-ruby.mjs <playwright-package> <chrome-headless-shell>`
compares local ruby with empty inline-block bases and annotations: above,
below, start alignment, wrapping, margins, and extra room for a tall
annotation. It checks DOM geometry and screenshot pixels. This is coverage
for atomic inline content, not a claim of full ruby text layout parity.

`node test-engine-svg-text.mjs <playwright-package> <chrome-headless-shell>`
compares SVG character counts, start/end points, rotation, measured lengths
and one hit test with the same bundled font in both engines. The local
fixtures cover anchors, position lists, tspans, whitespace, straight text
paths, and both forms of textLength. Spacing-only adjustment moves glyphs
without stretching their character cells. Measurements allow 1/16 CSS px or
degrees for floating-point placement; this does not assert pixel or
complex-script shaping parity.

`node test-engine-forms.mjs <playwright-package> <chrome-headless-shell>`
compares fourteen trusted offline form cases with Chromium. It checks which
controls contribute values, explicit submitters, validation, cancellation,
and `formdata` ordering and mutation. Detached forms can still produce
`FormData`, but `requestSubmit()` does not validate or fire a submit event
until reconnected. Removing the form during submission prevents navigation.
This suite does not send requests or start the optional network host.

`node test-engine-form-intents.mjs <playwright-package> <chrome-headless-shell>`
compares seven trusted form navigation intents with intercepted Chromium
requests. Checks GET query replacement, submitter overrides, UTF-8 and
CRLF in URL-encoded and text/plain bodies, multipart field and empty-file
serialization, default action, and validation bypass. Two extra fixtures
document Chromium divergences when a formdata listener changes submission
attributes. The engine follows the HTML Standard and reads method, action
and encoding type after that event. All Chromium requests are fulfilled
locally or blocked; no engine network host is launched.

`node test-engine-object-position.mjs <playwright-package> <chrome-headless-shell>`
compares trusted PNG and SVG images against Chromium for element geometry
and screenshot pixels at 1×. It covers the default center, physical
keywords, percentages, lengths, edge offsets, and mixed `calc()`, across
all five `object-fit` modes. Content is clipped to the content box for
the rectangular cases tested, even with padding and borders. See
[CSS Images Level 3](https://www.w3.org/TR/css-images-3/#the-object-position).
The original 20 fixtures use solid colors to isolate placement from
resampling. Nine more cover PNG orientation, crop validity, containment,
SVGs without intrinsic lengths and margins between replaced blocks.
Rounded SVG clipping and device-pixel-ratio variants remain untested.

`node test-engine-overflow-scroll.mjs <playwright-package> <chrome-headless-shell>`
compares local scroll state, computed overflow values, child geometry and
screenshot pixels against Chromium on ten pages, including vertical
writing with negative horizontal offsets. `overflow: clip` prevents programmatic
scrolling, including on only one axis while the other can scroll. Changing a
scrolling box to `clip` clears the disabled axes’ offsets; `hidden` stays
programmatically scrollable. These are rectangular element fixtures, not a
claim about viewport overflow, scrollbar UI or all overflow paint behavior.
See the [CSS Overflow editor's draft](https://drafts.csswg.org/css-overflow-3/).

`node test-engine-radio-focus.mjs <playwright-package> <chrome-headless-shell>`
compares native radio-group Tab and Shift+Tab navigation with Chromium.
A focusable checked member is the entry point; an unchecked group remembers
its last focused member, or uses the first eligible member in the direction
of travel. Interleaved controls stay in the normal sequence. The fixtures
verify selection, checked/disabled/hidden states, arrow-key handoff, separate
forms and nameless controls, plus the final focus indicator pixels.
This is native local behavior, not an ARIA or accessibility conformance audit.

`node test-engine-tab-anchor.mjs <playwright-package> <chrome-headless-shell>`
compares keyboard focus after a script or pointer focuses a local element
with negative `tabindex`. The first Tab or Shift+Tab searches from that
element in tree order; subsequent ordinary focus moves use sequential
tab order. Twelve Chromium fixtures compare focus and screenshots,
including positive tabindex neighbors, nested controls, skipped hidden or
disabled nodes, and radio groups. The headless wrap remains unchanged.
See the [HTML focus navigation algorithm](https://html.spec.whatwg.org/multipage/interaction.html#sequential-focus-navigation).
