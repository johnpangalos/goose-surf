# CSSOM and Typed OM (#52)

The [baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50638000093)
used `20a091f6bdb3ba2a6a9358ae3457ce2e7cde0ada` with the engine from
`0cb67b3`. The [direct comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50638174416)
at `044fa0d5304c2fa382b880e8630d08efdaca76ce` measured inline and rule
declarations separately. Chromium is the pinned 159.0.8154.6 shell.

## Conversion and declaration checks

* `CSSKeywordValue.value` and `CSSUnitValue.value` shared an internal
  scalar. Borrowing their getters and setters across the two interfaces
  read and overwrote unrelated values. The `unit` getter also returned
  `undefined` for a keyword. All five accesses must throw `TypeError`,
  preserve `auto` and `7px`, and still accept writes on valid receivers.
* With `color: currentcolor`, the typed inline map kept the keyword, but
  the computed map for a rule returned the parent's RGB value. The engine
  now retains the [computed keyword](https://drafts.csswg.org/css-color-4/#resolving-other-colors)
  alongside the inherited color. A stronger declaration overrides the
  keyword. Removing it restores the keyword, with `getComputedStyle` still
  returning `rgb(12, 34, 56)`. Chromium resolves the typed color to RGB.
* [cssomValues](../test/cssom-acceptance.mjs) checks default, initial,
  valid and invalid positions on both maps. The initial values are
  `0% 0%` for backgrounds and `50% 50%` for objects. The specified offset
  `right 4px top 3px` computes to `calc(100% - 4px) 3px`. The reference
  normalizes object positions earlier and exposes `CSSPositionValue`,
  which the pinned [historical test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-typed-om/historical.html)
  requires to be absent.
* Invalid writes preserve the previous declaration. A width in inches
  stays in inches on the source map and computes to px. The worker test
  checks numeric exposure separately. The interleaved physical and logical
  margins must retain their order. After switching direction, the left
  margin changes from 2px to 1px and the right margin is 4px.
* The pinned sheet test checks permitted reads, insertion and deletion on
  same-origin and data sheets. It requires `SecurityError` for cross-origin
  sheets, redirects in either direction, a load error and the copy before
  and after a media change. No loading or access policy changed.

## Resolution units in Window and Worker

The [numeric baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50767612626)
on `8a0cc23` passed all 287 checks across 13 numeric WPT files on both
Goose hosts. The [pinned unit list](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-typed-om/resources/testhelper.js#L178-L186)
omits `x`. Both hosts rejected `new CSSUnitValue(2, 'x')` in both realms.
Chromium converted it to 192dpi in each. [CSS Values](https://drafts.csswg.org/css-values-4/#resolution)
defines `x` as an alias of `dppx`. [Typed OM](https://drafts.css-houdini.org/css-typed-om-1/#numeric-factory)
requires a factory for supported units of an existing numeric type.

The `cssomValues` test uses constructors for the same conversions in Window
and a local dedicated worker. It checks both directions, the canonical
sum in dppx, requested units in order, unit cancellation and invalid
conversions. It checks the factory separately. Chromium 159 lacks the
worker `CSS` namespace, so the pinned worker file passes 1/19 there.
Goose must still pass 19/19. The [numeric parser](https://drafts.css-houdini.org/css-typed-om-1/#cssnumericvalue)
and inherited [style parsers](https://drafts.css-houdini.org/css-typed-om-1/#cssstylevalue)
are Window-only.

## Background position round trips

The [isolated baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50728663024)
on `25e98c4` used the same pin and shell as above. Setting
`background-position-x` to `right 10px` and `background-position-y` to
`25%` through either style map produced `right 10px 25%`. Both engines
reject that three-term value on reparse. Chromium computes the original
axes correctly. Goose reused the invalid text in the cascade and reported
`right` and `10px` as the two computed axes.

The shared serializer for `background-position` and `background` now
supplies the opposite side when needed, giving `right 10px top 25%`.
Only top-level terms count toward an edge offset. A space inside a
`calc()` stays inside one term. The computed value for this example is
`calc(100% - 10px) 25%`. A bare `top` contributes `0%`, while an explicit
`top 0px` keeps its length. The [regression](../test/cssom-acceptance.mjs)
checks both axes, the source map, computed style and typed map, copying the
declaration block, and a second write through `CSSStyleValue.parse`.
Chromium 159's invalid short form is recorded separately from its valid
full background and computed values.

In the [candidate run](https://github.com/mewhhaha/goose-surf/actions/runs/50729241937)
at `673dc0d`, differences from Chromium in the computed axes and typed
positions fell from ten to zero across 20 equal-length axis pairs, and
from two to zero across 20 shorthand inputs. The same 14 ordinary and
escaped identifiers matched on both maps in all three browsers. All 72
pinned file results were unchanged. That run left unequal axis lengths open.

### Independent axis lists

The [baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50732249858)
at `478724a` used the engine from `a50b6bc`. On both hosts the X list
`8px, 36px` and Y list `5px, 21px, 37px` survived a declaration block
round trip. Yet the computed shorthand read `0% 0%` and all six images
landed at the origin.

* [CSSOM serialization](https://drafts.csswg.org/cssom/#serialize-a-css-value)
  requires an exact representation of the longhands. This applies to
  the longhands returned by [getComputedStyle](https://drafts.csswg.org/cssom/#dom-window-getcomputedstyle)
  too. For these unequal non-initial lists the shorthand is empty in
  both views. The typed maps return the separate axes and no shorthand.
* [CSS Values 4, Appendix A](https://drafts.csswg.org/css-values-4/#linked-properties)
  preserves both computed lists. For [background layers](https://drafts.csswg.org/css-backgrounds-3/#layering)
  the image count determines how many entries to use, including `none`.
  Each axis cycles independently. The six top-left corners in pixels are
  `(8,5) (36,21) (8,37) (36,5) (8,21) (36,37)`.
* Chromium 159 paints those six positions. It reports the computed
  shorthand `8px 5px, 36px 21px, 8px 37px` and the declared shorthand
  `8px 5px, 36px 21px, 37px`. Copying its declaration text turns the
  final Y offset into an X offset and sets the final Y to `center`.

The [comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50733424849)
at `7a9d2bb` removed all 16 origin collapses per host. Of the 22 inline
and rule comparisons, the two remaining paint differences both use
`right 8px, 36px` with `bottom 5px`. The [axis grammar](https://drafts.csswg.org/css-backgrounds-4/#background-position-longhands)
measures the second offset from the left. On a 96px box with 8px images
Goose paints it at X = 36. Chromium uses X = 52, measuring from the right.
The [regression](../test/cssom-acceptance.mjs) checks the two outcomes
explicitly along with defaults, invalid entries, priority, inheritance,
edge offsets, and changes in image count. All 72 pinned results were
unchanged on each runner.

## File-level acceptance

[The 72-file run](https://github.com/mewhhaha/goose-surf/actions/runs/50638736722)
at `d93c6e1f157cac2f1ab93b5c903e4806fa787a40` retained all 62 additional
[controls](css-style-maps.tsv) on both Goose hosts (68/72 in total).
Chromium passed 57/72. Each original result below matched the baseline.
There were no retries or lost contexts.

| Original file | Node and native each | Chromium |
| --- | --- | --- |
| `non-ascii-codepoints.html` | Error after 15 passes | Error after 15 passes |
| `to.tentative.any.worker.html` | 19/19 | 1/19 |
| `background-position.html` | Error after 5 passes | Error after 5 failures |
| `color.html` | 37/37 | 36/37 |
| `object-position.html` | Error after 5 passes | Error after 5 passes |
| `position-visibility.html` | 39/39 | 36/39 |
| `cssstyledeclaration-csstext.html` | 11/11 | 10/11 |
| `idlharness.html` | 497/497 | 442/497 |
| `serialize-values.html` | 696/697 | 686/697 |
| `stylesheet-same-origin.sub.html` | 7/7 | 7/7 |

Only `color.html` passes among the four expected files. Both position
pages call a [helper](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-typed-om/the-stylepropertymap/properties/resources/testsuite.js#L477-L485)
that throws when it cannot find examples for `<position>`. The
[identifier page](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-syntax/non-ascii-codepoints.html#L73-L74)
indexes the U+203F array with U+218F because the next range lacks a
separating comma. It then reads element zero of `undefined`.
The independent identifier check samples 58 characters, including U+D800
which becomes U+FFFD. Chromium also accepts the other 22 gap samples.
The remaining serialization assertion expects `outline-color: invert`.
Both engines reject that declaration. The pinned files are unchanged.
Closing the file-count requirement needs corrected upstream fixtures and
a new comparison against an agreed pin.

## Reproduce

[Both CI modes](../.github/workflows/browser-regressions.yml) run the ten
files and `cssomValues`. With the [pinned checkouts](../test/scorecard-manifest.json)
in `WPT_SRC` and `KITESURF_SRC`, installed runner dependencies, Playwright
in `examples` and the pinned shell in `CHROMIUM`, run the focused selection.

```bash
set -e
KS_SPLIT_BROWSER=1 bash build.sh --browser
export KITESURF_TEST_DEPS=$PWD/examples VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000
export TESTS=$PWD/out/cssom.json
python3 tools/issue-wpt.py docs/issue-wpt-6b154a0.tsv --issue 52 --tests "$TESTS"
for host in node native chromium; do
  flags=()
  export KS_HOST= WPT_LOOPBACK_SITES=0
  if [ "$host" = native ]; then export KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1; fi
  if [ "$host" = chromium ]; then flags=(--chromium); fi
  node test/playwright-features.mjs "${flags[@]}" cssomValues
  code=0
  RESULTS="$PWD/out/cssom-$host.json" SUMMARY="$PWD/out/cssom-$host-summary.json" \
    node test/wpt-suite.mjs --list "${flags[@]}" || code=$?
  test "$code" -le 1
done
```

The suite returns 1 for conformance misses. Compare the individual JSON
results and coverage with the table above. CI gates the six full passes
and preserves the assertion counts and diagnostics for the other four.
