# CDP command inventory

This inventory covers the 195 distinct method keys in the pinned
[Kitesurf CDP domain sources](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be/packages/engine/src/cdp)
and the two special browser commands, `Browser.getVersion` and
`Browser.close`. It excludes events, type declarations, generic fallbacks
and methods present only in Goose. The reference itself includes stubs.

The columns describe how the Goose host routes browser and page commands.
They come from a source review of the [browser](host/browser.mjs),
[page](host/page.mjs) and [engine](src/ks_page.goose) dispatchers.

- **Handler** covers all 197 commands with a specific implementation or event subscription. Support can be partial.
- **Acknowledged** is empty. Every pinned command now has an explicit handler.
- **Missing** would indicate an unrecognized command. All pinned commands are now recognized.

For observed behavior see the [acceptance record](ROADMAP.md#acceptance-record).
For example, the host handles the offline flag in `Network.emulateNetworkConditionsByRule`
and can clear local storage and service worker registrations in
`Storage.clearDataForOrigin`.
The browser dispatches `Target.setAutoAttach` for both browser and page
sessions.

| Domain | Handler | Acknowledged | Missing |
| --- | --- | --- | --- |
| Accessibility | disable, enable, getAXNodeAndAncestors, getChildAXNodes, getFullAXTree, getPartialAXTree, getRootAXNode, queryAXTree | — | — |
| Browser | close, getVersion | — | — |
| CSS | disable, enable, getComputedStyleForNode, getEnvironmentVariables, getInlineStylesForNode, getMatchedStylesForNode, getPlatformFontsForNode, getStyleSheetText, takeComputedStyleUpdates, trackComputedStyleUpdates, trackComputedStyleUpdatesForNode | — | — |
| DOM | describeNode, disable, discardSearchResults, enable, focus, getAttributes, getBoxModel, getContentQuads, getDocument, getFlattenedDocument, getFrameOwner, getNodeForLocation, getOuterHTML, hideHighlight, highlightNode, markUndoableState, pushNodeByPathToFrontend, pushNodesByBackendIdsToFrontend, querySelector, querySelectorAll, redo, requestChildNodes, requestNode, resolveNode, scrollIntoViewIfNeeded, setInspectedNode, setNodeStackTracesEnabled, undo | — | — |
| DOMStorage | clear, disable, enable, getDOMStorageItems, removeDOMStorageItem, setDOMStorageItem | — | — |
| Debugger | disable, enable, getScriptSource, setAsyncCallStackDepth, setBlackboxPatterns, setBlackboxedRanges, setBreakpointsActive, setPauseOnExceptions, setSkipAllPauses | — | — |
| Emulation | setDeviceMetricsOverride, setEmulatedMedia, setScriptExecutionDisabled, setUserAgentOverride | — | — |
| Fetch | continueRequest, continueWithAuth, disable, enable, failRequest, fulfillRequest | — | — |
| Input | dispatchDragEvent, dispatchKeyEvent, dispatchMouseEvent, dispatchTouchEvent, imeSetComposition, insertText, setIgnoreInputEvents, synthesizePinchGesture, synthesizeScrollGesture, synthesizeTapGesture | — | — |
| Kitesurf | boaForceCollect, disposeRenderer, getConnectionInfo, getFontFaces, getLayoutMode, getMemoryStats, getMemprofDump, getNavigatePhases, getPageState, getPaintDamageSince, getRbiResources, getRendererInfo, getSceneHostManifest, getSceneResources, getSceneStats, getScreencastStatus, getSessionInfo, hasPendingCriticalResources, markPaintDamage, readSceneHost, recordScene, resetMemprof, sceneFrameAck, setControlValue, setLayoutMode, setOutboundFilters, setPartialRaster, setStorageState, startSceneStream, stopSceneStream | — | — |
| Log | clear, disable, enable, startViolationsReport, stopViolationsReport | — | — |
| Network | clearBrowserCache, clearBrowserCookies, deleteCookies, disable, emulateNetworkConditionsByRule, enable, getAllCookies, getCookies, getResponseBody, setBypassServiceWorker, setCacheDisabled, setCookie, setCookies, setExtraHTTPHeaders, setUserAgentOverride | — | — |
| Page | addScriptToEvaluateOnNewDocument, bringToFront, captureScreenshot, createIsolatedWorld, disable, enable, getFrameTree, getLayoutMetrics, getNavigationHistory, getResourceTree, handleJavaScriptDialog, navigate, navigateToHistoryEntry, printToPDF, reload, removeScriptToEvaluateOnNewDocument, screencastFrameAck, setBypassCSP, setDocumentContent, setInterceptFileChooserDialog, setLifecycleEventsEnabled, startScreencast, stopLoading, stopScreencast | — | — |
| Runtime | addBinding, callFunctionOn, compileScript, disable, discardConsoleEntries, enable, evaluate, getHeapUsage, getProperties, releaseObject, releaseObjectGroup, removeBinding, runIfWaitingForDebugger, runScript, setAsyncCallStackDepth, setCustomObjectFormatterEnabled | — | — |
| Storage | clearCookies, clearDataForOrigin, clearDataForStorageKey, getCookies, setCookies | — | — |
| Target | activateTarget, attachToBrowserTarget, attachToTarget, closeTarget, createBrowserContext, createTarget, detachFromTarget, disposeBrowserContext, getBrowserContexts, getTargetInfo, getTargets, setAutoAttach, setDiscoverTargets, setRemoteLocations | — | — |
| WebMCP | cancelInvocation, disable, enable, invokeTool | — | — |

## Service workers

`Network.setBypassServiceWorker` lets a debugging session send page
requests directly to the fixture server. Bypass stays in force for that
page while any attached session requests it. Detaching removes that
session’s request. Controlling service workers run before page `Fetch`
interception; unhandled fetches fall through to page routes, while
service-worker internal fetches stay outside page `Network` events and
page `Fetch` interception. Worker responses carry `fromServiceWorker` in
Network events. The [worker notes](docs/native.md#workers) describe the
supported fetch and registration behavior.

## HTTP challenges on local fixtures

Enable `Fetch` with `handleAuthRequests` and continue the matched
`Fetch.requestPaused` event. A Basic challenge from the fixture server
raises `Fetch.authRequired` with the same request ID. The intercepting
session can reply using `Fetch.continueWithAuth`. The [fixture test](test/playwright-features.mjs)
checks both hosts against Chromium. Default, cancellation and detach
deliver the original 401 response. A supplied answer retries this
request once, preserving its method and body. Goose does not cache the
answer for later requests or redirects. Proxy challenges, other schemes
and cross-origin fetches are outside this support.

## Remote target locations

`Target.setRemoteLocations` validates `locations` (`{ host, port }[]`)
and enforces the loopback-only loading policy (`127.0.0.1`, `localhost`,
`::1`); non-loopback hosts return an explicit error. Configured loopback
endpoints are polled via `/json/list` when target discovery is enabled,
surfacing discovered targets through `Target.getTargets`,
`Target.getTargetInfo`, `Target.targetCreated`,
`Target.targetInfoChanged` and `Target.targetDestroyed`. Replacing the
list or passing `[]` clears stale targets and stops polling; closing the
CDP client tears down only that connection’s remote locations.

## Debugger startup

With `Target.setAutoAttach` and `waitForDebuggerOnStart`, the browser
holds a new page’s first navigation or a dedicated worker’s first script
until each waiting client sends `Runtime.runIfWaitingForDebugger` or
detaches. A late auto-attaching client that arrives while startup is
still held also joins the pause. The pinned Chromium shell reports
`waitingForDebugger: false` to this late client. Goose keeps the extra
wait so that every opted-in client can finish setup. Clients arriving
after the first navigation see a running target on both.

`Target.setDiscoverTargets`, `Target.setAutoAttach` and
`Target.getTargets` honor CDP `TargetFilter` arrays and include
dedicated worker targets alongside pages. A filter uses its first
matching entry. An empty list selects nothing. With no explicit filter,
`getTargets` uses the calling session's discovery filter if one is set.
Changing that filter can announce additional targets. Previously announced
targets continue to receive updates until destruction or discovery stops.

The initial empty document
is available during setup. Clients can install bindings and scripts
before the requested document loads.

The [startup check](test/target-start.mjs) exercises two browser sessions,
target filters, early detach, late attachment during startup, and
dedicated workers with and without a pause. Run `node test/target-start.mjs`
for the native host, add `--node` for the Node adapter or use
`CHROMIUM=/path/to/chrome-headless-shell node test/target-start.mjs --chromium`
for the startup comparison. Full headless Chrome sometimes resumes after
the first client in this test.

`Page.bringToFront` and `Target.activateTarget` change the active tab in
a window. Background tabs retain their active element. The host updates
visibility and focus in the document and its child frames, including
when an emulating client disconnects. Window identifiers distinguish
separate headless windows. The bounds still describe a fixed viewport.
Run `CHROMIUM=/path/to/chrome node test/target-start.mjs --chromium --tabs`
with full Chrome for the tab comparison. The shell lacks a tab strip.
The [browser workflow](.github/workflows/browser-regressions.yml) uses
the pinned 159.0.8154.6 shell for debugger and worker startup checks.
It logs the runner's full Chrome version separately for tab activation,
focus and visibility.

### Asynchronous call stacks

After enabling `Runtime` or `Debugger`, call `setAsyncCallStackDepth` on
either domain. Both update the same setting. The page uses the largest
depth requested by any attached client. Set the depth to zero to release
a subscription. `Debugger.disable` and disconnect also release it.

Warnings, errors, traces, exceptions and `Debugger.paused` events can
include the scheduling stack across timers, `Promise.then`, `async`/`await`,
`queueMicrotask`, `fetch`, `postMessage` and same-process cross-frame
callbacks, on both pages and dedicated workers. Ordinary console logs
keep the current stack. The [asynchronous stack checks](test/playwright-features.mjs)
verify timer, promise, `await`, microtask, `fetch` and cross-frame chains
against Chromium. Goose keeps at most 512 scheduling records per engine,
ten frames per record and 32 parent links per report. Older or oversized
stacks can be omitted.

## Accessibility snapshots

The [accessibility check](test/playwright-features.mjs) compares all six
tree queries with Chromium. Reads reflect the current DOM, including
labels, descriptions, form values and checked states. Use a frame ID for
a child document. Node identifiers remain stable within the document.

Enable the domain before navigation to receive `loadComplete` with
the new root. Reading the root, children or a node with its ancestors
subscribes that client to `nodesUpdated` for the returned nodes. A full
snapshot alone leaves descendants unwatched. Disable the domain to
release the subscription. Clients receive batches after page commands,
so intermediate states within a command can be skipped.

Labels and descriptions follow both ID references and explicit element
references, including hidden labels. A detached target returns an ignored
node for a partial tree query. Button names include literal text from
`::before` and `::after`. The tree follows DOM order even when flex items
have a different visual order.

Complex relationships, generated text boxes and layout-based reading
order remain incomplete. `Document.prototype.ariaNotify` and
`Element.prototype.ariaNotify` deliver announcements for active
documents and connected elements as `Kitesurf.ariaNotification` events
(`{frameId, backendDOMNodeId, announcement, priority}`) to sessions with
`Accessibility` enabled, preserving priority (`normal` or `high`) and
repeated messages while ignoring disconnected elements. Standard
`Accessibility.loadComplete` and `Accessibility.nodesUpdated`
subscriptions are unaffected. These snapshots cannot establish
accessibility conformance.

## Console and network history

Enabling `Runtime` replays console messages and enabling `Log` replays
network failures, including HTTP errors. Each domain has its own clear
command, `Runtime.discardConsoleEntries` or `Log.clear`. History is shared
by clients of a page and resets on main document commit. Together the
two domains keep at most 200 messages and 131,072 UTF-16 units of
serialized event parameters. Messages over 65,536 units go to live
subscribers only. Console calls retain argument types and object previews.
Object handles depend on the originating execution context and their
object group. Error previews include own properties such as `name`, even
when the name is empty. Proxy previews inspect the target without running
its traps. Console events keep the format string as the first argument.
For example, `console.log("%i", Symbol())` sends a numeric `NaN` as the
second argument, while `console.dirxml` leaves formatting to the client.

The [WPT driver](test/wpt-testdriver.patch) adapts CDP console events to
the current window’s `log.entryAdded` test hook. It supports the console
fixtures’ subscriptions and text formatting. The browser does not expose
a WebDriver BiDi endpoint.

The [replay check](test/playwright-features.mjs) verifies messages before,
during and after a subscription against Chromium.

Enable `Log` before calling `Log.startViolationsReport`. Per-client
thresholds in milliseconds select event listeners (`handler`), timeouts
and intervals (`recurringHandler`), forced layouts (`longLayout`) and
timers or queued tasks (`longTask`). Reports go to live subscribers.
A subscription follows the page through navigation and ends on
`Log.stopViolationsReport`, `Log.disable` or disconnect. Timings cover
a subset of browser tasks. Parser blocking, blocked events and
discouraged API warnings are unavailable. The [two-client check](test/playwright-features.mjs)
exercises listeners and both timer types before and after navigation.

## Fonts and viewport variables

`CSS.getPlatformFontsForNode` walks painted text fragments for a text
node or the first two levels under the requested element. It counts
glyphs by selected face, including fallback, and reads family and
PostScript names from the font. A face without a usable name table
may have empty names. Hidden text contributes no glyphs.

`CSS.getEnvironmentVariables` uses the same desktop values as CSS
`env()`. Insets for the safe area and keyboard are zero and the
preferred text scale is one. The browser does not emulate a cutout
or a software keyboard.

## Searching and editing the DOM

`DOM.performSearch` searches text, tag and attribute names, attribute values,
CSS selectors and XPath across frames, including open and closed shadow roots
and `<template>` contents. Use `DOM.getSearchResults` with a half-open range,
then `DOM.discardSearchResults` when done. A search snapshots the matching
nodes. An element can still be retrieved after it stops matching. Search
handles belong to one client and expire on navigation.

While `DOM` is enabled, live DOM mutations (`DOM.childNodeInserted`,
`DOM.childNodeRemoved`, `DOM.childNodeCountUpdated`, `DOM.attributeModified`,
`DOM.attributeRemoved`, `DOM.characterDataModified`, `DOM.shadowRootPushed`
and `DOM.inlineStyleInvalidated`) are delivered per session for nodes already
pushed to that client. Removing an exposed ancestor ends mutation
notifications for its exposed subtree, including shadow roots and
template contents. The client can inspect the nodes again after insertion.
`DOM.getDocument`, `DOM.describeNode` and
`DOM.getFlattenedDocument` honor `pierce` and `depth`, reporting `open` and
`closed` `shadowRootType`, `templateContent`, `contentDocument`, `documentURL`,
`baseURL` and generated `pseudoElements`. `DOM.setInspectedNode` (`$0`–`$4`)
clears stale entries on navigation and `DOM.disable`.

`DOM.markUndoableState` starts a group of inspector edits. `DOM.undo` and
`DOM.redo` replay the group, including changes to attributes and character
data, removals and moves within a document. Undo restores the original
node and its listeners. A new edit drops the redo history. The history
does not include changes made by page scripts. The [browser checks](test/playwright-features.mjs)
exercise search ranges, frames, live mutations, shadow traversal, grouped edits
and collection.

## Highlighting elements

Enable `DOM`, then `Overlay`. `DOM.highlightNode` and `Overlay.highlightNode`
accept a node handle and a `highlightConfig` with content, padding, border and
margin colors. `Overlay.highlightQuad`, `Overlay.highlightRect` and
`Overlay.highlightFrame` highlight arbitrary quads, rectangles and frames.
`DOM.getBoxModel` and `DOM.getContentQuads` return four transformed corners
as eight coordinates in layout viewport CSS pixels. Frame offsets are
already included. `Overlay.getHighlightObjectForTest` returns paths in visual
viewport coordinates. It subtracts the visual viewport offset and applies
page scale. Use `hideHighlight` in either domain to remove an active highlight.

Ordinary screenshots and screencasts omit inspector paint, and capturing with
`includeOverlay: true` invalidates partial-raster framebuffer reuse so overlay
pixels never leak into subsequent ordinary captures. Highlights follow
viewport scrolling, zoom, CSS transforms and frame offsets; tooltips and
rulers are omitted.

## Node creation traces

Send `DOM.setNodeStackTracesEnabled` with `enable: true` before the
script runs. `DOM.getNodeStackTraces` takes a `nodeId` and returns
`creation.callFrames` when the requesting session was tracing at
creation time. Turning tracing off keeps existing results until DOM
inspection ends. The stack uses the VM’s ten-frame limit and reports
script ID `0`. It includes function names and zero-based source locations.

## Computed style changes

`CSS.trackComputedStyleUpdates` watches property and value pairs on
elements returned to that session through DOM queries and tree requests.
A node enters the next batch if a computed value changes to or from
a watched value. `CSS.takeComputedStyleUpdates` waits for a batch.
Stopping tracking resolves a pending request with an empty list.
`CSS.trackComputedStyleUpdatesForNode` watches one element and emits
`CSS.computedStyleUpdated` with a 50 ms throttle.

The page compares snapshots when rendering state settles. Changes
reversed within one script may be coalesced. Cost grows with the number
of observed elements and properties. [The test](test/playwright-features.mjs)
checks inherited values, independent sessions and pending requests.

## Stylesheet sources

Enable `DOM` and `CSS`, listen for `CSS.styleSheetAdded`, then send
`CSS.getStyleSheetText` with the header’s `styleSheetId`. Inspection tracks
inline `<style>`, linked `<link>`, `@import`, constructed (`adoptedStyleSheets`),
shadow-root and inspector-created stylesheets while a client is listening.
Editing rules via CSSOM on an inline sheet emits `CSS.styleSheetChanged` while
preserving the original source text; replacing a constructed sheet with
`replaceSync` updates its inspected text and emits `CSS.styleSheetChanged`.
Replacing an inline `<style>` element’s `textContent` retires the old ID.
Imported rules precede their importing sheet in a source-order tie. Changing
the order of `adoptedStyleSheets` changes the matching order even when the
same sheets and IDs remain registered. Read ranges against the text of the
individual sheet identified by the rule. Lines and columns start at zero.

`CSS.getMatchedStylesForNode` reports user-agent, author and inspector rules
in native cascade order (origin, shadow scoping, `@layer`, specificity,
`@scope` proximity and source order) with `SourceRange` offsets,
`shorthandEntries`, matching selector indices, `media`, `supports`,
`containerQueries`, `scopes`, `layers`, `nestingSelectors`, `pseudoElements`,
`inlineStyle` and flat-tree `inherited` entries. Live edits are supported via
`CSS.setStyleTexts`, `CSS.setStyleSheetText`, `CSS.setRuleSelector`,
`CSS.addRule`, `CSS.createStyleSheet` and `CSS.forcePseudoState`. The
[inspector checks](test/playwright-features.mjs) verify both hosts against
Chromium.

### Local inspector coverage for #98

The [browser workflow](.github/workflows/browser-regressions.yml) runs
these checks on the Node and native hosts and Chromium 159.0.8154.6.
The table includes Goose extensions outside the pinned command list above.

| Commands and options | Coverage and limits |
| --- | --- |
| `DOM.getDocument`, `DOM.getFlattenedDocument`, `DOM.describeNode` with `depth` and `pierce`, `DOM.pushNodesByBackendIdsToFrontend` with `backendNodeIds` | Check identity in the document, a local frame and a shadow tree. `inspectorDomMutations`, `inspectorDetachedSubtree` and `nodeTraces` check creation, edits, subtree removal and selection cleanup on navigation. `DOM.copyTo` and `DOM.setOuterHTML` are unsupported. |
| `CSS.getMatchedStylesForNode` with `nodeId`, `CSS.getStyleSheetText` with `styleSheetId`, `CSS.setStyleTexts` with `edits` containing ID, range and text | `inspectorCssFull`, `inspectorSourceRanges`, `inspectorLiveCascadeComparison` and `styleSources` check the matched rules, shorthand expansion and live edits. The fixtures use local authored sources. `CSS.getMediaQueries` and `CSS.setMediaText` are unsupported. |
| `CSS.trackComputedStyleUpdatesForNode` with `nodeId`, `Overlay.highlightNode` and `Overlay.getHighlightObjectForTest` | `styleTracking`, `domHighlight`, `inspectorGeometryAndOverlay` and [`inspectorViewport`](test/inspector-viewport.mjs) check updates, rotation, scroll, a width change and 2× zoom. The test object supplies box paths. It omits detailed element information, grid overlays and rulers. `Overlay.setShowViewportSizeOnResize` is acknowledged without effect. |
| `Page.captureScreenshot` and `Page.startScreencast` with `format: "png"` | While a highlight is active the ordinary screenshot and screencast must match an unmarked image. Only Goose uses the opt-in `includeOverlay` extension. It paints the requesting session’s highlight. |

## Compiled scripts

Enable `Runtime` before using `Runtime.compileScript`. With
`persistScript: false`, the client can check syntax without running the
script. With persistence enabled, `Runtime.runScript` consumes the ID
even if execution throws. IDs belong to one client session and document.
Disabling Runtime clears the session’s pending IDs. Bytecode still lives
in the engine’s template storage for the lifetime of the process.

The [compiledScripts check](test/playwright-features.mjs) covers exceptions,
promise results, session boundaries, navigation and writes to isolated
global objects. Use the same execution context for compilation and
execution. Each named isolated world (`Page.createIsolatedWorld` /
`Page.addScriptToEvaluateOnNewDocument` with `worldName`) owns its own
global overlay, global lexical environment, DOM node expando table and
`Runtime.addBinding` registrations.

For `returnByValue`, the protocol serializer ignores page-defined
`toJSON` methods. Scripts calling `JSON.stringify` still use those methods.
A result can contain 297 nested arrays or objects. A deeper result fails
with `Object reference chain is too long`. If both reactions of a pending
`awaitPromise` request become unreachable, collection ends the request
with `Promise was collected`. The [protocolValues check](test/playwright-features.mjs)
keeps a second resolver alive through collection and verifies that it can
still complete its request.

## Pausing JavaScript

Enable `Debugger` before running the script (on a page or dedicated worker).
`debugger` statements, line breakpoints (`Debugger.setBreakpointByUrl`,
`Debugger.setBreakpoint`, `Debugger.removeBreakpoint`,
`Debugger.getPossibleBreakpoints`, conditional breakpoints),
`Debugger.pause`, stepping (`Debugger.stepInto`, `Debugger.stepOver`,
`Debugger.stepOut`, `Debugger.continueToLocation`) and exceptions
(including explicit `Promise.reject` / executor `reject` calls) suspend
the engine and emit `Debugger.paused` with live `scopeChain`, remote
`this` / `exception` objects, `hitBreakpoints` and `asyncStackTrace`.

For a URL breakpoint, specify exactly one of `url`, `urlRegex` and
`scriptHash` along with a zero-based `lineNumber`. The optional
`columnNumber` defaults to zero. Within a session the same selector and
position cannot be registered twice, even with different conditions.
Two sessions can use different conditions at the same location. Each
receives only its own matching IDs in `hitBreakpoints` and can remove
only its own breakpoints.

While paused, clients can inspect scopes and live objects via
`Runtime.getProperties`, `Runtime.callFunctionOn`, `Runtime.releaseObject`,
`Debugger.evaluateOnCallFrame` and `Debugger.setVariableValue`, install or
remove breakpoints, or resume/step. Enabling `Debugger` on a second
session while already paused attaches it to the active stop; disconnecting
the last paused client releases the engine. Top-level `Runtime.evaluate`,
`Runtime.runScript`, `Runtime.compileScript` and `Runtime.awaitPromise`
remain rejected on the paused process until resumed.

Use `setBreakpointsActive` for breakpoints and `debugger` statements,
`setPauseOnExceptions` for caught, uncaught or all exceptions, and
`setSkipAllPauses` to suppress both. `setBlackboxPatterns` (including
`skipAnonymous`) and `setBlackboxedRanges` skip matching frames both on
pauses and while stepping. The [debugger tests](test/playwright-features.mjs)
verify breakpoints, stepping, live scopes, `evaluateOnCallFrame`,
`setVariableValue`, blackboxing, worker debugging, multi-client detach
and promise rejections against Chromium. The two-client
[breakpoint check](test/browser-contracts.mjs) verifies that the second
client can still read a local after the first detaches. Detaching the
last debugger lets the caller finish without an explicit resume.

Goose reports up to 64 synchronous frames. Promise rejection classification
uses handlers already attached when the throw or `reject` call occurs.

## Script sources

Enable `Debugger` to receive `Debugger.scriptParsed` and
`Debugger.scriptFailedToParse`. Use the reported `scriptId` with
`Debugger.getScriptSource`. Stack traces in `Runtime.consoleAPICalled`,
`Runtime.exceptionThrown`, `DOM.getNodeStackTraces` and `Debugger.paused`
report matching script IDs. The [source retrieval tests](test/playwright-features.mjs)
verify classic scripts, ES modules, dynamic `eval` / `new Function`,
dedicated worker scripts (including `importScripts`), `scriptFailedToParse`,
SHA-256 digests, UTF-16 lengths, session behavior and navigation against
Chromium.

The [script identity check](test/debugger-scripts.mjs) evaluates the same
source in a local frame and its parent, checks a parse failure and follows
a fetch callback across a frame message. It repeats the evaluation after
navigation. Each context gets a distinct script ID. For a script with
multiple standalone `//# sourceURL=` directives, the host uses the last
label in the final 512 UTF-16 units and reports `hasSourceURL`. These
labels affect debugger metadata only. A worker and its `importScripts`
dependency retain their own source text and zero-based positions.
The import comparison uses a same-origin loopback worker. Standalone
`data:` workers support startup and manual attachment. Their opaque
origin is not a usable base for Goose's `importScripts` loader, so a
helper URL can fail to resolve before any script notification.

Each document or worker keeps up to 128 recent scripts and modules for
late attachment, up to 1,048,576 UTF-16 units total. While attached, the
host also reports dynamic `eval`/`Function` scripts, parse failures,
Runtime evaluations, function calls and persisted compilations. The host
keeps at most 256 records and 2,097,152 units per target. Sources larger
than 1,048,576 units are omitted. Navigation drops the old document’s
records. Inline start columns are approximate.

## Heap measurements

`Runtime.getHeapUsage` measures logical storage in the main page VM.
`totalSize` sums object and string slots, property and accessor records,
elements, environments, map entries, constants, code, source, UTF-16
text and byte buffers. `usedSize` subtracts reusable object and string
slots. `backingStorageSize` reports byte buffers, already included in
the total. The estimate excludes allocator capacity, lookup tables,
the host and painting. Use process tree PSS for physical memory.
`HeapProfiler.collectGarbage` requests collection between script calls.

`Kitesurf.getMemoryStats` reports the same sizes plus DOM node counts,
text and pixel bytes, collections and peak logical bytes.
`liveRealms` counts live page realms. `realmSlots` includes reusable
slots in the same engine.
`imageSlots` and `cssImageSlots` count allocated records, including
reusable slots. `activeImages` counts decoded images and canvases,
while `activeCSSImages` counts CSS image requests still tracked.
`inlineStyles` counts cached inline declaration blocks and `declarations`
counts individual declarations in the shared stylesheet and inline store.
These counts can include stale entries until collection or cache eviction.
`resetPeak` returns the previous peak and restarts sampling. The peak
is sampled at command boundaries. The native engine has no Wasm runtime
footprint to report. Separate frame processes appear under `frames`.
The browser-wide total counts each shared process once.

`Kitesurf.boaForceCollect` runs the Goose collector and returns
`beforeBytes` and `afterBytes`. Both extensions take an optional
`targetId`. Omitting it returns a `byTarget` report.

## Runtime bindings

A named binding follows its execution context across navigation. A binding
registered by numeric context ID ends with that document. The session that
registered a callback receives its events while Runtime is enabled. Removing
a binding stops event delivery and leaves the function in the current page.
The [context binding test](test/playwright-features.mjs) checks the callback
IDs, navigation and removal. Within a session, one registration per name is
supported per world. The [isolatedWorlds check](test/playwright-features.mjs)
verifies that two named worlds keep separate bindings and globals.

## Custom object previews

Enable `Runtime.setCustomObjectFormatterEnabled` in the session that
should run the page’s `devtoolsFormatters`. Request `generatePreview`
when evaluating expressions, reading properties, calling functions or
waiting for a promise. Console events request previews automatically.
Nested objects have their own handles. To expand a body, call the
function identified by `customPreview.bodyGetterId`. Release the object
group to discard the handles together.

The [preview check](test/playwright-features.mjs) compares two simultaneous
clients with Chromium. A throwing formatter leaves the ordinary object
available. Formatting stops at repeated object references along a path,
20 nested previews, 100 levels of JSONML or 1,048,576 UTF-16 units per
header. Error reporting and isolated world behavior can differ from
Chromium.

## Inspector behavior

`DOM.setInspectedNode` records five selections per session. Evaluations
with `includeCommandLineAPI` can read them as `$0` through `$4`, newest
first. Page bindings take precedence. A selection from a different
document yields `undefined`, including after navigation. Other
DevTools console shortcuts are outside this command.

The [inspection check](test/playwright-features.mjs) compares child node
events, flattened tree order, element paths, hit testing, backend IDs and
live CSS values with Chromium. The host translates node IDs across frames
and sends document updates on main-frame navigation. Path inspection
handles ordinary element children. Focused fixtures cover shadow-tree
inspection, authored shorthand and custom-property ranges, and live
attribute-change events. This is not a complete inventory of DOM mutations
or proof of precise ranges for every CSS grammar.

## Local request filters

`Kitesurf.setOutboundFilters` replaces the connection’s filters. Pass
`allowRequestPattern` or `rejectRequestPattern` for URL patterns and
`allowResourceTypes` or `rejectResourceTypes` for case-insensitive
resource type names. A rejection takes priority. Each nonempty allow
list must match. Send an empty object to clear the filters. An invalid
pattern leaves the previous settings in place.

The host checks HTTP requests, redirects, intercepted URL changes and
WebSocket connections. The [local loading policy](docs/loading-policy.md)
still applies. Patterns support literals, groups, character classes,
alternatives, anchors, word boundaries and bounded or unbounded repeats.
They exclude lookaround, named groups and backreferences. Each side
accepts up to 32 patterns of 500 characters each. A finite repeat
cannot exceed 1,000. The matcher limits expansion to 8,192 steps.

## Storage behavior

Use `Kitesurf.setStorageState` to replace cookies and local storage
from a Playwright `storageState` fixture. An optional `browserContextId`
selects the context. Omitting it selects the default. Existing pages
receive the replacement, including an empty state that clears both
stores. Session storage and IndexedDB are unchanged. The importer
checks all entries before applying the batch. It accepts up to 10,000
cookies, 1,000 origins and 5,242,880 UTF-16 units of keys and values
per origin. See the [context isolation checks](test/playwright-features.mjs).

The host keeps local storage per origin and browser context. Session
storage also belongs to one tab. Page writes send individual changes to
the host. Other same-origin documents receive storage events. Enabled
CDP sessions receive add, update, remove and clear notifications.

DOMStorage accepts a security origin or an unpartitioned origin storage
key for a frame in the page. `Storage.clearDataForOrigin` and
`Storage.clearDataForStorageKey` accept `cookies`, `local_storage`,
`indexeddb`, `service_workers`, `cache_storage` and `all`. Use `cache_storage`
to clear the Cache API across that origin's partitions, or `Network.clearBrowserCache`
to clear the HTTP cache. Only `all` clears both here. Session storage stays with its tab.

IndexedDB data lives in memory for the lifetime of the browser context.
Same-origin tabs in that context share committed writes across reloads.
Clearing IndexedDB for an origin leaves other origins and browser
contexts intact. The host does not implement partitioned storage keys
or persistent profiles. See the [storage, frame and context checks](test/playwright-features.mjs).

## Screencast behavior

A page has one recording session. Starting a new one replaces it. The host
encodes the current viewport as JPEG or PNG and scales it down to fit
`maxWidth` and `maxHeight`. Each `Page.screencastFrame` event carries
the current scroll offset and an ID. The client sends that ID back as
`sessionId` in `Page.screencastFrameAck` on the same CDP session.

The host waits for that acknowledgement before sampling another frame.
It skips identical frames, backs off on static pages and stops on
`Page.stopScreencast`, session detach, crash or close. Sampling uses
a timer with a nominal 16 ms interval multiplied by `everyNthFrame`.
It can miss intermediate states. There is no compositor presentation
clock or support for multiple unacknowledged frames.

WebMCP coordinates `document.modelContext` registrations across all
frames within a browsing-context tree (respecting `Permissions-Policy`,
`<iframe allow="tools ...">`, `exposedTo` / `fromOrigins` origin
filtering, and opaque-origin isolation) and forwards tool updates from
each frame to subscribed CDP sessions. Only the calling session can
cancel an invocation. Navigation, detachment, or pre-submission removal
of a declarative form settles or cancels pending calls once with
`AbortError` and fires `toolcancel`. The feature test runs against
Chromium with `--enable-features=WebMCP`. It checks structured output,
registration changes, cancellation and re-registration after navigation.
Cross-navigation `resumeTool` tokens, stack traces, persistent tool IDs
and insecure or frameless document contexts remain outside this subset.

Input composition supports replacement, selection, cancellation and commit
in editable input and textarea controls. Rich text composition is outside
this subset. Synthetic scrolling delivers wheel deltas at the requested
coordinates and can repeat them. Each repeat sends one wheel delta
regardless of speed. CSS overscroll containment can stop chaining at an
edge. There is no elastic overscroll, momentum or fling simulation.
Input suppression ends when its session detaches. Direct text insertion
still works while events are suppressed.

For text drags, enable `Input.setInterceptDrags` before moving the
pressed mouse. A successful `dragstart` sends `Input.dragIntercepted`
with the text items and allowed operations. Use `Input.dispatchDragEvent`
to send `dragEnter`, any `dragOver` updates and either `drop` or
`dragCancel`. Without interception, Goose routes mouse drags itself.

The destination frame sees the formats while hovering and gets the text
on drop if its `dragover` handler accepts an operation allowed by the
source. The source receives the final effect in `dragend`. Cancelling
ends the drag with effect `none`. Use a page `drop` handler to insert
text. Automatic editing, native file drags and drag images are unsupported.

`Input.synthesizePinchGesture` uses a desktop wheel gesture by default.
A page can cancel the gesture. Zoom ranges from 1× to 4× around the
requested anchor. Visible viewport metrics, input coordinates, PNGs
and screencasts follow the new scale. The layout viewport keeps its
size. `Emulation.setPageScaleFactor` also accepts an absolute scale.
The touch source sends two contacts to page handlers without desktop
zoom. Intermediate frames, speed control and mobile viewport rules
are outside this subset.

`Input.dispatchTouchEvent` accepts individual contacts and batches. The
engine tracks each identifier and its original hit target through movement,
release and cancellation. A single contact can scroll or tap. Moving
two contacts apart or together can zoom the visual viewport after the
30 CSS pixel threshold. This raw touch path differs from the touch source
of `Input.synthesizePinchGesture` described above. After a pan or pinch,
`Page.getLayoutMetrics` and subsequent input use the new visible corner.

[Script emulation](test/playwright-features.mjs) covers parser scripts,
dynamic script elements, inline event attributes, noscript markup and
the scripting media query. Automation can still evaluate expressions.
The setting does not suspend existing timers or worker execution.

`Emulation.setEmulatedMedia` updates the active media type and media
features (`prefers-color-scheme`, `prefers-reduced-motion`,
`prefers-contrast`, `forced-colors`, `prefers-reduced-transparency` and
`inverted-colors`) across the page, its child frames and subsequent
reloads, dispatching `MediaQueryList` `change` events on the next frame
and resetting when the emulating session detaches. Each call replaces
that session’s media override snapshot. Forced colors updates media
queries without rewriting page color declarations.

`Network.setCacheDisabled` bypasses completed image entries and asks for
fresh responses on default HTTP requests while the session has Network
enabled. Disabling Network or detaching clears that session’s override.
`Network.clearBrowserCache` evicts HTTP responses and decoded URL entries
across the context. Live images keep their pixels. Each browser context
has its own in-memory [HTTP cache](host/network.mjs). Tabs and reloads
can reuse entries until eviction, clearing or context teardown. The cache
holds up to 256 entries and 32 MiB of response bodies, with a 4 MiB limit
per body. These limits exclude headers, decoded images and other overhead.
There is no persistent HTTP disk cache.

The [Cache API](src/web/5-z-navigator.js) stores its own copies of
requests and responses. A stored request has an independent abort signal.
The [host store](host/cache-store.mjs) shares entries across reloads, tabs and
workers with the same origin and top-level site in one browser context.
It uses the same site approximation as BroadcastChannel. Closing the context
discards the store. A standalone engine without a host keeps a local store.

The 32 MiB context budget counts encoded bodies, metadata and names.
An oversized write rejects with `QuotaExceededError` and leaves prior entries
intact. Deleting a name leaves open handles usable and charged until their
documents and workers exit. Opaque fetches retain only the filtered response.
Clearing or bypassing the HTTP cache leaves these script-managed entries intact.

The Kitesurf diagnostics report a connection ID, screencast status and
pending document, script, stylesheet, image or font requests. The pending
flag covers active requests across frames. It does not track work queued
by future timers. Screencast status includes the frame waiting for an
acknowledgment and the last capture failure.

## Choosing layout precision

`Kitesurf.getLayoutMode` reports the browser default, initially `full`.
Call `Kitesurf.setLayoutMode` with `{mode:"off"}` to estimate element
positions when extracting text or inspecting the DOM. A browser-wide
change updates existing pages and future tabs. Supply `targetId` to
either command to inspect or override one tab, including its frames.
The setting persists across navigations.

In `off` mode the engine still resolves styles. It approximates block and
inline positions with 16 px lines and 8 px characters. It ignores most
dimensions, transforms and complex layout. Hit testing uses the same
estimates. Switch back to `{mode:"full"}` before using exact geometry,
screenshots, screencasts or PDF output. Changing modes takes effect
without reloading the document.

## Tracking paint changes

Call `Kitesurf.markPaintDamage` before an interaction and
`Kitesurf.getPaintDamageSince` afterward. Both take an optional
`targetId` and default to the first tab. Each read starts a new interval
and returns up to 256 element IDs in `nodeIds`. Check `overflow` before
assuming that list is complete. Pass `excludeNodeId` to omit a control,
its descendants and its ancestors in the same document.

Tracking starts on the first mark or read for each document. The
diagnostic compares fingerprints of geometry, computed styles, text,
form state and image pixels. It samples completed layouts, captures
and reads. Changes reversed between samples can go unseen. A reported
element may be covered by another element. Use the screenshot for
pixel comparisons. The diagnostic runs independently of paint reuse.

## Renderer controls

`Kitesurf.getRendererInfo` reports the number of completed page captures,
including screencast frames, across the connection. Child images used for
compositing do not count as separate captures. The first capture sets
`active` and `initialRes` (in device pixels). The native renderer has no
Wasm heap, so `rendererWasmBytes` and `rendererWasmDeltaBytes` are null.

`partialFramesRendered` counts frames that reused the previous RGB buffer.
For eligible PNG captures with a solid background and flat animated layers,
the engine clears the rectangles touched by the old and new ink and
repaints intersecting layers in order. Other captures use a full repaint. Pass
`{enabled: false}` to `Kitesurf.setPartialRaster` to force full repaints.
Both paths may reuse cached shapes and source layers.

`Kitesurf.disposeRenderer` discards cached raster data and requests memory
trimming. It returns `{disposed: false}` if the renderer was already idle.
Counters persist. The next capture increments `relaunchCount`. The native
renderer runs in the page process, which stays open.

## Local page commands

`Kitesurf.getPageState` returns the document’s mutation sequence, scroll
position, URL and title. `Kitesurf.setControlValue` accepts a CDP node ID
and a value. A change fires trusted input and change events. The response
includes the final control value, which listeners may have changed.
Both methods default to the first page. Pass a target ID when using
multiple tabs. `Kitesurf.getSessionInfo` identifies this local connection.

Omitting a target ID on the following methods returns a result per page.

- `getNavigatePhases` measures elapsed milliseconds from navigation start
  to decoded response, DOMContentLoaded and load. The commit duration
  measures host work to replace the document and dispatch the load.
- `getFontFaces` lists the bundled and loaded page faces. Each face
  represents a fixed selection in the native font loader.
- `getSceneStats` reports the number and kinds of display list operations
  before rasterization. A single operation may paint several shapes.
- `getMemprofDump` includes the page engine’s heap counters and their
  changes since `resetMemprof` or startup. The baseline resets on
  navigation. Memory shared with other frames contributes to these
  counters. Allocation stacks are unavailable.

The diagnostic JSON reflects Goose’s native renderer and script engine.
Tools expecting Kitesurf’s internal Wasm statistics will need an adapter.
