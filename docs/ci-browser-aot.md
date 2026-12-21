# Browser build timing and direct AOT

Local builds and **Browser regressions** use Clang by default. For the
[opt-in Wasm64 page engine](native.md#opt-in-aot-engine), run
`KS_ENGINE_BACKEND=aot bash build.sh --browser` on Linux x86-64-v3.
The separate **Browser AOT qualification** workflow selects AOT for
the same Browser jobs and both Linux package checks. Clang still builds
the native host and sandbox. The offline renderer is a separate target.

`KS_BUILD_TIMINGS=1 bash build.sh --browser` reports each compilation
and link phase for the selected backend, including the scene Wasm asset.

## Parallel native builds on pull requests

With `KS_SPLIT_BROWSER=1`, Goosew emits 8 C units for the host and,
when using the Clang engine, 12 for the engine, plus an entry and
runtime file for each. Four Clang
workers compile each group with the existing flags. A relocatable link
combines the parts in manifest order. The final links, prelude recording,
sandbox, host bindings and test steps stay the same. The two resulting
executables can differ at the byte level because optimization now happens
within smaller translation units. Clang keeps the original compilation mode on
main, during manual benchmarks and PGO, and for normal local builds.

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

The **Browser AOT build probe** workflow measures the Clang build, then
runs `tools/probe-browser-aot.sh` in scratch space. Both use the release
pins and checksums in `tools/toolchain.sh`. The probe builds the same
Wasm64 region profile and typed callback library as the browser.
Each candidate phase has a
240-second timeout. Its TSV records exit status, milliseconds and output
bytes even when compilation fails. No candidate is loaded or executed.

A [matched Actions experiment](https://github.com/mewhhaha/goose-surf/actions/runs/50627459407)
used Ubuntu 24.04, four Intel Xeon 6973P-C vCPUs and wtime-aot v0.18.4.
Both Goose versions compiled the real engine with `-O2`. Native C emission
used `--target native --stack-reserve 64G`. The Wasm path used
`--target wasm-direct --wasm-memory64 --wasm-bundled-host --wasm-max-pages 262144`.

| Goose release | Native C | Wasm64 | wtime x64 executable | wtime x64 shared library |
| --- | ---: | ---: | ---: | ---: |
| v2026.6-1 | 1,845 ms | 1,766 ms | failed at 421 ms | failed at 1,028 ms |
| v2026.6-10 | 1,207 ms | 1,179 ms | failed at 332 ms | failed at 898 ms |

Both modules had 40 imports, including 16 browser-specific functions.
`wtime-aot --backend x64` rejected `env.ks_audio` (eight i64 arguments,
one i64 result). Adding `--cdylib` rejected `goose.write` (i64 and i32,
no result). All four attempts exited 4 and produced zero bytes. The
[probe source](https://github.com/mewhhaha/goose-surf/blob/19a517dd104d188caad46e74c5f99b28182c9d3f/tools/probe-browser-aot.sh)
includes both controls and static import inspection. These results predate
typed callbacks. The AOT qualification workflow exercises
the library through the sandboxed host.
