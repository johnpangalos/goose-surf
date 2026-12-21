#!/bin/sh
# The acceptance suite every task's done check runs: build the browser, then check that it
# still produces the same output and passes the browser's own checks.
#   sh tests/acceptance/check.sh            build (split, ~1.5-4 min) and run everything (~2 min)
#   sh tests/acceptance/check.sh --no-build run against the current out/
# Each step prints PASS/ok lines; the first failure stops the script with its output.
set -e
cd "$(dirname "$0")/../.."
log=${TMPDIR:-/tmp}/bfw-acceptance-$$.log
step() {
  name=$1; shift
  start=$(date +%s)
  if "$@" > "$log" 2>&1; then
    echo "PASS $name ($(( $(date +%s) - start ))s)"
  else
    echo "FAIL $name ($(( $(date +%s) - start ))s):"; tail -n 40 "$log"; rm -f "$log"; exit 1
  fi
}
if [ "${1:-}" != --no-build ]; then
  step build env KS_SPLIT_BROWSER=1 KS_BROTLI=1 bash build.sh --browser
fi
export KITESURF_TEST_DEPS="$PWD/examples" KS_HOST=out/ks-serve
# Pixels, layout boxes and script results of 30 pages, against the baseline build.
step same-output node tests/acceptance/same-output.mjs
# Retained (incremental) paint against full redraws.
# Acid1, Acid2 and Acid3, offline: no subtest or pixel region worse than test/fixtures/acid/baseline.json.
step acid timeout 300 node test/acid.mjs
# Baseline web features (web-features 3.51.0): no check worse than test/fixtures/baseline/expected.json.
step baseline timeout 300 node test/baseline.mjs
step retained timeout 300 node test/retained.mjs
step gc timeout 120 python3 test-engine-gc.py
step target-start timeout 60 node test/target-start.mjs
# Each benchmark workload once: every one checks its own pixels, geometry or result hash.
bench() {
  for w in script static resize dom app compute collation array collections typedArrays typedInputs \
      wasmValidation wasmDecode paint mixed layers effects cards sparse separated masks children backdrop canvas; do
    RUNS=1 timeout 120 node tools/bench-browser.mjs goose "$w" > /dev/null || { echo "workload $w failed"; return 1; }
  done
}
step benchmark-checks bench
# The browser's Playwright feature checks on the native host (the ones that pass without
# Chromium or a WPT checkout).
step playwright-features timeout 400 node test/playwright-features.mjs $(cat tests/acceptance/features.txt)
rm -f "$log"
echo "PASS acceptance"
