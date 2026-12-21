# Vertical scroll strips

The default stream retains its full-image and changed-band formats.
`recordScene`, KSC0 version 18 and the ABI 4 player are unchanged.

## Check the representation before starting

For this Goose recorder the supported representation is an image fill.
`Kitesurf.getSceneHostManifest` identifies the player and the wire version.
Its `retainedFrames`, `scrollDeltas` and `rectFill` flags describe player
operations. A retained rectangle fill (operation 18) gives no information
about vector paths or glyphs on the stream. Operations 12 and 13 produce
a terminal preview from image pixels. The recorder still lays out a web
page. Legacy `terminal: true` or `text: true` requests receive ordinary
images and disable strip negotiation.

The [client example](../examples/scene-client.mjs) accepts an application
preference locally. With a CDP session attached to the target, fetch and
verify the player as in [the integration test](../test/scene-stream.mjs)
and install the frame listener before starting.

```js
import { sceneCapabilities, startImageStream } from './examples/scene-client.mjs';

const manifest = await session.send('Kitesurf.getSceneHostManifest');
const { representations } = sceneCapabilities(manifest); // ['image']
const result = await startImageStream(session.send.bind(session), manifest, {
  width: 1280, height: 720, allowPartial: true, prefer: 'glyph',
});
// result.representation === 'image', result.fallback === true
```

The helper keeps `prefer` and the capability report out of CDP. A request
for vector, glyph, terminal layout or any unknown representation selects
the ordinary image stream, even when the caller also asks for strips.
An absent preference selects images directly. Only a literal `true`
enables a player capability. Without retained frames the helper requests
full images only. With retention but no scroll support it can request
changed bands. An unknown ABI or wire version stops this client before
it requests frames, since its decoder cannot assume compatibility.

## Client contract

1. Start with a player whose manifest advertises `retainedFrames` and
   `scrollDeltas`. Request `allowPartial: true` and `verticalScrollStrips: 1`
   in `Kitesurf.startSceneStream` with the current viewport size. Only an
   explicit `verticalScrollStrips: 1` in the response enables this extension.
   Otherwise consume the ordinary stream. The client example also checks
   the exact reply version before enabling its strip decoder.
2. Keep the current type 4 resource batch and type 3 full and type 5 band
   decoders. A negotiated type 6 frame uses the same 11-byte envelope with
   the strip width and height. At byte 11 read the unsigned base sequence,
   at byte 15 the signed vertical displacement in pixels, both 32-bit
   little-endian. The normal image scene starts at byte 19.
3. Require a matching retained sequence from this session and document.
   Check the full width, strip height equal to the absolute displacement,
   and a displacement of 1–96 pixels smaller than the viewport height.
   Positive displacement moves old pixels up. Set the destination row to
   viewport height minus strip height for a positive displacement, or zero
   for a negative one. Supply the batch to player operation 1, then call
   operation 17 with seven little-endian words
   `[seq, baseSeq, 0, dy, 0, destinationRow, rawFlag]` and the scene.
4. The owning session sends `sceneFrameAck` with the exact sequence and
   `painted: true` only after successful replay. A client missing the image
   can request it with `getSceneResources` before acknowledging. If the base,
   dimensions or resource cannot be restored, acknowledge with
   `painted: false` for a complete frame. Discard retained state on
   `sceneReset`, navigation, detach or stream replacement.

Only one frame can await acknowledgment. After two heartbeat intervals
without credit the negotiated sender resets once and sends a full frame.
If that frame also goes unacknowledged, the sender waits for explicit
credit or a restart. Stale sequences and other sessions cannot release
credit. Changes accumulated while waiting are measured relative to the
last acknowledged image.

## Recovery for full images

Clients that only decode complete images can also opt into the one-shot
reset above. Send `fullFrameRecovery: 1` in `Kitesurf.startSceneStream`
with `allowPartial` omitted or false. Require an exact `fullFrameRecovery: 1`
reply. With no matching reply, assume the legacy stream waits indefinitely
for credit. Partial streams and legacy `text` or `terminal` modes ignore
this option.

For example, `startImageStream` with `{width, height, prefer: 'glyph',
fullFrameRecovery: 1}` falls back to images and reports
`result.fullFrameRecovery === true` on agreement. After `sceneReset`,
discard the old sequence and replay the latest type 4 batch and type 3
scene using operations 1 and 3. Acknowledge that new sequence after painting.
The [stream test](../test/scene-stream.mjs) checks this path against fresh
screenshots, including the pinned player when `SCENE_REFERENCE` is set.

## Small text changes

A client supporting ABI 4 retained image patches at arbitrary x and y
offsets can request `allowPartial: true, inkPatches: 1` in
`Kitesurf.startSceneStream`. Require `retainedFrames: true` in the
manifest and an exact `inkPatches: 1` reply before expecting cropped
patches. The [client helper](../examples/scene-client.mjs) checks both.
An older recorder can ignore this request. Legacy clients continue to
receive the original full-width bands. Unsupported vector, glyph and
terminal preferences still select ordinary images.

The packet uses the existing type 5 layout and image resources. Read
the destination x and y at bytes 11 and 15, patch width and height at
19 and 23 and the base sequence at 27, all little-endian 32-bit words.
Pass the resource batch to operation 1. For operation 16 prepend
`[seq, baseSeq, x, y, rawFlag]` to the scene at offset 31. Both axes
are relative to the retained viewport. Keep the same painted acknowledgment,
resource recovery, reset and session rules as for strips.

For an acknowledged, stationary capture at unit scale the recorder
uses the bounds of **both removed and added** paint spans. This covers
deletion as well as insertion. It repaints the background and all
intersecting spans in order from the existing opaque span list and
crops the affected rows. The largest crop is 384 × 24 pixels. The
recorder compares actual compressed lengths and sends only the smaller
image, keeping the original band on a tie. No new full-frame buffer,
font resource or player operation is needed.

The optimization is opportunistic. Image spans, larger changes and
other unsupported paint paths use the usual bands or full frame. A
separately painted caret requires a full capture. A screenshot consumes
the base ticket. Navigation, detach or an unpainted acknowledgment
invalidates the previous base. A separate glyph-run format would still
need explicit font identity, shaping, resource budgets and recovery
rules before it could claim pixel agreement.

## Scroll strip eligibility and limits

The recorder requires the same document generation, horizontal position,
integer scroll positions, unit scale, unit device pixel ratio and an
unchanged viewport matching the requested size. An intervening capture
invalidates the renderer ticket.

Negotiation is opportunistic. The recorder uses at most **4 MiB** for
one opaque, band-eligible base of filter-zero RGB rows. Each row starts
with a filter byte, so the base needs `(3 * width + 1) * height` bytes.
At unit scale 1280 × 720 fits (2,765,520 bytes). Neither 1600 × 900
(4,320,900 bytes) nor 1920 × 1080 (6,221,880 bytes) fits. A negotiated
client must accept complete frames, including on scroll at those sizes.

For an eligible scroll the recorder regenerates rows in band-sized
scratch space and checks every overlapping byte against the retained
image before encoding. On reverse motion it visits the bottom band
first to preserve the comparison source. An exact match allows it to
encode just the exposed rows. A missing base, changed overlap or
ineligible capture takes the ordinary full-image path.

The strip also has to beat a conservative lower bound on the full
image. The current band encoder uses stored or fixed-Huffman Deflate
blocks. Each match covers at most 258 bytes and costs at least 12 bits
for length and distance. Literals and stored bytes cost more per byte.
For `n` raw bytes the recorder therefore requires the compressed strip
plus 12 bytes for envelope and rounding to be smaller than
`floor(n / 172)`. Otherwise it builds and sends a full frame, even
when the strip might have saved some bytes. A change to the block
encoding would require revisiting this bound.

A successful shift invalidates the old compressed bands, tile cache
and base64 cache. The retained rows now represent the shifted frame.
A following screenshot rebuilds the full image and consumes the ticket.
For a stationary edit the recorder locates changed bands against those
rows while rebuilding the full cache, then sends only the changed
range when possible. Only one representation goes on the wire.

## Verification

After building the browser, run `node test/scene-strips.mjs` and
`KS_HOST=out/ks-serve node test/scene-strips.mjs`. The runner loads a
generated local page, collects independent screenshot pixels before
recording, then compares complete opaque RGBA output on every replay.
The two unprofiled runs count CDP message bytes plus WebSocket framing
and masks, including resources, acknowledgments, start and stop. Separate
runs with `profileStages: true` add `encodeMs` to frame parameters. This
measures the engine's PNG encoding and strip checks before base64 output.
Client timing includes resource insertion and copying replayed pixels.
The runner reports both elapsed time and calling-thread CPU for replay.
The report separates browser process tree PSS from Wasm linear memory.

To compare shared formats, set `SCENE_REFERENCE` to the ABI 4
`scene_host.wasm` from the [pinned benchmark image](scene-capture.json).
The runner verifies its digest and checks the non-negotiated sequence
against the same screenshots. Type 6 is specific to the opt-in extension.

The fallback checks compare both full resource and frame packets for
the initial image and a scroll with the original stream on fresh targets.
They recover the resource by key and replay against the same screenshot
pixels, including with the pinned reference player when supplied.
The existing recovery sequence separately checks patches, lost bases,
stale and missing acknowledgments, navigation and detach.

### Local text editing measurement

[Run 50731787590](https://github.com/mewhhaha/goose-surf/actions/runs/50731787590)
built [the candidate](https://github.com/mewhhaha/goose-surf/commit/3c3aa7ccc03c43fd12872e50cce93d66014b6002)
and alternated six pairs of default-band and negotiated-ink episodes
per host. The [fixture](https://github.com/mewhhaha/goose-surf/blob/e2c742ad4a24cd685fc48d1d00fc5c7a13dfa542/test/scene-ink-proof.mjs)
replaced the text of a local editable label through the DOM. Each
1280 × 720 episode had one initial frame and 42 edits at a requested
30 fps. Every one of the 1,032 frames matched a fresh document's first
screenshot on both the Goose player and the pinned reference player.
All 504 negotiated edits used a crop. These figures apply to stationary
edits without a painted caret. The focused typing control in
`test/scene-strips.mjs` separately exercises fallback.

Every pair used the same byte counts. The complete scene WebSocket
exchange fell from 257,775 to 152,889 bytes (40.7%), including the
initial image, resources, framing, acknowledgments, start and stop.
Including the input commands it fell from 271,019 to 166,133 bytes
(38.7%). Edit resource batches alone fell from 100,728 to 22,053
bytes (78.1%). The installed Goose player stayed at 67,349 bytes,
SHA-256 `11e99d793105662a6cf24388e8f6b4b0f23f154c6e797f187c35f491ed3d824c`.
Its Wasm memory remained 128 MiB. The reference player was 2,374,497 bytes.

[Raw per-episode reports](https://github.com/mewhhaha/goose-surf/actions/runs/50731787590/artifacts/17408908119)
give these medians. Browser CPU sums Linux thread runtime deltas for
the host and its children, excluding startup. Replay CPU includes
resource insertion and copying the output. Reference validation ran
after timing. PSS is the maximum process-tree sample at frame boundaries.

| Host and mode | Browser CPU (ms) | Replay CPU (ms) | Sampled peak PSS (KiB) |
| --- | ---: | ---: | ---: |
| Node bands | 133.0 | 103.3 | 75,376 |
| Node ink | 135.1 | 97.5 | 75,869 |
| Native bands | 133.1 | 104.8 | 28,874 |
| Native ink | 125.5 | 95.0 | 29,238 |

The recorder still prepares the normal bands. Cropping adds encoding
work and the Node CPU median increased slightly. Peak PSS ranges
overlapped on each host. These results support an optional bandwidth
saving. They do not establish a general CPU or memory improvement.

## Future representations

Any future vector, glyph or terminal layout proposal needs a separate
versioned agreement between recorder and player. Decide how to bound
resources, recover missing data and return to images before assigning a
wire format. Compare bytes, time, memory, installed size and pixels for
each implemented representation. ABI 4 image and strip measurements
only describe the current recorder.

## Paired comparison after moving the overlap check

[Run 50678397446](https://github.com/mewhhaha/goose-surf/actions/runs/50678397446)
compared the original strips implementation at `12912a6` with the
overlap-first implementation at `d5b0a1a`. Six pairs per host ran
serially on the same Ubuntu 24.04 runner, alternating revision order.
[Benchmark code](https://github.com/mewhhaha/goose-surf/commit/bf6742db18c62ebec6f98be883c6fe3d853fc06f)
added identical thread CPU counters to the profiled engine passes only.
Those counters are separate from the shipped protocol. The unprofiled
passes supplied wire bytes, client thread CPU, elapsed replay time and
browser process tree PSS. See the
[24 reports](https://github.com/mewhhaha/goose-surf/actions/runs/50678397446/artifacts/17387331783).

In every pair the complete WebSocket episode cost **1,104,667 bytes
by default and 170,680 bytes with strips (84.5% less)**. That includes
the initial image, ten forward and reverse scroll updates, four text
edits, resources, acknowledgments and stream control messages. Counting
only the ten scroll resource batches gives a different saving of 94.8%
(738,923 to 38,318 bytes). The four edits used 10,215 resource bytes
in every mode.

The table gives medians of six runs. Scroll columns use each run's
median over ten scrolls, total encode CPU sums all fourteen updates
per run, and PSS uses the highest sample per run. CPU and elapsed time
are in milliseconds.

| Host and path | Scroll encode CPU | Scroll replay CPU | Scroll replay elapsed | Total encode CPU | PSS, KiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Node default, original | 0.719 | 6.364 | 6.90 | 7.52 | 74,600 |
| Node default, revised | 0.717 | 5.912 | 6.29 | 7.48 | 74,739 |
| Node strips, original | 2.156 | 3.046 | 3.39 | 26.55 | 77,582 |
| Node strips, revised | 1.478 | 3.078 | 3.39 | 20.31 | 77,633 |
| Native default, original | 0.724 | 6.348 | 6.90 | 7.54 | 27,879 |
| Native default, revised | 0.723 | 5.698 | 5.78 | 7.48 | 28,116 |
| Native strips, original | 2.161 | 3.108 | 3.47 | 26.29 | 30,719 |
| Native strips, revised | 1.483 | 3.130 | 3.46 | 20.33 | 30,948 |

With strips, forward and reverse median encoder CPU fell from 2.124
and 2.180 ms to 1.467 and 1.499 ms on Node, and from 2.175 and
2.161 ms to 1.485 and 1.494 ms on native. Rebuilding the compressed
cache raised the first edit's CPU from 1.139 to 2.078 ms on Node
and 1.153 to 2.122 ms on native. Including all four edits, encoder
CPU still fell in all twelve pairs. The median paired reductions were
6.135 ms on Node and 5.892 ms on native. The default path still uses
less encoder CPU and memory. The measurements do not establish a
replay or memory improvement over the original strips implementation.

All runs compared exact pixels on both Goose hosts. Recovery checks
ran separately from the measured episode, including a screenshot
immediately after a strip and a subsequent full frame, changed
overlapping pixels, skipped and lost acknowledgments, resize, navigation
and detach. A 96-pixel scroll at 1280 × 240 exercised the revised
size rule. Both revisions produced full frames at 1920 × 1080.
The pinned reference player reproduced every shared image, with
median scroll replay of 10.76 ms on revised Node inputs and 10.84 ms
on revised native inputs. Player sizes and linear memory were unchanged.
These results are specific to the serial local scene. Sustained mixed
screenshot and stream latency from input through painted acknowledgment
remains unmeasured.

## First hosted comparison (before the optimization)

[Run 50676065338](https://github.com/mewhhaha/goose-surf/actions/runs/50676065338)
checked source `8d37b2a` on Ubuntu 24.04. Each sequence has the initial
1280 × 720 image, ten scrolls of 1, 8, 24, 48 and 96 pixels in both
directions and four stationary text edits. Both hosts used **1,104,667
bytes by default and 170,680 bytes with strips** over the local WebSocket,
a reduction of 84.5%. This includes the full stream session from start
through stop, excluding the connection handshake and lower network layers.
Scroll resource batches alone fell from 738,923 to 38,318 bytes. The
initial batch was 72,287 bytes and the four text bands totaled 10,215
bytes in either mode.

| Host and mode | Median scroll encode, ms | Median scroll replay, ms | Highest sampled browser PSS, KiB |
| --- | ---: | ---: | ---: |
| Node default | 0.50 | 4.44 | 73,393 |
| Node strips | 1.30 | 2.23 | 77,009 |
| Native default | 0.50 | 4.45 | 27,879 |
| Native strips | 1.75 | 2.49 | 30,723 |

Replay and PSS are from the unprofiled runs. One separately profiled
pass supplied encode times at 0.1 ms resolution. Exact comparison and
the extra strip encoding cost server time and memory. The tradeoff
favored transfer size and client replay on this fixture. These samples
do not establish general throughput or end-to-end latency.

The installed Goose player stayed at 67,349 bytes with 128 MiB linear
memory. The 2,374,497-byte Kitesurf player used 76.06 MiB linear memory
and replayed the shared scroll images in median 5.70 ms on Node inputs
and 5.98 ms on native inputs. Linear memory capacity is separate from
resident browser memory. Both players matched all reference screenshots
for the shared sequence. Goose also matched all negotiated frames
and passed the stale credit, skipped intermediate scroll, missing base,
lost acknowledgment, repaint, resize, navigation and detach checks.
