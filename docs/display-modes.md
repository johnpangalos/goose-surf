# Display, overflow and document modes (#55)

| Acceptance check | Repeatable evidence |
| --- | --- |
| Accepted syntax, initial values, inheritance, computed values and box effects | `displayModes` checks a block, inline and button in each mode. It records CSS.supports, CSSOM spelling, computed style and dimensions before and after each write. Rejected values preserve the previous state. The parent supplies cursor, caret and accent colors and hidden overflow. The button retains its UA cursor, and overflow starts visible on all three. The inline becomes 64 × 26 under inline flow-root, and none removes all three boxes. |
| Clipping and clamping after resize in each mode | At widths 120, 80 and 160, compare live and freshly parsed geometry, hit targets and RGB samples. A six-pixel clip extension admits an inside point and excludes the next one. Hidden overflow scrolls to its limit. The two-line legacy clamp keeps the following box at y = 80. At width 80 the third line increases scroll height to 60 without intercepting hits or painting over the next box. `test/line-clamp.mjs` also checks text. |
| Viewport, scroll areas, visibility and tentative support | A 600 × 360 document scrolls to (280, 120). Growing the viewport from 320 × 240 to 420 × 280 clamps it to (180, 80). Compare a fresh page at that size. A fixed target must be hittable on the first read, including when transparent. Visibility checks separately exercise hidden, transparent and undisplayed content. The table below distinguishes syntax support from rendering. |

| Fixture | compatMode | Scroller | 50% height at 240 → 280 | Inline strut |
| --- | --- | --- | --- | --- |
| HTML doctype | CSS1Compat | html | 12 → 12 | 32 |
| XHTML 1.0 Transitional with system identifier | CSS1Compat | html | 12 → 12 | 9 |
| No doctype | BackCompat | body | 120 → 140 | 9 |

## Independent differences

Before the change, a 20-pixel child with outer block margins of 7 and 9 pixels left a 36-pixel flow root for every accepted trim value. The expected heights are 36, 29, 27 and 20 for none, block-start, block-end and block. A second child keeps the collapsed nine-pixel gap. The test checks both the used height and the scroll extent. Coverage concerns block flow, without inferring flex or grid trimming.

A descendant positioned against the viewport inflated the non-scrolling body's scroll area in standards and limited quirks, and the html element's in quirks. A fixed target also retained its previous scroll offset until another style change. Both results now agree with the fresh page.

The [separate quirks probe](https://github.com/mewhhaha/goose-surf/actions/runs/50642374674) found that an opacity edit dropped `color: 123456` from inline style. A new document for each mode checks the declared width, the color before and after visibility edits, and CSSOM writes for color, background-color and the four border sides. Outline color and `CSS.supports` keep their strict behavior.

## Declaration support in the pinned builds

| Declaration | Goose | Chromium 159 |
| --- | --- | --- |
| Tentative `display: grid-lanes` and `display: inline grid-lanes` | Parses and computes | Rejected |
| Tentative `scroll-marker-group: before tabs` and `after links` | Parses and computes | Parses and computes |
| `line-clamp: 2`, `max-lines: 2`, `continue: discard` and `outline-offset: inset` | Parses and computes | Rejected |
| `block-ellipsis: auto` | Rejected, computed default no-ellipsis | Rejected, property unavailable |
| Gradient cursor images | Rejected | Rejected |

The pinned `block-ellipsis-valid.html` uses `no-ellipsis`, `ellipsis` and a string. Goose accepts those three. The grid and marker entries cover declarations only. The common rendering test uses `-webkit-line-clamp`. These checks make no claim about grid-lanes placement, generated markers or arbitrary ellipsis strings.

## Reproduction and results

Use the [pinned WPT setup](../ROADMAP.md#animation-checks). Run the same selection on the Node host, native host and Chromium, writing separate result and summary files.

```sh
python3 tools/issue-wpt.py docs/issue-wpt-6b154a0.tsv --issue 55 --tests out/display.json
export TESTS="$PWD/out/display.json" ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
for host in node native chromium; do
  export KS_HOST= WPT_LOOPBACK_SITES=0
  flags=()
  if [ "$host" = native ]; then export KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1; fi
  if [ "$host" = chromium ]; then flags+=(--chromium); fi
  status=0
  RESULTS="out/$host.json" SUMMARY="out/$host-summary.json" node test/wpt-suite.mjs --list "${flags[@]}" || status=$?
  test "$status" -le 1 || exit "$status"
  node test/playwright-features.mjs "${flags[@]}" displayModes displayReferences || exit
done
```

[Baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50641205199) and [replay](https://github.com/mewhhaha/goose-surf/actions/runs/50642712129) use WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817` and Chromium `159.0.8154.6`. The [original direct comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50641450179) recorded the box, hit and scroll differences independently of WPT.

| Host | Passing URLs | Failing URLs | Standalone reference timeouts | Passing assertions | Failing assertions |
| --- | ---: | ---: | ---: | ---: | ---: |
| Goose Node | 41 | 2 | 2 | 3,587 | 18 |
| Goose native | 41 | 2 | 2 | 3,587 | 18 |
| Chromium | 23 | 20 | 2 | 3,407 | 198 |

The same 15 outline assertions expecting invert and three gradient cursor assertions fail in all three browsers. The five quirks reftests compare images and have no script assertion counts. Both standalone reference documents lack a completion callback. `displayReferences` separately verifies each has 10,000 green and zero red pixels. Regular CI runs the 43 executable URLs and both direct checks, compares failing subtest names and statuses, and requires at least 3,587 passing assertions on each Goose host. The reported full 45-URL runs retain the two timeouts.
