# Browser build timing and direct AOT

The current browser build uses a Goose-to-C compiler, Clang, a separate
native sandbox/supervisor, and native prelude and optional codec bindings.
The legacy standalone artifact built without `--browser` is not the engine
used by the hosted browser regression tests.

`KS_BUILD_TIMINGS=1 bash build.sh --browser` reports the Goose C generation,
Clang object compilation, both native links and the separate scene Wasm
asset. The normal artifact and security configuration do not change.

## Parallel native builds on pull requests

On pull requests the workflow sets `KS_SPLIT_BROWSER=1` on the build
step only. The pinned Goose compiler emits 12 C units for the engine and
8 for the host, plus an entry and runtime file for each. Four Clang
workers compile each group with the existing flags. A relocatable link
combines the parts in manifest order. The final links, prelude recording,
sandbox, host bindings and test steps stay the same. The two resulting
executables can differ at the byte level because optimization now happens
within smaller translation units. Main, manual benchmarks, PGO and normal
local builds keep the original compilation mode.

To compare clean builds from the current commit on a four-CPU Linux
runner with the workflow dependencies installed, run both orders separately.

```sh
bash tools/compare-browser-builds.sh serial-first
bash tools/compare-browser-builds.sh split-first
```

The helper measures fresh builds, checks the native executable headers and
stack protector imports, and compares hashes of every other output file.
No generated code, browser artifacts or timings are cached.

[Paired clean builds on Ubuntu 24.04](https://github.com/mewhhaha/goose-surf/actions/runs/50627832792)
with Clang 18.1.3 and Goose v2026.6-1 timed the full browser build.
Each row used a single four-vCPU runner.

| Runner and order | Serial | Split | Saved |
| --- | ---: | ---: | ---: |
| AMD EPYC 7763, serial first | 231.551 s | 100.075 s | 56.8% |
| Intel Xeon Platinum 8573C, split first | 211.807 s | 85.994 s | 59.4% |

In both comparisons all 27 other files matched byte for byte. The
[full browser regression run](https://github.com/mewhhaha/goose-surf/actions/runs/50627739943)
passed on the split build, including both hosts, a cold Chromium comparison,
list counters, decoration baselines and retained redraw checks. These
percentages describe build time only.

## Direct Wasm64 experiment

The separate **Browser AOT build probe** workflow uses pinned Goose v2026.6-10 and
wtime-aot v0.18.4, verifies their release digests, and compiles the actual
`src/ks_engine.goose` in a scratch directory. It compares current and newer
Goose C emission as controls and reports direct Wasm and AOT wall times,
exit codes and output sizes. The AOT artifact is never started. If the
probe succeeds, a replacement is still conditional on supplying equivalent
native host bindings, preserving sandbox/process/file limits, matching
browser regression checks, and winning measured build time on the same
runner. A compile failure is diagnostic, not a result for the default build.
