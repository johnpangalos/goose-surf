---
name: verify
description: Use before committing a change, and whenever asked to verify one, to build goose-surf's browser from a fresh clone, drive it through Playwright over CDP, check the changed part, try one input that should fail, and keep the output as evidence.
---

# Verify

Tests passing doesn't show the change works. Running it does. Do these in order and keep what each
prints. If a step is slow or flaky, say so in your report rather than skipping it.

## Install

Linux x86-64 only. The system packages (Ubuntu names) are in `README.md` under Build from source:
clang, pkg-config and the libsoup-3.0, json-c, fontconfig, icu, ssl, brotli, zlib and zstd
development packages. Then, from the repo root:

```sh
npm ci --prefix examples          # playwright-core, which every browser test imports
KS_SPLIT_BROWSER=1 bash build.sh --browser   # ~80 s on 4 idle CPUs; without the variable ~5 min
```

`build.sh` downloads the Goose compiler into `toolchain/` once (a copied `toolchain/goose.tar.gz`
is reused) and writes the browser to `out/`: `out/ks-serve` (the native CDP host),
`out/ks-engine` (one page process) and `out/assets/`.

## Start

```sh
./out/ks-serve --port 0
```

It is ready when: it prints a `ws://127.0.0.1:<port>/devtools/browser/...` URL. Most tests start
their own host: set `KS_HOST=out/ks-serve` (without it they use the slower Node host in `host/`)
and `KITESURF_TEST_DEPS=$PWD/examples`.

## Test data

None to seed. Tests build their pages inline; `fixtures/` holds static HTML pages.

## Exercise the change

Drive the part the change touches through what a user sees: a Playwright script connected over
CDP that loads a page, evaluates JavaScript and takes a PNG screenshot. The quickest end-to-end
runs are `node tools/bench-browser.mjs goose <workload>` (each checks its own geometry, pixels
or result hash) and `node test/playwright-features.mjs <checkName>` for one named check. Then try
one input that should be refused (a page that throws, an unknown CDP method) and check that it is.

## Evidence

Put in your report the commands you ran and what they printed: output, response bodies, or a
screenshot. Then stop what you started (`ks-serve` and its `ks-engine` children).
