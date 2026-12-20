#!/usr/bin/env bash
# Compare clean builds at the same revision on one runner. Never share build
# outputs, prelude recordings, or timings between trials.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-serial-first}" in
  serial-first) order=(0 1) ;;
  parallel-first) order=(1 0) ;;
  *) echo "usage: $0 [serial-first|parallel-first]" >&2; exit 2 ;;
esac
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
git rev-parse HEAD
uname -m
lscpu | grep -E '^(Model name|CPU\(s\)):'
"${CC:-clang}" --version
git archive HEAD > "$scratch/source.tar"
for mode in "${order[@]}"; do
  mkdir "$scratch/$mode"
  tar -xf "$scratch/source.tar" -C "$scratch/$mode"
  (
    cd "$scratch/$mode"
    start="$(date +%s%3N)"
    KS_BUILD_TIMINGS=1 KS_PARALLEL_BROWSER="$mode" bash build.sh --browser
    end="$(date +%s%3N)"
    printf 'KS_PARALLEL_BROWSER=%s wall_ms=%s\n' "$mode" "$((end - start))"
    test -x out/ks-engine
    test -x out/ks-serve
    test -s out/assets/web.seal
    test -s out/assets/host.seal
    find out -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > "$scratch/$mode.sha256"
    grep -E '  out/(ks-engine|ks-serve)$' "$scratch/$mode.sha256"
  )
done
diff -u "$scratch/0.sha256" "$scratch/1.sha256"
echo "All $(wc -l < "$scratch/0.sha256") browser output files are byte-identical."
