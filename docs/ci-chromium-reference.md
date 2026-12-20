# Cached Chromium reference reports

The [December 20 hosted run](https://github.com/mewhhaha/goose-surf/actions/runs/50624092961) spent roughly 58 seconds in the pinned Chromium WPT replay, 175 seconds building Goose, and more than three minutes in several runtime benchmarks. This change targets only the repeated Chromium replay. Its warm speedup depends on exact cache hits; it does not reuse performance data, screenshots, executables, or output from Goose.

- The identity includes the ordered case selection, browser version and binary checksum, WPT and Kitesurf commits, runner image and architecture, installed package versions, listed fonts, Node, harness sources and configuration.
- Only a full, manifest-verified Chromium result from the default branch can seed a cache entry. The default-branch workflow seeds on relevant input changes, or can be run manually. There are no prefix restores. A miss or invalid entry results in live tests.
- Timeouts, crashes, incomplete test files and non-FAIL subtest errors always run fresh. The job reports the seed run and exact reused and rerun counts. The fresh Node and native results still compare against the combined Chromium report.
- Live browser contracts, layout image comparisons, and all timings still run on the runner. This ensures calibrated checks and benchmarks are not silently replaced by older results.

The helper self-test checks exact hits, missing/malformed reports, changed keys, PR-like no-restore behavior, and mandatory reruns of unstable cases. To test a warm path end to end, use a default-branch seed and rerun an unchanged branch on the same runner image and reference key; compare the logged Chromium case counts and verify the full Goose output.

## Keep exploratory benchmarks off the merge path

The five longer runtime diagnostics now run on selected main updates or via
`runtime_benchmarks` on workflow dispatch. Every pull request still runs
engine collection guards, both Goose hosts, Chromium correctness checks,
the 387 decoration references, and the pixel-exact retained redraw checks.
Performance results always come from live matched runs when requested. The
separate Browser AOT build probe is not part of merge-gating correctness CI.
