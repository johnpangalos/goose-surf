# Goose Surf v0.1.0-alpha.13

Run trusted local apps through Playwright or Puppeteer, click through their UI,
and capture screenshots or PDFs. This archive contains the PGO-compiled Linux
browser with the strict W^X Tier-1/Tier-2 x86-64 JS JIT, accelerated CSS/layout/paint
engine, native HTTP host, fonts, optional services and an example. See the
[alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.13/docs/releases/v0.1.0-alpha.2/README.md)
for the latest full WPT/Playwright/Puppeteer compatibility baseline.

**Use only trusted local pages and clients.** Keep the CDP endpoint on
loopback. Public browsing and untrusted input are outside this prerelease.
Isolation still needs an independent review.

## Take your first screenshot

Run these commands from the extracted directory on Linux x86-64.
The example uses Node 24 and npm. The browser has its own JavaScript engine.

```sh
./tools/check-runtime
npm ci --prefix examples --ignore-scripts --no-audit --no-fund
node examples/screenshot.mjs
```

Open **`out/first.png`**. The button should read **Clicked!**. The example
starts the browser, clicks the button, waits for the text to change and
closes the browser. The npm step downloads the Playwright client once.

## Connect your own app

For a server on port 3000, start a persistent browser in this directory.

```sh
KS_FIXTURE_ORIGINS=http://127.0.0.1:3000 ./out/ks-serve --port 0
```

Use the printed WebSocket URL with Playwright's `chromium.connectOverCDP(url)`
or Puppeteer's `connect({ browserWSEndpoint: url })`. Set the allowed origin
to match your own fixture. Without an origin list the host allows other
loopback ports. An optional [systemd launcher](../../../tools/limited-browser)
applies process and memory limits.

## Check the runtime

Both builds need AVX2, BMI2, glibc 2.38 or newer, Linux Landlock and seccomp.
The system supplies shared libraries and graphics drivers. Keep `out/`
together. The check verifies the file hashes, CPU features and linked
libraries. The screenshot example also exercises page startup.

| Package suffix | Tested on | System libraries |
| --- | --- | --- |
| `ubuntu-24.04-x64` | Ubuntu 24.04 | libsoup 3.4, ICU 74, OpenSSL 3 |
| `linux-x64` | CachyOS | libsoup 3.8, ICU 78, OpenSSL 4 |

For Ubuntu 24.04 use the Ubuntu build and install its runtime dependencies.

```sh
sudo apt install libsoup-3.0-0 libjson-c5 libbrotli1 libfontconfig1 libicu74 libssl3t64 libegl1 libgles2 libegl-mesa0 libgl1-mesa-dri
```

Font fallback uses Fontconfig. Locale formatting uses ICU, additional
Web Crypto operations use libcrypto, and WebGL 2 needs EGL, GLES and Mesa.
If the libraries differ on your distribution,
[build from source](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.13#build-from-source).
