# First-line styling, bidi and quirks ([#45](https://github.com/mewhhaha/goose-surf/issues/45))

## Acceptance

| Check | Independent evidence |
| --- | --- |
| Style follows the first line after a resize and a text replacement | [First-line captures](../test/first-line.mjs) resize one paragraph from 4ch to 6ch, change the words, then shrink to 3ch. Each capture must equal a fresh ordinary span around the known prefix. `firstLineAfterReflow` separately checks glyph transforms and a break that depends on the transformed width. |
| Separate resolved properties from placement | [Ahem probes](../test/first-line-edits.mjs) query `::first-line` display with float and flex specified, then check actual line heights, nested RTL/LTR isolate positions, visible colors and overline, absolute inherited tab stops and quirks line height. MissingFamily falls back to pinned Ahem. `pinnedLatoFirstLine` measures the two Lato lines separately. |
| Recover both upstream files, recheck vertical flow and compare captures without losing wrapping passes | [24 original files](first-line-rechecks.tsv), including 15 parsing files. Each Goose host passes all 11 assertions in `bidi-line-break-001.html`, all 23 in `line-height-calculation.html` and the pixel reference in `line-height-preserved-segment-break.html`. `verticalFlow` and the CSS Writing Modes selection check the other axis. The [path comparison](../tools/first-line-acceptance.py) rejects any Goose pass lost from the same hosted baseline. |

## Layout change

[CSS Text phase I](https://drafts.csswg.org/css-text-3/#white-space-phase-1)
ignores characters with the Unicode Bidi_Control property for whitespace
processing. A word consisting only of such characters used to clear the
pending collapsed-space state. Keep the actual controls and DOM offsets
for reordering, but let adjacent spaces collapse across them. The
preformatted and visible-letter controls must still occupy their full width.
No glyph renderer, font loading or fallback settings change.

## Comparison

The [integration baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50625117542)
uses source `59f74062` with a diagnostic workflow. The
[pre-change probes](https://github.com/mewhhaha/goose-surf/actions/runs/50625562096)
at `73ac9113` use the same engine as baseline `5cfbbe20`. These jobs use pinned WPT
`ed5a113c628a2fe255aad1861b2b6e6c230b1817`, Kitesurf
`7c050cb21480ae52cc9a811806bcdf9bc76f69be` and Chromium 159.0.8154.6.
The [patched run](https://github.com/mewhhaha/goose-surf/actions/runs/50625872165)
at `60d0af50` completed all WPT checks but failed the additional Japanese
alignment probe. Chromium reported a 12.0625px advance in a monospace
Japanese example where Goose reported 20px.
The [font comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50626618101)
at `18180ef5` repeats the standard checks before adding fonts. All source builds use
Ubuntu 24.04 and Node 24. Standard WPT runs use five workers, a 31-second
timeout and no retries. The text and writing-mode selections overlap in
one file.

| Selection | Goose before, each host | Goose after, each host | Chromium 159 |
| --- | ---: | ---: | ---: |
| Original | 24/24 | 24/24 | 9/24 |
| Kitesurf-expected original | 2/2 | 2/2 | 1/2 |
| Text | 833/859 | 834/859 | 451/859 |
| Writing modes | 1,048/1,259 | 1,048/1,259 | 1,146/1,259 |
| `white-space-collapse-002.html` assertions | 4/20 | 20/20 | 4/20 |

The only WPT status change on either host was the new pass. Five isolated
20px Ahem probes now measure 60px instead of 80px for two letters and a
single collapsed space. Chromium still measures 80px. The nested isolate
moves from y=20 to 0 and back to 20 on resize. The inherited tab stop
stays at 50px. A preserved segment break in quirks mode gives an 80px
line in the reduced case. The full upstream quirks reference still
differs in Chromium.

Each Goose host matches all 12 default-font and 38 controlled references
in its own browser. Across browsers, 0/12 default-font and 33/38 Ahem
pairs match exactly. All four width and text edits and the new decorated
and nested-direction captures match with Ahem. The same five relative
border captures differ at 8, 13, 18, 23 and 28px before and after the fix.
The [whitespace check](../test/white-space-layout.mjs) also matched all
48 RTL cells and scroll states, plus eight live trimming states.
[Word boundaries](../test/word-boundaries.mjs) matched at zero width,
after resizing and with wrapping disabled. Khmer intrinsic widths still
differ on the default runner, at 216px in Goose and 162px in Chromium.

## Wider selection

The historical [wrapping](text-layout.tsv) and [alignment](text-alignment.tsv)
tables track 23 additional misses. Keep these visible separately from the
original 24. The following distinctions apply to this runner.

* The bidi whitespace case is the one new pass. Khmer word breaking and `overflow-wrap-normal-keep-all-001` already pass at baseline.
* `text-align-last-justify-block-in-inline` has the expected justified first line. Its reference start-aligns two subsequent single words. [CSS Text §6.4.3](https://drafts.csswg.org/css-text-3/#justify-algos) requires centering them, also checked by `text-align-last-empty-inline`.
* `trailing-space-before-block-in-inline-001` reports 1.2 characters synchronously for both nested and sibling cases. The loaded-Ahem probe measures 20, 20 and 60px in all three browsers. In the direct HTTP fixture both Goose and Chromium report two early failures despite those final widths. Keep the synchronous WPT failure recorded.
* Eight tentative segment-break transformations, three trailing separator backgrounds, one clamped balanced line, one pre-wrap textarea and five word-break files also fail in Chromium. These remain open comparisons. The clamped line differs by one pixel in Goose. All three separator cases show 128 extra green pixels in one row with no visible red in Goose. Chromium leaves 2,032 red pixels.
* Five further paths passed in the historical table but fail already on this integration baseline and in Chromium. They are `pre-wrap-018`, `word-break-break-all-007` and `008`, and `word-break-normal-{bo,hi}-000`.

## Reproduce

Use the standard [WPT setup](../ROADMAP.md#animation-checks). Set `WPT_SRC`,
`KITESURF_SRC`, `KITESURF_TEST_DEPS` and `CHROMIUM` to the pinned checkouts,
client dependencies and headless shell. With a built browser on each revision,
set `capture` to `out/before` or `out/after` and run the loop once per build.
Use the current selection tool for both builds. Each unpacked Actions
artifact already has the file names expected by `--before` and `--results`.

```sh
# Set capture=out/before first, then capture=out/after.
mkdir -p "$capture"
export TESTS="$capture/tests.json" VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000
python3 tools/first-line-acceptance.py --tests "$TESTS"
for host in node native chromium; do
  export RESULTS="$capture/$host.json" SUMMARY="$capture/$host-summary.json"
  case "$host" in
    node) KS_HOST= WPT_LOOPBACK_SITES=0 node test/wpt-suite.mjs --list ;;
    native) KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1 node test/wpt-suite.mjs --list ;;
    chromium) KS_HOST= WPT_LOOPBACK_SITES=0 node test/wpt-suite.mjs --list --chromium ;;
  esac
done
python3 tools/first-line-acceptance.py --before out/before --results out/after
```

Run the comparison scripts once with `KS_HOST=out/ks-serve` and once with
`KS_HOST` pointing to an executable wrapper for `node host/ks-serve.mjs "$@"`.
The feature runner uses an unset `KS_HOST` for Node and `--chromium` for
Chromium. The diagnostic workflow enables the Chromium sandbox and runs
the Japanese alignment check again with `fonts-noto-cjk`.

```sh
node test/first-line.mjs
node test/first-line.mjs --ahem --edits --disable-lcd-text --sizes
node test/playwright-features.mjs firstLineAfterReflow verticalFlow pinnedLatoFirstLine
node test/white-space-layout.mjs --fixtures
node test/word-boundaries.mjs
node test/text-alignment.mjs --fixtures
```

## Synchronous font prerequisite confirmed

[Hosted font-readiness run 50627805373](https://github.com/mewhhaha/goose-surf/actions/runs/50627805373) measured the same 1.2 ratio before the Ahem webfont loaded and 1.0 afterward in both Goose hosts and Chromium. Toggling first-line styling did not affect those widths. The deterministic probe is in `test/white-space-layout.mjs`; no font default or loader change is needed for this fixture. This establishes that the synchronous discrepancy is not a remaining first-line behavior gap.
