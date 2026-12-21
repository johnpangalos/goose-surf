# Browser API and tooling acceptance checks

The counts below are file passes on **native / Node / Chromium 159** in
[the 6b154a0 recheck](issue-wpt-6b154a0.tsv). Denominators include
unrun files for inventory purposes. Native
omitted HTTPS fixtures in that run. Matching file labels alone do not
establish matching assertions.

| Issue | Historical passes | Acceptance work and first independent check |
| --- | --- | --- |
| #75 | 10 / 12 / 10 of 16 | Compare a retained navigation entry across load, observers, clocks, resource overflow, recovery and dropped counts in both globals. Keep long timers separate from manual unload and isolated-only checks. |
| #97 | CDP | Check two clients setting breakpoints on the same script, source identity, pause ownership and cleanup. Retain target startup, async stacks, stepping, scope edits, blackboxing and promise tests. Run tab activation only in full Chrome. |
| #98 | CDP | Compare DOM identity, live mutation notifications and selection cleanup on navigation, then ranges, edits, cascade, transforms and overlays. |
| #72 | 9 / 10 / 11 of 14 | Inventory page and worker descriptors, callability, permission elements, geolocation, payment, WebAuthn and WebNN without opening a prompt or requesting a device. WebAuthn IDL is a Node miss and Chromium pass. |
| #73 | 15 / 17 / 14 of 19 | Exercise a local timed cue and worker import, supported and unsupported media types. Track Web Audio IDL and codec availability independently of listings and actual playback. |
| #74 | 0 / 0 / 0 of 2 | Compare GL 1 and 2 context availability, transfer, readback and cleanup, separating missing modules from validation, overload and exposure differences. Keep triangle and textured scenes. |
| #77 | 17 / 17 / 17 of 31 | Compare page and worker module identity, metadata, import ordering, error settlement and helper exposure. Check actual worker variants for the twelve timeouts and compare subtests in the two failing MIME files. |
| #82 | 42 / 42 / 20 of 45 | Exercise bounded growth and failure recovery, constructor conversions, JS API and transfer. Distinguish tentative features, memory64 and nested workers from ordinary validation. |
| #83 | 2 / 13 / 7 of 17 | Check public size and receiver rules, page and worker reporting, context disposal and supported operations. Native alone missed the historical worker file. Keep optional algorithms separate. |
| #11 | 11 / 11 / 8 of 16 | Read-only. Both move-node files and indexed access now pass on both Goose hosts. Three child pages have no standalone harness. The ancestor file still fails in all three. Storage-access prerequisites remain for the srcdoc lifecycle fixture. |
| #12 | 10 / 23 / 22 of 27 | Read-only. The sibling frame case times out on native and fails on Node while Chromium passes. Twelve other native misses pass on both Node and Chromium. Two timeouts and the PDF failure are shared. One native HTTPS omission. Keep routing, policy support and independent review distinct. |

## Evidence at the branch point

[Actions run 50610882069](https://github.com/mewhhaha/goose-surf/actions/runs/50610882069)
at `739410b` used WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817`
and Chromium headless shell 159.0.8154.6. Both high-resolution time IDL
files passed 30 assertions each and navigation timing passed 162 in each
engine. The only failure on each was the same IDL dependency check for
the original definition of AudioWorkletGlobalScope. The manual unload and
isolated timing attack cases were excluded. No clock precision change is
indicated. Both Goose hosts passed the resource timing regression, five
inspector tests, six debugger tests and target startup. The shell passed
the two inspector comparisons, all six debugger tests and startup.
That does not cover full Chrome tab behavior.

For #11 and #12, the separate [frame/domain comparison](frame-domain-checks.tsv)
contains 2/2 Node passes for #11 and 19/24 for #12 at `fb8ed92`. In
that latter subset, two failures are shared and three differ from
Chromium, including the sibling fixture. Three of those 24 files overlap
the historical #12 list. The [existing frame notes](../ROADMAP.md#nested-frames-and-document-domains)
describe the prior gains. These counts are read-only triage of existing
reports. They do not establish policy or isolation correctness.

### Historical iframe timeouts (#12)

These are the six [alpha 1 timeouts](releases/v0.1.0-alpha.1/wpt-remaining.tsv)
under `/html/semantics/embedded-content/the-iframe-element/`. The columns
come from the [saved 6b154a0 ledger](issue-wpt-6b154a0.tsv). No case in
this table was rerun for this accounting check.

| Original file | Node | Native | Chromium 159 |
| --- | --- | --- | --- |
| `iframe_sandbox_allow_top_navigation-2.html` | PASS | PASS | PASS |
| `iframe_sandbox_allow_top_navigation_by_user_activation_with_user_gesture.html` | TIMEOUT | TIMEOUT | TIMEOUT |
| `iframe_sandbox_allow_top_navigation_by_user_activation_without_user_gesture.html` | PASS | PASS | TIMEOUT |
| `iframe_sandbox_navigate_ancestor-1.html` | PASS | PASS | PASS |
| `iframe_sandbox_navigate_descendants.html` | PASS | PASS | PASS |
| `sandbox_002.htm` | TIMEOUT | TIMEOUT | TIMEOUT |

The [alpha 2 Node report](releases/v0.1.0-alpha.2/wpt-remaining.tsv)
also lists just the two shared timeouts among these six. The original ten
setup errors were a different group. Neither surviving timeout has enough
saved evidence to identify the last completed check or assign a cause.
The shared result alone cannot establish a missing dependency, support
for a policy or a browser defect. Independent review is still pending.

For saved runner JSON, [compare-wpt.py](../tools/compare-wpt.py) with
`--subtests --reference reference.json --out report` writes
`report/progress.tsv` alongside the named differences. An error or timeout
on either run produces two rows. Read the file outcome separately from
reported passes, failures, timed-out, unrun and other subtests. A missing
pass count displays as `unknown`. Zero reported checks cannot establish
that setup failed.

Every input must cover exactly the paths in the baseline. Missing or
extra paths in the candidate, reference or optional peer cause the tool
to exit with status 2 before writing any reports. The
[offline regression](../test/wpt-frame-progress.py) checks missing and
extra paths for all three comparisons, along with identical pending
checks at different pass counts. Run `python3 test/wpt-frame-progress.py -v`.

### Refused frame lifecycle (#12)

With the same built Playwright checkout and environment as the frame
evaluation checks, run `node test/playwright-refusal.mjs`. The observer
uses only Playwright's existing local denied-frame case. The test checks
one parent console refusal, removal of the node and child frame before
navigation, and one successful load of the local title page. The workflow
archives `out/pr-wpt/refusal-{node,native,chromium}.json` and the matching
summaries with the other Playwright results. A skip or retry fails this check.

The original 27-path ledger contains file statuses only. Its runner JSON
was unavailable for subtest comparison. The native runner used loopback
routing and omitted HTTPS. User activation and PDF viewer prerequisites
remain unverified. The lifecycle check does not establish policy coverage
or independent isolation review.

## Hosted results

[Actions 50613677925](https://github.com/mewhhaha/goose-surf/actions/runs/50613677925)
passed on `0182b8054fca392b2879151bf0ed7fe49b2d4188`.
It ran the four initial local fixtures on both Goose hosts and Chromium,
then compared 81 standard and four loopback WPT URLs on the pinned runners.
[Actions 50615017238](https://github.com/mewhhaha/goose-surf/actions/runs/50615017238)
at `45d7186966a936e34de1c7d0d08211e29c97beae` adds module attributes,
media queries, buffer transfers, discovery changes and optional builds.
This run passed all seven new fixture comparisons on Node, native and
Chromium. The lean build reported unavailable video. With optional
modules enabled, the two Goose hosts passed both WebGL scenes, partial
uploads, context pressure and cleanup. Native Goose and Chromium passed
the local playback fixture with source fallback, worker-provided cue URL,
cue transitions, seek, pixels, end, replacement and truncated WebM.
They exchanged VP8, VP9, AV1, AVC and Annex B packets in both directions.
This is a local worker equivalent to the media page checks. No sign-in,
public browsing or listing counts were involved.

[Actions 50616350545](https://github.com/mewhhaha/goose-surf/actions/runs/50616350545)
at `d15227fd323419c5e8b7fdc47ba12d577fd6c437` adds buffered timing,
module BOM, graphics validation, flush and finish, and the runtime
and optional WPT selections. The shared workflow was restored to
`739410b` after dispatch. The commands below reproduce the focused checks.

For the canonical workflow, retain `node test/performance-timeline.mjs`
and the existing startup commands. Add these seven checks to the Node,
native and pinned Chromium invocations of `test/playwright-features.mjs`.
Run the module checks separately on builds with those dependencies.

```text
liveNavigationTiming debuggerSessionBreakpoints inspectorDetachedSubtree browserCapabilities moduleAttributeOrder mediaCapabilityReporting webglBufferTransfer
```

The following file counts are from the first run. A successful diagnostic
means reports were complete, including failed assertions. Skipped native
HTTPS URLs are omitted from run denominators.

| Selection | Native passes/run | Node passes/run | Chromium passes/run | Diagnostic detail |
| --- | --- | --- | --- | --- |
| #72 | 9/9 | 10/14 | 11/14 | Both hosts agree on every sampled descriptor. The worker navigator check passes 12 assertions each. Chromium exposes Payment Request and WebAuthn in the window. Both browsers lack WebNN in this configuration. |
| #73 | 14/16 | 16/19 | 14/19 | No video decoder in this build. The loading step of activeCues times out. Chromium errors in both cue-list fixtures. Web Audio is absent. WebCodecs IDL passes 315 assertions per global on Node and Chromium. |
| #74 | 0/2 | 0/2 | 0/2 | In each global both Goose hosts pass 2,096 assertions and share three failures with Chromium. Chromium passes 2,095. This leaves zero Goose-only IDL failures. |
| #77 | 42/44 | 42/44 | 42/44 | All 26 [worker URLs](worker-script-checks.tsv) pass the same 56 assertions in each browser. Both text-module MIME files have ten common failures and four more on Goose involving line breaks in the MIME value. HTTP header validation stays intact. |
| #83 | 2/3 | 6/6 | 6/6 | Both globals pass all 39 random-value assertions. Node and Chromium pass 82 IDL assertions per global and 13 context-disposal checks. The historical worker expects a non-secure context. Native uses trusted loopback, so its three failures do not justify hiding secure APIs there. |

The earlier WebAssembly checks in the shared workflow covered 34 URLs. Both Goose
hosts passed all 31 runnable constructor, JS API, storage and transfer
files outside the two core growth files. The pinned
[nested worker source](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/wasm/serialization/module/nested-worker-success.any.js)
only declares worker variants. The worker passes and the window times out
on all three browsers. Both Goose hosts pass 64/66 memory64 and 31/33
table64 assertions. Each last pair gives an array of permitted answers
to a [runner comparing one scalar](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/wasm/core/js/harness/async_index.js#L358).
Chromium shares the table failures and times out on the memory file.
Keep the four failures in reports and check ordinary bounded growth
and recovery independently.

## Final verification

[Actions 50616350545](https://github.com/mewhhaha/goose-surf/actions/runs/50616350545)
passed the additional regressions and ran 146 distinct WPT URLs plus 21
rechecks with modules enabled. Each host reported zero retries in all
four groups. All three browsers passed the same seven fixtures, the
frame history event sequence and the five existing inspector checks.
The first 85 URLs produced the same per-issue counts as before.

- **#75** Node passed 11/14 files, native 9/13 and Chromium 9/14.
  The three AudioWorklet IDL dependency failures remain shared.
  Both timer conversions passed and both dropped-entry files passed all
  five assertions each on every browser. The Node and Chromium isolated
  time-origin check passed. The native extra failure in
  [the worker case-sensitivity check](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/performance-timeline/case-sensitivity.any.js#L17-L29)
  compares an uppercase and lowercase host. Both are `127.0.0.1:8000`
  in this run. The canonical workflow uses `localhost` for that check.
  The local frame test verifies beforeunload, swap, pagehide and next
  load ordering. The manual unload case remains unmeasured.
- **#97 and #98** The native and Node startup checks and pinned shell
  startup comparison passed. Discovery, duplicate breakpoints and
  session-specific hits passed across all three. The inspector checks
  cover detached descendants, mutation order, style sources, live
  cascade, geometry and overlays. See [supported options](../CDP.md).
  The separate full Chrome tab diagnostic exited 1 before opening a
  browser because the runner could not start its sandbox. Both Goose
  hosts passed their tab checks. The [#97 startup comparison](../CDP.md#debugger-startup)
  now runs the tab check separately in the runner's sandboxed full Chrome.
- **#73 and #74** With modules, native media passed 15/16 files and
  Node 17/19. Chromium stayed at 14/19. Active cues passed 6/6 on both
  Goose hosts. Type reporting increased from 19 to 32 passing assertions
  on both hosts. Audio playback and Web Audio remain unsupported.
  Both WebGL IDL files retained the same counts with and without Mesa.
  The three shared failures are IDL member-name uniqueness checks for
  WebGL 1 overloads, WebGL 2 base and WebGL 2 overloads. Chromium alone
  missed the object label attribute. Partial transfer, invalid enum and
  object checks passed. The optional texture scene checks readback after
  flush and finish, rendering, screenshots and buffer resize. Fence
  objects and multisample edges remain outside the supported subset.
- **#82** Both hosts passed 42/44 runnable files and 457 assertions each.
  Chromium passed 20/44 files. The two core growth files are described
  above. Separate page and worker fixtures on all three engines
  verified ordinary and 64-bit address growth, failure at a declared
  maximum and recovery. Allocation limits were unchanged.
- **#83** Node passed all nine selected files and Chromium seven.
  The three optional IDL and reporting checks passed 28, 147 and 200
  assertions on Node. Chromium passed 28, 120 and 188. Native omitted
  those HTTPS cases. Existing digest, key derivation, encryption and
  signature regressions passed on both hosts. No cryptographic library
  or algorithm was added. These checks do not establish support for
  the other eight optional algorithm files.

## Module evaluation and worker checks for #77

The [local traces](../test/browser-contracts.mjs) use the same graph on
both Goose hosts and Chromium 159.0.8154.6. The [WPT manifest](../test/scorecard-manifest.json)
pins revision `ed5a113c628a2fe255aad1861b2b6e6c230b1817`.

| Acceptance check | Reusable evidence |
| --- | --- |
| Specifiers, attributes, types and resolution | `moduleAttributeOrder` covers attribute snapshots and BOM handling. `moduleGraphOrder` checks a throwing specifier, a later getter throwing after a non-string value, JSON and text at one URL, a missing type and relative `import.meta.resolve`. The pinned scripts include the JSON and text MIME matrices, repeated imports and all three import metadata files. |
| Evaluation order and rejection | The graph records the caller job, static dependency and entry, queued jobs and dynamic resolution. Modules that throw `0` or reject with `null` after top-level await each run once and reject twice with the original value. A service worker reads the specifier and options and rejects with `TypeError` between queued jobs before install. The worker WPTs cover `importScripts`, static imports, CSS rejection and the service worker restriction. |
| Graph identity and helper visibility | The page and dedicated worker must match the same trace, reuse each namespace for repeated imports and keep JSON and text namespaces distinct. `moduleAttributeOrder` checks that `%import`, `%import_source` and `%meta` are absent from public globals. |

The twelve timed-out window URLs have no declared window variant.
The [26 worker variants](worker-script-checks.tsv) overlap one of the
19 original runnable URLs. Run the 40 named-host cases and the four
service worker cases on trustworthy loopback separately. The gate checks
1,430 and 14 assertions respectively per browser. Each text MIME file
retains ten shared failures with header values outside the byte range
and four additional Goose failures with embedded line breaks. The HTTP
parser and loading policy are unchanged.

With the environment below, run both focused checks and both selections.

```bash
export KITESURF_TEST_DEPS="$PWD/examples"
KS_HOST= node test/playwright-features.mjs moduleAttributeOrder moduleGraphOrder
KS_HOST=out/ks-serve node test/playwright-features.mjs moduleAttributeOrder moduleGraphOrder
KS_HOST= node test/playwright-features.mjs --chromium moduleAttributeOrder moduleGraphOrder
python3 tools/browser-issues.py scripts out/scripts --run
python3 tools/browser-issues.py loopback out/loopback --run
```

## WebAssembly JS API checks for #82

The [browser workflow](../.github/workflows/browser-regressions.yml) selects
all 45 original URLs at WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817`.
The shared API step runs the [small module fixture](../test/wasm-contracts.mjs)
and four existing regressions on both Goose hosts and Chromium 159.0.8154.6.

| Acceptance check | Evidence |
| --- | --- |
| Growth and recovery | The page and worker instantiate small 32-bit and 64-bit modules. Each memory and table starts at one and has maximum two. A request exceeding that declared maximum returns −1 from Wasm and throws `RangeError` from JS. A subsequent grow by one succeeds, keeps existing data and initializes the new page and entry. `browserCapabilities` also checks JS growth on both address types. |
| Conversion order, results and types | `wasmJsApi` checks each option getter once, in order, and verifies the original custom-section byte even when a getter edits the source. Instantiation from a compiled module skips the compile options. The constructor and multi-value WPTs run in both globals. The tentative files check exception arguments, function, global, memory, table and tag types, and GC exports. |
| Settlement, cloning and storage | The JSPI files exercise fulfillment and rejection. The local worker instantiates both cloned modules. The nested worker case checks another hop. IndexedDB and notification data must reject module storage with `DataCloneError` and stop reading later properties. `wasmModules`, `wasmValidation`, `wasmCalls` and `wasmExceptions` retain validation, decoding, call and exception coverage. |

If a compile-option getter throws, the constructor rethrows the same
error and the asynchronous operations reject with it. Validation returns
false. A non-buffer source still throws `TypeError`.

The gate counts 19 standard files (237 assertions) separately from 23
tentative files (125 assertions). Chromium lacks several proposed reflection
interfaces. The two historical core growth URLs and the undeclared window
variant of the nested worker test remain visible in the report as described
above. The small fixture checks supported sizes independently. Allocation
limits, sandbox policy and the direct validation path without options are
unchanged.

With the environment below, run the focused checks locally.

```bash
checks=(wasmJsApi wasmModules wasmValidation wasmCalls wasmExceptions)
KS_HOST= node test/playwright-features.mjs "${checks[@]}"
KS_HOST=out/ks-serve node test/playwright-features.mjs "${checks[@]}"
KS_HOST= node test/playwright-features.mjs --chromium "${checks[@]}"
```

## Reproduction

Run in a Linux checkout with the [browser dependencies](native.md#checking-the-build)
and the [pinned runner and WPT checkout](../test/scorecard-manifest.json).
Set `CHROMIUM` to the Playwright headless shell, `WPT_SRC` to the WPT
checkout and `KITESURF_SRC` to the runner checkout. For a build with
no video or graphics module, use `KS_VIDEO=0 KS_WEBGL2=0 bash build.sh --browser`.

```bash
export KITESURF_TEST_DEPS="$PWD/examples"
node test/performance-timeline.mjs
checks=(liveNavigationTiming frameHistoryEvents browserCapabilities
        debuggerSessionBreakpoints inspectorDetachedSubtree moduleAttributeOrder
        mediaCapabilityReporting webglBufferTransfer)
KS_HOST= node test/playwright-features.mjs "${checks[@]}"
KS_HOST=out/ks-serve node test/playwright-features.mjs "${checks[@]}"
KS_HOST= node test/playwright-features.mjs --chromium "${checks[@]}"
node test/target-start.mjs --node
KS_HOST=out/ks-serve node test/target-start.mjs
node test/target-start.mjs --chromium
for group in named loopback runtime; do
  python3 tools/browser-issues.py "$group" "out/browser-checks/$group" --run
done
```

`--run` requires a fresh results directory. The tool checks the browser
version, pinned manifests, run coverage and retry counts. It compares
failures by assertion name and status. It prints at most four examples
per group and retains the complete JSON. Use `--compare` to recheck
saved reports. With no flag it writes just the selected URLs.

For the optional paths, install the [media](native.md#local-video) and
[graphics](native.md#software-webgl) dependencies. Use a build with
OpenH264, libvpx, libaom and Mesa for these commands.

```bash
KS_VIDEO=1 KS_WEBGL2=1 bash build.sh --browser
for KS_HOST in '' out/ks-serve; do
  KS_HOST="$KS_HOST" node test/playwright-features.mjs webgl webgl2 \
    webglBufferTransfer webglPressure webglLifetime mediaCapabilityReporting
done
KS_HOST=out/ks-serve node test/video-playback.mjs --webm
KS_HOST=out/ks-serve node test/video-codecs.mjs
python3 tools/browser-issues.py modules out/browser-checks/modules --run
```
