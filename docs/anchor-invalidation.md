# Anchor invalidation · issue #43

The [12 original cases](issue-wpt-6b154a0.tsv) are part of the
[191-case positioning selection](position-area.tsv). Each browser renders its
own references. The extra live edits in [playwright-features.mjs](../test/playwright-features.mjs)
use independent numerical expectations and freshly parsed markup.

| Acceptance check | Evidence |
| --- | --- |
| Candidate selection in each tree scope and computed fallback | `anchorSlottedScope` applies one rule to a shadow child and a slotted child. Removing the last candidate changes the shadow child's left and width from 85 to 60 px. Removing both gives 37 and 11 px. The slotted child uses 37 and 11 throughout the rule's lifetime. `anchorMutationGeometry` checks the computed inset after display, name and tree edits. |
| Reevaluate affected descendants after adding or removing rules, changing shadow content and sampling animations | `anchorInvalidation` edits a shadow stylesheet and shadow children. `anchorRuleOrder` alternates the ordering axis with two fitting placements, then deletes the rule. `anchorRulePriority` samples a moving inset while a fallback changes width. |
| Recover the three Kitesurf expected passes and compare incremental results with full layout on the same fixtures | `anchorWptInvalidation` reads the three pinned WPT documents without harness scripts and compares every state below with a new page. The WPT suite runs each original file intact as a separate check. |

| WPT under `/css/css-anchor-position/` | Live states and fresh-page expectations in pixels |
| --- | --- |
| `anchor-animation-iacvt.html` | Missing target gives 0 at all samples despite the underlying 42. Adding the target gives 60, 70 and 80. Removal restores 0. Both offset and computed top are checked. |
| `anchor-name-shadow-lower-tree.html` | A lower-tree name is invisible. An outer candidate changes left from 37 to 78. Removal restores 37, including computed left. |
| `at-position-try-invalidation-shadow-dom.html` | Host and slotted child both move from 999999 to 100 on insertion, then back to 999999 on deletion. |

## Reproduce

Build with `bash build.sh --browser`. Use the [manifest](../test/scorecard-manifest.json)
checkouts in `WPT_SRC` and `KITESURF_SRC`, the installed Playwright 1.65.1
dependency in `examples` and Chrome for Testing 159.0.8154.6 in `CHROMIUM`.

```bash
mkdir -p out/anchors
export KITESURF_TEST_DEPS=$PWD/examples VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000
export TESTS=$PWD/out/anchors/tests.json
python3 tools/layout-acceptance.py --anchors --tests "$TESTS"
for host in node native chromium; do
  flags=()
  export KS_HOST= WPT_LOOPBACK_SITES=0
  if [ "$host" = native ]; then export KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1; fi
  if [ "$host" = chromium ]; then flags=(--chromium); fi
  node test/playwright-features.mjs "${flags[@]}" anchorInvoker anchorFallback anchorConstraints \
    anchorMutationGeometry anchorInvalidation anchorWptInvalidation anchorSlottedScope \
    anchorRuleOrder anchorRulePriority || exit 1
  code=0
  RESULTS="$PWD/out/anchors/$host.json" SUMMARY="$PWD/out/anchors/$host-summary.json" \
    node test/wpt-suite.mjs --list "${flags[@]}" || code=$?
  test "$code" -le 1 || exit "$code"
done
python3 tools/layout-acceptance.py --anchors --results out/anchors
```

Pass `--before path/to/baseline` to the last command to reject any lost
pass by path on either Goose host or Chromium. The runner validates
manifest and coverage for all three reports and fails on an original miss.

## Hosted evidence

The [baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50622352141)
used commit `835a0e8799863983bee72af7a13ffaf14f8c2622`. Only the branch
workflow differed from integration commit `e488a61b3176e988fda2adb475c02c8629804e4b`.
Both Goose hosts passed 180/191 and Chromium passed 183/191. The 12
original cases, including the three expected passes, already passed.
The [first probe run](https://github.com/mewhhaha/goose-surf/actions/runs/50622558651)
showed that both browsers reject a shadow anchor for a slotted child.
The paired shadow child now checks the positive case alongside it.

The [column run](https://github.com/mewhhaha/goose-surf/actions/runs/50623100731)
passed 185 files on each host. The [scrolling run](https://github.com/mewhhaha/goose-surf/actions/runs/50623328922)
reached 187 files, but the direct Chromium check recorded a last successful
fallback between automation calls. The rule-order check now groups its
edits within a single task. The [priority run](https://github.com/mewhhaha/goose-surf/actions/runs/50623514030)
also passed 187. Three more subtests of `position-try-cascade.html`
passed, with the transition assertion still failing.

The [final comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50624267214)
ran at `d85a5b76ee5016db80245e21ef1728599b26f177`. Its source, probes
and checker are identical to `8d35d3bf0bcce82b9bdf3f6a699950c78ce91489`
in the review branch. The diagnostic workflow is separate. All three
reports passed manifest and path coverage validation with zero retries.

| Selection | Node | Native | Chromium 159 |
| --- | ---: | ---: | ---: |
| Kitesurf expected passes for #43 | 3/3 | 3/3 | 3/3 |
| All original files | 12/12 | 12/12 | 12/12 |
| Full positioning selection | 190/191 | 190/191 | 183/191 |
| Direct checks | 9/9 | 9/9 | 9/9 |
| [Animation and anchor controls](anchor-rechecks.tsv) | 198/200 | 198/200 | Not run |

The two Goose hosts gained the same ten files with no losses. There
were no shared failures in the 191-file comparison. The following paths
are relative to `/css/css-anchor-position/`.

| Behavior | Gained files |
| --- | --- |
| Honor a specified inset in a full span | `position-area-alignment-inset-001.html` |
| Size areas against the scrollable containing block | `position-area-scrolling-001.tentative.html`, `position-area-scrolling-003.tentative.html` |
| Resolve the continuous anchor size before fragment projection | `position-try-fallbacks-multicol-001.html`, `position-try-fallbacks-multicol-002.html` |
| Rank the base and alternatives in the containing block's writing mode | `position-try-order-include-base.html`, `position-try-order-logical.html` |
| Preserve higher cascade origins and notify the transition sampler of changed insets | `position-try-cascade.html`, `position-try-transition-basic.html`, `position-try-transition-flip.html` |

## Shadow-tree scope

Keep the existing ancestor-tree lookup for named anchors. The pinned
[CSS Anchor Positioning draft](https://github.com/w3c/csswg-drafts/blob/fbcb8f4a4c3f7dbd37fece6253854d61ec59d34a/css-anchor-position-1/Overview.bs#L418-L436)
uses loose matching. The [CSS Shadow draft](https://github.com/w3c/csswg-drafts/blob/fbcb8f4a4c3f7dbd37fece6253854d61ec59d34a/css-shadow-1/Overview.bs#L851-L863)
allows the same tree or an ancestor tree. A document query cannot see
a lower shadow tree. The original lower-tree case passes in all three.

Two wider upstream files disagree about the reverse lookup.
[Higher tree](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-anchor-position/anchor-name-shadow-higher-tree.html)
expects a shadow child to use the host's anchor. The second subtest in
[in shadow](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-anchor-position/anchor-name-in-shadow.html)
expects the child to use 37 px instead. Both Goose hosts pass the former
and fail the latter. Chromium does the reverse. Both files remain in
the denominator and neither result counts as a gain.

## Merge review

The CSSWG drafts' loose matching rule permits an ancestor-tree match; it does not permit a document lookup to see a name declared solely in a lower shadow tree. Keep the two contradictory WPT expectations separate. The main-baseline CI run must retain the original 12 cases and the direct invalidation controls before the issue is closed.
