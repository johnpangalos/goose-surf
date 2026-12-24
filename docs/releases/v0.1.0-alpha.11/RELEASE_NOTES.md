Run trusted local apps with Playwright or Puppeteer on Linux x64. Alpha 11 adds view transitions, selects that a page can style, and containment with `content-visibility`. Pages with hundreds of frames open quickly.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.11/docs/releases/v0.1.0-alpha.11/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### New

- **View transitions.** `document.startViewTransition()`, transitions inside one element, and transitions between two pages of the same origin with `@view-transition` (#291, #292).
- **Customizable selects.** `appearance: base-select`, `::picker(select)`, `::checkmark`, `::picker-icon` and `<selectedcontent>`, with mouse and keyboard (#294, #295, #296).
- **Containment.** `contain`, `content-visibility` with its event, and `hidden="until-found"` (#297, #298).

### Speed

- A page with 200 frames opens in about 3 s here. It took over 20 s before (#301).
- Hashing large data with Web Crypto sends it to the host faster (#297).

### Fixed

- **Crash:** a page that had made a lot of text could crash its tab when it added its first frame (#302).
- **Selects** keep the same option selected as Chromium when scripts add, disable or mark options (#296, #300).
- **Animations** in an otherwise quiet page could report their end late (#301).
- **Frames:** `scrollTo(0, 0)` could do nothing in a frame (#298).
- **IntersectionObserver** is told when only the scroll position changed (#297).
- **Margins** of a first child collapse through empty elements before it, and shrink-to-fit boxes follow changes in what they hold (#297).

### Web Platform Tests

| Tests that pass | Alpha 10 | Alpha 11 |
| --- | --- | --- |
| View transitions | 411 | 458 of 484 |
| Selects | 99 | 251 of 307 |
| Containment | 411 before #297 | 559 of 584 |

These were counted when each change was made, on builds from source. The full WPT set was not run again for this release.

### Known limits

- A page that runs several hundred different animations at once can crash its engine.
- Moving or copying options between groups can select another option than Chromium does.
- A `<select>` with thousands of `<selectedcontent>` elements can crash its page.
- `:visited` colors and COLR version 1 fonts are not supported.

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.11/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
