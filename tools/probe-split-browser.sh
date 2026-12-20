#!/usr/bin/env bash
# Compile and inspect both native engines. Never start either output.
set -euo pipefail
cd "$(dirname "$0")/.."
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
timed() {
  local label=$1 start rc=0
  shift
  start=$(date +%s%3N)
  "$@" || rc=$?
  printf '%s\t%s\t%s ms\n' "$label" "$rc" "$(($(date +%s%3N) - start))"
  return "$rc"
}
uname -m
lscpu | grep -E '^(Model name|CPU\(s\)):'
clang --version
clang -O2 -w -fstack-protector-strong -fPIE -DKS_BROTLI -DKS_BROTLI_STREAM -c src/native/sandbox.c -o "$scratch/sandbox.o"
for version in 1 10; do
  goose=goose-to-wasm-v2026.6-$version-linux-x64
  if ((version == 1)); then
    digest=1f2dcceaa84f865474ee9132c1b1c127cf4fa4c28247e99399d32848ccf148d6
  else
    digest=b82c4d414c970dad8f34e13b17707ba4d6f62cafcc01210b85fed7e30bb405a3
  fi
  curl -fsSL --retry 2 "https://github.com/mewhhaha/goose-to-wasm/releases/download/v2026.6-$version/$goose.tar.gz" -o "$scratch/goose.tar.gz"
  printf '%s  %s\n' "$digest" "$scratch/goose.tar.gz" | sha256sum --check --
  tar -xf "$scratch/goose.tar.gz" -C "$scratch"
  dir="$scratch/$version"
  mkdir "$dir"
  timed "v$version/goose-to-c" timeout 240s "$scratch/$goose/bin/goosew" src/ks_engine.goose \
    --target native -O2 --stack-reserve 64G --c-split-dir "$dir" --c-units 12 -o "$dir/engine.c"
  (
    cd "$dir"
    mapfile -t units < manifest.txt
    test "${#units[@]}" -eq 14
    timed "v$version/clang" timeout 300s xargs -P 4 -n 1 clang -O2 -w -fstack-protector-strong -fPIE -c < manifest.txt
    timed "v$version/combine" clang -r "${units[@]/%.c/.o}" -o engine.o
    nm -u engine.o | awk '$2 ~ /^ks_/ {print $2}' | LC_ALL=C sort > imports.txt
    cat imports.txt
  )
  timed "v$version/native-link" clang -O2 -fstack-protector-strong -fPIE -pie -Wl,-s,-z,relro,-z,now \
    "$dir/engine.o" "$scratch/sandbox.o" src/native/prelude.c -o "$dir/ks-engine" -ldl -lm -lbrotlidec -lbrotlienc
  file "$dir/ks-engine"
  stat --format '%n %s bytes' "$dir/ks-engine"
done
diff -u "$scratch/1/imports.txt" "$scratch/10/imports.txt"
