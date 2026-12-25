Run trusted local apps through Playwright or Puppeteer on Linux x64. Alpha 14 frees memory while a script is still running, follows the JavaScript rules for names and `arguments`, and places elements beside an anchor almost everywhere Chromium does.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.14/docs/releases/v0.1.0-alpha.14/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### New

- **Memory:** a single task can create tens of millions of objects, strings or elements. Memory was only freed between tasks, so such scripts crashed their tab. A task that makes 20 million objects with an array each now runs in 63 MB (#320).
- **CSS anchor positioning:** 520 of the 557 Web Platform Tests for it pass, up from 416. Boxes follow their anchor when it scrolls, `position-visibility` hides them once it is out of sight, and anchors are found in columns, tables, inline text and transformed places. `@container anchored(fallback: …)` works (#322).
- **JavaScript names:** reading a `let`, `const` or class before its declaration throws, and so does assigning to a top-level `const`. Names that clash, such as `let a; var a`, are syntax errors (#321).
- **`arguments`** shares its elements with the parameters in functions without `"use strict"`, and direct `eval` can use it (#321).

### Speed

- Adding to the front of a text no longer copies it each time. 300,000 such steps used to crash the tab (#320).
- A page with 4,000 rows and 400 anchors is laid out in 23 ms instead of 349 ms (#322).
- **Slower:** loops that make very much short text take about 15% longer, and loops that keep a lot of data while they make garbage, such as long linked lists, 2 to 4 times as long (#320). A loop that hands `arguments` to another function takes 12 to 16% longer (#321).

### Fixed

- `onload="onload()"` and other inline handlers reach the page's function of that name instead of calling themselves (#322).
- Functions in blocks give the outer variable their value where they stand (#321).
- Table cells without text line up by the bottom of what they hold (#322).

### Known limits

- Garbage made by the callbacks of one built-in call is only freed after that call. Sorting hundreds of thousands of numbers with a compare function that creates objects can crash the tab.
- Array methods and `Object.assign` can change sealed objects or fail on frozen ones without an error.
- Transitions between two anchors and `position-anchor: match-parent` are not supported.
- Starting thousands of `width` or `transform` animations on elements that stay in the page is slow when a style is read after each one.
- Constructors, generators and async functions run their first long loop without compiled code.
- A `<select>` with thousands of `<selectedcontent>` elements can crash its page.
- Trusted Types are not enforced.
- `:visited` colors and COLR version 1 fonts are not supported.

The times were measured when each change was made, on builds from source. The full Web Platform Tests were not run again for this release.

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.14/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
