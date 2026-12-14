# Reproduce the benchmarks

Run from the repository root after the [quick start](../README.md#get-started).
Use the same viewport, host, workload and browser versions when comparing
results. See [the measurements](../ROADMAP.md#measured-performance).

## Benchmark a local page

On Linux, build the engine and install `playwright-core` under
`~/.cache/kitesurf-goose-deps` or set `KITESURF_TEST_DEPS` to its package
root. Run each command with `static` for parsed HTML and again with
`script` for the same page built through DOM calls.

```sh
export KITESURF_TEST_DEPS="$PWD/examples"
export RUNS=7
export KS_HOST=out/ks-serve
node tools/bench-browser.mjs goose static
node tools/bench-browser.mjs goose script
node tools/bench-browser.mjs goose resize
node tools/bench-browser.mjs goose array
node tools/bench-browser.mjs goose collections
node tools/bench-browser.mjs goose motion
node tools/bench-browser.mjs goose paint
node tools/bench-browser.mjs goose canvas
node tools/bench-browser.mjs goose mixed
node tools/bench-browser.mjs goose cards
node tools/bench-browser.mjs goose sparse
node tools/bench-browser.mjs goose separated
node tools/bench-browser.mjs goose layers
node tools/bench-browser.mjs goose children
node tools/bench-browser.mjs goose masks
node tools/bench-browser.mjs goose backdrop
node tools/bench-browser.mjs goose resources
node tools/bench-browser.mjs goose lifetime
CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs chromium static
KITESURF_WS=ws://127.0.0.1:8787/devtools/browser KITESURF_PID=1234 \
  node tools/bench-browser.mjs kitesurf static
```

The `resize` workload uses the same 500 rows as `static`. It alternates
the container width between 744 and 720 CSS pixels 20 times. After each
change it reads the last row’s width and the list’s height. It checks
their sum and verifies pixels in the final 1280 × 800 PNG. The report
separates loading, the 20 updates and screenshot time. Each run uses
full layout, including text measurement. Run `node test/retained.mjs`
to compare resizes across wrapping thresholds with fresh layout.

Run `KS_HOST=out/ks-serve node tools/bench-browser.mjs goose scene` to
record 60 changes to the first 24 labels of a 500-row list. The total
includes edits and CDP replies. The per-capture median excludes the
first capture and the edits. The transfer count adds the two base64
fields from every response. Client replay, later resource requests and
page setup are outside the timer. The `compare scene` command runs
Goose and Kitesurf. Chromium has no `Kitesurf.recordScene` command.
[The nine-run measurements](scene-capture.json) include both Goose
revisions and the reference container digest. The [12-run follow-up](edited-rows.json)
compares layout reuse across the `scene`, `script` and `resize` workloads.

The `lifetime` workload records process tree PSS in KiB in one tab
after every 100,000 padded values, then after every 20 navigations.
It runs once per browser and checks each result along the way.
Set `NAVIGATIONS=500` for the extended run. The default is 100.
The benchmark samples navigation memory at five evenly spaced points
when the count is divisible by five, and always includes the final page.

For upstream Kitesurf, supply the running local endpoint and the host PID
of its `workerd` process. With `CHROMIUM`, `KITESURF_WS` and `KITESURF_PID`
exported, run `node tools/bench-browser.mjs compare static` or
`node tools/bench-browser.mjs compare script` to rotate browser order each
round. Export `BASE_ENGINE` and `BASE_ASSETS` to include an earlier build's
executable and matching asset directory. During a comparison,
`KS_HOST=out/ks-serve` selects the native host for the current build
and `BASE_HOST=/path/to/previous/ks-serve` selects the native host for
the baseline. Each defaults to the Node host when omitted.

Use `RUNS=12 CPU_TIME=1 node tools/bench-browser.mjs paired cards` with
those variables to alternate two local builds. For the row and animation
workloads, `CPU_TIME=1` also reports Linux scheduler runtime in milliseconds
across the browser process tree. This includes page setup after viewport
selection and all captures in one iteration. It omits threads that exit
before the second sample, so use it with long-lived processes. Elapsed
times exclude both reads of `/proc`.

To reproduce the [page and canvas measurements](capture-bands.json),
use `RUNS=12 CPU_TIME=1` with `compare` for `script`, `static`, `collections`
and `canvas`. The current build in this comparison is `ad4bd89`. The
baseline for `canvas` is `9162350`, which already has the intrinsic sizing
fix. Use `ee039b6` for the other three baselines.

The `canvas` test draws 12 fixed bars and moves one 64 × 30 px bar on
a transparent 1000 × 640 canvas. The timer starts before JavaScript
clears the old position and draws the next one. It ends on receipt
of a 1280 × 800 PNG. Each run drops the first two of 14 frames and
reports the median of the next 12. The pixel checks cover the old and
new positions and a bar that stayed still. To compare all output pixels
against the earlier renderer, run `BASE_ENGINE=path/to/old/ks-engine
BASE_ASSETS=path/to/old/assets node test/retained.mjs`.

The `motion` workload runs 48 simultaneous transform and opacity animations.
It reads geometry on every callback and checks that the document timeline
matches the callback timestamp. It reports the median and 90th percentile
of 60 callback intervals in milliseconds, plus process tree PSS in KiB.
The `paint` workload measures the cost of seeking and capturing 48 moving
boxes in a 1280 × 800 PNG. It checks decoded pixels at two positions and
reports median and 90th percentile capture times for 12 frames after two
warmups. The timer starts before setting the animation times and stops
when the PNG reaches the client. The report also gives separate medians
for the seek and screenshot calls. Both workloads run headlessly. They measure callback intervals and capture latency.
The `mixed` variant keeps the same timing and box count, alternating
six widths and corner radii. The `cards` variant adds white 14 px Arial
text to every box. The `sparse` scene uses the same text cards, freezes 46
at 340 ms and seeks the first two. The `separated` scene moves the first
and last cards, covering opposite corners of the viewport. The two
cases exercise the cost of repainting between unrelated changes.

The `layers` variant adds a small canvas to every card. Each label has
its own rotation, opacity and saturation filter. Two cards move while
the eleventh card stays still and redraws its chart. The benchmark checks
that both the moving card and the stationary chart change in the PNG.
The [frame tests](../test/retained.mjs) compare canvas edits inside a
transformed group with fresh redraws at three device scales.

The [moving label comparison](animated-effects.json) used `RUNS=12`
and `CPU_TIME=1` with `compare`. Use the host, engine and assets from
`82728c9` as the baseline and `ed8965d` as the newer browser. In
`children` the eleventh card animates its label independently while its
chart stays still. The `masks` and `backdrop` cases keep the chart updates
and add a gradient mask or an inverted backdrop to each label.

The [partial frame comparison](partial-rendering.json) used
`RUNS=12 CPU_TIME=1` with `compare` for `sparse`, `separated`, `cards`,
`mixed` and `paint`. Use the host, engine and assets from `a44d5dd`
as the baseline and those from `fdfc6df` for the newer browser.
To reproduce the earlier [incremental rendering
measurements](incremental-rendering.json), use `RUNS=9 CPU_TIME=1` with
`paired` or `RUNS=8 CPU_TIME=1` with `compare` and all four browsers.
The runs rotate the starting browser on every iteration. For the earlier
layer implementation, compare the [paired results](layer-measurements.json)
with `RUNS=7`. For a baseline, supply `BASE_ENGINE`, `BASE_ASSETS` and
`BASE_HOST` together so both Goose builds run through the native host.
Use `BASE_ENGINE=path/to/old/ks-engine node
test/retained.mjs` to check cache invalidation against ordinary painting
and a previous build.

For recording, see [CDP screencasts](../CDP.md#screencast-behavior).

Each of `script`, `static` and `resize` uses a fresh page in a warm browser,
loads 500 rows, changes the first row's height 20 times while reading
layout, and takes a 1280 × 800 PNG. It checks geometry, content and sample
pixels. Timings in milliseconds exclude browser startup and page creation.
Set `RUNS` to change the five measured iterations. Memory figures are
proportional set size in KiB across the browser process tree. The peak is
sampled after each capture and every 10 ms in a separate untimed iteration.

## Live animation capture

Run a 640 × 360 screencast with 48 moving cards and a changing progress
bar. The client acknowledges each image as it arrives. After stopping,
it decodes the PNGs, reads a ten-bit counter and verifies the bar width.
Only images with advancing counters count toward delivery. The report
separates the page’s callback rate from the client’s image rate. Gaps are
measured between successive distinct images at the client.

```sh
KS_HOST=out/ks-serve CPU_TIME=1 RUNS=5 CAST_FRAMES=180 \
  node tools/bench-browser.mjs goose stream
```

For all three browsers, set `CHROMIUM`, `KITESURF_WS` and `KITESURF_PID`
as above and replace `goose` with `compare`. To include a previous build,
also set `BASE_HOST`, `BASE_ENGINE` and `BASE_ASSETS` to that build’s
`ks-serve`, `ks-engine` and `assets` paths. The benchmark rotates which
browser goes first. Use a frame count between 32 and 1,023. CPU time
covers browser work through stopping the stream. Divide each run’s
`cpuMs` by `distinct` before taking the median. [Reference results](live-capture.json)
include both quantities.

## Searching a changing list

Run `RUNS=12 CPU_TIME=1 node tools/bench-browser.mjs compare collections`
with the same browser settings as the page benchmark. One Playwright
evaluation looks up 2,000 elements by identity in each of two lists.
`querySelectorAll()` keeps the original order and `childNodes` follows
the current order. Every 100 iterations the first child moves to the
end. The benchmark verifies all 4,000 indexes. Wall time excludes the
initial HTML load. The CPU sample includes it.

The [individual runs](collections.json) also include the original
`script` workload, which creates the rows, reads layout and captures
a PNG. Both comparisons rotate the browser order.

## Scattered array updates

Run `RUNS=12 CPU_TIME=1 node tools/bench-browser.mjs compare array` with
the comparison settings above. Each evaluation creates a ten-million-entry
array filled with ones and writes 1,024 values at a stride of 9,763.
It checks each write and its neighbors. The timer includes the Playwright
round trip. The array stays reachable for the process-tree PSS sample.
[All timed runs](array.json) include the previous build with uniform storage.

## HTTP navigation memory

On Linux, use the same Playwright dependency as above. The runner serves
80 local documents with 32 KiB of padding each, verifies the visible text
after each navigation and samples proportional set size every ten pages.
The JSON reports the host alone (`host`) and the browser process tree
including the host (`pss`), both in KiB. The fixture server runs separately.

```sh
KS_HOST=out/ks-serve node tools/bench-browser.mjs goose http
CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs chromium http
```

## Resource lifetimes

Run `KS_HOST=out/ks-serve node tools/bench-browser.mjs goose resources`
to measure bitmap, image and WebAssembly instance churn. Set
`KS_ENGINE` and `KS_ASSETS` to a matching binary and asset directory
for comparison with another revision. Use the same host executable.
For the reference run, set `CHROMIUM` and pass `chromium resources`.

Each stage navigates to a fresh document and runs 30 batches by
default. Set `BATCHES` to change the run length. Bitmaps, images and
isolated instances use six objects per batch. Imported memory, shared
memory, imported functions and CSS backgrounds use four. A pixel readback
or a byte check on the first object tests that it survives. The background
stages replace four URLs, force layout after each change and check the
last image on screen. The first varies the fragment. The second also
paints a unique 2 × 2 corner before encoding each PNG. Allow up to five
captures for asynchronous decodes. Read PSS in KiB
at the first batch and every tenth batch. Compare growth within a stage.
A browser can keep its previous process or replace it during navigation.
The [60-batch results](layer-measurements.json) use `BATCHES=60`.
The last Kitesurf stage failed pixel verification. The results omit its
memory samples. See also the [earlier measurements](roadmap-measurements.json).

To isolate image replacement, use the same release’s web assets and
engine. The diagnostic run samples PSS first, then forces collection
and records the engine’s logical storage in bytes. For comparing memory
growth across browsers use the first two commands without forced collection.

```sh
STAGE=pixels BATCHES=120 KS_HOST=out/ks-serve node tools/bench-browser.mjs goose resources
STAGE=pixels BATCHES=120 CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs chromium resources
STAGE=pixels BATCHES=260 HEAP_STATS=1 KS_HOST=out/ks-serve node tools/bench-browser.mjs goose resources
```

[Image replacement measurements](image-lifetime.json) include the initial
and final builds and intermediate heap samples. Set `STAGE` to any one
stage in the selected `churn` or `resources` workload. `HEAP_STATS=1`
requires the Goose target. Pass `BASE_ASSETS` with `BASE_ENGINE` to
`node test/retained.mjs` when comparing revisions with different bindings.

For the [4,160-image run](long-session.json), use `BATCHES=1040`
in all three commands. The [earlier run](image-url-collection.json)
used `BATCHES=260`. Run each build with its matching
host, engine and assets in a fresh browser. The first two commands use
normal collection. The third is a separate diagnostic run. The two
[regression checks](../test/playwright-features.mjs) `imageTextLifetime`
and `cssImageLifetime` also exercise saved references and decoded pixels.

The other samples in the [long session measurements](long-session.json)
use `NAVIGATIONS=500` for `lifetime`, `BATCHES=50` for `frames` and the
default 80 navigations for `http`. Run each workload in a fresh browser.

## Removing same-origin frames

The Linux runner adds six hidden iframes at a time from a loopback HTTP
server. It reads each loaded document’s encoding and removes the frame.
Each sample records the elapsed milliseconds for the batch, cumulative frame
count and whole-browser PSS in KiB. The default is six batches without
forced collection. These commands reproduce the [600-frame runs](long-session.json).
The third starts a separate diagnostic run. It measures PSS before
requesting collection and records the page engine’s live heap estimate
afterwards. It also records a baseline before the first batch.

```sh
BATCHES=100 KS_HOST=out/ks-serve node tools/bench-browser.mjs goose frames
BATCHES=100 CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs chromium frames
BATCHES=60 HEAP_STATS=1 KS_HOST=out/ks-serve node tools/bench-browser.mjs goose frames
```

The [later measurements](frame-lifetime.json) use 100 and 400 batches
for this encoding check. To exercise unique documents, set
`VARIED_FRAMES=1`. Each iframe gets a new class, style rule, function and
text value. The runner checks the document title containing the computed
width and the text the frame’s script wrote. Elapsed time sums the six-frame
operations and excludes PSS sampling. Use a fresh browser for each run.

```sh
VARIED_FRAMES=1 BATCHES=400 KS_HOST=out/ks-serve node tools/bench-browser.mjs goose frames
VARIED_FRAMES=1 BATCHES=400 CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs chromium frames
VARIED_FRAMES=1 BATCHES=400 HEAP_STATS=1 KS_HOST=out/ks-serve node tools/bench-browser.mjs goose frames
```

For the [extended runs](frame-lifetime.json), use 6,400 batches with
normal collection or 1,600 with `HEAP_STATS=1`. Each sample records
the whole browser's PSS in `pss` and the host process's share in `host`,
both in KiB. The host is already included in the total. The diagnostic
run collects after every six removals and records the page's estimated
live heap separately. Compare the same endpoints because caches fill
and empty during the run.

## Chart data

[The seven-run series](current-measurements.json) includes a separate comparison
for the rotating boxes at `715000b` with Chromium headless shell 159.0.8154.6 and the
pinned Kitesurf container. The benchmark rotates which browser goes first
and measures page work after startup. CPU load varied during the run.
[Earlier measurements](measurements.json) include the `6e18bab` builds
and a baseline at `2eb1d4c` with its matching assets.

The README shows medians across the samples in
[capture-bands.json](capture-bands.json). Page time uses `script` and
`totalMs`, memory uses the same workload’s `pssKiB` divided by 1,024,
and the chart update uses `canvas` and `medianCaptureMs`. The rotating
boxes chart uses the per-run `medianCaptureMs` for `paint` from
[current-measurements.json](current-measurements.json). Each chart starts
at zero and scales the bars to the largest value in that chart.


## Starting a fresh browser

The [startup samples](first-png.json) use a fresh process for every page.
The timer covers the CDP connection, new page, `script` workload and
PNG transfer. Each Chromium launch has a fresh profile. Both browsers
can use files already cached in memory. The benchmark discards the first
run for each browser, rotates their order and closes each process before
starting the next one.

```sh
python3 tools/pack-assets.py out/assets out/packed
RUNS=21 KS_HOST=out/ks-serve KS_ENGINE=out/ks-engine KS_ASSETS=out/packed \
  CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs compare startup
```

For the recorded comparison, use the native build at `ed8965d` and
also set `BASE_HOST`, `BASE_ENGINE` and `BASE_ASSETS` to the corresponding
files and packed assets from `2e6a177`. Kitesurf uses an existing
WebSocket endpoint and is omitted from this launch measurement.

## Installed size and shared libraries

Use the compact build and a fresh destination. Put the unpacked
Chromium headless shell in its own directory so the count includes
only that distribution.

```sh
KS_COMPACT_HOST=1 bash build.sh --browser
python3 tools/pack-assets.py --runtime out packed
python3 tools/footprint.py packed --chromium /path/to/chrome-headless-shell
```

The script counts bytes in ordinary files, including optional modules,
then adds each distinct external library reported by `ldd` once. The first
total covers libraries linked by the executables. The second includes
libraries linked by the optional modules. Each module adds only the
libraries still missing from the count, in alphabetical order. These
are file sizes. The PSS measurements above cover resident memory.
