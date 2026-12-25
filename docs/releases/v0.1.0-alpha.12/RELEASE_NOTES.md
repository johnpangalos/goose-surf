Run trusted local apps with Playwright or Puppeteer on Linux x64. Alpha 12 moves keyboard focus as Chromium does, adds scroll buttons and markers, the Sanitizer API and HTML streaming, and finds elements by id much faster.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.12/docs/releases/v0.1.0-alpha.12/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### New

- **Scroll buttons and markers.** `::scroll-button()`, `::scroll-marker-group`, `::scroll-marker`, `:target-current` and `scroll-target-group`, with mouse and keyboard (#310, #311).
- **HTML into pages.** `setHTML()`, `appendHTML()` and the related methods, their streaming versions, `Document.parseHTML()` and `<template for>` (#308, #309).
- **Sanitizer API**, applied while the HTML is parsed (#308, #309).
- **Details.** `<details>` without a `<summary>` shows its own label, `::details-content` can be styled and animated, and elements with the same `name` close each other (#306, #307).
- **Keyboard focus.** Tab follows `focusgroup`, popovers, slots and `reading-flow`. Focus leaves elements that get disabled, hidden or removed (#304, #305).

### Speed

- Finding an element by id takes about 3 µs on a page with 12,000 elements. It took 64 µs before (#312).
- Moving the mouse over 400 nested elements takes 0.04 s instead of 1.8 s (#306).
- One Tab press among 21,000 elements takes about 0.06 s instead of 0.42 s with the AOT engine (#304).
- 6,000 custom elements in one `document.write()` take about half as long (#308).
- Slower: a page with 5,000 `<details>` takes about 0.35 s to load and capture instead of 0.22 s (#306).

### Fixed

- **Memory:** text made with `join`, `replace`, `toFixed` and similar functions is freed when nothing uses it anymore (#312).
- **Modules:** `import()` and script errors follow browser rules for referrer, credentials and integrity (#308).
- **Fonts:** a `<style>` that arrives in several network chunks loads its fonts (#308).
- **Radio buttons:** only one stays checked when a page marks two in the same group (#304).

### Web Platform Tests

| Tests that pass | Before | Alpha 12 |
| --- | --- | --- |
| Focus and popovers | 219 | 368 of 478 |
| Scroll buttons and markers | 0 | 157 of 160 |
| Modules and HTML methods | 116 of 307 | 233 of 324 |
| Details | 53 | 69 of 75 |

These were counted when each change was made, on builds from source. The full WPT set was not run again for this release.

### Known limits

- A page that takes tens of millions of characters out of strings can run its tab out of memory.
- A page that runs several hundred different animations at once can crash its engine.
- A `<select>` with thousands of `<selectedcontent>` elements can crash its page.
- Trusted Types are not enforced.
- `:visited` colors and COLR version 1 fonts are not supported.

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.12/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
