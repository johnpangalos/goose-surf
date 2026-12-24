Run trusted local apps with Playwright or Puppeteer on Linux x64. Alpha 10 lays out pages much more like Chromium, opens deeply nested pages quickly, and restores bounds checks in the browser engine.

**Please update from earlier releases.** They were built with a Goose compiler that could drop a needed bounds check, so a page might make the engine read past the end of an array (#289).

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.10/docs/releases/v0.1.0-alpha.10/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### Layout

- **Sizes and floats.** `stretch`, `min-content`, `max-content` and `fit-content` work for heights and limits too, and boxes beside floats are placed and sized as in Chromium (#285).
- **Flexbox** has balanced lines, and gets minimum, percentage and content sizes right (#279).
- **Vertical text** aligns lines, tables, flexboxes and grids along their own directions (#279, #281).
- **Columns.** Absolutely positioned boxes split across columns (#282, #283), and `box-decoration-break: clone` repeats borders in each one (#284, #286).
- `clip` is drawn. It was ignored before (#279).

### Speed

- Flexboxes and grids nested 40 deep open in about 0.1 s. Many of them took over 8 s before (#280, #281).

### Frames and animations

- A frame can take its size from the page in it, with `frame-sizing` and `requestResize()`. The page decides which sites may do that (#287, #288).
- Animations with `composite: add` or `accumulate` add up colors, positions, filters and grid tracks as in Chromium (#287).

### Web Platform Tests

| Tests that pass | Alpha 9 | Alpha 10 |
| --- | --- | --- |
| `css-flexbox` | 1,226 | 1,349 of 1,416 |
| `css-writing-modes` | 1,039 | 1,201 of 1,259 |
| `css-sizing` | 662 before #285 | 752 of 873 |
| `css-break` and `css-multicol` | 1,409 before #282 | 1,490 of 1,763 |
| Animation `*-composition` | 54 | 84 of 85 |
| `responsive-iframe` | 22 | 62 of 64 |

These were counted when each change was made, on builds from source. The full WPT set was not run again for this release.

### Known limits

- A page that runs several hundred different animations at once can crash its engine. That was already so before #287.
- Column sets inside columns and several empty `clear` boxes in a row can be placed a little off.
- `:visited` colors and COLR version 1 fonts are not supported.

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.10/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
