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
tar -xf toolchain/goose.tar.gz -C toolchain
if [[ "${1:-}" == --browser ]]; then
  KS_NATIVE_HOST=1
else
  fetch https://github.com/mewhhaha/wtime/releases/download/v0.9.1/wtime-aot-v0.9.1-x86_64-unknown-linux-gnu.tar.gz toolchain/wtime.tar.gz 8c4f8e95bf0f78bb029c8d222a513e21da64af9f2216b38e66eac3f39af6ead6
  mkdir -p toolchain/wtime
  tar -xf toolchain/wtime.tar.gz -C toolchain/wtime
  "toolchain/$goose/bin/goosew" src/utf8_chunks.goose --target wasm-direct --wasm-bundled-host --wasm-max-pages 4096 -O2 -o out/utf8_chunks.wasm
  toolchain/wtime/wtime-aot out/utf8_chunks.wasm --backend x64 -o out/utf8_chunks
  "toolchain/$goose/bin/goosew" src/browser.goose --target wasm-direct --wasm-bundled-host --wasm-max-pages 4096 -O2 -o out/kitesurf.wasm
  toolchain/wtime/wtime-aot out/kitesurf.wasm --backend x64 -o out/kitesurf
fi
# The browser: the engine and its script engine alone, compiled through C. The
# engine confines itself before it runs anything (src/native/sandbox.c).
cc="${CC:-clang}"
build_native() {
  "toolchain/$goose/bin/goosew" "src/$1.goose" --target native -O2 --stack-reserve 64G -o "out/$2.c"
  local -a opts=(-O2)
  if [[ "$1" == ks_host && "${KS_COMPACT_HOST:-0}" == 1 ]]; then
    opts=(-Os -ffunction-sections -fdata-sections -Wl,--gc-sections)
  fi
  "$cc" "${opts[@]}" -w -fstack-protector-strong -fPIE -pie -Wl,-s,-z,relro,-z,now "out/$2.c" "${@:3}" -o "out/$2.new" -lm
  mv "out/$2.new" "out/$2"
  rm "out/$2.c"
}
"toolchain/$goose/bin/goosew" src/ks_engine.goose --target native -O2 --stack-reserve 64G -o out/ks-engine.c
"$cc" -O2 -w -fstack-protector-strong -fPIE -c out/ks-engine.c -o out/ks-engine.o
"$cc" -O2 -w -fstack-protector-strong -fPIE -c src/native/sandbox.c -o out/ks-sandbox.o
rm out/ks-engine.c
link_engine() {
  "$cc" -O2 -fstack-protector-strong -fPIE -pie -Wl,-s,-z,relro,-z,now out/ks-engine.o out/ks-sandbox.o \
    src/native/prelude.c "$@" -o out/ks-engine.new -lm
}
link_engine
mv out/ks-engine.new out/ks-engine
if [[ "${1:-}" != --browser ]]; then build_native es_main es; fi
mkdir -p out/assets/fonts
# A client can request this standalone scene player through CDP.
"toolchain/$goose/bin/goosew" src/scene_host.goose --target wasm-direct --wasm-max-pages 2048 -O2 -o out/scene.wasm
python3 tools/scene-wasm.py out/scene.wasm out/assets/scene_host.wasm
cp fonts/*.ttf out/assets/fonts/
cp host/encoding-indexes.bin host/ENCODING-LICENSE out/assets/
cat src/web/*.js > out/assets/web.js
# Optional hint for the order of object allocations during page startup.
# Building elsewhere can still work if this kernel cannot run the engine.
if out/ks-engine --record-startup out/assets > out/assets/web.slots.new && [[ -s out/assets/web.slots.new ]]; then
  mv out/assets/web.slots.new out/assets/web.slots
else
  rm -f out/assets/web.slots.new out/assets/web.slots
  echo 'Skipping the optional startup allocation profile' >&2
fi
# Reuse the compiled object for the second link. If the build machine
# cannot run the engine or compress its image, keep the source loader.
rm -f out/assets/web.seal out/ks-prelude.h
if out/ks-engine --record-prelude out/assets > out/ks-prelude.raw && [[ -s out/ks-prelude.raw ]]; then
  python3 tools/pack-assets.py --embed out/assets out/ks-prelude.h < out/ks-prelude.raw
  if [[ -s out/ks-prelude.h ]]; then
    link_engine -DKS_PRELUDE_EMBEDDED -Iout
    mv out/ks-engine.new out/ks-engine
  fi
fi
rm -f out/ks-engine.o out/ks-sandbox.o out/ks-prelude.h out/ks-prelude.raw
cp src/editing/commands.js out/assets/editing.js

# Use the system HTTP/WebSocket implementation on supported Linux builds.
# KS_NATIVE_HOST=1 requires this target, 0 builds only the original targets.
if [[ "${KS_NATIVE_HOST:-auto}" != 0 ]]; then
  if command -v python3 >/dev/null && command -v pkg-config >/dev/null &&
      pkg-config --exists libsoup-3.0 json-c; then
    python3 tools/bundle-host.py > out/assets/host.js
    read -r -a host_flags <<< "$(pkg-config --cflags --libs libsoup-3.0 json-c)"
    # Avoid loading locale, font and crypto libraries on jobs that never
    # use them. The host resolves these modules beside its own executable.
    mkdir -p out/ks-modules
    build_service() {
      local name=$1 flag=$2 opt=-O2
      local module="out/ks-modules/$name.so"
      local -a libs
      shift 2
      if ! pkg-config --exists "$@"; then
        rm -f "$module"
        return
      fi
      read -r -a libs <<< "$(pkg-config --cflags --libs glib-2.0 "$@")"
      if [[ "${KS_COMPACT_HOST:-0}" == 1 ]]; then opt=-Os; fi
      "$cc" "$opt" -fstack-protector-strong -fPIC -shared -Wl,-s,-z,relro,-z,now,-z,defs \
        "src/native/$name.c" -o "$module.new" "${libs[@]}" -lm
      mv "$module.new" "$module"
      host_flags+=("-D$flag")
    }
    build_service font KS_FONTCONFIG fontconfig
    build_service crypto KS_CRYPTO libcrypto json-c
    build_service intl KS_ICU icu-i18n icu-uc json-c
    build_native ks_host ks-serve src/native/host.c "${host_flags[@]}" -ldl
  elif [[ "${KS_NATIVE_HOST:-auto}" == 1 ]]; then
    echo 'ks-serve needs Python 3, pkg-config, libsoup-3.0 and json-c development files' >&2
    exit 1
  else
    echo 'Skipping the optional native host (missing Python 3, pkg-config, libsoup-3.0 or json-c)' >&2
  fi
fi
