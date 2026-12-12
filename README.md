# Kitesurf in Goose

An independent, local-first effort to port the functional shape of
[Cloudflare Kitesurf](https://github.com/cloudflare/kitesurf) to Goose. The
engine code in this repository is Goose. GooseW compiles the browser
engine through C to a native executable, and the first renderer to
WebAssembly, which Wtime AOT makes native. The experimental CDP host
and each page run separate instances of the Goose JavaScript VM. Node
is optional at runtime and remains useful for tests and the more complete
network adapter.

The [roadmap and acceptance record](ROADMAP.md) covers the pinned
Playwright and Puppeteer examples, rendering tests, and remaining release
gates. [Run both client suites](ROADMAP.md#first-upstream-browser-acceptance-test)
against the local native host.

## Run the experimental browser

For trusted local fixtures only. Do not bind the CDP host beyond loopback
or use it to browse the public web or untrusted pages. The network host and
process limits have not passed the isolation gates in the roadmap.

For the native host on Linux x86-64 with AVX2/BMI2, install Bash, curl,
tar, sha256sum, Clang (or set `CC=gcc`), Python 3, pkg-config, and the
development packages for libsoup 3 and json-c. Install the Fontconfig
and ICU development packages for system font fallback and locale support.
Install OpenSSL development files for AES-GCM and HMAC. The build
detects these optional libraries through pkg-config. Run from the repository root.

```sh
KS_NATIVE_HOST=1 bash build.sh
./out/ks-serve --port 8787
```

The native runtime consists of `out/ks-serve`, `out/ks-engine` and
`out/assets/` plus the system shared libraries. It listens on 127.0.0.1.
Use `--port 0` for an automatically chosen port, or override the default
engine and asset paths with `--engine` and `--assets`. The assets include
the trusted control script `host.js`.

For a smaller distribution, pack the engine prelude and fonts after the
build. This optional step needs Python 3 and `liblz4.so.1` on the build
machine. The Goose decoder runs without liblz4. Use a new output directory.

```sh
python3 tools/pack-assets.py out/assets out/packed
./out/ks-serve --assets out/packed --port 0
```

Ship only the selected assets directory with the two executables and
licenses. The packer keeps regular and bold Liberation Sans ready for
first paint. Add `--all-fonts` for the smallest directory at the cost of
decoding those two faces on first use. Both formats preserve all font data.
The default build optimizes the host for speed. Set `KS_COMPACT_HOST=1`
when building to optimize the host executable for size instead.

Plain `bash build.sh` builds the native host when its dependencies are
installed. Set `KS_NATIVE_HOST=0` to skip it. The original host runs with
`node host/ks-serve.mjs --port 8787`. Connect Playwright or Puppeteer to
the URL printed by the host.

```js
const browser = await chromium.connectOverCDP('ws://127.0.0.1:8787/devtools/browser');
```

`src/es_*.goose` is the JavaScript engine, `src/ks_*.goose` the DOM, CSS,
layout, fonts and painting, and `src/web/` the web APIs on top of them in
JavaScript. Same-origin frames can share a page process. On Linux the
engine requires Landlock and seccomp. If either fails to install, the
engine exits before accepting page commands. Use only trusted fixtures.
An independent review is still required before public browsing.

Both hosts pass three optional positive integer settings to the Linux
engine factory. `KS_PAGE_CPU_SECONDS` defaults to 600 CPU seconds and
`KS_PAGE_WALL_SECONDS` to 3600 elapsed seconds per child, including idle
time. `KS_PAGE_RSS_MIB` defaults to 1024 MiB. The factory checks resident
memory in Linux procfs roughly every 100 ms and stops a child over its
budget. Memory can exceed the threshold between checks. All three budgets
apply per factory child. They do not bound aggregate browser memory,
the host itself, or a standalone pipe invocation.

`src/ks_host.goose` drives the host VM and timers. The shared modules in
`host/` handle CDP, navigation, cookies, frames and workers. A C adapter
in `src/native/host.c` uses GLib, libsoup and json-c for sockets, HTTP,
file operations and the engine factory. It only connects to loopback
fixtures. To limit this host to specific fixtures, set
`KS_FIXTURE_ORIGINS=http://127.0.0.1:8080,http://localhost:9000`.
Use a comma-separated list of exact loopback HTTP or HTTPS origins.
The native transport checks redirect destinations and worker requests.
It matches WebSocket connections against the corresponding HTTP or
HTTPS origin. The Node adapter does not enforce this setting.

The native adapter delivers headers before reading the body and
pulls up to 64 KiB at a time. Fetch and XHR can consume chunks as they
arrive. The network module retains completed bodies for CDP inspection
and limits each response to 64 MiB. HTTP content decoding uses libsoup,
including Brotli on builds with that decoder. Character decoding is limited.
Both hosts use the page engine’s Goose codec for gzip, deflate and
deflate-raw in CompressionStream and DecompressionStream. Compression
buffers the input until close. Decompression reprocesses the accumulated
input on each write, which can be expensive for many small chunks.
The native host admits up to 128 simultaneous page engines by default.
Set `KS_MAX_ENGINES` to change this. `KS_MAX_PAGE_BYTES` defaults to
134217728 (128 MiB). It limits each reply line and the pending write
buffer per engine. An overflow closes that engine and frees its slot.
These settings do not cap total page memory. Both hosts restart the
60-second watchdog when the engine reports completion or a dialog is
answered. Queuing another command leaves the current deadline intact.

The native adapter uses GLib for Web Crypto SHA-1, SHA-256, SHA-384
and SHA-512 digests. With libcrypto it supports raw key import and
export, generation, AES-GCM encryption and decryption, and HMAC signing
and verification. With Fontconfig it can match fallback typefaces
under the system font roots. With ICU it handles common decimal, currency,
percent and date formats, collation, segmentation and plural selection.
The native locale adapter implements a subset of options and methods.
It supports localized lists and separate number, date and list parts.
Use the Node adapter for additional key formats, algorithms and Intl
services such as format ranges.

The page and host collectors run between top-level messages. They trace
cycles, recycle plain objects, arrays, functions and iterators, and compact
property, collection, array and lexical environment storage. They recycle
unreachable promises and release settled reactions after queueing jobs. Live map and
set iterators retain their entries. A bounded cache reuses short strings
and their UTF-16 data across page updates. Weak collections still retain their keys
while the collection is reachable. Live closures, suspended generators
and async functions keep their scopes. Large temporary strings from
operations such as repeat, padding, case conversion and JSON serialization
can release UTF-16 storage. Interned strings, native references, surviving
strings, string metadata, bytecode, DOM nodes and other arenas can still
grow, especially in a long-lived host. WebAssembly host references,
imported callbacks, memory buffers and exported wrappers stay live.
Unrelated JavaScript garbage can be collected once both VMs are idle.
A single long script
runs to completion before this collector can reclaim memory.

```sh
python3 test-js-engine.py            # the JavaScript engine against Node
python3 test-engine-offline.py       # native engine over pipes
python3 test-engine-gc.py            # cycle reclamation and live references on Linux
node test-engine-input.mjs          # native input over pipes, no network host
node test-engine-navigation.mjs     # bundled links, fragment history, and restored screenshots
node test-engine-resource.mjs       # offline XHR response and cancellation
node test/playwright-features.mjs    # needs playwright-core
KS_HOST=out/ks-serve node test/playwright-features.mjs
node test/native-limits.mjs
node test/native-origins.mjs
node test/retained.mjs
python3 test/process-budgets.py
node test/playwright-suite.mjs       # Playwright's own page tests
```

### Run and benchmark standalone JavaScript

`out/es` runs a script from standard input with the same JavaScript VM
as the browser. The standalone driver has no DOM.

```sh
printf '%s\n' 'console.log(6 * 7)' | out/es
python3 tools/bench-js.py out/es
python3 tools/bench-js.py /path/to/previous/es out/es --runs 7
```

The benchmark checks each result against Node and reports median process
CPU milliseconds including startup. It rotates the executable order.

The compiler stores bytecode in 32-bit words. In the page process, the
trusted prelude binds its original createElement, appendChild, append and
textContent setter functions to compiled Goose routines. They check the
receiver, arguments and DOM state before making a change. Calls requiring
coercion or observable hooks run the original JavaScript.

After 16 calls the VM checks short functions
for direct returns, arithmetic, numeric comparisons and ordinary field
operations it can run without a frame. A comparison can select between
two simple return values using a ternary or an early return. Only the
chosen branch is evaluated. It also recognizes counted loops
that accumulate numbers, array entries or fields using addition,
subtraction, multiplication or division. A term can include an invariant
number such as a rate or weight. These use native routines compiled into the binary
from `src/es_tier.goose`. If a value needs coercion, a getter, or a prototype
lookup, execution falls back to bytecode at the first unprocessed iteration
or before the function has any observable effect. No executable memory is
created at runtime.

### Benchmark a local page

On Linux, build the engine and install `playwright-core` under
`~/.cache/kitesurf-goose-deps` or set `KITESURF_TEST_DEPS` to its package
root. Run each command with `static` for parsed HTML and again with
`script` for the same page built through DOM calls.

```sh
node tools/bench-browser.mjs goose static
KS_HOST=out/ks-serve node tools/bench-browser.mjs goose script
KS_HOST=out/ks-serve node tools/bench-browser.mjs goose motion
KS_HOST=out/ks-serve node tools/bench-browser.mjs goose paint
KS_HOST=out/ks-serve node tools/bench-browser.mjs goose lifetime
CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs chromium static
KITESURF_WS=ws://127.0.0.1:8787/devtools/browser KITESURF_PID=1234 \
  node tools/bench-browser.mjs kitesurf static
```

The `lifetime` workload records process tree PSS in KiB in one tab
after every 100,000 padded values, then after every 20 navigations.
It runs once per browser and checks each result along the way.

For upstream Kitesurf, supply the running local endpoint and the host PID
of its `workerd` process. With `CHROMIUM`, `KITESURF_WS` and `KITESURF_PID`
exported, run `node tools/bench-browser.mjs compare static` or
`node tools/bench-browser.mjs compare script` to rotate browser order each
round. Export `BASE_ENGINE` and `BASE_ASSETS` to include an earlier build's
executable and matching asset directory. During a comparison,
`KS_HOST=out/ks-serve` selects the native host for the current build
and `BASE_HOST=/path/to/previous/ks-serve` selects the native host for
the baseline. Each defaults to the Node host when omitted.

The `motion` workload runs 48 simultaneous transform and opacity animations.
It reads geometry on every callback and checks that the document timeline
matches the callback timestamp. It reports the median and 90th percentile
of 60 callback intervals in milliseconds, plus process tree PSS in KiB.
The `paint` workload measures the cost of seeking and capturing 48 moving
boxes in a 1280 × 800 PNG. It checks decoded pixels at two positions and
reports median and 90th percentile capture times for 12 frames after two
warmups. The timer starts before setting the animation times and stops
when the PNG reaches the client. The report also gives separate medians
for the seek and screenshot calls. Both workloads run headlessly. Neither measures display refresh.
For recording, see [CDP screencasts](CDP.md#screencast-behavior).

Each row benchmark uses a fresh page in a warm browser,
loads 500 rows, changes the first row's height 20 times while reading
layout, and takes a 1280 × 800 PNG. It checks geometry, content and sample
pixels. Timings in milliseconds exclude browser startup and page creation.
Set `RUNS` to change the five measured iterations. Memory figures are
proportional set size in KiB across the browser process tree. The peak is
sampled after each capture and every 10 ms in a separate untimed iteration.

## Run the first renderer

The bounded, offline renderer that came before it:

On Linux x86-64 with AVX2/BMI2, Bash, curl, tar and sha256sum:

```sh
bash build.sh
./out/kitesurf < fixtures/hello.html > out/hello.svg
./out/kitesurf < fixtures/styles.html > out/styles.svg
./out/kitesurf --png < fixtures/hello.html > out/hello.png
./out/kitesurf --ppm < fixtures/hello.html > out/hello.ppm
python3 test-browser.py
python3 test-background.py
python3 test-session.py
python3 test-png.py
```

Try the aligned-text and bundled-image demos after building:

```sh
./out/kitesurf --png < fixtures/text-alignment.html > out/text-alignment.png
python3 tools/bundled-image-demo.py | ./out/kitesurf --browse-png > out/bundled-images.png
```

The renderer parses a bounded subset of local HTML and lays it out once.
Both output modes consume the same positioned text runs. SVG delegates
glyph drawing to its viewer. The PNG and PPM modes draw directly into an 800 × 600
RGB framebuffer, clamping drawing to the viewport. It uses bundled bitmap
glyphs for printable ASCII and the right arrow, plus a fallback glyph.
PNG uses stored (uncompressed) DEFLATE blocks and is roughly 1.44 MB at
this viewport. No font library or image converter is required at runtime.
It supports nested elements, comments, raw script/style text handling,
basic block and inline layout, headings, bold, a small entity set,
and local author CSS from `<style>` and inline styles. The stylesheet
subset supports tag, universal, class and ID selectors, same-element
compounds, descendant, direct-child, adjacent-sibling and general-sibling
combinators (up to eight compounds per selector), attribute selectors with
presence and value operators, and comma-separated
lists. Color, font size and font weight inherit; supported normal-flow
blocks also inherit left/start, center, and right/end text alignment.
Display supports none, inline and block. The cascade compares
importance, specificity and source order per property. Nonempty block boxes
can paint a non-inherited `background-color` in SVG, PPM and PNG, before
their contents. Blocks support integer pixel padding, width, height, and
horizontal margins, including auto-centering explicit widths. Margin
shorthand accepts only zero or auto vertically; vertical spacing and
collapse, inline box spacing, and background shorthand are not implemented.
Blocks also accept a uniform solid border with integer pixel width,
including transparent and current-color borders. Box geometry is
approximate. Stylesheets and DOM queries recognize `:first-child`,
`:last-child`, and `:only-child`. Other pseudo-classes, at-rules, and external
stylesheets aren't supported.
Inline whitespace collapses across elements, explicit line breaks are preserved,
and wrapping keeps words together across styled fragments. Inherited
`white-space: nowrap` suppresses soft wrapping in the bounded inline layout;
`white-space: normal` restores it. Run `./out/kitesurf --png < fixtures/white-space-demo.html > wrapping.png` to compare them. Text widths are
approximate; the renderer does not shape text or split long unbroken words.
This direct rendering mode does not preserve input SVG, execute scripts, or
emit live links in images.

`visibility: hidden` keeps boxes in layout without painting them or focusing
their inputs. Descendants can opt back in with `visible`; `inherit`, `unset`,
and `initial` follow the cascade. Hidden boxes still have DOM geometry.
Tab and Shift+Tab traverse visible, enabled fixture text fields and buttons
in document order; the `--visibility` Playwright smoke covers both directions
and pointer focus. Custom tabindex and richer focus behavior are unsupported.

### Try a local browsing session

`./out/kitesurf --browse < session.ks > out/final.ppm` renders the final
page in a headless session. Use `--browse-png` for PNG instead of PPM.
Start the input with `KITESURF/1\n` (where
`\n` means a newline), then list pages as `page /index.html BYTE_COUNT`
followed by a newline, exactly that many HTML bytes, and another newline.
A line containing `run` starts the command list. Commands are newline
terminated: `open /index.html`, `follow LINK_ID`, `back`, and `forward`.
`follow` selects an anchor by exact ID and resolves its href relative to
the current page. It is not a mouse click or a visibility test.

Only explicitly bundled pages can load. No disk or network lookup takes
place; schemes, escaped paths, and root escapes are refused. Sessions
are capped at 2 MiB, 32 pages, 256 KiB per page, and 128 commands.
`python3 test-navigation.py` runs example sessions and compares the resulting
screenshots byte-for-byte against direct rendering.

### Limits of the first renderer

These limits apply to the offline fixture. The [native browser](#run-the-experimental-browser)
has a separate [CDP command inventory](CDP.md).

- Spec-compatible HTML tree construction, external stylesheet loading,
  full CSS selectors and layout (tables, flex and grid), text shaping,
  general image formats beyond bundled PPM, nested and horizontal scrolling, and general-purpose raster painting.
- HTTP navigation, origins and policy, cookies, external fetch/networking,
  and a browser-grade isolation model.
- General JavaScript, a complete DOM/event model, and an interactive UI.
  A bounded offline API already runs the pinned todo fixture through real
  Playwright over private pipes, including PNG and PDF capture. It does not
  provide WebSocket CDP, general Playwright locators, or an unchanged pass
  of the upstream browser suite.

This is not a drop-in Kitesurf replacement and is not for untrusted pages.
Use local trusted fixtures only. See [the roadmap](ROADMAP.md) for what
remains before this can replace Kitesurf.

### Control a live local process

`./out/kitesurf --session` accepts a bundle and then responds to commands
without waiting for stdin to close. Use binary pipes and flush client writes.
Start with `bundle BYTE_COUNT\n`, then send exactly that many bytes of the
same `KITESURF/1` bundle through its `run\n` marker, with no trailing commands
inside the bundle. After `ready\n`, send one LF-terminated command at a time:

- `open /path`, `follow LINK_ID`, `back`, `forward`: returns `ok\n`.
- `title`: returns `title BYTE_COUNT\n` then that many title bytes. It
  reads the first eligible title, collapses ASCII whitespace and decodes the
  supported entities; a missing title returns zero bytes.
- `text SELECTOR`: returns `text BYTE_COUNT\n` plus normalized text of the
  first element matching a simple compound selector (tag, `*`, class and
  ID). Returns `missing\n` when no supported match is found. Excludes
  inert, `hidden` and `display:none` subtrees; treats supported block breaks and
  `<br>` as whitespace. This is the renderer's text model, not JavaScript
  `innerText`: it does not depend on viewport clipping or return form values.
- `value SELECTOR`: returns `value BYTE_COUNT\n` plus the current text-input
  value. `fill SELECTOR VALUE` replaces that value and returns `ok\n`. The
  separator after the selector is required, even for an empty replacement.
  The selector for `fill` has no spaces. Replacement bytes are literal text,
  not HTML. Edits are capped at 32 fields and 192 bytes each, and reset when
  you navigate to another history entry. Hidden controls are not found;
  controls other than plain text inputs are unsupported. Disabled/readonly
  inputs can be read but not filled. Nonfatal rejection replies are
  `missing\n`, `unsupported\n`, `readonly\n`, `invalid\n` or `limit\n`.
  Plain text inputs paint a fixed-size box and up to 20 glyph cells of the
  current value. The value can be longer than its visible prefix. There is
  no caret, scrolling, input event, or validation yet.
- `click SELECTOR`: selector-based activation of a visible submit `button`
  inside a trusted fixture form with an explicit POST method, a canonical
  root-relative action, and exactly one visible, editable, named text input.
  Returns `post PATH_BYTES NAME_BYTES VALUE_BYTES\n` followed by the path,
  field name, and current field value, concatenated with no separators.
  Each click emits one intent. It does not navigate, clear or mutate the form,
  encode an HTTP body, or send a request. Unmatched, disabled, or unsupported
  controls return a nonfatal status. External URLs, path normalization, form
  associations, overrides, and extra controls are outside this subset.
- `settext SELECTOR VALUE`: replace the text of one visible leaf `p`, `span`,
  `div`, `li`, or heading, including an empty leaf. The trailing separator is
  required to clear text. Accepts literal UTF-8 (no markup parsing), up to 192
  bytes per edit and 32 edited nodes. Edits affect queries and paint and
  reset after navigating to a different history entry. Hidden and non-leaf
  elements are not editable. This is a trusted host command, not scripting.
- `snapshot`: returns `png BYTE_COUNT\n` then exactly one PNG.
- `quit`: returns `bye\n` and exits successfully.

Payloads have no trailing delimiter. The process flushes after each response;
read the complete response before the next command. Invalid requests terminate
the process with an error on stderr. Limits: 2 MiB per bundle, 256 bytes
per command line, 128 commands including quit and 16 screenshots.
`python3 test-session.py` drives the native binary over open pipes.
This is a trusted local control protocol, not CDP; it exposes no HTTP,
filesystem access, scripts, or arbitrary DOM mutation.


## Trusted inline script experiment

`./out/kitesurf --script-session` opts into a tiny JavaScript-syntax subset
for trusted local bundles only. The default `--session` still ignores scripts.
An inline classic script can assign a string literal (or a concatenation of
literals) to `document.getElementById("id").textContent` on a supported leaf.
It can register a zero-argument arrow function for `"click"` on an explicit
`<button type="button">`. On load or in a handler, code may read or set a
plain text input's `.value`, read an element's `.children.length`, and append
an actual list item to an existing `ul` or `ol`:
`list.append(Object.assign(document.createElement("li"), {textContent: value}));`
Here `list` must be a direct `document.getElementById(...)` expression, and
`value` is a literal string, input read, or child count, optionally followed
by literal suffixes. Appended text is literal and is not parsed as HTML.
The test client opens/clicks/reads; it cannot set text directly in this mode.

An eligible submit button dispatches the enclosing form's
`addEventListener("submit", (event) => { ... })` handlers in registration
order. `event.preventDefault();` suppresses the built-in POST proposal, even
if the form has no explicit action. Otherwise the proposal uses values
after the synchronous handlers run, subject to the existing fixture form
and route checks. No request is sent. Hidden/disabled submitters and
forms that need constraint validation or unsupported controls do not
dispatch through this subset. Implicit Enter submission is not implemented.

Limits are eight inline scripts, 8 KiB of source, 32 operations, 32 added
list items and 192 UTF-8 bytes per value. The fixture runner compiles all
eligible blocks before applying load operations. Unsupported syntax fails the
session; external scripts, non-JavaScript script types, and inert templates
are ignored. This is not a general JavaScript engine: no variable declarations,
loops, arbitrary calls, fetch, promises, or bubbling. No network or filesystem
authority is introduced. Run `python3 test-script.py` and
`python3 test-script-dom.py` for script-owned text and list changes, subsequent
input clearing, exact PNGs, negative controls and limits.
`python3 test-submit.py` covers submit ordering, cancellation, and the
uncanceled proposal.

## Offline todo fixture

`./out/kitesurf --todo-fixture` is a test-only companion mode for one synthetic
origin with no network. It starts with `fixture-ready\n` and two todo strings.
Send `get /api/todos\n` for `json 200 BYTE_COUNT\n` plus a UTF-8 JSON string
array, or pipe the exact `post` frame from a browser session. Only the exact
`/api/todos` route and `task` field are accepted. A valid POST appends one
nonempty UTF-8 task and returns `json 201 BYTE_COUNT\n` with the updated array.
A denied request does not mutate state. Limits are 16 tasks total, 192 value
bytes, and 32 commands including quit. The broker does not load content, send HTTP, or mutate the renderer. The
test host reads the real reply, uses `settext` to paint the third item and new
count, and clears the input. `python3 test-fixture.py` verifies both native
entry points, rejection behavior, and exact before/after screenshots. Add
`--capture` to also keep the verified screenshots in `out/`.

## Offline API with upstream response shapes

`./out/kitesurf --todo-api` is separate from the stateful string fixture.
It starts with `api-ready\n`. The exact `get /api/todos\n` command returns
the same two `{id,title}` seed objects on every call. Send
`postjson PATH_BYTES BODY_BYTES\n` then the exact path and JSON body with
no separator. Only `/api/todos` and a JSON object with one string `title`
are accepted. Success returns one `{id,title}` object, with a deterministic
new ID starting at 3 rather than a wall-clock timestamp. It does not change
the seed returned by GET. Replies use `json STATUS BYTE_COUNT\n` followed
by that many JSON bytes. Invalid titles get 400; unmatched routes get 404.
Lengths are bounded to 192 path bytes, 1280 body bytes and 192 decoded
printable UTF-8 bytes for the title; a session takes 32 commands including
quit. No files, HTTP, redirects, or network.
Run `python3 test-todo-api.py` for the native protocol and response checks.

## Trusted script fetch on pipes

`--script-fetch-session` adds a narrow fixture grammar to `--script-session`:
a top-level `fetch("/api/todos")`, or a JSON title POST from a submit listener
after `event.preventDefault()`. The POST body reads a plain input at dispatch.
The fixed `.then((response) => response.json()).then(...)` pattern can apply
existing DOM operations to `item.title` from the POST result or each GET
array item. No general Promise implementation or async/await is provided.

After a navigation or click, issue `request\n`. When one is pending, the
renderer returns `fetch TICKET BYTE_COUNT\n` and that many bytes of native
broker input. The host forwards those bytes to `--todo-api`, then sends
`resolve TICKET STATUS BYTE_COUNT\n` followed immediately by the broker's
JSON bytes. No ready request returns `missing`; a click while pending returns
`busy`. A valid reply runs the page callback; its effects are not visible
until resolution. Malformed or wrong-status replies consume the request
without running the callback. Unissued, wrong, canceled, or replayed tickets
get `stale`. Navigation invalidates pending requests; tickets are never reused
within a session.

Only the exact local route, one pending request, 4 KiB per response, and up to
16 objects (each with one integer ID and one printable title) are supported.
Default sessions still ignore scripts. There is no network transport.
Run `python3 test-script-fetch.py` for two real POSTs, delayed updates, a
changed-script control, and byte-exact PNGs with and without edited source.

## Bundled classic-script resources

In `--script-fetch-session`, a bundle can also contain
`script PATH BYTE_COUNT\n` plus exactly those bytes and a trailing newline.
An eligible classic `<script src="/app.js"></script>` reads only a matching
script frame. Absolute paths and paths relative to the document directory
share the bundle's exact case-sensitive namespace; a page is not a script
resource and a script is not navigable. This mode also accepts `page /` and
`open /` for the upstream fixture's root document. Other modes do not
accept script frames and retain their prior path rules.

There is no filesystem lookup, HTTP, alternate origin, redirect, query,
fragment, URL escape, or `<base>` support. A missing resource or an
unsupported external attribute (`async`, `defer`, `nomodule`, or
`integrity`) aborts the trusted session. Non-JavaScript script types and
inert template scripts are ignored. Referenced resources use the same
source, operation, and script count limits as inline scripts. Up to 16
scripts can be bundled, each up to 8 KiB. Run `python3 test-script-resource.py`
for ordered execution, path and frame rejections, and exact screenshots.

## Pinned upstream todo source, offline

`python3 test-upstream-todo.py` runs the exact HTML and JavaScript template
bytes from [Cloudflare's pinned todo fixture](https://github.com/cloudflare/kitesurf/blob/7c050cb21480ae52cc9a811806bcdf9bc76f69be/docker/examples/app/server.ts)
in the native GooseW/Wtime build. It checks hashes of the extracted sources
and drives the root document, original external script, delayed seed GET,
two async form submissions, input clearing, and exact before/after PNGs.
A renamed and edited script changes the result, while omitting the script
leaves the list empty and emits no request. The host relays broker bytes but
does not edit the document. Use `--capture` to save a verified final PNG.

A restricted lexical compiler resolves constant DOM references and inlines
named unary DOM callbacks. It lowers one detached LI with text and append,
`.then(...).then((items) => items.forEach(callback))`, and the tested async
submit shape into the bounded operation stream and one local continuation.
This is not a general JavaScript engine, Promise/event loop implementation,
upstream HTTP server, browser-protocol test, or Chromium parity claim. In
particular, the offline broker keeps deterministic IDs and never opens a
socket. Other scripts and origins are out of scope.

## Offline CDP fixture

`--cdp-fixture` is a test-only newline-delimited JSON adapter on stdin/stdout.
Start with `document BYTE_COUNT\n` and that many trusted HTML bytes, followed
by one CDP request per line. It supports browser identity, one target's
discovery and flattened attach/detach, navigation to the exact synthetic
`http://fixture.test/` URL, and a PNG response from the native renderer.
The URL refers to the supplied document: it is never resolved or fetched.
`DOM.getDocument` and `DOM.describeNode` inspect the same parsed tree used
for the PNG. The supported inspection depth is 0–2. `DOM.querySelector`
and `DOM.querySelectorAll` support tag, universal, class and ID compounds,
with descendant, direct-child and sibling combinators (e.g. `#todos > li + li`). They use
the same matcher as the stylesheet cascade, with up to eight compounds and
128 selector bytes. Selector lists and CSS comments remain style-only.
They expose the renderer's parse tree, not a standards-complete browser DOM.
Node IDs are invalidated on navigation; enabled sessions get
`DOM.documentUpdated`. No mutation, evaluation or external resources are
available through this adapter.
Unknown methods, parameters, URLs and stale sessions fail explicitly.
Limits include 4 KiB per command, 128 commands, one target and eight PNGs.
Run `python3 test-cdp-fixture.py` for direct native protocol and pixel checks.

Before creating a target, a client can opt in to flattened
`Target.setAutoAttach` and request a startup pause. `Page.navigate` then
requires `Runtime.runIfWaitingForDebugger`. `Target.getTargetInfo` and
`Page.getFrameTree` describe the single fixture, even before loading it.
`Page.setLifecycleEventsEnabled` replays the current document state and
reports subsequent navigation, DOM ready, and load events. Lifecycle
timestamps are logical navigation counters, not real elapsed time. There is
no implicit initial target, subframe support, or general Runtime evaluation.

The default CDP fixture does not run scripts. The separate opt-in
`--cdp-script-fixture` accepts a `bundle BYTE_COUNT\n` frame (up to 256 KiB)
with a single root page `/` and optional bundled scripts. It runs only the
existing trusted script subset. After loading `http://fixture.test/`,
use the following **fixture-only** commands on the page session:

- `Fixture.fill {nodeId,value}`, `Fixture.value {nodeId}`, and
  `Fixture.click {nodeId}` address visible supported inputs and buttons.
- `Fixture.takeRequest {}` returns one pending `{ticket,wire}` or `{}`.
  The caller may pass the request bytes to the offline todo API on pipes.
- `Fixture.resolve {ticket,status,body}` receives the offline result, with
  the raw JSON object or array in `body`. Stale IDs and wrong responses
  fail; navigation drops pending requests. Only matching replies run the
  page continuation. Successful clicks and replies invalidate node IDs.

DOM queries and screenshot capture see the same changed page. No commands
make network requests or evaluate arbitrary JavaScript. Run
`python3 test-cdp-script-fixture.py` for the unchanged upstream todo app,
delayed broker replies, control actions and byte-identical native PNGs.
In the two-tab adapter, bounded integer-pixel vertical wheel input and
Page Up/Down, Home, and End scroll the loaded root independently in each tab.
Home/End in a focused text input are rejected rather than scrolling the root;
text caret movement and smooth scrolling are not supported. `Page.getLayoutMetrics` reports the
offset; box quads, pointer coordinates, PNGs, and viewport PDFs use the
current viewport. A new navigation resets it. Nested scrolling, horizontal
scroll, wheel listeners and full-page snapshots are not supported. Run the
Playwright smoke with `--scroll` to wheel to a below-fold form and submit it, or
`--key-scroll` to check keyboard scrolling and focused text inputs. Tab and Shift+Tab
also reveal offscreen form controls in the active tab: they center completely
offscreen controls when space permits and scroll only enough for partially
visible ones. The `--focus-scroll` smoke checks this and navigation reset.

The opt-in `--cdp-tabs-fixture` uses the same bundle, with one pre-existing
blank tab and room for one more. Browser auto-attach connects the default tab
without pausing it. If requested, newly created tabs pause until resumed.
Each tab owns its own document, inputs, and pending API reply. Session, frame,
loader, node, and request identifiers cannot be reused across tabs in this
mode. Closing a tab drops its pending request and makes its session invalid.
The process still caps the total at 128 commands and eight PNGs.

The fixture-only commands are not standard CDP. The two-tab mode supports
real Playwright navigation and read-only CDP inspection over private pipes with the
pinned Playwright Core 1.65.1 package and default browser overrides disabled.
See [how to run it](ROADMAP.md#real-playwright-navigation-over-private-pipes).
The two-tab mode also supports forward Tab between visible fixture inputs
and buttons, bounded text insertion into the focused input, and Enter on
a supported fixture button. A primary mouse click can focus a rendered input
or activate painted button text. Coordinates are integer pixels within the
800×600 fixture viewport; drag, wheel, and pointer listeners are unsupported.
The same mode accepts read-only CDP `Runtime.evaluate` for a small expression
grammar: `document.querySelector("...").textContent`, plain-input `.value`,
and `document.querySelectorAll("...").length`. Optional chaining is supported
on the single-node read. A bare `document.querySelector("...")` with
`returnByValue` omitted or false returns a scoped element handle (or null);
use `DOM.requestNode`, `DOM.getBoxModel`, and `Runtime.releaseObject` with it.
`DOM.getAttributes` reads the original element attributes by current `nodeId`
in source order, including custom attributes and empty boolean values.
The read is bounded to 64 distinct names and 4 KiB of source per tag.
No general JS objects, statements, automatic Playwright locators, live
websites, or WebSocket server.

## Verification

The build verifies pinned GooseW v2026.6-1 and Wtime AOT v0.9.1
release archives. `out/` has the Wasm and native output for both
the renderer and the UTF-8 encoder.

The encoder is adapted from Apache-2.0 Cloudflare Kitesurf at
[`7c050cb`](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be).
It takes little-endian u32 chunk units plus UTF-16LE from stdin and
emits UTF-8 chunks with little-endian u32 lengths. It isn't wired into
the browser main, which already accepts UTF-8. To rerun parity on Node 24:

```sh
git clone https://github.com/cloudflare/kitesurf upstream
git -C upstream checkout --detach 7c050cb21480ae52cc9a811806bcdf9bc76f69be
node verify.mjs upstream
```

The previous encoder run matched all 308 differential cases and rejected
three malformed input frames. The native renderer is independently
checked by `test-browser.py` with local HTML fixtures.

### Bundled raster demo

```sh
python3 tools/bundled-image-demo.py | out/kitesurf --browse-png > kitesurf-demo.png
python3 test-bundled-images.py
```

Add an `image /path/name.ppm LENGTH` frame before `run` in a
`KITESURF/1` navigation bundle. As with page frames, LENGTH counts only
payload bytes; a newline follows the payload. Images must use the exact
`P6\nW H\n255\n` header and packed 8-bit RGB, with width and height in
1–128. For example, `<img src="tiles/name.ppm">` in `/demo/page.html`
reads only `/demo/tiles/name.ppm` from the bundle. This is a trusted,
offline subset: block images use intrinsic size unless bounded pixel CSS
width/height is supplied. An automatic axis retains the intrinsic ratio
when only one axis is specified. The renderer samples the nearest RGB pixel;
no external fetch, general image codecs, or SVG image path. Images are
blocks by default in this subset; explicit `display:inline` makes them
wrap in the text flow on the renderer’s approximate baseline.
Each paint charges the larger of the source and scaled pixel counts against
the 65,536-pixel budget per render.

The scripted offline CDP modes accept the same image frames in the
single-root fixture. Screenshot, inline and streamed PDF output,
`DOM.getBoxModel`, and pointer coordinates share their image-aware
layout. HTML and script frames still require valid UTF-8. To test the
image variant with the pinned Playwright package, pass `--images`, `--scaled-images`, or `--inline-images` to `tools/kitesurf-playwright.mjs` after the package directory.
