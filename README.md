# Kitesurf in Goose

An independent, local-first effort to port the functional shape of
[Cloudflare Kitesurf](https://github.com/cloudflare/kitesurf) to Goose. The
engine code in this repository is Goose, built by GooseW to WebAssembly
and by Wtime AOT to static Linux x86-64 executables. Bash and Python/Node
are build/test tooling only. No Chromium, Workers service, network
fetches, or another browser engine runs inside the executable.

## Run the renderer

On Linux x86-64 with AVX2/BMI2, Bash, curl, tar and sha256sum:

```sh
bash build.sh
./out/kitesurf < fixtures/hello.html > out/hello.svg
./out/kitesurf < fixtures/styles.html > out/styles.svg
./out/kitesurf --ppm < fixtures/hello.html > out/hello.ppm
python3 test-browser.py
```

The renderer parses a bounded subset of local HTML and lays it out once.
Both output modes consume the same positioned text runs. SVG delegates
glyph drawing to its viewer. The PPM mode draws directly into an 800 × 600
RGB framebuffer, clamping drawing to the viewport. It uses bundled bitmap
glyphs for printable ASCII and the right arrow, plus a fallback glyph.
No font library or image converter is required at runtime.
It supports nested elements, comments, raw script/style text handling,
basic block and inline layout, headings, bold, a small entity set,
and local author CSS from `<style>` and inline styles. The stylesheet
subset supports tag, universal, class and ID selectors, same-element
compounds and comma-separated lists. Color, font size and font weight
inherit; display supports none, inline and block. The cascade compares
importance, specificity and source order per property. At-rules,
combinators, pseudo-classes, and external stylesheets aren't supported.
Inline whitespace collapses across elements, explicit line breaks are preserved,
and wrapping keeps words together across styled fragments. Text widths are
approximate; the renderer does not shape text or split long unbroken words.
The engine does not preserve input SVG, execute scripts, or emit links.

### What isn't built yet

- Spec-compatible HTML tree construction, external stylesheet loading,
  full CSS selectors and layout (tables, flex and grid), text shaping,
  images, scrolling, and general-purpose raster painting.
- Navigation, origins and policy, cookies, fetch/networking, and a
  browser-grade isolation model.
- JavaScript, DOM APIs, events, and either a CDP/Playwright-compatible
  headless API or an interactive UI.

This is not a drop-in Kitesurf replacement and is not for untrusted pages.
Use local trusted fixtures only. See [the roadmap](ROADMAP.md) for what
remains before this can replace Kitesurf.

## Verification

The build verifies pinned GooseW v2026.6-1 and Wtime AOT v0.9.1
release archives. `out/` has the Wasm and native output for both
the renderer and the UTF-8 encoder.

The encoder is adapted from Apache-2.0 Cloudflare Kitesurf at
[`7c050cb`](https://github.com/cloudflare/kitesurf/tree/7c050cb21480ae52cc9a811806bcdf9bc76f69be).
It takes little-endian u32 chunk units plus UTF-16LE from stdin and
emits UTF-8 chunks with little-endian u32 lengths. It isn't wired into
the browser main, which already accepts UTF-8. To rerun parity on Node 24:

```sh
git clone https://github.com/cloudflare/kitesurf upstream
git -C upstream checkout --detach 7c050cb21480ae52cc9a811806bcdf9bc76f69be
node verify.mjs upstream
```

The previous encoder run matched all 308 differential cases and rejected
three malformed input frames. The native renderer is independently
checked by `test-browser.py` with local HTML fixtures.
