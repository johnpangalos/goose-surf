# Variable substitution and live style changes (#50)

The [19 original files](issue-wpt-6b154a0.tsv) include three Kitesurf
expected passes. The [focused selection](../tools/layout-acceptance.py)
checks those paths, every previous pass and the individual assertions in
the shared presentation attribute file. The [restyle tests](../test/variable-restyles.mjs)
compare a forced initial style, a live mutation and independently parsed
final markup. Each engine must reach the specified values, produce a
visible change and match its fresh image exactly.

## Declaration trace

The order control reproduces target 9 from
`variable-substitution-shorthands.html`. The inline style starts with
`border-style:dashed`, `border-left:var(--one)` and
`border-width:var(--width)`. The custom properties supply `5px solid black`,
`3px dotted red` and `1px` for `--one`, `--two` and `--width`.

| Edit | Top, right, bottom, left widths (px) | Left style |
| --- | --- | --- |
| Parse left before width | 1, 1, 1, 1 | solid |
| Assign `style.borderLeft = 'var(--two)'` | 1, 1, 1, 3 | dotted |
| With left last, assign `style.borderWidth = 'var(--onepx,2px)'` | 2, 2, 2, 2 | dotted |

The [CSSOM declaration block](../src/web/2-c-css-style.js) retains the
source shorthand for longhands awaiting substitution. In the
[cascade](../src/ks_css.goose), `css_decl` stores unresolved declarations
with their importance. After custom properties resolve, `style_decls`
substitutes and parses each declaration in the pass for its longhands.
An invalid value at computed-value time expands to `unset`.
The test changes a valid margin to `red` and expects zero, even with
an earlier 77px declaration and a 21px fallback. Removing the variable
instead selects 21px. Separate controls exercise `inherit` and
`revert-layer` across a change of the inherited variable.

## Dependency and animation checks

An inherited `attr()` value feeds a child's margin through a custom
property. Removing the source attribute selects its 3px fallback.
Changing the originating attribute on a generated pseudo-element updates
both its content and padding. The registered-length control checks an active
transition from 6px to 42px and its dependent margin. The three pinned attribute
restriction files run unchanged, including `attr-security-transition-interpolated.html`.
No loading, origin, URL or attribute restriction is changed.

## Presentation attributes and namespaces

The [pinned WPT](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-variables/variable-presentation-attribute.html)
checks three parsed SVG rectangles (10px, 20px and inherited 5px strokes)
and a symbol's clip. It then creates rectangles with
`document.createElement("rect")` in an HTML document. Appending them
under SVG does not change their HTML namespace. A default-value failure
ends that subtest before its variable assignments. The existing
`variablePresentationStroke` control changes inherited and local widths
on actual SVG elements while retaining the computed-style objects. The
new test removes the inherited value and compares the fallback stroke
and pixels with a fresh SVG document.

## Hosted evidence

The [baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50633700312)
at `fcd7c0342674e76384464d359440c7c4dd932ca7` used the engine from
`b312180404f349540529f3f6fffd80ca2cfce9b2`. The [fixed run](https://github.com/mewhhaha/goose-surf/actions/runs/50633653150)
at `336eca20df6f993bf48e2a7a503c2c1613c54478` differs only in
`src/ks_css.goose`. The baseline failed four of 16 edits in each Goose
host. Chromium passed all 16. Both hosts and Chromium passed all 16 after
the fix. All nine existing [layout restyles](../test-engine-layout-restyles.mjs)
also passed.

| Paused effect and edit | Main, both Goose hosts (px) | Fixed and Chromium (px) |
| --- | --- | --- |
| Change `--edge` in `margin:var(--edge)!important`, read left | 60 → 60 | 4 → 8 |
| Change the attribute in an important typed left border width | 18 → 18 | 3 → 7 |
| Remove the important shorthand | 60 → 60 | 4 → 60 |
| Make the important shorthand invalid at computed-value time | 60 → 60 | 4 → 0 |
| Control with a literal important shorthand | 4 → 8 | 4 → 8 |

The paused animation's unprotected top padding is 20px throughout.
The four failures had identical incorrect live and fresh values.
Comparing both states against independent expected values exposed the
lost priority. `style_longhand` now records each substituted physical
property in `imp_props` just as it does for literal declarations.
This keeps the sampled animation from replacing an important longhand.
Removing the declaration releases the property to the animation.

The [final check](https://github.com/mewhhaha/goose-surf/actions/runs/50634038022)
at `624f3e79aa135086bb4f7dedade7ace9619b4d44` uses the same source and
tests as `68643e0ea63f8e79eb37b2d55b301dfffdd65ffd`. Only the private
workflow differs. The first comparison used a step function to read the
transition endpoint. The final check pauses the actual linear transition
and seeks to 25%, 50% and 75%. All three browsers reported 15px, 24px and
33px on both the registered property and its dependent margin. The final
42px state matched the fresh page. All 16 edit controls passed again,
alongside `variablePresentationStroke` and the nine layout restyles.

### Original files

The three hosted WPT reports were unchanged across this source change,
including the failed assertion details. Each run used one attempt per
file with no retries or lost contexts.

| Selection | Node | Native | Chromium |
| --- | ---: | ---: | ---: |
| Original files | 18/19 | 18/19 | 12/19 |
| Kitesurf expected passes | 3/3 | 3/3 | 2/3 |
| Shorthand assertions | 51/51 | 51/51 | 51/51 |
| Attribute restrictions, interpolation, animation | 32/32, 3/3, 9/9 | 32/32, 3/3, 9/9 | 32/32, 3/3, 9/9 |
| Registered angle animation with math functions | 36/36 | 36/36 | 36/36 |
| Mixed presentation attribute file | 37/48 | 37/48 | 34/48 |

`variable-declaration-29.html` uses the invalid name `--` with a green
fallback. Goose matched its reference byte for byte. Chromium differed
by 963 pixels. This, the shorthand file and the interpolated attribute
file were already passing in both Goose hosts before the change.
All eleven Goose misses in the presentation file are HTML-namespace
default checks also missed by Chromium. They concern
`color-interpolation-filters`, `fill`, `flood-color`, `font-family`,
`glyph-orientation-vertical`, `kerning`, `lighting-color`, `pointer-events`,
`stop-color`, `stroke` and `writing-mode`. The four actual SVG assertions
pass. The shared default checks remain separate from #50's mutation and
cascade behavior.

## Reproduce

Use the [pinned checkouts](../test/scorecard-manifest.json) in `WPT_SRC`
and `KITESURF_SRC`, Playwright 1.65.1 installed under `examples`, the
runner dependencies and Chromium 159.0.8154.6 in `CHROMIUM`.

```bash
set -e
KS_SPLIT_BROWSER=1 KS_BUILD_TIMINGS=1 bash build.sh --browser
mkdir -p out/variables
export KITESURF_TEST_DEPS=$PWD/examples VERIFY_MANIFEST=1 ONCE=1 WORKERS=5 TIMEOUT=31000
export TESTS=$PWD/out/variables/tests.json
python3 tools/layout-acceptance.py --variables --tests "$TESTS"
for host in node native chromium; do
  flags=()
  export KS_HOST= WPT_LOOPBACK_SITES=0
  if [ "$host" = native ]; then export KS_HOST=out/ks-serve WPT_LOOPBACK_SITES=1; fi
  if [ "$host" = chromium ]; then flags=(--chromium); fi
  node test/playwright-features.mjs "${flags[@]}" variableRestyles variablePresentationStroke
  code=0
  RESULTS="$PWD/out/variables/$host.json" SUMMARY="$PWD/out/variables/$host-summary.json" \
    node test/wpt-suite.mjs --list "${flags[@]}" || code=$?
  test "$code" -le 1
done
python3 tools/layout-acceptance.py --variables --results out/variables
```

Pass `--before path/to/baseline` to the last command to reject any lost
file or new failing presentation assertion in a three-host comparison.
