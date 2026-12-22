# Optional compiler training. Sourced by build.sh after the normal assets
# and sandbox object exist. Keep the profile tied to this exact translation.
pgo_split_flags() {
  if "$cc" -O2 -fsplit-machine-functions -mllvm -mfs-psi-cutoff=0 -mllvm -mfs-count-threshold=1 \
      -mllvm -profile-summary-cutoff-cold=999999 -x c -c - -o /dev/null <<< 'int f(void){return 0;}' 2>/dev/null; then
    echo -fsplit-machine-functions -mllvm -mfs-psi-cutoff=0 -mllvm -mfs-count-threshold=1 -mllvm -profile-summary-cutoff-cold=999999
  elif "$cc" -O2 -fsplit-machine-functions -x c -c - -o /dev/null <<< 'int f(void){return 0;}' 2>/dev/null; then
    echo -fsplit-machine-functions
  fi
}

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
  local flags=("${arch_flags[@]}" -O2 -w -fPIE -fstack-protector-strong)
  local split=()
  read -r -a split <<< "$(pgo_split_flags)"
  "$gen" src/ks_engine.goose --target native -O2 --stack-reserve 64G -o "$dir/ks-engine.c"
  sed -i 's/root descriptor cannot be copied");}$/&\n#undef v/' "$dir/ks-engine.c"
  append_region_hooks "$dir/ks-engine.c"
  "$cc" "${flags[@]}" -fprofile-generate -Dmain=ks_training_main -c "$dir/ks-engine.c" -o "$train.o"
  link_trainer() {
    "$cc" "${flags[@]}" -pie -Wl,-s,-z,relro,-z,now -fprofile-generate "$train.o" out/es-jit.o out/ks-sandbox.o \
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
    -fdata-sections -fprofile-use="$dir/train.profdata" "${split[@]}" -c "$dir/ks-engine.c" -o out/ks-engine.o
)

train_host() (
  set -euo pipefail
  command -v "${LLVM_PROFDATA:-llvm-profdata}" >/dev/null || {
    echo 'KS_PGO needs llvm-profdata matching the Clang version' >&2
    exit 1
  }
  local gen="toolchain/$goose/bin/goosew" dir
  dir=$(mktemp -d out/profile-host.XXXXXXXX)
  trap 'rm -rf -- "$dir"' EXIT
  local train="$dir/train-host"
  local flags=("${arch_flags[@]}" -O2 -w -fPIE -fstack-protector-strong)
  local split=()
  read -r -a split <<< "$(pgo_split_flags)"
  "$gen" src/ks_host.goose --target native -O2 --stack-reserve 64G -o "$dir/ks-serve.c"
  sed -i 's/root descriptor cannot be copied");}$/&\n#undef v/' "$dir/ks-serve.c"
  append_region_hooks "$dir/ks-serve.c"
  "$cc" "${flags[@]}" -fprofile-generate -c "$dir/ks-serve.c" -o "$train.o"
  link_host_trainer() {
    "$cc" "${flags[@]}" -pie -Wl,-s,-z,relro,-z,now -fprofile-generate -DKS_PGO_TRAIN \
      "$train.o" out/es-jit.o src/native/host.c src/native/http1.c src/native/prelude.c "$@" \
      "${host_defs[@]}" -ldl -lpthread -lm -o "$train"
  }
  link_host_trainer
  LLVM_PROFILE_FILE=/dev/null "$train" --record-host out/assets > "$dir/host.raw"
  python3 tools/pack-assets.py --embed-host out/assets "$dir/ks-prelude.h" < "$dir/host.raw"
  link_host_trainer -DKS_PRELUDE_EMBEDDED "-I$dir"
  python3 tools/profile/train_host.py "$train" out/ks-engine out/assets "$dir/host-%p.profraw"
  "${LLVM_PROFDATA:-llvm-profdata}" merge "$dir"/host-*.profraw -o "$dir/host.profdata"
  "$cc" "${flags[@]}" -fno-unwind-tables -fno-asynchronous-unwind-tables -ffunction-sections \
    -fdata-sections -fprofile-use="$dir/host.profdata" "${split[@]}" -c "$dir/ks-serve.c" -o out/ks-serve.o
  "$cc" "${flags[@]}" -fno-unwind-tables -fno-asynchronous-unwind-tables -ffunction-sections \
    -fdata-sections -fprofile-use="$dir/host.profdata" "${split[@]}" "${host_defs[@]}" -c src/native/host.c -o out/ks-host-c.o
  "$cc" "${flags[@]}" -fno-unwind-tables -fno-asynchronous-unwind-tables -ffunction-sections \
    -fdata-sections -fprofile-use="$dir/host.profdata" "${split[@]}" -c src/native/http1.c -o out/ks-http1.o
)
