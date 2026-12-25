Run trusted local apps with Playwright or Puppeteer on Linux x64. Alpha 13 runs long loops in compiled code from the start, frees the strings that scripts leave behind, and keeps pages with hundreds of different animations alive.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.13/docs/releases/v0.1.0-alpha.13/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### Speed

- **Loops.** A long loop switches to compiled code while it runs. Before, it had to wait until its function was called again, so most scripts and `page.evaluate` calls never got there. Adding up 3,000,000 numbers takes about 20 ms instead of 269 ms on its first run (#316).
- **Repeated calls from Playwright.** Compiled code stays when an earlier script is collected. Every second call into a page's hot function used to start slow again (#315).
- **Animations.** Reading a style after each of 2,000 running `width` animations takes 0.4 s instead of 18.3 s when their elements are removed (#318).
- **`toFixed`** takes about a ninth of the time (#317).

### Fixed

- **Memory:** characters, slices and other strings that compiled code makes are freed when nothing uses them anymore. A page that takes 48 million pieces out of strings, 4 million in each task, no longer runs its tab out of memory (#314).
- **Animations:** a script that starts thousands of different animations and reads styles in between no longer crashes its tab. Of 1,022 pages with random animation steps, 75 give a style that differs from Chromium's, down from 862 (#318).
- **Ids:** in pages without a doctype, `getElementById`, `form`, `for` and `list` no longer ignore case. An `id` attribute in another namespace is no longer taken for an id (#317).
- **Rejected promises:** `unhandledrejection` goes to the frame that made the promise, not to its parent page (#317).
- `getAnimations()` leaves out elements that are not in the document (#318).

### Known limits

- A single task that creates tens of millions of strings or objects can run its tab out of memory. Memory is freed between tasks.
- Starting thousands of `width` or `transform` animations on elements that stay in the page is slow when a style is read after each one.
- Constructors, generators and async functions run their first long loop without compiled code.
- In functions without `"use strict"`, `arguments` does not follow changes to parameters. Reading a `let` variable before its declaration gives `undefined` instead of an error.
- A `<select>` with thousands of `<selectedcontent>` elements can crash its page.
- Trusted Types are not enforced.
- `:visited` colors and COLR version 1 fonts are not supported.

The times were measured when each change was made, on builds from source. The full Web Platform Tests were not run again for this release.

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.13/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
