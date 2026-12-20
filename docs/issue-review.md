# Checking the alpha 1 issues against later builds

On December 17, 2026, 78 issues were open at the start of this review.
One was [the roadmap](https://github.com/mewhhaha/goose-surf/issues/1).
Twelve covered performance, isolation or developer tools without a list
of alpha 1 failures. The other 65 listed 1,367 Web Platform Tests (WPT),
55 Playwright tests and 74 Test262 Intl scripts.

We matched those case names against the [alpha 2 scorecard](releases/v0.1.0-alpha.2/README.md).
Of those 65 issues, 51 still had a failure or skip in at least one reported
configuration at release. The other 14 had cleared their original lists.
That comparison is historical. Check the acceptance criteria and later
reports before closing an issue. For instance, #46 passed all 18 original
tests but still has [nine ruby failures](ruby-comparison.tsv).

## December 18 issue recheck

The [case ledger](issue-wpt-6b154a0.tsv) covers **834 different WPT
files** listed on 34 of the 44 issues open at the start of this check.
The other ten have no alpha 1 WPT list. This is a selection of older
failures. The results below measure each browser against the assertions
or reference page in the test. A Chromium pass helps identify where to
investigate a Goose miss.

| Run at [`6b154a0`](https://github.com/mewhhaha/goose-surf/commit/6b154a0) | Passed | Failed | Timed out | Error | Unrun |
| --- | ---: | ---: | ---: | ---: | ---: |
| Goose native on loopback | 597 | 149 | 50 | 5 | 33 |
| Goose Node host | 638 | 151 | 40 | 5 | 0 |
| Chromium 159 | 393 | 387 | 48 | 6 | 0 |

All 597 native passes held on Node. Of the 801 files run by both,
22 had different statuses. Native uses localhost and the alternate
loopback site. The Node host also maps WPT test domains and serves
the 33 self-signed HTTPS cases, of which it passed 20. The native
runner omits that HTTPS batch. The table keeps these cases as `UNRUN`.

Among the 393 Chromium passes, **26** were missing on at least
one Goose host that ran the test. Native missed 24 and Node missed seven,
with five misses in common. Of the 26, 13 belong to [#12](https://github.com/mewhhaha/goose-surf/issues/12)
and eight to [#78](https://github.com/mewhhaha/goose-surf/issues/78).
The other five belong to #66, #68, #69, #72 and #83. These counts
include fixture and routing differences. They do not measure overall
browser compatibility.

File totals can hide different failures. In the 834-file snapshot, the
Node host and Chromium both missed 189 files. In 97 of those files
the lists of non-passing subtests differed. Of those 97, 90 had
`FAIL` on both browsers and equal subtest counts, including 58
editing files. Equal counts alone cannot establish that the same
subtests ran.

For example, in [#64](https://github.com/mewhhaha/goose-surf/issues/64),
`insert-list-items-in-table-cell.html` passed 86/112 checks on Node
and 110/112 on Chromium. All 24 additional misses were
`queryCommandValue("insertOrderedList")` before or after a command.
The table-cell fixtures expect the strings `"false"` and `"true"`.
The older `editing/data/insertorderedlist.js` fixtures also cover
selection in a table cell and expect empty strings. In
`insertorderedlist.html?1001-last`, Chromium missed 116 value checks
and Goose missed 16. The recorded results retain both expectations.

For [#44](https://github.com/mewhhaha/goose-surf/issues/44), both
hosts passed 17/30. All 13 screen failures are print fixtures.
They passed in the [paginated CSS Break run](fragmentation-print.tsv).
The [expanded fragmentation selection](#clipping-across-columns-and-svg-viewports)
still has 37 misses across 721 distinct files. The [three page rule
differences](print-differences.tsv) remain open.
Similarly, a green original issue list still needs its acceptance
checks and any expanded coverage reviewed before closure.

To repeat a selection, first [set up the pinned runners](../ROADMAP.md#animation-checks).
Leave off `--issue 21` for the entire snapshot. To use the current
tracker instead, save `gh issue list --state open --limit 200 --json number,body`
to a JSON file and pass it in place of the TSV on both commands.

```sh
ledger=docs/issue-wpt-6b154a0.tsv
python3 tools/issue-wpt.py "$ledger" --issue 21 --tests out/issue-cases.json
export TESTS="$PWD/out/issue-cases.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
WPT_LOOPBACK_SITES=1 KS_HOST=out/ks-serve RESULTS=out/issue-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/issue-node.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/issue-chrome.json node test/wpt-suite.mjs --list --chromium
python3 tools/issue-wpt.py "$ledger" --issue 21 --native out/issue-native.json \
  --node out/issue-node.json --chromium out/issue-chrome.json > out/issue-results.tsv
```

### Keyboard traversal through local frames

[Issue #21](https://github.com/mewhhaha/goose-surf/issues/21) covered
three WPT files and six Playwright skips. At
[`1f00ee7`](https://github.com/mewhhaha/goose-surf/commit/1f00ee7),
the three WPT files passed **125/125 assertions** on both hosts.
They cover the tab index getter (120), access key clicks (3) and
focus event order (2).

The pinned Kitesurf fixture sets `isHeadlessShell` to false. The
default run keeps that setting. The optional second run sets it to
true in a temporary copy and uses the same upstream tests and assertions.

| Playwright focus and keyboard specs | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Default, both hosts | 53 | 0 | 6 |
| Shell, earlier native build `6b154a0` | 53 | 2 | 4 |
| Shell, both hosts at `1f00ee7` | 55 | 0 | 4 |

Both formerly failing tests check the transition to the document
body after the last input, followed by reentry on the next Tab.
The four skips in the shell run have upstream platform conditions.

| Case | Required platform |
| --- | --- |
| Traverse only form elements | WebKit on macOS |
| Expose keyIdentifier | WebKit |
| Move to the start of the document | macOS |
| Support MacOS shortcuts | macOS |

[The local frame check](../test/playwright-features.mjs) records
focus and blur on every control and the iframe. Tab now visits the
first input, both inputs in the child document, the final input and
the document body. Shift+Tab reverses the order. The disabled button
and the frame element have no separate stop. Chromium 159 and both
Goose hosts agree on the active element and event sequence.
The access key check also covers Alt+Shift on ordinary and shadow
buttons. In the separate Share application, Chromium and the packaged
native build both moved from the token input to “Create passkey” with
one Tab and produced stable before and after screenshots.

To repeat the Playwright comparison, run these with `KS_HOST=out/ks-serve`
and again with `KS_HOST` unset.

```sh
node test/playwright-suite.mjs --list page-focus.spec.ts page-keyboard.spec.ts
node test/playwright-suite.mjs --headless-shell --list page-focus.spec.ts page-keyboard.spec.ts
node test/playwright-features.mjs tabThroughFrame focusAndAccessKey
node test/playwright-features.mjs --chromium tabThroughFrame
```

### Animating gap rules

[The 50-file selection](gap-animation.tsv) combines the 28 CSS Gaps
animation files, 20 inset parsing files and the column rule and outline
width interpolation tests. It includes a crash check, counted separately
from the 3,616 assertions. The native run at
[`2aca624`](https://github.com/mewhhaha/goose-surf/commit/2aca624)
passed all 50. Both Goose hosts at `1f00ee7` and Chromium 159
passed all 50 as well. Before the fix, the native host passed
17 of 50 files and 1,110 assertions.

The first fix clamped negative widths during easing. On its own this
took the 30 animation files from 12 to 13 passes. The larger gain came
from expanding fixed lists and matching the repeating parts of automatic
lists before interpolation. The parser now expands cap, junction,
start and end inset declarations for each axis. Mixed lengths and
percentages retain their units until the sample is resolved.

In a direct comparison with Chromium 159, 24 of 75 width and color
samples matched before and all 75 matched after. The
[`gapRules` check](../test/playwright-features.mjs) covers fractional
widths, coprime repeat counts, colors and the initial percentage
endpoint. Run it with `node test/playwright-features.mjs gapRules` or
add `--chromium` for the reference. These checks cover CSS values and
animations. Painting different rule patterns at each junction still
needs separate coverage. Expanded animation patterns are limited to
10,000 entries per section.

### Animated sizes and timeline APIs

[Issue #58](https://github.com/mewhhaha/goose-surf/issues/58) asked
which remaining failures came from animation behavior, CSS spelling
or the test harness. At
[`b1d6861`](https://github.com/mewhhaha/goose-surf/commit/b1d6861)
both Goose hosts passed **123 of 124 files** in the
[six animation groups](../ROADMAP.md#animation-checks), including all
116 expected upstream passes. Chromium 159 passed 120. The separate
14-file selection from the issue overlaps those groups.

| Original issue selection | Each Goose host | Chromium 159 |
| --- | ---: | ---: |
| Overlay references | 3/3 | 3/3 |
| Aspect ratio interpolation | 249/249 | 249/249 |
| Width, height and min/max constraints | 2,358/2,358 | 2,358/2,358 |
| Intrinsic size interpolation | 432/432 | 432/432 |
| Timeline trigger active range shorthand | 144/144 | 144/144 |
| Transform serialization | 42/42 | 32/42 |
| Animation interfaces | 217/218 | 166/218 |
| Files passed | 13/14 | 12/14 |

The only failed Goose assertion was the type of
`document.timeline.currentTime`. It also failed in Chromium. The pinned
harness omits the Typed OM definition of `CSSNumberish`. The
[dependency experiment](../ROADMAP.md#animation-checks) changed just
that assertion in both engines. All ten transform spelling failures
were Chromium-only in this run. The recorded totals retain the
unmodified harness.

The [fixed-time check](../test/playwright-features.mjs) samples width,
height, intrinsic sizing, aspect ratio and a popover exit at five times.
It samples the midpoint twice, with a container resize in between.
Run `node test/playwright-features.mjs motionLayout` on each host and
add `--chromium` for the reference.

[The ratio sweep](../test-engine-animated-ratios.mjs) compares every
millisecond of a one-second animation at eight widths from 36 to
2,000 CSS pixels. At `1f00ee7`, 4,072 of 8,008 heights matched Chromium.
Truncating the derived height in layout units raised that to 7,954.
Keeping float precision through interpolation and using fractions
for layout raised it to **8,008 of 8,008**. All computed ratios and
eight screenshots matched. A separate diagnostic at a width of ten
million pixels matched all 1,001 computed ratio strings but only 49
reported heights exactly. That extreme coordinate precision difference
remains outside the ordinary-width result.

The shorthand checks cover parsing. At `1f00ee7` neither Goose host
exposed `ScrollTimeline` or `ViewTimeline`.

### Scroll and view timelines

Both Goose hosts passed **90/90 timeline files** and **109/111 CSS files**
at [`4273498`](https://github.com/mewhhaha/goose-surf/commit/4273498).
These are the [20 checks from #125](https://github.com/mewhhaha/goose-surf/issues/125),
70 more files in the same two directories and 111 separate tests from
`scroll-animations/css`. The latter directory also contains 12 reference
pages. Each WPT file uses its own assertions or reference page. All 173
files that passed in Chromium passed in Goose.

| Browser | Original 20 | [All 90](scroll-timelines.tsv) | [Additional CSS](scroll-timeline-css.tsv) |
| --- | ---: | ---: | ---: |
| Goose native and Node at `b1d6861` | 0 | 3 | Unmeasured |
| Goose native and Node at `b916c09` | 20 | 59 | Unmeasured |
| Goose native and Node at `ef29a44` | 20 | 68 | 55 |
| Goose native and Node at `b6f679c` | 20 | 90 | 94 |
| Goose native and Node at `4273498` | 20 | 90 | 109 |
| Chromium 159 | 19 | 83 | 90 |

The animation sampler takes one scroll snapshot per frame. Layout
provides the untransformed position, containing block and travel of
sticky boxes. A change to a sibling's class can reattach an animation
to another named timeline. Generated boxes have their own geometry,
while the public source is the originating element. The existing document
timeline tests held at 123/124, including all 116 expected Kitesurf passes.

The [direct checks](../test/playwright-features.mjs) cover scrolling
in both directions, inactive timelines, resizing, pausing, rate changes,
sticky range crossings and overflow across containing blocks. In the
[vertical translation fixture](../test/fixtures/scroll-translate.html),
a 50 px scroll moved 100 px in Goose because anchoring compensated for
the animation's own movement. Accounting for individual transforms fixed
the extra movement. Across five variants the [paired probe](../tools/compare-timelines.mjs)
matched Chromium on 30 scroll samples and all five final screenshots.

**Two files still fail in both browsers** with the same four failing
subtests. Both failures count in the CSS totals.

- `scroll-timeline-multi-pass.tentative.html` expects one initial resize
  entry. The first observer returns the function created by `t.step_func`
  without calling it. Its event list stays empty in both browsers. The
  later assertions about an additional layout pass remain unverified.
- `view-timeline-animation.html` expects a z-index of 100 at the end of
  a range after the fill mode changes to `none`. For the vertical case
  both engines returned 99 at 199 px and the underlying −1 at 200 px.
  With forwards fill both returned 100 at 200 px and 201 px. The
  horizontal and multiple-timeline cases also failed in both browsers.

Chromium missed seven files from the original two directories, including
`scroll-timeline-invalidation.html` where a resize produced 28.421%
instead of the expected 60%. It also missed 19 CSS files that passed in
Goose. The linked tables record each browser's result separately.

To rerun with the [pinned runners](../ROADMAP.md#animation-checks),
start in the repository root with Chromium 159 configured. The comparison
writes non-passing subtest names and counts to `subtests.tsv`. An absent
failure can mean a subtest never ran.

```sh
export TESTS="$PWD/out/scroll-tests.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
for set in scroll-timelines scroll-timeline-css; do
  python3 - "$set" <<'PY'
import csv, json, os, sys
with open('docs/' + sys.argv[1] + '.tsv') as f, open(os.environ['TESTS'], 'w') as out:
    json.dump([row['path'] for row in csv.DictReader(f, delimiter='\t')], out)
PY
  WPT_LOOPBACK_SITES=1 KS_HOST="$PWD/out/ks-serve" RESULTS="out/$set-native.json" node test/wpt-suite.mjs --list
  KS_HOST= RESULTS="out/$set-node.json" node test/wpt-suite.mjs --list
  KS_HOST= RESULTS="out/$set-chrome.json" node test/wpt-suite.mjs --list --chromium
  python3 tools/compare-wpt.py "docs/$set.tsv::ef29a44 native" "out/$set-native.json" \
    --peer "out/$set-node.json" --reference "out/$set-chrome.json" --subtests --out "out/$set-comparison"
done
unset TESTS
set -- scrollTimelines scrollTimelineRates viewTimelineGeometry scrollTimelineOverflow
node test/playwright-features.mjs --chromium "$@"
KS_HOST= node test/playwright-features.mjs "$@"
KS_HOST="$PWD/out/ks-serve" node test/playwright-features.mjs "$@"
node tools/compare-timelines.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM" test/fixtures/scroll-translate.html
```

### Scroll anchoring during frame resize

At [`7b93e78`](https://github.com/mewhhaha/goose-surf/commit/7b93e78),
both hosts passed **78/78** [scroll-anchoring tests](scroll-anchoring.tsv),
up from 76. Chromium 159 passed 75. Its three misses were the textarea,
dirty content reselection and multicolumn fragment cases.

Shrinking a vertical right-to-left iframe from 300 px to 100 px moved
the horizontal scroll offset from −100 to −300 in Goose. The anchor
was measured from the left edge, so the change in viewport width
looked like content movement. Measuring from the right edge kept the
offset at −100, matching Chromium in both block and reversed flex layouts.
Across three writing directions and both layouts, viewport width, scroll
offset, scrollable width and the green box's position matched Chromium
at each of four sizes. Both hosts also passed all 366 browser feature
checks. The 15 print comparisons stayed exact and the expected mismatch
remained visible.

To rerun these files, use `for set in scroll-anchoring; do` and the
`4273498 native` baseline column in the commands above.

## Verified closures on December 17

The review closed 42 issues, including six filed since the initial
count (#105 through #110). That left 42 open including the roadmap.
The expanded Flexbox and inline checks added #111 and #112. We closed
[#112](https://github.com/mewhhaha/goose-surf/issues/112#issuecomment-7821476681)
after checking all declared text-edge variants. Closing
[#111](https://github.com/mewhhaha/goose-surf/issues/111#issuecomment-7821853123)
after both hosts passed the expanded Flexbox selection brought the
total back to 42 open issues, including the roadmap.
Each link below opens the issue comment with the evidence used to close it.

- Layout and CSS · [#36](https://github.com/mewhhaha/goose-surf/issues/36#issuecomment-7802272329), [#38](https://github.com/mewhhaha/goose-surf/issues/38#issuecomment-7797426096), [#39](https://github.com/mewhhaha/goose-surf/issues/39#issuecomment-7797425345), [#41](https://github.com/mewhhaha/goose-surf/issues/41#issuecomment-7797563311), [#49](https://github.com/mewhhaha/goose-surf/issues/49#issuecomment-7798109121), [#51](https://github.com/mewhhaha/goose-surf/issues/51#issuecomment-7799820964)
- CSS colors and gradients · [#53](https://github.com/mewhhaha/goose-surf/issues/53#issuecomment-7814320068)
- CSS image requests · [#54](https://github.com/mewhhaha/goose-surf/issues/54#issuecomment-7813209486)
- Border shapes and compositing · [#56](https://github.com/mewhhaha/goose-surf/issues/56#issuecomment-7800826240), [#57](https://github.com/mewhhaha/goose-surf/issues/57#issuecomment-7800827461)
- SVG and canvas · [#60](https://github.com/mewhhaha/goose-surf/issues/60#issuecomment-7799973311), [#61](https://github.com/mewhhaha/goose-surf/issues/61#issuecomment-7799974094)
- Blob URLs and streams · [#32](https://github.com/mewhhaha/goose-surf/issues/32#issuecomment-7805497168), [#33](https://github.com/mewhhaha/goose-surf/issues/33#issuecomment-7805498385)
- Storage, dialogs and Web IDL · [#34](https://github.com/mewhhaha/goose-surf/issues/34#issuecomment-7798108196), [#71](https://github.com/mewhhaha/goose-surf/issues/71#issuecomment-7797888116), [#79](https://github.com/mewhhaha/goose-surf/issues/79#issuecomment-7797888882)
- JavaScript · [#107](https://github.com/mewhhaha/goose-surf/issues/107#issuecomment-7803903689), [#76](https://github.com/mewhhaha/goose-surf/issues/76#issuecomment-7803680949)
- WebAssembly and Intl · [#81](https://github.com/mewhhaha/goose-surf/issues/81#issuecomment-7797143995), [#84](https://github.com/mewhhaha/goose-surf/issues/84#issuecomment-7797145147), [#85](https://github.com/mewhhaha/goose-surf/issues/85#issuecomment-7796956404)
- Workload performance · [#86](https://github.com/mewhhaha/goose-surf/issues/86#issuecomment-7798566526), [#87](https://github.com/mewhhaha/goose-surf/issues/87#issuecomment-7798567316), [#88](https://github.com/mewhhaha/goose-surf/issues/88#issuecomment-7797146123), [#89](https://github.com/mewhhaha/goose-surf/issues/89#issuecomment-7797146992)
- Intersection observers · [#59](https://github.com/mewhhaha/goose-surf/issues/59#issuecomment-7801233806)
- Size containment · [#106](https://github.com/mewhhaha/goose-surf/issues/106#issuecomment-7808801678)
- Embedded images · [#108](https://github.com/mewhhaha/goose-surf/issues/108#issuecomment-7809362064)
- CORS, redirects and MIME handling · [#27](https://github.com/mewhhaha/goose-surf/issues/27#issuecomment-7812054259), [#28](https://github.com/mewhhaha/goose-surf/issues/28#issuecomment-7812052874), [#31](https://github.com/mewhhaha/goose-surf/issues/31#issuecomment-7812055733)
- HTTP connection reuse · [#110](https://github.com/mewhhaha/goose-surf/issues/110#issuecomment-7811732645)
- HTTP headers and status · [#25](https://github.com/mewhhaha/goose-surf/issues/25#issuecomment-7811231918), [#26](https://github.com/mewhhaha/goose-surf/issues/26#issuecomment-7811233055)
- URLs and WebSockets · [#35](https://github.com/mewhhaha/goose-surf/issues/35#issuecomment-7811234296)
- Uploads and cancellation · [#29](https://github.com/mewhhaha/goose-surf/issues/29#issuecomment-7812420976)
- Worker requests · [#24](https://github.com/mewhhaha/goose-surf/issues/24#issuecomment-7810433375)
- Cache API · [#109](https://github.com/mewhhaha/goose-surf/issues/109#issuecomment-7810432048)
- HTTP cache · [#30](https://github.com/mewhhaha/goose-surf/issues/30#issuecomment-7809828887)
- Compression · [#94](https://github.com/mewhhaha/goose-surf/issues/94#issuecomment-7799309472), [#105](https://github.com/mewhhaha/goose-surf/issues/105#issuecomment-7799521737)

### CORS and MIME checks on loopback

At `f160160` all 37 [file outcomes](network-resource-checks.tsv) matched
the previous run at `334f22f`, including the Chromium 159 comparison.
We ran the pinned manifest once with five workers and a 31 s timeout.
Native used two loopback sites. Node and Chromium used WPT hostnames.
The native runner omits eight HTTPS cases and cannot resolve the
custom WPT subdomains. The native origin checks still pass.

| Original list | Native | Node | Chromium 159 |
| --- | ---: | ---: | ---: |
| [#27 CORS and metadata](https://github.com/mewhhaha/goose-surf/issues/27) | 5/11 | 16/17 | 8/17 |
| [#31 MIME and resources](https://github.com/mewhhaha/goose-surf/issues/31) | 7/18 | 17/20 | 7/20 |

#### Header exposure and preflights

Node and Chromium retained all three expected passes for #27. Native
retained both preflight passes. The third file needs an IDN subdomain.
The [two-port fixture](../test/cors-loopback.mjs) exercises the same 15
exposure inputs without a DNS override. It also checks the actual
OPTIONS requests, referrer, Fetch Metadata, exposed fields, denied
headers and preflight cache in a window and a worker.

```sh
KS_HOST=out/ks-serve node test/cors-loopback.mjs
node test/cors-loopback.mjs
node test/cors-loopback.mjs --chromium
```

All three passed in both globals. Each sent three PUTs. A keepalive PUT
reused the first preflight after a header changed case. A different
header triggered a fresh preflight. A third preflight denied another
header and the server received no fourth PUT.

The [Playwright fixture](../test/playwright-suite.mjs) supplies the
checkout's iconfont.woff2 for the removed iconfont2.woff if the font
route is reached. The pinned assertions are unchanged. Both hosts
passed 29/29 network request cases, including the failed mixed-content
font request with an Origin header and the expected failure reason.

The CORS keepalive file still times out on all three. In a separate
trace on localhost, native and Chromium both loaded and removed the
first iframe. Neither sent its unload request. The parent waits for a
message sent by that same unload listener. The pinned
[iframe removal test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/dom/nodes/insertion-removing-steps/insertion-removing-steps-iframe.window.js)
requires no synchronous pagehide or unload during destruction.
Goose passed 4/4 there. Chromium passed 1/4 and fired pagehide.
We kept both outcomes and left the unload timeout in the totals.

#### MIME and response bodies

All three delivered identical bytes and header strings in both globals
for empty and repeated Content-Type, a mixed-case charset and a quoted
comma. Goose's response Blob selected the last valid type of two and
preserved GBK. Chromium lowercased the combined header instead.
Separately, direct Blob and File constructors lowercase type strings in
both browsers. That accounts for **602 of 604** Goose failures in each
MIME parsing file. Two Request and Response cases contain unquoted
commas that split the header list. Chromium also fails both, with
different strings. Each Goose global passed 1,294/1,898. Chromium
passed 712/1,898.

Node passed the integrity, script, nosniff, range, opaque response and
Zstandard files. Its other miss was the [combined Content-Type fixture](#css-requests-and-image-credentials).
A single header joins values with a bare comma but the assertion expects
a space after it. Native and Node matched all 48 Chromium decoding
results each in [content-encoding.mjs](../test/content-encoding.mjs).
The offline XHR abort and recovery checks also passed.

### Aborting open transfers

At `2071a66`, both Goose hosts passed **61/61** assertions in
`/fetch/api/abort/general.any.html`, up from 60. The server sends an
open text stream. Goose used to reject the request when the first
kilobyte failed to parse as a script. Now an inconclusive prefix on an
open, opaque text Fetch can resolve with status zero and no readable
headers or body. The caller can still abort the transfer. Chromium
159 passed this case and missed a different assertion about synchronous
cancellation before reading, for 60/61.

The [loopback checks](../test/playwright-features.mjs) hold Fetch and
XHR connections open until the page cancels. All three browsers closed
both connections after cancellation and fired the expected XHR events.
Chromium cached the completed text stream. Goose discarded its bytes,
returned no debugger body and requested it again on the next load.

```sh
KS_HOST=out/ks-serve node test/playwright-features.mjs abortTransfers uploadBytes
node test/playwright-features.mjs abortTransfers uploadBytes
node test/playwright-features.mjs --chromium abortTransfers uploadBytes
test/http2-status.sh --wpt out
```

Both hosts passed 342/342 features and retained all 205 passes across
the [eight Playwright network specs](#routed-redirects-and-uploads).
All six enabled #29 cases passed. The direct multipart upload check
covers the Firefox-only skip separately.

The [pinned WPT results](abort-transfers.tsv) include every file from
#28 and #29 plus related abort and opaque response blocking tests.
With five workers, one attempt and 31 seconds per file, native went
from 23 to 24 of 41 on two loopback sites. It omitted five HTTPS files.
Node went from 34 to 35 of 46. Chromium passed 23/46. Only the abort
file changed on either Goose host. The remaining opaque response
differences, including the unknown MIME type cases, still count.

On the original #29 list native passed 5/10, Node 7/12 and Chromium
6/12. All three still fail four empty FormData files because they send
a multipart terminator, and the HTTP/2 file on the ordinary HTTP/1
runner. On a real HTTP/2 server the native build passed all 12 upload
checks and [43/43 overall](#http2-uploads-and-response-status).

### Routed redirects and uploads

At `f160160` the [server checks](../test/playwright-features.mjs)
record each hop of a redirect across two local ports. With a debugger
changing POST to PUT and replacing the body, Goose previously sent
the original POST to the second URL. It now sends the PUT with the
four replacement bytes after either 302 or 307. The final 303 becomes
GET without body headers. The server sees a fresh cookie on every hop.
A one-off header stays on the first request. The referrer follows the
debugger's override and a later no-referrer policy clears it.

```sh
KS_HOST=out/ks-serve node test/playwright-features.mjs routedRedirects uploadBytes
node test/playwright-features.mjs routedRedirects uploadBytes
node test/playwright-features.mjs --chromium routedRedirects uploadBytes
```

All six redirect scenarios and four uploads passed on native, Node
and Chromium 159. The upload checks compare the binary echo, request
and response events and a single completion. Routed Fetch, XHR and
multipart requests also expose the transmitted bytes in Playwright.
The original multipart case remains Firefox-only. Both Goose hosts
passed 341/341 feature checks, including response buffer eviction,
navigation, and cancellation.

In eight Playwright network specs both hosts passed 205/211 tests,
including all 133 expected passes. Four were skipped. One failure
involves a file URL outside the loading policy. The other test expects
the custom Referer twice in a route handler. With the pinned Playwright
1.62 client connected over CDP, Chromium 159 and both Goose hosts all
reported it once to the handler and once on the wire.

The [32 WPT files](redirects-uploads.tsv) ran once with five workers and
a 31 s timeout. The native run used two loopback sites and omitted three
HTTPS files. Chromium and Node used the WPT hostnames.

| Original list | Native | Node | Chromium 159 |
| --- | ---: | ---: | ---: |
| [#28 redirects](https://github.com/mewhhaha/goose-surf/issues/28) | 15/19 | 16/20 | 11/20 |
| [#29 uploads and bodies](https://github.com/mewhhaha/goose-surf/issues/29) | 4/10 | 6/12 | 6/12 |

- For #28 both redirect-mode files completed, including the worker.
  Two redirect-origin files expect no Origin for same-origin POSTs
  after 307 and 308. Both hosts and Chromium send it. The two HTTP/2
  files fail on HTTP/1 and pass all ten checks on the [HTTP/2 server](#http2-uploads-and-response-status).
  Seven of the nine original Playwright cases pass. The duplicate
  Referer expectation remains recorded and the negative fulfillment
  test runs only on WebKit. Continued and fulfilled redirects pass.
- For #29 all six enabled Playwright cases pass. The HTTP/2 upload
  file passed all 12 checks separately. Four WPT files expect an empty
  FormData body to have zero bytes, but Chromium and both Goose hosts
  serialize a multipart terminator. The abort file passes 60/61 on all
  three, with different misses. Goose rejects a cross-origin opaque
  text response before the test can abort it. Chromium fails a different
  check for cancellation before reading. See the [subsequent fix](#aborting-open-transfers).

### HTTP connection reuse

For [#110](https://github.com/mewhhaha/goose-surf/issues/110), the
[paired loopback test](../test/loopback-http.mjs) opened **zero new
connections for 840 requests** after warm-up at `307062a`, down from
840 at `9283fd7`. We alternated two compact builds on the same machine
for two warm-ups and [14 measured batches](http-reuse.tsv) of 60
sequential no-store fetches. The median fell from 62.21 to 59.89 ms.
Batch times overlap. The repeatable gain is the reduction in socket opens.

[Server and CDP checks](../test/native-connections.mjs) agreed on reuse
for fixed-length and chunked responses. They covered context isolation,
idle expiry, peer close, duplicate lengths, truncation, surplus bytes
and a single delivery of an interrupted POST. The native origin and
queue cancellation checks passed. Both hosts matched Chromium on 48
decoding checks and passed all 339 feature checks.

The native host retained **16/18** [header and status files](native-http.tsv)
and went from **344 to 346 passes out of 504** on the same HTTP selection
with no lost passes. The two gains were the worker heuristic cache case
and XHR anonymous mode. Both had also passed separately before the change.
A stress check found a race when a second fetch started as soon as the
first 204 arrived. We now finish the empty read before delivering the
headers. [500 pairs](../test/cache-lifetime.mjs) produced exactly 500
server visits on native, Node and Chromium 159. Both hosts expose null
bodies and Chromium exposes empty streams.

### HTTP/2 uploads and response status

On the ordinary HTTP/1 server the HTTP/2 resources still fail. To test
them on the correct transport, the [dedicated runner](../test/http2-wpt.mjs)
starts the pinned WPT server with HTTP/2 enabled, uses the isolated
certificate setup below and checks the protocol in CDP.

```sh
test/http2-status.sh --wpt out
test/http2-status.sh --wpt --chromium
```

The native build and Chromium 159 passed **43/43 assertions** each,
including 21 status checks, 10 redirect upload checks and 12 request
upload checks. Previously a 421 response to a streaming POST caused
libsoup to send the request a second time. At `307062a` the server
observes a single POST on one connection. Cached responses retain
the original protocol. This covers the HTTP/2 part of
[#29](https://github.com/mewhhaha/goose-surf/issues/29).

### Native HTTP headers and framing

The [18 original WPT files](native-http.tsv) from [#25](https://github.com/mewhhaha/goose-surf/issues/25)
and [#26](https://github.com/mewhhaha/goose-surf/issues/26) went from
**12 to 16 passes** on native at `9283fd7`. Node passed 16 and Chromium
159 passed 13. These are first attempts with five workers, a 31 s timeout
and the pinned manifest. All four expected Kitesurf passes held.

- All three passed **10/10** header files. The [plain HTTP adapter](../src/native/http1.c)
  keeps received bytes until it converts each field to a web ByteString.
  This fixes the [invalid UTF-8 conversion](#network-header-views) in a
  window and a worker. HTTPS still uses libsoup, so this check establishes
  byte preservation only over plain HTTP.
- The six HTTP/1 status and length files passed on both hosts. Native
  passed 36/36 length assertions, up from 22, and 16/16 status assertions,
  up from 11. Both hosts passed 4/4 interim response checks in each global.
  Chromium passed 7/16 status checks and 3/4 in each interim response file.
- The two HTTP/2 files still fail in all three ordinary runs. The runner
  uses `--no-h2`, so the response has the HTTP/1 reason phrase `OMG`.
  On a separate HTTP/2-only TLS server, libsoup had supplied synthetic
  phrases such as `OK` and native passed 0/7 window checks. Native and
  Chromium now pass **7/7 in a window and 7/7 in a worker**. The
  [test](../test/http2-status.mjs) loads the pinned assertions, checks
  ALPN on every stream, observes all seven statuses per global and checks
  CDP's reported protocol. The Node adapter uses HTTP/1. This separate
  run does not change the WPT totals.

Use the [fixture script](../test/http2-status.sh) with OpenSSL and the
pinned WPT and Playwright checkouts. The native run needs bubblewrap
and the Chromium comparison needs NSS `certutil`. The test CA lives
in a private mount or a temporary user profile.

```sh
test/http2-status.sh out
test/http2-status.sh --chromium
```

The two hosts each passed **223/229** Playwright cases across the network
request, network response, continue, fulfill, goto, request event, network
event and worker specs. All 134 expected passes held. All six original
header failures and the three original navigation failures passed,
including both bad certificate tests. Three file navigations remain
[blocked](loading-policy.md) and three Chromium cases remain skipped.
The [cookie and completion checks](../test/playwright-features.mjs)
matched Chromium, including worker filtering, duplicate Set-Cookie
fields, a 204, redirect hops, refusal and cancellation. The native
[origin](../test/native-origins.mjs) and [limit](../test/native-limits.mjs)
tests passed, including aborting one active and one queued request with
six connections occupied. All 48 content decoding results matched
Chromium on both hosts.

Across 504 pinned HTTP files under Fetch, XHR, CORS and Resource Timing,
native went from **337 to 344 passes**. [Nine files gained passes and two
lost them](http-changes.tsv). The XHR check received an extra cookie and
the worker cache check missed a heuristic 204 reuse. Both files passed
on both builds with `--fresh-context` (1/1 and 17/17 assertions).
The grouped losses remain in the totals.

The [paired loopback test](../test/loopback-http.mjs) alternated
14 measured batches of 60 no-store requests after two warm-ups.
The old compact host reused its open socket and took 134.86 ms per
batch at the median. The new one opened 840 sockets and took 178.56 ms.
A preliminary run measured 105.5 and 113.5 ms. The machine was busy
and the timing gap varied. The connection count was consistent.
[Issue #110](https://github.com/mewhhaha/goose-surf/issues/110) led
to the [reuse measurements](#http-connection-reuse) above.

### URL and WebSocket controls

For [#35](https://github.com/mewhhaha/goose-surf/issues/35), both hosts
passed **6/10** [pinned files](url-socket.tsv) at `9283fd7`. Chromium 159
passed 5/10. The extra Goose pass was the international domain name
suite, with 2,676/2,676 assertions against Chromium's 2,627. Both
form decoding files passed 105/105 and both WebSocket interface
files passed 62/62 on all three browsers.

Four files need proxy auto-configuration (PAC) for the permitted-port
control. Each passed all 83 blocked-port assertions in each browser.
Only the control for a synthetic host failed. All four files still
count as failures. The separate `socketPorts` check in the
[feature suite](../test/playwright-features.mjs) uses a real loopback
HTTP server and a Unicode WebSocket echo in the document and a worker.
It also checks an international domain, duplicate parameter order, a
malformed UTF-8 sequence, port zero and a blocked port with a live listener. Fetch rejects with TypeError
and WebSocket reports an error followed by an unclean 1006 close.
Both hosts and Chromium passed these checks. The listener saw zero
connections. The native origin checks also passed.

```sh
KS_HOST=out/ks-serve node test/playwright-features.mjs websocket socketPorts
node test/playwright-features.mjs websocket socketPorts
node test/playwright-features.mjs --chromium websocket socketPorts
```

### Cache API across documents and workers

For [#109](https://github.com/mewhhaha/goose-surf/issues/109), the
[Cache API selection](cache-storage.tsv) rose from **7/26 to 26/26 files**
and from 170 to 311 passing assertions on Node at `e69564d`. Chromium 159
passed 19 files and 299 assertions on the same fixtures. Its partition test
timed out. The other six failures cover a nested worker, sandboxed frames
and Vary matching. These are first attempts on the pinned WPT checkout
with five workers and a 31 s timeout. Only two abort files belong to the
usual scorecard. The other 24 are supplemental. We used the Node host
for HTTPS and checked both hosts over loopback.

The [lifetime test](../test/cache-lifetime.mjs) passed on native, Node
and Chromium. A second tab and a reloaded page read the original binary
body, custom headers and status. A worker copied it to another key.
Other origins and contexts stayed separate. Aborting the original request
left the stored key usable. Clearing by origin and by storage key left
the HTTP cache warm. Clearing the HTTP cache preserved Cache API data.

Each checkpoint below follows repeated writes of distinct 64 KiB bodies
to one key. Another tab checked the entry count, length and final two
bytes every 20 writes. These runs used ordinary garbage collection.

| Browser tree PSS in KiB | Write 100 | 200 | 300 | 400 | Context closed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Native | 32,345 | 32,482 | 32,145 | 32,027 | 14,923 |
| Node | 78,532 | 80,529 | 83,470 | 83,483 | 66,683 |

During development even constructing a response from bytes without storing
it retained temporary strings. The byte bindings now return collectable
strings and keep the collector's list of candidates intact. In a separate
diagnostic with forced collection at writes 100 and 200, page heap use grew
from 51,773,025 to 96,068,171 bytes before the fix. On the compact build it
was 5,443,278 bytes at both checkpoints and again at writes 300 and 400.
This covers one workload in [#93](https://github.com/mewhhaha/goose-surf/issues/93).

The [quota check](../test/cache-quota.mjs) covers atomic failure of an
oversized batch and reclamation after the last owner releases a deleted
cache. [Storage limits](../CDP.md) include a 32 MiB logical budget per
context, in-memory persistence and an approximation of the top-level site.
A future host-side body store could avoid base64 copies and preserve opaque
bodies for offline replay. It would also need lifetime and access checks
for each response handle. No such replay is claimed here.

The [20 response-blocking checks](cache-storage-orb.tsv) kept the same
status and passing assertion count for every file. Goose passed 14 files
and Chromium 10. Goose still has failures for image types, an encoded
script and two missing-type cases, a ping timeout and an HLS prerequisite
error. The missing-type fixture references `text.ttf`, absent from this
checkout. All six remain visible in the results.

### Nested workers and script requests

For [#24](https://github.com/mewhhaha/goose-surf/issues/24), both Goose hosts
at `e69564d` passed **23/24 worker cases** and **15/16 request-event cases**
in [pinned Playwright](worker-requests.tsv). Four alpha failures and two
of the three alpha skips now pass. The iframe attribution and iframe
header checks require Chromium protocol versions 149 and 151 respectively.
The remaining worker skip is Playwright's Chromium redirect `fixme`.
The unrelated 204 request case also stays skipped.

The [worker lifetime check](../test/worker-lifetime.mjs) ran the redirect
independently. All three browsers executed the final script. Native and
Node exposed the original request, linked redirect, final header and
response body. Chromium 159 exposed only the first URL. The pinned skip
remains a skip. The [nested worker check](../test/playwright-features.mjs)
also intercepted a relative fetch after a redirect, attributed it to the
owning iframe and verified teardown on navigation.

Both hosts and Chromium passed the 40-registration lifecycle run. A worker
created offline could read a sibling's object URL. Both workers rejected
HTTP while offline, and the reader fetched successfully after reconnection.
Both Goose process trees went from two children to four with the workers
and back to two on reload. Terminating a worker during either a finite
or indefinite wait also returned to two. Closing the page left one
engine parent.

### Response status and navigation events

For [#26](https://github.com/mewhhaha/goose-surf/issues/26), both hosts
passed **83/87** [Playwright cases](navigation-events.tsv) on the compact
`e69564d` engine. The three original failures passed, including bad
certificates with and without a redirect. Two file URL navigations
remain blocked by the [loading policy](loading-policy.md). Playwright
marks two cases as Chromium `fixme`. Both remain skipped.

The original grouped run passed 82/87 on each host. An earlier case set
a 2 ms timeout on the shared browser context. The navigation replacement
test then timed out on both hosts but passed on both in isolation. The
[runner](../test/playwright-suite.mjs) now resets both context timeout
defaults before creating each test page. This is a fixture change.
All explicit timeout tests and all 82 prior passes held. Creating a fresh
context per case could also isolate other state, but would change how the
upstream CDP fixture shares its default context.

The separate [requestCompletion check](../test/playwright-features.mjs)
passed on both hosts and Chromium 159. It counted one completion for a
204 fetch and for each redirect hop, and one failure for a refused
connection and a fetch canceled by navigation. The canceled fetch resolved
its pending response to null. Both Goose hosts also reported one failure
for a file URL. The two skipped cases stay outside the pass count.

The [eight original WPT files](response-status.tsv) passed 4/8 on native,
6/8 on Node and 3/8 on Chromium. Both hosts passed the interim response
and duplicate length files in a window and worker. The two HTTP/2 files
ran against the pinned server with `--no-h2`. All three browsers saw
the HTTP/1 reason phrase `OMG`. The [separate TLS run](#native-http-headers-and-framing) verifies HTTP/2.

Native still failed 14 of 36 length checks and 5 of 16 status checks.
These include repeated comma-separated lengths and status codes below
100. Node passed both files. The [later transport change](#native-http-headers-and-framing) cleared both files.

### HTTP cache and reloads

For [#30](https://github.com/mewhhaha/goose-surf/issues/30), both Goose hosts
passed all **29** Playwright `page-network-request.spec.ts` tests, including
the original reload failure. The [wire and lifetime test](../test/cache-lifetime.mjs)
also passed on both hosts and Chromium 159. Each sent 100 conditional
requests after the first page load. Every 304 delivered an effective 200
with the original title and body headers and the latest visit count.
The fresh subresource took one server request across all reloads.

| [Original WPT cases](http-cache.tsv) | Pass | Fail | Timeout | Unrun |
| --- | ---: | ---: | ---: | ---: |
| Native at `136b723` | 27 | 2 | 3 | 2 |
| Native at `b2c8b3b` | 28 | 4 | 0 | 2 |
| Node | 30 | 4 | 0 | 0 |
| Chromium 159 | 21 | 13 | 0 | 0 |

The three timeouts repeated with one worker. The native host delivered
the first 206 body but stalled on the next range request. Its byte buffer
lacked the slice operation for cached ranges and the allocation operation
for empty 504 responses. With both implemented, native agrees with Node
on all 32 HTTP files. Native omitted two HTTPS abort tests. Both passed
on Node. The loopback test also checks that a stored request stays usable
after abort, clearing leaves script-managed responses intact, bypass
visits the server twice and closing the context discards its HTTP cache.

The [separate Cache API check](https://github.com/mewhhaha/goose-surf/issues/109)
found a lifetime gap at `b2c8b3b`. Only the original document read the
value it wrote on that build. Chromium also returned it after reload and in a second tab of
the same origin. All three kept a new browser context empty.

Four WPT files remain red on both hosts and Chromium. Each pair covers
the same test in a document and a worker.

- [POST and PATCH](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/fetch/http-cache/post-patch.any.js)
  supply the cacheable body `abc`. On the following GET the
  [helper](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/fetch/http-cache/http-cache.js#L193-L204)
  requires the default UUID. Goose reused `abc`. In the loopback check
  Goose made one request per method and Chromium made two.
- The [partial response fixture](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/fetch/http-cache/partial.any.js#L187-L205)
  asks for the last five bytes and returns the first five without
  a validator. It expects a later full GET to request only `bytes=5-`.
  Goose requests the whole representation. In a separate check the
  resource changed between reads and all browsers returned the new
  ten bytes intact. Goose also served a binary slice containing zero,
  128 and 255 from a cached response with no second server visit.
  Combining validated partial responses remains unsupported.

| Browser tree PSS in KiB | Reload 20 | 40 | 60 | 80 | 100 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Native | 16,648 | 16,476 | 14,776 | 13,491 | 13,725 |
| Node | 69,363 | 71,403 | 71,667 | 72,235 | 73,275 |

These samples cover the whole process tree. Node grew by 3,912 KiB
between the first and last samples. They do not isolate cache allocation.
See [cache limits and lifetime](../CDP.md#screencast-behavior).
Use column one of the TSV with the [WPT settings](#blob-urls-and-streams).
Run `node test/cache-lifetime.mjs` with the same host selection or
`--chromium` for the local server checks.

### Blob URLs and streams

At [`16f9f19`](https://github.com/mewhhaha/goose-surf/commit/16f9f191d3df6ec2173b11aea5ee0c3dba174609),
both hosts passed all [22 original WPT files](blob-stream-checks.tsv)
on the first attempt. Native used two loopback sites. To reproduce,
select the paths from column two for the issue, pass the JSON array
as `TESTS` to `node test/wpt-suite.mjs --list` and set `ONCE=1`,
`WORKERS=5`, `TIMEOUT=31000` and `VERIFY_MANIFEST=1`. Set `KS_HOST` to the
packaged server and `WPT_LOOPBACK_SITES=1` for native, leave both unset
for Node or add `--chromium` for Chromium 159.

| Issue | Native before | Native after | Node before | Node after | Chromium 159 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [#32 Blob and File](https://github.com/mewhhaha/goose-surf/issues/32) | 10/10 | 10/10 | 10/10 | 10/10 | 9/10 |
| [#33 Streams](https://github.com/mewhhaha/goose-surf/issues/33) | 10/12 | 12/12 | 10/12 | 12/12 | 6/12 |

The Blob cases cover constructor conversion order, slices, receiver
errors, object URLs and byte ranges in both a page and a worker.
Chromium returned `invalid` for a malformed Blob content type where
the fixture expected an empty header. In the new `blobAcrossTabs`
check, the second tab received HTTP 206 with bytes 5 and 131 for
`bytes=1-2` of a four-byte Blob. Reads failed with `TypeError` after
revocation and after closing the owner of another URL.

Playwright’s `should intercept blob url requests` is WebKit-only.
It remains skipped. In a separate routing probe, both native Goose
and Chromium delivered the range without invoking a `blob:**` route.

The two stream failures at `b35341a` were the same conversion in window
and worker contexts. [Streams](https://streams.spec.whatwg.org/#rs-from)
uses the [Web IDL async sequence conversion](https://webidl.spec.whatwg.org/#es-async-sequence).
Goose now rejects primitive inputs before looking up an iterator.
The pinned cases also exercise independent byte stream branches,
minimum reads, iterator cleanup, transform errors and backpressure.
Chromium 159 lacks `ReadableStream.from` in this run and also differs
on async iterator properties and transform termination in both contexts.

Run these [feature checks](../test/playwright-features.mjs) with the
native host, Node or `--chromium`. All six passed on all three.
Both Goose hosts passed all 328 feature checks. The [offline fetch
fixture](../test-engine-fetch.mjs) also passed.

```sh
node test/playwright-features.mjs blobAcrossTabs workerObjectURLs \
  imageTextLifetime cssImageLifetime uploadStream httpStream
```

### JavaScript resource management

At [`17583a5`](https://github.com/mewhhaha/goose-surf/commit/17583a54752aa64b07cd36f18e39644b7d7e0fe7)
the interpreter rejects reads and assignments before a resource is initialized.
A closure created in the iterable expression keeps its original binding.
The parser also rejects invalid patterns, redeclarations and declarations
directly inside switch clauses.

| Pinned Test262 selection | Before | After |
| --- | ---: | ---: |
| 178 standalone scripts, with strict and non-strict variants as applicable | 280/350 | 350/350 |
| 12 browser modules on native | 11/12 | 12/12 |

The Node host also passed all 12 modules. The [runner](../test/resource-management.mjs)
checks negative cases for the specified exception and waits for async
completion. The standalone VM matched 418 Node results, including the
[disposal fixtures](../fixtures/js/using.js). Both hosts passed all
98 Playwright page evaluations, including the original `using` case,
and 327 feature checks. The [collection check](../test-engine-gc.py)
confirmed all 128 resource objects became unreachable after disposal,
half on return and half on exceptions.

Use a full build and the [pinned Test262 tree](https://github.com/mewhhaha/scriptw/tree/feba3add9e5c6956027c5bf699adc8099688bf70/test262/vendor/test262).
For each host, repeat the last two commands with `KS_HOST=out/ks-serve`
and with `KS_HOST` unset.

```sh
python3 test-js-engine.py
python3 test-engine-gc.py
python3 tools/javascript-checks.py ../scriptw/test262/vendor/test262
node test/resource-management.mjs ../scriptw/test262/vendor/test262
WORKERS=4 TIMEOUT=30000 node test/playwright-suite.mjs --list page-evaluate.spec.ts
```

All 2,569 selected synchronous built-in scripts passed at the pinned
revision. The original 1,727-file list was never saved, so its 61 misses
cannot be matched individually. In the [newer tree](https://github.com/mewhhaha/scriptw/tree/1f3cce9d55de0d0cc909190596214459f82c3b05/test262/vendor/test262),
both the preceding engine and the updated one passed 2,575 of 2,587.
Node 24.19.0 also failed the 12 RegExp scripts listed in
[#107](https://github.com/mewhhaha/goose-surf/issues/107).

### Unicode Sets and buffer assertions

At [`be4b36d`](https://github.com/mewhhaha/goose-surf/commit/be4b36d6d2f4ed24d2d2afdac6344aef5f88fcf1),
the standalone interpreter kept all **2,569 pinned passes**. Its newer
selection improved from 2,575 to **2,579 of 2,587** by default. All four
Unicode Sets files now pass. For example, the long s (`ſ`) folds to
`s`, so `/[^\p{ASCII}]/iv.test("ſ")` returns false. The engine includes
case equivalents before complementing, intersecting or subtracting sets.

The [pinned grammar test](https://github.com/mewhhaha/scriptw/blob/feba3add9e5c6956027c5bf699adc8099688bf70/test262/vendor/test262/test/built-ins/RegExp/unicode_restricted_identity_escape_alpha.js)
requires a syntax error for `\A`, `\z` and `\Z` in Unicode mode.
The [newer test](https://github.com/mewhhaha/scriptw/blob/1f3cce9d55de0d0cc909190596214459f82c3b05/test262/vendor/test262/test/built-ins/RegExp/unicode_restricted_identity_escape_alpha.js)
allows them. Eight files require these buffer assertions. Chromium 159
and the default browser reject them. Both passed the same six of
[14 focused files](regexp-checks.tsv), including the two quantifier
checks. Both browser hosts passed all 327 feature checks.

To run the newer selection with buffer assertions enabled, use

```sh
python3 tools/javascript-checks.py ../scriptw/test262/vendor/test262 --regexp-buffer-boundaries
```

This opt-in run passed **2,587 of 2,587**. The flag is available on
`out/es` and on `out/ks-engine --regexp-buffer-boundaries out/assets`
for direct page tests. The latter passed all 14 focused files. Legacy
escapes outside Unicode mode still match their literal letters. Normal
browser sessions use the pinned syntax.

## Rechecking 18 groups

We selected issues whose original WPT cases passed in alpha 2 or the later
[rendering run](rendering-comparison.tsv), excluding those with outstanding
Playwright cases in alpha 2. In [the first run by file](issue-rechecks.tsv),
the Node host at `47938b7` passed **385 of 386**. Only the quirks-mode
underline test in #39 missed its reference. A reference image can fail
without a failed JavaScript assertion.

| Issue | WPT files passed |
| --- | ---: |
| [#25](https://github.com/mewhhaha/goose-surf/issues/25) | 10/10 |
| [#34](https://github.com/mewhhaha/goose-surf/issues/34) | 4/4 |
| [#38](https://github.com/mewhhaha/goose-surf/issues/38) | 6/6 |
| [#39](https://github.com/mewhhaha/goose-surf/issues/39) | 47/48 |
| [#41](https://github.com/mewhhaha/goose-surf/issues/41) | 10/10 |
| [#43](https://github.com/mewhhaha/goose-surf/issues/43) | 12/12 |
| [#46](https://github.com/mewhhaha/goose-surf/issues/46) | 18/18 |
| [#47](https://github.com/mewhhaha/goose-surf/issues/47) | 37/37 |
| [#49](https://github.com/mewhhaha/goose-surf/issues/49) | 13/13 |
| [#51](https://github.com/mewhhaha/goose-surf/issues/51) | 23/23 |
| [#56](https://github.com/mewhhaha/goose-surf/issues/56) | 31/31 |
| [#59](https://github.com/mewhhaha/goose-surf/issues/59) | 35/35 |
| [#60](https://github.com/mewhhaha/goose-surf/issues/60) | 15/15 |
| [#61](https://github.com/mewhhaha/goose-surf/issues/61) | 33/33 |
| [#62](https://github.com/mewhhaha/goose-surf/issues/62) | 28/28 |
| [#71](https://github.com/mewhhaha/goose-surf/issues/71) | 8/8 |
| [#79](https://github.com/mewhhaha/goose-surf/issues/79) | 22/22 |
| [#81](https://github.com/mewhhaha/goose-surf/issues/81) | 33/33 |

For a repeat, save the second column of the TSV without its header as a
JSON array of paths. Use the [pinned setup](../ROADMAP.md#animation-checks)
and run from the project root.

```sh
TESTS=out/paths.json RESULTS=out/issue-rechecks.json VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000 node test/wpt-suite.mjs --list
```

## Table decoration

At `5c3abb9` the Node host passed **386/386** on the same list. The last
column in [the rerun](issue-rechecks.tsv) records those results. For
[#39](https://github.com/mewhhaha/goose-surf/issues/39), both the native
and Node hosts passed **48/48** original files, including all 15 anonymous
table cases. The [wider check](table-rechecks.tsv) went from 401 to
**403/403**. Chromium 159 passed 349 against its own WPT references.
Use the command above with the first column for the wider check.

A block can split an inline element into fragments. Its anonymous middle
block still belongs to the inline element for text decoration. The old
painter skipped that block, losing the underline on a CSS table. The
quirks rule for an HTML table still applies. Compared with Goose's own
references, the number of differing pixels went from 162 to zero in
quirks mode and 324 to zero in standards mode. Chromium passed standards
mode and differed by 372 pixels in quirks mode.

A diagnostic build traced a row group containing text and a span. It
created one row and one cell. A standalone row with text on either side
of an explicit cell acquired a table and two flanking cells. Both PNGs
matched the same layouts with explicit wrappers. All 12 [local table
fixtures](../test-engine-table.mjs) matched Chromium in geometry and RGB,
including column widths and collapsed borders. All 28 layout suites passed.

## Flexbox images in print

For [#38](https://github.com/mewhhaha/goose-surf/issues/38) all six
original files passed, including 180 flex basis interpolation checks.
With automatic, 400 px and 200 px container widths, both browsers kept
`calc(0% + 10px)` and used 10 px. For `calc(25% + 10px)` both kept the
percentage and used 206, 110 and 60 px respectively.

The vertical flexbox WPT checks only for a nonblank screen. Printing
the same document exposed a missing foreground image. The PDF painter
now uses the same CSS replacement image path as the screen. In both
browsers the loaded image measured 16 by 16 CSS pixels at (24, 54.4375)
before and after printing. One early Goose sample saw the default
300 by 150 size before decoding. We checked again after the image loaded.
At 96 dpi the previously blank PDF showed ink starting at (24, 55) in
Goose and (23, 54) in Chromium. Both ended at (39, 69) inclusive.

The [print check](../test/print-checks.mjs) also samples a translucent
replacement image with background printing on and off. The old build
returned white. Both browsers now return pink in both modes. Goose
matched all 15 print references and the expected mismatch, with 177/180
wider page checks, 11/11 content checks and 337 PDFs checked with qpdf.

## Sticky offsets and scrolling

For [#41](https://github.com/mewhhaha/goose-surf/issues/41), both Goose
hosts at `19cfcdb` passed all 10 original files, including all three
expected by Kitesurf. [All 100 first attempts](sticky-rechecks.tsv)
passed on each host. Chromium 159 passed 91. Use the first column with
the WPT command above. Each browser runs the original assertions or
compares its own renderings of the test and reference pages.

| Original Kitesurf pass | Goose Surf | Chromium 159 |
| --- | --- | --- |
| Fractional table edges | Matched reference | 44 pixels differed |
| Reset after input | Scrolled to 0 px | Stayed at 210 px |
| Reveal input inside stuck header | Preserved offset | Moved 100 px |

The sticky table row, footer and three cell cases passed in all three
runs. Ten [overflow fixtures](../test-engine-overflow-scroll.mjs) also
matched Chromium in geometry and every RGB pixel.

The [two-axis check](../test/playwright-features.mjs) starts the sticky
box at (59, 41) and tests each axis separately before combining them.
Both Goose hosts and Chromium scrolled to (409, 483) for a target at
(420, 490) with 11 px left and 7 px top scroll padding. The sticky box
stayed at (15, 12) through focus and a second request to reveal the
visible target. Resetting the scroll restored its original position.
Run `node test/playwright-features.mjs stickyOffsets` with and without
`--chromium`. The native feature run also passed `scrolling`,
`logicalScrollMargins` and `smoothScrolling`. See the [nested scroll
comparison](smooth-scroll-checks.tsv) for the earlier independent checks.

## Anchor positioning

[#43](https://github.com/mewhhaha/goose-surf/issues/43) remains open.
All 12 original WPT files passed, including three expected by Kitesurf.
We added 15 files from the same WPT checkout to check animation,
invalidation and shadow roots. On those 27 files, Goose improved from
17 to **24** at `19cfcdb`. Chromium 159 passed 26. The [wider selection](anchor-rechecks.tsv)
also includes CSS Animations, transitions and interpolation. It went
from 189 to **196/200** on native Goose. The Node host also passed 196.
All seven gains are additional WPT files outside Kitesurf's selection.
The 184 passes among the 185 originally selected files held steady.
Chromium passed 197. Use the first column with the WPT command above.

Four animation tests gained a pass by resolving both endpoint lengths
during layout. Three more passed after scope lookup followed slots and
used the tree that declared each name. The [browser check](../test/playwright-features.mjs)
compares stylesheet edits with fresh layouts. It also samples a paused
animation as the anchor is added and removed. Run it with
`node test/playwright-features.mjs anchorInvalidation` and add
`--chromium` for the reference. Both Goose hosts and Chromium measured
60, 70 and 80 px. The old build jumped from 60 to 80 at the midpoint.

At `776df40` both Goose hosts passed **26/27** anchor files and **198/200**
on the wider selection. The two gains were `base-style-invalidation.html`
and `last-successful-animation.html`. Two files still fail in Goose.

- `anchor-name-in-shadow.html` expects the shadow child to use a fallback
  instead of the host's anchor. `anchor-name-shadow-higher-tree.html`
  expects a shadow child to use the host's anchor. Goose passed the
  latter, Chromium the former. Both outcomes remain in the table.
- Both browsers failed the Web Animations IDL check for the type of
  `document.timeline.currentTime`. That file is outside the 27 anchor cases.

### Position areas and fallbacks

The original [142-file set](position-area.tsv) includes 23 files in Kitesurf's
selection and 119 additional files from the same WPT checkout. It
overlaps the 200-file set above by 38 files. Run the first column with
the WPT command above. Each browser uses WPT assertions and renders
its own reference pages.

| Build | Files passed | Passing subtests |
| --- | ---: | ---: |
| Native Goose `19cfcdb` | 54/142 | 3,444 |
| Native Goose `776df40` | 112/142 | 3,761 |
| Node-hosted Goose `776df40` | 112/142 | 3,761 |
| Chromium 159 | 134/142 | 3,799 |

All 54 baseline passes held. Both Goose hosts passed the same files,
including all 23 in Kitesurf's selection. Goose and Chromium passed 104
in common. The 30 Goose failures at `776df40` included pseudo-element insets,
scrolling and fallback order. Chromium missed eight files that Goose
passed, including the other shadow scope expectation and six viewport
overflow references.

Each placement now measures the candidate against the area available
on that side of the anchor. The last displayed choice survives a
temporary geometry read between animation frames. Run
`node test/playwright-features.mjs anchorFallback` with and without
`--chromium`. In a 300 px container the panel's top moved from 120 to
15 px during the read, returned to 140 px when neither side fit, and
settled at 15 px when the top had space again. Both Goose hosts and
Chromium agreed. The old build returned zero throughout.

The separate 2,808-file rendering run repeated all 2,764 passes and
44 non-passes from the previous run. All 28 layout suites and 618
retained frame comparisons passed. Print held at 177/180 page checks,
11/11 content checks, 15/15 exact reference matches and one expected
difference. All 337 PDFs passed qpdf.

### Generated elements and popover anchors

We added 49 files on anchor centering, generated elements and popovers
to the [positioning results](position-area.tsv). The 56-file focused
selection overlaps the original 142 files by seven. A dash in the
older columns means the file was outside that run.

| Selection | Native `4b60983` | Native `ee963d2` | Node `ee963d2` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| Original 142 | 112 | 119 | 119 | 134 |
| Focused 56 | 19 | 56 | 56 | 56 |
| Combined 191 | 130 | 168 | 168 | 183 |

All 130 prior passes held. Both Goose hosts agreed on every file.
Goose and Chromium passed 160 in common. Goose missed 23 files and
Chromium missed eight, all listed individually. The 200-file animation
and anchor check stayed at 198 passes on both Goose hosts.

Generated boxes now report the insets used by layout. A backdrop has
its own transition state and fallback selection. A popover can follow
the element that opened it. With a nested popover, Goose and Chromium
both painted the left edge at 152 px, but Goose originally reported
50 px to script by subtracting an ancestor's offset. The corrected
`offsetParent` is null, so `offsetLeft` reports 152 px.

Run `node test/playwright-features.mjs anchorInvoker` and add
`--chromium` for the reference. The panel moved from 90 to 115 px as
its button moved, then to 250 px when a different button opened it.
Both Goose hosts and Chromium agreed on the coordinates and the offset
parent in all three states.

The Node host repeated the previous result on every file of the
2,808-file rendering comparison. The native build passed 319 feature
checks, 28 layout suites and 618 retained frame comparisons. The
[page checks](print-page-checks.tsv) held at 177/180. All 11 independent
content checks passed and all 337 PDFs passed `qpdf --check`.

### Fallback sizing and redisplay

At `f6b3f53`, both Goose hosts passed **179/191** [positioning files](position-area.tsv),
up from 168. All previous passes held. Both hosts passed the same 130
of the original 142 files and all 56 focused cases. Chromium 159 passed
183/191. The browsers passed 171 files in common. The 12 Goose misses
and eight Chromium misses are separate sets. Issue #43 remains open for
the shadow-tree disagreement, position areas, scrolling, multicolumn
layout, fallback ordering, transitions and the cascade.

Eleven files gained a pass. Each candidate now resolves variables and
its default anchor in scope, checks the space between insets and applies
its own size limits. Script can read the winning dimensions. A box keeps
its successful position across scrolls but loses it after a frame in
which the box was absent.

Run `node test/playwright-features.mjs anchorConstraints` with the native
host, the Node host or `--chromium`. All three reported a computed width
of 120 px and a rendered width of 40 px for the constrained fallback.
After the containing block grew, the redisplayed box returned to its
original position while the other box kept its fallback.

Both hosts retained 198/200 on [animations and anchors](anchor-rechecks.tsv).
The Node host repeated all 2,808 individual rendering outcomes, including
44 misses. The native run passed 320 feature checks, 28 layout suites
and 618 retained frame comparisons. [Print](print-page-checks.tsv)
held at 177/180 with all 11 content checks and 337 PDF checks passing.

## WebAssembly imports

For [#81](https://github.com/mewhhaha/goose-surf/issues/81) all 33 files
ran through 155 passing subtests. The 28 tentative ES module files include
both window and worker versions of namespace identity, mutable globals,
cycles, reserved names, string imports and source-phase imports. All six
source-phase files passed. The other five files cover string built-ins,
constants and imports. Ordinary module instantiation and invalid module
checks also passed in the [feature suite](../test/playwright-features.mjs).

## Temporal and Intl

The compact Linux x64 package at `47938b7` passed all **1,353** selected
Intl scripts with the manifest pinned to Test262 `feba3add9`. This includes
all 66 Temporal and eight other Intl cases from [alpha 1](releases/v0.1.0-alpha.1/intl-remaining.tsv).
See the [earlier two-package and Chromium comparison](../ROADMAP.md#intl-results-at-5b59874).
This selection exercises Temporal through Intl. It does not cover every
standalone Temporal API.

For [#84](https://github.com/mewhhaha/goose-surf/issues/84), the
`temporalIntl` check verifies distinct Instant copies, nanosecond precision,
invalid fields, range errors, date and duration formatting. The copy
retains 123,456,789 fractional nanoseconds. Both Goose hosts and Chromium
159 passed. The check for calendars no longer supported in Goose runs only
on the Goose hosts.

We rebuilt the same revision without `src/web/1-z-temporal.js` in the
bundle, keeping the shared Intl adapter. Only the engine and its web seal
differed. Including the module added **16,384 installed bytes** to the
14,221,250-byte control. In [48 alternating pairs](temporal-startup.json)
of fresh launches, the median startup difference was +0.08 ms. The middle
half ranged from −0.53 to +1.12 ms. The median paired difference through
the first screenshot was −0.01 ms. The sample does not establish a
consistent startup penalty.

## Typed arrays and WebAssembly decoding

We verified the alpha 1 Linux runtime against its [published manifest
hash](releases/v0.1.0-alpha.1/metrics.json). Each task ran on a fresh page
with rotating browser order. Times below are medians of 12 trials per
browser. CPU time and process-tree PSS are from the [first run](array-wasm-trials.json).
The [second run](array-wasm-repeat.json) repeated the same comparison.
The [full benchmark](https://github.com/mewhhaha/goose-surf/blob/e497c71/docs/benchmarks.md) ran separately under higher load.

| Task | Browser | Time (ms) | Repeat (ms) | CPU (ms) | PSS (MiB) |
| --- | --- | ---: | ---: | ---: | ---: |
| typedInputs | Alpha 1 | 4.82 | 5.24 | 4.24 | 17.52 |
| typedInputs | Goose 47938b7 | 2.80 | 3.13 | 2.46 | 21.56 |
| typedInputs | Chromium 159 | 5.47 | 5.14 | 6.21 | 181.47 |
| typedInputs | Kitesurf | 103.85 | 103.59 | 168.50 | 440.69 |
| wasmDecode | Alpha 1 | 7.52 | 7.69 | 6.76 | 19.56 |
| wasmDecode | Goose 47938b7 | 4.22 | 4.42 | 3.43 | 22.79 |
| wasmDecode | Chromium 159 | 3.93 | 3.89 | 4.26 | 177.43 |
| wasmDecode | Kitesurf | 97.81 | 96.65 | 127.89 | 446.37 |

The installed runtime grew from 12,172,046 to 14,237,634 bytes between
these builds. Both tasks used more memory than in alpha 1. The builds
differ in many features, so the package and memory changes cannot be
attributed to either optimization alone.

- **[#88](https://github.com/mewhhaha/goose-surf/issues/88)**. Goose built
  five 65,536-element arrays 2.67 ms faster than Chromium in the first
  run. The separate `typedInputs` check mutates each copy, verifies all
  five buffers and the source, and checks getter order on a sparse array.
- **[#89](https://github.com/mewhhaha/goose-surf/issues/89)**. Setup fell
  from 5.20 to 3.36 ms and decoding from 2.31 to 0.75 ms. Chromium took
  2.72 and 1.20 ms respectively. Goose still took **0.29 ms longer**
  overall in the first run and 0.54 ms longer in the repeat. The original
  timer includes setup. Every trial checks a rolling hash over 262,144
  decoded words and the final sum. `wasmCalls` grows memory through
  different imports in two instances of one compiled module.

The following checks passed on native Goose, Node-hosted Goose and
Chromium 159. Use the same dependencies as the [local benchmarks](benchmarks.md).

```sh
KS_HOST=out/ks-serve node test/playwright-features.mjs typedInputs temporalIntl wasmCalls wasmValidation
KS_HOST= node test/playwright-features.mjs typedInputs temporalIntl wasmCalls wasmValidation
node test/playwright-features.mjs --chromium typedInputs temporalIntl wasmCalls wasmValidation
```

## Dialogs and Web IDL

Both Goose hosts at `19cfcdb` passed every original file for
[#71](https://github.com/mewhhaha/goose-surf/issues/71) and
[#79](https://github.com/mewhhaha/goose-surf/issues/79).
[First attempts by file](dialog-idl-rechecks.tsv) include the seven
additional IDL samples. Use the first column with the WPT command above.

| Group | Native | Node host | Chromium 159 | Passing subtests per Goose host |
| --- | ---: | ---: | ---: | ---: |
| Dialog, popover and interest target | 8/8 | 8/8 | 6/8 | 1,480 |
| Web IDL bindings | 22/22 | 22/22 | 15/22 | 483 |

The [feature checks](../test/playwright-features.mjs) run with
`node test/playwright-features.mjs nestedTopLayer popoverOverlay receiverConversionOrder`.
Both Goose hosts and Chromium agreed on these checks.

- Closing a modal inside a frame returned focus to the child button.
  Closing its parent returned focus to the outer launcher. Activating a
  second popover dismissed the first. The overlay check also covers
  removal during transition. Chromium failed two of the three iframe
  Escape sequences in WPT. Both tentative interest target files passed
  in all three runs.
- The input setter and two inherited methods rejected incompatible
  receivers before converting arguments. The cross-realm call threw
  the other window's TypeError. The valid call converted namespace,
  name and value in order. The checks include prototype ownership and
  preservation of an ordinary object's getter. Sequence conversion
  finished, and all legacy property and observable array files passed.

[DOM issue #67](https://github.com/mewhhaha/goose-surf/issues/67) stays
open. The window IDL file reported 162 failing assertions on both Goose
hosts, including a missing receiver check for `NodeList.item`. Chromium
reported 31. The `/dom/idlharness.any.html` entry timed out on all three
runs without reporting assertions. The pinned source targets workers
only. Its worker entry passed, as did both IndexedDB files and the
File API worker. The native runner excludes HTTPS, so only Node-hosted
Goose and Chromium ran the Cookie Store worker sample. Both passed.

### DOM window IDL failures by interface

[Grouped failures for #67](dom-window-idl.tsv) compare the same 1,984
assertions on each browser. The two Goose hosts failed the same 162
assertions. All 31 Chromium failures also failed in Goose. Thirty of
those shared failures concern XSLTProcessor, including stringification.
The other one checks the ProcessingInstruction constructor's length.

Of the 131 cases that only Goose missed, 72 expected a JavaScript
exception. Document accounts for 32 of those. For example, the
`implementation` getter reads its cache before checking whether its
receiver is a document. Fixing invalid receivers and missing arguments
can address several interfaces. The missing ProcessingInstruction and
NodeRange members require separate implementations.

## IndexedDB and Cookie Store

For [#34](https://github.com/mewhhaha/goose-surf/issues/34) at `776df40`,
Node-hosted Goose and Chromium passed [all four files](storage-rechecks.tsv)
with 520 subtests each. Native Goose ran both IndexedDB files and passed
414 subtests. The native runner excludes the two HTTPS Cookie Store files.

The [feature checks](../test/playwright-features.mjs) exercise
`indexedStorage`, `clearIndexedStorage`, `storageProtocol`, `fixtureStorage`
and `storageContexts`. Both Goose hosts passed all five. Chromium also
passed the two IndexedDB checks. Clearing by origin and by storage key
emptied both tabs sharing that origin. A different origin, a different
context and the selected tab's session storage retained their data.
The protocol check observed add, update, remove and clear notifications.
The fixture check replaced cookie and local storage state on existing
pages and rejected invalid batches. See [storage behavior](../CDP.md#storage-behavior)
for supported stores and lifetime.

We also served the original Field Notebook HTML, CSS and JavaScript from
`../me/services/contact-notebook` on loopback. On a fresh page we filled
`#note` with `Goose Surf • save & restore`, waited for the saved status
and read the draft from `contact-sheet-notebook`. After a reload the
editor and database still contained the same text and the database
revision was still 2 in native Goose, Node-hosted Goose and Chromium.
This external app is outside the bundled tests.

## Computed colors and gradient pixels

At [`6c300d3`](https://github.com/mewhhaha/goose-surf/commit/6c300d3246217e46ed349ace875c5a60425d67a6),
both hosts passed **139 of 143** [color and gradient files](color-checks.tsv).
Every previous native pass held. The Chromium column counts passes against
the same WPT assertions and reference images. A direct pixel comparison
with Chromium follows separately.

| First attempts | Native at `8b95c8f` | Native | Node | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| [#53](https://github.com/mewhhaha/goose-surf/issues/53) original files | 9/10 | 9/10 | 9/10 | 4/10 |
| Colors including the original ten | 46/52 | 48/52 | 48/52 | 38/52 |
| Gradients including six image sets | 71/91 | 91/91 | 91/91 | 90/91 |

The two original Kitesurf passes held. One test checked the computed
contrast color but missed a stale background on screen. Changing container
width from 10 to 100 and back to 10 pixels gave white, white, white.
[The resize check](../test/playwright-features.mjs) now gets white, black,
white in both computed style and the screenshot, even with two containers
resizing in opposite directions.

The two new color passes cover dark link colors and a relative color that
depends on `currentColor`. Typed OM retains the relative expression while
the renderer uses the resolved color. All 27 system color assertions, 678
missing-component assertions and 1,187 relative-color assertions passed.
Computed shadow, background, border and outline strings matched Chromium
for six inputs in each color scheme, including transparent mixes.

All 15 failing hue-direction files recovered. The renderer keeps the color
space and missing channels until it knows the neighboring stops. It bounds
calculated lengths before dividing by the gradient radius. This also fixes
`gradient-infinity-003.html`, which Chromium fails.

### Color reference disagreements

- The powerless-color file passes 568 of 570 assertions. Two mixes compute
  negative LCH or Oklch lightness. The first read matches. Reassigning the
  serialized value clamps lightness to zero as required by the pinned
  [literal color tests](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-color/parsing/color-computed-lab.html#L99-L139).
  The round-trip assertions expect it to stay negative. Chromium fails the
  file too, including other cases.
- Two tentative files accept `opacity: auto`. The pinned
  [invalid-value test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-color/parsing/opacity-invalid.html#L15)
  rejects it. Both engines reject it.
- Both engines return `rgba(0, 65, 198, 0.8)` for `Highlight` in light and
  dark mode. The support test requires a change. Both change `SelectedItem`.
- On the [direct comparison sheet](../tools/compare-gradients.mjs), 13 of
  14 rows differ by at most one byte per channel. A red-to-blue HSL gradient
  using the longer arc and a 25% hint has blue weight √0.5 at the center.
  Goose paints `#00ffd3`. Chromium's equivalent `color-mix()` agrees, but its
  gradient paints `#ffd300`. This remains visible in the Chromium run of
  `gradientInterpolation`.

### Missing channels at gradient edges

The [edge comparison](../tools/compare-gradients.mjs) draws **48 rows**.
It pairs an implied endpoint with the same color explicitly repeated.
The inputs cover RGB channels, Oklab, HSL hue and alpha at three positions
on both ends of a gradient. At `5181eca`, 28 rows matched Chromium within
one byte per channel. At `6c300d3`, **all 48** did. The tool reports raw
channel differences, including rounding.

For example, with `linear-gradient(to right in srgb, rgb(none 255 none) 60%, yellow)`
the old build painted green until the 60% stop. Chromium blends in the
missing red channel before reaching that stop. At the center Goose now
paints `#d5ff00` and Chromium paints `#d4ff00`. Explicitly repeating the
first color keeps that area green in both browsers.

### Measuring gradient rendering

The [paint profiler](../tools/profile-paint.mjs) alternates builds ten times per
fixture and checks every screenshot for stability and every RGB pixel for
agreement. The times below are medians for a fresh process, 640 × 360 layout,
paint, PNG encoding and the protocol reply. The baseline was an intermediate
build with correct hue direction but without row and column reuse. Both
builds produced identical pixels on all five inputs.

| Gradient | Before reuse | `5181eca` |
| --- | ---: | ---: |
| Horizontal HSL, longer arc | 69.68 ms | 26.73 ms |
| Vertical Oklab | 74.60 ms | 30.39 ms |
| Horizontal LCH | 82.38 ms | 37.53 ms |
| Diagonal Oklab | 79.98 ms | 79.95 ms |
| Horizontal legacy RGB | 33.32 ms | 31.90 ms |

Reusing converted rows and columns needs at most one visible row of
temporary storage. A longer-term option for diagonal gradients is to cache
equal projected distances. This would require more bookkeeping and could
change hard stops if distances were rounded. The potential gain is unmeasured.

Both hosts passed 349 feature checks. All 31 layout suites and 618
retained frames passed. Native print matched 15 page pairs and the
expected mismatch.

Node passed 2,764 of 2,808 screen files, exactly matching `0962493`.
The previous run at `5181eca` passed 2,765. The only difference was
[the font cache case](../ROADMAP.md#canvas-text-and-the-font-cache).
On cold runs, both native builds, the latest Node host and Chromium
failed it. Loading the font on the preceding page made it pass in all
four configurations. We kept the cold failure in the screen count.

Use the [pinned setup](../ROADMAP.md#animation-checks). The profiler accepts
two runtime directories and optional local HTML files. It exits unsuccessfully
on pixel changes. The Chromium comparison reports raw differences as JSON lines.

```sh
node tools/compare-gradients.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM" out
node tools/compare-gradients.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM" out --edges
node tools/profile-paint.mjs "$BASELINE_RUNTIME" out
tail -n +2 docs/color-checks.tsv | cut -f1 | python3 -c \
  'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/colors.json
export ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1 TESTS="$PWD/out/colors.json"
WPT_LOOPBACK_SITES=1 KS_HOST="$PWD/out/ks-serve" RESULTS=out/colors-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/colors-node.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/colors-chromium.json node test/wpt-suite.mjs --list --chromium
```

## CSS style maps and identifiers

On `8b95c8f`, the native and Node hosts each passed **68 of 72** [CSSOM and
syntax files](css-style-maps.tsv), up from 67 at `0962493`. Chromium 159
passed 57. All 67 previous passes held. Both Goose hosts also passed
345 feature checks, 15 print comparisons and the expected print mismatch.
All 23 offline filter comparisons with Chromium passed.

[Issue #52](https://github.com/mewhhaha/goose-surf/issues/52) originally
listed ten files. Goose passes six and Chromium passes one. Of the four
files Kitesurf expected to pass, Goose passes the color file. The other
three stop in the fixtures on all three runs. We kept each error in the
results and exercised the underlying operations separately.

| Original checks on both Goose hosts | Passed assertions | File result |
| --- | ---: | --- |
| Color, including `currentcolor` | 37/37 | PASS |
| Position visibility | 39/39 | PASS |
| Numeric conversions in a worker | 19/19 | PASS |
| Interleaved logical and physical declarations | 11/11 | PASS |
| CSSOM interfaces | 497/497 | PASS |
| Same-origin stylesheet access | 7/7 | PASS |
| Background and object position | 5 each before the exception | ERROR in each |
| Non-ASCII identifiers | 15 before the exception | ERROR |
| Property serialization | 696/697 | FAIL |

The broader run found that `StylePropertyMap.append()` rejected filter
functions before parsing them. Goose now joins the functions with spaces
and validates the combined declaration before writing it. The [append
fixture](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-typed-om/the-stylepropertymap/append-space-separated.tentative.html)
rose from four to eight passing assertions. Chromium passed four.
In direct inline and rule checks on both `filter` and `backdrop-filter`,
Goose preserved the existing chain after attempts to append a comma list,
`none`, `inherit` or a variable. Both browsers threw `TypeError` on
unrelated receivers for `get`, `set` and `append`.

### CSSOM reference disagreements

- The pinned [property helper](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-typed-om/the-stylepropertymap/properties/resources/testsuite.js#L480-L485)
  lacks a `<position>` entry. A direct comparison covered ten inputs per
  property, including invalid values, offsets and lists. Goose and Chromium
  agreed on all 20 computed strings. Specified map strings agreed on all
  ten background cases and five object cases, counting matching rejections.
  Chromium normalized object keywords and offsets to percentages and
  calculations. Goose retains the specified keywords. The [historical
  interface check](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-typed-om/historical.html)
  requires `CSSPositionValue` to be absent. Chromium exposes it.
- A missing comma joins the [two identifier ranges](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-syntax/non-ascii-codepoints.html)
  starting at U+203F and U+2070. In a separate diagnostic with the comma
  restored, Goose passed 57 of 58 checks and Chromium passed 35. Both
  stored the replacement character U+FFFD for the lone surrogate U+D800.
  The fixture expects the previous name to remain. Chromium also accepted
  characters in gaps between the ranges.
- The serialization test expects `outline-color: invert`. Both browsers
  reject it and pass both pinned invalid-outline files that require
  rejection. We retained the serialization failure.

Run `node test/playwright-features.mjs typedPositions identifierBoundaries`
on each host for the [direct checks](../test/playwright-features.mjs#L337).
Both pass on Goose. Running with `--chromium` shows the specified object
position and identifier differences. For WPT use the [path column](css-style-maps.tsv)
with the [suite commands](#size-containment-and-remembered-dimensions),
`ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1` and
`WPT_LOOPBACK_SITES=1` on native only.

## CSS random values

For [#49](https://github.com/mewhhaha/goose-surf/issues/49), both Goose
hosts at `776df40` passed [all 20 files](css-random-rechecks.tsv),
including the original 13. The 12 tentative files passed 426 subtests
and the other eight passed 97. Chromium 159 passed 10 of the 12 tentative
files and two of the other eight. Its eight misses included six
`random-item()` files plus computation and serialization of `random()`.

The [animation check](../test/playwright-features.mjs) uses a named
random value shared by two elements. Changing one input shifted its
margin by 50 px while preserving the other samples. Element-scoped
values also key the choice by element and pseudo-element. The keyframe
check verifies the range at each endpoint, repeatability when seeking,
the paused midpoint and interpolation at the running animation's
reported time. It passed on both Goose hosts and Chromium with
`node test/playwright-features.mjs randomAnimation` and the
`--chromium` option for the reference.

## Row filtering and replacement

We compared the [published alpha 1 Linux runtime](releases/v0.1.0-alpha.1/metrics.json)
with the compact native build at `4b60983`. The [first run](row-trials.json)
and [repeat](row-repeat.json) each used fresh pages and rotating browser
order. Each column gives the median of 12 trials. CPU time and browser
process tree PSS come from the first run.

| Task | Browser | Time (ms) | Repeat (ms) | CPU (ms) | PSS (MiB) |
| --- | --- | ---: | ---: | ---: | ---: |
| app | Alpha 1 | 13.87 | 14.03 | 12.96 | 25.52 |
| app | Goose 4b60983 | 5.42 | 5.51 | 4.55 | 20.92 |
| app | Chromium 159 | 6.04 | 5.63 | 6.49 | 176.67 |
| app | Kitesurf | 139.74 | 135.46 | 195.65 | 441.50 |
| dom | Alpha 1 | 10.27 | 10.07 | 9.39 | 21.36 |
| dom | Goose 4b60983 | 8.40 | 8.32 | 7.64 | 23.66 |
| dom | Chromium 159 | 7.77 | 7.53 | 8.03 | 179.30 |
| dom | Kitesurf | 189.43 | 189.44 | 254.87 | 459.44 |
| collections | Alpha 1 | 2.41 | 2.50 | 4.33 | 16.55 |
| collections | Goose 4b60983 | 2.56 | 3.12 | 4.60 | 20.78 |
| collections | Chromium 159 | 25.51 | 27.94 | 33.93 | 183.47 |
| collections | Kitesurf | 53.07 | 58.73 | 174.68 | 467.72 |

Filtering took 8.45 and 8.52 ms less than in alpha 1. Goose led Chromium
by 0.62 and 0.12 ms. Replacing rows took 1.87 and 1.75 ms less than in
alpha 1, but still trailed Chromium by **0.63 and 0.79 ms**.

Compared with alpha 1, collections took 0.15 and 0.62 ms longer. The
installed runtime grew from 12,172,046 to 14,258,114 bytes. PSS fell for
filtering and rose for replacement and collections. These releases differ
in many features. To isolate the cost of the new memory fix, we ran
[40 alternating trials](row-detach.json) per build on the same machine.
Between `776df40` and `4b60983`, filtering went from 5.30 to 5.25 ms,
replacement from 8.02 to 8.05 ms and collections from 2.58 to 2.55 ms.
We saw no clear speed change from the memory fix alone.

The [earlier full benchmark](https://github.com/mewhhaha/goose-surf/blob/d897fca/docs/benchmarks.md)
at `776df40` used fresh Chromium and Kitesurf trials under higher load.
Chromium led by 4.05 ms on filtering and Goose led by 3.53 ms on replacement.
Use the paired runs above to judge the change from alpha 1.

- [#86](https://github.com/mewhhaha/goose-surf/issues/86) checks 500 rows,
  checksum 400495, class `row active` and labels `Row 363:503` and
  `Row 100:304`. The additional test mutates the tree from filter and
  comparator callbacks. It checks the live list, stable ordering of ties,
  object identity and the order of observer records.
- [#87](https://github.com/mewhhaha/goose-surf/issues/87) checks 2,500
  children counted over five rounds and final text `Item 499Details`.
  Earlier changes [reused live lists and batched removals](https://github.com/mewhhaha/goose-surf/commit/5e465f9).
  The new change clears obsolete style indices on detachment and skips
  creating a temporary fragment when clearing all children.

On the old build (`776df40`), collecting after layout with a debugger
handle retained gave 729 nodes after two batches of 240 spans and 1,951
after 24 batches. On `4b60983` those counts were **487 and 487**. In the
64-batch follow-up, all 22 samples taken with fresh layout had 487 nodes.
When layout lagged, the previous frame could still hold one batch of
480 nodes. That count levelled off at 967. Without the debugger handle
the same two counts were 485 and 965.

Goose passed all ten DOM removal, replacement, append, prepend and
child-list observer files in this check. Chromium 159 passed nine.
It rejected replacing an existing doctype and element in
`/dom/nodes/ParentNode-replaceChildren.html`. We kept the WPT expectation.

Run `node test/playwright-features.mjs domRetention rowMutationOrder collectionChanges`
with `KS_HOST=out/ks-serve`, with the Node host and with `--chromium`.
Only Goose reports its internal DOM node count. All three check that
the original detached span is still readable through its debugger handle.

## Streaming compression

For [#94](https://github.com/mewhhaha/goose-surf/issues/94), we measured
gzip, deflate and raw deflate on the same 262,181 bytes. At `f6b3f53`
the codecs had persistent state but copied up to 32 KiB of history in
and out on each write. At `cb31c69` the encoder appends partial blocks
directly to the pending input. The decoder reads previous output from
a ring and saves only the new bytes that later matches may reference.

The [24 measurements](compression-chunks.tsv) show page CPU, first output,
total elapsed time, peak RSS and byte counts. These are medians of five
trials per row, alternating build order between rounds on Linux CPU 5.
The summary below takes the median of the three format medians.

| Write size | Encode CPU before | Encode CPU after | Decode CPU before | Decode CPU after |
| --- | ---: | ---: | ---: | ---: |
| One write | 3.19 ms | 2.44 ms | 7.75 ms | 6.29 ms |
| 8,192 B | 5.73 ms | 3.60 ms | 7.20 ms | 7.22 ms |
| 1,024 B | 17.54 ms | 7.63 ms | 14.24 ms | 10.56 ms |
| 128 B | 80.68 ms | 33.46 ms | 65.03 ms | 37.75 ms |

All six small-write cases used less CPU. Results for larger writes
varied, including a gzip encode increase from 3.85 to 5.88 ms at 8 KiB.
The smaller writes still require more promises and stream operations.
Each reusable slot reserves 138,368 bytes of array storage for its
window, pending input, hash and Huffman tables, unchanged by the fix.
That excludes metadata, spare capacity, shared scratch space and JS objects.

Run `ROUNDS=5 taskset -c 5 node tools/bench-compression.mjs` with
`KS_HOST` set to the compact host, or choose an available CPU.
The benchmark starts a fresh page for each row and samples its main
thread via Linux `schedstat`. Peak RSS is the page process high-water
mark through the end of the transform, including setup. Input bytes
count bytes supplied to the stream. Decoding uses Node's compressed
bytes. First output measures the first nonempty read, which can be a
header. All rows emitted bytes before close. Node checked every decoded
byte and independently decompressed every encoded result. A separate
Chromium 159 run passed all 24 output checks.

Both Goose hosts and Chromium passed `compression`, `compressionHistory`,
`compressionCancellation` and `compressionStreaming` in
[test/playwright-features.mjs](../test/playwright-features.mjs).
These cover overlapping matches across writes, concurrent streams,
partial final blocks, bad and truncated input, cancellation and writer
backpressure. Both Goose hosts also passed the document, replacement,
upload and HTTP streaming checks. All 48 network response bodies on
each host matched Chromium in [content-encoding](../test/content-encoding.mjs).

### Brotli on the native host

The [pinned compression files](compression-wpt.tsv) include Brotli
assertions alongside gzip and deflate. At both `f6b3f53` and `cb31c69`
the native host passed 11/35
with 16 failures and eight errors. The runner omits two HTTPS-only
files on the native host. All 110 reported native subtest failures
named Brotli. The Node host passed 37/37. Chromium 159 passed 10/37
and rejected the Brotli stream format. Run
`ONCE=1 VERIFY_MANIFEST=1 node test/wpt-suite.mjs --list /compression/`
with and without `KS_HOST`. Use `--chromium` with `CHROMIUM` and
`RESULTS` set and `KS_HOST` unset for the reference.

At `75e0532`, the native host passed **35/35** runnable files on the
first attempt, including all 32 Kitesurf expected passes. The Node host
passed **37/37**, including the two HTTPS files above. All 24 previously
failing native files passed. The [comparison](compression-wpt.tsv)
keeps the previous outcomes and the Chromium results.

The native host had no handler for the page's Brotli requests. With
libbrotlienc and libbrotlidec installed, both hosts now use a persistent
codec in the page process. Run the [native build](native.md#build-requirements)
and set `KS_BROTLI=1` for the `brotliStreams` and
`compressionCancellation` checks. Both hosts passed. They exercised
concurrent streams, empty input, 262,181 bytes of split input, truncated
and trailing data, cancellation before and after the first write, and
byte comparisons with Node's Brotli API. All 48 HTTP response fixtures
still matched Chromium on each host.

The [compact package](../tools/footprint.py) grew from 14,274,498 to
14,278,594 bytes. Including direct and transitive linked libraries,
it grew from 33,305,418 to 34,340,138 bytes. With all optional services
loaded, the disk footprint grew from 109,293,010 to 109,297,106 bytes.
These are installed file sizes, not memory measurements.

## CSS functions and scope

For [#51](https://github.com/mewhhaha/goose-surf/issues/51), both hosts
at `75e0532` passed **251/251** on the first attempt. Chromium 159 passed
236/251. The [file list](css-scope-borders.tsv) includes all 23 issue
cases, 223 additional cascade, conditional, mixin and scoping files and
five checks for sibling functions across mutations and shadow trees.
Filter the first column by issue number and use the third column as
paths with the command above. Each browser runs the original assertions
or compares the page with its own rendering of the reference.

In a shadow root we adopted a constructed sheet with a typed function
that doubled a length. It received 3px on the first child and 7px
otherwise through a style conditional. Adding a sibling before the
target changed its padding from 6px to 14px, its width from 10px to
20px using sibling count, and its height from 5px to 10px using sibling
index. Removing that sibling restored all three. A cyclic function
kept the 11px fallback throughout. Removing the sheet reset padding
to zero. Both Goose hosts and Chromium agreed in all four states.

The same three passed `styleSheetLifetime`, `fontLayerOrder` and
`shadowParts` in [the feature suite](../test/playwright-features.mjs).
These cover changes to adopted sheets, layer order, font selection
and shadow parts. All five [container query states](../test-engine-container.mjs)
matched Chromium, including every screenshot pixel.

## Border shapes and shadows

For [#56](https://github.com/mewhhaha/goose-surf/issues/56), the build at
`75e0532` passed all 31 original files and 114 other listed border files
on both hosts. Chromium passed 114/145. The original `border-shape`
test checks computed values. Seven extra [paint comparisons](css-scope-borders.tsv)
outside the upstream selection gave a different result. Both Goose
hosts passed four, Chromium passed all seven. Native Goose differed
from its own reference by 9,724 pixels on `ignore-radius`, 3,780 on
`shadow-blur` and 7,072 on `shadow-circle` at 800 × 600.

The [60 corner contours](../test-engine-corners.mjs) stayed inside
their existing tolerance with 526 pixels differing from Chromium
by more than 100 in any channel. The separate `boxShadows` test passed
at blur radii 2, 10, 24 and 48 on both hosts and Chromium. Those
checks did not cover the three failing images.

### Border shape verification

At `dca6ca4`, native Goose went from **185 to 245 passes in 245 files**
against `99ab977`. The Node host also passed all 245. The
[results by file](border-shapes.tsv) count the computed radius check
once, even though it belongs to two groups.

| Pinned selection | Previous native | Native | Node | Chromium 159 |
|---|---:|---:|---:|---:|
| Listed borders including parsing, logical radii and shadow components | 145 | 145 | 145 | 114 |
| Border shapes including painting, hit testing and animation | 27 | 64 | 64 | 58 |
| Overflow clip margins | 14 | 37 | 37 | 32 |

The three earlier failures now produce byte-identical test and
reference PNGs on both hosts. Goose uses the same geometry for pointer
targeting and painting. A single shape follows the stroke of the first
applicable logical side. A second shape defines the inner edge. The
SVG rasterizer handles polygons and paths. These results cover the
listed combinations. Arbitrary paths with image backgrounds or shadows
still need separate coverage.

The [live check](../test/shape-paint.mjs) changes the blur from 2 to 12
to 24 pixels, changes the circle to an inset with four different corner
radii, then removes the shape. On the old build all four corner probes
incorrectly hit the child and 2,699 pixels differed by over 100 levels
in at least one channel on the first frame at 1×. Both updated hosts
matched all 50 Chromium targets across 1× and 2×. No pixel crossed
that threshold in the ten comparisons. The largest channel difference
was 67. The highest frame mean of per-pixel maximum channel differences
was 3.281 on a 0–255 scale.

The Node host repeated all 2,808 pass and non-pass outcomes from
`47938b7` in the [main comparison](rendering-comparison.tsv), including
2,765 passes. The only difference from `5c3abb9` was the cache-sensitive
canvas font test, which passed here. The 60 additional passes above
are outside this main comparison. All 326 native feature checks and
28 layout suites passed. Print held at 177/180 page pairs, with 11/11
content checks and 337 PDFs validated by qpdf.

### Mask and backdrop verification

For [#57](https://github.com/mewhhaha/goose-surf/issues/57), both hosts
passed **25/26 original files and 63/64 additional files** at `dca6ca4`.
Chromium passed 16/26 and 60/64. The [full list](mask-rechecks.tsv)
retains both Goose failures.

- The original corner change now matches its WPT reference byte for
  byte. In the [live check](../test/shape-paint.mjs) the change from
  round to scoop repainted 58,208 pixels on Goose and 58,168 on Chromium.
  In each browser the result matched an independently loaded page exactly.
  All [618 retained frames](../test/retained.mjs) matched full redraws,
  including moving content behind stationary filters. All
  [23 filter fixtures](../test-engine-filter.mjs) matched Chromium within
  their existing tolerances.
- [The parsing test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-masking/parsing/mask-valid.sub.html#L128-L149)
  omits `mask-border-mode` from its reset list. That accounts for two
  failed assertions out of 102. Both hosts reset `luminance` to `alpha`
  for both declarations, as required by [CSS Masking](https://www.w3.org/TR/css-masking-1/#the-mask)
  and the [companion test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-masking/mask-shorthand-subproperties-reset.html)
  (14/14). Chromium ran eight assertions in the companion file and
  did not expose that longhand.
- [The SVG display test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/svg/painting/reftests/display-none-mask.html)
  differed from its reference by 80,000 pixels in every browser.
  Comparing the 800 × 600 captures directly, each Goose host matched
  Chromium exactly on the test and on the reference. This establishes
  Chromium parity for the two pages. It leaves the WPT disagreement open.

### Overflow clip margins

For [#55](https://github.com/mewhhaha/goose-surf/issues/55), clipping now
uses the selected reference box and signed offset for both painting and
intersection observations. In the multicolumn case both browsers reported
the same fragment positions. Goose used a single clip across the gutter.
Clipping each piece independently fixed the comparison. The
[37 clip margin files](border-shapes.tsv) all pass on both hosts.

The [original selection](display-rechecks.tsv) still reports 41/45 passes
on each host. Two reference-only pages timed out when run on their own.
The other two files expect `invert` in outlines and gradients as cursors.
Chromium failed those same 15 outline and three cursor assertions.
[All 11 live line-clamp states](../test/line-clamp.mjs) matched Chromium.
The [382-file clamp selection](line-clamp.tsv) repeated every result
from `47938b7` on native, with 353 passes. The [next build](#line-clamp-layout)
recovered 11 more files.

To repeat these checks, set up the [pinned suites](../ROADMAP.md#animation-checks)
and run the following for each TSV. Set `KS_HOST` to the packaged
`ks-serve` for native checks and leave it unset for the Node WPT host.
The live check defaults to `out/ks-serve` and also needs `CHROMIUM`.

```sh
node test/shape-paint.mjs
for group in border-shapes mask-rechecks display-rechecks; do
  tail -n +2 "docs/$group.tsv" | cut -f1 | python3 -c \
    'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > "out/$group.json"
  TESTS="out/$group.json" RESULTS="out/$group-results.json" VERIFY_MANIFEST=1 \
    ONCE=1 WORKERS=5 TIMEOUT=31000 node test/wpt-suite.mjs --list
done
```

### Line clamp layout

For [#55](https://github.com/mewhhaha/goose-surf/issues/55), [the same
382 files](line-clamp.tsv) passed in **364 cases** on each host at
`5f596cd`, up from 353 on native. The hosts agreed on every file.
All 11 new matches were byte-identical to their WPT references.

- Four nested margin cases now reserve the collapsed space once. A child
  that overflows its parent's maximum height keeps its own bottom margin.
- Two cases keep the last fitting block when a float pushes the next line
  past the height limit.
- Three cases account for ruby annotations below the last visible line.
- Two cases hide children positioned against an inline that starts past
  the clamp or gets displaced by the ellipsis. A separate opacity case
  kept its visible child when the outer box supplied its position.

[The live check](../test/line-clamp.mjs) matched Chromium 159 in all
11 legacy states. Of the 18 outstanding files, 12 cover block ellipses.
The [reference disagreements](../ROADMAP.md#line-clamping-and-ellipses)
remain in those totals.

The Node screen selection passed 2,764/2,808 on its first attempt.
Only [the font cache case](../ROADMAP.md#canvas-text-and-the-font-cache)
changed from `dca6ca4`. The separate canvas text run passed 113/113.
All 28 layout suites and 326 existing feature checks passed. The
[page comparisons](print-page-checks.tsv) repeated all 177 matches and
three misses. All 337 PDFs passed `qpdf --check`, the 11 content checks
passed and the separate pagination run matched 15 pairs and one expected
difference.

## Grid alignment and track sizing

At `7fc878b` the native and Node hosts passed the same **658/665** files
in the pinned `css/css-grid/alignment` and `css/css-grid/abspos` directories.
The [file list](grid-alignment.tsv) preserves the results at each step.
Native passed 627 at `5f596cd`. Both hosts passed 644 at `36ae576`.

The latest change recovered every file that Chromium 159 passed and
Goose missed. Of these 14, ten covered baselines, two covered vertical
stretch and two covered grids without in-flow children. Across the
142 baseline files, Goose improved from 109 to 126 to **136**.
Chromium passed 121. In the full 665, both browsers passed 643, Goose
alone passed 15 and both missed seven. All 31 gains since `5f596cd`
are outside the 2,808-file screen suite.

The same table includes the 64 other files from the original two issues.
The 729 distinct files include 390 from the screen suite. The counts
below overlap and should not be added.

| Selection | Native | Node | Chromium 159 |
| --- | ---: | ---: | ---: |
| [#36](https://github.com/mewhhaha/goose-surf/issues/36) | 35/36 | 35/36 | 34/36 |
| [#37](https://github.com/mewhhaha/goose-surf/issues/37) | 43/53 | 43/53 | 15/53 |
| All distinct files | 718/729 | 718/729 | 683/729 |

### Grid sizing evidence for issue 36

Both Goose hosts passed **35/36** files, including checkbox and radio
stretch, nested subgrids and dynamic changes to an orthogonal child.
In the [direct comparisons](grid-references.tsv), all three boxes in
`subgrid-item-with-margin-left-auto.html` matched Chromium. The test
and reference both painted 10,000 green pixels in the 100 × 100 square
at (8, 50). All 420 differing Goose pixels were in the caption at
x = 279–355, y = 18–30. The reference adds “and no red”. The original
test still counts as a failure. To inspect the four unmodified images,
run the following command with the environment below.

```sh
KS_HOST=out/ks-serve node test/grid-references.mjs --save=subgrid-item-with-margin-left-auto.html
```

Goose passed **8/8** assertions in `grid-gutters-and-flex-content-001.html`.
Chromium passed 6/8. After the harness finished, we read the last two
grids' computed track sizes and verified them against the child widths.
Removing the 19 px column gap and then widening the container exposed
which track absorbed the extra space. Each cell lists the three column
widths in CSS pixels, in order.

| Container / gap | Goose min-content | Chromium min-content | Goose max-content | Chromium max-content |
| --- | --- | --- | --- | --- |
| 100 / 19 | 0, 21, 41 | 1, 20, 41 | 0, 71, 0 | 51, 20, 0 |
| 100 / 0 | 0, 40, 60 | 20, 20, 60 | 0, 90, 10 | 70, 20, 10 |
| 160 / 19 | 0, 21, 101 | 1, 20, 101 | 0, 71, 51 | 51, 20, 51 |

Both browsers returned to the original widths after resizing back.
With the original gap, the items spanning columns two and three
measured 81 and 90 px in Goose, as required by the test. Chromium
reported 80 and 39 px. All 46 [geometry fixtures](../test-engine-grid.mjs)
matched Chromium within their stated tolerances. The new first-layout
check covers both vertical writing directions. The original 155 and
95 px tracks now split 250 px equally, even before a resize.

### Remaining Grid cases for issue 37

The ten remaining files include six baseline references, one positioned
item reference and three computed track lists. Both browsers missed
the same five of 42 assertions in `grid-content-sized-columns-resolution.html`.
Goose passed seven of eight assertions in each tentative intrinsic
auto-repeat test with content. Chromium 159 rejected the intrinsic
auto-repeat syntax. The [file list](grid-alignment.tsv) also records
the individual Grid Lanes and gap decoration results.

To repeat with the [pinned WPT setup](../ROADMAP.md#animation-checks),
set `CHROMIUM` to the pinned headless shell. All three hosts use the
same WPT assertions and reference files.

```sh
tail -n +2 docs/grid-alignment.tsv | cut -f1 | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/grid-alignment.json
(
export TESTS="$PWD/out/grid-alignment.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
KS_HOST=out/ks-serve RESULTS="$PWD/out/grid-native.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/grid-node.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/grid-chrome.json" node test/wpt-suite.mjs --list --chromium
)
```

### Vertical margins in the four Grid baseline references

We compared the unchanged tests and references in
[grid-references.tsv](grid-references.tsv) at `7fc878b`. In the first
example a vertical-rl item has a 3 px **left** margin. It shares a
first baseline measured from the **right** edge with a 30 px sibling.
Ahem's ascent is 80% of the font size. The difference between the
30 px and 20 px ascents is 8 px. The reference gives the smaller
item 5 px of right padding. The glyphs line up, but its right border
ends 3 px earlier.

To isolate the effect, we made a separate in-memory copy of each
reference. For each vertical group with unequal margins we measured
from the item's first or last baseline edge, using the margin on that
side, the original padding and Ahem's ascent on the right or descent
on the left. The extra padding on each item was the difference from
the largest distance in its group. On fixed-width stretch items we
subtracted the same change from the other side.

| `grid-item-content-baseline-` | Original differing pixels | Diagnostic differing pixels | Matching boxes in diagnostic | Matching text ranges in diagnostic |
| --- | ---: | ---: | ---: | ---: |
| 001 | 2,604 | 0 | 126/126 | 180/180 |
| 002 | 1,360 | 0 | 126/126 | 180/180 |
| 003 | 2,016 | 0 | 126/126 | 126/126 |
| 004 | 2,476 | 0 | 126/126 | 126/126 |

This accounts for all 8,456 differing pixels in Goose. Chromium still
differed from all four diagnostic pages. The original pages, harness
and four failing results remain unchanged.

### Flex items at forced column breaks

At [`6b154a0`](https://github.com/mewhhaha/goose-surf/commit/6b154a0)
both hosts reached **420/526** on the [column selection](column-fragmentation.tsv),
up from 416 with no lost passes. Chromium 159 passed 479. Both passed
390, only Goose passed 30, only Chromium passed 89 and both missed 17.

A flex line with a forced break consumes the rest of the column, even
when the container has a maximum height. Overflowing items keep moving
through later columns. The next sibling starts at the container's own
edge. [The direct comparison](../test-engine-flex-columns.mjs) checks
both positions in rows with one or two items and in columns. Matches
rose from 40 to 88 out of 88 layouts, including every captured pixel.
The four WPT gains cover static and dynamic maximum heights and two
different flex basis constraints.

All 50 layout suites and 618 retained frames passed. Both hosts passed
359 feature checks. The screen run held at 2,768/2,808 with the same
40 misses. The paginated run kept all 15 exact comparisons and the
expected mismatch, 70/70 CSS Break files, 177/180 CSS Page files,
19/19 content checks and 458 structural PDF checks.

### Column rules and nested blocks

At [`77429c3`](https://github.com/mewhhaha/goose-surf/commit/77429c3),
both hosts passed **429/526** [column files](column-fragmentation.tsv),
up from 421 with every previous pass retained. Chromium 159 passed 479.
The two browsers passed 399 in common. Goose alone passed 30 and Chromium
alone passed 80. Both missed 17. [#44](https://github.com/mewhhaha/goose-surf/issues/44)
remains open.

Three gains came from painting column rules. They now move with scrolled
content, use the snapped stroke width for centering and extend to the
content edge below the last spanner. Five more came from redistributing
a continuous block across nested columns. For example, a 400 px inner
container now balances across two 200 px fragments even when the outer
columns have 250 px of available height each.

The [nested column checks](../test-engine-nested-columns.mjs) compare
both the rectangles returned by `getClientRects()` and every pixel.
Across both directions, one or two inner columns, two fill modes, a
partial first row, overflow and `break-inside: avoid`, exact matches
rose from **27/128** at `7b93e78` to **128/128**. The existing 71
layouts and 1,897 line positions held. Forced breaks between multiple
children still need work in `multicol-nested-column-rule-003.html`.

All 51 layout suites and 618 retained animation frames passed. Both
hosts passed all 366 browser feature checks. The screen run held at 2,768/2,808
with the same 40 misses. The 15 print comparisons stayed pixel-exact
and the expected mismatch remained visible. Paginated checks passed
70/70 CSS Break files, 177/180 CSS Page files, 19/19 content checks
and 458 structural PDF checks.

On the 80 files Chromium alone passed, the [comparison tool](../tools/compare-reftests.mjs)
could load 70 fixture and reference pairs. All 70 fixtures had a different
fragment edge or fragment count even after rounding edges to CSS pixels.
None of their references had that difference, although 68 differed in
pixels. The other ten require a harness or resources and remain in the
WPT totals. In `multicol-nested-013.html` Goose moved the entire group
to a fresh column. Chromium used the 50 px still available in the first
column and carried the second child into the next one.

In `multi-line-column-flex-fragmentation-017.html` a 250 px flex item
occupies three 100 px columns in Chromium, ending with 50 px in the
third. Goose adds a fourth fragment of 30 px and leaves two empty
fragments at the end of the flex container. The next item starts a
column late. Changing only the empty rectangles would leave both
items misplaced.

To repeat the direct comparisons with the pinned dependencies and a
native build, run the following from the repository root.

```sh
node test-engine-nested-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
python3 - <<'PYLIST' > out/column-misses.json
import csv, json
rows = csv.DictReader(open('docs/column-fragmentation.tsv'), delimiter='\t')
print(json.dumps([r['path'] for r in rows if r['Chromium 159'] == 'PASS'
                  and r['77429c3 native'] != 'PASS']))
PYLIST
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" out/column-misses.json --fragments --text-ranges --wpt-client \
  --reuse-references > out/column-geometry.json
python3 - <<'PYCOUNT'
import json
rows = json.load(open('out/column-geometry.json'))['results'].values()
for side in ('test', 'ref'):
    pairs = [row[side] for row in rows if side in row]
    print(side, len(pairs), 'compared,',
          sum(bool(p['firstRoundedFragment']) for p in pairs), 'with fragment differences')
PYCOUNT
```

### Clipping across columns and SVG viewports

[The column fix](https://github.com/mewhhaha/goose-surf/commit/d27cb43)
keeps the visible axis open when the other axis clips. It also lets a
positioned child create more columns after its parent ends. Only the
columns containing the parent apply its clip. The parent reports its
continuous scroll size while its ancestor accounts for the extra columns.

Both hosts gained `out-of-flow-in-multicolumn-105`, `106` and `109` with
no losses. At `d27cb43` the [columns](column-fragmentation.tsv) passed
**489/526** and [flex](flex-fragmentation.tsv) passed **294/294**.
All 99 shared files passed. Of 721 distinct files, both engines passed
641, Goose alone passed 43, Chromium alone passed 32 and both missed five.
The wider [Grid Lanes selection](grid-lanes-fragmentation.tsv) held at
155/177 on each host.

In the 625 static pairs, only `109` changed in the direct comparison.
One more box and one more fragment list matched. Differing pixels fell
from 8,488 to 6,488. Goose now matches its WPT reference exactly.
Chromium still differs from its reference by 4,000 pixels. The
[48 direct layouts](../test-engine-column-clips.mjs) also check scroll
sizes, every viewport pixel and 6,000 pointer targets.

[The SVG fix](https://github.com/mewhhaha/goose-surf/commit/d1107fb) handles
outer SVG and `foreignObject` overflow independently on each axis.
A nested SVG retains its viewport clip for both paint and pointer input.
In [24 direct comparisons](../test-engine-svg-clips.mjs), exact images
rose from 15 to 24 and matching sets of pointer targets from 8 to 24.
Both hosts passed all 78 SVG files and matched all 1,279 sizes and
2,152 clicks on the [65 embedded SVG pages](../test/embedded-svg.mjs).

Five of the [36 focused overflow files](column-clips.tsv) also occur
in the 721. The following counts are separate.

| Build | Focused passes |
| --- | ---: |
| Goose `61179dc` native | 10/36 |
| Goose `d27cb43` native and Node | 28/36 each |
| Goose `d1107fb` native and Node | 30/36 each |
| Chromium 159 default and experimental | 33/36 each |

The two SVG gains test `overflow-x: clip` and `overflow-y: clip`.
The six remaining failures concern positioned descendants inside
columns. Chromium passes all six. Its three misses are Grid Lanes
`overflow-clip-005`, `out-of-flow-in-multicolumn-109` and
`single-axis-overflow-clip-rtl`.

Both builds kept the [same 2,768 screen passes](rendering-comparison.tsv)
and passed all 366 browser features on each host. At `d27cb43`, all 52
layout suites, 618 retained frames and 37 clip-margin files passed.
CSS Break passed 70/70 and CSS Page passed 177/180. All 19 print content
checks passed across 458 PDFs. The [three page differences](print-differences.tsv)
remain. Both builds matched all 15 direct print comparisons and kept
the expected mismatch.


### Grid Lanes across column breaks

After [the row fix](https://github.com/mewhhaha/goose-surf/commit/9d10843)
and [the line and gap fix at `61179dc`](https://github.com/mewhhaha/goose-surf/commit/61179dc), both
hosts passed **486/526** [column files](column-fragmentation.tsv) and
**294/294** [flex files](flex-fragmentation.tsv), including the same 99
shared files. Across the 721 distinct files, Goose passed **681** and
Chromium 159 passed **673**. Both passed 639, Goose alone passed 42,
Chromium alone passed 34 and both missed six.

The four new passes are `row-breaks-017`, `row-breaks-018`,
`row-expansion-006` and `row-expansion-007`. A negative margin can
paint above a column without moving the item into an earlier column.
An unsplittable 150px item in a 100px column can overflow by 50px.
The next row still starts at the top of column two.

When a break inside one item expands the row, Goose now checks whether
the other items can stay there. If a sibling needs the whole row to
move, Goose measures again at the next column. In `row-expansion-006`
the teal item ends at 80px, before that column starts. It keeps its
height while the purple item fills the expanded 120px row.

The [wider Grid Lanes run](grid-lanes-fragmentation.tsv) covers all 177
test files in that directory at the pinned revision. 41 also appear in
the 721-file selection. The wider run is reported separately so that
adding coverage does not increase the tracked pass count.

| Grid Lanes run | Files passed |
| --- | ---: |
| Goose `9b92efd` native | 114/177 |
| Goose `9d10843` native and Node | 148/177 each |
| Goose `61179dc` native and Node | 155/177 each |
| Chromium 159 default | 30/177 |
| Chromium 159 experimental | 137/177 |

To repeat the wider comparison with the [pinned setup](../ROADMAP.md#animation-checks),
run the following once for each browser. Use `--chromium` for the
default shell, `--chromium-experimental` for experimental features, or
omit the browser flag for Goose.

```sh
python3 - <<'PYTHON' > out/grid-lanes-all.json
import csv, json
with open('docs/grid-lanes-fragmentation.tsv') as f:
    print(json.dumps([r['path'] for r in csv.DictReader(f, delimiter='\t')]))
PYTHON
TESTS=out/grid-lanes-all.json ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1 \
  node test/wpt-suite.mjs --list --chromium-experimental
```

Across the 625 static test and reference pairs compared directly with
default Chromium, the two row expansion tests above each moved 1,600
pixels farther from Chromium. One fewer bounding box matched, with no
loss of exact fragment lists. In both tests Goose went from 4,800
pixels off the WPT reference to zero. Chromium differed from the
reference by 5,600 pixels in each case.

For a separate check, we enabled experimental features in Chromium
and compared 171 static Grid Lanes pairs. The other six files still
count in WPT. The [comparison tool](../tools/triage-fragments.py)
flagged 13 files where at least one box, fragment or pixel count
moved away from Chromium. All 13 now match the WPT reference exactly.
Chromium still differs in all 13. Across the 171 pairs, 94 previously unmatched
boxes matched and 37 stopped matching. For fragment lists
the corresponding counts were 118 and 28. Total differing pixels fell
by 47,340. The tool writes all four pixel comparisons to `review.tsv`
alongside the individual losses.

Grid Lanes now shares line breaking with grid rows. For example, an
80px line followed by a 30px line in 100px columns consumes 130px of
flow space. A spanner after those lines starts 30px into the second
column. The gap between items can end at a column break without
leaving extra space at the top of the next column.

A maximum height still limits how far later siblings move. In
`column-single-lane-fragmentation-012`, three 60px lines need three
100px columns. The item stops growing at 190px, so its 10px sibling
still fits at the bottom of column two. The last line can overflow
into column three. Both engines match their reference images here.

Two tracked Grid Lanes files still fail in both browsers,
`grid-lanes-fragmentation-001` and `-002`. The two reference pages
match across engines. With experimental features enabled in Chromium,
the test pages differ across engines by 108 and 198 pixels. Both files
remain in the failure counts.

The [Node screen run](rendering-comparison.tsv) kept 2,768/2,808 passes.
At `9d10843` both hosts passed 366/366 browser feature checks. All 51
layout suites and 618 retained frames passed. After the line and gap
change, all 13 grid and lane layout suites passed again. CSS Break passed
70/70 and CSS Page passed 177/180. All 19 print content checks passed
across 458 PDFs.
The same [three print differences](print-differences.tsv) remain.

### Grid rows across columns

At [`9b92efd`](https://github.com/mewhhaha/goose-surf/commit/9b92efd), both
hosts passed **482/526** [column files](column-fragmentation.tsv) and
**294/294** [flex files](flex-fragmentation.tsv). All 99 in both groups
passed. Of the 721 distinct files, Goose passed **677** and Chromium
159 passed **673**. Both passed 639. Goose alone passed 38, Chromium
alone passed 34 and both missed 10.

In `grid-item-009.html`, two 70px blocks share a grid row in 100px
columns. The second block must start in the next column. That leaves
30px in the first column and turns the row's 140px into 170px. The
next grid line moves by 30px, along with an absolutely positioned item
aligned to that line. If the whole row moves, there is no internal gap
to add to its height.

Goose can now make that distinction for an auto-sized track with one
item. The layout pass measures line or child breaks before placing
positioned descendants. It leaves spanning items, multiple items in a
row and linked rows to the existing column layout pass. This preserves
the earlier breaks in `row-early-breaks-001.html` and `-002.html`.

The [direct comparison](../test-engine-grid-area.mjs) varies the first
row's height and two child heights, uses both inline and block content
and checks both text directions. It compares all element fragments
and every viewport pixel, including a positioned sibling on the
following grid line.

| Direct check against Chromium 159 | `462f41d` | `9b92efd` |
| --- | ---: | ---: |
| Exact fragment lists | 12/60 | 60/60 |
| Exact screenshots | 12/60 | 60/60 |
| Differing pixels | 262,000 | 0 |

```sh
node test-engine-grid-area.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

All five remaining files directly under `/css/css-break/grid/`
now pass. They cover block breaks (009), line breaks (030 and 031)
and out-of-flow descendants (005 and 007).
For those five pages all element rectangles match Chromium. Each
direct screenshot still differs by 2,488 pixels. The [comparison
tool](../tools/compare-layout.mjs) reports the inclusive bounds of
all differing pixels. Here they occupy x=7–356 and y=18–33 in the
instructions. The grids start at y=50 and match pixel for pixel.

The two additional passes, `row-grid-lanes-oof-fragmentation-010.html`
and `-011.html`,
remain browser disagreements. Goose draws the expected solid green
square. Chromium 159 misses both references, even with experimental
features enabled. With that flag it passed 27/41 Grid Lanes files.
It agrees with Goose on where the children break in both examples
but its grid is 10px shorter in 010 and 30px shorter in 011.
The main comparison keeps the default Chromium settings.

```sh
python3 - <<'PYTHON' > out/grid-lanes.json
import csv, json
with open('docs/column-fragmentation.tsv') as f:
    rows = csv.DictReader(f, delimiter='\t')
    print(json.dumps([r['path'] for r in rows if '/grid/grid-lanes/' in r['path']]))
PYTHON
TESTS=out/grid-lanes.json ONCE=1 WORKERS=4 TIMEOUT=31000 VERIFY_MANIFEST=1 \
  node test/wpt-suite.mjs --list --chromium-experimental
```

Across the 625 static test and reference pairs, 18 additional boxes
and 25 additional fragment lists matched Chromium exactly. No exact
matches were lost. Differing pixels fell by 22,750 in total. The
other 96 files count in WPT only.

The [Node screen run](rendering-comparison.tsv) kept the same
2,768/2,808 passes. Each host passed 366/366 browser feature checks.
CSS Break passed 70/70 and CSS Page passed 177/180. All 19 print
content checks passed across 458 PDFs with the same [three remaining
differences](print-differences.tsv).

### Nested column spanners

At [`462f41d`](https://github.com/mewhhaha/goose-surf/commit/462f41d), both
hosts passed **475/526** [column files](column-fragmentation.tsv) and
**294/294** [flex files](flex-fragmentation.tsv). All 99 in both groups
passed. Of the 721 distinct files, Goose passed **670** and Chromium
159 passed **673**. Both passed 634. Goose alone passed 36, Chromium
alone passed 39 and both missed 12.

In `multicol-span-all-011.html`, a heading between two lines of text
should span a 400px container. Goose laid it out at the 192px width of
a single column. Now the two lines occupy separate rows of columns.
The heading uses the full width between them. The enclosing block
keeps both rectangles in `getClientRects()`, including empty rectangles
when a span starts or ends a block. Cases 007, 011, 013 and 018 now
pass their WPT references in both browsers.

For the same four pages, the two browsers still disagree on 1,218,
1,063, 2,488 and 2,488 pixels respectively. The same differences occur
in their reference pages. A separate diagnostic made text transparent
and kept the column rules black. That left zero differing pixels on
all four pages. The recorded WPT and direct comparisons use the
original text and styles.

The [direct comparison](../test-engine-nested-columns.mjs) covers 72
layouts with one or two enclosing blocks, borders, padding and both text
directions. Twelve more vary the height left after a span. Another 14
exercise repeated spans and boundaries such as filters, transforms and
layout containment. Another 24 check margins at these boundaries.

The test and reference for `multicol-span-all-010.html` both put a
heading inside a column when a filter prevents it from spanning.
The two pages matched even when Goose moved the first line into a
second column. Comparing both pages directly with Chromium revealed
the shift. Balancing now keeps the leading margin with the first
unbreakable box and avoids an extra fragment for a trailing margin
alone. In `multicol-fill-balance-009.html` and `-014.html`, the leading
margin and first box together set a 100px minimum. Both tests now
report that height in both browsers.

| Direct check against Chromium 159 | `65439f7` | `462f41d` |
| --- | ---: | ---: |
| Exact fragment lists | 16/122 | 122/122 |
| Exact screenshots | 16/122 | 122/122 |
| Differing pixels | 663,552 | 0 |

```sh
node test-engine-nested-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

One new WPT pass, `out-of-flow-in-multicolumn-098.html`, remains
a browser disagreement. The test positions a block after a span and
expects a solid green square. Goose matches that reference. Chromium
159 differs from it by 3,400 pixels. We keep the original expectation
and count this as a Goose-only pass.

Across the 625 static test and reference pairs captured by
[`compare-reftests.mjs`](../tools/compare-reftests.mjs), 52 more boxes
and 53 more fragment lists matched Chromium exactly. No exact matches
were lost. The sum of differing pixels fell by 59,292 across test
and reference pages. The other 96 files count in WPT only.

The [screen run](rendering-comparison.tsv) kept the same 2,768/2,808
passes. Both hosts passed all 366 browser feature checks. The print
runs held at 70/70 for CSS Break and 177/180 for CSS Page with the
same [three differences](print-differences.tsv). All 19 print content
checks passed across 458 PDFs.

### Tables across column breaks

At [`65439f7`](https://github.com/mewhhaha/goose-surf/commit/65439f7), the
native and Node hosts passed **468/526** [column files](column-fragmentation.tsv)
and **294/294** [flex files](flex-fragmentation.tsv), including all 99 in
both lists. Of the 721 distinct files, Goose passed **663** and Chromium
159 passed **673**. They passed 628 in common. Goose alone passed 35,
Chromium alone passed 45 and both missed 13.

In `getclientrects-005.html`, `006` and `007`, Goose returned a single
tall rectangle for a table column. It also moved rows to make room for
that rectangle. Columns and column groups now follow the breaks between
and within rows. All three pass their WPT assertions. Separate captures
of the pages before the test scripts run match Chromium in every
rectangle and pixel, including both vertical writing directions.

The [table comparison](../test-engine-table.mjs) also checks what happens
between the rectangles. It varies caption placement, border spacing,
writing direction, row height and the space before the table. The first
row has a missing cell. In that gap, the table background
should be visible even when the cells touch. Another ten cases vary a negative margin in
both explicit and browser-created cells. A margin that reaches above
the table border must stay in the same column as its cell.

| Direct check against Chromium 159 | `9b2444f` | `65439f7` |
| --- | ---: | ---: |
| Exact fragment lists | 56/130 | 130/130 |
| Exact screenshots | 15/130 | 130/130 |
| Differing pixels | 1,533,934 | 0 |

```sh
node test-engine-table.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

An early version moved the second fragment of `table-border-005.html`
down 30px. Keeping the margin inside the anonymous cell restored the
WPT pass. The full page still differs from Chromium by 2,488 pixels,
the same as before. The first difference is in the introductory text.

The direct comparison of 625 static tests and their references found
no changes to screenshots or fragment lists. The three newly passing
scripted files are among the 96 outside this static comparison. All 721
ran on both hosts. Both also passed 366 feature checks. All 51 layout
suites and 618 retained frames passed.

CSS Break passed 70/70 and CSS Page passed 177/180. The [three page
differences](print-differences.tsv) stayed identical. All 19 print
content checks passed and qpdf checked all 458 PDFs.

The [screen run](rendering-comparison.tsv) reached **2,768/2,808**.
The only change was a pass for `2d.text.draw.fontface.notinpage.html`.
The [previous checks](#nested-column-rows) found that this result depends
on whether a previous page loaded the font in both browsers. We count
the first attempt in each run and attribute no gain to the table changes.

### Nested column rows

At [`9b2444f`](https://github.com/mewhhaha/goose-surf/commit/9b2444f), both
hosts passed **465/526** [column files](column-fragmentation.tsv) and
**294/294** [flex files](flex-fragmentation.tsv). All 99 in both groups
passed. Of 721 distinct files, Goose passed **660** and Chromium 159
passed 673. They passed 625 in common. Goose alone passed 35, Chromium
alone passed 48 and both missed 13.

In `multicol-nested-013.html` the first outer column has 50px left.
The first inner block fits there. The second needs an uninterrupted
100px. Goose used to move the entire group to the next outer column.
The inner set now takes the space above it into account before
placing either block. The second block gets the full height of the next
row. Cases 014 and 021 also passed after accounting for a float that
continues across columns and a size-contained block that overflows a
full column. All three pass their references in Chromium too.

The [layout comparison](../test-engine-flex-columns.mjs) adds 432 nested
layouts with two or three inner columns. It varies the height above
them, the two block sizes, text direction, break avoidance and size
containment. On `8e4d995`, 54 of 432 matched Chromium. The remaining
378 differed in both geometry and pixels. All 432 now match. The
grouped probe checks rectangles. The separate-page probe also checks
every pixel.

```sh
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-sibling-geometry
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-siblings
```

In the direct capture of 625 tests and their references, 11 fragment
lists gained an exact match and none lost one. There were 16,000 fewer
differing pixels. The other 96 files remain in the WPT run. All 51
layout suites passed, including 4,260 individual flex and column
layouts. Both hosts passed 366 feature checks. All 618 retained frames
matched. CSS Break stayed at 70/70 and CSS Page at 177/180 with the
[same differences](print-differences.tsv). All 19 print content checks
passed and qpdf checked all 458 PDFs.

The [screen run](rendering-comparison.tsv) dropped from 2,768 to
2,767/2,808. Only `2d.text.draw.fontface.notinpage.html` changed.
The case waits for `document.fonts.ready` before first using the face.
In the [one-worker check](../ROADMAP.md#canvas-text-and-the-font-cache)
the native package at `8e4d995`, both hosts at `9b2444f` and Chromium 159
each failed on a fresh visit. All four passed when the preceding page
had loaded the font. The first-attempt failure stays in the score and
[#46](https://github.com/mewhhaha/goose-surf/issues/46) stays open.

[#44](https://github.com/mewhhaha/goose-surf/issues/44) still covers 61
missing matches, including `multicol-nested-015.html` and `-016.html`.
Those need line breaks within the blocks, where the engine must also
account for widows and orphans.

### Positioned descendants in balanced columns

At [`8e4d995`](https://github.com/mewhhaha/goose-surf/commit/8e4d995), both
hosts passed **462/526** [column files](column-fragmentation.tsv) and
**294/294** [flex files](flex-fragmentation.tsv), including the 99 in
both selections. Across the 721 distinct files, the score rose from
652 to 657. Chromium 159 passed 673. Both passed 622, Goose alone
passed 35 and Chromium alone passed 51. Both missed 13.

In `out-of-flow-in-multicolumn-094.html`, two 100px blocks precede a
zero-height parent containing an absolutely positioned 100px child.
Goose used to choose a height of 100px for each of two columns. The
child started below the second column. The balancer now includes the
child's extent and gives the columns 200px each. The empty parent stays
at the end of the first column and the child starts in the second.

Cases 094, 095, 096 and 099 now match their references in both browsers.
In 099, the width of the positioned box used to include the column gap
and the adjacent column. Its percentage now resolves against the width
of a single fragment. Case 097 passes its reference only in Goose.
Chromium differed from that reference by 3,400 pixels in the direct
capture. All five files remain in the pinned selection.

The [layout comparison](../test-engine-flex-columns.mjs) adds 288 cases
with two to four columns, both text directions, two containing block
heights, four child heights and optional size containment. On `6552e32`
the grouped probe found 184 different rectangle lists. Separate pages
also differed in pixels in exactly those 184 cases. All 288 now match
in both modes. The full suite checks 3,828 layouts independently.

```sh
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-positioned-geometry
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-positioned
```

A direct capture of 625 tests and their references before and after the
change corrected 27 fragment lists and reduced the number of differing
pixels by 104,600. No fragment lists lost a match. The other 96 files
remain in the WPT run. During development, applying the width correction
to nested column sets broke `overflow-clip-025.html` by 5,000 pixels.
Sizing and placement now check the same enclosing column set. This
restored the reference match, though the nested fragments themselves
still differ from Chromium.

All 51 layout suites passed, along with 366 feature checks on each host
and 618 retained frames. The [screen selection](rendering-comparison.tsv)
held at 2,768/2,808. CSS Break stayed at 70/70 and CSS Page at 177/180
with the [same three differences](print-differences.tsv). The 19 print
content checks passed and qpdf checked all 458 PDFs.

[#44](https://github.com/mewhhaha/goose-surf/issues/44) remains open.
At `8e4d995`, nested column sets could move to a fresh outer column even when
their first block would fit in the space left by a preceding sibling.

### Wrapped columns and height limits

At [`6552e32`](https://github.com/mewhhaha/goose-surf/commit/6552e32), both
hosts passed all 294 [flex fragmentation files](flex-fragmentation.tsv).
The three gains cover a floating descendant, balancing with forced
breaks, and reversed columns with both forced and avoided breaks.

| Pinned selection | `d18849e` | `6552e32` | Chromium 159 |
| --- | ---: | ---: | ---: |
| Flex | 291/294 | 294/294 | 292/294 |
| [Columns](column-fragmentation.tsv) | 453/526 | 457/526 | 479/526 |
| Included in both | 99/99 | 99/99 | 98/99 |
| Distinct files | 645/721 | 652/721 | 673/721 |

Each browser renders the test and its reference. The score counts each
browser's matches against those expectations. The browsers passed 618
files in common. Goose alone passed 34, Chromium alone passed 55 and
both missed 14. Two new passes, `columnfill-auto-max-height-001.html`
and `-002.html`, use sequential filling with a maximum height. Chromium
missed both references. These count as WPT gains only. The other
two column gains were `line-after-unbreakable-float-after-padding.html`
and `widows-orphans-020.html`.

A flexbox can start partway down a column. Its wrapped lines share
that first column's remaining height, then each line chooses its own
breaks. For balancing, Goose reserves space for the tallest run at
each forced break and divides the longest run when columns are left.
A line pushed down by a float can break in the empty space above it.
The maximum height limits the column without making an auto height
definite for percentage children.

[Direct comparisons](../test-engine-flex-columns.mjs) require identical
fragment rectangles and every viewport pixel. The new cases cover
forward and reverse layouts, overflow columns, fractional column
widths, and a block or float following a taller float.

| Layouts matching Chromium 159 | `d18849e` | `6552e32` |
| --- | ---: | ---: |
| Wrapped lines and break rules | 86/144 | 144/144 |
| Balanced columns | 18/72 | 72/72 |
| Height limits | 8/96 | 96/96 |
| Floats | 0/24 | 24/24 |
| New layouts | 112/336 | 336/336 |

The faster diagnostic puts up to 48 of these layouts on one page and
compares geometry only. On `d18849e` it found the same 224 differences
with the same rectangles in 2.25 seconds. The individual run took
18.51 seconds and also found 170 pixel mismatches. These are single
runs on a shared machine. Use the individual run to verify a fix.
Both commands exit with status 1 when differences remain.

```sh
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-stack-geometry > geometry.json
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-stacks > comparison.json
```

The direct capture of 291 flex tests and their references corrected
62 fragment lists with no lost matches. Three files require the WPT
runner and remain in its denominator. All 51 layout suites passed,
including 3,540 individual flex comparisons. Native and Node each
passed 366 feature checks. The [screen selection](rendering-comparison.tsv)
kept its 2,768/2,808 passes. CSS Break held at 70/70 and CSS Page at
177/180 with the [same differences](print-differences.tsv). All 19
print content checks passed and qpdf checked all 458 PDFs.

[#44](https://github.com/mewhhaha/goose-surf/issues/44) remains open.
Of the 69 outstanding column files at `6552e32`, the direct comparison could capture
56 with one static reference. Chromium matched 45 of those references
exactly. Both browsers missed the other 11. The next change addressed
absolutely positioned children that extend beyond their containing
block during column balancing. Nested sets also need to preserve the
placement of clipped overflow when distributing their contents across
outer columns.


### Flex items at a column edge

At [`d18849e`](https://github.com/mewhhaha/goose-surf/commit/d18849e), both
hosts kept every previous pass and gained five in
[#44](https://github.com/mewhhaha/goose-surf/issues/44). Goose and
Chromium 159 passed 613 of the 721 files in common. Goose alone passed
32, Chromium alone passed 60 and both missed 16.

| Pinned selection | `8645ab7` | `d18849e` |
| --- | ---: | ---: |
| [Flex](flex-fragmentation.tsv) | 287/294 | 291/294 |
| [Columns](column-fragmentation.tsv) | 451/526 | 453/526 |
| Included in both | 98/99 | 99/99 |
| Distinct files | 640/721 | 645/721 |

A bottom margin can push the next block into another column without
splitting the flexbox or moving a positioned sibling. A tall item that
cannot split may overflow a column, but its neighbor still measures
available space to the original edge. A positioned child can continue
past its containing item. When the multicolumn ancestor is the containing
block, the flex alignment point picks the column.

The [direct comparison](../test-engine-flex-columns.mjs) checks the
rectangles of every fragment and every viewport pixel against Chromium
159. Use `--probe-edges` for the new cases. All 510 previous differences
affected both geometry and pixels.

| Layouts matching Chromium | `8645ab7` | `d18849e` |
| --- | ---: | ---: |
| Bottom margin and optional following block | 96/224 | 224/224 |
| Positioned sibling after the row | 56/192 | 192/192 |
| Positioned child of a flex item | 28/192 | 192/192 |
| Flex alignment inside a positioned multicolumn container | 56/108 | 108/108 |
| Short and zero-height columns | 138/168 | 168/168 |
| New layouts | 374/884 | 884/884 |

Across the 291 flex tests with direct captures, the changes corrected
nine fragment lists and removed 16,750 differing pixels. Three files
without direct captures still count in the WPT results. Whole-page
pixel differences remain, including in instructional text above the
test shapes. At `d18849e`, the three remaining flex failures involved a float inside
a flex item and wrapped columns with balancing or reversed direction.

All 51 layout suites passed, including 3,204 flex layouts. Each host
passed 366 feature checks. The [screen selection](rendering-comparison.tsv)
kept the same 2,768/2,808 passes. The print runs kept 70/70 CSS Break
and 177/180 CSS Page passes with the [same differences](print-differences.tsv).
All 19 print content checks passed and qpdf checked all 458 PDFs.

### Faster layout comparisons

The [layout runner](../tools/run-layout.py) finished all 51 suites in
**69.5 seconds**, down from **140.3 seconds** with the previous runner
at [`aa867f0`](https://github.com/mewhhaha/goose-surf/commit/aa867f0).
Both runs used four suite workers, the same `8645ab7` engine and the
same pinned Chromium 159. All 51 individual logs matched byte for byte.
These are consecutive runs on a shared machine. They measure how long
it takes to verify the engine.

The [offline comparison](../tools/compare-layout.mjs) starts a fresh
Goose process for every fixture and reads its output while Chromium
renders the same document. The flex-column suite split its original 2,320 cases
between two Chromium instances. This costs an extra browser process
tree during that suite. Other suites use one instance by default.
Each worker checks the fixture count and order. The runner reports
rectangle and pixel differences in input order.

To check that failures survive the change, we ran the 548 margin cases
against the older `addcda0` engine. Each configuration ran twice.
All eight runs found the same 322 differences. Hashes of the ordered
labels, rectangle lists and RGB images matched across runs.

| Mean wall time for 548 cases | One Chromium instance | Two Chromium instances |
| --- | ---: | ---: |
| Wait for Goose before rendering in Chromium | 28.80 s | 25.10 s |
| Render in both browsers concurrently | 19.56 s | 14.81 s |

Use the [pinned dependencies](../ROADMAP.md#animation-checks) and run
`python3 tools/run-layout.py --workers 4`. The output names the directory
containing the individual logs.

### Top margins within a flex row

At [`8645ab7`](https://github.com/mewhhaha/goose-surf/commit/8645ab7), both
hosts passed **640/721** distinct fragmentation tests, retaining all
639 prior passes. [Row 052](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/multi-line-row-flex-fragmentation-052.html)
raised [flex](flex-fragmentation.tsv) to **287/294** and
[columns](column-fragmentation.tsv) to **451/526**. The selections
share 99 files, of which 98 pass. Goose and Chromium 159 passed 608
in common. Another 32 passed only in Goose, 65 only in Chromium and
16 in neither. [#44](https://github.com/mewhhaha/goose-surf/issues/44)
remains open.

In row 052, the left item needs 70 px with only 10 px available. It
moves to the start of the fourth column. Its neighbor has a larger top
margin and fits exactly in the last 50 px of that column. Applying the
same 10 px shift to both pushed the neighbor to column five and the
next row to column six. Goose now consumes each top margin separately
and uses the furthest edge to place the following row.

The [direct comparison](../test-engine-flex-columns.mjs) varies the
available space, both margins, item order, size of the next row and
whether that row forces a break. It includes a row that must move as
a whole because an item starts flush with its top. The following
row can still need space reserved by an earlier item.

| Compared with Chromium 159 | `addcda0` | `8645ab7` |
| --- | ---: | ---: |
| Following row in the expected position | 296/548 | 548/548 |
| All viewport pixels match | 230/548 | 548/548 |
| All rectangles and pixels match | 226/548 | 548/548 |

The 548 distinct cases run with the full 2,320-layout suite. To check
just this group against a build, pass its packed directory in `RUNTIME`
or omit that variable to use `out/`. The diagnostic lists differences
and exits with an error on any mismatch.

```sh
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-margins > margins.json
```

Across 291 directly captured test and reference pairs, row 052 gained
four exact bounding boxes and four exact fragment lists. No matches
were lost. Its full screenshot still differs from Chromium by 2,488
pixels, down from 6,488. Three further files ran only in the pinned
test suite. Passing a reference test does not require the entire
page to be pixel-identical across browsers.

The [Node screen run](rendering-comparison.tsv) went from 2,767 to
**2,768/2,808** on the first attempt. Its only change was a pass for
[`2d.text.draw.fontface.notinpage.html`](../ROADMAP.md#canvas-text-and-the-font-cache)
in [#46](https://github.com/mewhhaha/goose-surf/issues/46). In one-worker
comparisons, both current hosts, the previous native build and
Chromium 159 failed cold and passed when the preceding page had loaded
the font. This does not demonstrate a new canvas fix.

Each host passed 366 browser
feature checks. The print runs held at 70/70 CSS Break files and
177/180 CSS Page files with the [same differences](print-differences.tsv).
All 19 print content checks passed and qpdf checked all 458 PDFs.

At `8645ab7`, seven flex files remained. The next comparison covered a bottom margin
that pushes a following block across a column boundary. Rows containing a
mix of text and blocks still use the general break search. Sharing
the continuation logic with those rows would require tracking line
breaks, collapsed margins and forced breaks inside each stack.


### Overflow inside fixed flex items

At [`addcda0`](https://github.com/mewhhaha/goose-surf/commit/addcda0), both
hosts passed **639/721** distinct fragmentation files, retaining all
638 previous passes. [Multi-line column 048](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/multi-line-column-flex-fragmentation-048.html)
belongs to both [flex](flex-fragmentation.tsv) and [columns](column-fragmentation.tsv).
The two counts rose to **286/294** and **450/526**. Of the 99 files in
both selections, 97 passed. Goose and Chromium 159 passed 607 files
in common, 32 passed only in Goose, 66 only in Chromium and 16 in neither.

In column 048, a child that needs 100 px cannot fit in the 50 px left
in the first column. It moves to the second column, where it can
overflow the 150 px flex item. Goose had expanded that item to 200 px
and pushed the next item into a third column. The next item now starts
50 px down the second column. An indivisible child still contributes
to the minimum column height during balancing.

The [direct comparison](../test-engine-flex-columns.mjs) covers six
flex bases, three heights and two shrink factors. It tests one and two
pairs in wrapping and non-wrapping layouts, then two and three
columns with sequential and balanced fill. Each case checks every
client rectangle and viewport RGB pixel.

| Compared with Chromium 159 | `58222eb` | `addcda0` |
| --- | ---: | ---: |
| Following sibling in the expected position | 164/288 | 288/288 |
| All viewport pixels match | 160/288 | 288/288 |
| All rectangles and pixels match | 154/288 | 288/288 |

These cases also run in the full 1,772-layout suite. To isolate them,
set `RUNTIME` to a packed runtime or omit it to use `out/`. The diagnostic
includes both sets of rectangles and the first differing pixel, and
returns a nonzero exit status for any difference.

```sh
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-overflow > overflow.json
```

#### Flex minimum height outside columns

The [native sizing comparison](flex-column-sizing.tsv) extends the
367-file flexbox check with 27 minimum-height cases. Goose went from
391/394 to **394/394**. The three gains cover a percentage child
(017), an image with an intrinsic minimum (023) and a nested wrapping
flexbox (029). A specified height caps the automatic minimum. The
content measurement still needs to run when the basis is smaller,
even for an item that cannot shrink.

Chromium 159 passed 392/394. Its two misses were
`align-items-baseline-overflow-non-visible.html` and
`flexbox-collapsed-item-baseline-001.html`. Each browser ran against
the test's own assertions or reference page. These are separate from
the direct comparisons and do not establish which browser is right.

To reproduce the run, use the [pinned runners](../ROADMAP.md#animation-checks)
and extract the paths from the first column. Use separate output files
for each browser.

```sh
tail -n +2 docs/flex-column-sizing.tsv | cut -f1 | python3 -c \
  'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/flex-sizing.json
export TESTS="$PWD/out/flex-sizing.json" WORKERS=5 TIMEOUT=31000 ONCE=1 VERIFY_MANIFEST=1
KS_HOST="$PWD/out/ks-serve" WPT_LOOPBACK_SITES=1 RESULTS="$PWD/out/flex-native.json" \
  node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/flex-chromium.json" node test/wpt-suite.mjs --list --chromium
```

Across the 291 directly captured fragmentation pairs, two more
bounding boxes and five more fragment lists matched exactly. No
matches were lost. Column 048 passed its reference test, but its
full screenshot still differed from Chromium by 2,488 pixels, down
from 4,988. Three more files ran only in the WPT comparison.

The [Node screen run](rendering-comparison.tsv) stayed at 2,767/2,808,
with identical outcomes file by file. Both hosts passed all 366
feature checks. The print runs held at 70/70 CSS Break files and
177/180 CSS Page files. The [same three page differences](print-differences.tsv)
remain. All 19 content checks passed and qpdf checked all 458 PDFs.

At `addcda0`, eight flex files still failed in [#44](https://github.com/mewhhaha/goose-surf/issues/44).
The next focused comparison covered row 052, where a top margin pushes a
child one column too far. A broader change would let stacks with
mixed text and blocks share the same continuation state. That would
also need coverage for margin collapse, explicit breaks and page
edges. The new overflow cases cover stacks of indivisible blocks.


### Row alignment and narrow fragments

At [`58222eb`](https://github.com/mewhhaha/goose-surf/commit/58222eb), the native
and Node hosts passed **638/721** distinct fragmentation files, retaining
all 637 previous passes. [Flex fragmentation](flex-fragmentation.tsv)
reached **285/294**, and [columns](column-fragmentation.tsv) held at
**449/526**. The selections share 99 files, with 96 passes. Chromium
159 and Goose passed 606 in common. Goose alone passed 32, Chromium
alone passed 67, and both missed 16.

In [multi-line row 023](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/multi-line-row-flex-fragmentation-023.html)
a forced break after the last child now reaches the row boundary even
when a sibling asks to avoid a break. The file passes against its own
reference. A direct capture still differs from Chromium by 2,488 pixels,
down from 3,488. Across 291 captured flex pairs, one more bounding box
and four more fragment lists matched exactly, with no lost matches.
All 294 files ran on both hosts.

The [direct suite](../test-engine-flex-columns.mjs) compares rectangle
lists and all viewport RGB pixels. All **1,484** layouts now match,
including these four groups. The earlier alignment group overlaps
16 existing cases.

| Layout group | `4a0a7ce` | `58222eb` |
| --- | ---: | ---: |
| Centered and stretched rows after breaks | 22/60 | 60/60 |
| Break after a nested child | 8/32 | 32/32 |
| Fractional space between column items | 2/6 | 6/6 |
| Narrow first and last fragments in blocks and flexboxes | 54/84 | 84/84 |

Rounding the cumulative gap to 1/64 px brought the first group to
34/60 in isolation. Tracking each item's offset from the row start
and accounting for free space once at a forced break helped with
the rest. At the column edge, a fragment just over 1/16 device pixel
can paint a one-pixel strip even when its two edges round to the same
coordinate. The direct cases test both sides of that threshold.

At `58222eb` the [nine remaining flex files](#ten-remaining-flex-files) included
row 052, where a top margin sends an item one column too far, and
column 048, where overflow pushes a following item past the flexbox.
Checking those two decisions separately is the smaller experiment.
Sharing a record of each row's remaining space across layout and
painting could also help with parallel items and balancing. That
would require checking more interactions with paginated output.
Neither estimate counts as a pass.

The [Node screen run](rendering-comparison.tsv) stayed at **2,767/2,808**
with identical results file by file. All 51 layout suites and 366 feature
checks on each host passed. The print runs passed 70/70 CSS Break files
and 177/180 CSS Page files. The [same three page differences](print-differences.tsv)
remain. All 19 content checks passed and qpdf checked all 458 PDFs.

### Static positions after flex breaks

At [`4a0a7ce`](https://github.com/mewhhaha/goose-surf/commit/4a0a7ce), the native
and Node hosts passed **637/721** distinct fragmentation files, including
all 635 previous passes. [Flex fragmentation](flex-fragmentation.tsv)
rose to **284/294**. One of the two gains also counted in the
[column tests](column-fragmentation.tsv), now **449/526**. Of the 99
files in both selections, 96 passed. Across the combined selection,
605 passed in both browsers, 32 only in Goose and 68 only in Chromium
159. The other 16 failed in both.

Multi-line row tests 029 and 030 place an absolutely positioned sibling
after a 150 px flexbox in 100 px columns. An early break inside the
flexbox moved the sibling to 100 or 87.5 px down the second column.
Following the flexbox's border puts it 50 px down, even if a child
extends farther. The [direct suite](../test-engine-flex-columns.mjs)
adds 28 layouts with both writing directions, forced breaks and break
avoidance. All **1,318** layouts match Chromium on rectangles and RGB.

#### Ten remaining flex files

Chromium 159 passed each of these pinned tests. In all ten,
the test page has a rounded fragment difference. Later changes fixed
rows 023 and 052, column 048, container 011 and single-line rows 013,
040 and 044. [Wrapped columns and height limits](#wrapped-columns-and-height-limits)
fixed the float and wrapped columns 033 and 044.

| Test | Behavior under test |
| --- | --- |
| [flex-container-fragmentation-011](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/flex-container-fragmentation-011.html) | Centered static position with a multicolumn containing block |
| [flex-fragmented-with-float-descendant-001](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/flex-fragmented-with-float-descendant-001.html) | Overflow from a floating descendant |
| [multi-line-column-flex-fragmentation-033](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/multi-line-column-flex-fragmentation-033.html) | Balancing columns with a forced break |
| [multi-line-column-flex-fragmentation-044](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/multi-line-column-flex-fragmentation-044.html) | Breaks when both axes are reversed |
| [multi-line-column-flex-fragmentation-048](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/multi-line-column-flex-fragmentation-048.html) | A shrinking flex item with overflowing content |
| [multi-line-row-flex-fragmentation-023](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/multi-line-row-flex-fragmentation-023.html) | A forced break after a child next to avoid-break rules |
| [multi-line-row-flex-fragmentation-052](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/multi-line-row-flex-fragmentation-052.html) | Row expansion and stretching |
| [single-line-row-flex-fragmentation-013](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/single-line-row-flex-fragmentation-013.html) | Items in the same row ending in different columns |
| [single-line-row-flex-fragmentation-040](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/single-line-row-flex-fragmentation-040.html) | Bottom margin beyond the column edge |
| [single-line-row-flex-fragmentation-044](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-break/flexbox/single-line-row-flex-fragmentation-044.html) | Moving the first item when the column has zero height |

#### Reproduce the remaining alignment differences

Run this separate diagnostic with the pinned Playwright and Chromium
paths. Set `RUNTIME` to a packed runtime to compare another build.
The command exits with status 1 when any mismatch remains.

```sh
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" --probe-alignment > alignment.json
```

The diagnostic covers 60 layouts with three alignments and five
heights. Each failure includes the rectangles for both browsers,
the count of differing pixels and the first pixel difference when
present. The last rectangle list belongs to the positioned sibling.

| Compared with Chromium 159 | `f2e1825` | `4a0a7ce` | `58222eb` |
| --- | ---: | ---: | ---: |
| Sibling in the expected position | 4/60 | 60/60 | 60/60 |
| All viewport pixels match | 0/60 | 46/60 | 60/60 |
| All rectangles and pixels match | 0/60 | 22/60 | 60/60 |

At `4a0a7ce`, 24 differences affected only rectangles and 14 also
changed pixels. The [next change](#row-alignment-and-narrow-fragments)
resolved all 38. These direct comparisons are separate from WPT.

Across 291 captured WPT pairs, `4a0a7ce` gained two exact
bounding boxes and two exact fragment lists with no lost matches.
All 294 flex files ran on both hosts, including the three outside
direct capture.

The [Node screen selection](rendering-comparison.tsv) passed **2,767/2,808** on the first attempt,
down one from `f2e1825`. The only change was
[`2d.text.draw.fontface.notinpage.html`](../ROADMAP.md#canvas-text-and-the-font-cache)
in [#46](https://github.com/mewhhaha/goose-surf/issues/46). In separate
one-worker runs, the previous native build, both current hosts and
Chromium 159 all failed on a cold visit and passed after
`2d.text.draw.fontface.html` loaded the font.

Both hosts passed 366/366 browser features. The 618 retained frames
matched fresh draws. All 15 print comparisons matched exactly and
the expected mismatch remained. Goose passed 70/70 CSS Break and
177/180 CSS Page files, all 19 print content checks and 458 PDF
structure checks. The [three remaining print differences](print-differences.tsv)
were unchanged. Chromium also misses those three references.

### Flex items with overflowing children

At [`f2e1825`](https://github.com/mewhhaha/goose-surf/commit/f2e1825), both hosts
passed **635/721** distinct fragmentation files on the first attempt.
All 632 previous passes held. [Flex fragmentation](flex-fragmentation.tsv)
rose from 279 to **282/294**. Across the two selections, 603 passed in
both browsers, 32 only in Goose and 70 only in Chromium 159. The other
16 failed in both. Chromium passed all 12 remaining flex failures.

Three files in [#44](https://github.com/mewhhaha/goose-surf/issues/44)
now pass.

* In `flex-item-content-overflow-002a` and `002b`, a shrinking flex item
  kept its entire child in one column. The child can now continue in
  the next column, including when borders reduce the available space.
* In `flex-item-content-overflow-003`, the columns had no height limit.
  Balancing placed overflow in a second column. Sequential fill now
  keeps it in the first column. In a row flexbox the next sibling can
  overlap the overflow. In a column flexbox the final item can extend
  the container and move that sibling down.

The first version gained those three files but lost four earlier
passes. Keeping indivisible content together and accounting for
forced breaks and explicit column heights recovered all four.
The new [direct layouts](../test-engine-flex-columns.mjs) improved
from 6/72 to 72/72. All **1,290** layouts now match Chromium on
rectangles and viewport RGB pixels, including the outer column box.

Among 291 WPT test and reference pairs captured directly, five
bounding boxes and eleven fragment lists gained exact matches.
No earlier matches were lost. The three files omitted by the direct
capture still ran on both hosts in the WPT suite.

### Nested flex fragmentation

At [`76691b2`](https://github.com/mewhhaha/goose-surf/commit/76691b2), the native
and Node hosts both passed **632/721** distinct fragmentation files.
All 628 previous passes held. [Flex fragmentation](flex-fragmentation.tsv)
rose from 275 to **279/294**. Multi-line column 035 and multi-line row
039, 040 and 059 now match Chromium 159 at each rounded fragment edge
and pass against their WPT references.

The first experiment let the inner flexbox start in the 50 px left
in the outer column. It still used the same height for every inner
column. None of the 96 new [direct layouts](../test-engine-flex-columns.mjs)
matched completely. Keeping the flex layout continuous until the outer
breaks were known fixed 40. Applying the same offsets in right-to-left
layouts, moving rows together at avoid-break boundaries and accounting
for the tallest continuation brought the count to 96.

Another 72 layouts check gaps, column rules and following siblings.
All matched on pixels before the last adjustment, but 36 returned
different rectangles. For example, a 30⅔ px column with a 6 px gap
starts its next two columns at 36.671875 and 73.328125 px. Rounding
each position from the original pitch keeps the width used for layout
from accumulating error in later columns.

All **1,218 direct layouts** match Chromium on rectangles and RGB pixels.
This path covers sequential inner columns with one flexbox of leaf
items. It does not settle mixed text and block content, deeper nesting
or the four separate [fractional spacing differences](#distributed-spacing-at-column-breaks).

Among the 291 WPT pairs captured directly, 28 bounding boxes and 28
fragment lists gained exact matches. Neither measure lost a match.
The [column selection](column-fragmentation.tsv) rose to 448/526.
Three of the four gains are in both selections, bringing the overlap
to 95/99.

### Fixed flex heights and balanced columns

At [`5910335`](https://github.com/mewhhaha/goose-surf/commit/5910335), both
hosts passed **628/721** distinct fragmentation files on the first
attempt. All 624 previous passes held. [Flex fragmentation](flex-fragmentation.tsv)
rose from 271 to **275/294**. Across the two selections, 596 files
passed in both browsers, 32 only in Goose and 77 only in Chromium 159.
The other 16 failed in both. The 19 remaining flex failures all
passed in Chromium.

Two fixes account for four gains in [#44](https://github.com/mewhhaha/goose-surf/issues/44).

* In single-line column tests 037 and 038, a forced break after 50 px
  of content added 50 px to a 100 px item. Now the child moves to the
  next column within the item's existing height. The next sibling
  starts 10 px down that column. A break after the last child in a
  fragment can also move that sibling.
* In single-line column 032 and multi-line row 031, a positioned
  sibling followed overflowing content into the next column. It now
  follows the flexbox's own border. Column balancing also counts
  distributed space before a forced break. Measuring the parent
  exposed the missing space in 32 layouts where every child's
  rectangle already matched Chromium but the pixels differed.

Of 304 new [direct layouts](../test-engine-flex-columns.mjs), 30 matched
before the change. All **1,050/1,050** now match Chromium on rectangles
and every viewport RGB pixel. The new cases cover 128 nested breaks,
48 positive margins and 128 balanced layouts with varying overflow.
The four [fractional spacing differences](#distributed-spacing-at-column-breaks)
remain separate.

Across the 291 WPT test and reference pairs captured directly,
13 bounding boxes and 13 fragment lists gained exact matches. Neither
metric lost a match. Three files outside the capture are included
in the WPT counts.

Both hosts passed all 366 browser feature checks. The Node screen run
passed **2,768/2,808**. The increase of one came from the
[font cache case](../ROADMAP.md#canvas-text-and-the-font-cache).
The print results and the [three differences](print-differences.tsv)
were unchanged. Goose passed 15 exact print comparisons, one expected
difference, 70/70 CSS Break files, 177/180 CSS Page files and 19/19
content checks. All 458 PDFs passed structural checks.

Four of the remaining 19 flex failures show the same early difference.
In multi-line column 035 and multi-line row 039, 040 and 059, Goose
moves the inner columns to a fresh outer column. Chromium uses the
50 px left in the current one. A focused experiment can pass that
remaining space into the inner layout. Even if it fixes the start in
all four files, later rows may still differ. A broader solution would
record how far each inner column got before the outer break. That
could also handle unequal column heights, with more state to carry
between layout and painting.

The [layout runner](../tools/run-layout.py) used the previous run's
timings to start long suites first. All 51 suites passed in 115.4 s
with four workers. Replaying this run's measured suite durations
in alphabetical order gives an estimated 140.7 s. The estimated
25.3 s saving assumes each suite takes the same time in either order.
All 618 retained animation frames also passed.

### Negative margins at forced column breaks

At [`a20bb12`](https://github.com/mewhhaha/goose-surf/commit/a20bb12)
both hosts passed **624 of 721** distinct fragmentation files on the
first attempt. All 622 previous passes held. The two gains were
`multi-line-row-flex-fragmentation-045` and
`single-line-column-flex-fragmentation-035`.

| Selection | Goose | Chromium 159 | Both | Goose only | Chromium only | Neither |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Column checks](column-fragmentation.tsv) | 445/526 | 479/526 | 414 | 31 | 65 | 16 |
| [Flex fragmentation](flex-fragmentation.tsv) | 271/294 | 292/294 | 269 | 2 | 23 | 0 |
| Distinct files | 624/721 | 673/721 | 592 | 32 | 81 | 16 |

A negative margin can pull an entire item above the start of its
column. Choosing the column from the item's border put it back in
the previous column. Keeping the forced break at the margin edge
improved the new [direct comparisons](../test-engine-flex-columns.mjs)
from 4 to 112 of 120. The other eight already matched on pixels.
They needed an empty fragment of the parent at the exact column
boundary for `getClientRects()`. With that change **746/746** direct
layouts match Chromium 159 on both rectangles and RGB pixels.

Of 291 WPT test and reference pairs compared directly, two changed.
Seven bounding boxes and seven fragment lists gained exact matches.
Neither metric lost matches. Three files outside the direct comparison
remain in the WPT counts. All 23 remaining flex failures have a
different fragment count or rounded edge. The four additional
[fractional spacing differences](#distributed-spacing-at-column-breaks)
also remain open under [#44](https://github.com/mewhhaha/goose-surf/issues/44).

Both hosts passed 366 browser feature checks. All 51 layout suites
and 618 retained animation frames passed. The Node screen run passed
**2,767/2,808**, down one. The [canvas font test](../ROADMAP.md#canvas-text-and-the-font-cache)
failed cold and passed after the font loaded on the previous and
current native builds, the current Node host and Chromium 159.
Print held at 15 exact comparisons and one expected difference,
70/70 CSS Break files, 177/180 CSS Page files, 19/19 content checks
and 458 structurally valid PDFs. The [three print differences](print-differences.tsv)
were unchanged.

The next small experiment targets two of the 23 flex cases, single-line
column tests 037 and 038. A break inside a fixed-height item leaves
unused column space that currently increases its height. Charging that
space against the remaining height could fix both, but needs checks
for overflowing children. A larger change would share each item's
consumed and remaining height across break selection, positioning
and paint. That could also help nested and wrapped items at the cost
of extra state during layout. Its reach is still unmeasured.

### Flex margins and positions in vertical writing

At [`3b1edb2`](https://github.com/mewhhaha/goose-surf/commit/3b1edb2)
the native and Node hosts both passed **622/721** distinct fragmentation
files. All 614 previous passes held. All eight gains came from the
[flex selection](flex-fragmentation.tsv), up from 261 to **269/294**.

A 250 px top margin in 100 px columns should leave 50 px above the
item in the third column. The engine dropped that space. It now
keeps it and uses the item's visual line to tell when a break belongs
before or after the entire flexbox. This also keeps a forced break at
an empty column start from creating an extra column.

Positioned children in vertical writing now align across the combined
block size of the fragments and the inline size of one fragment.
A positioned grandchild with a definite block inset can start in a
different column from its parent.

The [direct checks](../test-engine-flex-columns.mjs) passed **626/626**
against Chromium 159 on rectangles and RGB pixels. Of 268 additions,
38 matched before. On 291 WPT test and reference pairs, 19 bounding
boxes and 23 fragment lists gained exact matches. None lost a match.
The three files outside the direct capture are in the WPT counts.

Both hosts passed 366 browser feature checks. The Node screen run
held at 2,768/2,808, and all 51 layout suites and 618 animation frames
passed. Print held at 15 exact comparisons and one expected difference,
70/70 CSS Break files, 177/180 CSS Page files, 19/19 content checks
and 458 structurally valid PDFs.


### Distributed spacing at column breaks

At [`12b9fc6`](https://github.com/mewhhaha/goose-surf/commit/12b9fc6)
both hosts passed **614/721** distinct files on the first attempt.
All 607 previous passes held. Six flex files gained a pass because
space between rows or items now stops at the column edge. Items on
the same row move together. In a seventh file, a forced break stretched
the first row, but part of its background still stopped at
the old height. Painting through the last fragment of the border box
removed all 600 red pixels. Two overflow checks caught an earlier
version that extended the background behind overflowing children.

| Selection | Goose | Chromium 159 | Both | Goose only | Chromium only | Neither |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Column checks](column-fragmentation.tsv) | 445/526 | 479/526 | 414 | 31 | 65 | 16 |
| [Flex fragmentation](flex-fragmentation.tsv) | 261/294 | 292/294 | 259 | 2 | 33 | 0 |
| Distinct files | 614/721 | 673/721 | 582 | 32 | 91 | 16 |

The two selections share 99 files. Of the 294 flex files, we captured
291 test and reference pairs for direct inspection. The other three
remain in the WPT counts. All seven gains had the same fragment edges
as Chromium after rounding to CSS pixels. All 33 remaining flex files
still have a different fragment count or rounded edge. No element
lost an exact match on its bounding box or fragment list.

The [offline flex suite](../test-engine-flex-columns.mjs) passed
**358/358** exact rectangle and RGB checks. Of the 30 additions,
6 matched before and all 30 match now. A separate probe changed the
column-direction fixtures from 116 to 112 px high and the four items
from 14 to 25 px each. Two of those six variants match in both builds.
In both directions, `space-evenly` has fractional coordinate differences.
With `space-around` the rectangles agree, but Chromium paints an extra
76 pixels at y = 60 where a half-pixel fragment ends. These four
differences remain under [#44](https://github.com/mewhhaha/goose-surf/issues/44).

Both hosts passed 366 browser feature checks. All 51 layout suites
and 618 retained animation frames passed. The Node screen run passed
2,768/2,808. The one change was the [font cache case](../ROADMAP.md#canvas-text-and-the-font-cache).
Print held at 15 exact comparisons and one expected difference,
70/70 CSS Break files, 177/180 CSS Page files, 19/19 content checks
and 458 structurally valid PDFs.

For the next check, trace the first item after a tall margin. In
`single-line-row-flex-fragmentation-023.html` a 250 px top margin
loses its final 50 px in 100 px columns. A local change to how the
break consumes that margin could help several tall-margin cases but
also needs checks for collapsing margins. Sharing a record of each
line's breaks and used space across layout, positioning and paint
would cover more nested cases at the cost of extra state and a larger
change to layout. Neither estimate is included in the counts.

#### Recording the next run

Use the same 721 files in all four JSON runs. The
[history check](../tools/record-fragmentation.py) verifies the previous
and Chromium results against both tables, checks the hosts agree,
and rejects lost passes. Omit `--append` for a read-only summary.

```sh
python3 tools/compare-wpt.py before.json native.json --peer node.json \
  --reference chromium.json --out out/fragmentation
python3 tools/record-fragmentation.py out/fragmentation/status.tsv --append "$(git rev-parse --short HEAD)"
```

### Keeping the start of a tall item with its neighbor

At [`6daa9b4`](https://github.com/mewhhaha/goose-surf/commit/6daa9b4), both
hosts passed **254/294** [flex files](flex-fragmentation.tsv). All nine
new passes were outside the original [526 column files](column-fragmentation.tsv),
which held at **445/526**. Across the 721 distinct files, the first
attempt improved from 598 to **607**, with no lost passes. Chromium
159 passed 673. Both browsers passed 575, only Goose passed 32, only
Chromium passed 98 and both missed 16. The 40 remaining flex failures
all passed in Chromium.

For example, consider three blocks of 50, 50 and 300 px in columns
100 px tall. With `break-before: avoid` on the last block, moving the
second block to the next column leaves room to start the third there.
The third can then continue in the remaining columns. Previously the
engine discarded the constraint because the last two blocks could
never fit together in one column.

A passing reference test also concealed a layout error.
In `multi-line-row-flex-fragmentation-050.html` both the reversed rows
and the reference page initially differed from Chromium by 7,500
pixels. Fixing the reference layout alone turned this into a failing
test. Searching the rows in visual order corrected the reversed layout
too. Both pages now match Chromium exactly.

The 52 new [direct layouts](../test-engine-flex-columns.mjs) cover
these boundaries, both writing directions and an absolutely positioned
sibling before the flexbox. They went from zero matches to all 52.
All 328 direct flex checks now match on fragment rectangles and pixels.

Across the two changes since `77429c3`, the before-and-after comparison
found **180 newly matching bounding boxes** and **227 newly matching
fragment lists** on 291 directly captured test and reference pairs.
No element lost either match. The [comparison commands](#parallel-flex-items-in-columns)
also report pixel changes and keep three uncaptured files in the WPT results.

Of the remaining 40 flex failures, 39 have at least one fragment edge
or count that differs from Chromium after rounding to CSS pixels.
Six test distributed space at column breaks, including the three row
cases numbered 094 through 096 and three column cases numbered 059
through 061. The other failure, `multi-line-row-flex-fragmentation-053.html`,
has matching fragment rectangles but shows 600 red pixels where its
reference is green. The first is at (8, 130). Its first row grew after
a forced break. The next check is whether background painting still
uses the height measured before that break.

Both hosts passed 366/366 browser feature checks. The Node screen run
passed **2,767/2,808** on the first attempt, down one from `ed02fe7`.
The only change was the [canvas font case](../ROADMAP.md#canvas-text-and-the-font-cache).
In separate one-worker runs on this build, both Goose hosts and Chromium
159 failed on a cold load and passed when the preceding page had loaded
the font. The first-attempt count above includes the failure.

All 51 layout suites and 618 retained animation frames passed. Print
results held at 15 pixel-exact comparisons and one expected difference,
70/70 CSS Break files, 177/180 CSS Page files, 19/19 content checks
and 458 structurally valid PDFs.

For a small follow-up, check how the flexbox discards distributed
space when a gap crosses a column edge. Six of the 40 cases exercise
that behavior. Compare the item offsets as well as the painted gap
rules, since changing offsets alone could leave a rule in the wrong
column. A larger change would share a single list of per-line breaks
and consumed space between layout, painting and positioned descendants.
That could prevent the stages from disagreeing about the height of a
row after it grows. It would also require tracking the lifetime and
memory cost of those records across nested layout passes. Neither
estimate is counted as a pass.


### Parallel flex items in columns

At [`ed02fe7`](https://github.com/mewhhaha/goose-surf/commit/ed02fe7), the native and
Node hosts gained **39 WPT passes** with no previous passes lost. These
are first attempts against each file's own assertions or reference.
Chromium 159 ran the same files. The selections overlap by 99 files.

| Selection | Goose `77429c3` | Goose `ed02fe7` | Chromium 159 | Both pass | Goose only | Chromium only | Neither |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Column checks](column-fragmentation.tsv) | 429/526 | 445/526 | 479/526 | 414 | 31 | 65 | 16 |
| [Flex fragmentation](flex-fragmentation.tsv) | 206/294 | 245/294 | 292/294 | 243 | 2 | 49 | 0 |
| Distinct files | 559/721 | 598/721 | 673/721 | 566 | 32 | 107 | 16 |

The original 99 flex files improved from 76 to 92 passes. The other
195 improved from 130 to 153. In the flex selection Goose passed
`multi-line-row-flex-fragmentation-058.html` and
`single-line-column-flex-fragmentation-043.html` where Chromium missed
its reference. The other 49 differences remain part of
[#44](https://github.com/mewhhaha/goose-surf/issues/44).

A wrapped flex column keeps a break list for each line in visual order.
In a row, moving one indivisible child to the next column leaves its
neighbor in place. The tallest continuation determines where the next
row starts. An absolutely positioned child resolves its insets across
the containing block's fragments. An empty editable flexbox also
reserves space for its caret.

The [direct layout checks](../test-engine-flex-columns.mjs) compare
every fragment rectangle and viewport pixel with Chromium. Of the 188
new layouts, 8 matched before and all 188 match now. They cover both
directions, reversed wrapping, item order, forced breaks with negative
margins, overflow and positioned descendants. The 88 existing cases
also pass.

We also compared each element's bounding box and full list of fragment
rectangles on the WPT pages. The [comparison tool](../tools/triage-fragments.py)
can now report when one element loses a match inside a page that
already differed. It flagged an extra empty column after overflowing
content on an intermediate build. In the final comparison it found
123 newly matching bounds and 154 newly matching fragment lists,
with no losses. Of 294 files, 291 could be captured directly. The
three skipped by the geometry tool remain included in the WPT run.

With the [pinned dependencies](../ROADMAP.md#animation-checks), use the
following commands to run the layout suites, repeat the flex selection
and compare a capture against one saved before the change. The parallel
runner keeps a separate log per suite under `out/`. After a successful
run it saves local durations in `out/layout-times.json` so slower suites
can start first next time. It discovers all suites on each run.
Use `--workers 1` to run them in sequence.

```sh
python3 tools/run-layout.py --workers 4
python3 - <<'PYLIST' > out/flex-files.json
import csv, json
rows = csv.DictReader(open('docs/flex-fragmentation.tsv'), delimiter='\t')
print(json.dumps([row['path'] for row in rows]))
PYLIST
export TESTS="$PWD/out/flex-files.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
WPT_LOOPBACK_SITES=1 KS_HOST=out/ks-serve RESULTS=out/flex-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/flex-node.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/flex-chrome.json node test/wpt-suite.mjs --list --chromium
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" out/flex-files.json --fragments --text-ranges --wpt-client \
  --reuse-references > out/flex-after.json
python3 tools/triage-fragments.py out/flex-after.json --before out/flex-before.json \
  --agreement --exact --out out/flex-changes
```

All 51 layout suites and 618 retained animation frames passed. Both
hosts passed all 366 browser feature checks. The Node host passed
2,768/2,808 screen tests on the first attempt with the same 40 misses.
On an intermediate build, the [canvas font test](../ROADMAP.md#canvas-text-and-the-font-cache)
also failed. In separate one-worker checks of the final build and
Chromium 159, both Goose hosts and Chromium failed on a cold load and
passed after the preceding page had loaded the font.

The 15 print comparisons stayed pixel-exact and the expected mismatch
remained visible. The paginated run passed 70/70 CSS Break files,
177/180 CSS Page files, 19/19 content checks and all 458 PDF structure
checks. The [same three CSS Page differences](../ROADMAP.md#page-boxes-and-fixed-content)
remain in the totals.

### Nested columns with repeated edges

At [`5ebe100`](https://github.com/mewhhaha/goose-surf/commit/5ebe100),
repeated padding and borders advance the outer fragments without
increasing the content height available to inner columns. When the
remaining height cannot fit two lines, an overflow column still
takes a whole line.

The [nested column comparison](../test-engine-nested-columns.mjs)
checks each fragment, individual line positions and the next
sibling where present. The original ten layouts kept all 175 line
positions. The separate `--sweep` grew from 14/22 to 22/22 matches
and from 601/630 to 630/630 line positions. In 39 additional cases
with 5px, 10px and 15px padding, matches rose from 6 to 39 and line
positions from 908 to 1,092. All 71 now run by default.

### Floats and overflow in columns

At [`20d845d`](https://github.com/mewhhaha/goose-surf/commit/20d845d),
native and Node both passed **416 of 526** [column files](column-fragmentation.tsv).
All 393 previous passes held. Both Goose and Chromium 159 passed 386.
Goose alone passed 30, Chromium alone passed 93 and both missed 17.
[#44](https://github.com/mewhhaha/goose-surf/issues/44) remains open.

The column planner now includes a float's margins when balancing
columns and keeps scroll containers intact. A zero-height box can
stay at the end of a column while its next sibling moves on. When a
float moves, an independent block can use the space it leaves behind.
This works for solid blocks and text with an existing break at the
column edge. Text that needs different line wrapping still needs a
layout pass using the available width in each column.

| Direct comparisons with Chromium 159 | Before | After |
| --- | ---: | ---: |
| [Float placement, scroll containers and writing modes](../test-engine-column-floats.mjs) | 2/38 | 38/38 |
| [Sequential overflow](../test-engine-column-overflow.mjs) | 50/56 | 56/56 |

The sequential layouts previously differed by 13,625 pixels. All
86 overflow layouts now match in both geometry and pixels, including
the following sibling. The default run includes the 56 sequential
layouts. Use `--sweep` to run just those 56.

Across the 431 static pages, rounded fragment matches rose from 221
to 244. The other 95 files require the WPT harness or resources and
remain in the 526-file result. In `float-017.html` both browsers now
match their own reference. The positions of all ten numbers agree.
Five line break elements still return different rectangles. The
[inspection tool](../tools/triage-fragments.py) can show the individual
rectangles on both pages using a saved capture with `--fragments`.

```sh
python3 tools/triage-fragments.py out/fragments.json --inspect '*/float-017.html' --exact
```

### Keeping neighboring fragments together

At [`81c89b1`](https://github.com/mewhhaha/goose-surf/commit/81c89b1),
native and Node both passed **393 of 526** [column files](column-fragmentation.tsv),
up 21 with no losses. Seven block cases, eight table cases, three flex
cases, two Grid Lanes cases and one balancing case gained passes.
Goose and default Chromium passed 363 in common. Goose alone passed
30, Chromium alone passed 116 and both missed 17.

An avoided break can come from the last child on one side or the
first child on the other. The column planner now considers both when
it chooses a cut. Forced breaks still take precedence. A table row
group ends at the last row when a break falls between rows. A break
inside a cell can still fill the available space. This distinction
changed three row group rectangles without changing their screenshots.

The [direct checks](../test-engine-column-keeps.mjs) went from 8/44
matches and 291,200 differing pixels to 44/44 and zero. Among the 431
static comparisons, exact rounded fragment matches with default
Chromium rose from 205 to 221. Differing pixels fell from 2,374,711
to 2,294,711. [Grid Lanes](column-lanes.tsv) reached 33/41, including
all 27 experimental Chromium passes. In both `row-early-breaks-001`
and `002`, Goose went from 9,600 differing pixels against its own
reference to zero. Experimental Chromium missed each by 11,200.
That explains why the direct difference against experimental Chromium
grew by 16,000 across those two files.

The [screen run](rendering-comparison.tsv) kept 2,766/2,808 passes.
Both hosts retained all 356 feature checks and 155/163 inline passes.
All 37 layout suites and 618 retained frames passed. Print held at
70/70 CSS Break, 177/180 CSS Page, 19/19 content checks, 15 exact
comparisons and one expected difference. #44 remains open for the
remaining column and print cases.

### Nested items in Grid Lanes

At [`89a31d5`](https://github.com/mewhhaha/goose-surf/commit/89a31d5),
both hosts passed **372 of 526** [column files](column-fragmentation.tsv),
up 17 with no losses. Fifteen gains came from [Grid Lanes](column-lanes.tsv)
and two from clipped grids with positioned descendants. Goose and
default Chromium passed 344 files in common. Goose alone passed 28,
Chromium alone passed 135 and both missed 19.

A lane can break inside an earlier item. In
`column-early-breaks-003.html`, a 20px spacer precedes two 20px blocks
inside a blue item. The next 60px item asks to stay with its neighbor.
Goose now leaves the first block in column one and moves the second to
column two with the 60px item. The blue background fills the remaining
80px in column one. Other lanes only wait when an item spans them.

The [direct comparison](../test-engine-lane-breaks.mjs) expanded from
20 to 61 layouts. The previous build matched 31 and differed by
190,536 pixels. The new one matched all 61 on fragment rectangles and
pixels. This includes floats, dense placement, margins, a caret line,
overflow, positioned children and balancing across two or three columns.
Balancing currently groups contiguous stacks of indivisible blocks.
Independent stacks with nested lines still need a shared way to resume
each lane during balancing.

Goose passed **31/41** Grid Lanes break tests, including all 27 that
experimental Chromium passed. Default Chromium passed six. On 37 static
pages, rounded fragment matches with experimental Chromium rose from
12 to 26. The harness also ran the four scripted files. For the float
in `column-single-lane-fragmentation-010.html`, the difference against
default Chromium grew by 1,000 pixels. Default Chromium missed the
reference by 6,500 pixels. Both Goose and experimental Chromium matched
their own references exactly and agreed on the rounded fragments.
The separate native Grid Lanes selection kept all 810 passes of 1,054.

The [screen run](rendering-comparison.tsv) reached 2,766/2,808. Only
the cache-sensitive canvas font file changed, as discussed below.
Both hosts kept 155/163 inline passes and all 356 feature checks.
All 36 layout suites and 618 retained frames passed. Print results
held at 70/70 CSS Break, 177/180 CSS Page, all 19 content checks,
15 exact page comparisons and one expected difference.

### Grid Lanes across columns

At [`62ff383`](https://github.com/mewhhaha/goose-surf/commit/62ff383), the native
and Node hosts reached **355 of 526** on the
[column selection](column-fragmentation.tsv). Both kept all 346
previous passes. Nine more files passed in the
[41-file Grid Lanes subset](column-lanes.tsv). The table records the
two Chromium configurations separately. Chromium 159 passed 6/41
by default and 27/41 with experimental features. This subset lives
under `css/css-break` and is separate from the
[1,054 Grid Lanes files](grid-lanes.tsv) under `css/css-grid`.

Consider a 100px column. In one lane a 20px item precedes two items
40px and 60px tall that should stay together. The pair belongs in
the second column. In the adjoining lane, a 150px item can use 100px
of the first column and 50px of the second. Treating the two lanes
as ordinary grid rows split the pair and left the second column too
short.

Goose now looks backward through each lane to measure the items
that should stay together, then places them in order. A spanning item
waits until all of its lanes are ready. The first version only looked
one item ahead. It failed both three-item chains in the
[direct comparison](../test-engine-lane-breaks.mjs). The final version
matches all 20 layouts on fragment rectangles and pixels, including
the sibling after the grid. The previous build matched none and
differed by 181,520 pixels.

This change covers contiguous stacks of empty block items in a leading
grid with a known column height and sequential fill. For a nested
block, the best break can fall between its children. The next local
improvement would consider those internal breaks in
`column-early-breaks-003.html` and `008.html`. Letting every lane
resume inside a child could also handle denser layouts, but would
require preserving those positions through grid placement and column
balancing. [#44](https://github.com/mewhhaha/goose-surf/issues/44)
remains open.

Goose now passes 16 of the 41 Grid Lanes files, up from seven.
All nine gains passed with experimental Chromium and failed with
default Chromium. On all nine, Goose matched the WPT reference
exactly. Compared with experimental Chromium, the 3,521 differing
pixels on each page were all within the first 34 rows, where the
instructions appear. Across the 37 static files in this group,
rounded fragment matches rose from three to 12. The remaining four
files ran in the WPT harness.

One difference grew against default Chromium. On
`column-early-breaks-011.tentative.html`, with reversed fill order,
the pixel difference increased from 8,721 to 9,521. Against the WPT
reference the difference fell from 2,400 to zero. Default Chromium
differs from that reference by 6,000 pixels. Both Goose and
experimental Chromium now place a 100px fragment in column two.
Default Chromium places a 20px fragment there.

Across all 526 files, Goose and default Chromium passed 338 in
common. Goose alone passed 17, Chromium alone passed 141 and both
missed 30. The separate native Grid Lanes suite held at 810/1,054.

The [Node screen run](rendering-comparison.tsv) passed 2,765/2,808.
The only change was a failure in
[`2d.text.draw.fontface.notinpage.html`](../ROADMAP.md#canvas-text-and-the-font-cache).
In separate one-worker runs, the previous native build, both current
hosts and Chromium 159 all failed on a fresh visit and passed after
`2d.text.draw.fontface.html` loaded the font. The first-run failure
remains in the table.

Both hosts kept 155/163 inline passes and passed 356/356 feature
checks. All 36 layout suites and 618 retained comparisons passed.
Native print kept 70/70 CSS Break files, 177/180 CSS Page files,
all 19 content checks, 15 exact comparisons and one expected
difference. All 458 PDFs passed `qpdf --check`.

The [benchmark report](benchmarks.md) uses saved Chromium and
Kitesurf trials. Goose led on 19 of 24 tasks, down from 23 on the
previous build. We checked the five slower tasks and the scripted
page separately on this busy machine. An initial alternating run
gave 19.88 ms versus 37.87 ms for DOM work as the system load rose
above 20 on 16 logical CPUs. To share the same load, we then ran
both packaged builds concurrently on separate CPU pairs.

| Task | `7be8cac` median ms | `62ff383` median ms |
| --- | ---: | ---: |
| Scripted page | 19.83 | 20.17 |
| DOM | 12.58 | 13.31 |
| App | 9.40 | 10.24 |
| Compute | 8.19 | 7.95 |
| Wasm validation | 4.16 | 2.84 |
| Wasm decoding | 5.14 | 5.52 |

Each median covers four groups of eight trials of
[`bench-browser.mjs`](../tools/bench-browser.mjs) with `CPU_TIME=1`.
The previous build ran on logical CPUs 2–3, then 4–5 twice, then
2–3 again. The new build used the other pair each time. The large
DOM gap shrank to 0.74 ms. Four tasks still measured slower, and
two measured faster. These timings do not establish the cause of
the changes. The chart data retains the original benchmark runs.

Run the direct comparison with the pinned shell. The script enables
Grid Lanes in Chromium. To compare WPT configurations, run the final
command once with `--chromium` and once with `--chromium-experimental`.

```sh
node test-engine-lane-breaks.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
python3 - <<'PY' > out/column-lanes.json
import csv, json
rows = csv.DictReader(open('docs/column-lanes.tsv'), delimiter='\t')
print(json.dumps([r['path'] for r in rows]))
PY
TESTS="$PWD/out/column-lanes.json" ONCE=1 VERIFY_MANIFEST=1 node test/wpt-suite.mjs --list --chromium
```

### Positioned children in columns

At [`7be8cac`](https://github.com/mewhhaha/goose-surf/commit/7be8cac), both
hosts gained nine passes on the [526 column files](column-fragmentation.tsv)
and kept all 337 previous passes. Of the 526 files, 338 passed in
both Goose and Chromium 159, eight passed only in Goose, 141
passed only in Chromium and 39 failed in both. The gains were all eight
`tall-content-inside-constrained-block` files and
`block-end-aligned-abspos-with-overflow.html`.

A 25px block fits below 50px of content in a 75px column. If its
first child is 50px tall and cannot split, the child overflows the
column. Moving the entire block to the next column left a gap. Goose
now uses the parent’s edge to decide whether it fits, then uses the
child’s height to place the next fragment. A following sibling and
overflowing contents can start in the next column together.

Absolutely positioned children and fixed children inside a transformed
ancestor can have different breaks from the surrounding text. Goose
resolves their position first, then lays out their fragments with the
remaining space in the first column and the full height in later ones.
An initial version lost `overflow-clip-025.html`. When an outer
column set has already split the inner one, Goose now preserves
those slices. That recovers the expected image. The inner rectangles
in that case still differ. Goose reports two 50px fragments and
Chromium reports four 25px fragments.

The [direct comparison](../test-engine-column-overflow.mjs) added 12
layouts with two starting positions, three positioning modes and
an optional nested block. All 12 differed on the previous build.
The first fix matched every pixel but still put the next sibling
in the wrong column in four cases. All 30 default layouts now match
Chromium on all client rectangles and pixels. The separate `--sweep`
improved from 48 to 50 of 56 matches. Differing pixels fell from
14,375 to 13,625. The six remaining differences include three cases
where unused space in an early column changes the following sibling,
two with margins and one with fractional flex shrink.

The [fragment triage tool](../tools/triage-fragments.py) groups the
[static comparisons](#repeated-table-sections-in-columns) by the first
difference in rounded fragment edges. It reports lost geometry matches
and increases in differing pixels on tests and references before
filtering the groups by WPT outcome. It exits with status 1 if any
path needs review. Each output file is a list that can go straight
back into the comparison tool or WPT runner. Use a new output directory
for each comparison.

```sh
python3 tools/triage-fragments.py out/fragments.json --before out/previous.json \
  --wpt out/columns-native.json --out out/column-groups
TESTS="$PWD/out/column-groups/shorter.json" ONCE=1 VERIFY_MANIFEST=1 node test/wpt-suite.mjs --list
```

To save repeated work on static fixtures, pass `--reuse-references`
to [compare-reftests.mjs](../tools/compare-reftests.mjs). It keeps the
four most common repeated references in memory for one run. At
800×600 that uses up to 11 MiB for RGB buffers, plus geometry. Goose
and Chromium still render every test. Leave this option off when
checking document transitions. The WPT runner is unchanged.

At `f3cd463`, using the cache saved 320 of 862 paired captures.
The full JSON reports were byte-identical. On 24 files sampled
at intervals of 18 from the static comparison, two uncached runs
took 5.98 and 7.42 seconds. The two cached runs between them took
3.89 and 4.19 seconds. The measured mean fell from 6.70 to 4.04
seconds. These are comparison times on a shared machine.

Across 431 static files, rounded fragment matches rose from 193
to 202. The number of differing test pixels fell by 98,000 to
2,446,686. No test or reference gained differing pixels. All 95
files skipped by the static diagnostic ran in WPT.

The [screen run](rendering-comparison.tsv) kept all 2,808 outcomes,
including 2,766 passes. Both hosts kept all 155/163 inline passes
and passed 356/356 feature checks. All 35 default layout suites
and 618 retained comparisons passed. Native print kept 70/70 CSS
Break files, 177/180 CSS Page files, 19/19 content checks, 15
exact comparisons and one expected difference. All 458 PDFs passed
`qpdf --check`.

On the 41 Grid Lanes files inside this selection, default Chromium
159 passed 6. With `--chromium-experimental` it passed 27. The
[main comparison](column-fragmentation.tsv) keeps the default results.
In 13 early-break files, Goose’s first differing fragment was shorter
than Chromium’s. For example, in `column-early-breaks-001.html` a
40px and a 60px item need to move together to column two. The other
lane splits a 150px item independently. Goose gives the container
only 50px in column two. Chromium with Grid Lanes enabled gives it
100px. Tracking break constraints within each lane could help this
group with a smaller change than supporting independent continuation
positions through nested grids, tables and flex containers.
[#44](https://github.com/mewhhaha/goose-surf/issues/44) remains open.

### Oversized children in columns

At [`f3cd463`](https://github.com/mewhhaha/goose-surf/commit/f3cd463), both
Goose hosts gained 15 passes and kept all 322 earlier passes on the
[526 column files](column-fragmentation.tsv). Both Goose and Chromium
159 passed 329. Goose alone passed eight, Chromium alone passed 150
and both missed 39. All 25 `monolithic-overflow` files now pass,
up from 12. The other gains were `soft-break-before-margin-001.html`
and `getclientrects-008.html`.

In a 60px column, Goose kept a 100px child with size containment
whole but painted only 60px of its parent’s background. That left
a 40px strip of the backdrop visible. The parent now includes the
child's height up to its own edge. A short explicit grid track still
ends where the author specified it.

Extending the break for every child fixed 13 files but broke four.
A neighboring cell can make 100px of progress while a 150px child
overflows the same column. For aligned stacks of blocks in the last
row, Goose now measures the space each cell needs before shifting any
children. The row advances by the longest flow. Each cell paints
behind its own children. This kept the four previous passes and fixed
two more files, one each in Grid and tables.

The [direct comparison](../test-engine-column-overflow.mjs) measures
client rectangles, including the following sibling, and every RGB
pixel against Chromium 159. Each test uses a 440 × 200 viewport.

| Comparison | Matching at `1db836f` | Matching at `f3cd463` | Differing pixels before | Differing pixels after |
| --- | ---: | ---: | ---: | ---: |
| Parallel cells | 0/18 | 18/18 | 506,700 | 0 |
| Sequential blocks, Flexbox, Grid and tables | 8/56 | 48/56 | 194,975 | 14,375 |

Run both with the pinned client and Chromium paths. At `f3cd463`
the second command failed on eight differences. The [later
run](#floats-and-overflow-in-columns) passes all 56.

```sh
core="$KITESURF_TEST_DEPS/node_modules/playwright-core"
node test-engine-column-overflow.mjs "$core" "$CHROMIUM"
node test-engine-column-overflow.mjs "$core" "$CHROMIUM" --sweep
```

Five differences involve where the next sibling starts after a
fixed-height container runs out of space. Two involve a 30px margin
in a flex column or table. The other is fractional flex shrink, where
the measured first height was 56.522px in Goose and 56.516px in
Chromium with identical pixels. [#44](https://github.com/mewhhaha/goose-surf/issues/44)
remains open. A general solution would track the space each block
consumes independently of its painted height through every nested
break. That would cover more than aligned stacks but would also
change how layout, painting and geometry share fragment coordinates.

Across the 431 [static comparisons](#repeated-table-sections-in-columns),
193 matched Chromium's rounded fragment edges, up from 177. All 25
oversized-child fixtures matched on this measure. Five of the 11
differences that bounding boxes hid are gone. No previous geometry
match was lost. RGB differences on the test pages fell by 80,350
pixels to 2,544,686. No test or reference page gained differing
pixels. The other 95 files still ran in WPT.

The [Node screen run](rendering-comparison.tsv) kept all 2,808
previous outcomes, including 2,766 passes. Both hosts kept all
155 passes on the 163 inline files and passed 356/356 feature checks.
All 35 default layout suites and 618 retained comparisons passed.
Native print kept 70/70 CSS Break files and 177/180 CSS Page files,
19/19 content checks, 15 exact comparisons and one expected
difference. All 458 PDFs passed `qpdf --check`. The [three remaining
print differences](print-differences.tsv) also occur in Chromium 159.

### Repeated table sections in columns

At [`1db836f`](https://github.com/mewhhaha/goose-surf/commit/1db836f), both
native and Node gained 24 passes and kept all 298 earlier passes on
the [526 column files](column-fragmentation.tsv). Goose now passes
**322** and Chromium 159 passes **479**. Both passed 314, Goose alone
passed eight, Chromium alone passed 165 and both missed 39.

All 24 gains came from the 31 repeated-section files, up from 4 to
**28**. Chromium passed all 31. In `header-after-break.tentative.html`
both browsers now report the same four table fragments, including
the 120px second fragment. A separate geometry check on the passing
`text-in-nested-multicol.html` still puts a `br` at x=23.11px in
Goose and 15.11px in Chromium. WPT compares the rendered image
against each browser's own reference page.

[The table comparisons](../test-engine-column-sections.mjs) exercise
headers, footers, both together, right-to-left columns, partial first
columns, border spacing and the quarter-height limit. They check
rectangles, 80 hit points per page and every screenshot pixel against
Chromium 159. At `6fb40f4`, 14/27 layouts matched, with 87,600 differing
pixels across the rest. At `1db836f` all 27 matched, including all 2,160
hit points. The pinned runner checks its own fixtures separately.

A 20px header and 20px footer leave room for 60px of body content
in a 100px column. Goose previously counted the two sections once
across the entire table. The break calculation now reserves their
space on each continuation. The same subtree paints and receives
clicks at each new offset. An absolutely positioned child follows
its containing block, so a child positioned outside the section
appears only once.

Chromium returns a rectangle for each repeated section at the first
copy's coordinates. The hit targets follow the visible copies. The
test checks both behaviors, including the block after the table.
The first implementation lost three clipped overflow files and an
uncontained text file. The final implementation retained all four.

Run the direct comparison and the focused WPT group with the pinned
dependencies and a native build.

```sh
node test-engine-column-sections.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
python3 - <<'PY' > out/sections.json
import csv, json
rows = csv.DictReader(open('docs/column-fragmentation.tsv'), delimiter='\t')
print(json.dumps([r['path'] for r in rows if '/table/repeated-section/' in r['path']]))
PY
TESTS="$PWD/out/sections.json" KS_HOST="$PWD/out/ks-serve" ONCE=1 VERIFY_MANIFEST=1 node test/wpt-suite.mjs --list
```

The [comparison tool](../tools/compare-reftests.mjs) now accepts
`--fragments`. It records the client rectangles of each element in
order and reports the first exact and rounded differences separately
from the bounding box. On all 526 column files, it compared 431 static
fixtures and skipped 95 needing the full harness or resources. The WPT
counts above include all 526. The extra measurements preserved the
earlier bounding box, text range and pixel results on all 27 static
repeated-section fixtures.

In 11 files the rounded bounds and text ranges agreed but individual
fragments differed. Both browsers passed three of those files,
including `repeated-section/block-in-inline.tentative.html`. Five of
the eight Goose misses involve a 100px child that cannot split inside
a 60px column. Its parent reports a 60px first fragment in Goose and
100px in Chromium across block, table and Flexbox layouts.

```sh
python3 - <<'PYLIST' > out/columns.json
import csv, json
rows = csv.DictReader(open('docs/column-fragmentation.tsv'), delimiter='\t')
print(json.dumps([r['path'] for r in rows]))
PYLIST
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" out/columns.json --wpt-client --text-ranges --fragments > out/fragments.json
```

Reusing the print code for section sizes kept the change local to
fixed-height column breaks. Three files still need nested column
layout, `balanced-inner-multicol.html` and both
`variable-fragmentainer-size` cases. A shared break plan could
carry the initial decision to repeat into later columns with less
space. That change would also affect balancing for ordinary content,
so [#44](https://github.com/mewhhaha/goose-surf/issues/44) stays open.

The [Node screen run](rendering-comparison.tsv) reached 2,766/2,808.
The only change was a pass for the [cache-sensitive canvas
test](#nested-column-breaks). We count it separately from table fixes.
Both hosts kept 155/163 inline files and passed 356/356 feature
checks. All 34 layout suites and 618 retained comparisons passed.
Native print kept 70/70 CSS Break files and 177/180 CSS Page files,
all 19 content checks, 15 exact comparisons and one expected
difference. The [three remaining print differences](print-differences.tsv)
also occur in Chromium 159.

### Nested column breaks

At [`6fb40f4`](https://github.com/mewhhaha/goose-surf/commit/6fb40f4), native and
Node each passed **298 of 526** [column files](column-fragmentation.tsv).
All 283 earlier passes held. Chromium 159 passed 479. Both passed 290,
Goose alone passed eight, Chromium alone passed 189 and both missed 39.
[#44](https://github.com/mewhhaha/goose-surf/issues/44) remains open.

The sixth line of `multicol-breaking-001.html` jumped 204px from the
first column instead of 102px. The outer layout moved lines that the
inner layout had already placed. The engine now keeps the measured line
positions and fits them into the inner columns available in each outer
fragment. Each copy of a cloned border consumes space. With a 25px
bottom border on three fragments, the last fragment grew from 75px
to the expected 125px.

All 13 `multicol-breaking-*` files and the first two
`multicol-rule-nested-balancing-*` files now match their own references.
The latter two also match Chromium pixel for pixel. Text rasterization
still differs between browsers on the former 13, including on their
reference pages. The [geometry test](../test-engine-nested-columns.mjs)
checks fragment rectangles and text starts separately.

The ten geometry cases rose from 1/10 to 10/10, with 175 of 175
line starts matching Chromium, up from 63. A separate 22-case sweep
varies line count and repeated padding. It rose from 1/22 to 14/22
and from 121 to 601 matching line positions out of 630. The eight
differences all involve 31–38 lines with 10px cloned padding in a
fourth outer fragment. In the 33-line case, Chromium puts the last
line in a third inner column even though the page requests two.
Goose kept two in that build. The [repeated edge
fix](#nested-columns-with-repeated-edges) resolves all eight cases.

The [reference diagnostic](../tools/compare-reftests.mjs) now loads
XHTML as XML through the WPT client. This brought coverage from
17 to 35 of the 36 nested files. All 70 comparisons with each browser's
own reference agreed with the pinned runner. The runner also executes
the scripted test `multicol-nested-006.html`. Use the pinned test
dependencies and Chromium with a native build in `out`.

```sh
core="$KITESURF_TEST_DEPS/node_modules/playwright-core"
node test-engine-nested-columns.mjs "$core" "$CHROMIUM"
python3 - <<'PY' > out/nested.json
import csv, json
rows = csv.DictReader(open('docs/column-fragmentation.tsv'), delimiter='\t')
names = ('multicol-breaking-', 'multicol-nested-', 'multicol-rule-nested-',
         'multicol-fill-balance-nested')
print(json.dumps([r['path'] for r in rows if any(n in r['path'] for n in names)]))
PY
node tools/compare-reftests.mjs "$core" "$CHROMIUM" out/nested.json \
  --wpt-client --text-ranges > out/nested-results.json
node test-engine-nested-columns.mjs "$core" "$CHROMIUM" --sweep
```

Reusing the existing line measurements fixed 15 files with a change
localized to column layout. The next two rule tests, 003 and 004,
contain tall blocks. Sharing a break plan across lines and block
descendants would also support nested overflow. That is a larger
change because painting and geometry must agree on each fragment.

The [screen check](rendering-comparison.tsv) passed 2,765/2,808,
one fewer than at `4532a7f`. The only change was
`2d.text.draw.fontface.notinpage.html` in
[#46](https://github.com/mewhhaha/goose-surf/issues/46). Both native
revisions, the new Node host and Chromium 159 failed on a cold visit.
All four passed after `2d.text.draw.fontface.html` loaded the font.
The first result stands.

All 33 layout suites, 618 retained comparisons and 356 feature checks
on each host passed. Both hosts retained 155/163 inline files. Native
print held at 70/70 for CSS Break and 177/180 for CSS Page, with all
19 independent content checks passing. The [three remaining print
differences](print-differences.tsv) also occur in Chromium 159.

### Inline groups and text edges

At [`8c79751`](https://github.com/mewhhaha/goose-surf/commit/8c79751),
both hosts passed **161/163** [inline files](inline-edge-alignment.tsv).
They retained all 155 previous passes. Chromium 159 passed 116 of the
same files. Both passed 116, Goose alone passed 45 and both missed two.
The [33 declared variants](text-edge-variants.tsv) are counted separately.

| Newly passing case | What changed | Earlier differing pixels against the Goose reference |
| --- | --- | ---: |
| `anonymous-inline-inherit-001` | Measure the entire aligned group on each line and use its baseline for visual runs. | 1,474 |
| `alignment-baseline-inline-box-003` | Apply a length shift to the selected text edge and let a later vertical alignment reset that edge. | 8,000 |
| `out-of-flow-002` | Move the float and its exclusion area by the first line's 30px trim. | 400 |
| `text-box-trim-end-002` | Read the font's nonzero alphabetic coordinate. The expected height is 125px. | 6,840 |
| `text-box-trim-half-leading-block-box-005` | Paint the parent outline after the child's white border. | 396 |
| `text-box-trim-multicol-014` | Keep interior column rows between spanners away from the multicol's outer trim. | 30,000 |

All six now have zero differing pixels against their references.
The two remaining files, `text-box-trim-start-001.html` and
`text-box-trim-end-001.html`, declare class queries. Without a query,
the reference has no class selecting a block size. Both browsers
measured a 150px test box and a 200px reference box. Both differed by
123,400 pixels for start trim and 78,400 for end trim. These failures
stay in the table. With the declared classes on both URLs, Goose
matched 33/33 references and Chromium matched 21/33.

The [direct check](../test-engine-inline-groups.mjs) went from 7/34 to
34/34. It checks vertical coordinates and heights on each fragment,
including wrapped and bidirectional runs, and every pixel in six
outline cases. The separate pixel count across text pages fell from
38,229 to 14,735. To include the two bare URLs in the diagnostic, run

```sh
KS_HOST="$PWD/out/ks-serve" node tools/compare-text-edges.mjs --include-base
node test-engine-inline-groups.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

All 859 native text results, 526 column results on each host and
2,808 Node screen results held file for file. The 431 static column
comparisons kept all rounded fragment matches. Two pixel changes
need tracking under #44. In `multicol-span-all-004`, the test and its
reference each differed from Chromium by 308 more pixels and still
matched each other. In `multicol-span-all-011`, a nested spanner
already failed. Its difference against the Goose reference rose from
2,618 to 2,787 pixels. Resolving nested spanners will require splitting
the surrounding block into runs before column balancing.

Both hosts passed 356/356 feature checks. All 38 layout suites and
618 retained frames passed. Print kept 15 exact comparisons, one
expected difference, 70/70 CSS Break, 177/180 CSS Page and all 19
content checks. All 458 PDFs passed structural checks.

### Button height and inline alignment

At [`4532a7f`](https://github.com/mewhhaha/goose-surf/commit/4532a7f), both
hosts passed **155 of 163** [inline files](inline-edge-alignment.tsv).
They retained all 153 previous passes. Chromium 159 passed 116.
Both passed 114, only Goose passed 41, only Chromium passed two and
both missed six. [#112](https://github.com/mewhhaha/goose-surf/issues/112)
tracked those eight. See the [later check](#inline-groups-and-text-edges).

In `empty-span-size-001.html` both browsers reported the same span
positions and the same 100px scroll offset. Five extra pixels came
from the outline of the final empty button. Chromium honored the
10px line height when the page supplied its own background and
border. Goose used the native 15px height. The engine now uses
the same styling decision for sizing and painting the button.

In `vertical-align-negative-leading-001.html` a 30px font sits in
a 10px line. The second row measured 10px in Goose and 30px in
Chromium. Aligning the children's line boxes with the parent's
font edges gives the row the required height. In a separate
comparison using embedded Ahem, the difference from the reference
fell from 95,880 to zero pixels in Goose. Chromium differed by 1,200.

[The new geometry check](../test-engine-inline-metrics.mjs) compares
button types, empty and filled labels, six vertical alignments and
fractional font sizes against Chromium 159. The first run exposed
a 1/64px error. For unitless line height, the engine now rounds the
font size to the nearest 1/64px before multiplying. For example, at
13⅓px and 1.75, the line height went from 23.328125px to 23.3125px.
All 14 groups matched exactly, up from one at `f230114`.

```sh
node test-engine-inline-metrics.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

All [33 text-edge variants](text-edge-variants.tsv) kept their exact
matches. The base files remain separate. The other six misses break
down as follows.

| File | First difference or disagreement |
| --- | --- |
| `anonymous-inline-inherit-001` | With a large child, the outer span starts at y=8 in Goose and y=66 in Chromium. |
| `text-box-trim-half-leading-block-box-005` | Both browsers agree on the boxes. Goose covers 396 orange outline pixels with the child's white border. |
| `out-of-flow-002` | The first float starts 30px too low in Goose. Chromium also fails the reference, with a different pixel pattern. |
| `text-box-trim-multicol-014` | The column spanner example is 650px tall in Goose and 600px in Chromium. Both miss the same reference. |
| `alignment-baseline-inline-box-003` | Both browsers draw identical tests and identical references. Within each browser, the two images differ by 8,000 pixels. |
| `text-box-trim-end-002` | The same comparison gives 6,840 pixels in both browsers. |

The next small change to test is positioning a leading float after
trimming the first line. That could address the 30px gap in one case.
A larger change would calculate the ascent and descent of an entire
aligned subtree before positioning it. That could also help nested
inlines and mixed baselines. It adds per-line work and needs checks
for continuations and bidirectional text.

The 2,808 screen results matched `747348f` file for file, including the
cache-sensitive font pass. Both hosts kept all 283 column passes.
Native repeated all 836/859 wrapping and alignment, 352/367 Flexbox and
718/729 Grid results from `263f373`. Both hosts passed 356/356 feature
checks. All 32 layout suites and 618 retained frames passed. Print kept
all 15 reference matches and the expected mismatch. The larger checks
repeated the [same results](#trimming-at-column-breaks), including the
three outstanding print files.

### Trimming at column breaks

The [inline selection](inline-edge-alignment.tsv) and the
[column selection](column-fragmentation.tsv) answer different questions.
The former checks text and alignment. The latter covers a larger range
of fragmented content, including tables, grids and flex items.
See [#112](https://github.com/mewhhaha/goose-surf/issues/112) and
[#44](https://github.com/mewhhaha/goose-surf/issues/44).

At [`747348f`](https://github.com/mewhhaha/goose-surf/commit/747348f)
the native and Node hosts agreed on every file. Both kept every pass
from `16aa82b`. Eleven inline files improved, all in multicolumn
layout. Seven other files improved in the separate column selection,
all testing widows and orphans. The Chromium column rerun reproduced
every previous outcome.

| Selection | Goose before | Goose now | Chromium 159 | Chromium alone passed | Both missed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Inline | 142/163 | 153/163 | 116/163 | 3 | 7 |
| Columns | 276/526 | 283/526 | 479/526 | 204 | 39 |

The line positions explained the first failure. In
`text-box-trim-multicol-001.html`, four 80px lines would ordinarily
take 320px. Trimming 20px from the first line and 20px from the last
leaves 280px, which fits the 290px column. Goose had put the fourth
line in the second column and placed it 20px too low. It now chooses
the break using the trimmed height and positions the next column's
lines from the trimmed start. A nested block with sliced decorations
still trims once. Cloned decorations repeat at each fragment.

In `widows-orphans-018.html` nine lines flow into columns that fit
four lines each. Moving the final three lines as a group produces
4/2/3. That leaves fewer than the required three lines in the middle
column. Preserving that minimum gives 4/3/2 and matches the reference.
The first experiment with automatic height also changed nested
columns and forced breaks, losing six previous passes. The revised
code treats only an unconstrained, standalone paragraph as having
unlimited room for sequential fill.

The [comparison tool](../tools/compare-reftests.mjs) accepts
`--text-ranges` with either client. It appends each text fragment's
rectangle to the element bounds using `Range.getClientRects()`.
To repeat the check, add `--text-ranges` to the [12-file
command](#nested-lines-and-text-trimming). Each browser matched its
own reference on 11 of those files. In seven of the 11, the reference
images themselves differed across browsers. In cases 009, 010 and 011,
the images matched across browsers, but some zero-width `<br>` boxes
had different reported positions. The spanner case, 014, failed in
both browsers.


Both hosts passed all 356 feature checks. All 31 layout suites and
618 retained frames passed. The [screen run](rendering-comparison.tsv)
passed 2,766/2,808, identical to `263f373`. The only new pass since
`16aa82b` involved the cache-sensitive canvas font. It still fails
on a cold visit. Print kept 15 exact matches, one expected difference,
70/70 fragmentation cases and 8/8 content checks. The larger print
run kept 177/180 and 11/11 content checks. The three misses were
`fixedpos-with-iframe-print.html`, `page-box-005-print.html` and
`page-name-abspos-002-print.html`. All 121 and 337 PDFs in the two
runs passed structural validation.

#### Text edges by writing direction

The [variant comparison](../tools/compare-text-edges.mjs) reads the
class queries declared in the start and end fixtures. It applies the
same query to the test and its reference on loopback, waits for the
fonts, then compares each browser's own images at 800 × 600. With the
pinned WPT checkout, Playwright dependencies and `CHROMIUM` set to the
159 headless shell, run

```sh
KS_HOST="$PWD/out/ks-serve" node tools/compare-text-edges.mjs > out/text-edge-variants.tsv
```

At [`f230114`](https://github.com/mewhhaha/goose-surf/commit/f230114),
Goose matched **all 33** references. It had matched 12 at `263f373` and
18 at `747348f`. Chromium 159 matched 21. The two base files still
count as failures for both browsers in the unparameterized suite.

Three variants only matched in Chromium before the change. They use
`vertical-lr`, which puts the alphabetic edge at the start and cap or
x-height at the end. Both browsers missed the other 12 variants, all
ideographic. For example, at 100px the test font places the top of
the ideographic face 15px below the top of the em box. The expected
height for start trim is 135px. Both browsers gave it 150px.

Goose now selects the over and under edges independently, getting
the signed coordinates from the horizontal or vertical OpenType BASE
table relative to the Roman baseline. It falls back to the natural
font edge if the requested metric is absent. In a separate check
we shifted all the horizontal coordinates by 75 font units and the
vertical coordinates by −100. The relative positions did not change.
All 33 still matched. This checks both origins with the default
script in the fixture. Script-specific selection remains unverified.

The new columns in the [variant results](text-edge-variants.tsv) give
the geometry and pixel counts for `f230114`. The [inline](inline-edge-alignment.tsv)
and [column](column-fragmentation.tsv) outcomes on both hosts and the
[screen](rendering-comparison.tsv) outcomes on Node matched `747348f`.
Both hosts passed 356/356 feature checks. All 31 layout suites, 618
retained frames, 15 print matches and the expected mismatch passed.

### Nested lines and text trimming

At [`16aa82b`](https://github.com/mewhhaha/goose-surf/commit/16aa82b),
Goose passed **142 of 163** [inline files](inline-edge-alignment.tsv)
on each host, up from 109 with no losses. The pinned Chromium 159
rerun passed 116. Both passed 102, only Goose passed 40, only Chromium
passed 14 and both missed seven. [#112](https://github.com/mewhhaha/goose-surf/issues/112)
remains open for 17 trimming files and four other inline cases.

| Change tested in order | Native passes | New passes |
| --- | ---: | ---: |
| Previous engine `263f373` | 109 | — |
| Accumulate trim requests from ancestors and read the line's own edge metrics | 123 | 14 |
| Expand the `text-box` shorthand and use the first line's font | 126 | 3 |
| Trim inline fragments and the last visible line across splits and clamps | 142 | 16 |

In `text-box-trim-accumulation-002.html` both browsers reported
`ex alphabetic` before the fix. Goose gave the inner block 100px of
height, compared with Chromium's 25px. The outer block requests a
trim at the start and the middle block requests a trim at the end.
Applying both to the inner line gave the expected 25px. Border and
padding stop propagation on their respective sides.

The [comparison tool](../tools/compare-reftests.mjs) can now load
local TrueType sheets under `/fonts/` with `--wpt-client`. It waits
for the fonts and uses the selected build's engine and assets.
It compared 32 of 37 files sampled after the shorthand change, up
from one. Five still needed the full runner. The five block-in-inline
pages had 39,200 to 46,700 pixels different from their references
before the last change. All five now match both their references
and Chromium pixel for pixel.

In `text-box-trim-end-002.html` both browsers drew the same test and
the same reference, with 6,840 pixels different between them. The file
still counts as a failure. Five height-based clamp pages matched their
references in Goose but missed in Chromium. The [full runner](../test/wpt-suite.mjs)
determines pass counts. The diagnostic only locates differences.

To reproduce the full run, follow the [inline instructions](#inline-alignment-and-text-trimming).
To inspect a subset, use the [hosted comparison](#browser-font-defaults-and-line-wrapping)
with the desired paths. For example, this selects the 12 remaining
multicolumn files from the pinned list.

```sh
python3 - <<'PYTHON' > out/trim-columns.json
import csv, json
with open('docs/inline-edge-alignment.tsv') as f:
    rows = csv.DictReader(f, delimiter='\t')
    print(json.dumps([r['path'] for r in rows if 'trim-multicol-' in r['path']
                      and r['16aa82b native'] != 'PASS']))
PYTHON
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" out/trim-columns.json --wpt-client > out/trim-columns-diff.json
```

Both hosts passed all 356 feature checks. The build passed 31 layout
suites, 618 retained-frame comparisons, 15 exact print comparisons,
one expected print difference and all 12 first-line references.
None of the 12 first-line screenshots matched across browsers.
The [Node screen run](rendering-comparison.tsv) passed 2,765 of 2,808.
Only the [canvas font cache test](../ROADMAP.md#canvas-text-and-the-font-cache)
changed from a pass to a failure. A cold visit failed on both the
previous and new native builds, the new Node build and Chromium 159.

### Browser font defaults and line wrapping

At [`263f373`](https://github.com/mewhhaha/goose-surf/commit/263f373)
the Node host passed **2,766/2,808** on the
[screen selection](rendering-comparison.tsv). It kept all 2,764 passes
from `43e9516`. The two additional passes have different explanations.

- The tab now matches its reference. Both browsers placed the green box
  50px from the text origin. With Liberation Mono its top was 50px from
  the viewport top. With Noto Sans Mono it was 51px down.
- The [canvas font cache case](../ROADMAP.md#canvas-text-and-the-font-cache)
  passed on Node and failed on native. It still fails on a cold visit
  in both browsers. Native passed **2,764/2,807**. The native runner
  omits the HTTPS file `chrome-bug-1289999-crash.https.html`. The
  remaining 2,806 results agreed.

Playwright installs a system monospace font on Linux when the browser
reports headless mode. The Puppeteer WPT driver leaves the fixed face
alone. Goose now advertises headless mode, uses the bundled Courier
substitute by default and applies `Page.setFontFamilies` to live frames
and newly loaded documents. A client disconnect removes its overrides.
The [feature check](../test/playwright-features.mjs) compares DOM and
canvas widths, a named face, the default family and explicit serif
before and after navigation. It passed in both Goose hosts and Chromium.
This covers the engine's supported faces. Arbitrary installed faces
and per-script overrides remain outside this check.

The [24 original #45 files](first-line-rechecks.tsv) passed in both
Goose hosts. Chromium 159 passed nine. Combining them with
[734 wrapping files](text-layout.tsv) and [103 alignment files](text-alignment.tsv)
gives **836/859** distinct passes on each host, up from 835.
The tab and `white-space-pre-wrap-trailing-spaces-021.html` gained passes.
**One previous pass was lost.** With the default fixed font, a clipped
glyph differs by one pixel at (18, 78) from the unclipped reference in
`text-wrap-balance-line-clamp-005.html`. Chromium differs by three pixels.
The system font restores the previous Goose match. The default failure
counts toward the 23 open cases in [#45](https://github.com/mewhhaha/goose-surf/issues/45).

The table counts differing pixels between the test and its reference
within each browser. These are separate diagnostic runs. Grid Lanes
was enabled in the pinned Chromium shell.

| File | Goose default | Chromium default | Goose system mono | Chromium system mono |
| --- | ---: | ---: | ---: | ---: |
| `tab-size-inheritance-001.html` | 0 | 0 | 40 | 40 |
| `column-dense-packing-001.html` | 0 | 0 | 9 | 6 |
| `inline-list.html` | 0 | 153 | 0 | 138 |
| `marker-text-matches-lower-greek.html` | 0 | 48 | 0 | 48 |
| `text-wrap-balance-float-005.html` | 0 | 2,548 | 0 | 2,732 |
| `text-wrap-balance-line-clamp-005.html` | 1 | 3 | 0 | 2 |

Rounding a list marker's width only during placement made the test and
its shrink-to-fit reference disagree. Goose now accounts for the run
boundary during sizing too. For balanced lines beside floats, a
fractional difference in available space could move a whole word.
Goose now favors more even text widths when the deviations in free
space differ by less than a layout unit (1/64px).

To reproduce with the [pinned WPT checkout](../ROADMAP.md#web-platform-baseline),
set `KITESURF_SRC` to the upstream checkout with Puppeteer installed and
build the native host. The [comparison tool](../tools/compare-reftests.mjs)
uses the two live hosts with `--wpt-client`. Its default remains offline
Goose compared with Playwright's Chromium. Add `--fixed-font=Monospace`
to apply the same font override to both clients.

```sh
cat > out/font-pages.json <<'JSON'
[
  "/css/css-text/tab-size/tab-size-inheritance-001.html",
  "/css/css-grid/grid-lanes/item-placement/dense-packing/column-dense-packing-001.html",
  "/css/css-lists/inline-list.html",
  "/css/css-lists/content-property/marker-text-matches-lower-greek.html",
  "/css/css-text/white-space/text-wrap-balance-float-005.html",
  "/css/css-text/white-space/text-wrap-balance-line-clamp-005.html"
]
JSON
for face in default system; do
  set -- --chromium-experimental --wpt-client
  if [ "$face" = system ]; then set -- "$@" --fixed-font=Monospace; fi
  node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
    "$CHROMIUM" out/font-pages.json "$@" > "out/font-$face.json"
done
```

[Grid Lanes](grid-lanes.tsv) reached **810/1,054**, including 85/85
dense layouts. Experimental Chromium passes 231 of the 244 remaining
files under [#37](https://github.com/mewhhaha/goose-surf/issues/37).
Standard Grid remained at 718/729 and Flexbox at 352/367 on both hosts.
The [inline selection](inline-edge-alignment.tsv) went from 104 to
**109/163**. All eleven parsing tests now pass. Chromium 159 also
missed the five newly passing files. The 54 remaining cases under
[#112](https://github.com/mewhhaha/goose-surf/issues/112) include
50 text-box-trim files and four other inline cases.

Both hosts passed 356 feature checks. The build passed 418 JavaScript
comparisons, 31 layout suites, 618 retained-frame comparisons, 15
exact print comparisons and one expected print difference. Both
browsers matched all 12 of their own [first-line references](../test/first-line.mjs).
None of the 12 screenshot pairs was identical across browsers. All 85
direct alignment states and four equivalent declarations matched.

Native Playwright passed 2,434 of 2,460, including all 1,884 expected
upstream passes. Eight failed and 18 were skipped. One additional
navigation pass was timing-sensitive. Puppeteer stayed at 384 of 422
with 12 failures and 26 skips.

The [charts](benchmarks.md) use the second run of the same binary.
Its system load was closer to the saved comparisons (7.5).
Both runs had the lowest browser memory use across all 24 tasks.

| Run | Median system load | Fastest against saved trials | 500 rows and PNG | Rotating trials, Goose / Chromium / Kitesurf |
| --- | ---: | ---: | ---: | ---: |
| Initial | 15.1 | 20/24 | 25.84 ms | 16.97 / 57.56 / 218.10 ms |
| Repeat | 9.2 | 21/24 | 16.37 ms | 17.77 / 55.23 / 232.87 ms |

Each rotating comparison ran the same page 12 times per browser.
Those results were more consistent across runs. The difference between
the two chart readings cannot be attributed to an engine change.

### Grid track font units

At `43e9516`, native and Node each passed **809 of 1,054**
[Grid Lanes files](grid-lanes.tsv). The six gains over `6da2896` were
four intrinsic sizing files, one alignment file and a baseline case. All earlier passes
held. The experimental Chromium 159 run and Goose share 796 passes.
Of 245 remaining Goose failures, Chromium passes 232 and fails 13.
Another 13 pass only in Goose. [#37](https://github.com/mewhhaha/goose-surf/issues/37)
remains open.

Four repeated `2ch` tracks measured 66.734375px across three fonts.
An ordinary `2ch` box on the same page already followed the selected
font. Grid used the fallback advance for the digit zero when it
resolved the track list during layout. It now resolves the list with
the grid's own font and rounds each fixed breadth to a layout unit
before summing. The total measured 72px in monospace, 60px in serif
and 66.6875px in sans-serif, exactly matching Chromium 159. The same
three checks with `calc(2ch + 1px)` matched too. The
[gridTrackFontUnits check](../test/playwright-features.mjs) changes the
font and the width available for auto-fill on a live page.

### Inline controls and fieldset captions

At [3557f23](https://github.com/mewhhaha/goose-surf/commit/3557f23), both hosts
passed **134 of 146** distinct [layout](control-layout.tsv) and
[form](form-controls.tsv) checks, up from 108. They passed all 106 layout
tests that Chromium 159 passes. The 16 additional layout passes include
tests that distinguish the computed display of a legend from the box it
uses for layout. A higher WPT count alone does not establish a visual match.

| Selection | `bdb9a17` | `3557f23` native and Node | Chromium 159 |
| --- | ---: | ---: | ---: |
| Control layout | 96/128 | 122/128 | 106/128 |
| Original form checks plus two declared variants | 14/21 | 14/21 | 11/21 |
| [Forms in vertical and sideways text](writing-modes.tsv) | 81/89 | 88/89 | 88/89 |
| All writing modes and ruby | 1,193/1,423 | 1,200/1,423 | 1,255/1,423 |

Both hosts passed 78/78 required-value assertions, 256/256 checks on
disabled controls, 20/20 label assertions and 11/11 input and change
event checks. The local form submission, validation timing and list box
checks also passed on Chromium. The submission checks compare the URL,
content type and encoded body received by the loopback server.

The first two rows overlap on three files. The last row includes the third.
The 1,423 files break down into 1,109 shared passes, 146 Chromium-only
passes, 91 Goose-only passes and 77 failures in both. The tentative
checkbox switch case still fails in all three runs. We used five workers,
31 seconds per file and no retries.

- [4914187](https://github.com/mewhhaha/goose-surf/commit/4914187) fixed
  sibling paint order, inline alignment, multiline labels, file inputs
  and scrolling on blur. The [paired control probe](../test/inline-controls.mjs)
  went from 48 to 72 matching overlap interiors and 90 to 180 matching
  line layouts. All ten editor comparisons matched. The full images
  still differ in 66 overlap cases, including glyph edges.
- [5d02112](https://github.com/mewhhaha/goose-surf/commit/5d02112) raised
  control layout to 107/128. Fieldsets kept their own formatting context
  across display changes. The first 80 [fieldset comparisons](../test/fieldset-display.mjs)
  went from six to 80 matches in both geometry and pixels.
- [db605c5](https://github.com/mewhhaha/goose-surf/commit/db605c5) reached
  115/128. All 19 button layout files passed. All 18 paired comparisons
  of buttons with surrounding text matched, up from zero.
- [be49a1e](https://github.com/mewhhaha/goose-surf/commit/be49a1e) reached
  122/128. The first eligible legend keeps its role while the other children
  are laid out. Its descendants use the fieldset padding box when positioned.
  Cutting the border on the correct side raised exact screenshot matches
  for vertical and sideways captions from zero to 32 without moving them.
- At `3557f23`, legends with table layout distribute width to their cells
  and account for inline margins during alignment. The last 48 comparisons
  went from 18 to 48 matches. All **160/160** fieldset pages matched in
  geometry and pixels. [Hit testing](../test/rounded-hit.mjs) now checks
  whether a pointer pixel touches a rounded edge. Disagreements fell from
  613 to zero across 96,000 points on five shapes.

#### Checking the cost of the control fixes

In [24 alternating pairs](control-script-trials.json) on the same machine,
the median time to render the 500-row page and capture a PNG changed by
less than a tenth of a millisecond. The middle halves of the samples
overlap. These measurements do not establish a speedup. Median memory
increased by 236 KiB.

| Native build | Median time | Middle half | Median CPU | Median browser-tree PSS |
| --- | ---: | ---: | ---: | ---: |
| `bdb9a17` | 23.95 ms | 23.45–25.45 ms | 21.07 ms | 24,864 KiB |
| `3557f23` | 23.87 ms | 22.69–24.73 ms | 20.10 ms | 25,100 KiB |

The earlier standalone measurement of `bdb9a17` was 14.70 ms. System
load was higher for the paired run. We refreshed the [three-browser
benchmarks](benchmarks.md) to compare all three under the same conditions.

#### What remains on controls

[#70](https://github.com/mewhhaha/goose-surf/issues/70) remains open.
All 12 remaining files in the 146-file union also miss in Chromium.
Seven are covered by the [original form review](#option-groups-and-form-controls).
The other five compare fieldsets against separate reference pages.
The [diagnostic tool](../tools/compare-reftests.mjs) now reads unquoted
HTML reference paths, allowing all five to be compared directly. It
keeps those measurements separate from WPT scores. The [pixel comparison
report](../tools/triage-fragments.py) groups the pages by which browsers
match their reference and which pages differ across browsers. It writes
the four counts to `pixels.tsv` and keeps skipped paths with their reasons.

| Test | Different pixels between browsers on test page | Different pixels between browsers on reference page |
| --- | ---: | ---: |
| `fieldset-painting-order` | 1,091 | 1,091 |
| `legend-block-margins-2` | 0 | 0 |
| `legend-block-margins` | 1,240 | 1,240 |
| `legend-display-rendering` | 70,431 | 16,100 |
| `legend-tall` | 1,489 | 1,539 |

In `legend-block-margins-2` each browser differed from its reference by
the same 27,334 pixels despite the exact cross-browser matches. In
`legend-display-rendering`, the first layout difference moved from
a 31.09375 px cell that should be 299 px wide to a ruby caption measuring
48 px tall against Chromium's 35 px. [#46](https://github.com/mewhhaha/goose-surf/issues/46)
tracks ruby metrics. The [list box check](../test/listbox-comparison.mjs)
still fails on 41 rounded pages with 3,536 different pixels. All 82
layouts and all 41 square-corner images match. None of the 20
[slider and meter images](../test/control-axes.mjs) matches exactly.

Run the paired checks with the pinned Playwright and Chromium paths.

```sh
node test/inline-controls.mjs "$PW_CORE" "$CHROMIUM"
node test/fieldset-display.mjs "$PW_CORE" "$CHROMIUM"
node test/rounded-hit.mjs "$PW_CORE" "$CHROMIUM"
node test/listbox-comparison.mjs "$PW_CORE" "$CHROMIUM"
```

To reproduce the five comparisons, use the same local WPT checkout.

```sh
python3 - <<'PYTHON'
import csv, json
from pathlib import Path
with open('docs/control-layout.tsv') as f:
    rows = csv.DictReader(f, delimiter='\t')
    paths = [r['path'] for r in rows if 'fieldset-and-legend-elements/' in r['path']
             and r['3557f23 native'] == r['Chromium 159'] == 'FAIL']
assert len(paths) == 5
Path('out/legend-comparison.json').write_text(json.dumps(paths))
PYTHON
node tools/compare-reftests.mjs "$PW_CORE" "$CHROMIUM" out/legend-comparison.json --wpt-client > out/legend-results.json
python3 tools/triage-fragments.py out/legend-results.json --pixels --out out/legend-report
```

At `3557f23` all 359 feature checks passed on each host. The 49 layout
suites and 618 retained frames passed. Native kept the same 2,768/2,808
screen passes and 393/526 column and fragmentation passes as `bdb9a17`.
The intermittent canvas font test failed at `4914187` and `db605c5`.
It also failed in an isolated Chromium run. Print retained all 15 exact
comparisons and the expected mismatch, 70/70 CSS Break, 177/180 CSS Page,
19/19 content checks and 458 structurally valid PDFs.

### Form controls in vertical and sideways text

[740883d](https://github.com/mewhhaha/goose-surf/commit/740883d) raised
the form subset from **37 to 78 of 89** files on both hosts. Controls
now measure their rows, columns and labels along the correct axes.
Sliders, progress bars and meters paint from the start of the line.
Clicking, dragging and arrow keys follow the same direction as the thumb,
including the upward progression of left-to-right `sideways-lr` text.

At [bdb9a17](https://github.com/mewhhaha/goose-surf/commit/bdb9a17), three
more files passed. List boxes scroll along the block axis and reveal
the selected option. Moving through a multi-select list with an
unmodified arrow key replaces the selection. A reversed axis with
no room to scroll now returns positive zero. The [writing-mode and
ruby comparison](writing-modes.tsv) records all 1,423 results.

| Selection | Before | At `740883d` | At `bdb9a17` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| Forms in writing modes | 37/89 | 78/89 | 81/89 | 88/89 |
| All writing modes and ruby | 1,149/1,423 | 1,190/1,423 | 1,193/1,423 | 1,255/1,423 |

The native and Node hosts agreed on every file. All 44 gains also pass in
Chromium. [#70](https://github.com/mewhhaha/goose-surf/issues/70) then
covered four checkbox and radio baseline comparisons, multiline input
buttons, file input direction, text scrolling on blur and a tentative
switch control test. Chromium also misses the switch test.

The [control comparison](../test/control-axes.mjs) measures actual
positions and dimensions because a mismatch reference can pass whenever
two images differ. The two browsers agreed on 140 sizes, 60 colored
track bounds, five list-box scroll comparisons and 12 select defaults.
None of the 20 track screenshots was pixel-identical. The size checks
cover default controls, including inherited writing modes. They do
not establish full agreement on labels or on controls styled by authors.

The list-box checks exposed a separate CSS bug. When a rule declared
`overflow-block` before an inline style set `writing-mode`, the cascade
chose the physical axis too early. Deferring overflow resolution until
the writing mode is known raised direct matches from 11/35 to 35/35.
The [overflow and scroll selection](logical-overflow.tsv) includes
`logical-overflow-001.html`, which tests that ordering on ordinary blocks.

Run the comparisons with pinned Playwright and Chromium 159. The two
interaction checks also run on the native and Node hosts.

```sh
node test/control-axes.mjs "$PW_CORE" "$CHROMIUM"
node test/playwright-features.mjs --chromium sliderWritingModes listBoxArrows
KS_HOST=out/ks-serve node test/playwright-features.mjs sliderWritingModes listBoxArrows
KS_HOST= node test/playwright-features.mjs sliderWritingModes listBoxArrows
```

Both hosts passed 114/114 overflow and scrolling files at `bdb9a17`.
Chromium 159 passed 105. The separate [control layout](control-layout.tsv)
selection stayed at 96/128 between these two commits, and the
[original form checks](form-controls.tsv) stayed at 12/19 plus both
selection variants. No assertion counts decreased. Both runs used five
workers, a 31-second timeout and no retries.

At `bdb9a17` all 359 feature checks passed per host. The 49 layout suites
and 618 retained frames passed. The wider screen run passed 2,768/2,808,
up one from `740883d` because the intermittent canvas font test passed
this time. The 526 fragmentation and multicolumn files stayed at 393
passes. Print retained all 15 exact raster comparisons and the expected
mismatch, 70/70 CSS Break, 177/180 CSS Page, 19/19 content checks and
458 structurally valid PDFs.

### Text shadows on decorations and SVG

At [2a779e6](https://github.com/mewhhaha/goose-surf/commit/2a779e6),
both hosts passed **351/387** [text-decoration files](text-decoration.tsv).
All seven gains also pass in Chromium 159. Three cover unblurred
shadows on decorated text, three cover SVG fill, stroke and dashes,
and one covers propagation through `display: contents`. The two hosts
agreed on all 387 files and retained every previous pass. Their
[writing-mode and ruby results](writing-modes.tsv) stayed at 1,149/1,423.

| Selection | Both browsers pass | Goose Surf alone passes | Chromium alone passes | Both miss |
| --- | ---: | ---: | ---: | ---: |
| [#123](https://github.com/mewhhaha/goose-surf/issues/123) · 144 emphasis files | 82 | 46 | 0 | 16 |
| [#124](https://github.com/mewhhaha/goose-surf/issues/124) · 243 other files | 208 | 15 | 9 | 11 |

SVG text still lacks blurred shadows. Painting shadows per text run
can also give the wrong stacking order when neighboring runs overlap.

All 49 layout suites, 357 feature checks per host and 618 retained
frames passed. The wider screen run passed 2,767/2,808. The only loss
from `e6a3fcb` was the intermittent canvas font test
`2d.text.draw.fontface.notinpage.html`. It also failed in isolation in
both Goose Surf and Chromium. Print matched 15/15 page counts and
rasters plus the expected mismatch. CSS Break passed 70/70, CSS Page
177/180 and content checks 19/19. All 458 PDFs passed structural checks.

### Underlines across fragments

At `e6a3fcb` the native and Node hosts each passed **344/387**
[text-decoration files](text-decoration.tsv), 15 more than at `4afd0eb`.
Both preserved every existing pass. Thirteen of the gains also pass in
Chromium 159. The two other gains are `text-decoration-skip-ink-upright-001`
and `text-decoration-thickness-vertical-002`, which still need direct
comparison. Both writing-mode runs also gained
[`text-shadow-sideways-001`](writing-modes.tsv), reaching 1,149/1,423.

Underlines now follow the decorating ancestor's baseline through raised
text. Vertical and sideways lines use the same inset and glyph clipping
code as horizontal text. Earlier sizing passes could leave fragments
before the first real line, making the painter skip the starting inset.
Only the final line range now counts. A sideways heading also wrapped
to four lines instead of one because available space was measured
from the wrong end of its containing block.

The [decoration comparison](../test/decoration.mjs) measures ink in five
writing modes at three thicknesses and three offsets. All 45 Ahem masks
match Chromium at the coverage threshold. All 45 serif stripes match in
position and thickness. None matches the full mask because the serif text
extends one pixel farther along the line. Run it with the same pinned
environment as the emphasis check.

```sh
node test/decoration.mjs "$PW_CORE" "$CHROMIUM"
```

### Emphasis marks and ruby across writing modes

At [4afd0eb](https://github.com/mewhhaha/goose-surf/commit/4afd0eb)
the native and Node hosts each passed **329/387** [text-decoration
files](text-decoration.tsv), up from 224 at `be99b96`. They agreed on
every file and kept every previous pass. Chromium 159 passed 299.
The three runs used the pinned selection and commands in
[Text decorations across blocks](#text-decorations-across-blocks).

| Selection | Both browsers pass | Goose Surf alone passes | Chromium alone passes | Both miss |
| --- | ---: | ---: | ---: | ---: |
| [#123](https://github.com/mewhhaha/goose-surf/issues/123) · 144 emphasis files | 82 | 46 | 0 | 16 |
| [#124](https://github.com/mewhhaha/goose-surf/issues/124) · 243 other files | 189 | 12 | 28 | 14 |

Emphasis now follows the text's grapheme boundaries and writing mode.
Marks use the space available above the first line and stack outside
ruby annotations. All 54 position files pass. The 16 shared emphasis
misses cover seven style files, six ruby files, one color file, one
line-height file and one punctuation file. A shared miss still needs
investigation.

**Checking the rendered marks.** A reference page can reproduce the
same bug. In an intermediate build two ruby tests passed while the
mark overlapped the pronunciation. Fixing that overlap revealed the
differences from their nested ruby references. A [direct Chromium
check](../test/emphasis.mjs) compares 72 line boxes, 18 complete
thresholded ink masks and 12 ruby layouts. All passed. It checks the
side of the annotations and that their rows stay separate.

The [full-page comparison](text-emphasis-ink.tsv) includes paragraphs,
font antialiasing and instructions. On 131 comparable pages the count
of differing pixels fell from 630,475 to 623,104. It grew on 83 pages,
fell on 40 and stayed unchanged on eight. None was an exact screenshot
match. Summing absolute differences over all three color channels gives
a complementary measure of their magnitude. It fell from 134,670,664 to
125,553,876, improving on 104 pages and worsening on 22. For example,
the filled-shapes page matches its Goose Surf reference but the main
container is 724 px tall versus 718 px in Chromium. The other 13 files
require harness or resource support and remain in the WPT counts.

With the pinned paths for Playwright Core, Chromium, WPT and the
Kitesurf checkout set as in the other layout tests, run the direct checks
from the repository root.

```sh
node test/emphasis.mjs "$PW_CORE" "$CHROMIUM"
awk -F '\t' 'NR>1 {print $1}' docs/text-emphasis-ink.tsv | jq -Rs 'split("\n")[:-1]' > out/emphasis.json
node tools/compare-reftests.mjs "$PW_CORE" "$CHROMIUM" out/emphasis.json --wpt-client --fragments --reuse-references > out/emphasis-comparison.json
```

**Other writing modes.** Splitting odd leading consistently in vertical
lines also fixed four [writing-mode and ruby files](writing-modes.tsv).
Native went from 1,144 to 1,148 of 1,423, with no losses. Node agreed
on all files. Chromium passed 1,255. Of the 275 remaining cases, 197
pass in Chromium, including 51 form controls and one ruby file. The
table maps the remaining work to #40, #70 and #46. The discovery run
also picked up `css/css-writing-modes/tools/generators/template.html`,
which errored on both native builds. It is a generator template and
is excluded from the three-browser comparison.

**Regression checks.** All 49 layout suites, 357 feature checks on each
host and 618 retained frames passed. The screen run passed 2,767/2,808,
one fewer than the previous run. The sole change was the cold canvas
font case `2d.text.draw.fontface.notinpage.html` in #46. Isolated cold
runs failed on both native builds, the new Node host and Chromium 159.
Print retained 15 exact comparisons, one expected difference, 70/70
CSS Break, 177/180 CSS Page and all 19 content checks across the two
selections. All 458 PDFs passed structural checks.

### Grid sizing across writing modes

At `be99b96`, both hosts passed **727/731** [Grid files](grid-tracks.tsv)
including all 709 Chromium 159 passes. The three gains over `4d282a1`
complete [#122](https://github.com/mewhhaha/goose-surf/issues/122).
A vertical item can wrap to a different width when a row shrinks below
its maximum, when extra space is distributed between rows, or when
another item changes the column widths. Remeasuring after those sizes
resolve gives the item its actual span. Stretched items already use the
available space after margins.

[Static comparisons](#comparing-static-checklayout-fixtures) across
the same 144 pages gained three exact geometry matches (92 to 95)
and three exact computed track matches (135 to 138). All six gains
came from the three writing-mode files. Exact screenshots stayed at
38. The other 587 pages need the full test harness or other resources.
Save a capture before and after the change, then run

```sh
python3 tools/compare-layout-runs.py out/grid-before.json out/grid-after.json --out out/grid-delta.tsv
```

The [comparison tool](../tools/compare-layout-runs.py) rejects different
settings, path sets and skips. Losing an exact match in any category
returns a failure even if another page starts matching.

The four shared WPT failures remain in [#37](https://github.com/mewhhaha/goose-surf/issues/37).
The two tentative serialization files each had the same 36 failures on
both hosts and Chromium. The subgrid aspect-ratio case had the same
failed assertion in all three runs. In the automatic-margin reftest
the square matches, but the [caption differs from the reference](#grid-sizing-evidence-for-issue-36).

#### Generated images arriving after layout

An intermediate native build missed `grid-item-replaced-content-url-001`
by 41,400 pixels. [A controlled load](../test/playwright-features.mjs)
now holds the image response until the page has read the item and column
sizes. Before the fix both hosts kept a 300×150 placeholder after decoding
a 32×16 PNG. Chromium used the decoded size. Marking the replacement as
a layout dependency made all three repeated runs per host measure a
32×16 item and a 32-pixel column. Both hosts passed the original file
in the full run.

```sh
KS_HOST=out/ks-serve node test/playwright-features.mjs generatedImageRelayout
node test/playwright-features.mjs generatedImageRelayout
node test/playwright-features.mjs --chromium generatedImageRelayout
```

### Text decorations across blocks

A decoration propagated into another block now uses that block's font
metrics for line thickness and placement. The decorating ancestor still
supplies the line style and color. The change fixed
`column-grid-lanes-container-baseline-006a` (36 differing pixels to zero
against its reference) and `text-decoration-subelements-004`.
Both hosts passed **1,040/1,054** [Grid Lanes files](grid-lanes.tsv),
including 1,025 of the 1,028 experimental Chromium passes. Geometry
still matches on 280/292 comparable pages.

The new [text-decoration comparison](text-decoration.tsv) covers 387
testharness and reference files under `css/css-text-decor` in the
pinned checkout. Native passed 223 before this change. Both hosts now
pass 224. Chromium 159 passes 299. The browsers share 207 passes and
71 misses. Goose Surf alone passes 17 and Chromium alone passes 92.
Among Goose Surf's 163 misses, 120 filenames start with `text-emphasis-`
and 43 cover other decorations. Of those, 63 and 29 respectively pass
in Chromium. Count the shared failures separately when investigating
differences from Chromium.

```sh
python3 -c 'import json; print(json.dumps([s.split("\t")[0] for s in open("docs/text-decoration.tsv").readlines()[1:]]))' > out/decor.json
export TESTS="$PWD/out/decor.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1 RESULTS=out/decor-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/decor-node.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/decor-chromium.json node test/wpt-suite.mjs --list --chromium
```

The final build passed 357 feature checks on each host, 49 layout
suites, 618 retained frames and all 72 direct image comparisons.
The 2,768/2,808 screen result preserved the previous passes.
The [canvas font case](../ROADMAP.md#canvas-text-and-the-font-cache)
failed during intermediate runs and passed on the final run.
The two print selections covered 458 PDFs. All 15 exact comparisons
and 19 content checks passed. CSS Page still has three failures.

### Grid row constraints and generated images

At `4d282a1`, both hosts passed **724/731** [Grid files](grid-tracks.tsv)
on their first attempts, up from 713. All earlier passes held. Both hosts
and Chromium 159 passed 706. Goose Surf alone passed 18, Chromium alone
passed three, and both missed the same four files listed in the
[initial comparison](#grid-track-sizes-and-nested-subgrids).

- [#120](https://github.com/mewhhaha/goose-surf/issues/120) passed all six
  height cases. The second row sizing pass now applies the maximum before
  the minimum and uses the resulting content height for percentages and
  flexible tracks. The same change brought [exact Grid Lanes geometry](grid-lanes-sizing.tsv)
  from 279 to 280 of 292 comparable pages, with 89 excluded. The separate
  WPT result stayed at 1,039/1,054.
- [#121](https://github.com/mewhhaha/goose-surf/issues/121) passed all four
  image files, including the previous Node discrepancy. Ordinary replacements
  use the image ratio. Generated images sit inside the pseudo-element's line
  box. Exact geometry, styles and pixels rose from 6/72 to **72/72** in the
  [PNG and SVG comparisons](../test-engine-generated-images.mjs), removing
  161,920 differing pixels across block, Grid and Flexbox layouts.
- [#122](https://github.com/mewhhaha/goose-surf/issues/122) gained two cases
  covering hidden items and stretch sizing. Three orthogonal layouts remained.
- The large-grid test in [#37](https://github.com/mewhhaha/goose-surf/issues/37)
  now passes for 9,999 explicit and 19,998 implicit tracks per axis. The
  engine parses each repeat pattern once and shifts its names for each copy.

All 49 layout suites, 618 retained frames, 356 feature checks per host,
367 Flexbox files and 296 aspect ratio files passed. The screen run
passed 2,768/2,808 including the intermittent font test. The print runs
kept all 15 exact comparisons and 19 content checks, with 177/180 CSS
Page files passing.

#### Comparing static checkLayout fixtures

For pages without a match reference, the [comparison tool](../tools/compare-reftests.mjs)
can remove standard reporting scripts and a simple `checkLayout` call,
inline local support CSS and fonts, then compare the same document in both
browsers. The JSON shows the first differing box and property and both
complete lists. Dynamic pages and unsupported resources are marked skipped.
Run the [ordinary WPT suite](#grid-track-sizes-and-nested-subgrids) for
actual assertions.

```sh
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" out/grid-paths.json --wpt-client --check-layout \
  --styles=grid-template-rows,grid-template-columns > out/grid-boxes.json
```

Of 731 inputs, 144 could be compared and 587 were skipped. Exact element
geometry rose from 89 to 92 pages, matching row and column values from
129 to 135, and exact screenshots from 35 to 38. A page may satisfy its
WPT assertions while differing elsewhere, including in explanatory text.

### Grid area percentages

[3a9145c](https://github.com/mewhhaha/goose-surf/commit/3a9145c) fixed
all nine files in [#119](https://github.com/mewhhaha/goose-surf/issues/119).
Both hosts passed **713 of 731** [Grid files](grid-tracks.tsv) on the first
run, up from 703 native and 702 Node. Neither lost a pass. A tenth gain
on both hosts was `grid-auto-repeat-max-size-001.tentative`. The extra Node
gain was the intermittent image case tracked by #121.

Percentage offsets now use the item's area. Padding retains its original
inline basis when the child changes writing mode. For an absolute child
in a 50px track, `1 / 1` gave 50px of padding at 100%, while `1 / auto`
reached the container edge. The [114 comparisons](../test-engine-grid-area.mjs)
check geometry, padding, all four computed insets and every pixel against
Chromium 159. Exact matches rose from 0 to 114, and differing pixels fell
from 117,072 to zero. A trial matched every pixel while still reporting
incorrect styles in 92 cases.

All 48 layout suites, 618 retained frames and 356 feature checks per host
passed. The screen run kept the same 2,767/2,808 passes. The print runs kept
15 exact comparisons, 70/70 break files, 177/180 page files and all 19
content checks. The [earlier run](#grid-track-sizes-and-nested-subgrids)
includes the commands and initial issue mapping.

### Grid track sizes and nested subgrids

[70d8281](https://github.com/mewhhaha/goose-surf/commit/70d8281) preserves
both edges of a track when its gap exceeds its width. Only the final
span clamps to zero. Nested subgrids now reuse the baseline group from
the ancestor that sized the tracks. In [312 direct comparisons](../test-engine-subgrid.mjs)
with Chromium 159, exact matches rose from 104 to 312 and differing
pixels fell from 1,102,072 to zero.

The [wider Grid selection](grid-tracks.tsv) overlaps the alignment and
screen runs. Each browser runs the same WPT assertions and reference pages.
The Chromium column uses its default settings.

| Selection | 05cadb0 native | 70d8281 native | 70d8281 Node | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| Track sizing and items | 577/603 | 577/603 | 576/603 | 585/603 |
| Subgrids | 122/128 | 126/128 | 126/128 | 124/128 |
| Combined | 699/731 | 703/731 | 702/731 | 709/731 |

Both hosts gained `subgrid-baseline-007`, `008`, `009` and
`subgrid-own-column-gap-does-not-inflate-intrinsic-width`. Native and
Chromium shared 685 passes. Native alone passed 18, Chromium alone passed
24, and both missed four. The shared misses include two tentative
serialization tests, an aspect ratio and automatic margin placement.
The single host difference, `grid-item-replaced-content-url-001`, passed
on both hosts in isolation. The table keeps the first results.

| Follow-up | Initial cases |
| --- | ---: |
| [#119 Percentage padding and offsets](https://github.com/mewhhaha/goose-surf/issues/119) | 9 |
| [#120 Row height constraints](https://github.com/mewhhaha/goose-surf/issues/120) | 6 |
| [#121 Replaced images, including the Node discrepancy](https://github.com/mewhhaha/goose-surf/issues/121) | 3 |
| [#122 Intrinsic contributions and orthogonal spans](https://github.com/mewhhaha/goose-surf/issues/122) | 5 |
| [#37 Track limits, auto-repeat and the four shared misses](https://github.com/mewhhaha/goose-surf/issues/37) | 6 |

With the [pinned WPT setup](../ROADMAP.md#animation-checks), extract
the first column as a JSON list. Set `KS_HOST` to the native host or
unset it for Node. For the reference run, unset `KS_HOST`, set
`CHROMIUM` and add `--chromium` with a separate results file.

```sh
tail -n +2 docs/grid-tracks.tsv | cut -f1 | jq -R . | jq -s . > out/grid-paths.json
TESTS=out/grid-paths.json RESULTS=out/grid-run.json ONCE=1 WORKERS=5 TIMEOUT=31000 \
  VERIFY_MANIFEST=1 node test/wpt-suite.mjs --list
python3 tools/compare-wpt.py 'docs/grid-tracks.tsv::70d8281 native' out/grid-run.json \
  --reference 'docs/grid-tracks.tsv::Chromium 159'
```

All 47 direct layout suites and 618 retained frames passed. The screen
run passed 2,767/2,808. The one change was the intermittent canvas
font test in [#46](https://github.com/mewhhaha/goose-surf/issues/46),
which also failed on both old and new native builds in isolation.
The print checks retained all 15 exact comparisons and 19 content checks.

### Grid Lanes placement and inherited lines

[277d8f7](https://github.com/mewhhaha/goose-surf/commit/277d8f7) raised
the [Grid Lanes result](grid-lanes.tsv) from 1,035 to **1,039 of 1,054**
on both hosts. All four gains also pass in experimental Chromium 159.
Of the remaining 15, four pass only in Chromium and 11 fail in both.
Goose passes 15 files that Chromium misses. The 729-file Grid selection
held at 720 passes, including all 683 Chromium passes.

- In `grid-lanes-row-tracks-recompute-child-positions-001.html`, adding
  named areas had switched the layout from rows to columns. The
  declared tracks now determine the default direction.
- In `grid-lanes-subgrid-002e.html`, a subgrid moved after measurement
  and kept the first two column widths. It now takes its tracks from
  the chosen position, even when both spans have the same total width.
- In `row-line-names-005.html`, an orthogonal child reported inherited
  lines on the stacking axis. The computed style now reflects which
  axes actually inherited tracks.
- In `row-line-names-008.html`, a direction change reversed the wrong
  names. Explicit line names reverse with direction on both axes.
  Area boundaries keep their local indices.

The [sizing suite](../test-engine-lane-sizing.mjs) adds 49 comparisons.
On the previous build, 1,118 of 1,155 matched and 49,120 pixels
differed. All 1,155 now match in geometry, requested styles and pixels.
[Direct layout agreement](grid-lanes-sizing.tsv) rose from 276 to
**279 of 292** test pages. The additional exact matches are
`row-line-names-008.html`, `-010.html` and `-015.html`. The latter two
already passed their own references. The 89 pages requiring the WPT
harness remain outside that comparison.

A separate experiment matched Chromium on `column-track-sizing-002.html`
by skipping distribution to tracks with fixed minimums. It lost
`grid-gutters-and-flex-content-001.html`. The experiment and Chromium
both produced widths of 80 and 39 px where the test expects 81 and 90.
[Grid's space distribution algorithm](https://drafts.csswg.org/css-grid-2/#extra-space)
includes a step for tracks outside the initial set. We kept that step
and the existing pass. The Grid Lanes disagreement remains counted.

### Text before inline boxes

At [05cadb0](https://github.com/mewhhaha/goose-surf/commit/05cadb0), exact
[Grid Lanes geometry matches](grid-lanes-sizing.tsv) rose from 267 to
**276 of 292** test pages. The eight `subgrid-auto-fill` pages and
`row-line-names-012.html` already matched their references in each
browser. In a row of 107 px boxes separated by spaces in 10 px
monospace, the third box started at 226.015625 px in Goose and
226.03125 px in Chromium. Each atomic inline ends a text run. Sizing,
wrapping and placement now round the preceding run to a layout unit
at that boundary. Rounding before line breaking left seven comparisons
off by 1/64 px on the next line.

The [80-case comparison](../test/atomic-inlines.mjs) measures widths
and positions at four font sizes. **17 of 80** layouts matched before
and **80 of 80** match now. Exact images rose from 15 to 16. All 16
space-only comparisons now match pixel for pixel. All 64 with visible
text still differ. Run this with the pinned WPT client and Chromium
from the [comparison instructions](#checking-both-sides-of-a-reference-test).

```sh
node test/atomic-inlines.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

The [per-page changes](grid-inline-changes.tsv) count **1,340** newly
matching boxes on tests and **1,341** on references, with zero lost
matches. The comparison tool still exited with a review flag for
`auto-track-sizing-001.tentative.html`. The test and reference each
differed from Chromium by **10,635 pixels**, up from **10,634**.
Each engine still matches its own reference. All five outer boxes
now match Chromium exactly. Nine inner boxes remain 1/64 px wider
with the default face. A separate run with `--fixed-font=Monospace`
matched all boxes, up from five of 14. It retained 10,713 differing
pixels. That control run does not replace the default result.

Both hosts retained all 1,342 prior passes in the 1,367-file inline,
text and Flexbox run, 1,035 of 1,054 Grid Lanes passes and 720 of
729 ordinary Grid passes. Of the 53 files originally listed in
[#37](https://github.com/mewhhaha/goose-surf/issues/37), 45 passed
on both hosts. Chromium 159 also missed the other eight. The broader
Grid Lanes selection still has eight files that pass only in
experimental Chromium. The screen run held at 2,768 of 2,808 including
the order-dependent canvas font pass. The column run held at 393 of
526. All 46 layout suites, 618 retained frames and both 356-case
feature runs passed. Print kept 15 exact pairs, one expected
difference, 70 CSS Break passes, 177 CSS Page passes and 19 content
checks. All 458 generated PDFs passed structural checks.

#### Timing the two builds together

The [cached comparison](benchmarks.md) fell from 23 to 20 wins in
24 tasks. The median system load rose from 5.4 to 8.5 between Goose
runs. To check for a change in the browser itself, we ran the two
compact builds side by side, alternating which ran first. These are
median elapsed times in milliseconds. The longer run swapped the two
builds at launch.

| Task | 8fc35aa, 24 trials | 05cadb0, 24 trials | 8fc35aa, 96 trials | 05cadb0, 96 trials |
| --- | ---: | ---: | ---: | ---: |
| `app` | 8.43 | 9.46 | 7.18 | 7.22 |
| `script` | 20.82 | 21.27 | 19.69 | 20.21 |
| `dom` | 13.47 | 13.31 | — | — |
| `wasmValidation` | 4.14 | 4.32 | — | — |
| `wasmDecode` | 3.76 | 3.82 | — | — |

The large initial gap on `app` shrank to 0.04 ms. The 500-row
`script` task stayed about half a millisecond slower. In the longer
run its CPU time rose from 17.31 to 17.73 ms. In a separate
[12-trial comparison](local-workloads.json) of that task, Goose took
19.68 ms, Chromium 58.37 ms and Kitesurf 257.95 ms.

To repeat with unpacked builds in `$old` and `$new`, run the following
for each task. Swap the directories and set `RUNS=96` for the follow-up.

```sh
BASE_HOST="$old/ks-serve" BASE_ASSETS="$old/assets" BASE_ENGINE="$old/ks-engine" \
KS_HOST="$new/ks-serve" KS_ASSETS="$new/assets" KS_ENGINE="$new/ks-engine" \
RUNS=24 CPU_TIME=1 node tools/bench-browser.mjs paired script
```

### Baselines before and after placement

At [25e9f4b](https://github.com/mewhhaha/goose-surf/commit/25e9f4b)
both hosts passed all **77 intrinsic sizing files** and **1,035 of
1,054** [Grid Lanes files](grid-lanes.tsv). The new pass was
`grid-lanes-baseline-alignment-affects-intrinsic-size-009.html`.
The first and third rows need different baseline offsets. The
middle row stays at 30 px. The container now measures 128 px, down
from 152 px. Experimental Chromium 159 shared 1,020 passes with Goose
Surf, with eight Chromium-only passes, 15 Goose Surf-only passes
and 11 shared misses.

The [direct comparison](../test-engine-lane-sizing.mjs) gained 72
layouts with automatic spans, first and last baselines, variable
padding and fixed or automatic middle rows. Exact matches went from
**10 to 72 of 72**. Sizing considers every row where the item might
land. Alignment considers only items that ended up together. Using
possible neighbours for both steps got the row sizes right in 63
cases but matched the whole layout in just 16. The final code also
accounts for minimum contributions when only one row can grow.

All 1,106 sizing and 202 subgrid layouts matched in geometry and
pixels. The 292-page comparison retained all 267 exact geometry
matches. Both hosts retained 720 of 729 Grid files, 296 of 296
aspect-ratio files, 56 of 56 scroll files and 1,342 of 1,367 text,
inline and Flexbox files. Column and print counts stayed unchanged.
The screen run passed 2,768 of 2,808. The extra pass was the
[canvas font cache case](../ROADMAP.md#canvas-text-and-the-font-cache).
Both hosts and Chromium still failed it cold and passed it warm with
one worker.

### Inherited rows and vertical baselines

At [e8ab1df](https://github.com/mewhhaha/goose-surf/commit/e8ab1df), both
hosts passed **1,034 of 1,054** [Grid Lanes files](grid-lanes.tsv),
up eight with no losses. Five gains involved subgrids, one involved
the minimum width of a horizontal stack and two involved baseline
offsets in vertical writing. Experimental Chromium 159 passed 1,028.
The engines shared 1,019 passes. Nine passed only in Chromium, 15
only in Goose Surf and 11 failed in both.

The [independent comparison](grid-lanes-sizing.tsv) found ten more
test pages matching Chromium in every box and fragment, up from 257
to **267 of 292**. Another 89 pages require a harness or resources
and remain in the WPT counts. In eight of those ten gains each engine
already matched its own reference. Checking the test and reference
separately caught an intermediate regression in
`row-auto-placed-subgrid-standalone-columns-003.html`. Both sides
made the inner grid 206 px wide inside a 100 px container. They now
match Chromium at 100 px with an 86 px square. In the unconstrained
`008` pair, the square grew from 1 px on the test and 2 px on its
reference to 192 px on both. All four captures match Chromium pixel
for pixel.

The [subgrid comparison](../test-engine-lane-subgrid.mjs) rose from
123 to **202 of 202** exact layouts. The 84 added
[vertical baseline layouts](../test-engine-lane-sizing.mjs) rose from
8 to **84 of 84**. In 28 additional exploratory layouts using
`min-content` or `max-content` for the minimum width, the column
measured 100 px where Chromium measured 25 px. Those cases remain
open under [#37](https://github.com/mewhhaha/goose-surf/issues/37).

The two hosts retained 720 of 729 ordinary Grid passes, all 296
aspect-ratio files and all 56 scroll checks. The screen and column
runs were unchanged at 2,767 of 2,808 and 393 of 526. All 46 layout
suites, 618 retained frames and 356 feature checks on each host passed.
Print retained 15 exact matches, one expected difference, 70 of 70
CSS Break passes, 177 of 180 CSS Page passes and all 19 content checks.
All 458 generated PDFs passed structural checks.

### Spanning items and fractional rows

At [7c2b728](https://github.com/mewhhaha/goose-surf/commit/7c2b728), both
hosts gained the four `grid-lanes-intrinsic-sizing-rows-003-mix*` and
`004-mix*` files. [Grid Lanes](grid-lanes.tsv) reached **1,026 of
1,054**. Experimental Chromium 159 passed 1,028, with 1,011 shared
passes, 17 Chromium-only passes, 15 Goose Surf-only passes and 11
shared misses.

The [fractional row comparison](../test-engine-grid-fractions.mjs)
rose from **39 to 288 of 288** matches in computed tracks, geometry
and pixels. A spanning item contributes to flexible tracks in proportion
to their flex factors. Deducting each track's minimum first inflated the
larger minimum. In the first pair of lane tests, the difference was on
the ordinary Grid reference page. Its first two rows measured 49.328 and
98.672 px where Chromium measured 45 and 90 px.

In the other pair, the [size diagnostic](#percentage-grid-rows-and-lane-stretch)
found seven repeated 15 px errors behind a 105 px width discrepancy.
Vertical text had wrapped against the provisional row before placement.
Measuring its natural contribution first removed all 27,789 differing
pixels on each page. The same four files passed in the full WPT runs.

The two hosts retained 720 of 729 Grid files, 296 of 296 aspect-ratio
files and all 56 scroll checks. The screen run passed 2,767 of 2,808.
The only changed result was the [canvas font case](../ROADMAP.md#canvas-text-and-the-font-cache).
In one-worker checks both hosts and Chromium failed it cold and passed
after the preceding page loaded the font. Print retained 15 exact matches
and one expected difference, 70 CSS Break passes, 177 CSS Page passes and
19 content checks. All 458 generated PDFs passed structural checks.

### Percentage Grid rows and lane stretch

At [add85e2](https://github.com/mewhhaha/goose-surf/commit/add85e2),
the [percentage Grid comparison](../test-engine-grid-ratios.mjs) rose
from 194 to **324 of 324** exact matches with Chromium 159. It checks
rectangles, resolved track lists and pixels. A 50 px grid containing a
square with 200% width and 100% height used to give that item a 200 × 100
box. The second column pass changed its width while the row stayed fixed.
The engine now retains the original row definition and sizes the row
again when that width changes. The square measures 200 × 200 and the
container keeps its intrinsic height. A canvas with a natural ratio
still measures 100 × 100.

Both hosts gained `row-justify-items-003` and `row-justify-self-001`,
taking [Grid Lanes](grid-lanes.tsv) from 1,020 to **1,022 of 1,054**.
Measuring the natural width before placing a spanning item leaves the
correct opening for stretch. The first item now takes 80 px instead
of 200 px. All [950 direct comparisons](../test-engine-lane-sizing.mjs)
matched experimental Chromium. Of the 32 remaining files, 21 pass in
experimental Chromium and 11 fail in both. Goose Surf passes 15 that
experimental Chromium misses.

The [fragment diagnostic](../tools/triage-fragments.py) can group
pages by their most frequent width or height difference. This separates
a repeated sizing error from the shifts it causes in later siblings.
Run `python3 tools/triage-fragments.py capture.json --sizes` on a
`compare-reftests.mjs --fragments` capture. The default groups round
the differences to pixels. Add `--exact` for subpixel differences.
The groups do not change the reference checks or WPT results.

Both hosts retained all 720 ordinary Grid passes, 296 aspect-ratio
passes and 56 scroll checks. The screen run kept 2,768 of 2,808 passes.
All 45 layout suites and 618 retained frames passed. Print kept 15
exact matches and one expected difference, 70 of 70 CSS Break files,
177 of 180 CSS Page files and 19 content checks.

### Failed images and recovery

At `8fc35aa` the [failed-image checks](../test/failed-image.mjs) cover
the two labels and two display modes in
[#118](https://github.com/mewhhaha/goose-surf/issues/118). Each runs
with malformed PNG data and with an intercepted HTTPS request that
fails. Both browsers report an error before measurement.

| Inline label at 16 px Arial | Before | Goose Surf 8fc35aa | Chromium 159 |
| --- | ---: | ---: | ---: |
| Preview | 57 × 17 | 73 × 18 | 73 × 18 |
| Preview unavailable | 142 × 17 | 158 × 18 | 158 × 18 |

Both block labels kept the specified 100 × 500 box. In each of the
eight fallback captures the browser painted a 16 px marker before
the label. Goose Surf draws its own landscape with a slash. Its icon
and text rendering differ from Chromium by **8,134 pixels** across
the eight 240 × 150 captures. We count those as geometry matches only.
Replacing the failed resource with a valid SVG on the same element
removed the marker. All eight replacements matched Chromium in geometry
and pixels.

The first version matched the image size but moved a neighboring
baseline marker down 4 px at 16 px Arial. Measuring the last line of
the fallback text fixed this. All nine combinations of font size and
line height matched, including a 12 px line beside the 16 px icon.
The [60 replaced-element comparisons](../test/replaced-ratios.mjs)
remained exact.

Both hosts passed 296 of 296 aspect-ratio files and 356 feature checks.
The final screen run passed 2,767 of 2,808. The only change from
`1525c89` was [the canvas font-cache case](../ROADMAP.md#canvas-text-and-the-font-cache).
In a single-worker rerun, both hosts and Chromium failed the test alone.
All three passed both files when the font-loading test ran first.
The print checks matched all 15 page counts and 15 exact comparisons
and detected the one expected difference.

### Block ratios, tables and select controls

At `1525c89` both hosts passed **296 of 296** [aspect-ratio files](aspect-ratio.tsv).
That clears the 20 remaining block and intrinsic cases from
[#116](https://github.com/mewhhaha/goose-surf/issues/116) and four
cases from [#117](https://github.com/mewhhaha/goose-surf/issues/117).
The [72 block layouts](../test-engine-block-ratios.mjs) improved from
38 matches to 72 against default Chromium 159. They vary writing mode,
overflow, content minimums, intrinsic width and the box used for padding.

A block with a square ratio and a 100 px maximum height previously
filled all 784 available pixels horizontally. The same height constraint
now limits its automatic width to 100 px. The opposite constraint matters
too. An item with a 50 px preferred width can need 100 px to fit its
contents. This minimum applies on the axis that can grow to fit content.
Other cases needed the full height of a box when testing clearance beside
floats, both margins of an empty child, and the natural width of a select
when the minimum is automatic. A table cell takes its dimensions from
its tracks. A button styled as a table cell retains its own ratio.

Chromium passed **292 of 296**. The four disagreements with the WPT
expectations are `fieldset-element-001.html`,
`block-aspect-ratio-shrink-to-fit-ancestor-relayout.html`,
[`flex-aspect-ratio-038.html`](#flexbox-and-positioned-aspect-ratios)
and `table-element-002.html`. In the fourth table subtest Chromium
reported a height of 90 px for a 200 px wide bordered table. WPT
expects 100 px. Goose Surf passed all four unchanged tests. The
[direct comparisons](../test/replaced-ratios.mjs) use separate
fixtures and compare against Chromium itself.

The earlier 2,768 screen passes, 367 Flexbox passes and 393 multicolumn
and fragmentation passes held. Both hosts retained 1,020 Grid Lanes,
720 Grid, 56 scrolling and 356 feature passes. All 44 direct layout
suites and 618 retained frames passed. Print checks held at 70 of 70
CSS Break, 177 of 180 CSS Page and 19 of 19 content checks.

### Flexbox and positioned aspect ratios

At `d41e059` both hosts passed **272 of 296** [aspect-ratio files](aspect-ratio.tsv),
up from 242 with no lost passes. All **59 Flexbox** and **23 absolute
positioning** files passed. That clears the 19 cases in
[#114](https://github.com/mewhhaha/goose-surf/issues/114) and six in
[#115](https://github.com/mewhhaha/goose-surf/issues/115). Five other
files passed after correcting the reference box for `auto` ratios.
The 24 misses at this point include 20 in
[#116](https://github.com/mewhhaha/goose-surf/issues/116) and four in
[#117](https://github.com/mewhhaha/goose-surf/issues/117).

Default Chromium 159 passed 292 files. The browsers shared 269 passes.
In `flex-aspect-ratio-038.html` the reference splits a 200 px column
equally. Goose Surf measured the first item at 100 × 100 and Chromium
at 149.5 × 149.5. The test expects the flex basis calculation to ignore
the item's minimum height. Both items start at 1 px and share 198 px
of free space. We kept the WPT result and the direct disagreement.

The [54 Flexbox comparisons](../test-engine-flex-ratios.mjs) checked
automatic minimums, content bases, column growth, percentage children,
container height and button sizing. Six exposed a second error where
a parent retained the child's height from before stretching. The
[84 positioned comparisons](../test-engine-absolute-ratios.mjs) varied
the insets, alignment, overflow and block size. The first implementation
passed the six WPT cases but matched Chromium in only 67 of 84 variations.
All 138 comparisons now match Chromium in geometry and pixels.

The screen rerun retained all 2,768 earlier passes out of 2,808. One
Grid button initially differed from its reference by 43 pixels. Its
centered text began 0.0044 px to the right of the nested span in the
test. Rounding the line width before centering restored the match.
The 367 Flexbox regression files, 356 features on each host, 43 layout
suites and 618 retained frames passed. Print checks stayed at 70 of 70
CSS Break, 177 of 180 CSS Page and 19 of 19 content checks.

### Natural ratios, intrinsic limits and frame backgrounds

At `5ce5243` both hosts passed **93 of 93** [Grid and replaced-element
tests](grid-aspect-ratio.tsv), up from 71 at `db54237`. All 43 Grid
files and all 50 replaced-element files also passed in default Chromium
159. The 15 misses listed in [#113](https://github.com/mewhhaha/goose-surf/issues/113)
are part of this selection.

The [larger comparison](aspect-ratio.tsv) includes those 93 files.
It covers 296 HTML assertion and reference tests at the top level of
`css/css-sizing/aspect-ratio/`, excluding reference pages and four
crash-only tests. Both hosts passed **242 of 296**, up from 213 on the previous native build, with no
lost passes and no status differences between hosts. Chromium passed
292. Of those, 240 also passed in Goose Surf. The two Goose-only passes
were `fieldset-element-001.html` and
`block-aspect-ratio-shrink-to-fit-ancestor-relayout.html`. Both browsers
missed `flex-aspect-ratio-038.html` and `table-element-002.html`. These
remain in the failure counts.

| Remaining group | Chromium passes among the misses | Issue |
| --- | ---: | --- |
| Flexbox | 18/19 | [#114](https://github.com/mewhhaha/goose-surf/issues/114) |
| Absolute positioning | 6/6 | [#115](https://github.com/mewhhaha/goose-surf/issues/115) |
| Blocks, floats and intrinsic sizing | 25/25 | [#116](https://github.com/mewhhaha/goose-surf/issues/116) |
| Tables and select controls | 3/4 | [#117](https://github.com/mewhhaha/goose-surf/issues/117) |

A square PNG with `width:100px; aspect-ratio:auto 10/1` now measures
100 × 100 after loading. It previously measured 100 × 10. Choosing
natural proportions when available recovered six files in the original
93. Keeping the content or border box with the ratio as it crosses
writing axes recovered seven more. Other fixes account for intrinsic
height limits, alternative text and Grid constraints. One iframe already
measured 100 × 100. Its child capture painted white over the green frame
background. Preserving the child's alpha channel fixed all 10,000
differing pixels.

The [direct comparison](../test/replaced-ratios.mjs) rose from 28 to
**60 of 60** exact geometry and pixel matches. The first implementation
passed 58. A 200% wide canvas fed its size back into the minimum of a
50px track. It now renders at 100 × 100, matching Chromium. Separate
probes at that revision found a [broken-image icon discrepancy](https://github.com/mewhhaha/goose-surf/issues/118) and an
[ordinary Grid item](https://github.com/mewhhaha/goose-surf/issues/37)
with two percentage dimensions that resolves to 200 × 100 instead of
200 × 200. The [row sizing fix](#percentage-grid-rows-and-lane-stretch)
resolves the latter. Neither probe counts toward the 60.

The screen run passed 2,768 of 2,808, keeping every preceding pass.
The one gain was the [cache-dependent canvas test](../ROADMAP.md#canvas-text-and-the-font-cache).
The run also retained 393 of 526 column passes, 367 of 367 Flexbox
passes, 720 of 729 Grid passes, 1,020 of 1,054 Grid Lanes passes and
56 of 56 scrolling passes. Both hosts passed 356 feature checks.
All 41 layout suites and 618 retained frames passed. Print results
held at 15 exact matches, one expected difference, 70 of 70 CSS Break
passes, 177 of 180 CSS Page passes and 19 of 19 content checks.
All 458 PDFs passed structural checks.

Use the [aspect-ratio commands](#aspect-ratios-on-grids-and-replaced-elements)
with `docs/aspect-ratio.tsv` as the input for the wider run. The comparison
tool groups numbered filenames with `--by-stem`. The output directory
contains `status.tsv` and JSON path lists for the next run.

```sh
python3 tools/compare-wpt.py 'docs/aspect-ratio.tsv::db54237 native' out/ratio-native.json \
  --peer out/ratio-node.json --reference out/ratio-chrome.json --by-stem --out out/ratio-diff
node test/replaced-ratios.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

### Auto-repeat counts and image sizing

At `db54237` both hosts passed **1,020 of 1,054** [Grid Lanes files](grid-lanes.tsv).
They kept every pass from `b65e485`. The nine new passes bring the
auto-repeat directory from 160 to **169 of 169**, and the wider selection
including CSSOM from 168 to **177 of 177**. With [experimental features
enabled](#grid-lanes-direction-and-chromium-feature-flags), Chromium 159
and Goose Surf share 1,005 passes. Chromium alone passes 23 files,
Goose Surf alone passes 15 and both miss 11. Those 34 Goose Surf misses
stay under [#37](https://github.com/mewhhaha/goose-surf/issues/37).

A percentage limit on a grid depends on the containing block. An image
inside a row can depend on that row's size, which is still unknown when
counting repeats. Using the full grid height for the image produced one
400px row in `row-auto-repeat-auto-023.html`. With the two measurements
separated, the first two rows measure 126.65625px and 126.671875px, as
in Chromium. Empty lanes report their tracks without giving the grid
an intrinsic height.

The [direct check](../test-engine-lane-sizing.mjs) matched experimental
Chromium in all **942** layouts, including 48 new checks before and after
resizing. Exact agreement on the [static sample](grid-lanes-sizing.tsv)
rose from 253 to 257 of 292 test pages. Reference pages held at 265.
No pair lost a pixel match. For image diagnostics, supply a JSON array
of WPT paths to [compare-reftests](../tools/compare-reftests.mjs) with
`--chromium-experimental --wpt-client --fragments --embed-png`. Five of
the nine new passes could run as static pairs, including three local PNG
cases. Each matched its own reference in both browsers. The other four
required the WPT harness. The scores above use the original WPT pages.

Both hosts retained **720 of 729** ordinary Grid passes, **56 of 56**
scrolling checks and **356 of 356** feature checks. All 41 layout suites
passed. The screen run passed **2,767 of 2,808** files. Its one lost
pass, `2d.text.draw.fontface.notinpage.html`, failed cold and passed warm
in both hosts and Chromium. The [font cache comparison](../ROADMAP.md#canvas-text-and-the-font-cache)
describes the difference. Columns held at 393 of 526. The print runs
kept all 15 exact matches, the expected difference, 70 of 70 CSS Break
passes, 177 of 180 CSS Page passes and 19 of 19 content checks. All 458
PDFs passed structural validation.

### Aspect ratios on grids and replaced elements

The [additional sample](grid-aspect-ratio.tsv) covers 93 files under
`css/css-sizing/aspect-ratio`. At `db54237` both hosts passed 71, the
same files as the previous native build. Default Chromium 159 passed
all 93. Seven misses involve [Grid](https://github.com/mewhhaha/goose-surf/issues/37).
The other 15 involve [images, drawings and embedded content](https://github.com/mewhhaha/goose-surf/issues/113).
To repeat the comparison, extract the first column as a JSON list,
then run the pinned suite once per host.

```sh
python3 -c 'import csv,json,sys; print(json.dumps([r["path"] for r in csv.DictReader(sys.stdin, delimiter="\t")]))' < docs/grid-aspect-ratio.tsv > out/ratios.json
export TESTS="$PWD/out/ratios.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
WPT_LOOPBACK_SITES=1 KS_HOST=out/ks-serve RESULTS=out/ratio-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/ratio-node.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/ratio-chrome.json node test/wpt-suite.mjs --list --chromium
python3 tools/compare-wpt.py 'docs/grid-aspect-ratio.tsv::db54237 native' out/ratio-native.json --peer out/ratio-node.json --reference out/ratio-chrome.json
```

### Inherited lanes and computed tracks

At `b65e485`, the native and Node hosts both passed **294 of 312** subgrid
files, up from 285. All nine gains also passed in
[experimental Chromium 159](#grid-lanes-direction-and-chromium-feature-flags).
Both hosts kept the previous 1,002 passes across all
[1,054 Grid Lanes files](grid-lanes.tsv). The two browsers share 996
passes. Experimental Chromium alone passes 32, Goose alone passes 15
and both miss 11. [#37](https://github.com/mewhhaha/goose-surf/issues/37)
remains open.

An inherited row or column supplies a track size. Items can still
stack independently along the other axis. The first experiment enabled
stacking for every subgrid and gained six files while losing twelve.
The final change keeps ordinary Grid placement for a two-axis Grid
parent and for a single inherited track. It also measures nested
children against the rows they inherit. A vertical grid with a square
descendant now measures 210px high instead of 20px. The whole layout
measures 258px instead of 68px, matching Chromium.

The [direct comparisons](../test-engine-lane-sizing.mjs) cover gaps,
fixed and intrinsic tracks, flexible tracks, and unequal borders.
An automatically placed item can reach either outside border, but
only a full span can touch both at once. All **72** new placement
checks matched in geometry and pixels, up from zero. Another **72**
checks compare empty and populated grids with different directions
and competing templates. Before the fix, pixels agreed in all 72
but scripts read the wrong track list in 28. The engine now keeps
internal stacking levels out of the computed track list. All 894
direct comparisons passed.

The [subgrid comparison](grid-lanes-subgrid.tsv) records the 27
original misses and the twelve losses from the first experiment.
Of those 39 files, 36 had a static test and reference pair. The
other three ran through WPT only. Across the 72 captured pages,
differences in `display`, `grid-template-columns` and
`grid-template-rows` fell from **254 to 128** individual property
values. Test page pixel differences fell from 1,270,122 to 1,161,613.
Reference page differences stayed at 727,617. No element lost a
previously matching property. The larger [geometry sample](grid-lanes-sizing.tsv)
went from 248 to 253 exact matches out of 292 test pages.
These measurements compare each page across browsers. WPT compares
the test with its reference within each browser.

To reproduce the smaller comparison with the pinned clients, run

```sh
python3 -c 'import csv,json; print(json.dumps([r["path"] for r in csv.DictReader(open("docs/grid-lanes-subgrid.tsv"), delimiter="\t")]))' > out/subgrid-paths.json
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM" \
  out/subgrid-paths.json --chromium-experimental --wpt-client --fragments \
  --reuse-references --styles=display,grid-template-columns,grid-template-rows > out/subgrid.json
```

The optional `--styles` flag adds each box's values and the first
property difference in document order (`firstStyle`). All geometry,
fragment and pixel fields were identical with and without the flag.
The first mismatching value need not be the cause of the layout error.

A small next step is to distinguish the track axis from the placement
mode when reading a single inherited lane. That could address some of
the 45 remaining differences where Chromium returns an empty value.
A larger change would carry resolved constraints through each nested
grid before measuring children. It could also help orthogonal grids
and aspect ratios but would affect both Grid and Grid Lanes, with
extra invalidation work when the parent changes size. These are
estimates. Neither improvement is counted above.

Both hosts kept **720/729** in [Grid](grid-alignment.tsv) and
**56/56** in [scrolling](grid-scroll.tsv). All 2,808 screen results
and all 526 column and fragmentation results matched `fb6dd36`.
The [canvas font check](../ROADMAP.md#canvas-text-and-the-font-cache)
failed cold and passed warm on both hosts and Chromium during
development. The full screen run on the final build passed it.
All 41 layout suites, 618 retained frames and 356 feature checks
per host passed. The print runs kept 15 exact pairs and one expected
difference, 70/70 CSS Break, 177/180 CSS Page, 19/19 content
checks and 458 files accepted by qpdf.

### Sizing items in independent lanes

At `fb6dd36`, both hosts passed **14 of 14** explicit placement files, up
from ten. All four gains also passed in [experimental Chromium](#grid-lanes-direction-and-chromium-feature-flags).

- In a column layout, a label in vertical writing took the height
  of a taller label in another lane. It measured 246.125px instead of
  108.890625px. During remeasurement, a direct child with normal
  alignment now keeps its own natural size. Subgrids still measure
  against inherited tracks. A `fit-content` item can also stack
  independently.
- In a row layout, two items in the same lane divided the space into
  columns before wrapping. A 200px container with a 20px gap left
  each item 90px. Using the full available width for each item restores
  the line breaks and row heights.

In the [direct checks](../test-engine-lane-sizing.mjs), 32 of 32 column
layouts matched experimental Chromium, up from 22. All 16 row layouts
matched, up from zero. The [capture table](grid-lanes-sizing.tsv)
keeps the previous and current results, including the 89 files that
need the WPT harness or resources and have no direct capture.

Exact cross-browser agreement rose from 246 to **248 of 292** test
pages and held at 265 of 292 reference pages. Both column cases
gained exact agreement. The two row references use scripts, so those
files count in WPT only.

A broader trial applied the full container width to stretched items
as well. It lost 13 alignment files. Stretched items now use the
available opening in their stack. Four additional comparisons cover
dense and normal packing, with and without a gap. All four failed
in that trial and matched Chromium after the correction.

Both hosts passed **1,002/1,054** [Grid Lanes files](grid-lanes.tsv)
at `fb6dd36`. Alongside the four placement gains, two intrinsic sizing
tests passed. The new build kept all 996 passes from `6e43495`.
Experimental Chromium and Goose share 987 passes. Experimental
Chromium alone passes 41, Goose alone passes 15 and both miss 11.
Use [the host comparison](#comparing-full-wpt-runs) with
`docs/grid-lanes.tsv::6e43495 native` as the earlier run.

Both hosts kept **720/729** in [Grid](grid-alignment.tsv) and
**56/56** in [scrolling](grid-scroll.tsv). Node kept the same
2,768 of 2,808 screen passes as `01e46ec`. The native column and
fragmentation run matched all 526 previous results, with 393 passes.
The print checks kept 70/70 CSS Break, 177/180 CSS Page, 19/19
content checks and 458 PDFs accepted by qpdf. The three page
disagreements remain in the [print table](print-page-checks.tsv).
Both hosts passed 356 feature checks each. The 41 layout suites
and 618 retained frame comparisons passed.

### Grid Lanes auto-fit and scrollable overflow

Two changes recovered eight files in [Grid Lanes](grid-lanes.tsv)
without losing a pass. The native and Node hosts agreed on every file.
The two auto-fit tests also appear in the [Grid](grid-alignment.tsv)
and [screen](rendering-comparison.tsv) selections. Count them once.

| First attempts | Before | `01e46ec` | `6e43495` |
| --- | ---: | ---: | ---: |
| Grid Lanes | 988/1,054 | 990/1,054 | 996/1,054 |
| Grid Lanes overflow | 16/22 | 16/22 | 22/22 |
| Grid alignment, positioning and track declarations | 718/729 | 720/729 | 720/729 |

With one automatically placed item in `repeat(auto-fit, 10px 10px)`
at 120px, Goose collapsed eleven tracks. Experimental Chromium collapsed
five. Goose now uses the repetition count to limit which tracks can
collapse before automatic placement, then keeps that same range for
final sizing. With only definite placements it checks every track.
The computed track lists, item rectangles and screenshots matched
experimental Chromium in **108/108** cases, up from 78.

A 100px scroller with three 40px tracks and a 30px item in the last
track reported a 110px scroll extent. It now includes the full 120px
track list. Reversing the tracks moves the overflow to the opposite
edge. A clipped axis can share that origin without accepting scroll
commands. Checking only the screenshots missed an error in the
computed overflow value and allowed scroll range in an early experiment.

The [direct comparison](../test-engine-lane-sizing.mjs) now checks
computed overflow, both ends of each scroll range, item positions
and pixels. Matches rose from **131 to 224 of 224**. Run it with
the pinned Chromium shell and the built runtime. The script enables
experimental web platform features for Chromium.

```sh
node test-engine-lane-sizing.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

Use the [Grid Lanes commands](#grid-lanes-direction-and-chromium-feature-flags)
for the full selection. In the saved Chromium runs, default Chromium
passed 143 files and experimental Chromium passed 1,028. The latter
shared 981 passes with Goose. Among the 58 files still open under
[#37](https://github.com/mewhhaha/goose-surf/issues/37), 47 passed in
experimental Chromium and 11 failed in both. Goose alone passed 15.

We reran both intrinsic auto-repeat cases and all 22 overflow files
with experimental Chromium 159. It passed both auto-repeat files and
20 overflow files. Its own test and reference pages differed on three
of 480,000 pixels in `grid-lanes-overflow-reverse-001.tentative.html`
and two in `grid-lanes-overflow-reverse-005.tentative.html`. The WPT
threshold was zero. Both Goose hosts passed those files.

### Vertical Grid scrolling

The [additional Grid checks](grid-scroll.tsv) cover 56 files outside
Grid Lanes, including empty tracks, scrollbars, direction changes and
oversized items. Both Goose hosts passed 55 at `6e43495`. Chromium 159
passed 56. The remaining [test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-grid/grid-overflow-001.html)
uses a 140px by 120px grid and 10px padding. The two horizontal examples
scrolled correctly. In the eight vertical and sideways examples, Goose
reported 130px by 140px of scrollable area instead of 140px by 160px.

At `9f48f40`, scroll calculations map the logical track dimensions and
reversal flags to the physical axes before applying padding. Both Goose
hosts passed all 56 files. The [direct checks](../test-engine-lane-sizing.mjs)
matched Chromium on **96 of 96** vertical and sideways layouts, up
from zero. The initial screenshots already matched in all 96. Measuring
the scroll ranges exposed the differences.

To repeat the 56-file check, use the [pinned WPT setup](../ROADMAP.md#animation-checks)
and a native build in `out/`. The selection overlaps the 729-file group.

```sh
tail -n +2 docs/grid-scroll.tsv | cut -f1 | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/grid-scroll.json
export TESTS="$PWD/out/grid-scroll.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
WPT_LOOPBACK_SITES=1 KS_HOST="$PWD/out/ks-serve" RESULTS=out/grid-scroll-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/grid-scroll-node.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/grid-scroll-chromium.json node test/wpt-suite.mjs --list --chromium
```

### Text advances across inline boundaries

At [`2a8b8ee`](https://github.com/mewhhaha/goose-surf/commit/2a8b8ee), all **1,209 rectangles**
in 27 new [inline comparisons](../test-engine-inline-metrics.mjs)
matched Chromium 159. At `20e0f78`, 535 differed across 23 cases. The
checks include the width of the containing line and the positions and
sizes of individual spans. They cover unstyled boundaries and changes
in color, family, weight, style and size.

Goose rounded the edges of each span but carried fractions smaller than
1/64px into the width of the next one. It now measures inline boxes in
whole layout units at text boundaries. Glyphs keep their fractional
positions across spans. An empty wrapper around a table contributes
no extra text advance. Rounding the glyph positions too caused eight
table and four list regressions in the screen suite. The final change
preserved all twelve passes.

The [sizing comparison](grid-lanes-sizing.tsv) shows how the same
change affects 292 pairs captured with experimental Chromium 159.

| Exact geometry matches | `20e0f78` | `2a8b8ee` |
| --- | ---: | ---: |
| Test pages | 220 | 246 |
| Reference pages | 236 | 265 |

The “no red” instruction now matches in all 29 pairs identified
[below](#subpixel-differences). The next difference is visible in three
of those tests. Two return a fragment size of `100.00000000000001`
where Chromium reports `100`. In `row-line-names-015.html`, Goose
gives the subgrid a height of 0px and Chromium gives it 100px.
The test still paints the expected green square. These remain visible
under [#37](https://github.com/mewhhaha/goose-surf/issues/37).

A separate probe with generic `monospace` still differed in 34 span
measurements. The pinned Chromium shell picked Noto Sans Mono here.
Goose defaults to Liberation Mono. With 50 letters at 16px, the span
measured 480.015625px in Chromium and 480.078125px in Goose. Explicitly
selecting Liberation Mono gave 480.078125px in both. The new direct
checks name that font. The WPT runs use the default configuration.

Both hosts retained all 1,342 passes in the 1,367-file inline, text and
Flexbox check. The [24 original #45 files](first-line-rechecks.tsv) all
passed on both hosts. The broader [wrapping](text-layout.tsv) and
[alignment](text-alignment.tsv) groups still leave 23 of 859 files open
in [#45](https://github.com/mewhhaha/goose-surf/issues/45).
Grid Lanes held at 988/1,054, Grid at 718/729 and native columns at
393/526. All 41 layout suites and 618 retained frames passed. Both
hosts passed 356 feature checks. Print kept 15 exact pairs and one expected
difference, 70/70 CSS Break, 177/180 CSS Page and 19/19 content checks.
All 458 PDFs passed structural checks.

The Node screen run passed **2,765/2,808**, down one. Only the
[canvas font cache test](../ROADMAP.md#canvas-text-and-the-font-cache)
changed. The single-worker check reproduced a cold failure and a warm
pass on native, Node and Chromium 159. The first-attempt failure stays
in the screen total.

### Grid Lanes repeat counts and line names

At [`20e0f78`](https://github.com/mewhhaha/goose-surf/commit/20e0f78), both hosts
passed **988 of 1,054** [Grid Lanes files](grid-lanes.tsv), up from 972.
All 16 gains also passed in [experimental Chromium 159](#grid-lanes-direction-and-chromium-feature-flags).
The browsers passed 974 in common. Of the 66 remaining files, 54
passed in experimental Chromium and 12 failed in both. Goose alone
passed 14. [#37](https://github.com/mewhhaha/goose-surf/issues/37)
remains open.

| Change | Files recovered |
| --- | ---: |
| Project subgrid children into the repeat estimate | 7 |
| Include items assigned to explicit lines | 5 |
| Keep provisional line names out of automatic subgrids | 4 |

A 600px grid with 100px items and a 150px grandchild inside a subgrid
had six 150px tracks. Goose counted tracks using the 100px items and
only discovered the larger child during final layout. It now estimates
one repetition using the same descendant spans, outer edges and gutter
adjustments as final layout. That grid gets four 150px tracks. Definite
items also contribute before the number of repetitions is known.

An automatically placed subgrid keeps its own line names. It no longer
inherits names from the provisional placement. A subgrid with a definite
start can still use the parent's line names.

The [22 additional layouts](../test-engine-lane-sizing.mjs) went from
2 exact matches at `450651a` to 22, from 82,470 differing pixels to zero.
Four probes still differed by 1/64px after the repeat count was fixed.
Chromium splits the remaining layout units among the last stretchable
tracks. Both ordinary Grid and Grid Lanes now do the same.

All 270 direct layouts matched in geometry and pixels. Ordinary Grid
held at 718/729 on each host. The Node screen run kept 2,766/2,808,
and native columns kept 393/526. Both hosts passed 356/356 feature
checks. All 41 layout suites and 618 retained frames passed. Print
matched all 15 pairs and the expected difference. CSS Break passed
70/70, CSS Page 177/180 and content checks 19/19. All 458 PDFs passed
structural checks.

#### Subpixel differences

The [geometry table](grid-lanes-sizing.tsv) covers the 381 files selected
for placement, line names, sizing and repeats. It includes 89 files the
reference capture skipped. The WPT run counts all 381.
The selection went from 334 to 350 passes. The separate capture
requires both pages to work without additional test harness support
or resources. It compared 292 pairs.

| Geometry matches with experimental Chromium | `450651a` | `20e0f78` |
| --- | ---: | ---: |
| Rounded test pages | 254 | 260 |
| Rounded reference pages | 278 | 278 |
| Exact test pages | 208 | 220 |
| Exact reference pages | 228 | 236 |

No geometry matches were lost. In 55 pairs the test image matched its
own reference in each browser but some coordinates differed between
browsers. For 29 pairs the first difference on both pages was the
`<strong>` box around “no red” in the test instructions. It was 1/64px
narrower in Goose. These 29 pairs share a text measurement discrepancy.
The first difference alone cannot establish whether the grids agree.

Run the [reference capture](#checking-both-sides-of-a-reference-test)
with `docs/grid-lanes-sizing.tsv` as the path list. Use a fresh output
directory. To check for lost matches, add `--before out/previous.json`
using a capture with the same settings and paths.

```sh
python3 tools/triage-fragments.py out/lane-boxes.json --agreement --exact --out out/exact
python3 tools/triage-fragments.py out/lane-boxes.json --offsets --exact --out out/offsets
```

With `--before` and `--out`, [triage-fragments](../tools/triage-fragments.py)
writes `changes.tsv` for the whole comparison, including changes to
pages that still differ. The test and reference have separate rows.
Each row reports differing box and pixel counts before and after the
change, the first offset and the signed pixel delta. A negative delta
means fewer mismatched pixels. The two box counts for fixes and losses
require a stable Chromium capture and matching tag and ID order. A dash
means the comparison could not attribute individual changes. A shared
box index is only an approximation for repeated anonymous elements.
The report leaves `review.json` and the exit status intact.

For example, comparing the intermediate subgrid build with `7c2b728`
showed three newly wrong rectangles on **each** side of the
[100 px container case](#inherited-rows-and-vertical-baselines).
Each page had 32,196 newly different pixels. Comparing the final build
at `e8ab1df` with the same baseline showed 55 corrected rectangles on
test pages, 52 on reference pages and no lost rectangle matches.

The default comparison rounds edges to whole pixels. With `--exact`,
`w-0.015625` means the first differing box is 1/64px narrower in Goose.
The tool checks for lost exact matches as well as lost rounded matches
and increases in differing pixels. These diagnostics leave the WPT
pass criteria unchanged.

### Grid Lanes baselines and packed groups

At [`450651a`](https://github.com/mewhhaha/goose-surf/commit/450651a), both hosts
passed **972 of 1,054** [Grid Lanes files](grid-lanes.tsv), up 22 with no
lost passes. Experimental Chromium 159 passed all 22. Of the 82 remaining
files, 70 passed in experimental Chromium and 12 failed in both browsers.
Goose alone passed 14. See the [feature flag comparison](#grid-lanes-direction-and-chromium-feature-flags)
for the difference between default and experimental Chromium.

| Change | Files recovered |
| --- | ---: |
| First and last baselines in columns | 11 |
| Alignment and placement of packed items | 5 |
| Percentage widths, heights and limits | 6 |

Dense placement can fill an earlier gap. Overflowing text can extend
above an earlier line. To find the container baselines, Goose first
selects the first and last items with baselines in each lane by their
placement positions. It then compares those baselines across lanes.
For multicolumn text, the first and last lines within each column
follow document order.

A first experiment used the highest and lowest lines across the whole
container. It broke the case with a large font in a short item spanning
three columns. It also appeared to fix two cases where both the test
and its reference still disagreed with Chromium. Comparing each side
independently caught those errors.

The packed items move together for content alignment, including when
they overflow the container. A percentage size along the stacking axis
uses the container's available size. In the column tests a 30px child
had expanded a 100% item to 30px inside a 10px container. All 63
affected height assertions across the three files now pass.

The [direct layout checks](../test-engine-lane-sizing.mjs) went from
142/248 exact matches on `9d6aadc` to 248/248, from 222,536 differing
pixels to zero. Both hosts kept all 718 passes in ordinary Grid and
passed all 356 feature checks. The Node screen run held at 2,766/2,808
and native columns at 393/526. All 41 layout suites and 618 retained
frames passed. Print held at 70/70 CSS Break, 177/180 CSS Page, 19/19
content checks, 15 exact pairs and one expected difference. All 458
PDFs passed structural checks.

#### Checking both sides of a reference test

The [geometry table](grid-lanes-geometry.tsv) covers 245 baseline,
alignment and item files. The static tool could capture 215 pairs.
It skipped 30 that need other setup. These probes are separate from
the WPT results and do not apply WPT pixel tolerances.

| Static comparison | `9d6aadc` | `450651a` |
| --- | ---: | ---: |
| Goose test and reference images match exactly | 191 | 208 |
| Chromium test and reference images match exactly | 211 | 211 |
| Both pages match Chromium's rounded boxes and fragments | 171 | 190 |
| Differing pixels between Goose test and reference pages | 499,302 | 53,501 |

The table marks **18 pairs** as `both-exact__test-ref-differ`. Both
browsers matched their own reference image, but the browsers disagreed
on the geometry of both pages. In all 18 pairs the first offset was
identical on both pages. For example, `w-42` means the first differing
box was 42px narrower in Goose. These differences remain under
[#37](https://github.com/mewhhaha/goose-surf/issues/37).

Use the [pinned Grid Lanes setup](#grid-lanes-direction-and-chromium-feature-flags)
and a fresh output directory. Set `RUNTIME` to the unpacked runtime.
Add `--before out/previous.json` to the last command to check for
increased pixel differences and lost geometry matches.

```sh
tail -n +2 docs/grid-lanes-geometry.tsv | cut -f1 | python3 -c \
  'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/lane-paths.json
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM" \
  out/lane-paths.json --chromium-experimental --wpt-client --fragments --reuse-references > out/lane-boxes.json
python3 tools/triage-fragments.py out/lane-boxes.json --agreement --out out/lane-review
```

### Grid Lanes subgrid edges and negative margins

Both hosts gained **41 passes** in the [1,054-file comparison](grid-lanes.tsv)
without losing a pass. At [`848fc7c`](https://github.com/mewhhaha/goose-surf/commit/848fc7c)
they gained 26 subgrid files and three baseline files. At
[`9d6aadc`](https://github.com/mewhhaha/goose-surf/commit/9d6aadc) they gained
ten reversed placement files and two dense layouts with negative margins.

| Selection | `940fabd` | `848fc7c` | `9d6aadc` | Experimental Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| Subgrid | 248/312 | 274/312 | 274/312 | 299/312 |
| Baseline directory | 42/58 | 45/58 | 45/58 | 58/58 |
| Tentative item placement | 28/38 | 28/38 | 38/38 | 37/38 |
| All Grid Lanes | 909/1,054 | 938/1,054 | 950/1,054 | 1,028/1,054 |

The browsers share 936 passes. Goose alone passes 14, including
`row-negative-margin-004.html`. Chromium alone passes 92 and both
miss 12. The comparison uses the [experimental build settings](#grid-lanes-direction-and-chromium-feature-flags).
Default Chromium passes 143 files.

The [subgrid comparison](../test-engine-lane-subgrid.mjs) went from 32
to 62 exact layouts out of 62, with 67,536 differing pixels down to zero.
Nested subgrids now carry the lane axis, edge spacing and half the
difference between parent and child gaps through to the parent tracks.
Empty edges count too. Independent rows use the longest stack instead
of summing widths from different rows.

A negative margin can absorb the following gap. The next item can
start at the same position, but cannot move backwards. For dense
placement and reversed alignment, the space the item needs never
falls below zero. The [20 new comparisons](../test-engine-lane-sizing.mjs)
went from eight exact matches to 20, with 6,400 differing pixels down
to zero. All 132 sizing and placement comparisons now match Chromium.

Ordinary Grid held at 718/729 on each host. Native columns held at
393/526. The Node screen run went from 2,766/2,808 to 2,765 and back
to 2,766. Only [the canvas font cache case](../ROADMAP.md#canvas-text-and-the-font-cache)
changed. It failed alone and passed after the font-loading case on
both native builds, the Node host at `848fc7c` and Chromium 159.
The counts above retain each run's original result.

Both builds passed all 356 feature checks per host, 41 layout suites
and 618 retained frames. Print held at 70/70 CSS Break, 177/180 CSS
Page, 19/19 content checks, 15 exact pairs and one expected difference.
All 458 PDFs passed structural checks.

To review each changed path, run this from the repository root with a
fresh output directory. Substitute `Node` for `native` to check the
development host.

```sh
python3 tools/compare-wpt.py 'docs/grid-lanes.tsv::940fabd native' \
  'docs/grid-lanes.tsv::9d6aadc native' --reference 'docs/grid-lanes.tsv::Chromium 159 experimental' \
  --out out/lanes-subgrid-margins
```

### Grid Lanes sizing and reversed positions

At [`940fabd`](https://github.com/mewhhaha/goose-surf/commit/940fabd)
both hosts passed **909/1,054** [Grid Lanes files](grid-lanes.tsv).
They gained the same 55 passes and lost none. Experimental Chromium 159
passed all 55, including both track interpolation files that timed out
on the unoptimized build. The two browsers shared 896 passes. Goose
alone passed 13, Chromium alone passed 132 and both missed 13.

| Selection | Previous Goose | Both hosts at `940fabd` | Experimental Chromium |
| --- | ---: | ---: | ---: |
| Intrinsic sizing, including tentative files | 52/77 | 70/77 | 77/77 |
| Intrinsic automatic repeats | 90/111 | 101/111 | 111/111 |
| Absolutely positioned items | 20/34 | 34/34 | 34/34 |
| Animation | 4/5 | 5/5 | 5/5 |

An automatically placed item can affect every run of tracks where it
fits. Goose groups the measurements by span and excludes collapsed
tracks. The estimated lane count no longer fixes the final size of each
track. For positioned items, reversing the stack changes its origin.
Reversing the tracks leaves logical start and end intact.

The [112 direct comparisons](../test-engine-lane-sizing.mjs) cover
sizing, declaration fallback and static positions in both directions.
Exact layout and pixel matches rose from 46 to 112. Differing pixels
fell from 31,556 to zero. The sizing fixtures use top alignment to
isolate the track sizes. With default inline alignment, a separate
2px baseline shift remained on the column examples.

All 729 ordinary Grid results, 2,808 Node screen results and 526
native column results were unchanged. Both hosts passed 356 feature
checks. All 41 layout suites and 618 retained frames passed. Print
results stayed at 70/70 CSS Break, 177/180 CSS Page, 19/19 content
checks, 15 exact matches and one expected difference.

The [fragment comparison](../tools/triage-fragments.py) can group
the first differing rounded box by its offset in pixels. For example,
`w+100__ref-boxes-match` means the first differing box on the test
page was 100px wider in Goose and the reference page had matching
rounded boxes. Use the [Grid Lanes setup](#grid-lanes-direction-and-chromium-feature-flags)
and a new output directory for each run.

```sh
python3 tools/compare-wpt.py 'docs/grid-lanes.tsv::ec554a8 native' \
  'docs/grid-lanes.tsv::940fabd native' --reference 'docs/grid-lanes.tsv::Chromium 159 experimental' \
  --out out/lanes-changes
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM" \
  out/lanes-changes/remaining.json --chromium-experimental --wpt-client --fragments --reuse-references >out/lanes-boxes.json
python3 tools/triage-fragments.py out/lanes-boxes.json --offsets --out out/lanes-offsets
```

Of 145 remaining files, the static comparison could capture 107 pairs.
It skipped 38 that needed other setup. These diagnostics leave the
original WPT results and pixel thresholds intact.

### Grid Lanes with subgrid children

At [`ec554a8`](https://github.com/mewhhaha/goose-surf/commit/ec554a8), both
hosts passed **854/1,054** [Grid Lanes files](grid-lanes.tsv). They
gained the same 44 with no losses. All 44 also passed in the pinned
Chromium 159 run with experimental features enabled. Chromium passed
143 by default and 1,028 with the feature enabled. The experimental
run and Goose shared 841 passes. Goose alone passed 13, Chromium alone
passed 187 and both missed 13. [#37](https://github.com/mewhhaha/goose-surf/issues/37)
remains open.

| Selection | Previous Goose | Both hosts at `ec554a8` | Experimental Chromium |
| --- | ---: | ---: | ---: |
| Subgrid directory | 215/312 | 248/312 | 299/312 |
| Grid placement directory | 3/14 | 10/14 | 14/14 |
| Alignment directory | 133/142 | 134/142 | 139/142 |
| Dense packing | 85/85 | 85/85 | 81/85 |

A subgrid inherits tracks across the lanes. In the direction items
stack, each lane has its own remaining space. Goose used to switch
the entire container to ordinary Grid placement when it saw a subgrid.
It now stacks items independently and measures a full inherited row
span before resolving percentage heights and aspect ratios. In one
example a square in a 60px row needs 60px of width. Its stack used
to measure just 40px, the width of an item in another row.

The [32 direct layouts](../test-engine-lane-subgrid.mjs) vary the axis,
gap, direction and placement. Exact geometry and pixel matches rose
from 20 to 32. Differing pixels fell from 16,960 to zero. On the
unoptimized development build, two track interpolation tests timed
out. Both passed on the first attempt at the original 31-second limit
in each production run.

Both hosts kept **718/729** on the separate [Grid selection](grid-alignment.tsv),
including all 683 Chromium passes. All 2,808 Node screen outcomes and
526 native column outcomes matched `7e63cc3` file by file. All 40 layout
suites, 618 retained frames and 356 feature checks per host passed. The
print run kept 70/70 CSS Break, 177/180 CSS Page, 19/19 content checks,
15 exact matches and one expected difference. The three outstanding
print files still count as failures.

Use the [Grid Lanes setup](#grid-lanes-direction-and-chromium-feature-flags)
for the file list and both Chromium modes. Then run

```sh
KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1 RESULTS=out/lanes-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/lanes-node.json node test/wpt-suite.mjs --list
python3 tools/compare-wpt.py 'docs/grid-lanes.tsv::263f373 native' out/lanes-native.json \
  --reference out/lanes-experimental.json --out out/lanes-changes
node test-engine-lane-subgrid.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

### Dense Grid Lanes placement

At `6da2896`, native and Node passed the same **803 of 1,054**
[Grid Lanes files](grid-lanes.tsv). The [Flexbox baseline change](#flexbox-column-baselines)
recovered three files. The placement change recovered 150 more. Neither
lost a previous pass.

| Overlapping selections | Native at `622ebb9` | Native at `44e8fa9` | Both hosts at `6da2896` | Chromium 159 default | Chromium 159 experimental |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dense packing | 9/85 | 9/85 | 84/85 | 1/85 | 81/85 |
| Reversed alignment | 32/45 | 35/45 | 45/45 | 4/45 | 45/45 |
| All alignment | 77/142 | 80/142 | 132/142 | 9/142 | 139/142 |
| All Grid Lanes | 650/1,054 | 653/1,054 | 803/1,054 | 143/1,054 | 1,028/1,054 |

The dense selection includes paths containing `dense`. The two Chromium
columns reuse the [pinned runs](#grid-lanes-direction-and-chromium-feature-flags).
With experimental features enabled, 790 passed in both, 238 passed only
in Chromium, 13 passed only in Goose and 13 failed in both.

Placement now uses the measured margin boxes in each track. A spanning
item can leave several openings. Dense placement checks for a common
interval in every track it covers, reserves the gutters and keeps the
automatic placement cursor unchanged when it fills a gap. The
[live check](../test/playwright-features.mjs) resizes a 36px item to
37px between two 4px gutters, then reverses the order of the tracks.

One [dense case](https://wpt.live/css/css-grid/grid-lanes/item-placement/dense-packing/column-dense-packing-001.html)
still differs by nine pixels on Goose. A direct HTTP capture located them
at the lower edge of the digit 9 where a 15px line overflows a 12px box.
Chromium's experimental run passed that file, though a separate HTTP
capture differed by six pixels there. Making the text transparent in a
diagnostic copy eliminated both differences. The original failure counts.

### Inline alignment and text trimming

At `43e9516`, the native and Node hosts passed the same **352 of 367**
[Flexbox files](flex-baselines.tsv), including all 263 pinned files.
[#111](https://github.com/mewhhaha/goose-surf/issues/111) tracks the
remaining 15. Chromium 159 passes 14 of those. Both miss the collapsed
item case. Two horizontal Flexbox files started passing at `fb3b006`
after a change to inline layout. The [geometry comparison](#locating-a-layout-difference-in-a-reftest)
found the first shifted boxes on their shared reference page.

A top-aligned 20px inline inside a 10px line raised the parent by 5px.
A bottom-aligned inline block left the parent 5px too low. Edge-aligned
children now contribute their height separately from baseline-aligned
text. The [live check](../test/playwright-features.mjs) switches between
inline and inline-block and between top and bottom alignment.

The [163-file comparison](inline-edge-alignment.tsv) combines 51 files
with explicit top or bottom alignment and 113 text-box-trim files, with
one in common. Both hosts reached **104 of 163**, up from 99 on native at `6da2896`. Two line-box files
improved with edge alignment. Trimming then recovered three more files
covering a tall line, a bottom-aligned box and ruby. Trimming now sets
the outer block edges while retaining the original line dimensions for
positioning children. This matched all 12 Chromium probes combining
top, bottom or baseline alignment with all four trim settings.

Chromium 159 passed 116 of 163. Across the two browsers, 75 pass in
both, 41 only in Chromium, 29 only in Goose and 18 in neither. Thirteen
of the Goose-only passes differ by 80 pixels in Chromium. Each browser
compared its own test page and reference. These counts do not measure
pixel equality between browsers. For the 113 trimming files, Goose
passed 58 and Chromium passed 84. Of the 55 Goose misses, Chromium
passes 39.

[#112](https://github.com/mewhhaha/goose-surf/issues/112) tracks the
remaining trimming and inline alignment cases. The narrower change
recovered the three trimming files above. Another 39 trimming files pass
in Chromium alone. Comparing their computed text edges before changing
line layout can separate parsing differences from placement bugs.
Sharing line metrics across writing directions and fragment boundaries
would cover more cases but would also affect wrapping and pagination.

To reproduce, use the commands in the [Flexbox section](#flexbox-column-baselines)
with `docs/inline-edge-alignment.tsv` as the input file and distinct
output paths.

The `43e9516` run also passed 355 feature checks on both hosts, 31 layout
suites, 618 retained-frame comparisons and 418 JavaScript checks. The print
comparison matched all 15 page pairs and detected the expected difference.
The [2,808-file screen run](rendering-comparison.tsv) passed 2,764 files on
Node, matching both the `5c3abb9` column and `622ebb9` file for file. The previous run at `fb3b006`
passed 2,765. The only change was
`2d.text.draw.fontface.notinpage.html` in [#46](https://github.com/mewhhaha/goose-surf/issues/46).
It failed in isolation on both hosts at `43e9516` and on native at
`fb3b006` and `6da2896`. The canvas pixel stayed red instead of turning
green. These separate checks leave the first-attempt counts unchanged.

### Flexbox row baselines and wrapping

At [`7e63cc3`](https://github.com/mewhhaha/goose-surf/commit/7e63cc3), both
hosts passed **367/367** [Flexbox files](flex-baselines.tsv), up from
352. Both kept the original 263 passes and now pass all 104 additional
baseline files. Chromium 159 passed 365 on the same files. We used one attempt per file. Its
two misses were `align-items-baseline-overflow-non-visible.html` and
`flexbox-collapsed-item-baseline-001.html`. We kept the original references.

The [geometry and pixel check](../test-engine-flex-baselines.mjs) compares
60 layouts with Chromium across writing modes, orientations, alignment,
wrapping and margins. Exact matches rose from 14 to 60. Differing pixels
fell from 73,680 to zero. A missing baseline now comes from the border
box and writing mode. Sizing and positioning use the same distances
above and below that line, even when it lies outside the item. Wrapped
columns also reserve space on both sides of each shared baseline.

Of the last 15 misses, eight allowed separate static captures of the
test and reference. The other seven used the WPT runner. Three cases
illustrate why the distinction matters.

- A baseline below a 100px item inflated its container to 214px. The
  corrected height removed 11,400 differing pixels.
- In `flexbox-baseline-align-self-baseline-horiz-001.html` the reference's
  second inline block was 1/64px too narrow. Rounding at font size changes
  removed a 70-pixel stripe. The test page needed no adjustment.
- A collapsed item now preserves its original line's cross size, while
  contributing no gap or baseline in the final layout. Goose went from
  310 differing pixels against its reference to zero. Chromium differed
  by 318 pixels against its own reference.

The [screen run](rendering-comparison.tsv) matched all 2,808 results at
`8c79751`, including 2,766 passes. Both hosts kept 393/526 column passes,
161/163 inline passes and 356/356 feature checks. The native run retained
836/859 text passes, 718/729 Grid passes and 810/1,054 Grid Lanes passes.
All 39 layout suites and 618 retained frames passed. Print held at 70/70
CSS Break, 177/180 CSS Page, 19/19 content checks, 15 exact comparisons
and one expected difference. All 458 PDFs passed structural checks.

The [commands below](#flexbox-column-baselines) reproduce the WPT runs.
To compare the native result with a recorded run and the new Chromium
results, use

```sh
python3 tools/compare-wpt.py 'docs/flex-baselines.tsv::43e9516 native' out/flex-native.json \
  --reference out/flex-chrome.json --out out/flex-changes
node test-engine-flex-baselines.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

### Flexbox column baselines

The [Flexbox comparison](flex-baselines.tsv) covers all 263 pinned
Flexbox files and 104 additional files that exercise baselines. At
`44e8fa9`, the native and Node hosts passed the same **350 of 367**,
up from 325 on the previous native build. No earlier pass was lost.
Chromium 159 passed 365. The two browsers pass 349 in common, leaving
16 that pass only in Chromium, one that passes only in Goose and one
that fails in both. The table preserves all 17 Goose failures from this run.

Column flex layout used to discard line positions when returning from
a child's perpendicular writing mode. It now groups items by baseline
edge and uses the same offsets to size the line and place its children.
The [live check](../test/playwright-features.mjs) changes the baseline,
wrap direction and writing modes on the same three children. A separate
32-case comparison with Chromium matched all 32 sets of horizontal
offsets, up from two. It covered both baseline choices, normal and
reversed wrapping, both directions, and horizontal, vertical and mixed
text with three font sizes.

This change also fixed the [three vertical text references](#grid-lanes-with-unequal-item-sizes)
in Grid Lanes. Native went from 650 to 653 of 1,054, retaining all prior
passes. The test pages and the Flexbox reference pages are unmodified.
Use the [pinned setup](../ROADMAP.md#animation-checks) and run each
browser on the same list.

```sh
tail -n +2 docs/flex-baselines.tsv | cut -f1 | python3 -c \
  'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/flex.json
export TESTS="$PWD/out/flex.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1 RESULTS=out/flex-native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/flex-node.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/flex-chrome.json node test/wpt-suite.mjs --list --chromium
```

### Comparing full WPT runs

Use [compare-wpt.py](../tools/compare-wpt.py) on the JSON results from
`test/wpt-suite.mjs`. For any input you can also name a result column
in a checked-in table, for example `'docs/flex-baselines.tsv::Chromium 159'`.
All runs must cover exactly the same paths. A
missing file stops the comparison and a lost pass sets a nonzero exit
status, even if the total improved. Reference passes come from running
Chromium against the same WPT assertions and reference pages. The tool
reports both directions of disagreement separately from shared misses.

When checking a native build against the Node host, add
`--peer out/node.json`. This compares each Node status with the new
native status, including differences between failures and timeouts.
Any disagreement sets a nonzero exit status. With `--out`, the tool
writes the affected paths to `host_differences.json` for a focused rerun.

```sh
python3 tools/compare-wpt.py out/before.json out/after.json \
  --peer out/node.json --reference out/chromium.json --out out/changes
```

The output directory contains JSON path lists. Use
`TESTS="$PWD/out/changes/reference_only.json"` to rerun cases that pass
only in Chromium. Pass `out/changes/lost.json` to the
[geometry comparison](#locating-a-layout-difference-in-a-reftest) to
inspect regressions in self-contained reftests. Keep the original runs
for the scorecard.

### Grid Lanes with unequal item sizes

[Issue #37](https://github.com/mewhhaha/goose-surf/issues/37) remains
open. At `622ebb9`, both hosts passed **650 of 1,054** [Grid Lanes files](grid-lanes.tsv),
up from 617 at `c953166`. All 617 earlier passes held. Each of the 33 new
passes also passes in experimental Chromium. They include 18 alignment,
seven item placement, six baseline and two tentative tests.

| Selection | Native at `c953166` | Native and Node at `622ebb9` | Chromium 159 default | Chromium 159 experimental |
| --- | ---: | ---: | ---: | ---: |
| Reversed alignment | 26/45 | 32/45 | 4/45 | 45/45 |
| All alignment | 59/142 | 77/142 | 9/142 | 139/142 |
| All Grid Lanes | 617/1,054 | 650/1,054 | 143/1,054 | 1,028/1,054 |

The selections overlap. The Chromium columns reuse the runs described
[below](#grid-lanes-direction-and-chromium-feature-flags). With experimental
features enabled, 641 pass in both, 387 pass only in Chromium, nine pass
only in Goose and 17 fail in both. All 404 Goose misses remain in the table.

The [geometry comparison](#locating-a-layout-difference-in-a-reftest)
showed how unequal widths in two rows affected each other. Goose now
measures each lane's occupied distance after sizing fixed and intrinsic
items. It then walks backward to find how much space each item can use
before the next one in any lane it spans. Single-lane items use this
calculation even with dense packing. A [live resize test](../test/playwright-features.mjs)
shrinks the taller of two stacks and checks the item that spans both.
The container measured 108 then 82 px before the change. It now measures
84 then 72 px, matching experimental Chromium.

Of the 13 remaining reversed layouts, seven involve dense packing across
multiple lanes. Three vertical text cases have matching rounded box edges
on the test page. In `column-fill-reverse-justify-items-003`, the
Flexbox reference put 32 px wide items at x = 9 in Goose and x = 57 in
experimental Chromium. All three still count as failures. The column
path in `flex_position` skips the baseline offsets used for rows.
Supporting column baselines could address these three cases. Handling
dense packing requires tracking gaps left behind by spans and choosing
a lane after item sizing. That
could also address other placement failures, at the cost of more layout
work for grids with many openings. The gain is unmeasured.

Both hosts retained all 718 passes in the 729-file Grid selection
and passed 351 feature checks. The 31 layout suites and 618 retained
frames passed. The native print run matched all 15 page pairs exactly
and kept the separate expected mismatch.

The Node screen run passed 2,764 of 2,808 files. Its one change from
`c953166` was a failure in `2d.text.draw.fontface.notinpage.html`.
Both native builds, the new Node build and Chromium 159 failed that
test on a cold visit and passed both files in the
[font cache sequence](../ROADMAP.md#canvas-text-and-the-font-cache)
with one worker. These checks leave the first attempt unchanged.

### Locating a layout difference in a reftest

[compare-reftests.mjs](../tools/compare-reftests.mjs) renders both the
test and its reference at 800 × 600 in Goose and the pinned Chromium.
Use it with trusted, self-contained HTML. It can inline an unconditional
`@import` at the start of a style block if that CSS file lives in the same
checkout and needs no other resources. This expanded coverage from 18 to
43 of the 57 intrinsic and subgrid sizing misses at `6da2896`. The 18
earlier comparisons gave identical results. The tool skips scripts,
other external resources and unsupported reference patterns. It reads local
files without the WPT server. These exact pixel counts are diagnostics.
Use the [suite runner](../test/wpt-suite.mjs) for the actual result,
including any fuzzy matching and waits specified by the test.

For example, the following command checks the 45 reversed layouts with
Grid Lanes enabled in Chromium. Omit the flag for its default settings.
Set `WPT_SRC` to override the checkout or `RUNTIME` to compare a previous
build in place of `out/`. Set `BOX_SELECTOR` to inspect specific elements.

```sh
python3 - <<'PY' > out/reversed.json
import json
with open('docs/grid-lanes.tsv') as rows:
    print(json.dumps([row.split('\t')[0] for row in rows
                      if '/alignment/' in row and 'reverse' in row]))
PY
node tools/compare-reftests.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" \
  "$CHROMIUM" out/reversed.json --chromium-experimental > out/reversed-report.json
```

Each entry in `results` compares the two browsers on the same document
(`test`, `ref`) and each browser against its own reference (`goose`,
`chromium`). The first two comparisons include rectangles in DOM order,
the first exact box difference and the first difference after rounding
the edges. Compare like documents because the reference can use a
different element order or layout mode.

At `c953166`, zero versus nonzero pixel differences within each browser
agreed with its WPT outcome on all 45 files. The references themselves
had pixel differences between browsers on all 45. In
`row-fill-reverse-align-items-002.tentative.html`, the first width differed
by 1/64 px, but the second item's left edge was off by 9.61 px. The
reference placed that edge correctly in both browsers. This pointed to
the spacing between items in different rows.

### Grid Lanes direction and Chromium feature flags

[The 1,054-file comparison](grid-lanes.tsv) now keeps two Chromium 159
columns. The default headless shell computes `display: grid-lanes` as
`block`. A test can pass if the reference page falls back in the same way.
The second column uses the same binary with experimental web platform
features enabled. This flag affects other experimental APIs too. The
runner labels this configuration separately. Both configurations use
the same pinned files, assertions and pixel thresholds.

| First attempts | Native at `6c300d3` | Native at `c953166` | Node at `c953166` | Chromium default | Chromium experimental |
| --- | ---: | ---: | ---: | ---: | ---: |
| Reversed alignment | 0/45 | 26/45 | 26/45 | 4/45 | 45/45 |
| All alignment | 28/142 | 59/142 | 59/142 | 9/142 | 139/142 |
| All Grid Lanes | 577/1,054 | 617/1,054 | 617/1,054 | 143/1,054 | 1,028/1,054 |

The selections overlap. The original 577 passes held. Both hosts gained
31 alignment, seven tentative, one overflow and one track sizing file.
The two browsers with lanes enabled pass 608 files in common. Chromium
alone passes 420, Goose alone passes nine, and both miss 17.

The old layout chose the axis but ignored the requested direction.
Track reversal now changes which lane the next automatic item searches
first. Fill reversal changes the order of the stacked levels before
sizing. Flow-relative alignment follows the new direction, while explicit
line numbers keep their meaning. The [live direction check](../test/playwright-features.mjs)
matched experimental Chromium on ten consecutive changes to the same grid.

[Issue #37](https://github.com/mewhhaha/goose-surf/issues/37) stays open.
At `c953166`, among the 420 files only experimental Chromium passed, 91 cover subgrids,
79 are in the alignment directory and 70 cover item placement. A small
next step is to compare the remaining 19 reversed layouts with their
references for oversized and spanning items. A larger change would track
free space per lane instead of assigning entire levels. That could address
unequal heights and dense placement together, but needs coordinated
changes to track sizing and subgrid placement. The gain is unmeasured.

Both hosts kept all 718 passes in the separate 729-file Grid selection.
Both passed 350 feature checks. The 31 layout suites, 618 retained frames
and 15 native print pairs passed. The separate expected mismatch held.
Node passed 2,765 of 2,808 screen files. The only change since `6c300d3`
was a pass in `2d.text.draw.fontface.notinpage.html`, a known
order-dependent canvas check. We count no new screen gain from that change.

Use the [pinned setup](../ROADMAP.md#animation-checks) with `CHROMIUM` set.
The default column retains the earlier full run. Its 142 alignment results
also matched a fresh default run. The two flags are mutually exclusive.

```sh
tail -n +2 docs/grid-lanes.tsv | cut -f1 | python3 -c \
  'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/lanes.json
export TESTS="$PWD/out/lanes.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
KS_HOST= RESULTS=out/lanes-chrome.json node test/wpt-suite.mjs --list --chromium
KS_HOST= RESULTS=out/lanes-experimental.json SUMMARY=out/lanes-experimental-summary.json \
  node test/wpt-suite.mjs --list --chromium-experimental
node test/playwright-features.mjs --chromium-experimental gridLaneReversal
```

### Grid Lanes placement and sizing

The [Grid Lanes results](grid-lanes.tsv) cover 1,046 HTML files under
`css/css-grid/grid-lanes` plus eight computed-value files in
`css/css-grid/parsing`. Of these, 23 were already in the screen run and
1,031 are new to this review. We scored each browser against the pinned
assertions or reference pages. Chromium 159 rejects some of the tentative
syntax, which limits comparisons between browsers.

| Selection | Native at `7fc878b` | Native at `1ca8b2a` | Chromium 159 | Files |
| --- | ---: | ---: | ---: | ---: |
| Automatic repeats | 77 | 144 | 18 | 177 |
| Other Grid Lanes checks | 347 | 420 | 125 | 877 |
| Combined | 424 | 564 | 143 | 1,054 |

The count for an automatic repeat can depend on the text inside each
lane. In the 300 px Ahem fixture, “Number 1” takes 90 px at min-content
and 120 px at max-content. Those values leave room for three lanes and
two lanes respectively. A spanning item contributes the space left after
fixed tracks and gaps. In a stack of definite-height items, consecutive
levels now keep the declared spacing even when extra height is available.
Dense packing and subgrids still use the ordinary occupancy map.

The Node host at `1ca8b2a` matched native on every file. Both kept all
424 previous passes and gained 140. Of the 490 remaining failures,
27 pass in Chromium. Thirteen of those cover intrinsic sizing. The
23 files in the screen run stayed at 21 passes. The two failures still
expect three nonzero tracks at the end of an auto-fit repeat in a
container with one child and four fixed tracks before the repeat.
They remain in [#37](https://github.com/mewhhaha/goose-surf/issues/37).

To repeat, use the [pinned WPT setup](../ROADMAP.md#animation-checks)
and run the commands below for each host. The TSV preserves the split
between the 177 focused files and the 877 wider checks.

```sh
for group in yes no
do
  awk -F '\t' -v group="$group" '$2 == group {print $1}' docs/grid-lanes.tsv |
    python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > "out/lanes-$group.json"
  (
    export TESTS="$PWD/out/lanes-$group.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
    KS_HOST=out/ks-serve RESULTS="$PWD/out/native-$group.json" node test/wpt-suite.mjs --list
    KS_HOST= RESULTS="$PWD/out/node-$group.json" node test/wpt-suite.mjs --list
    KS_HOST= RESULTS="$PWD/out/chrome-$group.json" node test/wpt-suite.mjs --list --chromium
  )
done
```

### Size containment and remembered dimensions

At `d5fb46e`, both hosts gained **90 passes** in the [193-file
selection](size-containment.tsv). Neither lost a previous pass.
The tests compare each engine with the pinned WPT assertions or
reference pages. Chromium 159 is a second measurement of those tests.

| Selection | Native at `1ca8b2a` | Native at `d5fb46e` | Node at `d5fb46e` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| CSS sizing | 8/59 | 59/59 | 59/59 | 59/59 |
| Grid Lanes | 11/24 | 24/24 | 24/24 | 16/24 |
| CSS containment | 68/106 | 92/106 | 92/106 | 102/106 |
| Viewport | 0/2 | 2/2 | 2/2 | 2/2 |
| Images | 0/2 | 0/2 | 0/2 | 2/2 |
| Total | 87/193 | 177/193 | 177/193 | 181/193 |

A box with `width:min-content; contain:size; contain-intrinsic-size:100px 60px`
used to measure 0 × 0 px. It now measures 100 × 60 px. An automatic
dimension can reuse a rendered size after the box leaves the viewport.
A synchronous geometry read does not replace that saved size.
Scrolling to a descendant expands its skipped ancestors before measuring
the scroll range. This covers sizing only. Offscreen painting, focus
and selection need separate checks.

All 24 Grid files also appear in the [1,054-file Grid Lanes run](grid-lanes.tsv).
Both hosts improved from 564 to 577, including all 13 new passes above.
The 177 automatic repeat files stayed at 144 passes. Chromium passed
14 of the 477 outstanding files. The 23 files in the screen selection
stayed at 21 passes. [#37](https://github.com/mewhhaha/goose-surf/issues/37)
remains open. [#106](https://github.com/mewhhaha/goose-surf/issues/106)
started with 16 size containment failures, including four shared with Chromium.

A separate [regression selection](containment-regressions.tsv) covers
content visibility, controls, containers and scrolling. Native gained
nine passes, from 409 to 418 of 803, without losing any. The two HTTPS
files excluded by the native runner are marked separately. The wider
alignment and positioning checks stayed at 658 of 665.

Use the [pinned WPT setup](../ROADMAP.md#animation-checks). Substitute
`containment-regressions.tsv` for the wider native run.

```sh
tail -n +2 docs/size-containment.tsv | cut -f1 |
  python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().splitlines()))' > out/sizes.json
export TESTS="$PWD/out/sizes.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
KS_HOST=out/ks-serve RESULTS="$PWD/out/native.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/node.json" node test/wpt-suite.mjs --list
KS_HOST= RESULTS="$PWD/out/chrome.json" node test/wpt-suite.mjs --list --chromium
```

### Fieldsets, controls and column breaks

At `a2ba81e`, both hosts improved from 177 to **184 of 193** on
[size containment](size-containment.tsv). Native gained six [control tests](control-layout.tsv),
reaching **94 of 128**. Node passed the same files.
Chromium 159 passed 106. Of the 34 Goose failures, 25 passed in Chromium
and nine failed in both. [#70](https://github.com/mewhhaha/goose-surf/issues/70)
tracks the remaining control behavior.

For a 200 px tall fieldset with a 2 px top border and a 102 px legend,
the legend uses 100 px inside the fieldset. A child set to 100% height
now gets the remaining 100 px. The [ten fieldset comparisons](../test-engine-fieldset.mjs)
match Chromium in geometry and every RGB pixel. They include a
percentage legend and two constrained fieldsets. Ruby annotations also
keep their width, buttons center their measured content and whitespace
between options no longer widens a list box.

At `3afb32a`, the [column tests](column-fragmentation.tsv) went from 186 to
**210 of 526** on native. Chromium 159 passed 479. This additional
selection covers multicolumn layout and fragmentation, including
tentative tests. Twelve files also appear in the screen run. The results are
tracked under [#44](https://github.com/mewhhaha/goose-surf/issues/44).
Of the 24 gains, 15 were in CSS Break and nine in Multicolumn Layout.
There were no lost passes. Chromium passed 274 files that Goose missed,
Goose passed five that Chromium missed and 42 failed in both.

A 200 px tall block in three columns of height 50 px used to
produce four fragments even with `contain:size`. It now stays in one
column. A following block starts in the next column. With just
`contain:inline-size`, four fragments are still correct. We checked
both cases, 200 px of leading padding, a 200 px line and an oversized
`break-inside:avoid` block, each with and without a following sibling.
Geometry matched Chromium in **10 of 10** cases, up from four.
For the [column selection](column-fragmentation.tsv) and the
[controls](control-layout.tsv), use the same commands as above with
the corresponding TSV. The column selection was measured on the
native host and Chromium.

This brings size containment to **186 of 193** on each host. Chromium
159 passed 181. Four of the seven remaining files passed in Chromium.
The other three deserve separate investigation.

- The grid test expects 15 px of scrollbar space. Both browsers
  measured 100 px where the test expects 115 px.
- The flexbox screenshots each differ from the reference by eight pixels.
- The content visibility test fails three assertions in each browser.
  Focus and selection differ at different steps. Goose keeps the box
  collapsed when focused or selected. Chromium fails after losing
  focus and on the initial selection check.

The [803-file regression run](containment-regressions.tsv) improved from
418 to 419 on native. In an intermediate run, two list-box tests failed.
The final build keeps the text of an option group moved out of a select
and gives focused list boxes their own selection colors. Both tests
passed, along with every prior pass. The [16 offline form checks](../test-engine-forms.mjs)
match Chromium, including both cases. Two HTTPS files remain outside
the native run.

Node passed **2,765 of 2,808** screen files with 39 failures, three
errors and one timeout. The [canvas font test](../ROADMAP.md#canvas-text-and-the-font-cache)
was the only change from `d5fb46e`. It depends on cache state.
All 327 feature checks, 28 layout suites and 618 retained frames passed.
The print checks matched all 15 references and distinguished the
expected mismatch. The same three [page-rule pairs](print-page-checks.tsv)
differed, leaving 177 of 180 matches. All 11 print content checks
passed and qpdf validated 337 PDFs.

The [remaining paths](size-containment.tsv) stay under
[#106](https://github.com/mewhhaha/goose-surf/issues/106). The next
small change is to check the available width over the full height of
the block beside floats. That targets one file. Supporting image crops
during painting would address two more and needs separate checks for
orientation, scaling and clipping.

### Float placement and video sizing

At `3a1678e`, native and Node both passed **190 of 193**
[size containment files](size-containment.tsv), up from 188. They kept
all previous passes and now pass every file in this selection that
Chromium 159 passes.

A block that starts beside a float may also overlap a float further
down. Goose used only the first pixel of the block to decide where it
fit. For blocks whose width is independent of the floats, layout now
checks the entire height. A 170 px tall block moves down 200 px past
two floats, while a 100 px block stays in place. Inline size containment
keeps the intrinsic width at zero even if there is space beside a float.
[Six geometry and pixel checks](../test-engine-float-contexts.mjs) match
Chromium, up from one at `9ffd869`.

The other file went from 26/30 to 30/30 assertions. Loading the VP8
video gives it a natural size of 320 × 240. The fallback
was 300 × 150. Horizontal inline size containment now reports 0 × 240
and vertical containment reports 320 × 0.

Three shared misses remain under [#106](https://github.com/mewhhaha/goose-surf/issues/106).
The scrollbar and eight-pixel flex differences remain as described
above. The third file still has genuine differences in how content
visibility reacts to focus and selection. The column selection stayed
at 273/526 on both hosts. The screen run kept the same 2,765/2,808 passes
and both print reports kept identical raster hashes.

### Offscreen focus and selection

At `87a0733`, the native and Node hosts each passed **190 of 193**
[size containment files](size-containment.tsv). Both kept all 177 passes
from the start of [#106](https://github.com/mewhhaha/goose-surf/issues/106)
and gained 13. Chromium 159 passed 181. All 181 passed on both hosts.
The nine extra passes include eight Grid Lanes tests and
`contain-size-breaks-001.html`, where [the column check](#fieldsets-controls-and-column-breaks)
keeps the size-contained block in one column. These are first attempts
with five workers, a 31-second timeout and manifest verification.

At `12bdafd`, an offscreen box with `content-visibility:auto` started
participating in layout when focused through a slot or selected across
empty or replaced elements. Previously Goose could report zero width
while Chromium reported 50 px. The visibility query now follows the same
decision as layout. Repeating focus or scrolling to the current position
no longer commits an intermediate size. The ten states in
[`offscreenRelevance`](../test/playwright-features.mjs) passed on both
hosts and Chromium. Native gained `content-visibility-070.html` and
`content-visibility-071.html`, moving from 419 to **421 of 803** in the
[wider run](containment-regressions.tsv). The two HTTPS exclusions are
listed separately. All 421 passes held at `87a0733`.

The three remaining failures now have the same failed assertions or
reference differences in both browsers. They still count as failures.

| File | What both browsers did |
| --- | --- |
| `content-visibility-size-containment-001.html` | Passed 10 assertions. Both kept a remembered width of 50 px where the test expects zero after scrolling back, after losing focus and at the initial unselected check. |
| `contain-size-grid-003.html` | Passed 37 assertions. Two expected 115 px including scrollbar space. Both measured 100 px with overlay scrollbars. |
| `contain-size-flexbox-002.html` | Differed from the reference by eight pixels. The first row is 2 px high against a 16 px reference line. The second 2 × 2 square starts at y = 52 instead of 66. The 2,212 pixels differing between browsers were all in the introductory text on both the test and reference pages. |

### Option groups and form controls

At `7e346ec`, [42 option group pages](../test-engine-optgroups.mjs)
matched Chromium 159 in geometry and every viewport RGB pixel, up from
zero. The label inside an option group now has its own row, including
when the label is empty or missing. A group with a 16 px font, line
height of one and one option is now 40.375 px tall, up from 38.1875 px.
List boxes with square corners now paint all four corner pixels. The
drop-down control keeps its native appearance.

```sh
node test-engine-optgroups.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
KS_HOST=out/ks-serve node test/playwright-features.mjs overflowAndListbox userValidity forms
node test/playwright-features.mjs --chromium overflowAndListbox userValidity forms
```

In five runs per build, a page with 60 groups changed a sibling's height
and read layout 180 times. Median peak engine RSS was 20,736 KiB at
`2071a66`, 41,436 KiB when each layout created new caption styles, and
21,424 KiB after reusing styles until the group changes. This leaves
688 KiB of extra memory in this check. Changing the group's font size
still updates its caption immediately.

Both hosts kept **94/128** [control results](control-layout.tsv) and
**17/19** passes on screen tests containing the words select, option or
optgroup. The [82-page comparison](#list-box-dimensions-and-paint)
still reports 3,536 different pixels on 41 pages with rounded corners.
The [19 original #70 files](form-controls.tsv) also kept their results,
with 11 native, 12 Node and 9 Chromium passes. We ran once with five
workers and 31 seconds per file.

- Required-value checks passed 78/78, disabled propagation 256/256 and
  input and change event properties 11/11 on all three. Local checks
  covered feedback before editing, on blur, after submission and after
  reset, plus the destination and exact form data received by the server.
- The pinned text selection URL omits the variant and tests an empty
  input type. All three failed eight assertions there. The two declared
  variants, `?default` and `?week,month`, passed 183/183 and 79/79
  separately on all three.
- The manual direction test needs user input. In a separate loopback
  run we set both controls to `dir=rtl`, filled each with مرحبا and
  clicked Post Comment. All three sent `user.dir=rtl` and
  `comment.dir=rtl`, and the page reported PASS. This checks submission
  with an explicit direction. It does not exercise a keyboard shortcut
  to change direction. The standalone iframe document is a helper
  without a test harness. Both files still time out in the pinned run.
  The parent label test passed on Node. Native's frame URL used a
  different origin, and Chromium disagreed on label counts.
- All three failed the customizable combobox focus check, tentative
  list box defaults, textarea overflow reset and a button type check
  that assigns the lowercase JavaScript property `commandfor`.
  [#70](https://github.com/mewhhaha/goose-surf/issues/70) remains open.

### List box dimensions and paint

At `87a0733`, **240 of 240** list box heights matched Chromium, up
from 12. Each visible row reserves the tallest option's height, including
options inside wrappers. Empty and size-contained lists use font metrics
and a row separator. Padding and borders count once. The sample covers
eight font sizes, five styles, two containment settings and three option
counts. Both hosts retained **94 of 128** [control passes](control-layout.tsv).

Run the [direct comparison](../test/listbox-comparison.mjs) with the
same Chromium executable used for the pinned comparisons.

```sh
node test/listbox-comparison.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

Geometry, including baseline markers and client dimensions, matched on
**82 of 82** pages, up from zero. The command still exits with a failure
because it also checks every RGB pixel. All 41 square-corner pages matched.
The 41 pages with default rounded corners differed by 3,536 pixels in total.
An option group with one option also measured 38.1875 px high against
40.375 px inside the same 82.75 px list box. The [follow-up](#option-groups-and-form-controls)
fixed the group height. Rounded corners remain under
[#70](https://github.com/mewhhaha/goose-surf/issues/70).

Separate button, fieldset and float probes matched in geometry and
paint, including baseline markers and visible overflow. Both original
ruby files and all 11 offline ruby checks passed. A separate 42 × 20 px
inline block inside `ruby > rtc` produced a 17 px line against Chromium's
23 px, with 1,598 pixels differing even without containment. At zero font
size, an `rt` measured 42 × 20 px against 42 × 0 px despite identical
paint. [#46](https://github.com/mewhhaha/goose-surf/issues/46) stays open.

Both hosts passed **335 of 335** feature checks. All 30 layout suites and
618 retained frames passed. The Node screen run matched `ebe0242` file
for file at **2,764 of 2,808**. The [font cache case](../ROADMAP.md#canvas-text-and-the-font-cache)
passed at `12bdafd` and failed again at `87a0733`. Print rasters stayed
unchanged at 70/70 break tests and 177/180 page tests. The three page
failures also fail in Chromium. All 19 content checks passed, and
`qpdf --check` accepted all 458 PDFs. The smaller print selection kept
15 exact matches and its one expected difference.

### Local video and recorded pages

At `3a1678e`, both hosts passed **42 of 43** [media files](media-checks.tsv)
for [#73](https://github.com/mewhhaha/goose-surf/issues/73).
`canPlayType.html` still counts as a failure. It passed 32 assertions,
up from 25, and lacked 28 optional preconditions. On the [19 original
files](media-issue-73.tsv), Node passed 17 and Chromium 159 passed 14.
Both WebCodecs interface files passed 315/315 in each browser. Web Audio
is a separate gap. Goose lacks `AudioContext` and passed 12 of 1,168
assertions. Chromium passed 1,155. The [70 audio codec files](audio-codec-checks.tsv)
passed all 529 assertions on Node.

Run `node test/video-playback.mjs --webm` with `CHROMIUM` set to the
pinned shell and a build with libvpx. Both browsers rejected a truncated
WebM, displayed the white VP8 clip and reproduced the VP9 clip's blue
frame after seeking to the green frame at 15 seconds and back. The
MP4 test also checked a worker import, cue transitions and playback to
the end. A separate run without the video module correctly reported
no support. The audio and video codec exchange checks passed.

For the December 17 replay, a fresh signed-out Chromium context recorded
public page responses. The harness served the same recording to both
browsers and counted listings after six and eight seconds. Goose ran
in a container with external networking disabled and a 1 GiB memory
limit. Only the counts and outcomes are recorded here.

| Recording | Chromium 159 | Goose `9ffd869` | Goose `3a1678e` |
|---|---:|---:|---:|
| YouTube search | 20, 20 | Renderer exited | Out of memory before first count |
| Twitch directory | 90, 90 | Unmeasured | 90, 90 |

The YouTube failure repeated with 15 responses served. The container
reported an out-of-memory kill and a peak of 1,073,741,824 bytes.
Twitch's playback worker import was absent in both replays. The local
worker check uses a complete fixture. These counts establish neither
site playback nor support for live browsing.

### Compiling large scripts during replay

At [`ebe0242`](https://github.com/mewhhaha/goose-surf/commit/ebe02425e54831f54fb64bef7c844ccef9c48479),
Goose matched Chromium's listing counts on the same recordings under
the same 1 GiB limit. The YouTube search finished twice. Each run served
38 responses, including 16 scripts, and reported no page errors.

| Offline replay | Listings at 6 s | Listings at 8 s | Peak container memory |
|---|---:|---:|---:|
| YouTube search | 20 | 20 | 861.3 MiB |
| Twitch directory | 90 | 90 | 695.7 MiB |

The peak includes the replay harness and the browser. The second YouTube
run checked the counts only. Requests outside the recording stayed blocked.
The Twitch run reported no page errors, but the recording still lacks the
playback worker. No playback result follows from these counts.

Before the largest YouTube script began compiling, the debugger already
held 509 MiB of binding descriptions. Every nested function copied the
same list of outer variables. Functions now share one list until a
declaration changes. Each call still has its own live values.

The [2,000-closure test](../test-engine-gc.py) measured an increase in
renderer RSS of **2,440 KiB**, down from **66,904 KiB** at `3a1678e`.
All closures returned the right values after garbage collection.
In [`debuggerSiblingClosures`](../test/playwright-features.mjs), editing a
paused variable affected its sibling but left a second call untouched.
Native, Node and Chromium agreed. Both Goose hosts passed all 333 feature
checks and the target startup checks. All 418 standalone JavaScript
results matched Node.

The [screen run](rendering-comparison.tsv) passed **2,764/2,808** on the
first attempt. The only change from `3a1678e` was the
[canvas font test](../ROADMAP.md#canvas-text-and-the-font-cache).
Both native builds, the new Node host and Chromium 159 failed it alone
and passed both files when the preceding test loaded the font.
The 193 containment, 43 media and 526 column results were unchanged
on each host. The print reports matched the previous raster hashes
at 70/70 and 177/180. All 19 content checks passed and `qpdf` verified
458 PDFs.

### Image orientation, crop and fit

[Size containment](size-containment.tsv) reached **188 of 193** on both
hosts at `b35341a`. Both image crops now match. [#106](https://github.com/mewhhaha/goose-surf/issues/106)
still covers the five remaining cases. Chromium passes two of them,
a block beside floats and the natural dimensions of a video. The grid,
flexbox and content visibility differences are described above.

The three additional CSS Images selections use the original WPT reference
pages and assertions. Two crop cases are also in the containment run.
The two native columns use the default single-site setup.

| Selection | Native at `3afb32a` | Native at `b35341a` | Node at `b35341a` | Chromium 159 |
| --- | ---: | ---: | ---: | ---: |
| [Object view box](object-view-box.tsv) | 11/42 | 38/42 | 38/42 | 37/42 |
| [Image orientation](image-orientation.tsv) | 9/39 | 30/39 | 38/39 | 36/39 |
| [Object fit](object-fit.tsv) | 78/193 | 121/193 | 122/193 | 121/193 |

With the [two loopback sites](../test/wpt-suite.mjs) available, native
orientation went from **12 to 38 of 39**. All eight differences from
the single-site result use the alternate origin. The native broker
kept its normal loading restrictions. To reproduce, use the commands
above with the corresponding TSV. For the second native run set
`WPT_LOOPBACK_SITES=1` and leave `WPT_HOST` unset.

At `1d25079` the decoder began placing pixels according to JPEG and
early PNG orientation metadata. The test JPEG is stored as 100 × 50.
Orientation 6 presents it as 50 × 100. Cropping the top 50 pixels
leaves a 50 × 50 image for layout and fitting. Size containment can
override layout dimensions while retaining the crop for painting.
A canvas pattern can now use image ID zero. A clipped inline block
in vertical text uses a central baseline even when it contains a line.

Four crop failures involve embedded SVG objects. Both browsers fail
those four and the legacy PNG metadata reference. The early PNG
`eXIf` chunk and late metadata checks pass. Shared failures are
included in the counts.

At `b35341a`, SVGs with a viewBox and no intrinsic lengths use the content
box as the default object size. A separate fix keeps the bottom margin
of a replaced block. The second 20 px high image now starts at y = 38 px
after an 8 px body margin, the first image and a 10 px gap. The
[offline comparison](../test-engine-object-position.mjs) checks geometry
and every viewport pixel against Chromium.

The [stale image test](https://github.com/mewhhaha/goose-surf/issues/30)
requests a screenshot while the browser revalidates a cached image.
In two isolated runs at `1d25079`, native and Chromium each passed once
and failed once. Node passed both times. The table keeps first attempts.

The [image decoder comparison](../test/image-decoder.mjs) matched all
23 metadata and plane samples. The same six HLG canvas colors differed
on `3afb32a` and `1d25079`. Both video playback and codec comparisons
passed on both builds.

Of the 71 object fitting cases that all three runs missed, 61 are
numbered `embed` and `object` tests. The other ten include dynamic
aspect ratios, scrolling, hit testing and intersection reporting.
Both Goose hosts passed `object-fit-none-svg-width-only.html`, which
Chromium missed. An initial comparison of one SVG inside each of
`img`, `embed` and `object` can isolate where the fitted rectangle
changes. Sharing the viewport transform across drawing, pointer events
and scrolling could address several groups at once, but would need
cross-frame tests. The number of cases that would benefit is still unknown.

The Node screen run passed **2,764 of 2,808** with 40 failures,
3 errors and 1 timeout. In one-worker checks of the
[canvas font case](../ROADMAP.md#canvas-text-and-the-font-cache), both
native builds (`3afb32a` and `1d25079`), Node at `1d25079` and Chromium 159
failed on a cold visit and passed after the preceding page loaded the font.
All 327 feature checks, 28 layout suites and 618 retained frames passed.
The print checks matched all 15 references, distinguished the expected
mismatch and matched 177 of 180 page-rule pairs. The 11 content checks
passed and qpdf validated 337 PDFs.

### Embedded SVG documents and PNG orientation

At `136b723`, both hosts passed all **71** object fitting cases, **four**
SVG crop cases and **one** PNG orientation case in
[#108](https://github.com/mewhhaha/goose-surf/issues/108). The table shows
the first attempt on each build. Each browser was scored against the
original WPT assertions or reference pages.

| Selection | Native before | Native after | Node before | Node after | Chromium 159 before | Chromium 159 after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Object fit](object-fit.tsv) | 122/193 | 193/193 | 122/193 | 192/193 | 120/193 | 121/193 |
| [Object view box](object-view-box.tsv) | 38/42 | 42/42 | 38/42 | 42/42 | 37/42 | 37/42 |
| [Image orientation](image-orientation.tsv) | 38/39 | 39/39 | 38/39 | 39/39 | 36/39 | 36/39 |

Use the [pinned WPT commands](#size-containment-and-remembered-dimensions)
with each linked path column. Native used `WPT_LOOPBACK_SITES=1` for all
three selections. Node and Chromium used the default WPT hosts. The
before and after runs compare Goose `87a0733` and `136b723` with the same
Chromium binary. Both runs used five workers, a 31-second timeout,
`ONCE=1` and `VERIFY_MANIFEST=1`.

We investigated the Node miss on `object-fit-stale-image-while-revalidating.html`
under [#30](https://github.com/mewhhaha/goose-surf/issues/30).
Its first attempt passed on the old build and failed on the new one.
Chromium timed out before and passed after. In three single-worker
replays on Node, `87a0733` passed three times and `136b723` passed twice.
The failed screenshot was entirely white, including the area where the
page text should be. A five-worker replay with ten distinct query strings
per build produced the same blank capture and 11,955-pixel difference
once on each build. The older build passed eight and timed out once.
The newer build passed six and timed out three times. This suggests a
navigation timing problem. The original results stand.

Tracing the runner confirmed that the test reloads during its load
handler. The first document's execution context disappeared while
the runner was reading its reference link or checking `reftest-wait`.
The former sent the runner to the wrong harness. The latter allowed
a screenshot of the blank replacement page.

The [runner](../test/wpt-exec.patch) records the original document's
links at `DOMContentLoaded` for waiting tests. It can recover them for a
query change on the same origin and path after a successful navigation.
It waits for the replacement document within the same deadline. A wait
that never clears now times out on either side of the comparison.

With the same engine, ten Node replay URLs now matched exactly. In a
separate first run of [all 193 files](object-fit.tsv), both Goose hosts
passed **193/193** and Chromium passed **121/193**. Only this one Node
result changed. On the 2,808-file screen selection, Node passed 2,764.
The [font cache case](../ROADMAP.md#canvas-text-and-the-font-cache)
was the only difference from the previous 2,765. The test pages,
pixel thresholds and expected results are unchanged.

In the first probe a 16 × 8 SVG with `object-fit:contain` sat inside a
100 × 100 box. The old engine gave the document a 100 × 100 viewport,
but the root still measured 16 × 8. Chromium measured 100 × 100 for both.
WPT expects 100 × 50 for both with a 25 px top offset. Goose now computes
the fitted rectangle before laying out the child. Painting, hit testing,
scrolling and intersection reporting use that rectangle. Navigation to
HTML clears the SVG size. A missing length can use the space available.
The zero-height example uses the aspect ratio from its viewBox.

The [geometry and input probe](../test/embedded-svg.mjs) loads the 61
numbered pages and four crop pages directly. It measures the child
window and root, clicks inside the visible image and checks an uncovered
point when there is one. On [all 65 pages](embedded-svg.tsv), both hosts
matched **1,279 of 1,279** viewport and root sizes and **2,152 of 2,152**
click targets and coordinates. Chromium matched 261 sizes and 295 of
2,153 clicks. Its layout left one more gap to probe in the fill crop
case. The comparison command exits unsuccessfully on any mismatch.

```sh
KS_HOST="$PWD/out/ks-serve" node test/embedded-svg.mjs
KS_HOST= node test/embedded-svg.mjs
KS_HOST= node test/embedded-svg.mjs --chromium
```

The ten other shared fitting cases covered a zero height, two changes to
aspect ratio, four changes involving compositing or placement, pointer
events, scrolling and intersection reporting. The last test previously
timed out because the expected size never arrived. It still times out
in Chromium. Once the size was right in Goose, the test exposed three
failed visibility assertions. Projecting the fitted offset and clipping
to the content box fixed all three. A click at (25, 60) now reaches the
SVG at (25, 35), and scrolling a descendant into view reaches y = 1050.

The PNG with early compressed text stores an EXIF profile in `zTXt`.
Its compressed pixel data matches the upright reference. Before the
fix, both engines differed from the rotated reference by 21,223 pixels.
Goose now reads that bounded profile before image data and gives
standard `eXIf` priority. The early and late chunk tests still pass.
[Additional checks](../test/playwright-features.mjs) cover conflicting
metadata, a bad checksum and an oversized profile.

The Node screen selection passed **2,765/2,808**, one more than before.
Only the [font cache case](../ROADMAP.md#canvas-text-and-the-font-cache)
changed. Both hosts passed the 336 feature checks and a subsequent PNG
profile check. All 30 offline layout suites and 618 retained frames passed.
The print reports matched the previous page hashes at 70/70 and 177/180.
The smaller comparison kept 15 exact matches and its expected difference.
All 19 content checks passed and `qpdf` verified 458 PDFs.

The [paired trials](embedded-svg-trials.json) alternated the two native
builds 12 times per task. The machine was heavily loaded, with one-minute
load averages between 63.8 and 66.7 before the runs. CPU time changed
less than elapsed time. These samples do not establish a speedup.

| Workload | Previous elapsed | New elapsed | Previous CPU | New CPU |
| --- | ---: | ---: | ---: | ---: |
| 500-row page | 121.34 ms | 82.00 ms | 21.59 ms | 20.34 ms |
| DOM | 57.55 ms | 75.67 ms | 13.77 ms | 14.41 ms |
| Paint, elapsed per capture and CPU per run | 22.76 ms | 18.47 ms | 136.51 ms | 135.42 ms |

### Image selection and imported stylesheets

At `8fa4b22`, both hosts passed **64 of 65** [image selection cases](image-selection.tsv).
That includes both expected Kitesurf passes, **26 of 27** cases from
[#54](https://github.com/mewhhaha/goose-surf/issues/54) and **38 of 38**
additional cases from the pinned `css/css-images/image-set` directory.
Chromium 159 passed 57 of the same 65. Every result below is a first attempt
with the original assertions and reference pages. The two-site native run
used `WPT_LOOPBACK_SITES=1`. Reproduce with the [WPT commands above](#size-containment-and-remembered-dimensions)
using the path column of each table.

| What changed | Native | Node | Failed assertions in image-set-parsing.html on native |
| --- | ---: | ---: | ---: |
| `b35341a` before the selection fixes | 46/65 | 46/65 | 62 |
| `16f9f19` rejected negative resolution literals | 46/65 | 46/65 | 52 |
| `7279c82` used the chosen candidate for loading, layout and painting | 64/65 | 64/65 | 0 |
| `8fa4b22` retained each imported sheet’s base through substitution | 64/65 | 64/65 | 0 |

Six gradient references had passed the entire set to the gradient parser.
Three other fixtures used a half-density image whose intrinsic dimensions
should double. The selection step now skips unsupported types, resolves
density calculations and keeps the first option of equal density. The
parser serializes the prefixed alias as `image-set()` and writes the
default `1x` before a type hint.

The [pinned image-resolution fixture](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-images/parsing/image-resolution-valid.html)
still fails. It expects `snap -8dpcm from-image` to round-trip unchanged.
Goose previously accepted it and returned `from-image -8dpcm snap`.
[CSS Images 4](https://drafts.csswg.org/css-images-4/#propdef-image-resolution)
specifies canonical order by grammar, and [CSS Values 4](https://drafts.csswg.org/css-values-4/#resolution)
excludes negative resolutions. Goose now rejects the negative literal
and passes the other 11 examples. Chromium 159 rejects all 12.

The new [browser checks](../test/playwright-features.mjs) exercise real
requests, including two cases the pinned list missed.

- `imageSetCandidates` requests only the first supported image at each
  density and checks screenshot pixels at 1× and 2× on fresh documents.
- `imageSourceReplacement` holds a 20 px response until an 80 px source
  with a 40 px display size has loaded. Only the replacement fires a
  load event. Both checks passed on Goose and Chromium.
- `importedImageURLs` tests separate imports, a conditional wrapper,
  custom properties from the document and an external sheet, and a
  change after garbage collection. At `7279c82` an imported rule asked
  for `/assets/two.svg` instead of `/assets/nested/two.svg`. Goose now
  tracks source ranges through stylesheet flattening and resolves
  relative URLs where the variable is consumed, as described in
  [CSS Variables](https://drafts.csswg.org/css-variables-1/#defining-variables).
  Chromium agreed in a single-import comparison. In the multi-sheet
  fixture it reused `/assets/nested/two.svg` for two other rules in
  different directories. Its failure is separate from the WPT counts.

```sh
node test/playwright-features.mjs imageSetCandidates imageSourceReplacement importedImageURLs
```

The wider [CSS URL selection](css-url-checks.tsv) covers 68
files, including URL modifiers, font loads and cross-origin requests.
Native passed 31 before the import fix and 31 at `8fa4b22`.
Node passed 31 and Chromium passed 67.
The two URL selections overlap. All 37 initial failures were outside Kitesurf’s
pinned list. They include 22 referrer policy tests, 11 cross-origin tests
and four integrity tests. Chromium passes 36 of those 37. The [follow-up on filter documents](#external-svg-filters-and-stylesheet-referrers)
covers the remaining six cases.

At `8fa4b22`, the Node screen run passed **2,765 of 2,808**
with 39 failures, 3 errors and 1 timeout.
The one gain over `7279c82` was the cache-sensitive canvas font test.
The stale image revalidation reference also passed on this native run.
Both have varied in isolation, so neither counts as an image selection fix.
Both hosts passed 331 feature checks and all 22 Blob and stream files.
Size containment passed 188 of 193 on native and 188 on Node.
All 418 standalone JS results matched Node. The GC checks, 28 layout
suites and 618 retained frames passed. Print matched 15 references
and distinguished the expected mismatch. Page rules passed 177 of
180 comparisons, all 11 content checks passed and qpdf validated 337 PDFs.

### CSS requests and image credentials

At `334f22f`, native and Node each passed **62 of 68** [CSS URL checks](css-url-checks.tsv),
up from 31 with no lost passes. Chromium 159 passed 67. Both Goose
hosts kept their 64 passes in 65 image selection tests. All 332 feature checks
passed on both hosts, including the new [two-origin image check](../test/playwright-features.mjs#L1882). In
Chromium and Goose the server received two requests for the same
image. Only the second request included the test cookie.

The CSS parser already recognized request modifiers. Images and imports
were losing them before loading, and the host treated fonts like ordinary
subresources when choosing cookies. The loader now sends the request
options to the host and keeps image loads with different credentials,
integrity checks or referrer policies separate.

Six files still failed at that point. Four used an external SVG filter,
one checked the stylesheet referrer and one expected a font to fall back.

The [network comparison](network-resource-checks.tsv) covers all 37
WPT files listed in [#27](https://github.com/mewhhaha/goose-surf/issues/27)
and [#31](https://github.com/mewhhaha/goose-surf/issues/31). Native passed
12 of 29 on two loopback sites. Its runner omitted eight HTTPS cases.
Several failures involve subdomains outside the native site's allowed
origins. The native origin checks passed. Node ran all 37 and passed 33.
Both hosts kept their earlier passes. Chromium 159 passed 15 of 37,
including all three expected Kitesurf passes. Several Chromium tests
reported fetch errors. These totals describe the fixtures and host
settings as well as browser behavior.

- The two MIME parsing files gave identical results in the document and
  worker. All 604 failing Goose assertions also failed in Chromium.
  The error strings agreed in 602 cases. The other two involved commas
  in Request and Response parameters. Chromium failed 1,186 assertions
  in each file.
- The combined Content-Type case in `fetch/content-type/response.window.html`
  fails in both browsers. The fixture's `resources/content-type.py` joins
  fields with a bare comma. The expected quoted parameter includes a
  space after that comma. Separate fields use a comma and a space.
  Chromium also timed out in this file.
- The CORS keepalive file timed out on both hosts and Chromium.

To reproduce either table, save the first column without the header as
a JSON array and use the [Blob and stream check commands](#blob-urls-and-streams).
The native run uses `WPT_LOOPBACK_SITES=1`. The Node and Chromium runs
use the WPT hostnames.

#### Checking for a slowdown

The 500-row task took 40.32 ms in the full benchmark and 22.70 ms in
the rotating three-browser comparison. To check the patch under the
same conditions, we alternated the old and new native packages for
[24 pairs per task](css-request-trials.json). Each row shows the
median in milliseconds. Mixed shapes measures time per captured frame.

| Task | `8fa4b22` | `334f22f` | Pairs faster on the new build |
| --- | ---: | ---: | ---: |
| 500-row page and PNG | 15.35 | 15.44 | 12/24 |
| Row replacement | 9.18 | 9.26 | 14/24 |
| Mixed shapes | 5.16 | 5.18 | 13/24 |

The medians differ by less than 0.1 ms in each pair of builds, and
neither build was consistently faster. The difference between the
two earlier runs was much larger than the effect we could measure here.

### External SVG filters and stylesheet referrers

At `0962493`, native and Node each passed **123 of 125 distinct files** for
[#54](https://github.com/mewhhaha/goose-surf/issues/54), up from 118 at
`7e346ec`. Neither host lost a pass. Chromium 159 passed 116.
The first two rows overlap by eight files. The issue's original list
is a subset of their union.

| Selection | Native | Node | Chromium 159 |
| --- | ---: | ---: | ---: |
| [CSS URL checks](css-url-checks.tsv) | 67/68 | 67/68 | 67/68 |
| [Image selection](image-selection.tsv) | 64/65 | 64/65 | 57/65 |
| Original #54 files | 26/27 | 26/27 | 20/27 |

Goose previously made no request for an external SVG filter. Loading a
document once and resolving its filter IDs separately fixed four files.
Carrying the consuming stylesheet's URL from the declaration through the
image cache fixed the fifth. The [two-origin check](../test/playwright-features.mjs#L1926)
compares eight rendered colors and the requests for them. Both Goose hosts
and Chromium fetched one SVG per pair of IDs, sent cookies only for the
credentialed cross-origin filter, omitted the referrer on request and used
`/css/sheet.css` as the referrer for its background. The unapproved
cross-origin filter made no request. The 23 offline filter fixtures,
including inline SVG fragments, still match Chromium.

Two reference disagreements remain in the failure counts.

- The [negative resolution example](#image-selection-and-imported-stylesheets)
  is the only failure on the original issue list. Goose passes the other
  eleven examples in that file.
- The [font integrity test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-values/urls/integrity/url-font-integrity-no-cors-negative.sub.html)
  expects fallback text. The [font response](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/fonts/Ahem.ttf.headers)
  permits all origins and its SHA-384 matches. In a separate two-origin
  check with this font and no explicit `cross-origin()`, Chromium and both
  Goose hosts sent a CORS request and loaded it. Removing the permission
  or changing the digest produced `NetworkError` on all three.

Reproduce with the [WPT commands](#size-containment-and-remembered-dimensions)
using the union of both path columns, `ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1`
and `WPT_LOOPBACK_SITES=1` on native only. Run the direct comparison
with `node test/playwright-features.mjs externalFilterDocuments` and add
`--chromium` for the reference. All 343 feature checks passed on both
Goose hosts. The [multi-sheet difference](#image-selection-and-imported-stylesheets)
remains separate from these WPT results.

Node passed 2,764 of 2,808 screen files, with the same status on every
path as the [5c3abb9 run](rendering-comparison.tsv). Only the
[canvas font cache test](../ROADMAP.md#canvas-text-and-the-font-cache)
differs from the 2,765-pass run. All 31 layout suites and 618 retained
frames passed. Print matched 15 pairs and distinguished the expected
difference. The standalone JS run matched Node on 418 results.
The garbage collection, origin policy and loopback CORS checks passed.

The [benchmark refresh](benchmarks.md) ran at a median system load of
24.8, compared with 7.5 for the saved references. To check for a change
in the browser itself, we alternated the previous and new packages on the
500-row page for 36 trials each. Their median times were 22.73 and 22.96 ms.
Median CPU time was 19.75 and 19.97 ms. The new build was faster in 12
pairs. These results do not establish a speed improvement.

### Flex layouts in columns

At `1afcb28`, both hosts passed the same **257 of 526**
[column and fragmentation files](column-fragmentation.tsv) for
[#44](https://github.com/mewhhaha/goose-surf/issues/44). All 210 native
passes at `d42676a` held. Of the 47 gains, 44 were in the flexbox
directory. A table inside a flexbox, overflow clipping and a trailing
margin in a parallel flow account for the other three.

| Selection | Goose `d42676a` native | Goose `1afcb28` native and Node | Chromium 159 |
|---|---:|---:|---:|
| Flexbox | 7/99 | 51/99 | 98/99 |
| All column files | 210/526 | 257/526 | 479/526 |

Goose used to move the entire flex container as one box. For example,
a 160 px tall item stayed in one 80 px column. It now produces two
80 px rectangles. The column layout can break inside ordinary flex
containers and their items. Size containment and scrollable boxes
still keep their contents together. An item with a constrained flex
basis can overflow without shifting later items into another column.

The [17 direct comparisons](../test-engine-flex-columns.mjs) check
every client rectangle of the container, items and inner boxes, plus
every viewport RGB pixel. Goose matched Chromium on 2 before the
change and all 17 after it. An intermediate build split a scrollable
container and lost `single-line-column-flex-fragmentation-053`. The
final build passed both. Run the comparisons with the pinned clients.

```sh
node test-engine-flex-columns.mjs "$KITESURF_TEST_DEPS/node_modules/playwright-core" "$CHROMIUM"
```

The [2,808-file screen run](rendering-comparison.tsv) kept the same
2,765 passes on Node. Both print reports below kept identical page
hashes. All 332 feature checks passed on both hosts. The 29 layout
suites and 618 retained frames passed.

Of the 269 column files failing at `1afcb28`, 42 also failed in Chromium.
The other 227 include 47 flex, 41 table and 14 grid cases. A focused
next step is to check forced breaks against visual row order in the 17
remaining multiline row cases that Chromium passes. Independent
progress through parallel flows would also help wrapped columns and
spanning items, but requires tracking each item's remaining content
through layout, painting and geometry queries.

#### Visible overflow and alignment in columns

At `9ffd869`, native and Node passed the same **273 of 526**
[column files](column-fragmentation.tsv). All 257 previous passes held.
Flexbox rose from 51 to **65 of 99**. Nine gains were in multiline rows,
two in multiline columns, two in single columns and one in a single
row. The other gains were `fixed-size-child-with-overflow.html` and
`fieldset-007.html`.

Goose now follows visible descendants beyond the bottom of their
parent. Counting all overflow lost 11 previous passes during development.
Stopping at the first clipping ancestor kept those passes. When a child
starts exactly at its parent's bottom edge in the next column, that
column also contains a zero-height rectangle for the parent. The
[direct checks](../test-engine-flex-columns.mjs) compare every rectangle
and viewport RGB pixel with Chromium 159. The expanded set went from
20/28 on `1afcb28` to **28/28**, including distributed space and
end alignment.

The [screen run](rendering-comparison.tsv) kept the same 2,765 passes
on Node out of 2,808. Both print reports kept identical page counts
and raster hashes. All 19 print content checks passed and qpdf verified
458 files. Both hosts passed 332 feature checks. All 29 layout suites
and 618 retained frames passed.

[#44](https://github.com/mewhhaha/goose-surf/issues/44) remains open.
Of 253 misses, 42 also failed in Chromium. The other 211 include 33
flex cases. In `multi-line-row-flex-fragmentation-020`, the positioned
child stays at (0, 180) instead of moving to (25, 80). Mapping its
position to the correct column could fix that case locally. In
`multi-line-row-flex-fragmentation-010`, two neighboring items break
at different heights. Tracking the remaining content of each item
separately could handle more parallel flows, but would require layout,
painting and geometry queries to agree on where each item resumes.

### Print fragmentation

The [70 print cases](fragmentation-print.tsv) for
[#44](https://github.com/mewhhaha/goose-surf/issues/44) cover every
`*-print.html` file under the pinned `css/css-break` directory. The last
three page-count columns give fixture sheets / reference sheets. We
compare 96 dpi rasters within each browser, including both selected
pages of the zero-height break case. A pass on a mismatch case means
the output differed from the blank reference.

| Check | Goose `334f22f` | Goose `d42676a` | Chromium 159 |
|---|---:|---:|---:|
| Exact matches | 39/68 | 68/68 | 58/68 |
| Expected differences | 2/2 | 2/2 | 2/2 |
| Independent text and color checks | 1/8 | 8/8 | 8/8 |

The first 18 gains came from using the visual order of flex lines and
items, including reversed layouts. A forced break on the last item can
move the entire line. Grid rows, a float with a large bottom margin and
three table cases brought the total to 64. Row breaks use the heights
after the table has allocated space to cells that span rows.

The remaining six cover a block inside an inline, a repeated footer
and four vertical layouts. The footer check extracts all four sheets
and verifies the row text, fixed text and footer on each. The vertical
checks sample the starting border and the continuation on later sheets.
Only explicitly sized oversized blocks are sliced across sheets.
Auto-sized containers let their children choose breaks. Slicing those
containers too lost six CSS Page passes in an intermediate build.

All 41 previously passing fixtures kept identical page rasters. Two
reference PDFs changed at the first page edge. Clipping the overflow
of `block-002-wm-vlr` and `block-002-wm-vrl` changed 480 pixels each.
The sums of absolute RGB channel differences against Chromium fell
from 195,422 to 12,542 and from 193,828 to 10,948 respectively.
Both later sheets stayed identical to their previous Goose output.

The [CSS Page checks](print-page-checks.tsv) kept every outcome at
177/180 and passed 11/11 independent checks. The [three remaining pairs](../ROADMAP.md#page-boxes-and-fixed-content)
also failed in Chromium. All 121 CSS Break and 337 CSS Page PDFs passed
`qpdf --check`. The [original print check](../test/print-checks.mjs)
kept 15 exact matches and one expected difference. Its selection overlaps
these checks. Both hosts passed 332 feature checks. The six Playwright
and Puppeteer examples, 28 layout suites and 618 retained frames passed.

With the test dependencies and pinned checkouts configured, set
`CHROMIUM` to the Chromium 159 executable. Each run prints its own
output directory. Use that directory in the following content check.

```sh
VERIFY_MANIFEST=1 KS_HOST=out/ks-serve node test/page-rules.mjs --breaks
node test/print-content.mjs out/page-rules-BREAKS_RUN --breaks
VERIFY_MANIFEST=1 KS_HOST=out/ks-serve node test/page-rules.mjs --all
node test/print-content.mjs out/page-rules-PAGE_RUN
```

### Regression checks for the Grid changes

At `d5fb46e` the Node host passed 2,764 of 2,808 screen files.
Only the [cache-sensitive canvas font](../ROADMAP.md#canvas-text-and-the-font-cache)
changed from the `1ca8b2a` run. The same file passed on the
preceding development build. The 327 feature checks, 28 layout suites
and 618 retained frames passed. Goose matched 15 print references
exactly and distinguished the expected mismatch. Page rules remained
at 177 of 180 with the same three differences. All 11 print content
checks passed and qpdf validated 337 PDFs.

At `1ca8b2a` the Node host matched the 2,765 passes in the first
[screen run](rendering-comparison.tsv), including the
[cache-sensitive canvas font](../ROADMAP.md#canvas-text-and-the-font-cache).
Native retained all 658 passes across the 665 alignment and positioning
checks. The [eight direct Grid comparisons](grid-references.tsv) were
unchanged. All 46 Grid geometry fixtures matched Chromium within their
tolerances. The 327 feature checks, 28 layout suites and 618 retained
frames passed. The dedicated print checks matched all 15 pairs and
the expected difference. The [page rules](print-page-checks.tsv) still
matched on 177 of 180 pairs. All 11 print content checks passed and
qpdf validated 337 PDFs.

At `7fc878b` all 2,808 screen outcomes matched the earlier run at
`5f596cd`. The 327 feature checks, 28 layout suites and retained rendering
checks passed. The dedicated print checks matched all 15 pairs and one
expected difference. Page rules remained at 177/180 with the same three
misses. All 11 print content checks passed and qpdf validated 337 PDFs.

At `36ae576` all 698 native files in the pinned Flexbox, CSS2 tables, CSS Tables,
multicolumn and fieldset selections passed before and after the change.
Both hosts passed the 48 original table files for
[#39](https://github.com/mewhhaha/goose-surf/issues/39). The 327 feature
checks, 28 layout suites and retained rendering checks passed.

Two Node runs passed **2,764/2,808** [screen files](rendering-comparison.tsv)
each. The first run differed from the `5c3abb9` column in two places.

| Canvas file | First run | Repeat | Two focused runs |
| --- | --- | --- | --- |
| `2d.pattern.paint.norepeat.coord3.html` | Fail | Pass | Pass both times |
| `2d.text.draw.fontface.notinpage.html` | Pass | Fail | Fail both times |

The first run raised an error reading `length` on an undefined value
in the pattern case. Its cause is still unknown. The second full run
matched the earlier result file for file. The [font case](../ROADMAP.md#canvas-text-and-the-font-cache)
depends on whether another page has loaded the font.

The print run matched 15/15 page counts and images and kept the expected
difference. The broader [page checks](print-page-checks.tsv) passed
177/180 with the same three misses. All 11 content checks passed and
qpdf validated 337 PDFs.

## Network header views

For [#25](https://github.com/mewhhaha/goose-surf/issues/25), all six
original Playwright cases passed on the native and Node hosts. The
[new feature check](../test/playwright-features.mjs) `cookieHeaderViews`
found that both exposed cookie fields too early. At `7bcb5c0` both
matched Chromium 159. The immediate request and response headers omit
cookie fields. The complete request headers match what the server
received, and the complete response headers retain both cookies.
The raw array preserves their order. Fetch in a document and a worker
sees neither response cookie.

On each host the two network specs passed 54/55 both before and after
the change. The remaining navigation requests a [file URL](loading-policy.md).
The two interception specs passed 63/63 after the change. To repeat,
run with and without `KS_HOST` set to the compact host.

```sh
node test/playwright-features.mjs cookieHeaderViews network cookies routes requestFilters serviceWorkerRouting
WORKERS=3 TIMEOUT=30000 RESULTS=out/headers.json node test/playwright-suite.mjs --list \
  page-network-request.spec.ts page-network-response.spec.ts \
  page-request-continue.spec.ts page-request-fulfill.spec.ts
```

The [ten original header files](headers-observers.tsv) passed 8/10
on native and 10/10 on Node. Chromium passed 10/10. The two native
failures are the document and worker versions of `header-values.any`.
A loopback byte echo received `78 80 78` intact. The response reached
Goose as `78 ef bf bd 78`. The [libsoup 3.8.1 parser](https://github.com/GNOME/libsoup/blob/3.8.1/libsoup/soup-headers.c#L145)
[converts invalid UTF-8](https://github.com/GNOME/libsoup/blob/3.8.1/libsoup/soup-message-headers.c#L402-L403)
before the native callback. The [later native HTTP change](#native-http-headers-and-framing)
preserves the original bytes for plain HTTP.

## Intersection observers across origins

For [#59](https://github.com/mewhhaha/goose-surf/issues/59), the
[per-file results](headers-observers.tsv) at `75e0532` include all
149 pinned Intersection Observer files. Node passed 149/149, native
136/149 and Chromium 159 131/149. Among the original 35 files the
counts were 35, 23 and 23 respectively. The native run had five
failures and eight timeouts overall. All 13 load frames on alternate
WPT domains. Only the Node host uses the [test DNS mapping](../test/wpt-hosts.mjs).
The native [loading policy](loading-policy.md) still applies.
Run `node test/wpt-suite.mjs --list /intersection-observer/` under
the pinned setup above. In the TSV a dash means the file was outside
the later header run. The separate [ResizeObserver comparison](../test-engine-resize-observer.mjs)
matched Chromium on eight delivery, geometry, visibility and cleanup cases.

The [two-origin check](../test/playwright-features.mjs)
`crossOriginIntersection` runs on two loopback ports without DNS
changes. At `7bcb5c0` both hosts and Chromium reported 80, 40, 0
and 80 visible pixels of an 80px target as the parent scrolled to
0, 40, 120 and 0px. All four timestamps increased and root bounds
stayed null. This check covers a single child. It leaves the original
nested frame, transform and occlusion results unchanged.

### Observer verification on loopback

At `5f596cd`, we ran the [149 pinned files](observer-sites.tsv) once per
configuration. The default results stand alongside the alternate-site
results. The Chromium and Kitesurf columns retain the earlier comparison.

| Host and WPT site configuration | Passed | Failed | Timed out | Passed from #59 |
| --- | ---: | ---: | ---: | ---: |
| Node with the WPT DNS mapping | 149 | 0 | 0 | 35/35 |
| Native defaults | 136 | 5 | 8 | 23/35 |
| Native with two loopback sites | 145 | 0 | 4 | 31/35 |

The [test runner](../test/wpt-suite.mjs) can start WPT with `localhost`
and `127.0.0.1` as distinct sites. It leaves the WPT files and native
loading policy unchanged. Three remaining timeouts use numbered
subdomains and one loads a grandchild over WPT's self-signed HTTPS.
Those four original tests passed on Node.

The [separate Playwright checks](../test/playwright-features.mjs)
`crossOriginIntersection` and `nestedIntersectionVisibility` passed on
native, Node and Chromium 159. The first tracks clipped heights, ratios
and increasing timestamps during scroll. The second uses three local
origins and a 100 ms visibility delay. Across nine states, opacity,
skew and occlusion changed visibility while the target remained fully
intersecting. Scrolling it out of view changed both. There were no
extra callbacks at rest or after removing the frame. All eight
[ResizeObserver cases](../test-engine-resize-observer.mjs) matched Chromium.

To reproduce the additional native measurement with the pinned setup,
start with port 8000 free so the runner owns its server.

```sh
KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1 VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000 \
  RESULTS=out/observer-sites.json SUMMARY=out/observer-summary.json \
  node test/wpt-suite.mjs --list /intersection-observer/
KS_HOST=out/ks-serve node test/playwright-features.mjs crossOriginIntersection nestedIntersectionVisibility
```

## SVG, geometry and MathML

Both hosts at `7bcb5c0` passed **78/78** files for
[#60](https://github.com/mewhhaha/goose-surf/issues/60), including
all 15 original cases. Chromium 159 passed 67. The [file list](svg-canvas-rechecks.tsv)
also includes canvas. For each issue filter the first column and pass
the third as paths to the WPT command above. Each browser uses its own
reference pages.

Both embedded viewBox reference checks passed, as did the DOMMatrix,
worker and document geometry interface checks, SVG object identity,
MathML event handlers, tab order, display and attribute mapping.
[Offline sizing](../test-engine-svg.mjs) matched Chromium on geometry
and all viewport pixels in nine fixtures. The 17 [SVG text fixtures](../test-engine-svg-text.mjs)
matched character geometry within 1/16 CSS px or degrees.

On both hosts and Chromium the [feature checks](../test/playwright-features.mjs)
`svgEmbeddedDrawing`, `svgImageSize`, `svgAnimatedViewBox`, `svgInterfaces`,
`svgTransforms` and `svgDimensions` passed. This covers the reported
cases. The [perspective limitation](../ROADMAP.md#animation-checks)
on screen coordinates still applies.

## Canvas pixels and paths

Both hosts passed **739/739** non-text canvas files at `7bcb5c0`,
including all 33 from [#61](https://github.com/mewhhaha/goose-surf/issues/61).
Chromium passed 733. The [results](svg-canvas-rechecks.tsv) include
clear operations across sources, gradient and relative colors, round
joins, scaled dashes, path hits, invalid arguments, allocation limits,
ImageData formats and float16 conversion. `canvasSize` and `canvasCodec`
passed on all three.

A 320 × 128 opaque canvas combined two rectangles with multiply
and drew black text. A 2 × 2 lime edit at (8, 8) changed that pixel
from RGB (129, 71, 42) to (0, 255, 0). Within each browser, every
RGB channel matched between readback, PNG export and screenshot both
before and after the edit. The [retained rendering suite](../test/retained.mjs)
passed 618 comparisons with full redraws, including 72 canvas updates
and 48 nested frame updates.

## Canvas text

For [#62](https://github.com/mewhhaha/goose-surf/issues/62) both
hosts passed all 113 text files including 28 original cases. Chromium
passed 93. The Chromium build lacked the tentative text cluster and
offset lookup methods in a direct check. All three passed `canvasFontCache`.

A separate DOM and canvas comparison found a gap outside the pinned
selection. With 32px Arial and system fallback, the widths agreed for
`AVATAR`, a combining accent, a Han character, emoji and Thai. For
`مرحبا` the DOM measured 75px in all three browsers and Chromium
canvas also measured 75px. Both Goose canvases measured 95px.
The emoji string `A😀B` had a matching 82.6875px advance but different
ink bounds. Matching advances alone do not verify glyph placement.

### Direction and joining in canvas text

At `99ab977` the canvas shaper uses the same Arabic joining rules as
DOM layout. It keeps UTF-16 offsets in logical order for position
queries and draws glyphs in visual order. Applying kerning across
runs initially narrowed `ABC אבג 12` by 1.765625px in RTL. Disabling
kerning removed the difference. Keeping kerning within runs restored
the 171.9375px width with kerning enabled.

The [24 samples](canvas-directions.tsv) use 12 strings in both
directions. Canvas advances matched Chromium in **22/24**, up from
**6/24**. Both hosts matched the DOM in **24/24**, including the
75px Arabic example. For each string, draw black text at (2, 40)
on a fresh transparent 420 × 60 canvas with `font = "32px Arial"`,
`textAlign = "left"` and the indicated direction. Compare each
8-bit alpha sample with Chromium's at the same coordinate, then sum
the absolute differences. The error fell on 20 rows and stayed
unchanged on four. Both hosts produced identical samples.
The vowel-marked word measured 68px in Goose and 66px in Chromium
in both directions. Emoji ink also differs. These remain under
[#62](https://github.com/mewhhaha/goose-surf/issues/62).

The [feature check](../test/playwright-features.mjs)
`canvasTextDirection` compares widths against the DOM and checks
that two differently ordered strings with opposite base directions
produce the same nonempty image. It failed on the old build and
passed on both new hosts and Chromium. All 618 retained comparisons
passed.

| First attempt at `99ab977` | Native | Node | Chromium 159 |
| --- | ---: | ---: | ---: |
| [SVG, geometry, MathML and canvas](svg-canvas-rechecks.tsv) | 930/930 | 929/930 | 893/930 |
| [Canvas text alone](canvas-text-rechecks.tsv) | 112/113 | 113/113 | 93/113 |
| Font unused elsewhere, first visit | 0/1 | 0/1 | 0/1 |
| Font loaded by the preceding test | 2/2 | 2/2 | 2/2 |

The one Goose failure in each selection was
`2d.text.draw.fontface.notinpage.html`. The old native build also
failed the first visit and passed the two-file sequence. The
[font cache checks](../ROADMAP.md#canvas-text-and-the-font-cache) describe the
order dependency tracked in #46. The cold and warm runs do not
replace either first attempt.

### Ruby annotation geometry (#46)

[The three-engine diagnostic](https://github.com/mewhhaha/goose-surf/actions/runs/50533347032) separates line placement, annotation bounds and the inline-block child. Both Goose hosts measure the same child size as Chromium (42×20). For a font-size-zero `rt`, Goose reports a 20px-high annotation rectangle, Chromium reports 0px, and the child remains 20px high. The bare `rtc` also differs in horizontal placement, so the diagnostic now logs computed display and includes an explicit CSS annotation container; the bare result alone is not a comparable layout oracle. A 48px line-height case checks repeated baseline spacing, separately from first-line placement. [Both Goose hosts now report the same annotation heights as Chromium](https://github.com/mewhhaha/goose-surf/actions/runs/50537358716) for the 42px-wide plain and zero-size `rt` (9px and 0px instead of 22px and 20px), without changing child geometry or line placement. The original Lato guard and 360/387 decoration passes remained intact. All three report 48px gaps for the explicit line height. Chromium computes both bare and author-styled RTC wrappers as inline; those geometry readings remain diagnostic. The plain `rt` line and child positions are still different.

### Selection decoration invalidation (#124)

[The exact pinned replay](https://github.com/mewhhaha/goose-surf/actions/runs/50539309330) has zero differing pixels above the moved selection on all three engines. The 4,449 differing pixels on both Goose hosts are entirely in the bottom paragraph: the test paints black and the reference paints the same pixels green. Chromium paints both black, making the reftest pass. Geometry and yellow highlight coverage are identical within each engine. This is not a stale-paint failure. [CSS Pseudo §3.6.3](https://drafts.csswg.org/css-pseudo-4/#highlight-text) distinguishes an explicit highlight color from `currentColor`, which falls back to the originating colors. Keep the upstream result visible and compare an explicit-color control separately rather than recoloring `currentColor` to satisfy the fixture.

### Preserved spaces in decorations (#124)

[The edge-space replay](https://github.com/mewhhaha/goose-surf/actions/runs/50545340107) went from 360 to 365/387 on both hosts with no losses. [The next replay](https://github.com/mewhhaha/goose-surf/actions/runs/50547365250) reached 367/387: the independent raster probe shows `all` skips interior spaces, and pinned cases 005/006 now match for trailing letter-spacing and preserved whitespace. The plain horizontal edge path covers uninterrupted text; the interior path handles forward horizontal runs with nonnegative letter spacing. It does not claim reverse, vertical or mixed-run edge parity. The pinned Chromium build does not expose this property.

### Emphasis mark shape versus ruby reference (#123)

[The exact pinned replay](https://github.com/mewhhaha/goose-surf/actions/runs/50548410415) of style-002 and style-008 shows equal base-row geometry for the dot fixture and a 0.01px first-glyph width difference in double-circle on Goose. The remaining paint differences fall only in the mark rows on both Goose hosts. Chromium also differs from the references and places both mark samples one raster row higher. These are comparison results, not a basis for moving the marks to force equality. Both hosts retained 367/387.

### Live frame CPU isolation (#90)

[The same workflow](https://github.com/mewhhaha/goose-surf/actions/runs/50548410415) measured 5.002 vs 3.786 CPU ms per distinct delivered image (Goose vs Chromium). Without capture, Goose's animation-and-update loop used 3.468 CPU ms/callback, unchanged when skipping forced geometry reads; the no-animation control used 2.089. Chromium measured 1.504, 1.496 and 0.865 respectively. The next comparison splits transform interpolation and opacity while preserving frame callbacks, geometry reads and the same scene. These are diagnostics, not a claimed runtime improvement.

[The split run](https://github.com/mewhhaha/goose-surf/actions/runs/50550333936) measured median CPU ms/callback (Goose / Chromium): full 3.763 / 1.647, no animation 2.211 / 0.962, no forced geometry reads 3.623 / 1.570, translate only 3.557 / 1.591, and opacity only 3.351 / 1.459. Both single-property controls retain most of the cost, so the shared sampling and style-update path is a stronger lead than either interpolation alone. This is one runner with three trials per case, not an optimization claim.

[Two exact A/B runs](https://github.com/mewhhaha/goose-surf/actions/runs/50554227767/attempts/2) compared document-clock reuse with its parent. Five alternating samples per lane, all full captures delivered 179 distinct images out of 180 callbacks. Clock-only median CPU ms/callback went 3.1667 → 3.1101, then 3.6679 → 3.5934 (1.8%, 2.0% lower). Full capture CPU ms/image went 4.6650 → 4.3571 on the first runner and 5.4513 → 5.5041 on the second, so no repeatable capture win. Chromium still led p95 inter-image gaps on both: about 17.4/16.9 ms versus Goose 18.1/18.0 ms. Both runs retained 367/387 decoration passes.

[The follow-up paired trials](https://github.com/mewhhaha/goose-surf/actions/runs/50558018420/attempts/2) reuse the current document timestamp when calculating upcoming wake deadlines. Capture CPU medians fell from 4.4100 to 4.3772 and from 5.0616 to 4.9447 ms per delivered image (0.7% and 2.3%). Against Chromium, the new build led once and trailed once. Clock-only medians fell from 3.0545 to 2.9800 and 3.3972 to 3.3772 ms/callback, though per-trial results were mixed. Compatibility stayed at 367/387; no cross-browser capture win is established. The exact paired workflow is now opt-in via `animation_ab`, keeping the standard browser runs short.

### List command values inside table cells (#64)

[The pinned editing replay](https://github.com/mewhhaha/goose-surf/actions/runs/50564507796) raised table-cell list insertion from 86 to 110 passing assertions on both Goose hosts, matching Chromium. All 24 recovered assertions concern `queryCommandValue`: ordered and unordered lists report the legacy boolean string as well as a boolean state. The remaining two serialization mismatches are shared. Eight other editing fixtures pass on both hosts and are gated separately; the event fixture remains open. The direct cross-browser control also exposed stray tab and newline characters when stringifying a selection confined to one cell, so rendered selection is now tested separately from the selected DOM text.

[The table-selection fix](https://github.com/mewhhaha/goose-surf/actions/runs/50565474023) now serializes a range within either cell without spurious tabs or line breaks while keeping a tab between two selected cells. Both Goose hosts match Chromium across these controls, including list conversion. [A follow-up](https://github.com/mewhhaha/goose-surf/actions/runs/50567216299) confirms this remains true if the page replaces its cell's `closest` method.

### Legacy command argument compatibility (#64, #65)

[The three-engine replay](https://github.com/mewhhaha/goose-surf/actions/runs/50569057372) separates the three event assertions missed only by Goose into different behaviors. Chromium treats `fontSize("15px")`, `fontSize(" +2px")`, and `fontSize("-1px")` as legacy numeric prefixes, inserts an `img` with no source for an empty image value, and sends an input event for a rejected `formatBlock("quasit")` without modifying the DOM. Both Goose hosts reject those arguments without modifying the DOM or firing input. All three preserve the selection and reject a nonnumeric font size; valid image and block commands have matching output.

The [editing draft](https://w3c.github.io/editing/docs/execCommand/) instead requires a numeric font command argument and rejects empty image values or unsupported block names. In the pinned corpus both Goose hosts pass 2,421/2,422 font-size assertions versus Chromium's 2,356, and 961/962 image assertions versus 945. The font tests already reject some malformed prefixes that Chromium accepts. Keep these observed differences explicit rather than loosening argument validation or sending a trusted input event for a rejected no-op to gain isolated event assertions. Real block formatting failures are tracked separately in the full pinned `formatBlock` corpus.

[The six pinned block-format slices](https://github.com/mewhhaha/goose-surf/actions/runs/50570884852) pass 5,041/5,046 assertions on each Goose host; Chromium passes 4,836. All three Goose-only misses are pre-command state queries, not failed editing actions. Two fixtures over the same selected definition term and description expect contradictory indeterminate states before the future block command; the third expects an empty value for two selected paragraphs when a following paragraph is unselected, while other two-paragraph fixtures expect `p`. The two shared failures concern initial document state. Direct isolated cases now report the state, selection and resulting DOM separately; no attempt is made to key a query on the next command in the fixture.

[The isolated block probes](https://github.com/mewhhaha/goose-surf/actions/runs/50572621858) confirm both Goose hosts consistently report `p` for two selected paragraphs, whether or not an unselected paragraph follows; Chromium reports an empty value in both cases. Both engines preserve the selected text and the following paragraph. The reference corpus generally expects `p`, so no change was made for the isolated pre-command expectation.

### Text control command history (#64)

[The pinned control replay](https://github.com/mewhhaha/goose-surf/actions/runs/50572621858) passes 694/698 assertions on each Goose host for each of text, password, and textarea. In all six plain/nested controls, the remaining checks ask if undo or redo is enabled before the fixture runs the helper that creates that history. The edit, undo, redo, resulting values, selections and events pass. Chromium shares the redo query misses. The direct regression instead queries after creating history, then verifies a replacement value clears both stacks. In the password case it uses a synthetic value and only local undo/redo; clipboard behavior is unchanged.

### Forward deletion across a trailing break (#64, #65)

[The three-engine trace](https://github.com/mewhhaha/goose-surf/actions/runs/50576141919) showed both Goose hosts left a second empty paragraph and moved the caret to a new text node after forward delete across collapsed spaces. [The fix](https://github.com/mewhhaha/goose-surf/actions/runs/50577812834) now joins the empty plain paragraph in the same editing host and keeps the original text/caret, matching Chromium. The direct trace verifies both the delete and following insert, and the final pinned mixed slice improves from 1,075 to 1,076 passes on both hosts. Decoration remains 367/387; other mixed-formatting differences are still open.

[The empty-editor follow-up](https://github.com/mewhhaha/goose-surf/actions/runs/50580480238) preserves pending bold typing when deleting all contents of the host's only anonymous paragraph. It keeps a bare first line when Enter then creates a second paragraph. Both direct sequences now match Chromium exactly and the last pinned slice rose from 1,076 to 1,078 passes on both hosts. Other inline serialization differences remain; compare computed styles and text geometry before changing markup solely to match a reference tree.

[Computed formatting and text bounds](https://github.com/mewhhaha/goose-surf/actions/runs/50582112323) distinguish the remaining inline differences: Goose and Chromium insert the same bold italic glyph (16px, weight 700, width 8px) both at the adjacent italic boundary and in an empty CSS-bold span. The wrapper trees differ, but existing text retains the same styles and no caret or visual difference requiring a patch was observed. In both subscript replacements Goose retains the explicitly authored 13px font size; Chromium drops the font wrapper and falls back to 13.3333px. Keep the explicit author value rather than discarding it to match markup. These findings do not establish parity for other mixed-edit suites.

### Blended repaint benchmark baseline (#91)

[The matched native/Chromium run](https://github.com/mewhhaha/goose-surf/actions/runs/50583914028) used three rotated trials per engine, with 12 timed seek-and-PNG frames per trial. Median capture times (Goose / Chromium) were 6.26 / 66.73 ms for effects, 4.03 / 50.17 for backdrop, 4.42 / 50.30 for masks and 3.94 / 50.07 for changing children. Goose already leads on this capture fixture, with lower p90 and sampled PSS on all four scenes; it produces larger PNG payloads. The effects case spends 5.49 ms in the screenshot call versus 0.71 ms seeking; the screenshot time includes painting, encoding and transfer, so a separate engine-level replay is needed to attribute it further. This is not a live screencast comparison or a claimed patch speedup.

[The engine-level replay](https://github.com/mewhhaha/goose-surf/actions/runs/50585578942) preserves all original retained frame checks and 19 additional captures with effect removal, reversal and restoration. Partial rendering occurred on 13/19 frames. Median engine paint time was 7.9 ms retained vs 18.7 ms forced full redraw; median PNG encode was 0.3 vs 0.5 ms. The two unchanged frames cost 0.1 ms to paint; changes to the effect and several large seeks fell back to full redraw. This profiling fixture is not the 1,280 × 800 benchmark. Paint dominates this fixture. The next trace reports clipped damage area and live raster/PNG payload bytes; these are not allocator capacity or PSS.

[The damage-area trace](https://github.com/mewhhaha/goose-surf/actions/runs/50587353830) verifies the 618 original retained-frame checks and all 19 new captures. In that run, retained/full median paint was 4.6/10.6 ms and retained/full PNG encode 0.2/0.3 ms. Several partial frames touch only 8–13% of the viewport, but the animated canvas-write frame touches 29.4% and costs 8.9 ms to paint. The projected-layer payload peaked at 436,447 live bytes, with up to 58,270 live compressed PNG bytes; allocator capacity and process PSS are not included. Next isolate backdrop filtering from mixing against the same geometry before changing any invalidation rules.

[The isolated scene controls](https://github.com/mewhhaha/goose-surf/actions/runs/50588966449) compare frames 1–9 before changes to the effect definition. Retained median paint is 2.7 ms combined, 2.6 ms backdrop only, and 0.9 ms for either blend only or neither. Changing canvas pixels costs 10.1–11.0 ms in all four variants at the same 29.4% damage bounds. Filtering explains the steady-frame difference, but not most of the canvas-write spike. The short-term experiment avoids unnecessary alpha work on the known opaque first filter; longer term, measure canvas-layer rerasterization separately before considering bounded reuse. No existing fallback is removed.

[The opaque-backdrop experiment](https://github.com/mewhhaha/goose-surf/actions/runs/50591645387/attempts/2) preserved the same 19 pixels-exact frames in each paired round. Median summed engine paint was 132.3→131.5 ms, then 140.9→140.6 ms. On the full matched effects fixture, median trial CPU went 163.2→159.2 ms, then 185.2→186.0 ms; median capture went 7.63→7.25 ms, then 8.35→8.39 ms. The result is not a repeatable improvement, so the specialized blur path was removed. The paired harness is now opt-in. The next controlled comparison isolates the frame-5 canvas write with the effect off, holding the animation sample fixed and comparing each lane against its own full redraw.

[The canvas-write controls](https://github.com/mewhhaha/goose-surf/actions/runs/50595172278) hold the animation at the same time and disable the backdrop effect. No write produces zero repaint damage. Changing either one pixel or a 36×49 source rectangle invalidates 73,320 device pixels and takes 10.3/10.2 ms to paint. Removing the transform disables the retained path in this fixture and incurs a full repaint, so it is not a clean measure of projection alone. The narrow candidate only localizes damage for a simple transformed canvas with one known write since the prior capture. Otherwise it keeps the original bounds.

[The fitted-row candidate](https://github.com/mewhhaha/goose-surf/actions/runs/50598667962) passes the original pixel suite and the small-write and two-write gates. In the 1.25× effect-off fixture, one pixel repaints 4,680 rather than 73,320 device pixels; the 36×49 edit repaints 23,088. Two writes retain 73,320-pixel bounds and the no-write case stays at zero. These are exact damage counts. The paired comparison below measures their effect on engine paint time. The separate eligibility trace used to diagnose CSS versus backing-store size has been removed.

[Paired trial](https://github.com/mewhhaha/goose-surf/actions/runs/50600520004/attempts/1) and [repeat](https://github.com/mewhhaha/goose-surf/actions/runs/50600520004/attempts/2) compared `8fcbf88` to the exact pre-canvas engine `9535fae`: five alternating pairs per edit per attempt, same paused animation time and 1.25× device scale, backdrop effects off. All decoded frames on both versions matched forced full redraw.

| Source edit | Damage bounds (device pixels), before → after | Update-frame paint median, trial 1 | Update-frame paint median, trial 2 |
| --- | ---: | ---: | ---: |
| 1 pixel | 73,320 → 4,680 | 13.1 → 7.0 ms | 12.5 → 6.6 ms |
| 36 × 49 rectangle | 73,320 → 23,088 | 13.1 → 8.7 ms | 12.4 → 8.3 ms |
| Two writes before capture | 73,320 → 73,320 | 13.1 → 13.2 ms | 12.6 → 12.8 ms |

Both single-write cases won all ten pairs. The separate effects seek-and-PNG scene was 9.72 → 9.62 ms then 8.92 → 9.00 ms; no repeatable end-to-end benefit, PSS benefit, or new Chromium claim. The slower live-capture cases remain open. Rerun the expensive paired comparison with the `repaint_ab` workflow input; normal pull request runs retain the forced-redraw pixel gates. Next, check conservative fallback during simultaneous transform change, backing-store replacement, and CSS letterboxing before attempting projected-layer reuse.

[Stage profiling](https://github.com/mewhhaha/goose-surf/actions/runs/50607069779) attributes the one-pixel frame's 8.0 ms engine paint to 6.9 ms scratch rasterization, 0.6 ms retained-layer rebuild and 0.1 ms direct projection, with the remaining 0.4 ms elsewhere. The 36 × 49 write spent 6.8 of 9.8 ms in scratch rasterization; the two-write fallback spent 6.8 of 14.4 ms there. All three redrew 73,555 scratch pixels although projected bounds ranged from 4,350 to 56,840. The unchanged capture did no scratch work. This is one profiled run, and the counts cover the top-level transformed canvas rather than the whole scene. The next A/B experiment hoists shared bilinear coordinates for scaled image draws while preserving sampling and alpha arithmetic. Do not retain it without exact old-and-new replay pixels and a repeatable improvement.

[First exact-predecessor sampler A/B](https://github.com/mewhhaha/goose-surf/actions/runs/50609004441) compared `c08017d` against `a2075eb`. In five alternating pairs on this runner, median frame-5 scratch paint fell 4.6 → 2.8 ms for one pixel, 4.5 → 2.8 ms for the 36 × 49 write, and 4.6 → 2.8 ms for two writes. Total engine paint fell 5.5 → 3.7, 6.8 → 5.0 and 10.4 → 8.6 ms respectively. Damage bounds were unchanged and every paired decoded frame matched. The broader effects scene shifted 7.66 → 7.37 ms median seek-and-PNG, 13.39 → 13.25 ms p90 and 40,081 → 40,031 KiB median PSS. This is one runner, not an end-to-end conclusion. A repeat adds exact-parent pixel checks for fractional asymmetric image scaling, transparent edges, nearest-neighbor and mixed-scale controls.

[The two-panel blur experiment](backdrop-rows.md) reduced direct effects paint in 19 of 20 pairs. Native effects capture and mask p90 varied across the two runners. The extra retained memory and mixed results led us to keep only the exact pixel checks.

### Weak-key collection control (#93)

[The hosted weak-collection guard](https://github.com/mewhhaha/goose-surf/actions/runs/50607069779) settled at 6,258,515 live heap bytes after warmup and remained at that level for all subsequent measured batches. This confirms the weak-key regression control; it does not establish a bound for frame and page lifetimes. Those remain under the separate normal-versus-forced `frame_retention` workflow.

[The repeat on a new runner](https://github.com/mewhhaha/goose-surf/actions/runs/50610882069) matched all 27 additional scaled-image redraws, including transparent edges, fractional and asymmetric enlargement, nearest and mixed-scale controls. Scratch medians fell 5.0 → 3.1 ms for one pixel, 5.0 → 3.0 ms for the 36 × 49 write and 5.0 → 3.1 ms for two writes. Total update-frame paint was 5.9 → 4.0, 7.4 → 5.4 and 11.4 → 9.4 ms respectively. The effects seek-and-PNG scene was 8.27 → 8.07 ms at the median, 14.03 → 13.39 ms p90, and median PSS was 40,003 → 39,684 KiB. In both attempts the scratch improvement was substantial; the whole-scene median improvement was smaller (2.4–3.8%). Neither is evidence of a new live-capture win. The shared sampler is retained. The complete paired build is opt-in via `repaint_ab` and the normal run keeps the scaled-image and retained pixel checks.

[The matched 42,000-removal runs](https://github.com/mewhhaha/goose-surf/actions/runs/50614808913) validated all distinct documents in normal and forced-collection modes at `4a7014b3`. Both sampled the same milestones. The warm window is 6,000–9,000 removals, middle 21,000–24,000, and late 39,000–42,000. PSS is whole-tree unless specified.

| Collection | Warm / middle / late / peak PSS (KiB) | Late growth per 1,000 removals (KiB) | Before open / after close PSS (KiB) | Live heap after 42,000 (bytes) |
| --- | ---: | ---: | ---: | ---: |
| Normal | 42,307 / 43,851 / 45,651 / 45,799 | 100.00 | 16,952 / 20,930 | 8,424,288 |
| Forced at sample points | 42,367 / 44,151 / 46,163 / 46,363 | 111.78 | 17,097 / 21,264 | 8,089,849 |

Forced collection left one live realm at the last snapshot instead of two and removed 334,439 live heap bytes, but it did not reduce proportional resident growth on this runner. The live heap grew only 8,065 normal / 9,670 forced bytes from 24,000 to 42,000 removals; the host contributed about 3–4 KiB per 1,000 removals over the late window. Most memory was reclaimed when the tab closed, with about 4 MiB above the pre-open browser PSS in either mode. This neither locates the remaining memory nor establishes a bound, and it does not justify adding more collections. Next distinguish engine anonymous/file mappings and allocator high-water memory from live heap counts, then rerun the other long-lived workloads. The extended measurement is opt-in again via `frame_retention`.
