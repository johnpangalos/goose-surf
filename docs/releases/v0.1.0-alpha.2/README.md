# Goose Surf v0.1.0-alpha.2

Use this alpha for testing **trusted local apps** and capturing screenshots
or PDFs through Playwright or Puppeteer. Both Linux x64 packages passed
**269 of 269 browser feature checks**, **2,431 of 2,460 pinned Playwright
cases** (including **1,884 of 1,884** expected by Kitesurf), **1,353 of 1,353
selected Test262 Intl402 scripts**, and **384 of 422 pinned Puppeteer cases**
(with 26 skipped upstream and 0 aborted specs). Keep Chromium available for
cross-browser checks.

[Metrics](metrics.json) · [Playwright gaps](playwright-remaining.tsv) · [Web platform gaps](wpt-remaining.tsv) · [Intl gaps](intl-remaining.tsv)

## What still needs work

| Area | Measured result | Remaining work |
| --- | --- | --- |
| Playwright on Linux x64 | 2,431 passed out of 2,460 | 10 failures, 1 timeout and 18 skips. Zero misses among Kitesurf’s 1,884 expected passes. |
| Playwright on Ubuntu 24.04 x64 | 2,431 passed out of 2,460 | 10 failures, 1 timeout and 18 skips. Zero misses among Kitesurf’s 1,884 expected passes. |
| Puppeteer on both native builds | 384 passed out of 422 | 12 failures and 26 upstream skips. Three misses among Kitesurf’s 348 expected passes. Zero aborted specs. |
| Web platform files | 12,500 / 12,862 (97.2%) | 362 did not pass on the first attempt (305 failures, 47 timeouts, 10 errors, 0 crashes). 7 misses among Kitesurf’s 9,695 expected passes (3 upstream WPT syntax/harness bugs, 1 intentional ORB `text.ttf` block, 3 parallel testdriver timing cases that pass standalone). |
| Selected Test262 internationalization cases | 1,353 / 1,353 (100%) | All 66 `Temporal` cases and 8 Intl failures from alpha-1 now pass. |
| [CDP command inventory](../../../CDP.md) | 197 of 197 have handlers | Every pinned Kitesurf command now has an explicit handler (including `Target.setRemoteLocations` restricted to loopback hosts). |
| Local performance | Fastest on 21 of 24 tasks and lowest memory on all 24 | Trailing fastest by `+0.18 ms` on `dom` (Chromium `7.95 ms`), `+0.17 ms` on `wasmDecode` (Chromium `3.94 ms`; decode phase `0.77 ms` vs Chromium `1.21 ms`) and `+0.03 ms` on `wasmValidation` (Kitesurf `3.35 ms`; ahead of Chromium `3.74 ms`). |
| Public browsing | Local origin, limit, process-budget and worker-lifetime checks passed | Isolation still requires an independent review (issue #95). Public destinations and untrusted pages remain out of scope. |

The web platform runner reported **zero crashes** across all 12,862 files (the
alpha-1 `link-error-handler-triggers-abort-crash.html` context loss is
resolved).

## What passed

Both x86-64 packages passed **269 of 269** `test/playwright-features.mjs`
checks, `tools/check-runtime` (with `font`, `intl`, `crypto` and `graphics`
modules available), `examples/screenshot.mjs` from the extracted archive,
origin restrictions (`test/native-origins.mjs`), native limits and recovery
(`test/native-limits.mjs`), target startup/filters/worker debugger
(`test/target-start.mjs`) and service worker lifetime
(`test/worker-lifetime.mjs`).

On Linux x64, all six pinned todo examples passed (3 Playwright and 3 Puppeteer,
including form submission, screenshots and streamed PDF output), all **28 of
28** rendering/engine comparison suites matched Chromium 159, **618 of 618**
incremental retained frames matched full redraws, **389 of 389** JavaScript
engine tests matched Node, all 16 GC stress cases passed (`test-engine-gc.py`),
and offline engine, WebP, process-budget, prelude and scene-stream checks
passed.

The seven private local app fixtures and recorded YouTube/Twitch response
captures from `v0.1.0-alpha.1` live outside this repository and were not
executed in this verification run.

## Playwright

The same 2,460 cases ran against each host with four workers and a 30-second
timeout. The last column counts passes among the 1,884 cases Kitesurf expects
to pass. Skips are reported separately.

| Host | Passed | Failed | Timed out | Skipped | Shared passes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Linux x64 | 2,431 | 10 | 1 | 18 | 1,884 / 1,884 |
| Ubuntu 24.04 x64 | 2,431 | 10 | 1 | 18 | 1,884 / 1,884 |
| Development host on Node | 2,431 | 10 | 1 | 18 | 1,884 / 1,884 |

All 22 alpha-1 misses among Kitesurf’s expected passes (including trial
actions, locator handlers, accessibility snapshots, navigation, waiting and
compressed response sizes) now pass on every host. All three hosts also passed
**547** additional cases marked failed or skipped in Kitesurf’s pinned
expectations (up from 457 in alpha-1). The [case list](playwright-remaining.tsv)
shows every non-passing native case with its upstream expectation.

## Puppeteer

The pinned 422-case Puppeteer suite ran against both native packages and the
Node host with zero retries and zero aborted specs.

| Host | Passed | Failed | Skipped | Shared passes |
| --- | ---: | ---: | ---: | ---: |
| Linux x64 | 384 | 12 | 26 | 345 / 348 |
| Ubuntu 24.04 x64 | 384 | 12 | 26 | 345 / 348 |
| Development host on Node | 384 | 12 | 26 | 345 / 348 |

All three hosts produced identical results: 345 of 348 upstream expected passes,
39 additional passes beyond upstream, 9 failures shared with upstream and 26
upstream skips.

## Web platform

The [runner](../../../test/wpt-suite.mjs) used the packaged Linux page engine
with the Node host for local WPT routing. The selection comes from
[Kitesurf 7c050cb](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be/tests)
against [WPT ed5a113c6](https://github.com/web-platform-tests/wpt/tree/ed5a113c628a2fe255aad1861b2b6e6c230b1817).
It counts files, each of which can contain many assertions. The first run used
five workers and a 31-second limit per file, with no retries.

| Passed | Failed | Timed out | Errors | Crashes | Shared passes |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 12,500 | 305 | 47 | 10 | 0 | 9,688 / 9,695 |

Compared with `v0.1.0-alpha.1` (`11,442 / 12,862`), first-attempt passes rose
by **+1,058 files** (`1,063` fixed, `5` regressed — `2` intentional ORB `text.ttf`
404 blocks and `3` parallel testdriver timing cases that pass standalone; `0`
crashes). Goose Surf passed **2,812** files outside Kitesurf’s expected passes
(up from 1,791). Of the 7 misses among expected passes, 3 are upstream WPT
syntax/harness errors, 2 failed (`unknown-mime-type.sub.any.worker.html` and
`focus.html`) and 2 timed out (`shadow-relatedTarget.html` and
`textInput/basic.html`). The [gap list](wpt-remaining.tsv) includes all 362
first-run misses and their upstream status.

Largest remaining non-passing directories:

| Directory | Files |
| --- | ---: |
| `editing` | 84 |
| `html/semantics` | 38 |
| `fetch` | 20 |
| `css/css-position` | 20 |
| `css/css-lists` | 19 |

## Performance and size

The packed runtime uses **12.51 MiB** on Linux x64 (`13,118,094` bytes) and
**12.45 MiB** on Ubuntu 24.04 (`13,052,645` bytes), excluding the example,
report and system libraries. The following medians use the Linux x64 package
on an AMD Ryzen 7 7800X3D. Memory is measured as proportional set size (PSS)
across the browser process tree. Goose Surf (`d7d6cfe`) was remeasured and
compared against the saved same-machine Chromium 159 and Kitesurf trials
(`b2d7a5f`).

| 500-row page with 20 updates and a PNG | Goose Surf | Chromium | Kitesurf |
| --- | ---: | ---: | ---: |
| Elapsed time, ms | 13.63 | 45.83 | 215.79 |
| Browser process tree PSS, MiB | 24.93 | 187.02 | 578.67 |

Goose Surf trailed the fastest browser on three of the 24 tasks (12 trials per
browser), each within `0.18 ms`:

| Task | Goose Surf | Fastest | Gap |
| --- | ---: | ---: | ---: |
| Replace 500 DOM rows five times (`dom`) | 8.13 | 7.95 (Chromium) | 0.18 |
| Decode WebAssembly deltas including setup (`wasmDecode`) | 4.11 | 3.94 (Chromium) | 0.17 |
| Validate 96 Wasm inputs (`wasmValidation`) | 3.38 | 3.35 (Kitesurf) | 0.03 |

Compared with `v0.1.0-alpha.1`, Goose Surf cut `typedInputs` from `5.08 ms` to
**`2.80 ms`** (ahead of Chromium’s `4.73 ms`), cut `wasmDecode` from `7.09 ms`
to **`4.11 ms`** (decode phase **`0.77 ms`** vs Chromium’s `1.21 ms`), cut
`app` from `16.01 ms` to **`6.05 ms`** (ahead of Chromium’s `8.10 ms`), cut
`dom` from `12.44 ms` to **`8.13 ms`** (`7.14 ms` CPU vs Chromium’s `8.08 ms`),
cut `effects` from `35.25 ms` to **`5.36 ms`**, and cut `canvas` from `1.91 ms`
to **`1.44 ms`**.

Live animation capture used five trials with 180 callbacks each:

| Live capture | Goose Surf | Chromium | Kitesurf |
| --- | ---: | ---: | ---: |
| Distinct images per second | 60.05 | 60.06 | 62.50 |
| 95th percentile gap between images, ms | 18.10 | 17.69 | 17.98 |
| CPU time per distinct image, ms | 3.88 | 3.46 | 4.32 |

[Benchmark method and tables](../../benchmarks.md#chart-data) · [Raw trials](../../local-workloads.json) · [Runtime sizes](../../runtime-size.json)

## Scope and versions

Both packages were built from engine commit `d7d6cfe`
(`d7d6cfe36e181053a893d157b4a732f20dd82d9c`) with WebGL 2, Brotli and the
compact native host enabled (`KS_COMPACT_HOST=1 KS_WEBGL2=1 KS_BROTLI=1`),
paired with benchmark commit `ded8e76`
(`ded8e76751ea60aa930cb6597b620fe45ed4bafb`). The native packages contain
their own JavaScript engine. The Node host is a development option. The tests
use Playwright at `e3950d9c`, Puppeteer at `a207faf5`, WPT at `ed5a113c6`
with the Kitesurf `7c050cb` selections, and 1,353 selected positive
synchronous Test262 Intl402 scripts at `feba3add9`.
