#!/usr/bin/env bash
# Compile-only comparison. Never load a candidate into the browser host:
# the existing engine binary retains all sandbox and native host contracts.
set -euo pipefail
cd "$(dirname "$0")/.."
probe="$(mktemp -d)"
trap 'rm -rf "$probe"' EXIT
outdir="$PWD/out/abi"
mkdir -p "$outdir"
log="$outdir/phases.tsv"
printf 'phase\tstatus\twall_ms\toutput_bytes\n' > "$log"
fetch() {
  local url="$1" path="$2" hash="$3"
  curl --fail --location --silent --show-error --retry 2 -o "$path" "$url"
  printf '%s  %s\n' "$hash" "$path" | sha256sum --check --
}
phase() {
  local name="$1" artifact="$2" start finish rc=0 bytes=0
  shift 2
  start="$(date +%s%3N)"
  timeout --kill-after=5s 240s "$@" || rc=$?
  finish="$(date +%s%3N)"
  if [[ -f "$artifact" ]]; then bytes="$(stat -c '%s' "$artifact")"; fi
  printf '%s\t%s\t%s\t%s\n' "$name" "$rc" "$((finish - start))" "$bytes" | tee -a "$log"
  return "$rc"
}
fetch https://github.com/mewhhaha/wtime/releases/download/v0.18.7/wtime-aot-v0.18.7-x86_64-unknown-linux-gnu.tar.gz "$probe/wtime.tar.gz" \
  3700b9b08061caa4aa81ff8b80c9a75598827f21278826553e76e0d3c1c8fe15
mkdir "$probe/wtime"
tar -xf "$probe/wtime.tar.gz" -C "$probe/wtime"
aot="$probe/wtime/wtime-aot"
git rev-parse HEAD
uname -m
lscpu | grep -E '^(Model name|CPU\(s\)):'
if [[ "$1" == fixtures ]]; then
  # No Surf compiler, Wasm or library is ever used in this job.
  python3 -u tools/browser-abi.py fixtures "$aot" "$probe"
  cc -std=c11 -O2 -Wall -Wextra -Werror -fstack-protector-strong -fPIE -pie -Wl,-z,relro,-z,now \
    tools/browser-abi-control.c "$probe/liblog_i64.so" -o "$probe/check-scalar"
  timeout 10s "$probe/check-scalar"
  exit 0
fi
test "$1" = surf
goose=goose-to-wasm-v2026.6-10-linux-x64
fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/v2026.6-10/$goose.tar.gz" "$probe/goose.tar.gz" \
  b82c4d414c970dad8f34e13b17707ba4d6f62cafcc01210b85fed7e30bb405a3
tar -xf "$probe/goose.tar.gz" -C "$probe"
wasm="$probe/browser-engine.wasm"
compiler="$probe/$goose/bin/goosew"
# Measure the newest compiler on the native path too as a stage control.
phase goose-latest-to-c "$probe/browser-engine.c" "$compiler" src/ks_engine.goose --target native \
  -O2 --stack-reserve 64G -o "$probe/browser-engine.c" || true
phase goose-latest-to-wasm "$wasm" "$compiler" src/ks_engine.goose --target wasm-direct \
  --wasm-memory64 --wasm-bundled-host --wasm-max-pages 262144 -O2 -o "$wasm"
test -s "$wasm"
python3 -u tools/browser-abi.py surf "$aot" "$probe" "$wasm" "$outdir"
