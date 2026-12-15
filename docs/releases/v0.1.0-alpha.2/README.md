# Goose Surf v0.1.0-alpha.2

Both native packages passed **all seven trusted local app checks**. Each app
ran its original JavaScript, and both captures per app were stable. The
private fixtures and images stay outside the release. All 269 feature
checks passed on both packages and on the development host.

Use trusted local pages and clients only. Keep the CDP endpoint on loopback.
Public browsing and untrusted input remain outside this release.
The [independent isolation review](https://github.com/mewhhaha/goose-surf/issues/95) is still open.

[Download the packages](https://github.com/mewhhaha/goose-surf/releases/tag/v0.1.0-alpha.2) · [Quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.2/docs/releases/v0.1.0-alpha.2/PACKAGE.md) · [Measurements](metrics.json) · [Open work](https://github.com/mewhhaha/goose-surf/issues/1)

## Browser automation

Each host ran the same 2,460 Playwright cases and 422 Puppeteer results.
Skips count toward the totals. The Playwright columns are followed by the
Puppeteer columns.

| Host | PW pass | Fail | Timeout | Skip | Puppeteer pass | Fail | Skip |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Linux x64 | 2,433 | 9 | 0 | 18 | 384 | 12 | 26 |
| Ubuntu 24.04 x64 | 2,433 | 9 | 0 | 18 | 384 | 12 | 26 |
| Node 24.19.0 | 2,433 | 9 | 0 | 18 | 384 | 12 | 26 |

Both packages passed **1,884 of 1,884** cases Kitesurf expects to pass in
Playwright and 549 more. That is 114 more passes than alpha 1. The nine
remaining failures cover four file URL cases, three large uploads, navigation
replacement and a routed Referer header. See [all failures and skips](playwright-remaining.tsv).
The runner used four workers and a 30-second timeout. Its private fixture
copy now clears service workers along with local storage when it reuses a
context. A previous registration could otherwise control the next page
before the test began waiting for a controller change.

[Puppeteer results by case](puppeteer-results.tsv) include Chromium 159
using a fresh process per spec file. All 422 outcomes matched across the four runs. The suites used zero retries. The
circular handle, client redirect and late shadow root also failed in
Chromium. The network-disabled setup hook needs a separate Chrome 156
binary that was unavailable. That hook counts as a failure. See the
[client comparison](https://github.com/mewhhaha/goose-surf/issues/99) and [frame tracking](https://github.com/mewhhaha/goose-surf/issues/11).

## Web platform

The first run passed **12,470 of 12,862 files (97.0%)**,
including 9,672 of 9,695 Kitesurf expected passes.
The [remaining 392 files](wpt-remaining.tsv) include 332 failures,
50 timeouts, 10 errors and 0 reported crashes.
Compared with alpha 1, 1,051 previously non-passing files passed
and [the following 23 previous passes](wpt-regressions.tsv) did not. The largest remaining
group is editing. The full run used the Linux package's page engine and
Node 24.19.0 for local fixture routing, six workers, a 31-second timeout
and no retries. The machine was shared. Follow-up runs do not change these counts.

Of those 23 files, 13 URL tests passed with Node 26 and 7
other files passed on a targeted Node 24 run. Two opaque-response
tests for a missing MIME type still failed, as did a timer that took 5.7 ms
against a limit of 4 ms. The runner also flagged
three possible lost contexts. All three messages contain a page exception
in a history test and a path containing the word “contexts”.

Two changes from the earlier alpha 2 candidate affect the results.
The [HTTP cache](https://github.com/mewhhaha/goose-surf/issues/30) refetches a complete response when it
only has partial content. Combining bytes without a matching validator
could return content from different versions. The [stream implementation](https://github.com/mewhhaha/goose-surf/issues/33)
accepts primitive strings in `ReadableStream.from()`. The pinned tests
expect rejection. Each difference affects both a window and a worker file.

The [Linux native comparison](wpt-native.tsv) covered 329 HTTP files in
Web IDL, WAI-ARIA, CSS syntax and DOM nodes. The native host passed
325 and the Node baseline passed 325 on that selection.
The native runner uses loopback HTTP. It skipped one HTTPS fixture and
does not provide the WPT domain routing of the Node adapter.

The [URL comparison](url-results.tsv) uses the same engine for each host.
Of 62 files, the Linux package passed 59, Node 24.19.0 passed
48 and Node 26.14.0 passed 62. The remaining native
cases involve internationalized domain names. See [URL compatibility](https://github.com/mewhhaha/goose-surf/issues/35).

## Locales and rendering

The Linux build with ICU 78 passed **1,353 of 1,353** selected synchronous
[Test262 Intl scripts](intl-remaining.tsv), up from 1,279. Ubuntu with ICU 74
passed **1,349 of 1,353**. The [four Ubuntu differences](intl-ubuntu-remaining.tsv)
involve time-zone aliases, Garay numbering and compact en-IN notation.
[Locale compatibility](https://github.com/mewhhaha/goose-surf/issues/85) remains open.

The Linux run also passed all 28 rendering suites and all 618 comparisons
with full redraws. All 389 standalone JavaScript results matched Node.
Six upstream examples verified adding a todo, screenshots and PDF output.
Both packages passed checks for origin restrictions, resource limits,
worker lifetime and browser target handling.

## Performance and size

Goose Surf had the lowest median time on **11 of 24** local tasks
and the lowest proportional memory use on **24 of 24**.
Chromium and Kitesurf use previously recorded trials on the same machine. The machine ran other jobs during testing. A separate three-browser refresh stopped when a live capture returned a 480-pixel width instead of 640. We excluded that run. The [full benchmark
report](https://github.com/mewhhaha/goose-surf/blob/43a08b2dcdefae4f1a80a553c785725f84ed2a71/docs/benchmarks.md) includes load averages and slower
workloads. These are local results and depend on the task mix.

| Browser | Script to PNG | Browser PSS | Live FPS | 95th percentile frame gap | CPU per distinct frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Goose Surf | 66.87 ms | 24.09 MiB | 52.28 | 34.50 ms | 7.70 ms |
| Chromium 159 | 45.83 ms | 187.02 MiB | 60.06 | 17.69 ms | 3.46 ms |
| Kitesurf | 215.79 ms | 578.67 MiB | 62.50 | 17.98 ms | 4.32 ms |

The scripted page builds 500 rows, changes layout 20 times and captures
a PNG. The table excludes startup. A fresh Goose Surf process completing
the same task took 112.84 ms. Live capture is a separate workload.

We also rotated all three browsers through 12 trials each for the 500-row
page. Median times were 26.75 ms for Goose Surf, 106.67 ms for Chromium
and 426.67 ms for Kitesurf. The one-minute system load was 35.0 before
that comparison. Across the 24 tasks in the full benchmark report, the median load was 44.7 for Goose Surf and 10.1 for the
saved references. The change in ranking makes a general speed claim unreliable.
The [raw results](https://github.com/mewhhaha/goose-surf/blob/43a08b2dcdefae4f1a80a553c785725f84ed2a71/docs/local-workloads.json) include this separate
run under `scriptComparison`.

Installed runtime size was **12.52 MiB** on Linux and
**12.45 MiB** on Ubuntu. The Linux runtime plus all
linked service libraries measured **82.20 MiB**. These sizes exclude host
fonts, the example client and additional libraries loaded at runtime.

## Reproducing the results

Use the [engine source](https://github.com/mewhhaha/goose-surf/tree/b61013784b8b5ea46becdb610b2cfd4e9e19370b) and build with
`KS_COMPACT_HOST=1 KS_WEBGL2=1 KS_BROTLI=1 bash build.sh --browser`.
The [benchmark commit](https://github.com/mewhhaha/goose-surf/tree/43a08b2dcdefae4f1a80a553c785725f84ed2a71) contains the raw trials and charts.
The [suite manifest](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.2/test/scorecard-manifest.json) pins inputs and
patches. The Test262 revision identifies the vendored
`test262/vendor/test262` directory in the scriptw checkout. We checked
the revisions on the host before using those inputs in the offline
Ubuntu container, which has no Git executable. The [scorecard tool](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.2/tools/scorecard.mjs)
compares named results with the [alpha 1 baseline](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.2/docs/releases/v0.1.0-alpha.1).
