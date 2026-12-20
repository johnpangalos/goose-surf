# Event dispatch and current globals (#68)

[Issue 68](https://github.com/mewhhaha/goose-surf/issues/68) covers activation,
same-origin callback state, and handler and pointer behavior. The [event checks](../test/event-globals.mjs) use the existing same-origin
frame path. The fix preserves origin checks, loading rules, input trust
and collection thresholds.

| Acceptance check | Reusable tests and observations |
| --- | --- |
| Propagation, one default action and cancellation in nested controls | `nestedActivation` places a checkbox inside a submit button. It records the target and current target in capture, target and bubble phases. A mouse or pointer click produces one input/change pair and no submit. Returning false from the target handler cancels the click and restores both checked and indeterminate state. A plain click Event has no default activation. |
| Constructors, listener objects, nested exceptions and the previous event | `nestedEventGlobals` dispatches a child CustomEvent during a parent listener on a child EventTarget. The child listener object throws. The child's error handler receives its own TypeError, the next listener runs, the parent retains the outer event and both globals are clear afterward. `listenerIncumbent` checks message sources for both ways of creating the bound callback, ordinary parent and child listeners and a message sent after dispatch. `test/event-dispatch-state.mjs` also covers a failed host checkpoint. |
| Time, handler properties, pseudo-element targets and ordinary clicks | `eventTimeAndHandlers` brackets GamepadEvent construction with each window's own performance clock. Handler replacement keeps listener order and removal clears cancellation. `pseudoTargets` removes the pseudo-element on mousedown and checks the later click. `clicks` and `test-engine-input.mjs` exercise pointer input and activation. |

## Comparison

The issue-only change to [dispatch](../src/web/1-core.js) records the mouse
interface at construction, including subclasses. The previous realm-local
`instanceof MouseEvent` check could dispatch the event without activating
the target when the constructor came from another same-origin window.

[Run 50622640523, steps 18 and 19](https://github.com/mewhhaha/goose-surf/actions/runs/50622640523/job/156203528086#step:18:1)
passed on the staged DOM sources at `f9d357b`. The two builds
`387a1ca` (before) and `5615d4e` (after) differ only in `1-core.js`.
The run commit adds CI steps to the latter. The overall run failed in
a later layout step which could not resolve `puppeteer-core`.

On both Goose hosts, the old build missed the checked state during
capture, target and bubble for child-created MouseEvent and PointerEvent
clicks. An uncanceled click emitted neither input nor change. After
the fix, the two mouse cases (allowed and canceled) and the pointer
case matched Chromium 159.0.8154.6. The five other activation traces
were unchanged. All six focused tests passed on all three engines.
The offline pointer and keyboard comparison passed. The 72-document
guard measured 36,088 KiB before and 36,056 KiB after.

The 12 pinned WPT URLs reproduced the [existing #68 scores](https://github.com/mewhhaha/goose-surf/blob/86b07fe5255feaa44665a9b73741ec7b7ce16bef/docs/dom-acceptance.tsv)
with manifest verification, complete coverage and zero retries.
Both hosts passed 132/132 single-activation, 33/33 click, 5/5 listener
object, 2/2 exception-global, 6/6 current-event, 1/1 nested onerror,
375/375 handler and 2/2 pseudo-target assertions. The HTTPS timestamp
case passed on Node and Chromium. Native WPT skips HTTPS, so
`eventTimeAndHandlers` checks the same timestamp bound there.

## Fixture boundaries

* The [parent-created](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/dom/events/EventListener-incumbent-global-subframe-1.sub.html)
  and [child-created](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/dom/events/EventListener-incumbent-global-subframe-2.sub.html)
  callback fixtures need legacy `document.domain` access between two origins
  before registration. The [two-site trace](https://github.com/mewhhaha/goose-surf/blob/86b07fe5255feaa44665a9b73741ec7b7ce16bef/test/dom-frame-listener.mjs)
  distinguishes an exchanged ping from an accessible child document.
  Goose keeps the different-origin documents separate. The Node host
  receives the ping and sees a null `contentDocument` before registration.
  Native loopback WPT also lacks the subdomain mapping. Keep both original
  timeouts visible. Chromium passed both. The same-origin probe uses `MessageEvent.source` to
  distinguish the sender even when both origins have identical strings.
* In `relatedTarget.window.html`, Goose passed four of six assertions and
  Chromium passed three. Both missed shadow-tree retargeting and clearing
  targets before activation. In the first case Goose returned null and
  Chromium returned a document fragment. Matching failure names alone
  do not imply matching behavior. Both failures remain open differences.

## Reproduce

Use the [pinned setup](https://github.com/mewhhaha/goose-surf/blob/86b07fe5255feaa44665a9b73741ec7b7ce16bef/docs/dom-acceptance.md#reproduction) with the staged DOM
tools and listener probe. The three new trace checks also run independently
of that staging.

```bash
node test/event-dispatch-state.mjs
checks=(nestedActivation nestedEventGlobals eventTimeAndHandlers clicks pseudoTargets)
KS_HOST= node test/playwright-features.mjs "${checks[@]}" listenerIncumbent
KS_HOST=out/ks-serve node test/playwright-features.mjs "${checks[@]}" listenerIncumbent
KS_HOST= node test/playwright-features.mjs --chromium "${checks[@]}" listenerIncumbent
node test-engine-input.mjs "$PWD/examples/node_modules/playwright-core" "$CHROMIUM"
timeout 25s node test/dom-frame-listener.mjs
timeout 25s node test/dom-frame-listener.mjs --chromium
```

For WPT, use `scope=(--issue 68)` with both commands in the pinned setup.
This preserves the 11 release URLs and the second incumbent variant.

## Main-baseline review

The follow-up in PR #129 also prevents a synthetic click with an empty, suppressed event path from applying an ancestor default action. Ordinary mouse and pointer activation still uses the existing dispatch path. Keep this PR a reference to #68, not an automatic closure: the shared retargeting assertion differences and the unsupported legacy cross-origin fixture prerequisite remain documented.

Recheck after the timing and first-line integrations (`1b44295`), particularly event time bounds and the parent/child callback ordering. The earlier stacked run alone does not establish those combined results.
