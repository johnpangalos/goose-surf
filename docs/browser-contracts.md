# Browser API and tooling acceptance checks

The counts below are file passes on **native / Node / Chromium 159** in
[the 6b154a0 recheck](issue-wpt-6b154a0.tsv). Denominators include
unrun files for inventory purposes. They are not pass rates. Native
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
| #77 | 17 / 17 / 17 of 31 | Compare page and worker module identity, metadata, import ordering, error settlement and helper exposure. Twelve common timeouts need manifest checks. Two common text-module file failures need subtest comparisons. |
| #82 | 42 / 42 / 20 of 45 | Exercise bounded growth and failure recovery, constructor conversions, JS API and transfer. Distinguish tentative features, memory64 and nested workers from ordinary validation. |
| #83 | 2 / 13 / 7 of 17 | Check public size and receiver rules, page and worker reporting, context disposal and supported operations. Native alone missed the historical worker file. Keep optional algorithms separate. |
| #11 | 11 / 11 / 8 of 16 | Read-only. Both move-node files and indexed access now pass on both Goose hosts. Three child pages have no standalone harness. The ancestor file still fails in all three. Storage-access prerequisites remain for the srcdoc lifecycle fixture. |
| #12 | 10 / 22 / 22 of 27 | Read-only. The sibling frame case times out on native and fails on Node while Chromium passes. Twelve other native misses pass on both Node and Chromium. Two timeouts and the PDF failure are shared. One native HTTPS omission. Keep routing, policy support and independent review distinct. |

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
