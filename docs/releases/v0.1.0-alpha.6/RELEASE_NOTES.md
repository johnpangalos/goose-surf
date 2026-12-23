Run trusted local apps with Playwright or Puppeteer on Linux x64. **Upgrade from alpha 5 if your pages use `localStorage` or `sessionStorage`.** Alpha 5 loses what they store when a page navigates or reloads.

### Get started

Download the archive for your system and its matching `.sha256` file. Choose **ubuntu-24.04-x64** for Ubuntu 24.04 with ICU 74 and OpenSSL 3, or **linux-x64** for systems with ICU 78 and OpenSSL 4. Both builds need AVX2, BMI2, Landlock and seccomp. Follow the [quick start](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.6/docs/releases/v0.1.0-alpha.6/PACKAGE.md) to verify checksums, run the dependency check and take a screenshot.

### Fixed since alpha 5

- `localStorage` and `sessionStorage` keep their contents across navigation, reload and popup creation (#264).
- Submitting a form with GET no longer changes the form's `action` URL (#257).
- `TextTrackList` keeps its event listener state (#259).
- Thick text decorations inside a clipped box are painted, and preserved spaces line up around gaps (#261).
- Printed multi-column pages keep their column gutters where a column continues on the next sheet (#254).
- Typed OM keeps Unicode characters at the edges of list values (#262).

### Faster page capture

- Table layout looks up cells in linear time. It was quadratic in the number of rows (#265).
- Pages with underlined or otherwise decorated text are painted in strips, without a full framebuffer (#265).

With 16 tabs on 4 shared Xeon CPUs, the Clang build captured 162 to 188 article pages per second, against 15 to 17 for Chromium. On a 500-row table it captured 155 to 176, against 26 to 28. These are the ranges of two interleaved runs with `tools/bench-parallel.mjs`. The release archives are also tuned with profile-guided optimization, and were not measured separately.

### Known limits

Use this prerelease only with trusted local pages and clients. See the [alpha 2 scorecard](https://github.com/mewhhaha/goose-surf/tree/v0.1.0-alpha.6/docs/releases/v0.1.0-alpha.2/README.md) for the latest full compatibility matrix.
