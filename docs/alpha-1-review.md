# Loading scope review for v0.1.0-alpha.1

**Keep the alpha limited to trusted local fixtures.** On 2026-12-14,
OpenAI Codex (GPT-6 Sol with Daybreak) reviewed the recorded release
evidence for [issue #95](https://github.com/mewhhaha/goose-surf/issues/95).
This second opinion covers the evidence only. Independent assessment of
the isolation boundary remains open. No change to the [loading policy](loading-policy.md)
has been approved.

## Packages reviewed

The [release](https://github.com/mewhhaha/goose-surf/releases/tag/v0.1.0-alpha.1)
points to commit `645015268b73e5d59b66cf136692da3f5145b7fc`.
Both packages contain engine `803a908b232f339ab3584ef7609411fdf6ea630e`.
The [release metrics](releases/v0.1.0-alpha.1/metrics.json) record the
runtime manifests and dependency versions.

| Package | Tested platform and libraries | Origin checks | Limits and recovery |
| --- | --- | --- | --- |
| Linux x64 | CachyOS, libsoup 3.8.1, ICU 78, OpenSSL 4 | Passed | Passed |
| Ubuntu x64 | Ubuntu 24.04, libsoup 3.4.4, ICU 74, OpenSSL 3 | Passed | Passed |

The table reports the original release runs. During this follow-up,
the archive SHA-256 digests matched GitHub's published values, all 42
entries in each package's `SHA256SUMS` verified, and the recomputed
runtime manifests matched the release metrics.

| Archive | SHA-256 |
| --- | --- |
| `goose-surf-0.1.0-alpha.1-linux-x64.tar.gz` | `dd2e3cfb538160787fc76f22733b3cd4dbfe9dc04099ff39d1480bf882aea661` |
| `goose-surf-0.1.0-alpha.1-ubuntu-24.04-x64.tar.gz` | `1aa4dfa0d254b4dfa1d2b7eebfecf90e1ca2fa8feef7436504c480a8fe4d8623` |

## What remains open

The [origin checks](https://github.com/mewhhaha/goose-surf/blob/v0.1.0-alpha.1/test/native-origins.mjs)
and [resource and recovery checks](https://github.com/mewhhaha/goose-surf/blob/v0.1.0-alpha.1/test/native-limits.mjs)
cover local fixtures. The release record contains package-level results.
It does not establish isolation for untrusted input. The later development
build in [PR #103](https://github.com/mewhhaha/goose-surf/pull/103)
is outside this review. Its earlier checks at `16c1eb2` do not establish
results for the candidate at `54ff0a9`.

Before expanding support, name an independent reviewer, specify the
proposed destinations and content, and provide the boundary design and
per-package test records for the exact build under consideration. Record
the decision and outstanding conditions in #95. Keep sensitive details
private. A policy change requires separate approval.
