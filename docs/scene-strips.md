# Vertical scroll strips

The default stream retains its full-image and changed-band formats.
`recordScene`, KSC0 version 18 and the ABI 4 player are unchanged.

## Client contract

1. Start with a player whose manifest advertises `retainedFrames` and
   `scrollDeltas`. Request `allowPartial: true` and `verticalScrollStrips: 1`
   in `Kitesurf.startSceneStream` with the current viewport size. Only an
   explicit `verticalScrollStrips: 1` in the response enables this extension.
   Otherwise consume the ordinary stream. Terminal and text modes do not
   negotiate strips.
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

## Eligibility and limits

The recorder requires the same document generation, horizontal position,
integer scroll positions, unit scale, unit device pixel ratio and an
unchanged viewport matching the requested size. An intervening capture
invalidates the renderer ticket. For opaque band-eligible captures the
engine keeps at most 4 MiB of filter-zero RGB rows and uses the existing
band scratch space. It compares every overlapping byte before sending
a strip. A changed overlap, a missing saved image, unavailable bands,
or insufficient byte savings sends the complete image on scroll.
Stationary text edits retain the existing changed-band path.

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
The report separates browser process tree PSS from Wasm linear memory.

To compare shared formats, set `SCENE_REFERENCE` to the ABI 4
`scene_host.wasm` from the [pinned benchmark image](scene-capture.json).
The runner verifies its digest and checks the non-negotiated sequence
against the same screenshots. Type 6 is specific to the opt-in extension.

A future glyph, vector or terminal layout mode would need its own
versioned request and response, explicit resource limits, and full-image
fallback for unsupported operations or missing resources. None is
enabled by negotiating vertical strips.

## First hosted comparison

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
