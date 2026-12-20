# Timing acceptance checks for #75

The [pinned WPT runner](../tools/check-timing.py) selects 14 of the 16
reported URLs. It checks file status, assertion totals, failure names,
coverage and zero retries. The [manual unload case](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/hr-time/unload-manual.html)
requires interaction with a separate window. That case and the isolated
attack fixture are excluded from all measured totals.

| Acceptance check | Evidence and supported scope |
| --- | --- |
| Preconditions, timestamps and clocks | `timingAcrossGlobals` checks a finite, stable time origin, monotonic timestamps across actual fetches and the corresponding JSON fields in a window and a dedicated worker. `liveNavigationTiming` checks ordered milestones on a retained entry. The isolated origin check requires HTTPS, COOP, COEP and an assertion of isolation. Native omits HTTPS and uses `localhost` for the worker hostname case check. Uppercasing a numeric address leaves it unchanged. |
| Entries, clearing and observers | `timingAcrossGlobals` fills a zero-sized resource buffer, grows it during the full event, leaves a second overflow unrecovered, clears it and records a third request. Both globals must report cumulative counts of 1, 2 and 2. Marks report zero. Clearing must not cause an empty buffered callback. Workers have no navigation entry. DNS, connection, request start and wire-size fields are zero on Goose. `resourceTiming` checks a linked stylesheet and fetch. The [deterministic test](../test/performance-timeline.mjs) covers FIFO recovery, reentrant handlers and the separate 250-entry limit. |
| Timer delays, unload order and timeouts | Separate timeout and interval files convert a delay of 2³² ms and fail if a 100 ms guard fires first. A third Web IDL timer fixture checks nested callback order. `frameHistoryEvents` checks that the old clock remains stable through beforeunload and pagehide, with pageswap in between and the new load last. This automated check does not cover the manual popup. The local test limit is 15 seconds per case. Pinned WPT uses 31 seconds per file. |

## Hosted evidence

[Actions 50622596837](https://github.com/mewhhaha/goose-surf/actions/runs/50622596837)
tested `4436069f1b0c44906994e706d3b1908ef4e52815` with the implementation
at `b621b8961d55e6f8505fc4fd885d0e005e24005d`. The recovered-entry test
failed against `e488a61b3176e988fda2adb475c02c8629804e4b` and passed
with the fix. All four browser fixtures passed on both Goose hosts
and Chromium 159.0.8154.6. WPT used revision
`ed5a113c628a2fe255aad1861b2b6e6c230b1817` with zero retries.

| Host | Files passed/run | Assertions passed/run | Omitted from the automated selection |
| --- | --- | --- | --- |
| Goose Node | 11/14 | 513/516 | None |
| Goose native | 10/13 | 512/515 | Isolated HTTPS origin |
| Chromium | 9/14 | 511/516 | None |

All three browsers report the same missing original definition of
`AudioWorkletGlobalScope` in high-resolution time (page and worker) and
navigation timing (page). The [partial definition](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/interfaces/hr-time.idl#L26)
depends on [Web Audio](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/interfaces/webaudio.idl#L616),
which neither [high-resolution time](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/hr-time/idlharness.any.js)
nor [navigation timing](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/navigation-timing/idlharness.window.js)
loads as a dependency. Chromium alone fails the `PerformanceEntry.id`
assertion in both timeline IDL files. All these failures are retained
in the totals. Each browser passed all ten dropped-entry assertions,
three worker case checks and three timer files.

## Reproduction

Use the [pinned checkouts](../test/scorecard-manifest.json) with `WPT_SRC`,
`KITESURF_SRC` and `CHROMIUM` set to their absolute locations. From a
built Linux checkout with example dependencies installed, run the following.

```bash
export KITESURF_TEST_DEPS="$PWD/examples"
node test/performance-timeline.mjs
checks=(liveNavigationTiming resourceTiming timingAcrossGlobals frameHistoryEvents)
KS_HOST= node test/playwright-features.mjs "${checks[@]}"
KS_HOST=out/ks-serve node test/playwright-features.mjs "${checks[@]}"
KS_HOST= node test/playwright-features.mjs --chromium "${checks[@]}"
python3 tools/check-timing.py out/timing-75
```

Use a fresh results directory for each run. The tool saves each host's
JSON and summary alongside the exact URL selection.

## Merge review

The main-baseline run repeats the page and worker checks, validating that the buffered delivery changes coexist with the newer navigation timing and debugger work in #126. The public clock, origin policy and overflow capacity remain unchanged; the three shared IDL dependency failures stay visible.

Recheck after the CSS anchor integration (`0bf3653`) with
unchanged resource limits. The earlier stacked run alone is not being used
to establish the final combined result.
