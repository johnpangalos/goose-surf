# Goose Surf benchmarks

[Page and script work](#page-and-script-work) · [Animation and capture](#animation-and-capture) · [Live capture](../ROADMAP.md#live-capture-during-animation) · [Installed size](../ROADMAP.md#distribution-size) · [Refresh the charts](#refresh-the-readme-charts)

## Chart data

<!-- benchmarks:summary -->

Against saved Chromium and Kitesurf results, Goose Surf was fastest on **24 of 24 local tasks** and used the least
memory on **all 24**.
The selection includes several related capture scenes,
so the count depends on the mix of tests.

Goose Surf `d1107fb` was measured on 2026-12-18.
Chromium and Kitesurf use saved results from 2026-12-18 (`addcda0`).
The median one-minute system load before each task was 7.7 for Goose Surf and 13.4 for the saved trials. Differences in load can affect timing.

Goose Surf ran on Linux x86-64, AMD Ryzen 7 7800X3D, 16 logical CPUs.

The one-minute system load average before each task ranged from 5.7 to 11.5 for Goose Surf and from 11.7 to 17.3 for the cached references. Different loads can affect elapsed time. Use `--bust-cache` to compare all three in one run.

<!-- /benchmarks:summary -->

The [raw samples](local-workloads.json) include one-minute machine load
before each workload, timing components and browser memory. The next two
tables show **milliseconds / MiB of proportional set size (PSS)** across
the browser’s processes. The fastest median time is bold. Each browser
completed one warmup and 12 measured runs. Each run used a fresh page
in an open browser.

### Page and script work

<!-- benchmarks:pages -->

| Task | Goose Surf | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: |
| Build 500 rows in JavaScript, update, capture (`script`) | **14.42** / 24.9 | 43.12 / 198.3 | 195.29 / 504.4 |
| Parse 500 HTML rows, update, capture (`static`) | **16.40** / 25.1 | 58.58 / 196.1 | 170.26 / 503.3 |
| Resize the list 20 times, including load and PNG (`resize`) | **18.97** / 25.2 | 79.89 / 225.6 | 213.81 / 503.3 |
| Replace 500 DOM rows five times (`dom`) | **8.31** / 24.3 | 15.97 / 177.2 | 321.86 / 495.6 |
| Filter and sort records, update DOM rows (`app`) | **5.55** / 21.3 | 8.55 / 174.4 | 208.58 / 482.5 |
| Prime sieve and record scoring (`compute`) | **4.49** / 21.3 | 6.39 / 176.7 | 100.16 / 481.5 |
| Sort 400 labels with German phonebook collation (`collation`) | **5.18** / 24.7 | 14.69 / 173.7 | 137.46 / 483.6 |
| Write scattered indices in a ten-million-item array (`array`) | **2.10** / 21.2 | 10.27 / 206.0 | 120.97 / 521.8 |
| Update and query keyed collections (`collections`) | **2.72** / 20.9 | 30.60 / 180.5 | 62.96 / 484.7 |
| Map, filter and reduce 65,536 samples (`typedArrays`) | **3.80** / 21.6 | 7.71 / 180.1 | 129.25 / 483.8 |
| Build five 16-bit views from a numeric array (`typedInputs`) | **2.68** / 22.2 | 6.67 / 174.9 | 117.01 / 483.9 |
| Validate 96 inputs, compile and call (`wasmValidation`) | **2.82** / 25.6 | 7.17 / 186.1 | 4.91 / 485.2 |
| Set up and decode 262,144 signed deltas (`wasmDecode`) | **3.83** / 23.7 | 6.99 / 174.6 | 165.99 / 485.7 |

<!-- /benchmarks:pages -->

The first three rows include a PNG. Other rows time the individual tasks
with their own result checks. The validation workload uses repeated
functions and changing metadata. The separate decoding workload times
setup and execution. It verifies the output hash after the timer stops.

### Animation and capture

<!-- benchmarks:capture -->

| Task | Goose Surf | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: |
| 48 animated boxes (`paint`) | **4.33** / 32.4 | 39.95 / 191.9 | 13.71 / 503.3 |
| 48 animated boxes with different sizes and radii (`mixed`) | **4.72** / 36.4 | 51.68 / 193.5 | 16.65 / 507.8 |
| Two moving cards with nested layers (`layers`) | **3.49** / 39.1 | 53.53 / 204.4 | 26.47 / 563.1 |
| Blended cards, drop shadows and backdrop filters (`effects`) | **5.76** / 40.5 | 71.88 / 213.7 | 95.08 / 561.7 |
| 48 moving cards with labels (`cards`) | **6.51** / 39.0 | 51.02 / 196.8 | 22.91 / 545.3 |
| Two neighboring labeled cards (`sparse`) | **2.59** / 36.4 | 50.14 / 196.9 | 19.05 / 549.0 |
| Two labeled cards in opposite corners (`separated`) | **2.67** / 36.5 | 51.14 / 198.7 | 20.58 / 550.8 |
| Animated cards with masks (`masks`) | **3.49** / 40.1 | 66.57 / 206.7 | 34.67 / 602.2 |
| Moving cards with changing children (`children`) | **3.54** / 39.4 | 58.23 / 207.9 | 27.16 / 593.8 |
| Moving cards with a backdrop filter (`backdrop`) | **3.71** / 39.2 | 53.30 / 206.7 | 29.95 / 599.1 |
| Move one bar on a canvas (`canvas`) | **1.75** / 29.1 | 32.62 / 195.4 | 9.77 / 798.6 |

<!-- /benchmarks:capture -->

Each trial measures 12 PNGs after two warmup frames. The table uses the
median of the 12 trial medians. Each frame includes the update or seek
and screenshot transfer. [Live capture](#live-animation-capture) and
[process startup](#starting-a-fresh-browser) have separate timings.

### Startup and live animation

These tests run separately from the 24 tasks. [Startup](#starting-a-fresh-browser)
includes opening the browser and capturing the first PNG. The Kitesurf test
endpoint was already running, so it has no startup result.

<!-- benchmarks:extra -->

| Median | Goose Surf | Chromium 159 | Kitesurf |
| --- | ---: | ---: | ---: |
| Launch to first PNG (ms) | 32.24 | 189.05 | — |
| Time between animation callbacks (ms) | 16.60 | 16.70 | 18.00 |
| Distinct images per second | 60.05 | 60.04 | 62.57 |
| 95th percentile gap between images (ms) | 18.89 | 19.56 | 18.66 |

<!-- /benchmarks:extra -->

Startup and callback intervals use 12 trials each. The callback test reads
layout while 48 boxes animate. The [live test](#live-animation-capture) counts
distinct images the client receives over 180 callbacks, with five trials
per browser. A higher image rate and shorter gaps mean smoother delivery.

## System load and timing

### Four fresh comparisons at `4b41635`

The saved trials ran under heavier load. We repeated the README page
task and the three tasks that another browser won in the previous
[full run](https://github.com/mewhhaha/goose-surf/blob/04445e4/README.md).
We rotated browser order on each task. Each cell shows median time in
milliseconds and median browser-tree PSS in MiB across 12 trials.

| Task | Goose Surf | Chromium 159 | Kitesurf |
|---|---:|---:|---:|
| Build 500 rows, update and capture | 50.74 / 24.9 | 144.99 / 186.8 | 671.16 / 587.9 |
| Validate 96 Wasm inputs, compile and call | 11.04 / 25.9 | 29.57 / 176.8 | 15.82 / 445.0 |
| Set up and decode 262,144 signed deltas | 11.34 / 23.6 | 22.24 / 168.8 | 300.45 / 447.7 |
| Capture 48 moving cards with labels | 24.49 / 39.8 | 116.53 / 186.8 | 42.01 / 506.3 |

Goose led these [four comparisons](rotating-4b41635.tsv) on time and
memory. The other 20 tasks still use saved reference timings. The
one-minute load before each fresh comparison ranged from 28.7 to 29.7.

### Many tabs at once

`tools/bench-parallel.mjs` keeps 16 tabs busy. Each visit opens a tab,
loads a local page at 1280 x 800, captures a PNG and closes the tab. Both
browsers get the same CDP calls from one client. These are pages per
second on a shared 4-CPU Xeon at 2.1 GHz on December 23, 2026, as the
range of two interleaved 4-second runs. The Clang engine kept its frame
pointers for profiling.

| Page | Chromium 159.0.8154.6 | Goose, wtime-aot | Goose, Clang |
|---|---:|---:|---:|
| Article with a grid, cards and links | 14.8-16.5 | 122.7-126.2 | 161.9-188.2 |
| Table with 500 rows | 26.3-28.2 | 89.5-98.0 | 154.9-175.5 |
| The same table built by a script | 27.3-27.9 | 78.1-84.2 | 139.3-158.5 |

Peak process-tree PSS was 111-154 MiB for Goose and 497-607 MiB for Chromium.

```sh
KS_HOST=out/ks-serve node tools/bench-parallel.mjs goose article 16
CHROMIUM=/path/to/chrome-headless-shell node tools/bench-parallel.mjs chromium article 16
```

### Repeating the same build at different loads

We ran the same `6080d40` binary twice on December 16, 2026. We repeated
the measurement after CPU contention subsided because the 500-row task
had taken 76.61 ms of elapsed time for 21.89 ms of browser CPU time.
The README charts and raw samples for that build use the second run.

| Measure | First run | Repeat |
|---|---:|---:|
| Median system load before the 24 tasks | 38.6 | 12.7 |
| Build 500 rows, update layout and capture a PNG | 76.61 ms | 15.31 ms |
| Browser CPU time for that task | 21.89 ms | 13.24 ms |
| Fastest against saved trials | 16/24 | 23/24 |
| Lowest browser-tree PSS | 24/24 | 24/24 |

The [two sets of medians](benchmark-load-6080d40.tsv) include the
one-minute system load before each task, the timed metric, browser CPU
time per trial and process-tree PSS. Times are in milliseconds. The
stream metric is distinct images per second. A capture trial includes
multiple frames, so its CPU time covers more than one capture.

Both runs used the same saved Chromium and Kitesurf trials, whose median
load was 27.2. Timing varied enough that a small lead on one task can
reverse under different conditions. For a closer comparison, run all
three browsers together with `--bust-cache`.

## Refresh the README charts

Start in the repository root after the [source build](../README.md#build-from-source).
To measure Goose Surf and reuse the saved reference results, run

```sh
python3 tools/update-benchmarks.py
```

This builds and packs Goose Surf, runs the 24 tasks above plus startup,
animation timing and live capture, then updates the README, SVGs, tables and
raw data. It reuses the saved Chromium and Kitesurf trials, so the usual
refresh needs neither reference browser. The report lists when each set of trials ran.
Differences in machine load between runs can affect timing.

For a same-session timing check on the 500-row page, run the usual
Goose refresh with `--compare-script`. This adds 12 trials per browser
on that page with rotating browser order. It needs the cached Kitesurf
image in local Podman and the matching Chromium shell. The README shows
these extra medians below the chart. The chart keeps its saved references.

```sh
CHROMIUM=/path/to/chrome-headless-shell python3 tools/update-benchmarks.py --compare-script
```

To replace both reference sets, use an unpacked Chromium headless shell
and a local Kitesurf Podman image. The script starts and stops its own
loopback endpoint. Browser order rotates during this comparison.

```sh
CHROMIUM=/path/to/chrome-headless-shell python3 tools/update-benchmarks.py --refresh-references
```

The shorter `--bust-cache` flag does the same thing as `--refresh-references`.
Use `--kitesurf-image IMAGE` to override `ghcr.io/cloudflare/kitesurf:latest`.
The script checks a fingerprint of the workload, PNG validation and size
measurement code. If any change, run `--refresh-references` before comparing
with the new code.

- `--check` validates the stored trials and medians and checks the published numbers without writing files.
- `--render` redraws the report from those samples without running a browser.
- `--use-build` uses the current `out/` directory. Use it only with a matching compact native build.

The [script](../tools/update-benchmarks.py) writes results only after every
workload succeeds. Review the diff before committing it.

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

## Rechecking row replacement and WebAssembly validation

The earlier rotating run at `7c82fbd` put Goose first on 22 of
24 tasks. Chromium led the two below. The full three-browser refresh at
`cbb87a4` stopped during the canvas workload and saved no results.
The chart data above identifies each run and the system load during
measurement. Comparisons against saved trials can reflect differences
in load.

We [rechecked the two changed rankings](row-wasm-trials.json) at
`cbb87a4` with all three browsers, rotating their order and taking
the median of 12 trials each. These separate trials also put Goose
first. Rankings can change with machine load. The image sizing change
does not explain a speedup on these tasks.

| Task | Goose Surf (ms) | Chromium 159 (ms) | Kitesurf (ms) |
|---|---:|---:|---:|
| Replace rows | 13.83 | 16.56 | 345.61 |
| Validate WebAssembly | 6.86 | 11.58 | 15.70 |

## SVG and compositing measurements

For the SVG path changes at `7c82fbd`, we reran all three browsers
because the machine was busier than during the previous measurements.
The 500-row task took 22.34 ms. A [separate comparison](svg-path-trials.json)
alternated the new and previous Goose builds for 51 trials each. The
middle halves of elapsed times overlapped on both tasks, so the results
show no clear change in speed.

| Workload | `53d234b` median (middle half), ms | `7c82fbd` median (middle half), ms |
|---|---:|---:|
| Build 500 rows, update layout and capture a PNG | 36.96 (25.85–46.05) | 33.09 (27.23–43.42) |
| Prime sieve and record scoring | 11.47 (8.90–13.96) | 10.14 (7.83–12.87) |

### Earlier measurements

The first full run of `53d234b` measured **20.19 ms** for the scripted
500-row page. Goose was fastest on 18 of 24 tasks. An immediate check
with the same binary measured 14.65 ms on that page. After the paired
comparison below, a second complete run measured **13.23 ms** and Goose
was fastest on 22 tasks. The README at `5466bf8` used that second run.
The [first run and paired samples](compositing-trials.json) preserve the
earlier results. Both runs used the same saved Chromium and Kitesurf trials.

The paired comparison alternated which compact build ran first on each
of 51 trials per build. Each trial used a fresh page. The elapsed medians
were close, with the two workloads moving in opposite directions.

| Workload | `263fab3` | `53d234b` |
|---|---:|---:|
| Build 500 rows, update layout and capture a PNG | 13.51 ms | 13.34 ms |
| Prime sieve and record scoring | 4.30 ms | 4.34 ms |

To repeat, set `BASE_HOST`, `BASE_ENGINE` and `BASE_ASSETS` to the previous
build's `ks-serve`, `ks-engine` and `assets` paths. Set `KS_HOST`, `KS_ENGINE`
and `KS_ASSETS` to the corresponding paths for the current build. Run
`CPU_TIME=1 RUNS=51 node tools/bench-browser.mjs paired script` and
repeat with `compute` in place of `script`.

## JSON serialization and value comparisons

Goose `4b41635` skips converting array indices to strings when no callback
can read them. It writes nonnegative safe integers directly into the JSON
output. The interpreter also skips general function dispatch for two
arguments once it verifies the callee is the built-in `Object.is`.

The [standalone benchmark](../tools/bench-js.py) alternated the order of
`13286a2` and `4b41635` for seven runs each. The table shows median CPU
time in milliseconds, including interpreter startup and input construction.
Each run checked the answer against Node.

| Workload | Before | After |
|---|---:|---:|
| Stringify an array of 131,072 numbers four times | 147.07 | 41.89 |
| Classify 131,072 values twice with `Object.is` | 216.52 | 155.71 |

The [browser transfer trials](json-transfer.tsv) sent a plain array of
131,072 byte values to an identity function and checked every value
returned. We ran packages from `c930beb` and `4b41635` in separate
directories and alternated which ran first across six pairs. Before
each trial we verified the loaded engine by checking for `JSON.rawJSON`.
The table shows medians.

| Array round trip | Browser CPU before | Browser CPU after | Elapsed before | Elapsed after |
|---|---:|---:|---:|---:|
| CDP by value | 135 ms | 70 ms | 262.5 ms | 152.5 ms |
| Playwright `page.evaluate` | 375 ms | 260 ms | 2,813.5 ms | 2,577 ms |

Browser CPU adds user and system time in the host and engine processes,
sampled from Linux `/proc` at 10 ms resolution. All six pairs used less
browser CPU on both paths. Playwright finished sooner in only three
of six pairs. Its client used about 1.16 seconds of CPU per round trip
on both builds, much of it validating the arguments and results.
The installed runtime grew by 20 KiB, including the new JSON APIs.

## JavaScript interpreter comparison

The [paired trials](interpreter-trials.json) compare two compact native
builds, `8256e85` and `28d5b64`, on the same machine. Each trial alternated
which build went first. The table shows median elapsed time in milliseconds.

| Workload | Trials per build | Before | After |
|---|---:|---:|---:|
| Prime sieve and record scoring | 51 | 7.55 | 4.44 |
| Filter and sort records, update DOM rows | 21 | 7.84 | 7.22 |
| Replace DOM rows | 21 | 8.51 | 8.17 |
| Build 500 rows, update layout and capture a PNG | 51 | 13.51 | 13.36 |

The interpreter can skip runs of false values, fill array slots at regular
intervals and sum fields in records with a consistent layout. It returns
to ordinary execution when it encounters a hole, getter or unsupported
value. The computation checks both the prime count and the score.
It took **41% less elapsed time** and used **3.70 ms of browser CPU time**
per trial, down from 6.75 ms. Median browser memory on that workload rose
from 19.62 to 19.85 MiB.

The new build finished computation first in all 51 pairs and in all
21 pairs of the initial run (7.54 to 4.62 ms). The smaller differences
on the record filter and DOM tasks were less consistent. The new build
finished first in 12 and 13 of 21 pairs, respectively.
The screenshot task moved from 14.29 to 14.48 ms
in that run. Its small change reversed in the repeat, so we consider
the screenshot result inconclusive.

A separate [three-browser check](interpreter-trials.json) ran these tasks
21 times each with Goose Surf `3b59975`, Chromium 159 and Kitesurf. We
rotated the order and measured median elapsed time in milliseconds.

| Workload | Goose Surf | Chromium | Kitesurf |
|---|---:|---:|---:|
| Prime sieve and record scoring | 4.79 | 5.84 | 96.02 |
| Filter and sort records, update DOM rows | 5.72 | 6.19 | 144.96 |
| Build 500 rows, update layout and capture a PNG | 13.93 | 41.35 | 185.21 |

Machine load varied between runs. Compare browsers within each table.
These tasks exercise specific loops and page operations. They cannot
predict how an arbitrary JavaScript application will perform.

## Live animation capture

Run a 640 × 360 screencast with 48 moving cards and a changing progress
bar. After resizing each browser, the client waits for two animation
callbacks and checks the viewport before timing starts. This gives
the compositor a chance to paint at the new size. Otherwise Chromium
can send an initial 480 × 360 image from the previous surface.

The client acknowledges each image as it arrives. After stopping,
it decodes the PNGs, reads a ten-bit counter and verifies the bar width.
An unexpected image size or a counter that goes backward fails the run.
Only images with advancing counters count toward delivery. The report
separates the page’s callback rate from the client’s image rate. Gaps are
measured between successive distinct images at the client.

During the `addcda0` refresh, one attempt stopped at an out-of-order
frame 38. The original error did not identify the browser. The runner
now reports the browser, trial and preceding counter. The completed
comparison passed all five trials per browser. The earlier ordering
failure remains unexplained.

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
`cpuMs` by `distinct` before taking the median. See the [current results](../ROADMAP.md#live-capture-during-animation)
for delivery, CPU time and memory, or compare the [earlier run](live-capture.json).

### No-capture CPU controls

With the same browser paths, set `CAST_CLOCK_ONLY=1` and use the `stock`
target to test Goose and Chromium without reading back images. Use
`CAST_CLOCK_VARIANT=full` for the whole callback, `no-animation` to retain
the cards but skip starting their animations, and `no-flush` to keep
animations and style writes without synchronous geometry reads. Each
variant still checks the clock, callback count, and bar width (the
declared width, not the used width, in `no-flush`). Compare CPU time per
callback. These controls are not measurements of delivered frame cost.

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
live heap separately. To sample every 100 batches instead, use
`FRAME_HEAP_EVERY=100` with `FRAME_HEAP_MODE=normal` to observe without
forcing collection, or `FRAME_HEAP_MODE=forced` to force collection only
at the sample points. The report also includes whole-tree PSS before
opening the tab and 250 ms after closing it. Compare the same endpoints because caches fill
and empty during the run.

## Run the 24 tasks directly

To run the individual tasks directly, set the three browser paths and the
Kitesurf endpoint as in [the local benchmark](#benchmark-a-local-page),
then run the following from the project root.

```sh
export RUNS=12 CPU_TIME=1
for workload in script static resize dom app compute collation array collections \
  typedArrays typedInputs wasmValidation wasmDecode paint mixed layers effects \
  cards sparse separated masks children backdrop canvas
do
  node tools/bench-browser.mjs compare "$workload"
done
```

The README uses `script.total`, `script.pss` divided by 1,024,
`canvas.medianCaptureMs` and `paint.medianCaptureMs` from the per-browser
median records. Each chart starts at zero and scales the bars to the
largest value in that chart. [Earlier comparisons](current-measurements.json)
and [paired implementation trials](engine-comparisons.json) use separate
builds and machine loads.

## Starting a fresh browser

The [startup samples](local-workloads.json) use a fresh process for every page.
The timer covers the CDP connection, new page, `script` workload and
PNG transfer. Each Chromium launch has a fresh profile. Both browsers
can use files already cached in memory. The benchmark discards the first
run for each browser, rotates their order and closes each process before
starting the next one.

```sh
python3 tools/pack-assets.py out/assets out/packed
RUNS=12 KS_HOST=out/ks-serve KS_ENGINE=out/ks-engine KS_ASSETS=out/packed \
  CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs compare startup
```

For the [current measurements](#chart-data), leave `BASE_HOST`,
`BASE_ENGINE` and `BASE_ASSETS` unset. The [earlier startup comparison](first-png.json)
included a second Goose build. Kitesurf uses an existing WebSocket
endpoint and is omitted from the fresh launch measurement.

## Installed size and shared libraries

Use the compact build and a fresh destination. Put the unpacked
Chromium headless shell in its own directory so the count includes
only that distribution.

```sh
KS_COMPACT_HOST=1 bash build.sh --browser
python3 tools/pack-assets.py --runtime out packed
python3 tools/footprint.py packed --chromium /path/to/chrome-headless-shell \
  --kitesurf-image ghcr.io/cloudflare/kitesurf:latest
```

The measured build included the optional OpenH264 module. Set
`KS_VIDEO=1` to require it when reproducing this measurement.
The script counts bytes in ordinary files, including optional modules,
then adds each distinct external library reported by `ldd` once. The first
total covers libraries linked by the executables. The second includes
libraries linked by the optional modules. Each module adds only the
libraries still missing from the count, in alphabetical order. These
are file sizes. The PSS measurements above cover resident memory.

The optional `--kitesurf-image` uses an existing local Podman image. It
runs a read-only container with networking disabled, measures
`/opt/kitesurf` and `/usr/local/bin/workerd`, and resolves the executable's
linked libraries inside that image. To reproduce the [recorded sizes](runtime-size.json),
use the local image ID recorded there in place of the tag. The totals
exclude the container base, external fonts and drivers loaded on demand.
