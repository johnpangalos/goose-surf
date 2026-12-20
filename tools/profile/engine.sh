# Optional compiler training. Sourced by build.sh after the normal assets
# and sandbox object exist. Keep the profile tied to this exact translation.
train_engine() (
  set -euo pipefail
  command -v "${LLVM_PROFDATA:-llvm-profdata}" >/dev/null || {
    echo 'KS_PGO needs llvm-profdata matching the Clang version' >&2
    exit 1
  }
  local gen="toolchain/$goose/bin/goosew" dir
  dir=$(mktemp -d out/profile.XXXXXXXX)
  trap 'rm -rf -- "$dir"' EXIT
  local train="$dir/train"
  local flags=(-O2 -w -fPIE -fstack-protector-strong -march=x86-64-v3)
  "$gen" src/ks_engine.goose --target native -O2 --stack-reserve 64G -o "$dir/ks-engine.c"
  "$cc" "${flags[@]}" -fprofile-generate -Dmain=ks_training_main -c "$dir/ks-engine.c" -o "$train.o"
  link_trainer() {
    "$cc" "${flags[@]}" -pie -Wl,-s,-z,relro,-z,now -fprofile-generate "$train.o" out/ks-sandbox.o \
      src/native/prelude.c tools/profile/driver.c "$@" -o "$train" -ldl -lm "${font_libs[@]}"
  }
  link_trainer
  "$train" --record-startup out/assets > "$dir/web.slots"
  mv "$dir/web.slots" out/assets/web.slots
  "$train" --record-prelude out/assets > "$dir/prelude.raw"
  python3 tools/pack-assets.py --embed out/assets "$dir/ks-prelude.h" < "$dir/prelude.raw"
  link_trainer -DKS_PRELUDE_EMBEDDED "-I$dir"
  "$gen" tools/profile/pixels.goose --target wasm-direct --wasm-max-pages 32 -O2 -o "$dir/pixels.wasm"
  python3 tools/profile/train.py "$train" out/assets
  "${LLVM_PROFDATA:-llvm-profdata}" merge "$dir"/run-*.profraw -o "$dir/train.profdata"
  "$cc" "${flags[@]}" -fno-unwind-tables -fno-asynchronous-unwind-tables -ffunction-sections \
    -fdata-sections -fprofile-use="$dir/train.profdata" -c "$dir/ks-engine.c" -o out/ks-engine.o
)
