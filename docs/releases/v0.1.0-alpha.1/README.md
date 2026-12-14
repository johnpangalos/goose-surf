# Goose Surf v0.1.0-alpha.1

Use this alpha for testing **trusted local apps** and capturing screenshots
through Playwright or Puppeteer. Both packages passed **7 of 7 local apps**
and **231 of 231 browser feature checks**. Keep Chromium available for
cross-browser checks, especially for frames, service workers and automated input.

[Downloads](https://github.com/mewhhaha/goose-surf/releases/tag/v0.1.0-alpha.1) · [Metrics](metrics.json) · [Playwright gaps](playwright-remaining.tsv) · [Web platform gaps](wpt-remaining.tsv) · [Intl gaps](intl-remaining.tsv)

## What still needs work

| Area | Measured result | Remaining work |
| --- | --- | --- |
| Playwright on each native build | 2,319 passed out of 2,460 | 120 failures or timeouts and 21 skips. 22 misses among Kitesurf’s expected passes. |
| Web platform files | 11,442 / 12,862 (89.0%) | 1,420 did not pass on the first attempt. 44 misses among Kitesurf’s expected passes. |
| Selected Test262 internationalization cases | 1,279 / 1,353 | 66 reported missing `Temporal`. Eight other cases failed. |
| [CDP command inventory](https://github.com/mewhhaha/goose-surf/blob/v0.1.0-alpha.1/CDP.md) | 196 of 197 have handlers, including partial implementations | `Target.setRemoteLocations` is acknowledged without performing the operation. |
| Local performance | Fastest on 20 of 24 tasks and lowest memory on all 24 | Chromium led on four tasks and had shorter gaps between live images. |
| Public browsing | Local origin and resource limit checks passed | Isolation needs an independent review. Public destinations and untrusted pages remain out of scope. |

**Avoid Playwright trial actions.** In the upstream suite, a click with
`trial: true` fired a real click. Trial actions also changed checkbox state.
Other gaps include frame navigation, request interception and service workers.

**The web platform runner reported one crash.** The
[link error handler test](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/html/semantics/document-metadata/the-link-element/link-error-handler-triggers-abort-crash.html)
navigated to `about:blank` and the runner lost its JavaScript context.
The same file produced this result in the previous run. A browser process
exit has not been confirmed.

## What passed

Both x86-64 packages ran Contact Sheet, Photo archive, Flight log, Field
notebook, Run My Wasm validation, Share keyboard navigation and Rotary. The
checks exercised navigation, IndexedDB persistence across reloads, form
validation, keyboard input and WebGL 2. Each build produced 14 stable
screenshots. Stability is measured within each run. These app fixtures are
private and are excluded from the downloads.

On Linux x64 the three Playwright and three Puppeteer todo examples passed,
including form submission, screenshots and streamed PDF output. All 28
rendering suites passed. In a separate rendering check, **618 of 618 frames**
matched full redraws from Goose Surf. This measures incremental rendering
accuracy within Goose Surf.

With external networking disabled, recorded responses produced 20 YouTube
results and 90 Twitch categories at both checks. Twitch logged one worker
import error also seen in Chromium. Live browsing and video playback were
outside this test.

## Playwright

The same 2,460 cases ran against each host with four workers and a 30-second
timeout. The last column counts passes among the 1,884 cases Kitesurf
expects to pass. Skips are reported separately.

| Host | Passed | Failed | Timed out | Skipped | Shared passes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Linux x64 | 2,319 | 103 | 17 | 21 | 1,862 / 1,884 |
| Ubuntu 24.04 x64 | 2,319 | 103 | 17 | 21 | 1,862 / 1,884 |
| Development host on Node | 2,339 | 87 | 13 | 21 | 1,868 / 1,884 |

Both native builds produced the same result on every case. They passed
457 further cases marked failed or skipped in the pinned Kitesurf
expectations. The [case list](playwright-remaining.tsv) shows every
non-passing native case with its upstream expectation.

Of the **22 gaps** among expected passes, five involve trial actions,
five involve locator handlers and four concern accessibility snapshots.
The other eight cover navigation, waiting and compressed response sizes.

## Web platform

The [runner](https://github.com/mewhhaha/goose-surf/blob/v0.1.0-alpha.1/test/wpt-suite.mjs) used the packaged Linux page
engine with the Node host for local WPT routing. The selection comes from
[Kitesurf 7c050cb](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be/tests)
against [WPT ed5a113c6](https://github.com/web-platform-tests/wpt/tree/ed5a113c628a2fe255aad1861b2b6e6c230b1817).
It counts files, each of which can contain many assertions. The first run
used five workers and a 31-second limit per file.

| Passed | Failed | Timed out | Errors | Crashes | Shared passes |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 11,442 | 1,279 | 103 | 37 | 1 | 9,651 / 9,695 |

Of the **44 gaps** among expected passes, 39 failed, four reported errors
and one received the crash classification described above. Goose Surf
also passed 1,791 files outside the expected passes. The [gap list](wpt-remaining.tsv)
includes all 1,420 first-run misses and their upstream status. No results
were replaced by retries.

The largest groups of non-passing files indicate where more coverage would help.
Multiple files can share a cause.

| Directory | Files |
| --- | ---: |
| `fetch` | 117 |
| `html/semantics` | 117 |
| `editing` | 102 |
| `css/css-grid` | 87 |
| `wasm/jsapi` | 68 |

## Performance and size

The packed runtime uses **11.61 MiB** on Linux x64 and **11.54 MiB** on
Ubuntu 24.04. Those figures exclude the example, report and system libraries.
The following medians use the Linux x64 package on an AMD Ryzen 7 7800X3D.
The timer starts with a browser and page already open. Memory is measured
as proportional set size (PSS) across the browser process tree.
The benchmark refresh remeasured Goose Surf and reused 622 Chromium 159
and Kitesurf trials from a same-machine comparison on the same day.
Host load varies between runs. Small differences can change order.

| 500-row page with 20 updates and a PNG | Goose Surf | Chromium | Kitesurf |
| --- | ---: | ---: | ---: |
| Elapsed time, ms | 11.57 | 45.83 | 215.79 |
| Browser process tree PSS, MiB | 19.67 | 187.02 | 578.67 |

Chromium was faster on the following tasks. The difference is measured in
milliseconds per task, with 12 trials per browser.

| Task | Goose Surf | Chromium | Gap |
| --- | ---: | ---: | ---: |
| Filter and sort records, update DOM | 16.01 | 8.10 | 7.91 |
| Replace 500 DOM rows five times | 12.44 | 7.95 | 4.49 |
| Decode WebAssembly deltas including setup | 7.09 | 3.94 | 3.15 |
| Construct typed arrays | 5.08 | 4.73 | 0.35 |

Live animation capture used five trials with 180 callbacks each. The
longer gaps in Goose Surf matter for smooth playback. A paused animation
seek measures a different operation.

| Live capture | Goose Surf | Chromium | Kitesurf |
| --- | ---: | ---: | ---: |
| Distinct images per second | 63.35 | 60.06 | 62.50 |
| 95th percentile gap between images, ms | 20.39 | 17.69 | 17.98 |
| CPU time per distinct image, ms | 3.95 | 3.46 | 4.32 |

[Benchmark method and tables](https://github.com/mewhhaha/goose-surf/blob/c89baeedb65eec334c3ecdbde18db85e55aede70/docs/benchmarks.md#chart-data) · [Raw trials](https://github.com/mewhhaha/goose-surf/blob/c89baeedb65eec334c3ecdbde18db85e55aede70/docs/local-workloads.json) · [Runtime sizes](https://github.com/mewhhaha/goose-surf/blob/c89baeedb65eec334c3ecdbde18db85e55aede70/docs/runtime-size.json)

## Scope and versions

Both packages were built from [engine 803a908](https://github.com/mewhhaha/goose-surf/commit/803a908b232f339ab3584ef7609411fdf6ea630e)
with WebGL 2, Brotli and the compact native host enabled. The native
packages contain their own JavaScript engine. The Node host is a
development option. The tests use Playwright at `e3950d9c` with the Kitesurf
fixture and a selection of positive synchronous Test262 scripts at
`feba3add9`. These selections cover part of the standards and browser APIs.
