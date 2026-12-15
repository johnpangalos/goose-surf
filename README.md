# Goose Surf

Run your local web app through Playwright or Puppeteer without installing Chromium.
Goose Surf is a small headless browser for **testing UI, capturing screenshots
and generating PDFs**. It runs your JavaScript, handles clicks and form input,
and renders the result in a native Linux process.

Use it with **trusted local pages only**. The native host connects to loopback
and has not been independently reviewed for public browsing.

[Download v0.1.0-alpha.2 for Linux x64](https://github.com/mewhhaha/goose-surf/releases/tag/v0.1.0-alpha.2) · [Test results and known gaps](docs/releases/v0.1.0-alpha.2/README.md)

## Benchmark highlights

<!-- benchmarks:highlights -->

### From JavaScript to a PNG in 66.87 ms

We built 500 rows in JavaScript, changed the first row’s height 20 times,
read layout after each change and captured a 1280 × 800 PNG. Goose Surf
took **46% more time than Chromium** on this task.

![Page load, updates and PNG capture in milliseconds. Goose Surf 66.87, Chromium 45.83, Kitesurf 215.79.](docs/charts/page-time.svg)

The chart uses saved reference trials. In a separate [rotating comparison](docs/local-workloads.json) of the same task, Goose Surf took **26.75 ms**, Chromium 106.67 ms and Kitesurf 426.67 ms. All three ran on the same busy machine, with 12 trials each.

For short-lived jobs, [starting a fresh browser](docs/benchmarks.md#starting-a-fresh-browser)
and completing the same task took **112.84 ms** in Goose Surf and
173.56 ms in Chromium. The Kitesurf endpoint was already running.

### 24.09 MiB across the browser’s processes

On the same page, Goose Surf used **87% less memory than Chromium**.
We measured proportional set size (PSS) after the screenshot, counting
each process’s share of shared memory.

![Browser process tree memory in MiB. Goose Surf 24.09, Chromium 187.02, Kitesurf 578.67.](docs/charts/page-memory.svg)

The [installed runtime](ROADMAP.md#distribution-size) takes **12.52 MiB**
on disk. Chromium’s headless shell takes 280.23 MiB and Kitesurf with
`workerd` takes 272.49 MiB. Counting linked libraries as well gives
82.20, 298.49 and 275.45 MiB respectively.

### Resize 500 rows 20 times in 3.03 ms

We alternated the list width between 744 and 720 pixels and checked the
last row’s width and the list’s height after each change. Chromium took
35.06 ms and Kitesurf took 66.13 ms for those updates. Including page load
and a screenshot, Goose Surf finished in **64.17 ms**.

### Update a chart and capture the page in 7.78 ms

We moved one bar on a 1000 × 640 canvas and took a full 1280 × 800
screenshot. Goose Surf reuses parts of the PNG where nothing changed.
Redrawing the whole chart leaves less to reuse.

![Draw a bar on a canvas and capture the page in milliseconds. Goose Surf 7.78, Chromium 33.31, Kitesurf 16.18.](docs/charts/canvas.svg)

### Seek and capture an animation in 24.38 ms

We paused 48 moving boxes and set their playheads before each screenshot.
The timer runs from the seek through Playwright receiving the PNG.
[Live playback](ROADMAP.md#live-capture-during-animation) also depends on
frame scheduling and how quickly the client acknowledges each image.

![Animation seek and PNG capture in milliseconds. Goose Surf 24.38, Chromium 33.47, Kitesurf 9.06.](docs/charts/animation.svg)

With two of 48 labeled cards moving, Goose Surf took
**11.55 ms per PNG**, Chromium 44.67 ms and Kitesurf 14.44 ms.

Goose Surf was fastest on **11 of 24 tasks** and used the least
memory on **all 24**.

The charts show medians of 12 trials on Linux. Lower is better.
Chart timings exclude browser startup and page creation.

Goose Surf `b610137` was measured on 2026-12-15.
Chromium and Kitesurf use saved results from 2026-12-14 (`b2d7a5f`).
The median one-minute system load before each task was 44.7 for Goose Surf and 10.1 for the saved trials. Differences in load can affect timing.

<!-- /benchmarks:highlights -->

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
  libfontconfig1-dev libicu-dev libssl-dev libbrotli-dev \
  libegl-dev libgles-dev libegl-mesa0 libgl1-mesa-dri
```

Build the browser and take your first screenshot.

```sh
git clone https://github.com/mewhhaha/goose-surf.git
cd goose-surf
bash build.sh --browser
npm ci --prefix examples
node examples/screenshot.mjs
```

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
