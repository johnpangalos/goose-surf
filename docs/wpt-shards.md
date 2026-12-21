# Offline WPT shard pilot

Run `python3 tools/test-wpt-shards.py -v` from the repository root.
The tests generate their own small manifest and inventory archive. No
browser, network access or CI job is needed.

For a reviewed HTML, CSS or SVG cohort, use the scorecard's pinned WPT v9
manifest and matching #201 inventory ZIP. The planner reads the WPT pin
from the audit notes and checks the URL fingerprint in `report/summary.txt`
and counts in `report/types.tsv` and `report/area.tsv`. Put the exact
root-relative URLs in a JSON array, preserving queries, fragments and
generated global variants. Use a new output directory.

```sh
python3 tools/wpt-shards.py plan MANIFEST.json selection.json shards --audit inventory.zip --size 25
python3 tools/wpt-shards.py verify MANIFEST.json selection.json shards --audit inventory.zip --size 25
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
