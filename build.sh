#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p toolchain out
goose=goose-to-wasm-v2026.6-1-linux-x64
fetch() {
  local url="$1" path="$2" digest="$3"
  if [[ ! -f "$path" ]]; then curl --fail --location --silent --show-error --output "$path" "$url"; fi
  printf '%s  %s\n' "$digest" "$path" | sha256sum --check --
}
fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/v2026.6-1/$goose.tar.gz" toolchain/goose.tar.gz 1f2dcceaa84f865474ee9132c1b1c127cf4fa4c28247e99399d32848ccf148d6
fetch https://github.com/mewhhaha/wtime/releases/download/v0.9.1/wtime-aot-v0.9.1-x86_64-unknown-linux-gnu.tar.gz toolchain/wtime.tar.gz 8c4f8e95bf0f78bb029c8d222a513e21da64af9f2216b38e66eac3f39af6ead6
tar -xf toolchain/goose.tar.gz -C toolchain
mkdir -p toolchain/wtime
tar -xf toolchain/wtime.tar.gz -C toolchain/wtime
"toolchain/$goose/bin/goosew" src/utf8_chunks.goose --target wasm-direct --wasm-bundled-host --wasm-max-pages 4096 -O2 -o out/utf8_chunks.wasm
toolchain/wtime/wtime-aot out/utf8_chunks.wasm --backend x64 -o out/utf8_chunks
"toolchain/$goose/bin/goosew" src/browser.goose --target wasm-direct --wasm-bundled-host --wasm-max-pages 4096 -O2 -o out/kitesurf.wasm
toolchain/wtime/wtime-aot out/kitesurf.wasm --backend x64 -o out/kitesurf
# The browser: the engine, what it reads at startup, and its script engine alone.
for part in ks_engine:ks-engine es_main:es; do
  "toolchain/$goose/bin/goosew" "src/${part%:*}.goose" --target wasm-direct --wasm-memory64 --wasm-bundled-host --wasm-max-pages 1048576 -O2 -o "out/${part#*:}.wasm"
  toolchain/wtime/wtime-aot "out/${part#*:}.wasm" --backend x64 -o "out/${part#*:}"
done
mkdir -p out/assets/fonts
cp fonts/*.ttf out/assets/fonts/
cat src/web/*.js > out/assets/web.js
