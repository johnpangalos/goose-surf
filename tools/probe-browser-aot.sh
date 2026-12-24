#!/usr/bin/env bash
# Compile-only comparison. Never load a candidate into the browser host:
# the existing engine binary retains all sandbox and native host contracts.
set -euo pipefail
cd "$(dirname "$0")/.."
probe="$(mktemp -d)"
trap 'rm -rf "$probe"' EXIT
outdir="${1:-out/pr-wpt}"
mkdir -p "$outdir"
log="$outdir/browser-aot-probe.tsv"
printf 'phase\tstatus\twall_ms\toutput_bytes\n' > "$log"
source tools/toolchain.sh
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
install_goosew "$probe"
install_wtime "$probe"
wasm="$probe/browser-engine.wasm"
elf="$probe/engine.so"
compiler="$probe/$goose/bin/goosew"
aot="$probe/wtime-$wtime_version/wtime-aot"
# Measure the newest compiler on the native path too as a stage control.
phase goose-latest-to-c "$probe/browser-engine.c" "$compiler" src/ks_engine.goose --target native \
  -O2 --stack-reserve 64G -o "$probe/browser-engine.c" || true
python3 -B tools/check-aot.py profile > "$probe/engine.regions"
phase goose-latest-to-wasm "$wasm" "$compiler" src/ks_engine.goose --target wasm-direct \
  --wasm-memory64 --wasm-bundled-host --wasm-max-pages 1048576 --wasm-region-profile "$probe/engine.regions" -O2 -o "$wasm"
test -s "$wasm"
phase wtime-aot-elf "$elf" "$aot" "$wasm" --backend x64 --target-cpu x86-64-v3 --cdylib --typed-callbacks -o "$elf"
test -s "$elf"
file "$elf"
echo 'Compile probe succeeded. The candidate was not run and is not approved to replace the sandboxed engine.'
