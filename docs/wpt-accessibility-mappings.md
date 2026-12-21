# Offline WPT accessibility mapping inventory

**Node and native each have 0 of 301 URLs executed by this inventory.**
It reads local source text and Git metadata only. It cannot award a browser
pass, observe a desktop, or determine whether a platform assertion fails.

From the Surf root, use Python 3.11+, a local WPT checkout with the mapping
files present and the original full WPT manifest.

```sh
python3 -B tools/test-aam-wpt.py -v
python3 -B tools/aam_wpt.py --wpt "$WPT_SRC" --manifest "$WPT_MANIFEST" > aam.json
```

The JSON retains every URL with its Git blob ID, source SHA-256 and fixture
names. The WPT commit must match both the scorecard and shard baseline.
At pin `ed5a113c628a2fe255aad1861b2b6e6c230b1817`, the v9 manifest SHA-256
is `eafdc124a9e848c038ea79d281224b6189eb3ace8736a6077d58e754c482bfe4`.
The independent SHA-256 of the 301 source checksums is
`5ff405a4a321a391b42b72e6da3f5197b13f45371c8663317dfcbbbb476048a9`.
Each line contains the lowercase SHA-256, two spaces, the root-relative
URL and LF, in URL order.

## Count each URL once

The 301 Python files cover core-aam (182), html-aam (113), mathml-aam (4)
and aria (2). Each file counts once per named fixture, including test class
methods. Comments and parameter repetitions add no files. Counts overlap.

| Platform | Fixture | Files |
| --- | --- | ---: |
| Linux AT-SPI 2 | atspi | 300 |
| macOS AX API | axapi | 10 |
| Windows UI Automation | uia | 93 |
| Windows IAccessible2 | ia2 | 2 |

Both IA2 files also have UIA tests. The only file without AT-SPI is
`/mathml-aam/aamtests/attribute/mmultiscripts.py`, which uses AX API.
The pinned pytest recorder omits platform-inapplicable subtests. A harness
status of OK alone supplies no mapping evidence.

## Three candidate assertions

These pinned tests use an inline document and find the element with ID
`test` through the platform wrapper. The Linux candidates apply to either
Surf host once the prerequisites below exist.

| Exact WPT URL | Linux subtest | Expected AT-SPI value |
| --- | --- | --- |
| `/core-aam/aamtests/role/button.py` | `test_atspi[no-attributes]` | `Accessible.get_role(node) == atspi.Role.PUSH_BUTTON` (enum) |
| `/core-aam/aamtests/attribute/aria_label.py` | `test_atspi` | `Accessible.get_name(node) == "hello world"` (string) |
| `/core-aam/aamtests/attribute/aria_description.py` | `test_atspi` | `Accessible.get_description(node) == "hello world"` (string) |

The button selection covers one of four parameter sets. Its macOS check
requires a successful AXRole read yielding `AXButton` and AXSubrole `None`.
Windows UIA expects `CurrentControlType == uia.ControlType.Button`. The name
and description cases have only active Linux assertions.

## What blocks execution

At Surf `d9959cf5ee1e58f306baa8a039f6c876c181f968`, neither host declares a
platform accessibility provider for this document. The ordinary CDP handlers
in `host/page.mjs` and the document snapshot in `src/web/7-z-accessibility.js`
are unchanged from `ba69ac4` for these queries. They describe CDP role and
computed name/description fields. Those fields cannot establish an AT-SPI
enum or platform string. The libatspi entry in `docs/runtime-size.json`
belongs to the Chromium comparison.

Start with one isolated, owned Linux application exposing the label fixture
through AT-SPI 2. Require unambiguous process ownership, a web document with
an exact DocURL or URI matching the committed URL, and an accessible with
the expected ID. WPT's `core-aam/aamtests/support/fixtures_a11y_api.py` has
no Surf-specific PID mapping. Stop if ownership is uncertain.

A live result also needs a Surf product for wptrunner's `aamtest` pytest
executor, the pinned platform bindings and stock WebDriver Classic fixtures.
They use `WDSPEC_CONFIG_FILE`, session setup, timeouts and POST/GET
`/session/{id}/url` for the trusted HTTPS document served by
`/webdriver/tests/support/inline.py`. Preserve certificate validation,
window and frame cleanup, session deletion and teardown. The existing
[offline Classic checks](webdriver-classic-offline.md) have no live endpoint.
