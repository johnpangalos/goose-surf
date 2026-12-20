# Canvas text, ink and cluster boundaries (#62)

[The original selection](issue-wpt-6b154a0.tsv) covers 28 URLs. [The direct comparison](../test/canvas-metrics.mjs) uses the same WPT Ahem, Lato Medium and CanvasTest files in all browsers. It runs 14 cases at device scale 1 in both Goose hosts, default Chromium and a separate Chromium process with experimental web platform features. The ordinary Chromium results retain their default feature set.

## Acceptance evidence

| Check | Evidence and limits |
| --- | --- |
| Compare canvas and DOM text with matched language, spacing, fallback and baselines | One document sets the same face, size, language, kerning and letter and word spacing on the span and canvas. A zero-height inline marker locates the DOM baseline independently of canvas metrics. Compare the advances and measured pixels. Ahem has a 25px advance, 20px ascent and 5px descent. `A B` grows from 75 to 86px with 2px letter spacing and 5px word spacing. The missing first family falls through to Ahem. Changing the canvas baseline to ideographic moves the ink up exactly 5px. |
| Verify advances, bounds, selections, offsets and invalid ranges | The glyph advances from the pinned fonts determine selection widths. Compare each cluster's source interval, box, selection and offsets at both edges and quarter points. Exercise a combining sequence, a surrogate pair and the caret inside a ligature. Negative arguments throw TypeError and past-end ranges throw IndexSizeError. A space has zero ink area at its position in the run. |
| Compare painted glyphs with reported metrics and classify tentative APIs | Independently scan the DOM and canvas halves of a screenshot. Compare painted edges relative to the alphabetic baseline within one pixel for rasterization. Check the exact 1,250 colored pixels for the two Ahem squares. Check the bitmap strike with transparent margins, a translated clip and half opacity. In each implementation supporting clusters, redrawing them must reproduce the original RGBA buffer. |

### Independent differences

The [pre-change comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50644345629) used the unmodified engine from `e633455`. Its separate experimental Chromium output supplies an independent comparison for the proposal. The [second comparison](https://github.com/mewhhaha/goose-surf/actions/runs/50644986881) also exercises a language change back to English and the clipped emoji.

| Lato Medium at 40px | Original Goose behavior | Expected result |
| --- | --- | --- |
| `AV` | Advance 52px but the second cluster starts at 27px. Redrawing both clusters changes 347 RGBA bytes. | Start V at 25px and preserve the 52px total. Disabling kerning restores two 27px advances. |
| English `fi` | Two clusters. Redrawing changes 234 bytes. | One 23px glyph with two 11.5px caret intervals. |
| Turkish `fi` | Canvas advances 24px but the DOM advances 23px. | Separate 14px and 10px glyphs in both. Switching back restores the English ligature. |
| `A😀B` | The emoji advances 50px but contributes no canvas ink or bounds. | The emoji occupies UTF-16 offsets 1 through 3. Draw the color strike and include it in measured bounds. |
| `A V` with spacing | V starts at 45px. Redrawing changes 247 bytes. | Start at 44px and retain the 73px total. |

A font kerning pair changes the previous glyph’s advance. Adjacent full-width punctuation can instead share a side bearing. The original index-from-offset and selection-rect tests check those characters in both directions against DOM hit testing. They caught an intermediate error that moved the punctuation boundary by half an em. The correction limits the earlier caret change to kerning.

### First use of CanvasTest

The unused-face fixture waits on `document.fonts.ready` before requesting CanvasTest. A fresh font set can be ready while the face is still unloaded. With one worker and a fresh context, the first red sample at (5, 5) was 255 instead of 0 in all three browsers. Running `2d.text.draw.fontface.html` first in the same browser made both files pass. The direct check observes the initially unavailable face, requests it with `document.fonts.load`, awaits readiness and requires all four alphabetic and six ideographic samples to be green. No upstream file or expectation changes.

### Hosted runs

[Baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50644140565) `650c9a0e8d33f9e4923e75189a009fb7ff405123` and [replay](https://github.com/mewhhaha/goose-surf/actions/runs/50645825405) `a4c0c830cb525aef8bbdbea4a9e716944c3c4287` use WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817` and Chromium `159.0.8154.6`. Keep the first-use file separate because worker history changes its result.

| Group | Node | Native | Default Chromium |
| --- | --- | --- | --- |
| Standard, excluding the unused face | 11 files, 12 assertions | 11 files, 12 assertions | 11 files, 12 assertions |
| Tentative | 16 files, 95 assertions | 16 files, 95 assertions | 16 files fail, 95 assertions lack a required method |
| Unused face, isolated | 0/1 | 0/1 | 0/1 |
| Loading fixture then unused face | 2/2 | 2/2 | 2/2 |

In both 28-file runs, the unused-face file passed on all three browsers. Each Goose host passed all 108 assertions. Chromium passed 13. The wider replay passed 113/113 files and 193 assertions on both Goose hosts and 92/113 files and 93 assertions on Chromium. No contexts were lost and no case retried. The [direction comparison](canvas-directions.tsv) retained all 24 advances. For `A😀B` at 32px the absolute alpha error against Chromium fell from 236,921 to 12,583 in each direction.

Default Chromium does not expose `getTextClusters`, `getSelectionRects`, `getActualBoundingBox` or `getIndexFromOffset`. Experimental Chromium is used only in the direct comparison. The 95 original Chromium failures remain visible. The two rasterizers also differ in antialiasing. Exact whole-text versus cluster pixels are checked within a browser.

## Reproduction

Use the [pinned setup](../ROADMAP.md#animation-checks) and the same `WPT_SRC` and `CHROMIUM` as the browser workflow. Run with `KS_HOST` unset for Node, then with `KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1` for native. Run default Chromium with `KS_HOST` unset and `--chromium` appended to both commands.

```sh
python3 tools/issue-wpt.py docs/issue-wpt-6b154a0.tsv --issue 62 --tests out/text.json
ONCE=1 WORKERS=5 TIMEOUT=31000 TESTS="$PWD/out/text.json" RESULTS=out/text-result.json node test/wpt-suite.mjs --list
node test/playwright-features.mjs canvasMetrics
node test/playwright-features.mjs --chromium-experimental canvasMetrics
```

The one-worker cold run uses only `2d.text.draw.fontface.notinpage.html` and `--fresh-context`. The warm run adds `2d.text.draw.fontface.html` first and omits that flag. The broader selection uses the 113 paths in [canvas-text-rechecks.tsv](canvas-text-rechecks.tsv). [The direction runner](../tools/compare-canvas-directions.mjs) separately compares 24 Latin, Hebrew, Arabic and fallback samples.
