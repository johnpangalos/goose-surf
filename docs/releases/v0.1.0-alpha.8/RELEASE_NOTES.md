Run trusted local apps with Playwright or Puppeteer on Linux x64. Alpha 8 lays out math formulas, chooses and adjusts web fonts as CSS asks, and moves elements along paths.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.8/docs/releases/v0.1.0-alpha.8/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### New since alpha 7

- MathML formulas get their own layout: fractions, roots, scripts, tables and stretchy operators, using the font's math table when it has one (#272).
- Web fonts are matched by width, style and weight, including variable fonts. `size-adjust`, metric overrides, `font-variation-settings`, `font-size-adjust` and `font-feature-settings` work (#273).
- Fonts with colour layers (COLR version 0) paint in colour, with `font-palette` and `@font-palette-values` (#273).
- `offset-path` moves elements along paths, and SVG transforms use their `transform-box` and percentage origins (#269).
- Canvases can be transferred off screen, and `bitmaprenderer` works (#273).

### Fixed

- Two SVG `<use>` elements that refer to each other no longer hang the page (#269).
- Pages with hundreds of nested elements and `:is()` rules load quickly. A page with 500 nested `div`s went from 3.3 s to 0.19 s (#272).
- Children that inherit a height follow it once a transition ends (#272).

On pinned WPT, a sample of 5,101 tests has 3,942 passes, up from 3,889 after #269. The math folder passes 446 of 494 tests, and the font tests went from 397 to 523 of 633. The full WPT set was not run again for this release.

### Known limits

- 60 `css-gaps` tests that Chromium passes still fail, mostly for grid and flex containers that are split across columns.
- `:visited` colors and COLR version 1 fonts are not supported.

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.8/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
