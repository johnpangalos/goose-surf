# Offline Test262 wrapper pilot

This tool maps six reviewed URLs out of the 53,858 Test262 URLs in the pinned
WPT manifest. It reads metadata and existing Surf reports. It runs no browser
or test source and leaves the separate Scriptw Intl scorecard untouched.

## Reproduce the selection

Run the synthetic checks with `node --test tools/test-wpt-test262.mjs`.
For the real mapping, use Node 24.2 or later, Git and the WPT Python environment
with PyYAML. Set `WPT_SRC` and `KITESURF_SRC` to clean checkouts at the
scorecard revisions. Set `MANIFEST` to the full v9 inventory generated as
in [the shard guide](wpt-shards.md), outside the Surf source tree.

```sh
mkdir -p out
node tools/wpt-test262.mjs --map "$MANIFEST" > out/map.json
node tools/wpt-test262.mjs --tests "$MANIFEST" > out/tests.json
```

Both commands verify the WPT revision and exact manifest SHA-256 against
`tools/wpt-shards-baseline.json`, check the upstream suite inputs and read
Test262 revision `2e58f87d8350ad51224617a041c6e041d52f8444` from WPT.
The six-URL array including its final newline has SHA-256
`dad0c29941c8a8a30bf14502925f8bad795488281c75235922048d936003daa0`.
Join on `(wpt, type, url)` with the entire generated URL. Keep the source
blob, flags, mode, features, includes and negative metadata. Selection alone
adds zero executions. The other 53,852 URLs remain outside this pilot.

## Check an existing run

Use the clean Surf checkout and the exact built files from the measured run.
The directory must contain the original `tests.json` and a subdirectory per
host containing `results.json`, `summary.json`, `raw.json` (the unmodified
HTTP report) and `exit-code` from `test/wpt-suite.mjs --list --fresh-context`.
Keep outputs under ignored `out/` or outside the checkout.

```sh
node tools/wpt-test262.mjs --receipt "$MANIFEST" node "$EVIDENCE" > out/node-receipt.json
node tools/wpt-test262.mjs --receipt "$MANIFEST" native "$EVIDENCE" > out/native-receipt.json
```

Each receipt binds the requested host, current commit and tree, engine, optional
engine library and host hashes, plus hashes of the five input files. Preserve
the job ID and build provenance alongside the receipt. The CLI requires the
matching source and build even for old reports. It checks the single-worker,
31-second first attempt, fresh contexts, host routing, exact coverage and
agreement between raw subtests, results, totals and exit status. A valid
receipt may contain failures. Keep the original exit code. Missing, truncated
or inconsistent reports cannot produce a receipt.

`counts` records official outer outcomes for the six URLs per host.
`evidenceCounts` separates the expected single outer `Test` from missing or
incomplete harnesses and unexpected subtests. An outer failure alone cannot
distinguish setup from language behavior. Even an outer pass leaves the
inner exception phase unknown and type unobserved. The invalid NumberFormat
option case checks its exception internally. Its expected outcome is normal
completion.

## Historical evidence

| Focused run | Surf source | Node host | Native host |
| --- | --- | ---: | ---: |
| [50860726850](https://github.com/mewhhaha/goose-surf/actions/runs/50860726850) | `00e8c274` | 5/6 | 5/6 |
| [50863692365](https://github.com/mewhhaha/goose-surf/actions/runs/50863692365) | `3656f3e7` | 6/6 | 6/6 |

Only the strict `with` wrapper changed outcome. On both hosts the second run's
separate `strictWith` control observed a compile-time `SyntaxError`, no script
created and zero strict or module body effects. Its sloppy control reached 8.
Those measurements apply to that control only. Neither wrapper receipt proves
the expected parse or runtime phase, and historical runs give no current
build credit.
