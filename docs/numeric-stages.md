# CSS numeric values (#48)

[The 42 cases](../test/numeric-stages.mjs) read the inline declaration,
Typed OM value, resolved width and border-box width on an initial page,
after a live edit and on a fresh final page. The containing block grows
from 160 to 320px and the font from 12 to 20px. Root font size and line
height stay at 16 and 24px. The boxes have no padding or borders.

## Conversion and deferred values

| Input | Computed before → after | Used width in px |
| --- | --- | --- |
| `1in` and `2.54cm` | 96px | 96 → 96 |
| `(1in / 24px) * 1em` | 48px → 80px | 48 → 80 |
| `25% + 2em + 1rem` | `calc(25% + 40px)` → `calc(25% + 56px)` | 80 → 136 |
| `max(1em, 50% - 45px)` | `max(12px, 50% - 45px)` → `max(20px, 50% - 45px)` | 35 → 115 |
| `1lh + 1rlh` | 42px → 54px | 42 → 54 |
| `log(32, 2) * 1em` | 60px → 100px | 60 → 100 |
| `progress(2em, 0px, 80px) * 100px` | 30px → 50px | 30 → 50 |
| Halfway from `10% + 1em` to `50% + 3em` | `calc(30% + 24px)` → `calc(30% + 40px)` | 72 → 136 |

## Signs, non-finite math and progress

[Before](https://github.com/mewhhaha/goose-surf/actions/runs/50635368270)
at `fb0a9e1373b79cbb1824502f95bd35d752383a3c`, with the engine from
`82bd8f3`, ten cases gave wrong widths on both Goose hosts, even on a
fresh parse.

* Both `-0em` and `0em` serialize as `0em`. Taking the reciprocal of
  `sign()` and clamping it to ±1 makes their signs visible as 32 and 48px.
  `abs(-0em)` now gives positive zero. Exact `rem(-2em, 4px)` and
  `mod(2em, -4px)` keep the dividend and divisor signs respectively.
  `round(-1em, 40px)` retains negative zero, including at the halfway point.
* A NaN divisor for `rem` or `mod` and opposite signs in
  `mod(-0em, infinity * 1px)` propagate NaN through an outer addition.
  Only the final width goes to zero. `round` now reads `NaN` and
  `infinity` as operands. The bounded infinity case gives 72px.
* `progress(50%, 0%, 100%) * 1em` computes to half an em even in a
  zero-width parent. Its measured widths were 0 → 0 and are now 6 → 10.
  The mixed `progress(50%, 0px, 200px) * 100px` stays unresolved until
  layout and gives 40 → 80. Chromium 159 rejects that declaration, so
  the fixture checks its `auto` fallback separately (160 → 320).

[After](https://github.com/mewhhaha/goose-surf/actions/runs/50636476712)
at `08df4360e78f11d4a268adf522c3fc5d20833a81`, all 42 cases pass on
both Goose hosts. All 41 common cases agree with Chromium 159.0.8154.6
in Typed OM, resolved width and box geometry. Every edit matches a
fresh page. Specified strings differ in three cases. Goose folds
`(96px / 24px) * 1em` to `4em` and `abs(0em)` to `0em` earlier,
and prints extra parentheses around `NaN * 1em` in the log-domain case.

## Pinned files and intrinsic width

Before and after, both hosts pass 19 of the 20 issue files, including
all six expected by Kitesurf. Chromium passes 8 of 20. No assertion
result changed. Each run used one attempt with no retries or lost contexts.

| Expected file | Goose assertions per host | Chromium |
| --- | ---: | ---: |
| `absolute-length-units-001.html` | 7/7 | 7/7 |
| `calc-infinity-nan-computed.html` | 73/73 | 73/73 |
| `calc-infinity-nan-serialize-length.html` | 41/41 | 39/41 |
| `exp-log-compute.html` | 59/59 | 59/59 |
| `progress-computed.html` | 36/36 | 24/36 |
| `typed_arithmetic.html` | 41/41 | 38/41 |

All three pass 18/19 in `calc-size-typed-om.html`. They return
`calc-size(max-content, 0.5 * size)` for `max-width` where the test
expects `calc-size(max-content, (0.5 * size))`. The direct case grows
the intrinsic child from 120 to 180px. The parent measures 60 then
90px in all engines. The serialization failure remains visible.

## Reproduce

The [shared layout step](../.github/workflows/browser-regressions.yml)
runs `numericStages` on Node, native and Chromium in both serial and
parallel CI. Each host must report a pass in `layout-contracts-<host>.log`.

Use [pinned checkouts](../test/scorecard-manifest.json) in `WPT_SRC`
and `KITESURF_SRC`, installed runner dependencies, Playwright 1.65.1
in `examples` and the pinned shell in `CHROMIUM`. The eight extra
CSS Values files pass 8/8 on each Goose host and 7/8 on Chromium
(`progress-serialize.html`). Check each report for the shared failure.

```bash
set -e
KS_SPLIT_BROWSER=1 KS_BUILD_TIMINGS=1 bash build.sh --browser
export KITESURF_TEST_DEPS=$PWD/examples VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000
export TESTS=$PWD/out/numeric.json
python3 tools/issue-wpt.py docs/issue-wpt-6b154a0.tsv --issue 48 --tests "$TESTS"
python3 - <<'PY'
import json, os, pathlib
dest = pathlib.Path(os.environ['TESTS'])
controls = ('signed-zero round-mod-rem-computed round-mod-rem-invalid round-mod-rem-serialize '
            'round-function minmax-length-percent-computed progress-serialize calc-zero-percent-height')
paths = json.loads(dest.read_text())
paths.extend('/css/css-values/' + name + '.html' for name in controls.split())
dest.write_text(json.dumps(paths))
PY
for host in node native chromium; do
  flags=()
  export KS_HOST= WPT_LOOPBACK_SITES=0
  if [ "$host" = native ]; then export KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1; fi
  if [ "$host" = chromium ]; then flags=(--chromium); fi
  node test/playwright-features.mjs "${flags[@]}" numericStages
  code=0
  RESULTS="$PWD/out/numeric-$host.json" SUMMARY="$PWD/out/numeric-$host-summary.json" \
    node test/wpt-suite.mjs --list "${flags[@]}" || code=$?
  test "$code" -le 1
done
```
