#!/usr/bin/env bash
# Run the pinned HTTP/2 tests with a private CA visible only to this host.
# Pass --wpt first to run the original WPT endpoints on their HTTP/2 port.
# Requires Linux, bubblewrap, OpenSSL and the normal WPT and Playwright checkouts.
set -euo pipefail

if [[ ${1:-} == --port ]]; then
    # Called by http2-status.mjs as KS_HOST. Mount only the public CA and
    # the runtime. Neither private key is in the host's mount namespace.
    mounts=()
    for path in /lib /lib64 /bin; do
        if [[ -L $path ]]; then mounts+=(--symlink "$(readlink "$path")" "$path")
        elif [[ -d $path ]]; then mounts+=(--ro-bind "$path" "$path")
        fi
    done
    if [[ -f $KS_H2_RUNTIME/engine.so ]]; then
        mounts+=(--ro-bind "$KS_H2_RUNTIME/engine.so" /runtime/engine.so)
    fi
    anchors=/etc/ca-certificates/trust-source/anchors
    if [[ -d $anchors ]]; then mounts+=(--ro-bind "$KS_H2_CERTS/anchors" "$anchors"); fi
    for part in ks-serve ks-engine ks-modules assets; do
        mounts+=(--ro-bind "$KS_H2_RUNTIME/$part" "/runtime/$part")
    done
    exec bwrap --die-with-parent --unshare-pid --ro-bind /usr /usr --ro-bind /etc /etc \
        "${mounts[@]}" --proc /proc --dev /dev --tmpfs /tmp \
        --ro-bind "$KS_H2_CERTS/ca.pem" "$(realpath /etc/ssl/certs/ca-certificates.crt)" \
        --setenv HOME /tmp --setenv XDG_CACHE_HOME /tmp --setenv TMPDIR /tmp \
        --chdir /runtime /runtime/ks-serve --engine /runtime/ks-engine --assets /runtime/assets "$@"
fi

runner=http2-status.mjs
if [[ ${1:-} == --wpt ]]; then runner=http2-wpt.mjs; shift; fi
umask 077
KS_HOST=$(realpath "$0")
if [[ ${1:-} != --chromium ]]; then KS_H2_RUNTIME=$(realpath "${1:-out}"); fi
KS_H2_CERTS=$(mktemp -d)
export KS_HOST KS_H2_RUNTIME KS_H2_CERTS
trap 'rm -rf -- "$KS_H2_CERTS"' EXIT
(
    cd "$KS_H2_CERTS"
    key=(-newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes)
    openssl req -x509 "${key[@]}" -days 1 -subj '/CN=Goose loopback test CA' -keyout ca.key -out ca.pem
    mkdir anchors
    cp ca.pem anchors/fixture.crt
    openssl req -new "${key[@]}" -subj '/CN=127.0.0.1' -keyout server.key -out req.pem
    printf 'subjectAltName=IP:127.0.0.1\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n' > cert.conf
    openssl x509 -req -in req.pem -CA ca.pem -CAkey ca.key -CAcreateserial -days 1 -extfile cert.conf -out server.pem
)
args=()
if [[ ${1:-} == --chromium ]]; then
    # Chromium reads user roots from NSS. Never modify the caller's store.
    db="$KS_H2_CERTS/home/.pki/nssdb"
    mkdir -p "$db" "$KS_H2_CERTS/home/.local/share/pki"
    ln -s "$db" "$KS_H2_CERTS/home/.local/share/pki/nssdb"
    certutil -N --empty-password -d "sql:$db"
    certutil -A -d "sql:$db" -n fixture -t 'C,,' -i "$KS_H2_CERTS/ca.pem"
    args+=(--chromium)
fi
node "$(dirname "$KS_HOST")/$runner" "$KS_H2_CERTS" "${args[@]}"
