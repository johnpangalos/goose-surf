# Checking the alpha 1 issues against later builds

On December 17, 2026, 78 issues were open at the start of this review.
One was [the roadmap](https://github.com/mewhhaha/goose-surf/issues/1).
Twelve covered performance, isolation or developer tools without a list
of alpha 1 failures. The other 65 listed 1,367 Web Platform Tests (WPT),
55 Playwright tests and 74 Test262 Intl scripts.

We matched those case names against the [alpha 2 scorecard](releases/v0.1.0-alpha.2/README.md).
Of those 65 issues, 51 still had a failure or skip in at least one reported
configuration at release. The other 14 had cleared their original lists.
That comparison is historical. Check the acceptance criteria and later
reports before closing an issue. For instance, #46 passed all 18 original
tests but still has [nine ruby failures](ruby-comparison.tsv).

## Rechecking 18 groups

We selected issues whose original WPT cases passed in alpha 2 or the later
[rendering run](rendering-comparison.tsv), excluding those with outstanding
Playwright cases in alpha 2. In [the first run by file](issue-rechecks.tsv),
the Node host at `47938b7` passed **385 of 386**. Only the quirks-mode
underline test in #39 missed its reference. A reference image can fail
without a failed JavaScript assertion.

| Issue | WPT files passed |
| --- | ---: |
| [#25](https://github.com/mewhhaha/goose-surf/issues/25) | 10/10 |
| [#34](https://github.com/mewhhaha/goose-surf/issues/34) | 4/4 |
| [#38](https://github.com/mewhhaha/goose-surf/issues/38) | 6/6 |
| [#39](https://github.com/mewhhaha/goose-surf/issues/39) | 47/48 |
| [#41](https://github.com/mewhhaha/goose-surf/issues/41) | 10/10 |
| [#43](https://github.com/mewhhaha/goose-surf/issues/43) | 12/12 |
| [#46](https://github.com/mewhhaha/goose-surf/issues/46) | 18/18 |
| [#47](https://github.com/mewhhaha/goose-surf/issues/47) | 37/37 |
| [#49](https://github.com/mewhhaha/goose-surf/issues/49) | 13/13 |
| [#51](https://github.com/mewhhaha/goose-surf/issues/51) | 23/23 |
| [#56](https://github.com/mewhhaha/goose-surf/issues/56) | 31/31 |
| [#59](https://github.com/mewhhaha/goose-surf/issues/59) | 35/35 |
| [#60](https://github.com/mewhhaha/goose-surf/issues/60) | 15/15 |
| [#61](https://github.com/mewhhaha/goose-surf/issues/61) | 33/33 |
| [#62](https://github.com/mewhhaha/goose-surf/issues/62) | 28/28 |
| [#71](https://github.com/mewhhaha/goose-surf/issues/71) | 8/8 |
| [#79](https://github.com/mewhhaha/goose-surf/issues/79) | 22/22 |
| [#81](https://github.com/mewhhaha/goose-surf/issues/81) | 33/33 |

For a repeat, save the second column of the TSV without its header as a
JSON array of paths. Use the [pinned setup](../ROADMAP.md#animation-checks)
and run from the project root.

```sh
TESTS=out/paths.json RESULTS=out/issue-rechecks.json VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000 node test/wpt-suite.mjs --list
```

## WebAssembly imports

For [#81](https://github.com/mewhhaha/goose-surf/issues/81) all 33 files
ran through 155 passing subtests. The 28 tentative ES module files include
both window and worker versions of namespace identity, mutable globals,
cycles, reserved names, string imports and source-phase imports. All six
source-phase files passed. The other five files cover string built-ins,
constants and imports. Ordinary module instantiation and invalid module
checks also passed in the [feature suite](../test/playwright-features.mjs).

## Temporal and Intl

The compact Linux x64 package at `47938b7` passed all **1,353** selected
Intl scripts with the manifest pinned to Test262 `feba3add9`. This includes
all 66 Temporal and eight other Intl cases from [alpha 1](releases/v0.1.0-alpha.1/intl-remaining.tsv).
See the [earlier two-package and Chromium comparison](../ROADMAP.md#intl-results-at-5b59874).
This selection exercises Temporal through Intl. It does not cover every
standalone Temporal API.

For [#84](https://github.com/mewhhaha/goose-surf/issues/84), the
`temporalIntl` check verifies distinct Instant copies, nanosecond precision,
invalid fields, range errors, date and duration formatting. The copy
retains 123,456,789 fractional nanoseconds. Both Goose hosts and Chromium
159 passed. The check for calendars no longer supported in Goose runs only
on the Goose hosts.

We rebuilt the same revision without `src/web/1-z-temporal.js` in the
bundle, keeping the shared Intl adapter. Only the engine and its web seal
differed. Including the module added **16,384 installed bytes** to the
14,221,250-byte control. In [48 alternating pairs](temporal-startup.json)
of fresh launches, the median startup difference was +0.08 ms. The middle
half ranged from −0.53 to +1.12 ms. The median paired difference through
the first screenshot was −0.01 ms. The sample does not establish a
consistent startup penalty.

## Typed arrays and WebAssembly decoding

We verified the alpha 1 Linux runtime against its [published manifest
hash](releases/v0.1.0-alpha.1/metrics.json). Each task ran on a fresh page
with rotating browser order. Times below are medians of 12 trials per
browser. CPU time and process-tree PSS are from the [first run](array-wasm-trials.json).
The [second run](array-wasm-repeat.json) repeated the same comparison.
The [full benchmark](benchmarks.md) ran separately under higher load.

| Task | Browser | Time (ms) | Repeat (ms) | CPU (ms) | PSS (MiB) |
| --- | --- | ---: | ---: | ---: | ---: |
| typedInputs | Alpha 1 | 4.82 | 5.24 | 4.24 | 17.52 |
| typedInputs | Goose 47938b7 | 2.80 | 3.13 | 2.46 | 21.56 |
| typedInputs | Chromium 159 | 5.47 | 5.14 | 6.21 | 181.47 |
| typedInputs | Kitesurf | 103.85 | 103.59 | 168.50 | 440.69 |
| wasmDecode | Alpha 1 | 7.52 | 7.69 | 6.76 | 19.56 |
| wasmDecode | Goose 47938b7 | 4.22 | 4.42 | 3.43 | 22.79 |
| wasmDecode | Chromium 159 | 3.93 | 3.89 | 4.26 | 177.43 |
| wasmDecode | Kitesurf | 97.81 | 96.65 | 127.89 | 446.37 |

The installed runtime grew from 12,172,046 to 14,237,634 bytes between
these builds. Both tasks used more memory than in alpha 1. The builds
differ in many features, so the package and memory changes cannot be
attributed to either optimization alone.

- **[#88](https://github.com/mewhhaha/goose-surf/issues/88)**. Goose built
  five 65,536-element arrays 2.67 ms faster than Chromium in the first
  run. The separate `typedInputs` check mutates each copy, verifies all
  five buffers and the source, and checks getter order on a sparse array.
- **[#89](https://github.com/mewhhaha/goose-surf/issues/89)**. Setup fell
  from 5.20 to 3.36 ms and decoding from 2.31 to 0.75 ms. Chromium took
  2.72 and 1.20 ms respectively. Goose still took **0.29 ms longer**
  overall in the first run and 0.54 ms longer in the repeat. The original
  timer includes setup. Every trial checks a rolling hash over 262,144
  decoded words and the final sum. `wasmCalls` grows memory through
  different imports in two instances of one compiled module.

The following checks passed on native Goose, Node-hosted Goose and
Chromium 159. Use the same dependencies as the [local benchmarks](benchmarks.md).

```sh
KS_HOST=out/ks-serve node test/playwright-features.mjs typedInputs temporalIntl wasmCalls wasmValidation
KS_HOST= node test/playwright-features.mjs typedInputs temporalIntl wasmCalls wasmValidation
node test/playwright-features.mjs --chromium typedInputs temporalIntl wasmCalls wasmValidation
```
