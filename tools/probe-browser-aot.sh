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
pinned=goose-to-wasm-v2026.6-1-linux-x64
fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/v2026.6-1/$pinned.tar.gz" "$probe/pinned.tar.gz" \
  1f2dcceaa84f865474ee9132c1b1c127cf4fa4c28247e99399d32848ccf148d6
tar -xf "$probe/pinned.tar.gz" -C "$probe"
goose=goose-to-wasm-v2026.6-10-linux-x64
fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/v2026.6-10/$goose.tar.gz" "$probe/goose.tar.gz" \
  b82c4d414c970dad8f34e13b17707ba4d6f62cafcc01210b85fed7e30bb405a3
fetch https://github.com/mewhhaha/wtime/releases/download/v0.18.4/wtime-aot-v0.18.4-x86_64-unknown-linux-gnu.tar.gz "$probe/wtime.tar.gz" \
  ba500fc871c266666832b08ac325ab6297c5c53a407a7fda4908eeb366d796ad
mkdir "$probe/wtime"
tar -xf "$probe/goose.tar.gz" -C "$probe"
tar -xf "$probe/wtime.tar.gz" -C "$probe/wtime"
aot="$probe/wtime/wtime-aot"
# Compare identical inputs and flags. Keep each artifact in its own path;
# inventory the unresolved ABI statically, without loading candidate code.
status=0
for version in pinned latest; do
  compiler="$probe/$goose/bin/goosew"
  if [[ $version == pinned ]]; then compiler="$probe/$pinned/bin/goosew"; fi
  prefix="$probe/$version"
  phase "goose-$version-to-c" "$prefix.c" "$compiler" src/ks_engine.goose --target native \
    -O2 --stack-reserve 64G -o "$prefix.c" || status=$?
  if ! test -s "$prefix.c" && [[ $status == 0 ]]; then status=1; fi
  phase "goose-$version-to-wasm" "$prefix.wasm" "$compiler" src/ks_engine.goose --target wasm-direct \
    --wasm-memory64 --wasm-bundled-host --wasm-max-pages 262144 -O2 -o "$prefix.wasm" || { status=$?; continue; }
  test -s "$prefix.wasm"
  if command -v wasm-objdump >/dev/null; then
    wasm-objdump -x "$prefix.wasm" | awk '/^Import\[/{show=1} /^Function\[/{show=0} show'
  fi
  for format in elf so; do
    flags=(--backend x64)
    if [[ $format == so ]]; then flags+=(--cdylib); fi
    phase "wtime-$version-$format" "$prefix.$format" "$aot" "$prefix.wasm" "${flags[@]}" -o "$prefix.$format" || { status=$?; continue; }
    test -s "$prefix.$format"
    file "$prefix.$format"
  done
done
echo "Compile-only probe complete. No candidate was loaded or run."
exit "$status"
