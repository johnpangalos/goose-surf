Run trusted local apps with Playwright or Puppeteer on Linux x64. Alpha 9 fixes drawing errors in tall screenshots, and handles rich-text editing and pages built with `document.write` more like Chromium.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.9/docs/releases/v0.1.0-alpha.9/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### Screenshots

- Loading and capturing an article page takes about 9% less CPU time in the downloads, which are built with Clang (#275). Pages with long tables or much script are not faster.
- Letters, border shapes, gap rules, underlines in vertical text and blurs inside an SVG are no longer cut off along horizontal lines (#275).
- The background of a table row no longer fills the space between its cells (#275).

### Editing, parsing and scripts

- Joining paragraphs that treat white space differently moves only the lines that meet, and each keeps its own white space. Pasted HTML no longer picks up the inline styles around it (#276).
- Frames written with `document.write` fire `load`, and tags, line breaks and tables split between writes parse as in the standard (#276).
- Scripts that a page adds with `async = false` run in the order it added them (#276).
- `:required` and `:optional` follow the input type, `document.lastModified` uses the response header, and `showPicker()` throws the standard errors (#276).

On pinned WPT, a sample of 5,101 tests has 3,977 passes, up from 3,940. The 112 html5lib tests that run through `document.write` went from 0 to 110 passes. The full WPT set was not run again for this release.

### Known limits

- 60 `css-gaps` tests that Chromium passes still fail, mostly for grid and flex containers that are split across columns.
- `:visited` colors and COLR version 1 fonts are not supported.

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.9/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
