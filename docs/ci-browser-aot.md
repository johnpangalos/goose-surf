# Browser build timing and direct AOT

The current browser build uses a Goose-to-C compiler, Clang, a separate
native sandbox/supervisor, and native prelude and optional codec bindings.
The legacy standalone artifact built without `--browser` is not the engine
used by the hosted browser regression tests.

`KS_BUILD_TIMINGS=1 bash build.sh --browser` reports the Goose C generation,
Clang object compilation, both native links and the separate scene Wasm
asset. The normal artifact and security configuration do not change.

The separate **Browser AOT build probe** workflow uses pinned Goose v2026.6-10 and
wtime-aot v0.18.4, verifies their release digests, and compiles the actual
`src/ks_engine.goose` in a scratch directory. It compares current and newer
Goose C emission as controls and reports direct Wasm and AOT wall times,
exit codes and output sizes. The AOT artifact is never started. If the
probe succeeds, a replacement is still conditional on supplying equivalent
native host bindings, preserving sandbox/process/file limits, matching
browser regression checks, and winning measured build time on the same
runner. A compile failure is diagnostic, not a result for the default build.

The isolated probe logs compile metadata and discards the candidate binary.
Its status never gates the standard browser regression workflow.
