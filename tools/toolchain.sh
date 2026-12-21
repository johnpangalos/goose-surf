# Sourced by the build and compile-only probe. Use a separate cache for
# each release so switching branches never reuses a different archive.
# v2026.6-14 leaves a macro defined in native C and breaks ks-serve.
goose_version=v2026.6-13
goose=goose-to-wasm-$goose_version-linux-x64
wtime_version=0.18.25
wtime_rev=f51a55fb44b7c46a84aa19a6794a4e0adce8c2bc

fetch() {
  local url="$1" path="$2" digest="$3"
  if [[ ! -f "$path" ]]; then curl --fail --location --silent --show-error --retry 2 --output "$path" "$url"; fi
  printf '%s  %s\n' "$digest" "$path" | sha256sum --check --
}

install_goosew() {
  local dest="$1"
  mkdir -p "$dest"
  fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/$goose_version/$goose.tar.gz" \
    "$dest/$goose.tar.gz" 45a83e203fb17405bcb92fba7d3a70066d9185286fd5cd20a0077dd0d89ac7b2
  tar -xf "$dest/$goose.tar.gz" -C "$dest"
}

install_wtime() {
  local dir="$1/wtime-$wtime_version" tag="v$wtime_version"
  mkdir -p "$dir"
  fetch "https://github.com/mewhhaha/wtime/releases/download/$tag/wtime-aot-$tag-x86_64-unknown-linux-gnu.tar.gz" \
    "$dir/compiler.tar.gz" 0825604dbab3eb370cd4e2faf6b8f1e4b736015ea34b15f116f8d60ac3be8a36
  tar -xzf "$dir/compiler.tar.gz" -C "$dir" wtime-aot
  echo "ecf977d13aae44b215db8c55d09cc59b3eaf76be6db76641a3093b8f3ec16fcc  $dir/wtime-aot" | sha256sum --check --
}
