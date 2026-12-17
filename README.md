# Goose Surf

Test local web apps, take screenshots and generate PDFs with Playwright or
Puppeteer. Goose Surf is a small headless browser for Linux. It runs your
JavaScript and renders pages without a Chromium install.

**Use trusted local pages only.** The native host connects to loopback.
Independent review for public browsing is still pending.

[Get started](#get-started) · [Download alpha 2 for Linux x64](https://github.com/mewhhaha/goose-surf/releases/tag/v0.1.0-alpha.2) · [Test results and known gaps](docs/releases/v0.1.0-alpha.2/README.md)

## Benchmark highlights

<!-- benchmarks:highlights -->

Against saved Chromium and Kitesurf results, Goose Surf was fastest on **24 of 24 local tasks** and used the least
memory on **all 24**.
The [Linux x64 runtime](ROADMAP.md#distribution-size) takes **13.53 MiB** on disk,
compared with 280.23 MiB for Chromium’s headless shell and 272.49 MiB for
Kitesurf with `workerd`. Including linked libraries brings Goose Surf to 104.15 MiB.

Goose Surf `464591e` was measured on 2026-12-17.
Chromium and Kitesurf use saved results from 2026-12-16 (`c930beb`).
The median one-minute system load before each task was 9.1 for Goose Surf and 50.6 for the saved trials. Differences in load can affect timing.
Each chart shows the median of 12 trials in an open browser. Lower is better.

### Render a 500-row page and capture a PNG in 16.31 ms

JavaScript built the rows, changed the first row’s height 20 times and read
the layout after each change. The timer stopped when Playwright received
the 1280 × 800 PNG.

![Page load, updates and PNG capture in milliseconds. Goose Surf 16.31, Chromium 175.10, Kitesurf 611.39.](docs/charts/page-time.svg)

The chart uses saved reference trials. In a separate [rotating comparison](docs/local-workloads.json) of the same task, Goose Surf took **24.89 ms**, Chromium 75.11 ms and Kitesurf 301.85 ms. All three ran on the same busy machine, with 12 trials each.

[Starting a fresh browser](docs/benchmarks.md#starting-a-fresh-browser) and running the same task
took **36.85 ms** in Goose Surf and 508.21 ms in Chromium.
We excluded Kitesurf because its endpoint was already running.

### 27.25 MiB of memory after the screenshot

Goose Surf used **86% less memory than Chromium** on this page.
We measured proportional set size (PSS) across browser processes, counting
each process’s share of shared memory.

![Browser process tree memory in MiB. Goose Surf 27.25, Chromium 188.40, Kitesurf 578.65.](docs/charts/page-memory.svg)

### Update a canvas chart and capture the page in 1.75 ms

We moved one bar on a 1000 × 640 canvas and captured the full 1280 × 800 viewport.
Goose Surf reuses parts of the PNG where pixels haven’t changed.

![Draw a bar on a canvas and capture the page in milliseconds. Goose Surf 1.75, Chromium 78.30, Kitesurf 26.29.](docs/charts/canvas.svg)

### Capture an animation at a chosen time in 6.14 ms

We paused 48 moving boxes. Each measurement starts when we set the animation
time and ends when Playwright receives the PNG.

![Animation seek and PNG capture in milliseconds. Goose Surf 6.14, Chromium 112.59, Kitesurf 33.88.](docs/charts/animation.svg)

In a separate [live capture test](ROADMAP.md#live-capture-during-animation), Goose Surf
delivered **60.06 distinct images per second**, Chromium 59.60 and Kitesurf 62.57.

<!-- /benchmarks:highlights -->

[System load](docs/benchmarks.md#system-load-and-timing) can change the
rankings, especially when timings are close. At `4b41635` we repeated
[four tasks with all three browsers](docs/benchmarks.md#four-fresh-comparisons-at-4b41635)
and rotated which browser ran first. Goose Surf led all four on time and memory.

**What are we comparing against?** Web Platform Tests (WPT) supply
the expected results. Chromium is a second browser taking the same tests.
Each file counts once. A scripted test checks assertions. For a visual
test, each browser draws both the test and the reference page. WPT says
whether those two images should match or differ.

| [Selected rendering tests](ROADMAP.md#same-rendering-tests-in-both-browsers) | Goose Surf | Headless Chromium 159 |
| --- | ---: | ---: |
| Files passed | 2,765 / 2,808 | 2,414 / 2,808 |
| Files only this browser passed | 352 | 1 |

Both passed 2,413 files and both missed 42. Of the 352 files only
Goose passed, Chromium differed from the reference image in 208,
failed scripted assertions in 143 and timed out in one.

**How close is Goose to Chromium?** We also compare screenshots and
element positions directly. A shared pass can still look different. In [the first line-break case](docs/line-break-references.tsv),
both browsers matched their own reference exactly, yet their screenshots
differed at 2,600 pixels.

The [per-file results](docs/rendering-comparison.tsv) cover selected CSS,
SVG and canvas tests. The score tells you how many of those files passed.
It cannot predict how many websites will look the same in both browsers.
A feature with many tests carries more weight.
CSS Lists accounts for 90 of the 352 files only Goose passed. Two
examples show how the test environment matters.

- Both browsers placed a tab stop at 50 px. Different fonts shifted a
  square vertically by one pixel. With the same font, their geometry
  agreed at 11 font sizes.
- Both browsers failed a [canvas font test](ROADMAP.md#canvas-text-and-the-font-cache)
  on a fresh visit and passed after a previous page loaded the font.
  The totals keep the first attempt from the full run.

**How closely does Goose match Chromium?** In the WPT run, Goose passed
42 of [42 line-breaking tests](ROADMAP.md#comparing-line-breaks-directly)
and Chromium passed 14. In a separate side-by-side check, 267 of 330
characters had the same position and size in both browsers. All 42
pairs of screenshots had pixel differences. In [48 right-to-left layouts](ROADMAP.md#spaces-tabs-and-text-direction),
the two browsers agreed on which cells contained letters and how far
the text could scroll. In [85 alignment checks](ROADMAP.md#last-line-alignment-and-justification),
computed styles and character positions matched. Four text areas also
matched at all 32 caret positions.

For [line clamping](ROADMAP.md#line-clamping-and-ellipses), Goose passed
353 of 382 WPT files and Chromium passed 94. The suite includes
unprefixed `line-clamp`, which this Chromium build doesn't enable.
With `-webkit-line-clamp`, both browsers agreed on visible and scrollable
heights in all 11 states we checked.

Two more groups illustrate the difference. Both are separate from the
2,808 above. In [129 overflow and first-line tests](docs/text-overflow.tsv),
Goose passed all 129 and Chromium passed 79. In [164 ruby annotation
tests](docs/ruby-comparison.tsv), Goose passed 124 and Chromium passed 111.
Only three of [141 ruby screenshots](docs/ruby-references.tsv) matched
pixel for pixel across browsers. On [37 ruby spacing tests](docs/ruby-overhang-references.tsv),
both browsers matched every reference exactly. None of their screenshots
matched each other. They agreed on the inline position and size of
376 of 474 boxes. The [roadmap](ROADMAP.md#ruby-annotations) explains
the measurement and two fixtures with a missing script. In a separate
[width sweep](docs/ruby-fragments.tsv), the ruby and letter measurements
matched in **102 of 142 cases**, up from 20. The WPT score stayed at 124 of 164.
At the remaining 40 widths, Chromium split the outer ruby into two
fragments and Goose reported one.

For [JavaScript built-ins](ROADMAP.md#javascript-compatibility),
Test262 supplies the expected results. We also [compare pixels and API results directly](ROADMAP.md#rendering-and-javascript-after-alpha-2)
with Chromium.

[All results](docs/benchmarks.md#chart-data) · [Refresh the charts](docs/benchmarks.md#refresh-the-readme-charts) · [Compatibility](ROADMAP.md#acceptance-record) · [Raw samples](docs/local-workloads.json)

## Get started

On Linux x86-64 you’ll need AVX2 and BMI2, a kernel with Landlock and seccomp,
and Node.js with npm for the Playwright example. We tested with Node 24.
The browser runs its own JavaScript engine.

### Try the prerelease

Download the archive and its matching `.sha256` file from the
[GitHub prerelease](https://github.com/mewhhaha/goose-surf/releases/tag/v0.1.0-alpha.2).
Choose the Ubuntu 24.04 build for ICU 74 and OpenSSL 3. The other Linux
build targets libsoup 3.8, ICU 78 and OpenSSL 4. See the
[package guide](docs/releases/v0.1.0-alpha.2/PACKAGE.md) for runtime libraries.

On Ubuntu 24.04, run these commands from the download directory.

```sh
name=goose-surf-0.1.0-alpha.2-ubuntu-24.04-x64
sha256sum --check "$name.tar.gz.sha256"
tar -xzf "$name.tar.gz"
cd "$name"
./tools/check-runtime
npm ci --prefix examples --ignore-scripts --no-audit --no-fund
node examples/screenshot.mjs
```

Open **`out/first.png`**. The button should read **Clicked!**.
The [example](examples/screenshot.mjs) starts the browser on an available
port, clicks the button, waits for the page to update and shuts down the host.
Change the HTML in `page.setContent()` or use `page.goto('http://127.0.0.1:3000')`
to try your own local app.

### Build from source

Install the build dependencies on Ubuntu, or see the [full list](docs/native.md#build-requirements) for other distributions.

```sh
sudo apt install git curl clang python3 pkg-config libsoup-3.0-dev libjson-c-dev \
  libfontconfig1-dev libicu-dev libssl-dev libbrotli-dev zlib1g-dev libzstd-dev \
  libegl-dev libgles-dev libegl-mesa0 libgl1-mesa-dri
```

For local H.264 Baseline video, install the optional OpenH264 development
package before building. For [compressed audio](docs/native.md#audio-codecs),
start with the Opus development package. Both are optional.
See [video support and limits](docs/native.md#local-video).

Build the browser and take your first screenshot.

```sh
git clone https://github.com/mewhhaha/goose-surf.git
cd goose-surf
bash build.sh --browser
npm ci --prefix examples
node examples/screenshot.mjs
```

### Connect an existing test suite

Both alpha 2 packages passed all seven local app checks and 2,433 of 2,460
Playwright cases. Check the [failures and skips](docs/releases/v0.1.0-alpha.2/playwright-remaining.tsv)
for features your suite depends on. For source builds, see the latest
[rendering](ROADMAP.md#rendering-and-javascript-after-alpha-2) and
[editing results](ROADMAP.md#editing-ranges-and-selection).

Start a persistent host with `./out/ks-serve --port 8787`. In your Playwright
script, connect to the WebSocket URL it prints.

```js
import { chromium } from 'playwright-core';

const browser = await chromium.connectOverCDP('ws://127.0.0.1:8787/devtools/browser');
const page = await browser.newPage();
await page.goto('http://127.0.0.1:3000');
await page.screenshot({ path: 'home.png' });
await browser.close();
```

The same endpoint accepts Puppeteer’s `connect({ browserWSEndpoint })`.
Goose Surf implements a subset of the Chrome DevTools Protocol (CDP).
Check the [command inventory](CDP.md) before moving an entire suite.
The [upstream todo examples](ROADMAP.md#first-upstream-browser-acceptance-test)
exercise both clients, including form submission, screenshots and PDF output.

### Print at the size specified by your app

With a [source build](ROADMAP.md#printed-pages), put a rule such as
`@page { size: A4 landscape; margin: 12mm }` in your stylesheet.
Before closing the browser, tell Playwright to use that paper size.

```js
await page.pdf({ path: 'report.pdf', preferCSSPageSize: true, printBackground: true });
```

This feature was added after alpha 2. It currently applies the same
paper size and margins to every page.

## How it works

Goose Surf is an independent browser inspired by
[Cloudflare Kitesurf](https://github.com/cloudflare/kitesurf).
GooseW compiles the browser through C to two native executables.
The [packed runtime](docs/runtime-size.json) includes a separate host,
page engine, fonts, browser scripts, optional service modules and a
WebAssembly player for recorded scenes.

- **Host.** [`ks-serve`](src/ks_host.goose) accepts CDP over WebSockets.
  Its JavaScript modules manage tabs, frames, cookies and network requests.
  A [native adapter](src/native/host.c) handles sockets, HTTP and process creation.
- **Page.** [`ks-engine`](src/ks_engine.goose) runs the DOM, styles, layout
  and painting. Each page has a separate process. Same-origin frames can
  share it. The host can limit each page’s CPU time, elapsed time and memory.
- **JavaScript.** The [Goose VM](src/es_vm.goose) runs both host and page code.
  It compiles scripts to bytecode, accelerates common loops and object
  operations, and [collects garbage](src/es_gc.goose) between commands.
- **Painting.** The [painter](src/ks_paint.goose) keeps a small mask for
  transformed solid backgrounds. When a box moves, it can reuse the shape,
  blend whole spans of pixels and sample the edges more precisely.
  Moving text and images can reuse up to 2 MiB of painted layers.
  A [canvas inside a moving card](ROADMAP.md#animated-layers-and-live-charts)
  updates the card when its pixels change. For stationary layers, a separate cache of up
  to 2 MiB stores finished pixels and the background underneath them.
  The painter checks the background before reuse so a moving object
  remains visible behind translucent text.

For packaging, Linux limits, network settings and standalone JavaScript,
see the [native browser guide](docs/native.md). The [roadmap](ROADMAP.md)
tracks the remaining gaps. The [original offline renderer](docs/offline-renderer.md)
has its own guide and pipe protocol.
