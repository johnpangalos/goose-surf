# From local navigation to a screenshot

Run the `stock navigation` workload from the project root on Linux. It compares
Goose Surf with the pinned Chromium shell. Add the Playwright build of Firefox
for an independent comparison. Every browser opens the same loopback pages.
There are no arbitrary URL inputs. These checks complement the WPT suites.

## Run

Use Node 24, GNU readelf, the [browser build dependencies](native.md), a working browser
sandbox and the WPT revision in [the scorecard](../test/scorecard-manifest.json).
The following commands install the pinned tools and use only local files for
the comparison. An existing clean WPT checkout at the same revision works too.

```sh
bash build.sh --browser
npm ci --prefix examples
export KITESURF_TEST_DEPS="$PWD/examples"
export WPT_SRC="$PWD/.wpt-ci"
git init "$WPT_SRC"
git -C "$WPT_SRC" fetch --depth=1 https://github.com/web-platform-tests/wpt.git \
  "$(node -p "require('./test/scorecard-manifest.json').revisions.wpt")"
git -C "$WPT_SRC" checkout --detach FETCH_HEAD

export PLAYWRIGHT_BROWSERS_PATH="$PWD/out/playwright"
node examples/node_modules/playwright-core/cli.js install chromium --only-shell
export CHROMIUM="$(find "$PLAYWRIGHT_BROWSERS_PATH" -name chrome-headless-shell -type f -print -quit)"
export KS_HOST=out/ks-serve
RUNS=5 node tools/bench-browser.mjs stock navigation
```

Use an already configured `CHROMIUM` if the machine needs a system-managed
sandboxed browser. The command checks Playwright 1.65.1 and shell 159.0.8154.6.
Unset `KS_HOST` to run Surf's Node host. Use separate output directories for
comparisons you want to keep.

```sh
node examples/node_modules/playwright-core/cli.js install firefox
FIREFOX=1 RUNS=5 NAV_OUTPUT=out/with-firefox node tools/bench-browser.mjs stock navigation
```

Firefox 159.0 is required when selected. A missing binary or launch failure
fails the run. The report identifies unrequested Firefox coverage. The
existing Kitesurf WebSocket endpoint has an independently managed lifetime,
so it cannot supply a fresh process for each pair.

## Correctness

| Page | Evidence checked before and after capture |
| --- | --- |
| Layout | Existing block margins fixture, auto centering, box geometry and fill |
| Assets | Pinned Ahem face, four character advances, decoded WPT 16×16 image, glyph and image colors |
| Ready canvas | Pinned CanvasTest face explicitly loaded before drawing, green probe and full RGB comparison |
| State | Load handler selects the second row and changes its width and color |
| Frame | Same-origin child navigation, child DOM marker and painted badge |

Each visit must reach its own URL and load marker, return HTTP 200, reach
`document.readyState === "complete"`, and pass geometry and content checks at
240×128 CSS pixels and DPR 1. The assets page also waits for font loading and
image decode. Canvas readiness requires the face to load through
`document.fonts.load`, `document.fonts.ready` and a successful font check.
The first PNG after readiness is the measurement. There is no settling sleep
or retry.

The first cold Chromium image for each page is the reference. Each comparison
covers **all 30,720 RGB pixels**. Layout, ready canvas, state and frame
require an exact match. The assets page has one additional allowed image,
recorded as `sharp Ahem`. Its three 20 px square glyphs must have exactly the
declared ink and background colors. Only the two columns straddling each
vertical glyph edge can differ from Chromium (at most 200 pixels, including
the seam between the two adjacent Xs). On the pinned Linux shell, LCD text
filtering changed those pixels by at most 80 red, 24 green and 57 blue
levels. A larger delta rejects this alternative. The rest of the frame,
including the PNG asset, must be identical. There is no global tolerance.

A separate untimed Chromium capture adds a red pixel at (1,1) on the state
page. The same comparator must report exactly one change there.

A sixth page, `canvasFirst`, runs in its own fresh process for each pair.
It draws the same `AA` as the ready case without waiting for the font.
The first draw is never repeated in that document. A later font load cannot
redraw those canvas pixels. This diagnostic records the RGB value at (5,5),
the difference from cold Chromium on that page and the number of pixels
different from ready Chromium (`vsReady`). A cached face can change this
result. The diagnostic must complete but first-use pixel differences are
reported separately from the five required comparisons.

Inspect `out/navigation/report.json`, the first cold and warm PNGs for each
browser and page, and `negative.png`. A mismatch records the count and first
changed coordinate. Keep the process exit status alongside the report.
Only a completed successful run writes `passed: true`.

### HTTP card after a template update (#184)

After the timed pages each browser opens four fresh tabs in a separate
process for the [card fixture](../test/navigation-card.mjs). The stylesheet
is already in the page. A plain static card supplies the ready image for
that renderer, including its text rasterization. An independent response
ending after the placeholder must show red and `Loading...` and differ
from the static image.

Two more responses contain identical HTML. One ends with the whole body
in one write. The other writes the placeholder prefix, then sends the
complete update and EOF in the write callback. There is no artificial
delay. This controls server writes only. Network packet boundaries and
parser visibility while a tag is open are unobserved.

At load, check HTTP 200, the final page and document URLs, ready state,
viewport, card text, computed background and 160 × 40 box. The first PNG
on Surf and Chromium must show the green label and match the static image
in all 30,720 RGB pixels for both update deliveries. The optional Firefox
159 comparison also records differences against static. It reports
`inert-template` separately if both deliveries leave one template, the
loading text and an exact copy of the red placeholder image. A partial
update or disagreement between deliveries fails. The `cards` records and
`card-*.png` files do not enter the timing summaries.

### Input identity

Before launching, the report records the `ks-engine` SHA-256 in `engine`.
Its ELF dependencies determine `backend`. A Clang build records `clang` and
a null `engineLibrarySha256`. An `aot` build must link its sibling `engine.so`
and records that file's SHA-256 too. `hostSha256` identifies the native host
executable or the Node entry script. `benchmarkSha256` identifies the driver,
navigation workload, card fixture and PNG decoder. These hashes are outside the timed visits.

`assets` is the resolved directory passed to the host through `--assets`.
Set `KS_ASSETS` to select it. Review that local path before sharing reports.
`assetsSha256` covers every regular file recursively, including nested fonts.
The digest hashes the compact JSON array of `[relative path, file SHA-256]`
pairs sorted by path. Use plain package files without internal symlinks.
`fixtureSha256` covers the exact Ahem, CanvasTest and green PNG bytes served
from the pinned WPT checkout. All three must be clean.

### Future backend comparisons

No Clang versus AOT timing comparison has been performed here. For a future
comparison, build both from the same source tree in separate immutable
directories. Use an ordinary clean loader environment without library path
or preload overrides. For each run set `KS_HOST`, `KS_ENGINE` and `KS_ASSETS`
to the matching files and directory from one build. Keep the browser pins,
fixtures, workload and run count fixed. Verify the recorded inputs and
correctness results before comparing any timings.

## Measurements

One trial launches a fresh process for one page, navigates and captures it,
then navigates the same tab to a second visit of that page. The query string
and ready marker change. Documents use `no-store` and static assets can stay
cached. Cold means the first navigation in that process. OS caches can already
be warm. Browser launch, connection and tab creation are outside the interval.
Browser order rotates between trials.

The report separates pixel checks from raw samples and nearest-rank p50/p95
by browser, page and visit. `loadMs` and `readyMs` both start immediately before
navigation. `captureMs` runs from readiness through PNG delivery. `totalMs`
is navigation through PNG delivery, before pixel decoding or file writes.
Linux browser-tree `cpuMs` uses scheduler deltas for surviving threads.
`pssKiB` is a snapshot after capture. Exited threads and unreadable processes
can limit accounting. Unavailable metrics are null. The driver and fixture
server are outside the measured process tree.

Timing has no pass threshold. With five trials p95 is the slowest observation.
Use more paired samples and compare several runs on matching hardware before
drawing performance conclusions.
