# CDP command inventory

This inventory covers the 195 distinct method keys in the pinned
[Kitesurf CDP domain sources](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be/packages/engine/src/cdp)
and the two special browser commands, `Browser.getVersion` and
`Browser.close`. It excludes events, type declarations, generic fallbacks
and methods present only in Goose. The reference itself includes stubs.

The columns describe how the Goose host routes browser and page commands.
They come from a source review of the [browser](host/browser.mjs),
[page](host/page.mjs) and [engine](src/ks_page.goose) dispatchers.

- **Handler** covers 88 commands with a specific implementation or event subscription. Support can be partial.
- **Acknowledged** covers 28 commands that accept a request without the requested behavior, including domain switches without matching events.
- **Missing** covers 81 commands without an identified implementation. Clients should avoid relying on these methods.

For observed behavior see the [acceptance record](ROADMAP.md#acceptance-record).
For example, the host handles the offline flag in `Network.emulateNetworkConditionsByRule`
and only clears local storage in `Storage.clearDataForOrigin`.
`Runtime.runIfWaitingForDebugger` has an effect on worker sessions.
The table describes page sessions for that method. Browser dispatch handles
`Target.setAutoAttach` before the page fallback.

| Domain | Handler | Acknowledged | Missing |
| --- | --- | --- | --- |
| Accessibility | — | disable, enable | getAXNodeAndAncestors, getChildAXNodes, getFullAXTree, getPartialAXTree, getRootAXNode, queryAXTree |
| Browser | close, getVersion | — | — |
| CSS | — | disable, enable | getComputedStyleForNode, getEnvironmentVariables, getInlineStylesForNode, getMatchedStylesForNode, getPlatformFontsForNode, getStyleSheetText, takeComputedStyleUpdates, trackComputedStyleUpdates, trackComputedStyleUpdatesForNode |
| DOM | describeNode, focus, getAttributes, getBoxModel, getContentQuads, getDocument, getFrameOwner, getOuterHTML, querySelector, querySelectorAll, requestNode, resolveNode, scrollIntoViewIfNeeded | disable, enable | discardSearchResults, getFlattenedDocument, getNodeForLocation, hideHighlight, highlightNode, markUndoableState, pushNodeByPathToFrontend, pushNodesByBackendIdsToFrontend, redo, requestChildNodes, setInspectedNode, setNodeStackTracesEnabled, undo |
| DOMStorage | — | disable, enable | clear, getDOMStorageItems, removeDOMStorageItem, setDOMStorageItem |
| Debugger | — | disable, enable, setAsyncCallStackDepth, setSkipAllPauses | getScriptSource, setBlackboxPatterns, setBlackboxedRanges, setBreakpointsActive, setPauseOnExceptions |
| Emulation | setDeviceMetricsOverride, setEmulatedMedia, setUserAgentOverride | setScriptExecutionDisabled | — |
| Fetch | continueRequest, disable, enable, failRequest, fulfillRequest | — | continueWithAuth |
| Input | dispatchKeyEvent, dispatchMouseEvent, dispatchTouchEvent, insertText, synthesizeTapGesture | setIgnoreInputEvents | dispatchDragEvent, imeSetComposition, synthesizePinchGesture, synthesizeScrollGesture |
| Kitesurf | — | — | boaForceCollect, disposeRenderer, getConnectionInfo, getFontFaces, getLayoutMode, getMemoryStats, getMemprofDump, getNavigatePhases, getPageState, getPaintDamageSince, getRbiResources, getRendererInfo, getSceneHostManifest, getSceneResources, getSceneStats, getScreencastStatus, getSessionInfo, hasPendingCriticalResources, markPaintDamage, readSceneHost, recordScene, resetMemprof, sceneFrameAck, setControlValue, setLayoutMode, setOutboundFilters, setPartialRaster, setStorageState, startSceneStream, stopSceneStream |
| Log | — | clear, disable, enable, startViolationsReport | stopViolationsReport |
| Network | clearBrowserCookies, deleteCookies, disable, emulateNetworkConditionsByRule, enable, getAllCookies, getCookies, getResponseBody, setCookie, setCookies, setExtraHTTPHeaders, setUserAgentOverride | setBypassServiceWorker, setCacheDisabled | clearBrowserCache |
| Page | addScriptToEvaluateOnNewDocument, captureScreenshot, createIsolatedWorld, disable, enable, getFrameTree, getLayoutMetrics, getNavigationHistory, getResourceTree, handleJavaScriptDialog, navigate, navigateToHistoryEntry, printToPDF, reload, removeScriptToEvaluateOnNewDocument, screencastFrameAck, setBypassCSP, setDocumentContent, setInterceptFileChooserDialog, setLifecycleEventsEnabled, startScreencast, stopLoading, stopScreencast | bringToFront | — |
| Runtime | addBinding, callFunctionOn, disable, enable, evaluate, getProperties, releaseObject, releaseObjectGroup, removeBinding | discardConsoleEntries, runIfWaitingForDebugger, setAsyncCallStackDepth | compileScript, getHeapUsage, runScript, setCustomObjectFormatterEnabled |
| Storage | clearCookies, clearDataForOrigin, getCookies, setCookies | — | clearDataForStorageKey |
| Target | attachToBrowserTarget, attachToTarget, closeTarget, createBrowserContext, createTarget, detachFromTarget, disposeBrowserContext, getBrowserContexts, getTargetInfo, getTargets, setAutoAttach, setDiscoverTargets | activateTarget, setRemoteLocations | — |
| WebMCP | — | disable, enable | cancelInvocation, invokeTool |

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
