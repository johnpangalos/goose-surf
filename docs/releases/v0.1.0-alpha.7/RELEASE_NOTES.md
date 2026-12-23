Run trusted local apps with Playwright or Puppeteer on Linux x64. Alpha 7 fixes elements that could lose their styles when a script added them, and covers more of CSS layout and text.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.7/docs/releases/v0.1.0-alpha.7/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### Fixed since alpha 6

- An element that a script appends right after setting a new global now gets its styles. Before, its `offsetWidth` could read as 0 and animations started on it did nothing (#268).

### New layout and text support

- Lines wrap around `shape-outside` on floats (#267).
- `column-rule` and `row-rule` draw in grids, flex containers and columns (#267).
- `column-height` and `column-wrap` start further rows of columns (#267).
- Line breaks, letter case and first letters follow Unicode, East Asian lines join without spaces, and letter spacing goes by character (#267).
- Form controls drop their native look once a page styles them (#267).

On pinned WPT, `css-gaps` went from 111 to 382 passing tests out of 608, and `css-multicol` from 449 to 475 out of 558. These counts come from the AOT build of #267. The release archives use the Clang build, whose WPT results were not counted separately for these folders.

### Known limits

- 60 `css-gaps` tests that Chromium passes still fail, mostly for grid and flex containers that are split across columns.
- `:visited` colors are not supported.

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.7/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
