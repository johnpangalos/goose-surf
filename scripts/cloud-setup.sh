#!/bin/sh
# Setup script for this repo's cloud environment: paste it into the environment's setup script
# field (it is cached, and should finish in under about five minutes). It installs what the
# checks need; it holds no secrets. Network access "Limited" with package managers allowed is
# enough, plus github.com for build.sh's one compiler download.
set -e
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq clang pkg-config libsoup-3.0-dev libjson-c-dev \
  libfontconfig1-dev libicu-dev libssl-dev libbrotli-dev zlib1g-dev libzstd-dev
if [ -d goose-surf ]; then (cd goose-surf && npm ci --prefix examples); fi
