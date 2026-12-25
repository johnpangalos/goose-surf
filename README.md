# Goose Surf

Test local web apps, take screenshots and generate PDFs with Playwright or
Puppeteer. Goose Surf is a small headless browser for Linux. It runs your
JavaScript and renders pages without a Chromium install.

**Use trusted local pages only.** The native host connects to loopback.
Independent review for public browsing is still pending.

[Get started](#get-started) · [Download alpha 14 for Linux x64](https://github.com/mewhhaha/goose-surf/releases/tag/v0.1.0-alpha.14) · [Test results and known gaps (alpha 2)](docs/releases/v0.1.0-alpha.2/README.md)

## Benchmark highlights

[System load](docs/benchmarks.md#system-load-and-timing) can change the
rankings. In [two fresh comparisons](docs/issue-review.md#row-filtering-and-replacement)
at `4b60983`, Goose Surf filtered records 0.12–0.62 ms faster than
Chromium. Chromium replaced DOM rows 0.63–0.79 ms faster. We rotated
which browser ran first.

<!-- benchmarks:highlights -->

Against saved Chromium and Kitesurf results, Goose Surf was fastest on **24 of 24 local tasks** and used the least
memory on **all 24**.
The [Linux x64 runtime](ROADMAP.md#distribution-size) takes **14.16 MiB** on disk,
compared with 280.23 MiB for Chromium’s headless shell and 272.49 MiB for
Kitesurf with `workerd`. Including linked libraries brings Goose Surf to 104.78 MiB.

Goose Surf `d1107fb` was measured on 2026-12-18.
Chromium and Kitesurf use saved results from 2026-12-18 (`addcda0`).
The median one-minute system load before each task was 7.7 for Goose Surf and 13.4 for the saved trials. Differences in load can affect timing.
Each chart shows the median of 12 trials in an open browser. Lower is better.

### Render a 500-row page and capture a PNG in 14.42 ms

JavaScript built the rows, changed the first row’s height 20 times and read
the layout after each change. The timer stopped when Playwright received
the 1280 × 800 PNG.

![Page load, updates and PNG capture in milliseconds. Goose Surf 14.42, Chromium 43.12, Kitesurf 195.29.](docs/charts/page-time.svg)

The chart uses saved reference trials. In a separate [rotating comparison](docs/local-workloads.json) of the same task, Goose Surf took **14.75 ms**, Chromium 43.33 ms and Kitesurf 185.56 ms. All three ran on the same machine, with 12 trials each. The one-minute system load was 5.8 before this comparison.

[Starting a fresh browser](docs/benchmarks.md#starting-a-fresh-browser) and running the same task
took **32.24 ms** in Goose Surf and 189.05 ms in Chromium.
We excluded Kitesurf because its endpoint was already running.

### 24.91 MiB of memory after the screenshot

Goose Surf used **87% less memory than Chromium** on this page.
We measured proportional set size (PSS) across browser processes, counting
each process’s share of shared memory.

![Browser process tree memory in MiB. Goose Surf 24.91, Chromium 198.28, Kitesurf 504.41.](docs/charts/page-memory.svg)

### Update a canvas chart and capture the page in 1.75 ms

We moved one bar on a 1000 × 640 canvas and captured the full 1280 × 800 viewport.
Goose Surf reuses parts of the PNG where pixels haven’t changed.

![Draw a bar on a canvas and capture the page in milliseconds. Goose Surf 1.75, Chromium 32.62, Kitesurf 9.77.](docs/charts/canvas.svg)

### Capture an animation at a chosen time in 4.33 ms

We paused 48 moving boxes. Each measurement starts when we set the animation
time and ends when Playwright receives the PNG.

![Animation seek and PNG capture in milliseconds. Goose Surf 4.33, Chromium 39.95, Kitesurf 13.71.](docs/charts/animation.svg)

In a separate [live capture test](ROADMAP.md#live-capture-during-animation), Goose Surf
delivered **60.05 distinct images per second**, Chromium 60.04 and Kitesurf 62.57.

<!-- /benchmarks:highlights -->

### What does a higher rendering score mean?

**Web Platform Tests (WPT) supply the expected results.** Goose Surf
and headless Chromium 159 each ran the [same 2,808 selected CSS, SVG
and canvas files](docs/rendering-comparison.tsv). Each file counts
once. Scripted tests check assertions. In a visual test, each browser
draws the test page and a reference page. WPT specifies whether the
two images should match or differ.

| [First attempt](ROADMAP.md#same-rendering-tests-in-both-browsers) | Goose Surf | Chromium 159 |
| --- | ---: | ---: |
| Files passed | 2,768 / 2,808 | 2,414 / 2,808 |
| Files only this browser passed | 354 | 0 |

Goose Surf [`d1107fb`](docs/issue-review.md#clipping-across-columns-and-svg-viewports) and Chromium
passed 2,414 files in common and both missed 40. One shared pass
depends on the [font cache](ROADMAP.md#canvas-text-and-the-font-cache).
In a separate check, both browsers failed on a cold visit and passed
after another page loaded the font.
Of the 354 files only Goose passed, Chromium differed from the reference image in 208,
failed scripted assertions in 145 and timed out in one. Two [Grid Lanes passes](docs/issue-review.md#grid-lanes-auto-fit-and-scrollable-overflow)
also pass in Chromium with experimental features enabled. CSS Lists
alone accounts for 90 of those 354. A feature with many tests carries
more weight. The score cannot predict how many websites will look
the same in both browsers.

[See the original screenshots](ROADMAP.md#how-a-rendering-test-earns-a-pass)
for one reversed list. Its reference shows **3 and 1**. Goose drew
**3 and 1**. Chromium drew **−1 and −3**.

**How closely does Goose match Chromium?** We also compare pixels
and element positions directly. In [one line-break test](docs/line-break-references.tsv),
each browser matched its reference exactly, yet the browsers differed
at 2,600 pixels. All of those differences were in the instructions.
The green rectangle used to check line breaks was identical.

In the only file Chromium alone passed,
both placed a tab stop at 50 px. Different fonts shifted the square
vertically by one pixel. With the same font, their geometry agreed
at 11 font sizes. The [roadmap](ROADMAP.md#same-rendering-tests-in-both-browsers)
keeps the original outcomes and explains how font caching also affects
the results.

In a separate [ruby annotation suite](docs/ruby-references.tsv),
both browsers passed 94 visual tests. On 92, they matched their
own reference pixel for pixel. On **89 of those 92**, the two browsers
still produced different screenshots.

| Feature | Goose WPT | Chromium WPT | Direct comparison |
| --- | ---: | ---: | --- |
| [Line breaking](ROADMAP.md#comparing-line-breaks-directly) | 42/42 | 14/42 | 267 of 330 character rectangles matched. All 42 screenshot pairs differed. |
| [Line clamping](ROADMAP.md#line-clamping-and-ellipses) | 364/382 | 94/382 | Visible and scrollable heights matched in 11 of 11 states with `-webkit-line-clamp`. The Chromium build tested here had unprefixed `line-clamp` disabled. |
| [Ruby annotations](ROADMAP.md#ruby-annotations) | 155/164 | 111/164 | [3 of 141 screenshots](docs/ruby-references.tsv) matched exactly. All [142 wrapping layouts](docs/ruby-fragments.tsv) agreed, as did [32 of 40 trailing-space layouts](docs/ruby-spaces.tsv). |

In [85 alignment checks](ROADMAP.md#last-line-alignment-and-justification),
computed styles and character positions matched. Four text areas also
matched at all 32 caret positions. The [overflow and first-line results](docs/text-overflow.tsv)
cover another 129 WPT files. Goose passed all 129 and Chromium passed 79.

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
[GitHub prerelease](https://github.com/mewhhaha/goose-surf/releases/tag/v0.1.0-alpha.14).
Choose the Ubuntu 24.04 build for ICU 74 and OpenSSL 3. The other Linux
build targets libsoup 3.8, ICU 78 and OpenSSL 4. See the
[package guide](docs/releases/v0.1.0-alpha.14/PACKAGE.md) for runtime libraries.

On Ubuntu 24.04, run these commands from the download directory.

```sh
name=goose-surf-0.1.0-alpha.14-ubuntu-24.04-x64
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
for features your suite depends on. The latest [native Playwright run](ROADMAP.md#playwright-follow-up)
passed 2,434 cases, including a timing-sensitive navigation test. See the latest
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
By default, GooseW compiles the browser through C to two native executables.
An [opt-in AOT page engine](docs/native.md#opt-in-aot-engine) is available
for Linux x86-64-v3 builds with `--browser`.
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

## License

Goose Surf’s original code is available under the [MIT License](LICENSE).
Code adapted from Cloudflare Kitesurf retains its [Apache 2.0 license](licenses/Apache-2.0.txt).
See [NOTICE](NOTICE) for third-party credits and terms.
