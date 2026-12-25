# Sourced by the build and compile-only probe. Use a separate cache for
# each release so switching branches never reuses a different archive.
goose_version=v2026.6-25
goose=goose-to-wasm-$goose_version-linux-x64
wtime_version=0.18.52
wtime_rev=0790fcd48744f19351fd28f1293884c43b12aed1

fetch() {
  local url="$1" path="$2" digest="$3"
  if [[ ! -f "$path" ]]; then curl --fail --location --silent --show-error --retry 2 --output "$path" "$url"; fi
  printf '%s  %s\n' "$digest" "$path" | sha256sum --check --
}

install_goosew() {
  local dest="$1"
  mkdir -p "$dest"
  fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/$goose_version/$goose.tar.gz" \
    "$dest/$goose.tar.gz" ba5cd0b5590651c7c8708f4aad5e3de1ab466642d9e9b05a7cb65f87812c4d77
  tar -xf "$dest/$goose.tar.gz" -C "$dest"
}

install_wtime() {
  local dir="$1/wtime-$wtime_version" tag="v$wtime_version"
  mkdir -p "$dir"
  fetch "https://github.com/mewhhaha/wtime/releases/download/$tag/wtime-aot-$tag-x86_64-unknown-linux-gnu.tar.gz" \
    "$dir/compiler.tar.gz" 6c2a5669b9160bdf1ce2d47b8738cf2a0e42525a3524289a272e729ba62fcd28
  tar -xzf "$dir/compiler.tar.gz" -C "$dir" wtime-aot
  echo "437de5d4bf5e242f4867be7e60ce6a4811c981e239966383329a0a7679400610  $dir/wtime-aot" | sha256sum --check --
}
