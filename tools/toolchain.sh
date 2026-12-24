# Sourced by the build and compile-only probe. Use a separate cache for
# each release so switching branches never reuses a different archive.
goose_version=v2026.6-24
goose=goose-to-wasm-$goose_version-linux-x64
wtime_version=0.18.48
wtime_rev=4e7983b2baff06819a5e7da97208f828f44a39af

fetch() {
  local url="$1" path="$2" digest="$3"
  if [[ ! -f "$path" ]]; then curl --fail --location --silent --show-error --retry 2 --output "$path" "$url"; fi
  printf '%s  %s\n' "$digest" "$path" | sha256sum --check --
}

install_goosew() {
  local dest="$1"
  mkdir -p "$dest"
  fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/$goose_version/$goose.tar.gz" \
    "$dest/$goose.tar.gz" f7b77b426273f05e1e5e1770f23d1cf6910ba47cdbbda015a4072328cbe762d3
  tar -xf "$dest/$goose.tar.gz" -C "$dest"
}

install_wtime() {
  local dir="$1/wtime-$wtime_version" tag="v$wtime_version"
  mkdir -p "$dir"
  fetch "https://github.com/mewhhaha/wtime/releases/download/$tag/wtime-aot-$tag-x86_64-unknown-linux-gnu.tar.gz" \
    "$dir/compiler.tar.gz" b04d8a053ab6a18cbed4049c69792f535a6c6da3633d1044148a8b2d0275e9df
  tar -xzf "$dir/compiler.tar.gz" -C "$dir" wtime-aot
  echo "4089f5919cd096a35c647f94e8d31339f0231a29fe80304fafbe1f76d0552a0a  $dir/wtime-aot" | sha256sum --check --
}
