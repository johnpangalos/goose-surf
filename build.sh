#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
backend="${KS_ENGINE_BACKEND-clang}"
case "$backend" in
  clang) ;;
  aot)
    if [[ ${1:-} != --browser || ${KS_PGO:-0} == 1 || $(uname -sm) != 'Linux x86_64' ]]; then
      echo 'AOT requires --browser on Linux x86-64 without KS_PGO=1' >&2
      exit 1
    fi
    ;;
  *) echo 'KS_ENGINE_BACKEND must be clang or aot' >&2; exit 1 ;;
esac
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
# Both backends link the original sandbox constructor and startup decoder.
echo "Browser engine backend: $backend"
cc="${CC:-clang}"
build_phase() {
  local label="$1" start end rc=0
  shift
  if [[ "${KS_BUILD_TIMINGS:-0}" != 1 ]]; then "$@"; return; fi
  start="$(date +%s%3N)"
  "$@" || rc=$?
  end="$(date +%s%3N)"
  printf 'build phase %s: %s ms (exit %s)\n' "$label" "$((end - start))" "$rc" >&2
  return "$rc"
}
# The hosted browser job has four CPUs. Ask Goose to split just the two
# native objects and preserve manifest order when combining the parts.
split_browser=0
if [[ "${1:-}" == --browser && "${KS_SPLIT_BROWSER:-0}" == 1 && "${KS_PGO:-0}" != 1 ]]; then
  split_browser=1
fi
compile_split() (
  local source=$1 binary=$2 units=12 dir
  shift 2
  if [[ $binary == ks-serve ]]; then units=8; fi
  dir="$(mktemp -d "$PWD/out/$binary.XXXXXXXX")"
  trap 'rm -rf -- "$dir"' EXIT
  build_phase "goose-to-c/$binary" "toolchain/$goose/bin/goosew" "src/$source.goose" --target native -O2 --stack-reserve 64G \
    --c-split-dir "$dir" --c-units "$units" -o "$dir/$binary.c"
  cd "$dir"
  # The compiler lists runtime.c and unit-entry.c before the numbered units.
  local -a files
  mapfile -t files < manifest.txt
  (( ${#files[@]} == units + 2 ))
  build_phase "clang-object/$binary" xargs -P 4 -n 1 "$cc" "$@" -w -fstack-protector-strong -fPIE -c < manifest.txt
  build_phase "combine/$binary" "$cc" -r "${files[@]/%.c/.o}" -o "../$binary.o"
)
compile_native() {
  if (( split_browser )); then compile_split "$@"; return; fi
  local source=$1 binary=$2
  shift 2
  build_phase "goose-to-c/$binary" "toolchain/$goose/bin/goosew" "src/$source.goose" --target native -O2 --stack-reserve 64G -o "out/$binary.c"
  build_phase "clang-object/$binary" "$cc" "$@" -w -fstack-protector-strong -fPIE -c "out/$binary.c" -o "out/$binary.o"
  rm "out/$binary.c"
}
compile_aot() {
  local dir=toolchain/wtime-0.18.21 rev=887beeb6a6188c3a74da523b608930b897b1fa35
  local host="$dir/surf-host.c"
  mkdir -p "$dir"
  fetch https://github.com/mewhhaha/wtime/releases/download/v0.18.21/wtime-aot-v0.18.21-x86_64-unknown-linux-gnu.tar.gz \
    "$dir/compiler.tar.gz" 757a72cb681f0adce8c250e70b7261c846803252e5706c0df805ec17ee0b5c26
  tar -xzf "$dir/compiler.tar.gz" -C "$dir" wtime-aot
  echo "34010ff2ae3d1723630827daa98ace141c90f2d5ba25fbbb1c453cd2ce0ae6c4  $dir/wtime-aot" | sha256sum --check --
  fetch "https://raw.githubusercontent.com/mewhhaha/wtime/$rev/tests/fixtures/aot/surf-host.c" \
    "$host" 2c0d2954dff9a00dd94720e5712575969bb99b64d0a3ef7bfa14ee73f55ff0cc

  python3 -B tools/check-aot.py profile > out/engine.regions
  build_phase goose-to-wasm/ks-engine "toolchain/$goose/bin/goosew" src/ks_engine.goose \
    --target wasm-direct --wasm-memory64 --wasm-bundled-host --wasm-max-pages 262144 \
    --wasm-region-profile out/engine.regions -O2 -o out/engine.wasm
  build_phase verify/wasm python3 -B tools/check-aot.py wasm "$host"
  # CI shares engine.so across runners. A native target can require AVX-512.
  build_phase wtime-aot/ks-engine "$dir/wtime-aot" out/engine.wasm --backend x64 \
    --target-cpu x86-64-v3 --cdylib --typed-callbacks -o out/engine.so
  build_phase verify/library python3 -B tools/check-aot.py library "$host"
  rm out/engine.wasm out/engine.regions
  build_phase clang-object/typed-host "$cc" -O2 -fstack-protector-strong -fPIE \
    -c "$host" -o out/ks-engine.o
}
# The second link reuses the compiled objects. If the build machine
# cannot run the program or compress its image, keep the source loader.
embed_program() {
  local binary=$1 asset=$2 record=$3 pack=$4 link=$5
  rm -f "out/assets/$asset.seal" out/ks-prelude.h
  if "out/$binary" "$record" out/assets > out/ks-prelude.raw && [[ -s out/ks-prelude.raw ]]; then
    python3 tools/pack-assets.py "$pack" out/assets out/ks-prelude.h < out/ks-prelude.raw
    if [[ -s out/ks-prelude.h ]]; then
      "$link" -DKS_PRELUDE_EMBEDDED -Iout
      mv "out/$binary.new" "out/$binary"
    fi
  fi
  if [[ $backend == aot && ! -s out/assets/$asset.seal ]]; then
    echo "AOT requires embedded $asset startup data and liblz4" >&2
    exit 1
  fi
  rm -f "out/$binary.o" out/ks-prelude.h out/ks-prelude.raw
}
font_cflags=()
font_libs=()
if [[ "${KS_BROTLI:-auto}" != 0 ]] && command -v pkg-config >/dev/null && pkg-config --exists libbrotlidec; then
  read -r -a font_cflags <<< "$(pkg-config --cflags libbrotlidec)"
  read -r -a font_libs <<< "$(pkg-config --libs libbrotlidec)"
  font_cflags+=(-DKS_BROTLI)
  if pkg-config --exists libbrotlienc; then
    read -r -a br_cflags <<< "$(pkg-config --cflags libbrotlienc)"
    read -r -a br_libs <<< "$(pkg-config --libs libbrotlienc)"
    font_cflags+=(-DKS_BROTLI_STREAM "${br_cflags[@]}")
    font_libs+=("${br_libs[@]}")
  fi
elif [[ "${KS_BROTLI:-auto}" == 1 ]]; then
  echo 'KS_BROTLI=1 requires libbrotlidec development files' >&2
  exit 1
fi
"$cc" "${font_cflags[@]}" -O2 -w -fstack-protector-strong -fPIE -c src/native/sandbox.c -o out/ks-sandbox.o
mkdir -p out/assets/fonts
# A client can request this standalone scene player through CDP.
build_phase "goose-to-wasm/scene" "toolchain/$goose/bin/goosew" src/scene_host.goose --target wasm-direct --wasm-max-pages 2048 -O2 -o out/scene.wasm
python3 tools/scene-wasm.py out/scene.wasm out/assets/scene_host.wasm
cp fonts/*.ttf out/assets/fonts/
cp host/encoding-indexes.bin host/ENCODING-LICENSE host/UNICODE-LICENSE out/assets/
# The standalone engine uses the same cache operations as the host.
sed 's/^export //' host/cache-store.mjs > out/assets/web.js
cat src/web/*.js >> out/assets/web.js
engine_ld=()
engine_libs=()
if [[ $backend == aot ]]; then
  rm -f out/ks-engine out/engine.so
  compile_aot
  engine_ld=(-fuse-ld=bfd -Wl,-Map=out/engine.map -Wl,-rpath,'$ORIGIN')
  engine_libs=(-Lout -l:engine.so)
elif [[ "${KS_PGO:-0}" == 1 ]]; then
  source tools/profile/engine.sh
  train_engine
  engine_ld=(-Wl,--gc-sections,--as-needed)
  if command -v ld.lld >/dev/null; then engine_ld+=(-fuse-ld=lld -Wl,--icf=safe); fi
else
  compile_native ks_engine ks-engine -O2
fi
link_engine() {
  build_phase "native-link/ks-engine" "$cc" -O2 -fstack-protector-strong -fPIE -pie -Wl,-s,-z,relro,-z,now "${engine_ld[@]}" out/ks-engine.o out/ks-sandbox.o \
    src/native/prelude.c "$@" -o out/ks-engine.new "${engine_libs[@]}" -ldl -lm "${font_libs[@]}"
  if [[ $backend == aot ]]; then
    build_phase verify/linked python3 -B tools/check-aot.py linked
    rm out/engine.map
  fi
}
link_engine
mv out/ks-engine.new out/ks-engine
if [[ $backend == clang ]]; then rm -f out/engine.so; fi
if [[ "${1:-}" != --browser ]]; then
  compile_native es_main es -O2
  "$cc" -pie -Wl,-s,-z,relro,-z,now out/es.o -o out/es.new -lm
  mv out/es.new out/es
  rm out/es.o
fi
# Optional hint for the order of object allocations during page startup.
# Building elsewhere can still work if this kernel cannot run the engine.
if out/ks-engine --record-startup out/assets > out/assets/web.slots.new && [[ -s out/assets/web.slots.new ]]; then
  mv out/assets/web.slots.new out/assets/web.slots
else
  rm -f out/assets/web.slots.new out/assets/web.slots
  if [[ $backend == aot ]]; then echo 'AOT startup recording failed' >&2; exit 1; fi
  echo 'Skipping the optional startup allocation profile' >&2
fi
embed_program ks-engine web --record-prelude --embed link_engine
rm out/ks-sandbox.o
cp src/editing/commands.js out/assets/editing.js

# The optional video module handles AVC, plus VP8/VP9 and AV1 when available.
if [[ "${KS_VIDEO:-auto}" != 0 ]] && command -v pkg-config >/dev/null && pkg-config --exists openh264; then
  mkdir -p out/ks-modules
  read -r -a video_flags <<< "$(pkg-config --cflags --libs openh264)"
  if pkg-config --exists vpx; then
    read -r -a vp_flags <<< "$(pkg-config --cflags --libs vpx)"
    video_flags+=(-DKS_VPX "${vp_flags[@]}")
  fi
  if pkg-config --exists aom; then
    read -r -a av1_flags <<< "$(pkg-config --cflags --libs aom)"
    video_flags+=(-DKS_AOM "${av1_flags[@]}")
  fi
  "$cc" -O2 -Wall -fstack-protector-strong -fPIC -shared -Wl,-s,-z,relro,-z,now \
    src/native/video.c src/native/video-codec.c -o out/ks-modules/video.so.new "${video_flags[@]}"
  mv out/ks-modules/video.so.new out/ks-modules/video.so
else
  rm -f out/ks-modules/video.so
  if [[ "${KS_VIDEO:-auto}" == 1 ]]; then
    echo 'KS_VIDEO=1 requires OpenH264 development files' >&2
    exit 1
  fi
fi

# Optional software audio codecs. PCM and G.711 also work without this module.
if [[ "${KS_AUDIO:-auto}" != 0 ]] && command -v pkg-config >/dev/null && pkg-config --exists opus; then
  mkdir -p out/ks-modules
  read -r -a audio_flags <<< "$(pkg-config --cflags --libs opus)"
  for entry in AAC:fdk-aac MP3:libmpg123 FLAC:flac VORBIS:vorbis; do
    if pkg-config --exists "${entry#*:}"; then
      read -r -a codec_flags <<< "$(pkg-config --cflags --libs "${entry#*:}")"
      audio_flags+=("-DKS_${entry%:*}" "${codec_flags[@]}")
    fi
  done
  "$cc" -O2 -Wall -fstack-protector-strong -fPIC -shared -Wl,-s,-z,relro,-z,now \
    src/native/audio.c -o out/ks-modules/audio.so.new "${audio_flags[@]}"
  mv out/ks-modules/audio.so.new out/ks-modules/audio.so
else
  rm -f out/ks-modules/audio.so
  if [[ "${KS_AUDIO:-auto}" == 1 ]]; then
    echo 'KS_AUDIO=1 requires Opus development files' >&2
    exit 1
  fi
fi

# Both hosts use the same page engine. Neither links a graphics library.
# Install the optional software renderer next to the executable that loads it.
if [[ "${KS_WEBGL2:-auto}" != 0 ]] && command -v pkg-config >/dev/null && pkg-config --exists egl glesv2; then
  mkdir -p out/ks-modules
  read -r -a gl_flags <<< "$(pkg-config --cflags --libs egl glesv2)"
  "$cc" -Os -fstack-protector-strong -fPIC -shared -Wl,-s,-z,relro,-z,now,-z,defs \
    src/native/graphics.c -o out/ks-modules/graphics.so.new "${gl_flags[@]}" -lm
  mv out/ks-modules/graphics.so.new out/ks-modules/graphics.so
else
  rm -f out/ks-modules/graphics.so
  if [[ "${KS_WEBGL2:-auto}" == 1 ]]; then
    echo 'KS_WEBGL2 requires EGL and GLES development files' >&2
    exit 1
  fi
fi

# The development adapter can use the same ICU service via Node-API.
# Keep the shim outside ks-modules so the browser archive stays standalone.
rm -f out/ks-intl.node
build_node_intl() {
  local inc
  local -a glib
  [[ -f out/ks-modules/intl.so ]] || return 0
  command -v node >/dev/null || return 0
  inc=$(node -p "require('node:path').resolve(process.execPath, '../../include/node')")
  [[ -f "$inc/node_api.h" ]] || return 0
  read -r -a glib <<< "$(pkg-config --cflags --libs glib-2.0)"
  "$cc" -Os -I"$inc" -fstack-protector-strong -fPIC -shared -Wl,-s,-z,relro,-z,now \
    -Wl,-rpath,'$ORIGIN/ks-modules' src/native/node-intl.c -Lout/ks-modules -l:intl.so \
    "${glib[@]}" -o out/ks-intl.node.new
  mv out/ks-intl.node.new out/ks-intl.node
}

# Use the system HTTP/WebSocket implementation on supported Linux builds.
# KS_NATIVE_HOST=1 requires this target, 0 builds only the original targets.
if [[ "${KS_NATIVE_HOST:-auto}" != 0 ]]; then
  if command -v python3 >/dev/null && command -v pkg-config >/dev/null &&
      pkg-config --exists libsoup-3.0 json-c zlib libbrotlidec libzstd; then
    python3 tools/bundle-host.py > out/assets/host.js
    read -r -a host_flags <<< "$(pkg-config --cflags --libs libsoup-3.0 json-c zlib libbrotlidec libzstd)"
    # Avoid loading locale, font and crypto libraries on jobs that never
    # use them. The host resolves these modules beside its own executable.
    mkdir -p out/ks-modules
    build_service() {
      local name=$1 flag=$2 opt=-O2
      local module="out/ks-modules/$name.so"
      local -a libs icu_headers sources=("src/native/$name.c")
      shift 2
      if ! pkg-config --exists "$@"; then
        rm -f "$module"
        return
      fi
      read -r -a libs <<< "$(pkg-config --cflags --libs glib-2.0 "$@")"
      if [[ "${KS_COMPACT_HOST:-0}" == 1 ]]; then opt=-Os; fi
      # The C API handles language tags. With ICU 67+ and a C++ frontend,
      # also use its CLDR alias replacements without linking a C++ runtime.
      if [[ $name == intl ]] && pkg-config --atleast-version=67 icu-uc; then
        read -r -a icu_headers <<< "$(pkg-config --cflags icu-uc)"
        if "$cc" -std=c++17 "${icu_headers[@]}" -fsyntax-only -x c++ - <<< '#include <unicode/locid.h>' 2>/dev/null; then
          "$cc" "$opt" -std=c++17 -fno-rtti -fno-exceptions -fstack-protector-strong -fPIC \
            "${icu_headers[@]}" -c src/native/locale.cc -o out/ks-locale.o
          sources=(-DKS_ICU_ALIASES "${sources[@]}" out/ks-locale.o)
        fi
      fi
      "$cc" "$opt" -fstack-protector-strong -fPIC -shared -Wl,-s,-z,relro,-z,now,-z,defs \
        "${sources[@]}" -o "$module.new" "${libs[@]}" -lm
      mv "$module.new" "$module"
      if [[ $name == intl ]]; then rm -f out/ks-locale.o; fi
      host_flags+=("-D$flag")
    }
    build_service font KS_FONTCONFIG fontconfig
    build_service crypto KS_CRYPTO libcrypto json-c
    build_service intl KS_ICU icu-i18n icu-uc json-c
    build_node_intl
    host_cc=(-O2)
    if [[ "${KS_COMPACT_HOST:-0}" == 1 ]]; then
      host_cc=(-Os -ffunction-sections -fdata-sections)
      host_flags+=(-Wl,--gc-sections)
    fi
    compile_native ks_host ks-serve "${host_cc[@]}"
    link_host() {
      build_phase "native-link/ks-serve" "$cc" "${host_cc[@]}" -fstack-protector-strong -fPIE -pie -Wl,-s,-z,relro,-z,now \
        out/ks-serve.o src/native/host.c src/native/http1.c src/native/http-decoder.c src/native/prelude.c "$@" "${host_flags[@]}" -ldl -o out/ks-serve.new -lm
    }
    link_host
    mv out/ks-serve.new out/ks-serve
    embed_program ks-serve host --record-host --embed-host link_host
  elif [[ "${KS_NATIVE_HOST:-auto}" == 1 ]]; then
    echo 'ks-serve needs Python 3, pkg-config, libsoup-3.0, json-c, zlib, libbrotlidec and libzstd development files' >&2
    exit 1
  else
    echo 'Skipping the optional native host (missing Python 3, pkg-config, libsoup-3.0, json-c, zlib, libbrotlidec or libzstd)' >&2
  fi
fi
