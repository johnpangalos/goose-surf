# Offline WPT shard pilot

Run `python3 tools/test-wpt-shards.py -v` from the repository root.
The tests generate their own small manifest and baseline. No
browser, network access or CI job is needed.

Use a clean WPT checkout at the revision in `test/scorecard-manifest.json`.
From the Surf root, set `WPT_SRC` to that checkout and generate the
official v9 manifest. Keep its original bytes, including whitespace.

```sh
here=$PWD
(cd "$WPT_SRC" && python3 wpt manifest --no-download -p "$here/MANIFEST.json" --tests-root "$PWD" --cache-root "$here/cache")
```

Both commands below require the scorecard revision and full manifest
SHA-256 in `tools/wpt-shards-baseline.json`. This file records the #201
audit's aggregate counts, runner URL fingerprint and historical run ID.
The planner also checks a digest of the per-type and per-area counts.
A changed manifest requires a separately reviewed baseline.

Put the exact root-relative HTML, CSS or SVG URLs in a JSON array,
preserving queries, fragments and generated global variants. Use a new
output directory.

```sh
python3 tools/wpt-shards.py plan MANIFEST.json selection.json shards --size 25
python3 tools/wpt-shards.py verify MANIFEST.json selection.json shards --size 25
```

Record the printed plan digest and the inputs for replay. Verification
rebuilds the plan, checks every file and requires each URL exactly once
per host across shards and deferrals. Each shard is a runner `TESTS`
array for one area, test type, global and protocol. Only window
testharness and reftest cases are planned. Native HTTPS and other
unavailable modes stay in the denominator with an explicit reason.
Keep the documented host routes, loading policy and runner settings.

The planner never executes cases. Every selected URL starts unrun on
each host, including deferred URLs. Historical receipt totals in
`baseline` cannot establish a current result. For later evidence,
retain first attempts separately from retries and distinguish passes,
failures, timeouts, harness errors, setup errors, skips, unsupported
cases and incomplete comparisons. A missing receipt stays unrun.
