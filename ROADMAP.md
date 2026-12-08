# Kitesurf replacement roadmap

The checked-in renderer starts locally and emits SVG or a fixed-size bitmap.
That is an engine milestone, not a finished headless browser.

- **Static rendering:** reference-test tree construction, cascade, inline and
  block layout, text metrics, images, scrolling, and paint order. Keep the
  deterministic native snapshot tests.
- **Local browsing:** load trusted local pages, resolve relative URLs, follow
  links, keep history, and expose deterministic navigation and screenshots.
- **Isolation and loading:** define origins, request and redirect policy,
  time/byte budgets, and process boundaries before enabling network input.
- **Page execution:** build the script/DOM and event integration against
  fixtures. Do not execute arbitrary sites until the isolation gates pass.
- **Kitesurf compatibility:** pin the upstream reference, inventory the
  public APIs and supported scenarios, and run equivalent end-to-end tests
  for navigation, evaluation, input and screenshots as applicable. Report
  unsupported APIs explicitly; a passing static demo is not completion.

All runtime changes use GooseW → Wasm → Wtime AOT. Publish only tested
changes. Keep the trusted local renderer usable as capabilities are added.
