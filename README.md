# Goose Surf

Run your local web app through Playwright or Puppeteer without installing Chromium.
Goose Surf is a small headless browser for **testing UI, capturing screenshots
and generating PDFs**. It runs your JavaScript, handles clicks and form input,
and renders the result in a native Linux process.

Use it with **trusted local pages only**. The native host connects to loopback
and has not been independently reviewed for public browsing.

## Benchmark highlights

### From JavaScript to a PNG in 16.5 ms

We built 500 rows in JavaScript, changed the first row’s height 20 times,
read layout after each change and captured a 1280 × 800 PNG. Goose Surf
finished in **64% less time than Chromium**. Kitesurf took 11.4 times as
long on this workload.

![Time to build, update and capture a page in milliseconds. Goose Surf 16.5, Chromium 46.2, Kitesurf 188.4.](docs/charts/page-time.svg)

### Resize 500 rows 20 times in 1.99 ms

In a [separate 18-run comparison](ROADMAP.md#resizing-a-list), each
resize checked the last row’s width and the list’s height. Chromium
took 30.53 ms and Kitesurf took 69.22 ms for those updates. Including
page load and a screenshot, Goose Surf finished in **20.89 ms**,
compared with 74.58 ms in Chromium and 234.18 ms in Kitesurf.

For tests that repeatedly search the DOM, [4,000 searches across 500
elements](ROADMAP.md#searching-a-changing-list) took **5.86 ms** in
Goose Surf, 27.32 ms in Chromium and 55.41 ms in Kitesurf. The benchmark
moves an element 20 times and checks every result.

### 31.4 MiB for the whole browser

In the JavaScript-to-PNG test, Goose Surf used **83% less memory than Chromium**. That leaves
more room for the rest of your test suite on a small CI runner.
We measured proportional set size (PSS) across the browser’s processes
after capture.

![Browser process tree memory in MiB. Goose Surf 31.4, Chromium 187.4, Kitesurf 581.5.](docs/charts/page-memory.svg)

One tab replaced **4,160 background images** without reloading. Goose Surf
used 59.8 MiB at the end, compared with 512.6 MiB for Chromium. Each batch
of four replacements ended with a pixel check.
[See how memory changed over time](ROADMAP.md#long-sessions).

### Update a chart and capture the page in 2.10 ms

In a dashboard test, we moved one bar on a 1000 × 640 canvas and took
a full 1280 × 800 screenshot. Goose Surf reuses parts of the PNG where
nothing changed. Chromium took **15.8 times as long** and Kitesurf took
**4.0 times as long**. Redrawing the whole chart leaves less to reuse.

![Time to move a bar and capture one PNG in milliseconds. Goose Surf 2.10, Chromium 33.20, Kitesurf 8.34.](docs/charts/canvas.svg)

### Seek and capture an animation in 10.8 ms

We paused 48 rotating, fading boxes and set their playheads before each
screenshot. The timer stops when Playwright receives the PNG.
Goose Surf took **10.8 ms per frame**, including the seek. Chromium took
33.7 ms and Kitesurf took 11.1 ms. These timings measure screenshot
throughput. They don’t predict how smoothly a page plays live.

![Time to seek and capture one PNG in milliseconds. Goose Surf 10.8, Chromium 33.7, Kitesurf 11.1.](docs/charts/animation.svg)

### Two moving cards on a mostly still page

In a [separate 12-run comparison](ROADMAP.md#partial-frame-capture),
we moved two of 48 text cards. Seeking and capturing a PNG took
**5.50 ms** in Goose Surf, 50.89 ms in Chromium and 21.38 ms in Kitesurf.
When all 48 cards moved, the times were 24.39, 73.57 and 30.86 ms
respectively. The speedup depends on how much of the page changes.

Lower is better in each chart. Times exclude browser startup and page
creation. The [page, memory and chart results](docs/capture-bands.json)
are medians of 12 runs. The [rotating boxes](docs/current-measurements.json)
come from a separate seven-run comparison.

[Reproduce the benchmarks](docs/benchmarks.md) · [Check compatibility](ROADMAP.md#acceptance-record)

## Get started

On Linux x86-64 you’ll need AVX2 and BMI2, a kernel with Landlock and seccomp,
and Node.js with npm for the Playwright example. We tested with Node 24.
The browser runs its own JavaScript engine.

Install the build dependencies on Ubuntu, or see the [full list](docs/native.md#build-requirements) for other distributions.

```sh
sudo apt install git curl clang python3 pkg-config libsoup-3.0-dev libjson-c-dev \
  libfontconfig1-dev libicu-dev libssl-dev
```

Build the browser and take your first screenshot.

```sh
git clone https://github.com/mewhhaha/goose-surf.git
cd goose-surf
bash build.sh --browser
npm ci --prefix examples
node examples/screenshot.mjs
```

Open **`out/first.png`**. The button should read **Clicked!**.
The [example](examples/screenshot.mjs) starts the browser on an available
port, clicks the button, waits for the page to update and shuts down the host.
Change the HTML in `page.setContent()` or use `page.goto('http://127.0.0.1:3000')`
to try your own local app.

### Connect an existing test suite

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

## How it works

Goose Surf is an independent browser inspired by
[Cloudflare Kitesurf](https://github.com/cloudflare/kitesurf).
GooseW compiles the browser through C to two native executables.
The [compact build](ROADMAP.md#replacing-images-without-reloading) with
packed assets occupies [**9.45 MiB**](docs/scene-capture.json), including the
optional WebAssembly scene player. Counting the shared libraries on the
benchmark machine brings that to 78.57 MiB.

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
  That helped cut [capture time for 48 animated text cards](ROADMAP.md#animated-cards-and-resource-lifetimes)
  from 35.1 to 21.6 ms. For stationary layers, a separate cache of up
  to 2 MiB stores finished pixels and the background underneath them.
  The painter checks the background before reuse so a moving object
  remains visible behind translucent text.

For packaging, Linux limits, network settings and standalone JavaScript,
see the [native browser guide](docs/native.md). The [roadmap](ROADMAP.md)
tracks the remaining gaps. The [original offline renderer](docs/offline-renderer.md)
has its own guide and pipe protocol.
