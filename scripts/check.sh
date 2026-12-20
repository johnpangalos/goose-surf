#!/bin/sh
# The cheap checks brute-force-wall's Stop hook runs every time Claude tries to end a turn.
# Keep the whole script under about 2 minutes: it runs every turn. Slow suites belong in CI.
# A full browser build takes 1.5-5 minutes, so it is not here: a task's done check builds and
# runs the browser tests (tests/acceptance/). Any failure fails the script.
set -e
cd "$(dirname "$0")/.."
goose=toolchain/goose-to-wasm-v2026.6-1-linux-x64
# build.sh downloads the Goose compiler; reuse a copied or earlier download.
if [ ! -x "$goose/bin/goosew" ]; then
  if [ -f toolchain/goose.tar.gz ]; then tar -xf toolchain/goose.tar.gz -C toolchain
  else echo "no Goose compiler: run bash build.sh --browser once" >&2; exit 1; fi
fi
# Type-check every Goose program the browser build compiles (seconds, no C compile).
for program in ks_engine ks_host scene_host; do
  "$goose/bin/goosew" "src/$program.goose" --check
done
# The deterministic JavaScript regressions CI runs before it builds.
node test/performance-timeline.mjs
node test/event-dispatch-state.mjs
python3 tools/chromium-oracle-cache.py --self-test
