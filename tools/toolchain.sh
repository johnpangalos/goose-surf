# Sourced by the build and compile-only probe. Use a separate cache for
# each release so switching branches never reuses a different archive.
# v2026.6-14 leaves a macro defined in native C and breaks ks-serve.
goose_version=v2026.6-18
goose=goose-to-wasm-$goose_version-linux-x64
wtime_version=0.18.39
wtime_rev=8fa07ea47f44a44ac0118159b0477c73b1f927a3

fetch() {
  local url="$1" path="$2" digest="$3"
  if [[ ! -f "$path" ]]; then curl --fail --location --silent --show-error --retry 2 --output "$path" "$url"; fi
  printf '%s  %s\n' "$digest" "$path" | sha256sum --check --
}

install_goosew() {
  local dest="$1"
  mkdir -p "$dest"
  fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/$goose_version/$goose.tar.gz" \
    "$dest/$goose.tar.gz" 39083d4f19847448574878d76729a34098663450b2c7aaeeaa92371bdce6963c
  tar -xf "$dest/$goose.tar.gz" -C "$dest"
}

install_wtime() {
  local dir="$1/wtime-$wtime_version" tag="v$wtime_version"
  mkdir -p "$dir"
  fetch "https://github.com/mewhhaha/wtime/releases/download/$tag/wtime-aot-$tag-x86_64-unknown-linux-gnu.tar.gz" \
    "$dir/compiler.tar.gz" 1956ca338902ad0500a88e5eae6175e3a6d82d78ddd7e0bada488abba69bd2b0
  tar -xzf "$dir/compiler.tar.gz" -C "$dir" wtime-aot
  echo "276648f3bf0c013aa70ec35327419267f5b91c17fea4213b4e2711d16ab07f71  $dir/wtime-aot" | sha256sum --check --
}
