# Sourced by the build and compile-only probe. Use a separate cache for
# each release so switching branches never reuses a different archive.
goose_version=v2026.6-20
goose=goose-to-wasm-$goose_version-linux-x64
wtime_version=0.18.41
wtime_rev=9a5a454bbb3f0a16cbcea1730cc25eed354dfc84

fetch() {
  local url="$1" path="$2" digest="$3"
  if [[ ! -f "$path" ]]; then curl --fail --location --silent --show-error --retry 2 --output "$path" "$url"; fi
  printf '%s  %s\n' "$digest" "$path" | sha256sum --check --
}

install_goosew() {
  local dest="$1"
  mkdir -p "$dest"
  fetch "https://github.com/mewhhaha/goose-to-wasm/releases/download/$goose_version/$goose.tar.gz" \
    "$dest/$goose.tar.gz" c354a565381baf6db98931e118c3edc817a9a3ba312c9a41d1fac07ed6f736c7
  tar -xf "$dest/$goose.tar.gz" -C "$dest"
}

install_wtime() {
  local dir="$1/wtime-$wtime_version" tag="v$wtime_version"
  mkdir -p "$dir"
  fetch "https://github.com/mewhhaha/wtime/releases/download/$tag/wtime-aot-$tag-x86_64-unknown-linux-gnu.tar.gz" \
    "$dir/compiler.tar.gz" 9fada91ff5b10ae9c40c17424ecbfd3eefa97ef71ca92d4eb2b8c42f30a5788a
  tar -xzf "$dir/compiler.tar.gz" -C "$dir" wtime-aot
  echo "69198c7b0f7423e3c4e0bfc752c975c62e666e98ffd83b0d58bba32db9e3b940  $dir/wtime-aot" | sha256sum --check --
}
