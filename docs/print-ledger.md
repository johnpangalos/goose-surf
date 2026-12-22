# Offline print evidence for #204

Run `python3 -B tools/test-print-ledger.py -v` for the synthetic tests.
They use temporary lists and in-memory page data. No browser, WPT checkout
or archived report is required.

For the real inventory use the [pinned WPT v9 manifest](wpt-shards.md)
at `ed5a113c628a2fe255aad1861b2b6e6c230b1817`. The scorecard pin and
[shared baseline](../tools/wpt-shards-baseline.json) must agree. The
original manifest SHA-256 is
`eafdc124a9e848c038ea79d281224b6189eb3ace8736a6077d58e754c482bfe4`.
From the repository root, the first command emits zero verdicts. Run
the second only with an original reviewed Actions ZIP for one snapshot.

```sh
python3 tools/print-ledger.py MANIFEST.json > inventory.json
python3 tools/print-ledger.py MANIFEST.json --archive "$ZIP" > run.json
sha256sum inventory.json run.json
```

## What the 456 URLs represent

The lists were checked against Surf `61076e1967bfb62da7be20c2d02d9b2507d4786e`.
They describe historical selections. Only a verified per-URL receipt
supplies a verdict, scoped to its own earlier tree, host and run attempt.
The three membership flags overlap. The `evidence` field counts each
URL once in the order shown.

| Evidence | URLs | Meaning |
| --- | ---: | --- |
| receipt or sample-list | 22 | All 14 page-range cases and eight controls from the [prototype](https://github.com/mewhhaha/goose-surf/blob/187ddb197359d95a48687b858f81f2079cc92d33/test/print-wpt.mjs). Without an archive these have no reported status. |
| required-list | 15 | Remaining URLs listed in the [required PDF check](../test/print-checks.mjs). Of the 17 required URLs, root-margin-001 and position-fixed-overflow are also sampled. |
| historical-list | 227 | Remaining [CSS Page](print-page-checks.tsv) and [Break](fragmentation-print.tsv) records. Their lists have 250 URLs altogether. |
| no-record | 192 | No evidence in these print sources. Other screen runs and URL selections cannot establish a print result. |

Each reviewed snapshot leaves 434 URLs unrun **in that sample**. The 192
without print records include four fuzzy cases, one testdriver case and
one mixed-reference case. The other 186 still need review. List membership
and old basename or page-hash summaries alone cannot establish a result
bound to a full URL, host, run attempt and source tree. These sources
cannot prove a URL has never run elsewhere.

## Snapshot contract

Version 1 records the manifest pin and digest, exact URLs, references,
metadata and membership flags. A supplied ZIP must match a reviewed
artifact digest. The tool checks the recorded run, attempt, host, common
tree, paper settings and host coverage. It verifies the original PDF and
each ordered 96 dpi RGB raster against their recorded hashes. It checks
that the recorded pairs cover the selected test and reference pages in
physical order, including an unmatched page when counts differ. A row's
`receipts` holds the original status, physical page counts in test/reference
order and selected page pairs for each host. This is a receipt audit.
It does not rescore screenshots or transfer results to the current tree.

All three snapshots cover the same URLs. Keep them separate. The
[baseline](https://github.com/mewhhaha/goose-surf/actions/runs/50855992946)
preceded the fixed-fill correction. The [intermediate run](https://github.com/mewhhaha/goose-surf/actions/runs/50857734057)
completed its print sample but failed a separate Chromium control.
The [final sample](https://github.com/mewhhaha/goose-surf/actions/runs/50858992006)
at `9303b6aa` has 16 ordinary passes per Surf host and 15 on Chromium.
The six infrastructure controls include two deliberate failures. Preserve
their raw statuses. There are no full-manifest pass rates here.

For portable review retain one JSON report per run and its SHA-256 with
the run receipt before the artifact expires. To reverify pixels retain the
original ZIP privately. Without either, regenerate just the inventory and
leave statuses absent. The following digests cover the exact CLI output,
including the trailing newline.

| Input | Output SHA-256 |
| --- | --- |
| Manifest only | `22090643b6f8d0592df5af7d5c4de17aa0d14d6292bb7ac9f89c42e83d765d49` |
| Run 50855992946 | `718d7f9f9760f4db10ab53155943272cb1d171a700f0f7726f8c4da522105264` |
| Run 50857734057 | `c9f218dc3ae49c6ef245d63f6c4aa91c1c95d6c1c34f5abcf95c7fa970afab9a` |
| Run 50858992006 | `7528b33c18b390d9257a36475dbfdc45493d5ec4d0ec47dbd52a650f2dff9901` |


## Later historical samples

For the same pinned 456-URL inventory, five reviewed first-attempt
archives cover 47 distinct URLs: 41 ordinary cases and six
infrastructure controls. The other 409 have no receipt in these
archives. This is a union of historical inputs, not a pass rate or a
run on current main. Keep each run's original status.

| Run | URLs | Surf Node / native ordinary passes (each) | Chromium ordinary passes |
| --- | ---: | ---: | ---: |
| [50858992006](https://github.com/mewhhaha/goose-surf/actions/runs/50858992006) | 22 | 16/16 | 15/16 |
| [50880679877](https://github.com/mewhhaha/goose-surf/actions/runs/50880679877) | 7 | 7/7 | 7/7 |
| [50929637706](https://github.com/mewhhaha/goose-surf/actions/runs/50929637706) | 6 | 6/6 | 6/6 |
| [50938866272](https://github.com/mewhhaha/goose-surf/actions/runs/50938866272) | 6 | 4/6 | 6/6 |
| [50958103590](https://github.com/mewhhaha/goose-surf/actions/runs/50958103590) | 6 | 5/6 | 6/6 |

The 22-URL run's six infrastructure controls produced four passes and
two deliberate failures per engine; they are outside the ordinary
denominators.

Keep the later acceptance checks separate from the historical failures:

- **#236:** blocks 12 and 13 failed on both Surf hosts in
  50938866272. They passed the
  [required print checks on the merged #237 tree](https://github.com/mewhhaha/goose-surf/actions/runs/50940652820/job/157256887084).
- **#239:** `float-page-break-inside-avoid-2-print.html` failed on both
  Surf hosts in 50958103590. It passed the
  [required print checks on the merged #240 tree](https://github.com/mewhhaha/goose-surf/actions/runs/50960255367/job/157321771671).

These later checks do not add reviewed URLs or replace the original
receipts. The version 1 tool still audits one snapshot at a time; it
does not ingest this table.
