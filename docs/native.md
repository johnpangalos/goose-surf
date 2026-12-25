# Native browser guide

Use [the quick start](../README.md#get-started) for a first screenshot.
Keep the host on loopback and use trusted content only.

## Build requirements

For the native host on Linux x86-64 with AVX2/BMI2, install Bash, curl,
tar, sha256sum, Clang (or set `CC=gcc`), Python 3, pkg-config, and the
development packages for libsoup 3, json-c, zlib, libbrotlidec and libzstd
(1.4 or newer). Install the Fontconfig and ICU development packages for
system font fallback and locale support. Install OpenSSL development
files for AES and HMAC. The build detects these optional libraries
through pkg-config. The page process also uses libbrotlidec for WOFF2
fonts, with a 40 MB limit on expanded tables. Install libbrotlienc
alongside libbrotlidec for Brotli compression and decompression streams
in the page engine. On Ubuntu both come with `libbrotli-dev`.
`KS_BROTLI=0` disables both WOFF2 decoding and Brotli streams in the
page process. The host still needs libbrotlidec for HTTP responses.

Install the OpenH264 development files for [local video](#local-video).
Add libvpx and libaom development files for VP8, VP9 and AV1.
To build the optional [WebGL renderer](#software-webgl), install EGL and GLES
development files and Mesa's software driver. Run from the repository root.

```sh
bash build.sh --browser
./out/ks-serve --port 8787
```

### Opt-in AOT engine

Local builds and the regular Browser regressions workflow default to
Clang. The experimental Wasm64 page engine requires Linux x86-64-v3 on
both the build machine and the runtime machine. Install GNU binutils
and liblz4 and use a build machine that can generate startup data.
AOT is available only with `--browser` and without `KS_PGO=1`.

```sh
KS_ENGINE_BACKEND=aot KS_BUILD_TIMINGS=1 bash build.sh --browser
python3 -B tools/engine_layout.py out aot
```

This builds `src/ks_engine.goose` with Goosew v2026.6-25, wtime-aot
v0.18.52 and the fixed typed adapter from that release. The build pins
the CPU target to x86-64-v3 even on machines with AVX-512. The region
profile assigns extra space to growing tables within the
64 GiB Wasm limit. The build checks the archive, compiler and adapter
hashes, the 40 callbacks, memory limits, entry points and native link
before recording startup data. Missing tools or either missing embedded
startup program stop the build.
The native controller, sandbox, prelude and optional modules use the
usual build. Profile-guided compilation applies only to the native path.

The AOT library reserves 64 GiB of address space per page process. If
pages exit at startup with trap 12 on a machine with less memory, set
`vm.overcommit_memory=1`.

To switch back, run `KS_ENGINE_BACKEND=clang bash build.sh --browser`.
A successful native build removes the previous AOT library. Repack into
a new directory after switching backends.

The separate **Browser AOT qualification** workflow runs on changes to
the build and packaging paths or by manual dispatch. It calls the same
Browser workflow with AOT selected and tests each Linux package using
both the Node and native hosts. The Clang and AOT builds use the same
Goosew release and browser sources. The Clang path with `--browser` skips
the wtime download. On AOT, the pinned issue selection runs
dedicated worker tests one at a time and other files three at a time.
All deadlines and required results stay the same. A passing package check
alone does not establish browser parity.

The `canvasTextDirection` test uses system fallback for Arabic letters
and vowel marks. The CachyOS test image installs `ttf-dejavu` for both
hosts. To check a local setup, run `fc-list ':charset=644 64e 651 fefb' family`
and look for DejaVu Sans. The test uses the same bundled fonts on both
backends and loads fallback faces from the system.

## Running and packaging

The native runtime consists of `out/ks-serve`, `out/ks-engine`,
`out/assets/` and `out/ks-modules/` plus the system shared libraries.
AOT additionally requires `out/engine.so` beside `out/ks-engine`.
The runtime packer uses GNU readelf to check that the linked engine
and its sibling files match. Keep the packed directory together.
The host listens on 127.0.0.1.
Use `--port 0` for an automatically chosen port, or override the default
engine and asset paths with `--engine` and `--assets`. The assets include
a small `scene_host.wasm` for
[client-side scene playback](../ROADMAP.md#scene-capture-and-streaming).
The host loads the player only when a client requests it.

The host loads each optional service on first use. System font fallback
uses `font.so` with Fontconfig, locale formatting uses `intl.so` with ICU
and additional Web Crypto operations use `crypto.so` with libcrypto.
The engine looks for `ks-modules/graphics.so` beside `ks-engine` when
a page requests a WebGL 1 or 2 context.
The build includes each module when its development packages are present.
Keep `ks-modules/` beside the actual `ks-serve` executable, even when
launching it through a symbolic link. Changing `--assets` has no effect
on the module location.

When the build machine can run the binaries and has `liblz4.so.1`,
it records [both JavaScript programs](../src/ks_snapshot.goose) after
initialization. The engine saves the first window. The controller saves its
dispatch function and the objects it needs. Each executable reads its own
embedded bytes at launch. A small [native decoder](../src/native/prelude.c)
expands the compressed blocks and unpacks bytecode. [Goose](../src/ks_prelude.goose)
reconstructs the VM objects. Neither program needs liblz4 at runtime.

The controller reads launch settings such as `KS_TOUCH` at runtime.
It waits for the page factory before advertising the CDP endpoint.
Regular expressions from the embedded program compile on first use,
and the controller creates its HTTP session on the first request.

The development directory retains `web.js` and `host.js`. Each executable
checks its script on launch and compiles locally edited source. For a smaller
distribution, pack the runtime after the build with Python 3 and
`liblz4.so.1`. Use a new output directory.

```sh
python3 tools/pack-assets.py --runtime out packed
./packed/ks-serve --engine packed/ks-engine --assets packed/assets --port 0
```

For the [prerelease](releases/v0.1.0-alpha.1/README.md), the archive
builder checks the packed files against the hashes recorded after testing.
From the tagged checkout, pass the exact runtime that was measured on the
target system. Repacking on a different distribution can change font bytes.

```sh
python3 tools/package-prerelease.py v0.1.0-alpha.1 linux-x64 --runtime packed
```

The archive and its SHA-256 checksum go in `out/`. For a new build, use
the packed directory directly until its own test results have been recorded.

Keep the packed assets and executable from the same build together.
To pack just the data files, use `python3 tools/pack-assets.py out/assets out/packed`.
The packer replaces each unchanged embedded script with its 32-byte
source digest in `web.seal` or `host.seal`. The loader rejects a
mismatch when source is unavailable. The packer retains edited or
unembedded scripts as
`web.js.lz4` or `host.js`.
Run `python3 test/prelude.py` to check both startup paths.

The built directory includes the [Encoding Standard](https://encoding.spec.whatwg.org/)
indexes and their [license](../host/ENCODING-LICENSE). The native host and
page engine load the compressed data on demand. A stream keeps incomplete
bytes on its decoder, so it can be collected even if it never receives a
final chunk. To reproduce the tables from the pinned input files, see
[the generator](../tools/encoding-indexes.py).

Ship only the selected assets directory with the two executables and
licenses. The packer keeps regular and bold Liberation Sans ready for
first paint. Add `--all-fonts` for the smallest directory at the cost of
decoding those two faces on first use. Both formats preserve all font data.
The default build optimizes the host for speed. Set `KS_COMPACT_HOST=1`
when building to optimize the host executable for size instead.

For a release build, `KS_PGO=1` enables profile-guided optimization of
the page engine. Use Clang with its profiling runtime and a matching
`llvm-profdata` on a machine that can run the browser. The build uses
LLD for safe code folding when installed. Set `CC` and `LLVM_PROFDATA`
to select a particular toolchain.

```sh
KS_PGO=1 bash build.sh --browser
```

This compiles the page engine twice. The first build runs twelve
[offline pages](../tools/profile/train.py) in the usual page sandbox.
The trainer sends its counters to the build process over an inherited
file descriptor. The second build uses those counts to guide the
compiler. Only the optimized engine ships. The release executable has
no profiling runtime or training pages. See the [paired measurements](../ROADMAP.md#profile-guided-build).

`bash build.sh --browser` builds only the native browser and requires
the host dependencies. Plain `bash build.sh` also builds the original
renderer and standalone JavaScript VM, with the native host included
when its dependencies are installed. Set `KS_NATIVE_HOST=0` to skip it.
The development host runs with
`node host/ks-serve.mjs --port 8787`. Connect Playwright or Puppeteer to
the URL printed by the host.

```js
const browser = await chromium.connectOverCDP('ws://127.0.0.1:8787/devtools/browser');
```

When the build finds both ICU and Node headers, it also builds
`out/ks-intl.node`. This small adapter lets the development host use the
same `ks-modules/intl.so` as the native browser. The packaged browser
omits the adapter and runs without Node.

The development host loads the adapter on the first Intl request and
falls back to Node's Intl implementation if the adapter is unavailable.
Set `KS_NODE_INTL=native` to require the adapter or `KS_NODE_INTL=node`
to test the fallback. Page scripts run in Goose Surf's JavaScript engine
in both modes.

## Processes and limits

`src/es_*.goose` is the JavaScript engine, `src/ks_*.goose` the DOM, CSS,
layout, fonts and painting, and `src/web/` the web APIs on top of them in
JavaScript. Same-origin frames can share a page process. An HTTP(S)
top-level document can also share its VM with a same-origin popup.
Each window has a separate document and session storage. Moving a node
between these windows preserves identity and listeners. The popup can
keep the process alive after the opener navigates or closes. Nested
popups, sandboxed documents and windows that switch to a different
origin use separate processes. Live DOM access is unavailable across
those processes.

On Linux the
engine requires Landlock and seccomp. If either fails to install, the
engine exits before accepting page commands. Use only trusted fixtures.
An independent review is still required before public browsing.

### Hard limits on Linux

On systems with a systemd user manager and delegated cgroup v2 controllers,
run `tools/limited-browser --port 0` from the repository. This optional
launcher starts the host, factory and page processes in one transient
scope. It checks the kernel memory, swap, task and CPU settings before
starting the browser. Startup fails if those checks fail.

| Setting | Default | Scope |
| --- | ---: | --- |
| `KS_SCOPE_MEMORY_MIB` | 1024 | Total memory charged to the cgroup, with swap disabled |
| `KS_SCOPE_TASKS` | 256 | Processes and threads |
| `KS_SCOPE_CPU_PERCENT` | 400 | CPU quota, with 100 equal to one logical CPU |
| `KS_SCOPE_SECONDS` | 3600 | Elapsed lifetime, including idle time |

A scope limit can terminate the entire session. A lower sampled page
budget can stop one tab earlier. See the [loading policy](loading-policy.md)
for the remaining isolation requirements.

### Sampled limits

Both hosts pass four optional positive integer settings to the Linux
engine factory. `KS_PAGE_CPU_SECONDS` defaults to 600 CPU seconds and
`KS_PAGE_WALL_SECONDS` to 3600 elapsed seconds per child, including idle
time. `KS_PAGE_RSS_MIB` defaults to 1024 MiB per child.

`KS_FACTORY_RSS_MIB` defaults to 4096 MiB across a factory’s children.
The factory samples resident memory in Linux procfs roughly every 100 ms.
It stops children over their individual limits first. If the remaining
sum still exceeds the shared limit, it stops the largest children until
the sample fits. Shared pages count once per process, so the sum can be
higher than physical memory use. A stopped page reports a crash.

For the native Linux host, set `KS_BROWSER_RSS_MIB` to a positive integer
to include the host and factory in the sampled RSS budget. This setting
is optional and off by default. It reduces the memory available to page
processes as the host grows. When the host and factory alone reach the
budget, the browser exits with status 70, including when no tabs are open.
With this setting on, losing the factory also stops the host.

Allow headroom for startup and growth between samples. These settings
exclude other browser instances, automation clients and standalone pipe
invocations. The Node adapter only supports the four child settings.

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

### File inputs over CDP

Use `DOM.setFileInputFiles` with paths visible to the **host**. A container
needs the test directory mounted at those paths. This command lets a trusted
automation client select files for an input. The [file URL restriction](loading-policy.md#local-html-files)
still applies to navigation.

For a file input, pass one path, several paths for a multiple selection, or
an empty list to clear it. For `webkitdirectory`, pass one directory. The host
visits regular files recursively and skips symlink entries. Each
`webkitRelativePath` starts with the selected directory name. MIME types come
from the filename extension. Unknown extensions give an empty `File.type`.
The broker reads the selection into memory, so allow space for the files,
their encoded copies and the page. A changed document cancels delivery.

In the pinned Playwright suite, the remote client rejects file paths
totaling **50 MiB or more** before it sends the selection to the browser.
The three large-file cases in [#14](https://github.com/mewhhaha/goose-surf/issues/14)
still report that client error. Direct CDP paths use the host filesystem
and remain subject to the process and message limits above. There is no
streaming upload API for those paths.

Run the [Playwright checks](../test/playwright-features.mjs) with the
[test dependencies](../ROADMAP.md#animation-checks) installed. They cover
direct CDP selection, names, relative paths, types, binary content, clearing
a selection and a successful small transfer after a rejection at 50 MiB.

```sh
KS_HOST=out/ks-serve node test/playwright-features.mjs fileInputPaths files
```

## Networking and platform APIs

For plain HTTP the [native adapter](../src/native/http1.c) can reuse
a GIO connection for the same browser context and origin after a fully
consumed, unambiguous HTTP/1.1 response. The pool holds up to 16 idle
sockets for at most two seconds each. It discards sockets on cancel,
truncation, unexpected input or peer close. A failed write never
triggers a replay. See the [paired measurements](issue-review.md#http-connection-reuse).

The adapter preserves
header bytes, handles interim responses and bounds each header block
to 64 KiB. It schedules up to six active exchanges per origin and
64 in total. HTTPS and WebSockets use libsoup. Negotiated HTTP/2
responses have an empty status text. See the [transport checks](issue-review.md#native-http-headers-and-framing)
for the current limits and the HTTP/2 fixture.

The native adapter delivers headers before reading the body and
pulls up to 64 KiB at a time. Fetch and XHR can consume chunks as they
arrive. Both hosts limit each response to 64 MiB. Each CDP session
with Network enabled retains up to 200 completed bodies and 16 MiB by
default. Set `maxTotalBufferSize` and `maxResourceBufferSize` on
`Network.enable` to change the byte limits. Sessions share the underlying
bytes and evict independently. Disabling Network or detaching clears that
session’s cache. A new top-level document commit keeps only its own
response. Durable messages are unsupported.

Both adapters decode gzip, deflate, Brotli and Zstandard as the body is
read. The [native adapter](../src/native/http-decoder.c) wraps the HTTP body
stream in GIO filters. The [Node adapter](../host/content-decoding.mjs)
uses Node's HTTP streams and zlib. Use Node 24 for Zstandard support.
A response with more than ten content codings fails before Fetch returns
headers. A malformed body or Zstandard frame requiring more than 8 MiB
of history fails during body consumption. The history limit applies to
each frame, including later frames in a concatenated stream.

With the [test dependencies](../ROADMAP.md#animation-checks) installed,
run `CHROMIUM=/path/to/chrome node test/content-encoding.mjs` to compare
both adapters with Chromium on split loopback responses. The comparison
checks body lengths, checksums, content encodings and CDP failure codes.

Character decoding is limited.
Both hosts use the page engine’s stateful Goose codec for gzip, deflate
and deflate-raw in CompressionStream and DecompressionStream, emitting
output incrementally with a bounded 32 KiB sliding window per active
stream. The [chunk measurements](compression-chunks.tsv) include first
output, CPU and peak RSS. With both Brotli libraries the page engine keeps
a separate Brotli encoder or decoder for each stream. It drains output
in 64 KiB buffers and releases codec state on completion, cancellation
or error. Without this support, the Node host can process Brotli by
buffering input. The compact native host requires both libraries for
Brotli streams. Run `KS_HOST=out/ks-serve KS_BROTLI=1 node
test/playwright-features.mjs brotliStreams compressionCancellation`
to check that build.

The native host admits up to 128 simultaneous page engines by default.
Set `KS_MAX_ENGINES` to change this. `KS_MAX_PAGE_BYTES` defaults to
134217728 (128 MiB). It limits each reply line and the pending write
buffer per engine. An overflow closes that engine and frees its slot.
These settings do not cap total page memory. Both hosts restart the
60-second watchdog when the engine reports completion or a dialog is
answered. Queuing another command leaves the current deadline intact.

The native adapter uses GLib for Web Crypto SHA-1, SHA-256, SHA-384
and SHA-512 digests. With libcrypto it supports raw and symmetric JWK
import and export, key generation, AES-GCM, AES-CTR and AES-CBC encryption
and decryption, and HMAC signing and verification. Non-extractable raw
HKDF and PBKDF2 keys support deriveBits and deriveKey with the SHA hashes
above and AES or HMAC targets.

It also supports RSASSA-PKCS1-v1_5, RSA-PSS and RSA-OAEP, ECDSA and ECDH
on P-256, P-384 and P-521, Ed25519 and X25519. Their keys can be generated,
and imported and exported as SPKI, PKCS #8 and JWK, public keys other than
RSA also as raw bytes. Generated RSA keys have 512 to 16,384 bits in whole
bytes and the public exponent 3 or 65537. AES-GCM, AES-CBC, AES-CTR and
RSA-OAEP wrap and unwrap keys. PBKDF2 gives at most 16 MiB and takes at
most 2,147,483,647 iterations. RSA key generation and PBKDF2 run on up to
four threads beside the event loop; everything else runs on it. AES-KW,
getPublicKey and the modern algorithms report `NotSupportedError`.

The [known-answer checks](../test/webcrypto-native.mjs) run on either host.
The [Web Crypto checks](../test/webcrypto-contracts.mjs) compare the page
and a dedicated worker on trusted loopback. They cover the 65,536-byte
view limit for all nine integer array types, receiver checks, an ordinary
same-origin frame, removal during a digest and a worker that closes after
replying. A separate run omits only `crypto.so` and checks predictable
`NotSupportedError` results for unavailable key operations. CI records
the installed sizes of that adapter and the system libcrypto shared
object. The [Ubuntu 24.04 run](https://github.com/mewhhaha/goose-surf/actions/runs/50656085879)
measured 22,392 bytes for the adapter and 5,309,400 bytes for
`libcrypto.so.3`. The latter may already be installed for other software.
These sizes describe files on disk. No new library is required.

The Node host queries its installed provider for parameter-dependent
optional algorithms. Availability can vary by Node and OpenSSL version.
The public examples include NIST KMAC sample 1, RFC 9106 section 5.3
and RFC 5869 appendix A.1. The native adapter does not advertise KMAC,
Argon2 or the optional extendable-output digests.

```sh
node test/playwright-features.mjs webCryptoGlobals webCryptoProviders \
  digests hkdf symmetricCrypto aesModes cryptoCapabilities
```

Use `KS_HOST=out/ks-serve` for the native host or add `--chromium`
for the pinned reference. Browser regressions also selects the 17
[#83 files](issue-wpt-6b154a0.tsv), reporting the 11 modern algorithm
files separately. Native WPT omits HTTPS. Its localhost worker is a
secure context, so the insecure-global assumptions in
`historical.any.worker.html` do not hold there.

With Fontconfig it can match fallback typefaces
under the system font roots. With ICU it handles common decimal, currency,
percent, unit and date formats, collation, segmentation and plural selection.
Date ranges use the same calendar rules as individual dates, including
Gregorian dates before 1582. Locale-aware casing handles contextual
letters such as Greek final sigma and Turkish dotted I. Both hosts format
duration records and ISO duration strings. They assemble clock fields
before localizing the list and keep fractional seconds exact to the nanosecond.
The browser exposes Temporal date, time, duration and instant types for
formatting. The [Intl scorecard](../ROADMAP.md#javascript-compatibility)
covers range formatting, calendar conversions and precision. Standalone
Temporal conformance is still unverified. The development host's fallback
uses the installed Node runtime for some calendar operations. In particular,
Node 24 lacks the Temporal helpers needed for some non-ISO calendars.
The native host also supplies `Intl.Locale`, canonical language tags and
`Intl.supportedValuesOf`. Calendar, week, text direction, time zone and
other locale queries use the installed ICU data. With ICU 67 or newer
and a C++17 frontend, the build also uses ICU's CLDR alias replacements.
The small wrapper links against ICU without adding a C++ runtime library
on the tested Linux build. The C-only build still normalizes tag syntax.
The native locale adapter implements a subset of options and methods.
It supports localized lists and separate number, date and list parts.
NumberFormat accepts simple units and per-unit pairs with long, short
and narrow labels, including ranges.
With ICU 71 or newer it also handles relative time, plural ranges, and
number and date ranges with source labels on their parts. Range formatting
uses the common options above. Plural ranges use default digit settings.
Display names cover languages, scripts, regions, currencies, calendars
and date fields. Localized text can vary with the installed ICU data.
The Node adapter supports additional key formats and algorithms.
Set `KS_NODE_INTL=node` to use the Intl options provided by Node.

### Workers

Dedicated workers use separate engines. Documents of the same origin in
one browser context can also connect to the same named `SharedWorker` and
exchange messages over its ports. The last document to disconnect releases
the shared worker.

On a trusted local origin, register a service worker with
`navigator.serviceWorker.register()`. The controller tracks registrations
by scope and starts the installed script in a separate engine. It forwards
same-origin requests from controlled pages, including request bodies,
and pulls streamed responses in chunks of up to 64 KiB. A message port
can carry replies across windows and workers. A blob URL stays owned by
its creator. A same-origin reader in another engine requests the bytes
when it fetches the URL.

Registrations last until unregistration, clearing origin storage or closing
the browser context. The last tab can close without keeping a worker
engine alive. A later navigation starts the installed script again,
without repeating install or activate. Use `event.waitUntil()` to keep
pending work alive. An idle worker’s JavaScript globals can disappear.

The implementation covers a subset of worker APIs. It has no persistent
worker profile, background synchronization or push service. It does not
intercept arbitrary cross-origin requests. A network response with
`Clear-Site-Data: "storage"` on a trusted origin clears service workers and
local storage. Other storage types are outside that implementation.
The [loading policy](loading-policy.md) applies to workers as well as pages.

## Local video

The build looks for `openh264` via pkg-config. Set `KS_VIDEO=1` to
require the development files or `KS_VIDEO=0` to omit the module.
The engine resolves `ks-modules/video.so` beside its executable at startup.
With OpenH264 present, the build also checks for `vpx` and `aom` using
pkg-config. The module needs the corresponding system libraries at
runtime. A missing module or linked library leaves `canPlayType('video/mp4')` empty. The page starts
decoding only after process confinement. Both hosts use the same engine.

[The media element](../src/web/3-m-video.js) chooses sources and reads a
bounded response into memory. For non-fragmented MP4 with AVC, VP9 or
AV1, it indexes sample times, byte ranges and sync samples. With
libvpx it also reads finite WebM files with VP8 or VP9, an explicit
duration and a single video track. Blocks must contain one visible
frame each in increasing timestamp order. Lacing, unknown element
sizes and encrypted tracks are unsupported. It passes one
access unit at a time to the [AVC decoder](../src/native/video.c) or the
[codec module](../src/native/video-codec.c). The page clock drives frame
selection and active WebVTT cues. A seek can replay up to 600 earlier
samples without converting each one to RGB. Four slots per process
handle AVC playback. Other video elements share the eight WebCodecs
slots. Pausing releases a slot and the last image remains visible.

Use short local clips up to 16 MiB, 36,000 frames, 2,048 pixels per
axis and 4 MiB per access unit. The MP4 reader needs 32-bit chunk offsets
and decode-order samples. Conversion assumes limited-range BT.601 for
4:2:0 video. AV1 can also carry full-resolution RGB planes.
Playback is silent. The media element does not implement audio
decoding, streaming, reordered frames or visible caption layout.

`navigator.mediaCapabilities.decodingInfo()` checks file video against
the same installed decoders, codec labels and axis limits. Audio playback,
encrypted media, recording, Media Source and WebRTC remain unavailable.
Malformed configurations reject with `TypeError`. The smoothness indicator
is a support estimate. It does not measure playback speed or power use.

With the pinned WPT checkout and the test dependencies installed, run
`node test/video-playback.mjs`. Add `--webm` to check VP8 and VP9 clips
when libvpx is available. Set `CHROMIUM` to repeat the checks
in Chromium. For builds without the module, run
`node test/video-playback.mjs --no-video` to check unsupported sources.
Add `--node` to exercise the Node host with the same engine. Native
is the default. Both use the same sandbox. See the [media results](media-checks.tsv)
and the [full pinned comparison](browser-contracts.md) for historical results.

### Offline playback checks for #73

The [loopback movie fixture](../test/video-playback.mjs) uses the clips
from WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817`. It measures two
local pages independently of any listing counts. No sign-in, public site
or recorded account is needed.

* The first page skips a truncated source and plays a 30-second MP4. A
  local worker imports the cue URL. The active list must stay live as
  seeking changes both the cues and the decoded pixels from blue to green
  at 15 seconds and back. Truncated replacement must reject.
* With `--webm`, a fresh page plays a VP9 URL supplied through the worker's
  imported script. Playback requires an advancing media clock and a decoded
  320 × 240 picture. Without video codecs even the valid MP4 must reject
  with `NotSupportedError` and zero ready state.
* `timedTextEvents` checks list targets and cue parsing without a movie.
  `mediaTrackLifecycle` covers an interrupted play request.
  `mediaCapabilityReporting` checks support estimates separately.

With the [pinned runner](../test/scorecard-manifest.json), run
`python3 tools/browser-issues.py tracks out/tracks --run`. This selects
16 decoder-independent cases on Node and Chromium. Native omits the two
HTTPS WebCodecs files. Chromium 159.0.8154.6 reports a default-cue timeout
and incomplete WebVTT IDL support. Both are kept visible. The other three
issue URLs need separate interpretation. Active playback requires a
decoder, optional MIME checks include unsupported formats, and the browser
has no Web Audio graph. Audio packet codecs are independent of audio
playback. `node test/audio-codecs.mjs --no-audio` checks the built-in-only
configuration.

A local video can register a one-shot `requestVideoFrameCallback` or
cancel it before presentation. The callback reports the displayed
sample's media timestamp and dimensions. `new VideoFrame(video)` copies
the current origin-clean picture. The playback check seeks to the green
frame at 15 seconds and verifies it through both `copyTo()` and canvas.

Raw [video frames](video-frame-checks.tsv) also work without the video
module. They support planar YUV, NV12 and packed RGB data. Converting
to RGB uses the specified YUV matrix and range. The canvas byte
surface stores sRGB, with Display P3 readback. HDR tone mapping and
full color management for arbitrary transfer functions remain open.
### Encoding and decoding video

Secure pages and dedicated workers can use [VideoEncoder and
VideoDecoder](../src/web/4-media-z-codecs.js). Ask
`isConfigSupported()` about the desired configuration. Raw frame and
chunk operations remain available when the module is absent.

| Library | Supported subset |
| --- | --- |
| OpenH264 | H.264 Baseline, Main and High with AVC or Annex B framing |
| libvpx | VP8 and VP9 profile 0 |
| libaom | AV1 Main |

The codecs use software, 8-bit 4:2:0, one picture per packet and
decode order. The encoder converts pixels in private storage and
scales to the configured size. Each page process keeps up to eight
codec sessions. Close unused encoders and decoders to release their
slots. Opening a ninth evicts the least recently used session. A
subsequent operation on an evicted WebCodecs session can fail.
The codec queue runs one task per operation on the calling thread.
For interactive pages, move the work to a dedicated worker.

With all three libraries installed and `CHROMIUM` pointing to the
reference executable, run `node test/video-codecs.mjs`. The test
encodes three frames in each browser and checks colors, dimensions and
timestamps after decoding them in the other. It also checks frame
delivery between windows in the same and different agent clusters.
For a build without the module, run `node test/video-codecs.mjs --no-video`.

## Image decoding

On secure contexts such as loopback, pages and dedicated workers can
use [`ImageDecoder`](../src/web/4-media-z-image.js) with a buffer or a
readable stream. The engine shares its PNG, JPEG, GIF and WebP decoders
with page images. For AVIF, build the optional video module with libaom.
Use `ImageDecoder.isTypeSupported('image/avif')` to check availability.

The decoder exposes complete GIF frames as they arrive. It buffers other
formats through the end of the stream. Inputs are limited to 64 MiB.
JPEG size hints select an output in eighths of the original dimensions.
The engine samples the full decode, so a smaller output still needs
memory for the full image and can differ from a scaled JPEG transform.
The AVIF path reads a primary picture or a timed AV1 sequence, up to
2,048 pixels per axis and 4 MiB per access unit. It lacks tiled grids,
auxiliary alpha and general HDR tone mapping. Animated PNG and WebP,
partial image output and ICC profile conversion are also unfinished.

With the WPT files installed and `CHROMIUM` set, run
[`node test/image-decoder.mjs`](../test/image-decoder.mjs) to compare
frame metadata, plane samples and canvas output on loopback. For ten
planar AVIF images it also compares SHA-256 digests of the full
`VideoFrame.copyTo()` buffers. The command exits nonzero on differences,
including the [known HLG results](../ROADMAP.md#image-decoding).

## Audio codecs

Use `AudioEncoder` and `AudioDecoder` on loopback or HTTPS. They run in a
window or a dedicated worker. Always query `isConfigSupported()` first.
A build without external audio libraries can still decode interleaved
PCM (u8, s16, s24, s32 and f32) and G.711 (A-law and µ-law).

Install the Opus development files before building to enable the optional
`audio.so` module. The build looks up each library with pkg-config.
`KS_AUDIO=1` requires Opus and `KS_AUDIO=0` omits the module.

| pkg-config name | Encode | Decode |
| --- | --- | --- |
| `opus` | Opus packets | Opus packets |
| `fdk-aac` | AAC-LC, raw or ADTS | AAC-LC, raw or ADTS |
| `libmpg123` | | MP3 |
| `flac` | | FLAC frames with stream metadata |
| `vorbis` | | Vorbis packets with Xiph headers |

These APIs process individual packets. Applications supply codec
descriptions and handle containers and sound output. Encoding supports
mono and stereo. Opus input is resampled to 48 kHz with linear
interpolation. The module keeps at most 16 sessions per engine and
reclaims the least recently used session under pressure. Decoding or
encoding on a reclaimed session can fail. The worker option keeps
synchronous packet processing off the page's main thread.

With Opus and FDK AAC available, set `CHROMIUM` to a Chromium executable
with AAC decoding and run `node test/audio-codecs.mjs`. It checks stereo
frequencies after exchanging Opus packets in both directions and AAC
from Goose to Chromium. Run `node test/audio-codecs.mjs --no-audio` to
check capability reporting on a build without the module.

## Software WebGL

With the graphics module installed, WebGL 1 and 2 use the same
software renderer. WebGL 1 exposes its own context type, constants and
method signatures. Both versions can upload a `VideoFrame` to an RGB
or RGBA texture. Uploads honor rotation, mirroring, unpack alignment,
vertical flipping and alpha premultiplication.

Without the module, WebGL 1 uses the built-in triangle renderer. It
clips in homogeneous coordinates, interpolates color with perspective
correction and renders into the canvas bitmap. Its shader compiler
accepts straight-line float and vector assignments, arithmetic,
swizzles and uniforms. Fragment expressions must be affine in the
varyings. Both full and partial vertex and index buffer uploads copy
the requested byte range. The fallback tracks buffer size, usage and
bindings with a 64 MiB limit per buffer. RGBA byte readback honors
`PACK_ALIGNMENT` (1, 2, 4 or 8). The default is 4. Rows have padding
between them when needed, with no extra bytes required at the end.
Unpack settings can be queried, but this renderer lacks textures,
depth testing and blending.

The graphics module runs in a separate process using Mesa's
llvmpipe CPU renderer. Install `libegl-dev libgles-dev libegl-mesa0
libgl1-mesa-dri` on Ubuntu. The build looks for `egl` and `glesv2` via
pkg-config. Set `KS_WEBGL2=1` during the build to require development
files or `KS_WEBGL2=0` to omit the module. The runtime needs Mesa's
GLVND manifest at `/usr/share/glvnd/egl_vendor.d/50_mesa.json`,
a single-threaded llvmpipe context, robust buffer access and texture
clearing. `canvas.getContext('webgl2')` returns `null` if setup fails.
A hardware GPU is unnecessary.

The [JavaScript interface](../src/web/9-webgl2.js) exposes a subset of
WebGL 2 including GLSL ES programs, uniforms, indexed and instanced
geometry, textures and arrays of textures, depth and stencil tests,
blending and offscreen framebuffers. The [renderer](../src/native/graphics.c)
copies changed drawing buffers back to Goose for canvas export, drawing
and screenshots. Both WebGL paths retain the drawing buffer and use
one sample per pixel. Antialiased edges can differ from Chromium.
Pixel buffer objects, arbitrary row skips, compressed texture uploads,
sync objects and the full WebGL validation rules are outside this subset.
A page process has up to 16 live GLES contexts. When one realm holds
all 16 and requests another, the oldest loses its context and receives
`webglcontextlost`. Scripts can detect this with `isContextLost()`.
There is no automatic restoration. One transfer may occupy up to
64 MiB. The maximum drawing buffer side is 8,192 pixels and the total
size must fit the transfer limit.

A page that never requests WebGL loads no graphics libraries. The factory
creates the renderer on demand, counts it toward process budgets and closes
it with the page. The driver starts before the helper receives page data.
Once initialized, the helper can use the private stream and memory but
cannot open files or sockets. Its separate syscall filter permits LLVM
to publish read-only executable shader code. Writable executable mappings
are forbidden. Page JavaScript remains in the Goose VM and its process
cannot create executable mappings. Use only [trusted local fixtures](loading-policy.md).

### WebGL checks for #74

The shared browser workflow runs the following checks on both Goose
hosts with and without the graphics module. The [pinned runner](../test/scorecard-manifest.json)
uses Chromium 159.0.8154.6 and WPT `ed5a113c628a2fe255aad1861b2b6e6c230b1817`.
Use a fresh directory for each configuration.

```sh
python3 tools/browser-issues.py webgl out/webgl-results --run
KS_WEBGL2=0 KS_HOST=out/ks-serve node test/playwright-features.mjs webgl webglBufferTransfer webglPixelTransfer
KS_WEBGL2=1 KS_HOST=out/ks-serve node test/playwright-features.mjs webgl webglBufferTransfer webglPixelTransfer webgl2 webglLifetime webglPressure
```

Use the scene command that matches the installed module. At test time
`KS_WEBGL2` specifies the expected configuration. Omit `KS_HOST` for Node.

| Check | What it measures |
| --- | --- |
| Window and worker IDL | 2,099 assertions per global. Three shared member-name failures concern the WebGL 1 overloads, WebGL 2 base and WebGL 2 overloads. Only Chromium misses `WebGLObject.label`. Both interfaces remain exposed in the fallback, where a WebGL 2 context returns null. |
| Validation and transfers | Test partial buffer copies, object types, invalid alignment, state after resize and two aligned rows after flush and finish. Mesa and Chromium also upload separate RGB and RGBA textures. |
| Rendering and cleanup | Compare readback samples and every exported RGB pixel with the screenshot for the triangle and textured scenes. Request no antialiasing to isolate single-sample output. On Mesa, collect discarded contexts while keeping a live one and verify retirement at the 16-context limit. |

The comparison covers synchronous readback. It excludes fence objects,
automatic context restoration and parity with multisampled edges.

## Screenshots and animation

A seek changes an animation’s local time. Goose samples held effects again
when their inputs change. A running clock still advances on wakeup, even
for an infinite animation with no end event. For a solid transformed box,
the painter keeps one coverage mask of up to 256 KiB. It blends the opaque
interior in horizontal spans and samples the mask at fractional edges.
The regular painter handles more complex content.

PNG uses the engine’s DEFLATE codec. WebP defaults to lossless VP8L,
including explicit quality 100. Lower qualities request a VP8 key frame
with 4:2:0 chroma and a separate alpha plane when needed. The encoder
uses DC prediction and a single token partition. Quality controls
quantization, so file sizes and pixels can differ from Chromium. If a
frame exceeds VP8 dimension or partition limits, Goose uses VP8L when
possible. See [the encoder](../src/ks_vp8enc.goose).

## Garbage collection

The page and host collectors run between top-level messages. They trace
cycles, recycle plain objects, arrays, functions and iterators, and compact
property, collection, array and lexical environment storage. They recycle
unreachable promises and release settled reactions after queueing jobs.
Live map and set iterators retain their entries. A bounded cache reuses short strings
and their UTF-16 data across page updates. `WeakMap` and `WeakSet` trace entries as
ephemerons and release unreachable keys and values; `WeakRef` and `FinalizationRegistry`
clear targets and schedule cleanup when targets die. Live closures, suspended generators
and async functions keep their scopes. Large temporary strings from
operations such as repeat, padding, case conversion and JSON serialization
can release UTF-16 storage.

The collector follows typed views, standalone Wasm memories and their
buffers. At idle it compacts live ranges in 256-byte blocks. It follows DOM
links from documents and reachable wrappers, so a detached child keeps its
siblings and parent alive. It reuses unreachable element, text and attribute
records outside active layout and animation state. Numeric CDP node IDs
keep their nodes alive until that document goes away. A new node using
the same storage receives a fresh ID.

When a same-origin frame navigates, its window identity stays stable.
An old callback can still read the old document and global variables.
Its `window.document` points to the current document. Replaced documents
and nested frames can be collected once their last references disappear.
The [frame tests](../test/playwright-features.mjs) exercise this distinction,
including inspection through the accessibility domain.
The collector also recovers pixels from discarded canvases,
copies and transferred bitmaps after the last owner disappears.

Between commands, the VM releases unused scripts at the end of storage.
After another 128 scripts accumulate, it can also close gaps left by
older scripts. A live closure or suspended call keeps its whole script
so it can still create nested functions. The compiler records which
instructions need updating if their script moves. The collector adjusts
those operands, source locations, tagged template identities and suspended
calls, including their exception handlers. No code moves while the
interpreter is running.

Startup code, modules and saved CDP scripts can have template IDs outside
the closure graph. Compiling a module or saving a script pins the code
up to that point. Later scripts are still eligible for collection.

The collector can share identical long UTF-16 ranges while retaining
distinct string IDs. Numeric Wasm instances retain their imported
functions, memories and globals through the JS wrapper graph. Shared
views retain their original lengths and follow relocated memory on growth.
Tables, reference types and tags still require conservative retention.
After 4 MiB of new raster decodes the next style update checks the entire
document for CSS references. The page recycles slots for completed raster
loads and keeps pending indices stable for their callbacks. Reusing an
evicted URL can require a new load.

Canvas data URLs use the native Base64 encoder directly. Standard padded
PNG, JPEG and WebP data URLs can also decode directly into image scratch
space. Other encodings use the general parser. During compaction, long
strings can share subranges only after a full content comparison.
Unused regular expression wrappers can be collected separately from
cached pattern programs. CDP clients can [inspect the heap](../CDP.md)
or explicitly collect between commands.

A document exposes one navigation timing entry. Its DOM and load fields
update as the document loads. Observers registered during parsing can
receive that same entry after load completes. Same-document history
updates preserve its original name. Workers have no navigation entry.

The performance timeline reports completion of brokered HTTP resources
including linked stylesheets and streamed fetch responses. Up to 250
entries are buffered by default. Local, unredirected responses include
status and decoded body size. DNS, connection, transferred bytes and
other unavailable transport measurements remain zero. When the timing buffer fills,
up to 250 overflow entries wait for `resourcetimingbufferfull`. A handler
can clear or expand the primary buffer to recover entries in arrival
order. Live observers receive entries before the full-buffer event.
Each entry that misses the primary buffer increments the resource
`droppedEntriesCount` once, including entries later recovered by a handler.
Clearing the buffer preserves this count. A buffered observer waits for
an entry before reporting it. See the [timing checks](timing-checks.md).

Interned strings, older bytecode, DOM records and native descriptors can
still grow. See [measurements and remaining limits](../ROADMAP.md#animated-cards-and-resource-lifetimes).
A single long script runs to completion before this collector can reclaim memory.

### Optional web APIs

These are the supported surfaces for a fresh, trustworthy loopback page
and its dedicated worker. Both Goose hosts use the same implementation.
The reference is the pinned Chromium 159.0.8154.6 headless shell with
default features. Exposure alone says nothing about connected hardware.

| Family | Goose window | Goose dedicated worker | Chromium comparison |
| --- | --- | --- | --- |
| Navigator | `Navigator` exposes `vendor`, `webdriver` (true) and `languages`. | `WorkerNavigator` has `languages`. Both `vendor` and `webdriver` are absent. | Same scope and read-only descriptors. Repeated reads of `languages` give the same frozen array in each global. Neither interface is constructible. |
| Permissions | `navigator.permissions.query()` returns a promise for a `PermissionStatus`. The default geolocation state is `prompt`. | Same | Same query and rejection behavior. Reading this state does not open a prompt. |
| Geolocation | `Geolocation`, `GeolocationPosition`, `GeolocationCoordinates` and `GeolocationPositionError` are present. The local provider denies `getCurrentPosition` and `watchPosition` with `PERMISSION_DENIED`. `clearWatch` is callable. | Absent | Same interface descriptors. Only Goose runs the simulated denial. |
| Permission elements | `HTMLGeolocationElement`, `HTMLUserMediaElement` and `HTMLInstallElement` support layout, accessible labels and validation. `setConstraints` accepts local constraint dictionaries. No devices or install service are provided. | Absent | Same exposure. Detached elements have a null position, a null stream and an invalid install control, respectively. |
| Payment Request | `PaymentRequest` and `PaymentResponse` are absent. No payment UI. | Absent | Window exposes both interfaces and `PaymentRequest.prototype.show`. Descriptor checks only. |
| Web Authentication | `PublicKeyCredential` and `AuthenticatorResponse` are absent. The separate secure-context `navigator.credentials` container returns null from `get()` and `create()`. | Absent | Window exposes both interfaces. Descriptor checks only. |
| WebNN | `navigator.ml`, `ML`, `MLContext` and `MLGraphBuilder` are absent. No inference service. | Absent | Also absent in this Chromium configuration. |

The [pinned WPT comparison](browser-contracts.md) for #72 recorded 9/9
files on native, 10/14 on Node and 11/14 on Chromium. The native runner
omitted five HTTPS files covering geolocation, payments, Web Authentication
and WebNN. Both Goose hosts passed the eight permission element files and
all 12 worker navigator assertions. The secure loopback checks cover both
hosts directly without changing certificate or device settings.

Run [browserCapabilities](../test/browser-contracts.mjs) and
[optionalPlatformApis](../test/playwright-features.mjs) with the build
environment below and `CHROMIUM` set to the pinned shell. Invalid receivers,
throwing descriptor getters and unknown permission names must reject
through the returned promise. Both globals then finish their remaining checks.

```bash
export KITESURF_TEST_DEPS="$PWD/examples"
KS_HOST= node test/playwright-features.mjs browserCapabilities optionalPlatformApis
KS_HOST=out/ks-serve node test/playwright-features.mjs browserCapabilities optionalPlatformApis
KS_HOST= node test/playwright-features.mjs --chromium browserCapabilities optionalPlatformApis
```

## Checking the build

Run the commands from the repository root. The Playwright feature tests
can use the example's dependencies. For the upstream suites, follow the
[runner instructions](../test/playwright-suite.mjs).

```sh
export KITESURF_TEST_DEPS="$PWD/examples"
python3 test-js-engine.py            # standalone VM against Node after the full build
python3 test-engine-offline.py       # native engine over pipes
python3 test-engine-webp.py          # WebP quality and transparency with Pillow and libwebp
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

## Run and benchmark standalone JavaScript

Use the full `bash build.sh` build for this section.
`out/es` runs a script from standard input with the same JavaScript VM
as the browser. The standalone driver has no DOM.

```sh
printf '%s\n' 'console.log(6 * 7)' | out/es
python3 tools/bench-js.py out/es
python3 tools/bench-js.py /path/to/previous/es out/es --runs 7
```

The benchmark checks each result against Node and reports median process
CPU milliseconds including startup. It rotates the executable order.

The compiler stores instructions and small operands in 16-bit words.
Each block of 256 words can refer to a separate table of signed 32-bit
operands for negative or large values. The parser uses 32-byte syntax
nodes with a separate table for floating-point literals.

In the page process, the trusted prelude binds its original createElement, appendChild, append and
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
