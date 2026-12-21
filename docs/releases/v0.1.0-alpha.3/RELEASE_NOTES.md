Run trusted local apps with Playwright or Puppeteer on Linux x64. Both PGO builds passed the standalone runtime verification (`check-runtime`, clean-extract `examples/screenshot.mjs`, `56/56` browser regression checks on both Node and native hosts, native process/memory limits, and service worker lifetime checks).

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.3/docs/releases/v0.1.0-alpha.3/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### What changed since alpha 2

- **Multi-site rendering & screenshot performance**: Added zero-framebuffer 16-row band-strip painting with per-band PNG/Base64 signature caching for non-span pages (rounded borders, box-shadows including `inset`, `<img>`, `<iframe>`), enabled square solid and collapsed table borders on `capture_spans`, added parsed `box-shadow` caching, `inset` shadow interior skipping, `rect_blur`/`fill_ring` straight-span fast paths, and sRGB `#hex`/`rgb`/`hsl` fast paths in Canvas 2D.
- **Memory & multi-tab scaling**: Pre-loaded Liberation fonts and pre-rasterized common Sans Regular/Bold ASCII glyphs zero-copy into `ks_ro_pages`, pinned pre-fork GC arenas to reduce COW dirtying, moved media codecs into a lazy confined helper, disabled THP and applied `MADV_RANDOM` to read-only ELF segments, and switched `ks-serve` to a pure POSIX C HTTP/1.1 + WebSocket + process host with lazy `net.so`, recycled I/O buffers, AVX2 base64 validation, cached factory Landlock ruleset FD, and lazy initial `about:blank` engine spawning (preserving `KS_MAX_ENGINES` and per-document isolation).
- **Compiler & PGO**: Built both `ks-engine` and `ks-serve` with `-march=x86-64-v3`, Clang PGO, and cold basic-block splitting (`-fsplit-machine-functions`) trained on multi-target, shadowed card, collapsed table, canvas, and Playwright CDP workloads.
- **Standards & rendering fixes since alpha 2**: Expanded CSS layout/fragmentation/grid/inline/ruby/text-decoration/print margin boxes, SVG scaling alignment, WebGL 2, WebAuthn/WebCrypto, and browser regression coverage.

### Multi-site PGO highlights (Linux x64, 8C/16T)

- **32 concurrent distinct-origin mixed sites** (catalog, shadowed image cards, 1280×800 canvas, iframe portal, Playwright): **479.5 warm screenshots/s** (`67.4 ms` batch, **13.2× faster** than paired Chromium's `36.2 shots/s`) using **129.4 MiB cold / 145.9 MiB warm PSS** (**7.7× / 7.0× less RAM** than Chromium's `1,002 / 1,028 MiB`; **93.4× higher shots/s per GiB**).
- **64 concurrent distinct-origin mixed sites**: **238.3 MiB cold** (`3.53 MiB/site`) and **273.8 MiB warm** (`4.09 MiB/site`).
- **32 concurrent styled-text sites (direct CDP)**: **1,111–1,115 warm screenshots/s**, **70.5 MiB cold PSS** (`2.20 MiB/site`), **27.8 ms** to open 32 isolated contexts/targets.

*Note: This prerelease ships PGO-optimized binaries verified by CI browser regressions and packaged runtime checks (`56/56` Node + `56/56` native). A fresh full WPT/Playwright/Puppeteer scorecard run was not performed for alpha 3; see the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.3/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.*
