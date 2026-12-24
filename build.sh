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
source tools/toolchain.sh
mkdir -p out
install_goosew toolchain
goosew="toolchain/$goose/bin/goosew"
wtime="toolchain/wtime-$wtime_version"
if [[ $backend == aot || ${1:-} != --browser ]]; then install_wtime toolchain; fi
if [[ "${1:-}" == --browser ]]; then
  KS_NATIVE_HOST=1
else
  "$goosew" src/utf8_chunks.goose --target wasm-direct --wasm-bundled-host --wasm-max-pages 4096 -O2 -o out/utf8_chunks.wasm
  "$wtime/wtime-aot" out/utf8_chunks.wasm --backend x64 -o out/utf8_chunks
  "$goosew" src/browser.goose --target wasm-direct --wasm-bundled-host --wasm-max-pages 4096 -O2 -o out/kitesurf.wasm
  "$wtime/wtime-aot" out/kitesurf.wasm --backend x64 -o out/kitesurf
fi
# Both backends link the original sandbox constructor and startup decoder.
echo "Browser engine backend: $backend"
cc="${CC:-clang}"
arch_flags=()
if [[ $(uname -sm) == 'Linux x86_64' ]]; then
  arch_flags=(-march=x86-64-v3)
fi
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
append_region_hooks() {
  cat >> "$1" <<'EOF'
#if defined(__linux__)
#include <fcntl.h>
long ks_rt_region_count(void) { return gs_nregions; }
int ks_rt_region_span(long i, void **base, size_t *used) {
    if (i < 0 || i >= gs_nregions || !gs_regions[i].stack) return 0;
    uintptr_t b = (uintptr_t)gs_regions[i].base;
    uintptr_t t = (uintptr_t)gs_regions[i].stack->top;
    if (t < b || t - b > gs_regions[i].usable) return 0;
    *base = (void *)b;
    *used = (size_t)(t - b);
    return 1;
}
/* Pages are forked from one process. It maps the data stacks they are going
   to need all at once, which saves each page three system calls a stack. */
void ks_rt_spare_regions(void) {
    size_t usable = gs_region_usable, size = usable + gs_region_gap;
    if (gs_spares || usable < gs_region_reserve) return; /* the system has refused one before */
    uint8_t *p = mmap(NULL, size * GS_SPARES, PROT_READ | PROT_WRITE,
                      MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
    if (p == MAP_FAILED) return;
    char huge[64] = "[always]";
    int fd = open("/sys/kernel/mm/transparent_hugepage/enabled", O_RDONLY | O_CLOEXEC);
    if (fd >= 0) { ssize_t n = read(fd, huge, sizeof huge - 1); huge[n > 0 ? n : 0] = 0; close(fd); }
    for (long i = 0; i < GS_SPARES; i++) {
        uint8_t *at = p + size * i;
        if (mprotect(at + usable, size - usable, PROT_NONE)) gs_panic("cannot protect data stack guard gap");
        if (strstr(huge, "[always]")) madvise(at, 2u << 20, MADV_NOHUGEPAGE);
    }
    gs_spare = p; gs_spare_usable = usable; gs_spares = GS_SPARES;
}
#endif
EOF
}
patch_runtime_c() {
  local f="$1"
  sed -i 's/root descriptor cannot be copied");}$/&\n#undef v/' "$f"
  if [[ $(uname -s) == Linux || $(uname -s) == Darwin ]]; then
    python3 - "$f" <<'PY'
import sys
p = sys.argv[1]
s = open(p, 'r', encoding='utf-8').read()
old = 'GS_API int g_os_line(GRef out) { GArray a; memcpy(&a,g_rt_addr(out),sizeof a); int64_t start=a.len; int c; int any=0; while((c=fgetc(stdin))!=EOF) { any=1; if(c==10) break; unsigned char b=(unsigned char)c; g_rt_bytes(&a,&b,1); } if(a.len>start && a.data[a.len-1]==13) a.len--; memcpy(g_rt_addr(out),&a,sizeof a); return any; }'
new = 'GS_API int g_os_line(GRef out) { GArray a; memcpy(&a,g_rt_addr(out),sizeof a); static char *g_lb=NULL; static size_t g_lc=0; ssize_t n=getline(&g_lb,&g_lc,stdin); if(n<=0) return 0; if(g_lb[n-1]==10) n--; if(n>0 && g_lb[n-1]==13) n--; if(n>0) g_rt_bytes(&a,g_lb,(int64_t)n); memcpy(g_rt_addr(out),&a,sizeof a); return 1; }'
if old in s:
    s = s.replace(old, new)
# Converting a float with as! takes a slow remainder even for values that fit.
old = 'GS_API uint64_t g_float_wrap(double a) {'
s = s.replace(old, old + ' if(a>-0x1p63 && a<0x1p63) return (uint64_t)(int64_t)a;')
old = 'static uint8_t *gs_os_reserve(size_t usable, size_t size) {'
if sys.platform == 'linux' and old in s:
    s = s.replace(old, '''#define GS_SPARES 128
static uint8_t *gs_spare;
static size_t gs_spare_usable;
static long gs_spares;
''' + old + '''
    if (gs_spares > 0 && usable == gs_spare_usable) {
        uint8_t *spare = gs_spare;
        gs_spare += size;
        gs_spares--;
        return spare;
    }''')
open(p, 'w', encoding='utf-8').write(s)
PY
  fi
}
compile_split() (
  local source=$1 binary=$2 units=12 dir
  shift 2
  if [[ $binary == ks-serve ]]; then units=8; fi
  dir="$(mktemp -d "$PWD/out/$binary.XXXXXXXX")"
  trap 'rm -rf -- "$dir"' EXIT
  build_phase "goose-to-c/$binary" "$goosew" "src/$source.goose" --target native -O2 --stack-reserve 64G \
    --c-split-dir "$dir" --c-units "$units" -o "$dir/$binary.c"
  patch_runtime_c "$dir/runtime.c"
  if [[ $binary == ks-engine || $binary == ks-serve ]]; then append_region_hooks "$dir/runtime.c"; fi
  cd "$dir"
  # The compiler lists runtime.c and unit-entry.c before the numbered units.
  local -a files
  mapfile -t files < manifest.txt
  (( ${#files[@]} == units + 2 ))
  build_phase "clang-object/$binary" xargs -P "${KS_BUILD_JOBS:-4}" -n 1 "$cc" "$@" -w -fstack-protector-strong -fPIE -c < manifest.txt
  build_phase "combine/$binary" "$cc" -r "${files[@]/%.c/.o}" -o "../$binary.o"
)
compile_native() {
  if [[ $split_browser == 1 && $2 != es ]]; then compile_split "$@"; return; fi
  local source=$1 binary=$2
  shift 2
  build_phase "goose-to-c/$binary" "$goosew" "src/$source.goose" --target native -O2 --stack-reserve 64G -o "out/$binary.c"
  patch_runtime_c "out/$binary.c"
  if [[ $binary == ks-engine || $binary == ks-serve ]]; then append_region_hooks "out/$binary.c"; fi
  build_phase "clang-object/$binary" "$cc" "$@" -w -fstack-protector-strong -fPIE -c "out/$binary.c" -o "out/$binary.o"
  rm "out/$binary.c"
}
compile_aot() {
  # 64 GiB of address space for each page process. Pages of memory are 64 KiB.
  local fixture="$wtime/surf-host.c" host=out/surf-host.c wasm_pages=1048576
  fetch "https://raw.githubusercontent.com/mewhhaha/wtime/$wtime_rev/tests/fixtures/aot/surf-host.c" \
    "$fixture" 2c0d2954dff9a00dd94720e5712575969bb99b64d0a3ef7bfa14ee73f55ff0cc
  # The fixture stops at 16 GiB.
  sed "s/host, 262144,/host, $wasm_pages,/" "$fixture" > "$host"
  grep -q "host, $wasm_pages," "$host"

  python3 -B tools/check-aot.py profile > out/engine.regions
  local aot_src="src/.ks_engine_aot.goose"
  sed 's/^import es_jit;$/import es_jit_stub;/' src/ks_engine.goose > "$aot_src"
  trap 'rm -f -- "$aot_src"' RETURN
  build_phase goose-to-wasm/ks-engine "$goosew" "$aot_src" \
    --target wasm-direct --wasm-memory64 --wasm-bundled-host --wasm-max-pages "$wasm_pages" \
    --wasm-region-profile out/engine.regions -O2 -o out/engine.wasm
  rm -f -- "$aot_src"
  build_phase verify/wasm python3 -B tools/check-aot.py wasm "$host"
  # CI shares engine.so across runners. A native target can require AVX-512.
  build_phase wtime-aot/ks-engine "$wtime/wtime-aot" out/engine.wasm --backend x64 \
    --target-cpu x86-64-v3 --cdylib --typed-callbacks -o out/engine.so
  build_phase verify/library python3 -B tools/check-aot.py library "$host"
  rm out/engine.wasm out/engine.regions
  build_phase clang-object/typed-host "$cc" -O2 -fstack-protector-strong -fPIE \
    -c "$host" -o out/ks-engine.o
  rm "$host"
}
# The second link reuses the compiled objects. If the build machine
# cannot run the program or compress its image, keep the source loader.
embed_program() {
  local binary=$1 asset=$2 record=$3 pack=$4 link=$5
  rm -f "out/assets/$asset.seal" out/ks-prelude.h out/ks-pages-1.raw out/ks-pages-2.raw out/ks-pages.bin out/ks-pages.S out/ks-pages.o
  if "out/$binary" "$record" out/assets > out/ks-prelude.raw && [[ -s out/ks-prelude.raw ]]; then
    python3 tools/pack-assets.py "$pack" out/assets out/ks-prelude.h < out/ks-prelude.raw
    if [[ -s out/ks-prelude.h ]]; then
      "$link" -DKS_PRELUDE_EMBEDDED -Iout
      mv "out/$binary.new" "out/$binary"
      if [[ $backend == clang && $(uname -s) == Linux ]]; then
        if "out/$binary" --record-pages out/assets > out/ks-pages-1.raw &&
           "out/$binary" --record-pages out/assets > out/ks-pages-2.raw &&
           [[ -s out/ks-pages-1.raw && -s out/ks-pages-2.raw ]]; then
          python3 tools/pack-assets.py --pages out/ks-pages-2.raw out/ks-pages-1.raw out/ks-pages.bin
          if [[ -s out/ks-pages.bin ]]; then
            cat > out/ks-pages.S <<'EOF'
.section .rodata.ks_pages,"a",@progbits
.balign 4096
.globl ks_ro_pages
ks_ro_pages:
.incbin "out/ks-pages.bin"
.globl ks_ro_pages_end
ks_ro_pages_end:
.section .note.GNU-stack,"",@progbits
EOF
            "$cc" -c out/ks-pages.S -o out/ks-pages.o
            "$link" -DKS_PRELUDE_EMBEDDED -DKS_PAGES_EMBEDDED -Iout out/ks-pages.o
            mv "out/$binary.new" "out/$binary"
          fi
        fi
      fi
    fi
  fi
  if [[ $backend == aot && ! -s out/assets/$asset.seal ]]; then
    echo "AOT requires embedded $asset startup data and liblz4" >&2
    exit 1
  fi
  rm -f "out/$binary.o" out/ks-prelude.h out/ks-prelude.raw out/ks-pages-1.raw out/ks-pages-2.raw out/ks-pages.bin out/ks-pages.S out/ks-pages.o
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
"$cc" "${arch_flags[@]}" "${font_cflags[@]}" -O2 -w -ffunction-sections -fdata-sections -fno-unwind-tables -fno-asynchronous-unwind-tables -fstack-protector-strong -fPIE -c src/native/sandbox.c -o out/ks-sandbox.o
"$cc" "${arch_flags[@]}" -O2 -w -ffunction-sections -fdata-sections -fno-unwind-tables -fno-asynchronous-unwind-tables -fstack-protector-strong -fPIE -c src/native/es_jit.c -o out/es-jit.o
mkdir -p out/assets/fonts
# A client can request this standalone scene player through CDP.
# Hosts write and read its slices directly, so keep them in one memory.
build_phase "goose-to-wasm/scene" "$goosew" src/scene_host.goose --target wasm-direct --wasm-fixed-regions --wasm-max-pages 2048 -O2 -o out/scene.wasm
python3 tools/scene-wasm.py out/scene.wasm out/assets/scene_host.wasm
cp fonts/*.ttf out/assets/fonts/
cp host/encoding-indexes.bin host/ENCODING-LICENSE host/UNICODE-LICENSE out/assets/
# The standalone engine uses the same cache operations as the host.
sed 's/^export //' host/cache-store.mjs > out/assets/web.js
cat src/web/*.js >> out/assets/web.js
# These files share one scope. The engine lets a second const of the same name
# take the place of the first, so look for one here.
if command -v node >/dev/null; then
  cp out/assets/web.js out/web.cjs
  node --check out/web.cjs
  rm out/web.cjs
fi
lld_flags=()
if [[ $(uname -s) == Linux ]] && command -v ld.lld >/dev/null; then
  lld_flags=(-fuse-ld=lld -Wl,--icf=safe,-z,keep-text-section-prefix)
  if "$cc" -fPIE -pie -fuse-ld=lld -Wl,-z,pack-relative-relocs -x c - -o /dev/null <<< 'int main(void){return 0;}' 2>/dev/null; then
    lld_flags+=(-Wl,-z,pack-relative-relocs)
  fi
fi
engine_ld=()
engine_libs=()
jit_objs=()
if [[ $backend == aot ]]; then
  rm -f out/ks-engine out/engine.so
  compile_aot
  engine_ld=(-fuse-ld=bfd -Wl,-Map=out/engine.map -Wl,-rpath,'$ORIGIN')
  engine_libs=(-Lout -l:engine.so)
elif [[ "${KS_PGO:-0}" == 1 ]]; then
  source tools/profile/engine.sh
  train_engine
  engine_ld=(-Wl,--gc-sections,--as-needed "${lld_flags[@]}")
  jit_objs=(out/es-jit.o)
else
  compile_native ks_engine ks-engine "${arch_flags[@]}" -O2 -ffunction-sections -fdata-sections -fno-unwind-tables -fno-asynchronous-unwind-tables
  engine_ld=(-Wl,--gc-sections,--as-needed "${lld_flags[@]}")
  jit_objs=(out/es-jit.o)
fi
link_engine() {
  build_phase "native-link/ks-engine" "$cc" "${arch_flags[@]}" -O2 -ffunction-sections -fdata-sections -fno-unwind-tables -fno-asynchronous-unwind-tables -fstack-protector-strong -fPIE -pie -Wl,-s,-z,relro,-z,now "${engine_ld[@]}" out/ks-engine.o "${jit_objs[@]}" out/ks-sandbox.o \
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
  compile_native es_main es "${arch_flags[@]}" -O2
  "$cc" -pie -Wl,-s,-z,relro,-z,now out/es.o out/es-jit.o -o out/es.new -lm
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

# Pure POSIX native CDP host with lazy optional modules (including net.so for
# HTTPS/HTTP2, outbound WebSockets, and HTTP Content-Encoding).
# KS_NATIVE_HOST=1 requires this target, 0 builds only the original targets.
if [[ "${KS_NATIVE_HOST:-auto}" != 0 ]]; then
  if command -v python3 >/dev/null && command -v pkg-config >/dev/null &&
      pkg-config --exists libsoup-3.0 json-c zlib libbrotlidec libzstd; then
    python3 tools/bundle-host.py > out/assets/host.js
    read -r -a net_flags <<< "$(pkg-config --cflags --libs libsoup-3.0 json-c zlib libbrotlidec libzstd)"
    host_defs=()
    # Avoid loading locale, font, crypto and TLS/HTTP2 libraries on jobs that
    # never use them. The host resolves these modules beside its own executable.
    mkdir -p out/ks-modules
    "$cc" "${arch_flags[@]}" -O2 -fstack-protector-strong -fPIC -shared -Wl,-s,-z,relro,-z,now,-z,defs \
      src/native/net.c src/native/http-decoder.c -o out/ks-modules/net.so.new "${net_flags[@]}" -lm
    mv out/ks-modules/net.so.new out/ks-modules/net.so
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
      host_defs+=("-D$flag")
    }
    build_service font KS_FONTCONFIG fontconfig
    build_service crypto KS_CRYPTO libcrypto json-c
    build_service intl KS_ICU icu-i18n icu-uc json-c
    build_node_intl
    host_opt=-O2
    if [[ "${KS_COMPACT_HOST:-0}" == 1 ]]; then host_opt=-Os; fi
    host_cc=("${arch_flags[@]}" "$host_opt" -ffunction-sections -fdata-sections -fno-unwind-tables -fno-asynchronous-unwind-tables)
    host_ld=(-Wl,--gc-sections,--as-needed "${lld_flags[@]}")
    host_objs=(out/ks-serve.o out/es-jit.o src/native/host.c src/native/http1.c)
    if [[ "${KS_PGO:-0}" == 1 ]]; then
      source tools/profile/engine.sh
      train_host
      host_objs=(out/ks-serve.o out/es-jit.o out/ks-host-c.o out/ks-http1.o)
    else
      compile_native ks_host ks-serve "${host_cc[@]}"
    fi
    link_host() {
      build_phase "native-link/ks-serve" "$cc" "${arch_flags[@]}" -O2 -ffunction-sections -fdata-sections -fno-unwind-tables -fno-asynchronous-unwind-tables -fstack-protector-strong -fPIE -pie -Wl,-s,-z,relro,-z,now \
        "${host_ld[@]}" "${host_objs[@]}" src/native/prelude.c "$@" "${host_defs[@]}" -ldl -lpthread -lm -o out/ks-serve.new
    }
    link_host
    mv out/ks-serve.new out/ks-serve
    embed_program ks-serve host --record-host --embed-host link_host
    rm -f out/ks-host-c.o out/ks-http1.o out/es-jit.o
  elif [[ "${KS_NATIVE_HOST:-auto}" == 1 ]]; then
    echo 'ks-serve needs Python 3, pkg-config, libsoup-3.0, json-c, zlib, libbrotlidec and libzstd development files' >&2
    exit 1
  else
    echo 'Skipping the optional native host (missing Python 3, pkg-config, libsoup-3.0, json-c, zlib, libbrotlidec or libzstd)' >&2
  fi
fi
