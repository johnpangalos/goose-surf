# Two offline WPT review cards

For #209, keep the [pinned WPT manifest](wpt-shards.md) and empty evidence
directory outside the source tree or under ignored `out/`. This creates no
results in the automated scorecard. Select the intended clean Surf checkout
with `--surf`, which defaults to the repository containing this tool.

```sh
python3 -B -S tools/manual_wpt.py "$WPT_SRC" out/MANIFEST.json out/receipts --surf "$PWD"
python3 -B -S tools/test-manual-wpt.py -v
```

Each card binds its intended Surf source to the selected checkout’s current
HEAD commit and tree in `surf.gitCommit` and `surf.gitTree`. These fields
identify the plan before any browser runs. Use that same clean revision
to audit the attempt. A new commit requires fresh cards even if its tree
is unchanged. Staged, modified and non-ignored untracked files block planning.

The tool separately verifies the WPT checkout, manifest digest, Git blobs and fixture bytes.
The manifest assigns the test types even though neither filename has a type suffix.
The cards extract the exact instructions from each pinned paragraph.

| Case | What the reviewer must check | Local resources |
| --- | --- | --- |
| [color](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/CSS2/colors/color-applies-to-010.xht#L20) · visual | “Filler Text” is green **and** a green bullet is on its left. | Serve unchanged as `application/xhtml+xml`. Inline CSS only. |
| [local](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-backgrounds/background-attachment-local.html#L27) · manual | Start with the cat visible. Scroll the blue-bordered element and observe whether the cat scrolls out of view. | Serve as `text/html` with the relative [support/cat.png](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/css/css-backgrounds/support/cat.png) (98 × 99, `image/png`). |

Author, reviewer, help and doctype identifiers need no fetch. There is no
reference page, testharness script or external stylesheet. Use the existing
trusted-local route. If the required MIME type, image, display or interaction
is unavailable, record the blocker and leave the verdict empty.

## One directory per host and case

Use `node-color`, `node-local`, `native-color` and `native-local` under a fresh
root for each attempt. Retain the originals. Before execution, all four cards
start at **no-result** with a null verdict. The synthetic tests use only files
already in this repository and contribute no execution records.

1. Save `attempt.json` with the exact emitted `card`. For **blocked**, add only
   `"execution":"blocked"` and a nonempty `reason`. Otherwise record
   `"execution":"executed"`, the `producer` build record, observed `responses`
   keyed by final resource path (status, MIME, body SHA-256 and matching
   source blob as in `expectedResponses`), and `captures`.

   Retain the build artifacts with the source checkout. For an executed
   attempt the validator compares `producer.gitCommit`, `gitTree` and
   `hostMode` against the selected source and host. It recomputes
   `ksEngineSha256` from `out/ks-engine` and `hostSha256` from
   `host/ks-serve.mjs` for Node or `out/ks-serve` for native. Include
   `ksEngineLibrarySha256` when `out/engine.so` exists. Planning and blocked
   records require no build artifacts.
2. Each capture is keyed by `view` for color or by `before` and `after` for local.
   Keep the corresponding full-viewport PNGs (`view.png`, etc.) and record
   `sha256`, `viewport` as [width, height] in CSS pixels at device scale 1,
   and `windowScroll` as [0, 0]. Keep the element in view. For local also
   record `target` as `#test-container` and measured `scrollTop` from zero
   to at least 99 CSS pixels at the same viewport. This provides room for the
   image to leave the box. The distance alone establishes no verdict.
3. Execution stays **manual-required** until a human checks each named condition.
   Save a separate `review.json` with `"kind":"human"`, a named `reviewer`,
   `attemptSha256` over the original JSON bytes, `observations` keyed by every
   card check (each has boolean `met` and a descriptive `note`), and an explicit
   `verdict` of `PASS` or `FAIL`. A missing initial cat blocks the trial.
   Preserve the emitted review digest with the receipt.

A matching producer record shows that the supplied files match the recorded
digests. Git ignores build outputs, so the check cannot prove that those
files came from HEAD or executed in a browser. Retain the build log and
original observations for independent review.

The `reviewer` field records an assertion of identity, even when its value
looks like a hash. No field authenticates the human reviewer. The attempt
and review digests bind the recorded bytes. They cannot establish who wrote
the review or what the images show.

Screenshots, scroll events and similarity to Chromium cannot award a verdict.
Only an explicit, consistent human review of the visual or manual criteria
can supply one.
