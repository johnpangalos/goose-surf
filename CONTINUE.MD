# Continuing Goose Surf parity work

The [layout follow-up](docs/layout-acceptance.md) on
[#44](https://github.com/mewhhaha/goose-surf/issues/44) reached
**688 of 721** fragmentation files and **36 of 36** one-axis overflow
files on both hosts. The first two reproductions below now pass.
Keep those probes as controls. A remaining case is
`css/css-break/out-of-flow-in-multicolumn-111.html`, with a fixed
descendant inside nested clipping blocks. Compare fragment coordinates
before paint, and check that the outer clips still apply. Keep the
longer-term parity work and the separate print checks below.

## Earlier checkpoint at d1107fb

| Selection | Goose Surf | Chromium 159 | Evidence |
| --- | ---: | ---: | --- |
| Columns and flex, counting each path once | 684/721 | 673/721 | [Columns](docs/column-fragmentation.tsv) and [flex](docs/flex-fragmentation.tsv) at `d27cb43` |
| Wider Grid Lanes run | 155/177 | 30 default, 137 experimental | [Results](docs/grid-lanes-fragmentation.tsv) at `d27cb43` |
| One-axis overflow | 30/36 | 33/36 | [Results](docs/column-clips.tsv) at `d1107fb` |
| Screen rendering | 2,768/2,808 Node | 2,414/2,808 | [Same files](docs/rendering-comparison.tsv) at `d1107fb` |

These selections overlap. WPT scores each engine against the file's
assertions or reference page. In the 721-file run, 32 passed only in
Chromium, 43 only in Goose and five failed in both. Use direct comparisons
for browser agreement. For example, `out-of-flow-in-multicolumn-109` now
matches its WPT reference in Goose and still differs from Chromium.
See [the test breakdown](docs/issue-review.md#clipping-across-columns-and-svg-viewports).

The last full layout run at `d27cb43` passed 52 suites and 618 retained
frames. The SVG follow-up at `d1107fb` passed both hosts' 366 browser
feature checks, all 78 SVG files and the 65 embedded SVG pages. The
follow-up reran the affected direct suites, including the new SVG clip
suite. The full layout runner now discovers 53 suites.

At this checkpoint 42 GitHub issues were open. The
[benchmark report](docs/benchmarks.md) for `d1107fb` shows the lowest
time and memory on 24/24 tasks against saved reference runs. System load
was lower for Goose. The rotating 500-row comparison measured 14.75 ms
for Goose, 43.33 ms for Chromium and 185.56 ms for Kitesurf. Use that
run for a same-session comparison.

## Reproductions and regression checks

1. Compare `out-of-flow-in-multicolumn-114` and `-115` in
   `css/css-break/`. They differ by size containment. In `115`, a
   positioned box starts 50px above its containing block, which starts
   20px into column two. Goose put the child at (100, −30) relative to
   the columns. Chromium put it at (50, 70). Trace the negative inset
   through `place_abs` in `src/ks_place.goose` and `positioned_columns`
   in `src/ks_columns.goose`. Check where the coordinate first diverges
   before changing the clip. This small experiment could address two
   focused files, one of them tracked.
2. Compare `overflow-clip-015` through `-017` and
   `css/css-multicol/abspos-multicol-in-second-outer-clipped.html`.
   If these need the same position mapping, consider sharing a mapping
   from the continuous layout to each column between placement, paint,
   hit testing and scroll measurement. That larger change could cover
   more nested cases. It risks changing working flex, grid and table
   layouts, so retain the direct before and after comparisons.
3. Keep the [three print differences](docs/print-differences.tsv) separate.
   CSS Break passed 70/70 and CSS Page passed 177/180. All 19 content
   checks passed across 458 PDFs at `d27cb43`. Recheck
   `fixedpos-with-iframe-print.html`, `page-box-005-print.html` and
   `page-name-abspos-002-print.html` for pixels and page counts. Use
   `node test/page-rules.mjs --breaks` and `--all`, then pass each
   printed output directory to `node test/print-content.mjs` with the
   corresponding flag. Compare the latter with `tools/compare-print.py`.

## Repeat the checks

Use the [pinned setup](ROADMAP.md#animation-checks) and
[WPT runner](test/wpt-suite.mjs). Set `WPT_SRC`, `KITESURF_SRC`,
`KITESURF_TEST_DEPS` and `CHROMIUM` to the checkouts, dependency
directory and Chromium 159.0.8154.6 shell. The commands below rebuild
the lists from tracked evidence. They need no previous scratch directory.

```sh
KS_COMPACT_HOST=1 KS_WEBGL2=1 KS_BROTLI=1 bash build.sh --browser
python3 - <<'PY'
import csv, json
from pathlib import Path
out = Path('out/parity')
out.mkdir(parents=True, exist_ok=True)
def paths(name):
    with open('docs/' + name + '.tsv') as f:
        return {r['path'] for r in csv.DictReader(f, delimiter='\t')}
wide = paths('column-fragmentation') | paths('flex-fragmentation')
clips = paths('column-clips')
assert len(wide) == 721 and len(clips) == 36 and len(wide & clips) == 5
for name, group in [('wide', wide), ('clips', clips)]:
    (out / (name + '.json')).write_text(json.dumps(sorted(group)))
PY

export ONCE=1 WORKERS=5 TIMEOUT=31000 VERIFY_MANIFEST=1
export TESTS="$PWD/out/parity/clips.json"
KS_HOST="$PWD/out/ks-serve" WPT_LOOPBACK_SITES=1 RESULTS=out/parity/native.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/parity/node.json node test/wpt-suite.mjs --list
KS_HOST= RESULTS=out/parity/chrome.json node test/wpt-suite.mjs --list --chromium
```

Repeat with `wide.json` and distinct output names. Inspect the JSON even
when a run exits nonzero. Keep the first attempt and compare path sets,
including any lost passes, with [compare-wpt.py](tools/compare-wpt.py).
For direct geometry and pixel comparisons, run this before editing.

```sh
pw="$KITESURF_TEST_DEPS/node_modules/playwright-core"
node test-engine-column-clips.mjs "$pw" "$CHROMIUM"
node test-engine-column-insets.mjs "$pw" "$CHROMIUM"
node test-engine-layout-restyles.mjs "$pw" "$CHROMIUM"
node test-engine-svg-clips.mjs "$pw" "$CHROMIUM"
node tools/compare-reftests.mjs "$pw" "$CHROMIUM" out/parity/wide.json \
  --fragments --text-ranges --wpt-client --reuse-references > out/parity/before.json
```

After rebuilding, repeat the capture into `out/parity/after.json` and run

```sh
python3 tools/triage-fragments.py out/parity/after.json \
  --before out/parity/before.json --agreement --exact --out out/parity/review
python3 tools/run-layout.py --workers 4
```

Inspect `review.tsv` for differences against both WPT references and
between browsers. The static capture covered 625 pairs in the last run.
Keep all 721 files in WPT, including scripted fixtures.

## Publishing

- Push verified changes to `main`. Keep [the roadmap](ROADMAP.md) and
  [issue evidence](docs/issue-review.md) current. Close an issue only
  after its acceptance checks pass, with a brief evidence link.
- Refresh the README graphs after committing engine changes. Use
  `python3 tools/update-benchmarks.py --use-build --compare-script`
  with a matching compact build. This reuses the saved Chromium and
  Kitesurf trials and rotates all three browsers on the scripted page.
  Use `--refresh-references` instead to refresh all browsers. Verify with
  `python3 tools/update-benchmarks.py --check`.
- Keep the [loading policy](docs/loading-policy.md) in place.
  [#95](https://github.com/mewhhaha/goose-surf/issues/95) still needs
  an independent isolation review.
