Run trusted local apps with Playwright or Puppeteer on Linux x64. This prerelease introduces Goose Surf's strict W^X native x86-64 JavaScript JIT compiler, in-C DOM `host_leaf` fast paths, and specialized TypedArray/Array numeric-leaf loops while keeping the AOT WebAssembly backend intact and browser memory around ~20–23 MiB PSS.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.4/docs/releases/v0.1.0-alpha.4/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### What changed since alpha 3

- **Strict W^X x86-64 JS JIT (`src/native/es_jit.c`, `src/es_jit.goose`, `src/native/sandbox.c`)**: Added a Tier-1/Tier-2 native x86-64 JIT compiler with OSR, unboxed numeric/i64 loops, polymorphic property/global/call inline caches, call inlining, lazy 256-slot chunked IC slabs, and a strict W^X seccomp BPF rule (`PROT_WRITE` and `PROT_EXEC` never simultaneous). Kept a zero-import AOT stub (`src/es_jit_stub.goose`) so `KS_ENGINE_BACKEND=aot` preserves its verified 40-import `memory64` contract.
- **In-C DOM & browser fast paths**: Added direct C execution of clean single-realm DOM `host_leaf` operations (`createElement`, `appendChild`, `append`, `textContent`, `setAttribute`, `className`, `firstChild`, static `NodeList.length`), direct C `OP_SCAN` for live and static `NodeList`s, specialized `Uint16Array`/`Int16Array` `map`/`filter`/`reduce` numeric-leaf loops, and pre-GC CDP reply flushing in `ks-engine`.
- **Correctness & GC**: Verified 431/431 standalone ECMAScript parity tests against Node, 12/12 `tools/bench-js.py` parity checks, 18/18 GC/RSS leak tests, 56/56 Playwright feature regressions, `target-start`, `native-limits`, `worker-lifetime`, and AOT `check-aot.py`.
- **Layout & standards fixes merged since alpha 3**: Fixed transformed table-part fixed-descendant geometry, Unicode identifier boundaries before Typed OM variable references, `ParentNode.children` receiver validation, balanced column spanners, `Document` factory lengths, intrinsic absolute sizing, inherited font-feature reuse, and display/opacity style-only reads.

### JS & DOM performance highlights (Linux x64)

- **Standalone JS (`tools/bench-js.py`, `out/es` vs Node 26.7.0)**: **2.24×–11.85× faster** across all 12 benchmarks (`calls` **11.85×**, `method` **11.76×**, `array` **7.48×**, `weighted` **7.27×**, `properties` **6.44×**, `records` **5.64×**, `mixed` **5.03×**, `json-array` **4.96×**, `choose` **4.96×**, `numeric` **4.81×**, `predicate` **2.76×**, `same-value` **2.24×**).
- **Browser in-page JS (Goose Surf vs Chromium 151)**: `collections` **1.2 vs 40.2 ms (33.5×)**, `array` **1.0 vs 10.6 ms (10.6×)**, `dom` **1.5 vs 4.6 ms (3.07×)**, `typedInputs` **1.0 vs 2.9 ms (2.90×)**, `typedArrays` **1.4 vs 2.7 ms (1.93×)**, `app` **1.7 vs 1.8 ms (1.06×)**, with **19.7–23.2 MiB PSS** vs Chromium's **179–216 MiB**.
- **End-to-end Playwright (`bench-browser.mjs stock`, `RUNS=7`)**: `collections` **4.68 vs 55.62 ms (11.89×)**, `script` **24.91 vs 75.95 ms (3.05×)**, `array` **13.29 vs 19.50 ms (1.47×)**, `app` **13.81 vs 14.36 ms (1.04×)**, `typedArrays` **7.95 vs 8.11 ms (1.02×)**, `typedInputs` **9.47 vs 9.50 ms (1.00×)**.

*Note: This prerelease ships PGO-optimized binaries verified by CI browser regressions and packaged runtime checks (`56/56` Node + `56/56` native). See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.4/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.*
