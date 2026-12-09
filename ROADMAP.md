# Kitesurf replacement roadmap

The checked-in renderer starts locally and emits SVG or a fixed-size bitmap.
That is an engine milestone, not a finished headless browser.

- **Static rendering:** reference-test tree construction, cascade, inline and
  block layout, text metrics, images, scrolling, and paint order. Keep the
  deterministic native snapshot tests.
- **Local browsing (first slice complete):** bounded in-memory bundle sessions
  with ID-based link following, relative paths, back/forward, and deterministic
  final PNG and PPM screenshots. The live pipe protocol supports repeated
  navigation, title reads, simple selector-based text queries, and screenshots
  in one process. Plain text inputs support read, fill, and snapshots with
  the new value. One explicit local POST form shape reports a length-framed
  intent on button activation; nothing is sent. Form events, richer selectors,
  and transport-level compatibility are still open.
- **Isolation and loading:** define origins, request and redirect policy,
  time/byte budgets, and process boundaries before enabling network input.
- **Page execution:** build the script/DOM and event integration against
  fixtures. Do not execute arbitrary sites until the isolation gates pass.
- **Kitesurf compatibility:** use [upstream commit 7c050cb](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be) as the reference. Inventory the
  public APIs and supported scenarios, and run equivalent end-to-end tests
  for navigation, evaluation, input and screenshots as applicable. Report
  unsupported APIs explicitly; a passing static demo is not completion.

All runtime changes use GooseW → Wasm → Wtime AOT. Publish only tested
changes. Keep the trusted local renderer usable as capabilities are added.


## First upstream browser acceptance test

Use the [upstream todo fixture and suites](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be/docker/examples)
at the pinned revision in isolated local test infrastructure, not a moving
Docker tag. Through a CDP client, navigate, verify the seeded tasks and count,
fill the labeled input, submit one POST, verify the newly visible third task
and cleared input, and capture PNG screenshots. Upstream's screenshot case
covers the seeded state; also capture the post-submit state. This is one
working browser flow, not complete upstream or Chromium parity. The separate
PDF and broader CDP cases must be tracked separately. Not yet passing.

## Page execution: trusted-script slice

An opt-in fixture mode parses a bounded inline JavaScript syntax subset:
leaf text assignment, string concatenation, and explicit button click
listeners. It now inserts list-item nodes with literal text, reads direct
child counts, and reads or clears a text input. A changed script changes
native screenshots without host text writes; default sessions and no-script
controls remain inert. The callback implementation is narrow and synchronous.
Explicit and default browser form-submit buttons now dispatch a synchronous
submit listener; preventDefault suppresses the fallback POST proposal.
The separate offline API serves the upstream-shaped object contract on pipes:
stateless seed GET, and one 201 object for a JSON title POST. Opt-in trusted
inline fetch now consumes real broker replies and runs page-owned DOM
callbacks. Tests relay bytes only, verify delayed updates, exact PNGs, a
changed-source control, an inert no-script control, and exactly two POSTs.
Explicit root/relative classic script sources now resolve to separate bounded
script frames, with no external I/O. The offline broker test also runs from
a separate script resource. The narrow lexical/async subset now runs the
pinned HTML and JavaScript unchanged in the offline test. The next acceptance
gate is real browser-client compatibility: inventory the exact CDP methods
used by the pinned client and implement the bounded endpoint and isolation
needed to test them. CDN loading and arbitrary sites remain disabled.

## Loading and execution gates

A test-only Goose broker now implements the seeded todo route on local pipes.
The renderer's actual button intent drives one state change in the broker.
The test host consumes the real broker reply, sets leaf text for the third
task and count, clears the input, then verifies exact before and after PNGs.
The commands are explicit host calls: the page does not run its own script
and neither process opens a network connection. This is an offline
integration test, not the upstream HTTP, CDP, or scripting acceptance test.

A `post` frame is an untrusted request *proposal*, not authorization to
transmit it. A future host broker should match a fixed synthetic origin,
canonical path and method against an explicit fixture table before looking at
the body. Reject redirects, ambiguous paths, unsupported body formats and
out-of-budget requests. Never derive host destinations from embedded HTML.
Keep the renderer on inherited pipes only with an empty environment and
verified no filesystem or network access; apply process, wall time and
output budgets outside the guest. The current trusted-bundle CLI is not that
isolation boundary. Test the broker and OS boundary separately before adding
live loading or arbitrary script execution.


## Client protocol checkpoints

The offline fixture now exercises actual CDP JSON commands for one target,
flat sessions, a synthetic page, and a base64 PNG. The native test checks the
image against independently rendered pixels. Read-only DOM commands now
report and query the parsed tree that produces the screenshot, with scoped
document-order matches and navigation invalidation. The separate opt-in
scripted protocol fixture now runs the unchanged pinned todo HTML and JS.
It exposes the page's actual list, count and input state to a native
protocol test before and after the broker replies. It uses fixture-only
commands for input and offline request relay, not real browsers' input
dispatch or HTTP transport.

- The pinned Playwright 1.65.1 example connects via WebSocket, reuses the
  default context, opens and closes one page per test, and clears cookies.
  Its flow uses navigation, title, role and label queries, aggregate and
  last-item locators, input fill/click, and screenshot capture.
- The pinned Puppeteer 25.17.0 example also needs query/evaluation handles,
  wait-for-function, keyboard and pointer input, PNG and inline
  `Page.printToPDF`. It does not use PDF streaming in the upstream suite.
- Next: collect the clients' exact startup and interaction messages against
  a reference, then implement the needed method/event sequence. Integrate
  existing page state rather than teaching the protocol layer the todo
  example. Keep the synthetic fixture socket and renderer offline until
  isolation and allowlist tests pass.
