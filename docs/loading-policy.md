# Loading policy for native releases

Use Goose Surf only with trusted fixtures. A test author controls the
document, its resources and the automation client. The host listens on
loopback. Treat a connected CDP client as a local program with access to
the host's files and browser context.

## Allowed destinations

Start the native host with an exact list of the fixture origins needed
by the test. For example, from the project directory run

```sh
KS_FIXTURE_ORIGINS=http://127.0.0.1:8080 tools/limited-browser --port 0
```

With this setting the native broker admits loopback HTTP(S) destinations
on the listed origins and the corresponding WebSocket endpoints. Redirect
targets and worker loads must also qualify. Omitting the list permits
other loopback ports. Do not rely on the Node adapter for enforcement.
Keep other local services separate from the fixtures.

## Local HTML files

Serve the fixture directory over loopback HTTP. For example, run
`python3 -m http.server 8080 --bind 127.0.0.1 --directory ./fixtures`
and navigate to an HTML file under `http://127.0.0.1:8080/`. Relative
iframe URLs resolve against the HTTP document. Include every fixture
origin in `KS_FIXTURE_ORIGINS` if you use that setting.

A top-level `file:` navigation rejects with `net::ERR_UNKNOWN_URL_SCHEME`.
Playwright receives a failed request and no response. The current document
and history length stay unchanged. A child targeting a file URL gets an
error document and the embedding page can finish loading.

The four [upstream Playwright cases](https://github.com/mewhhaha/goose-surf/issues/13)
remain recorded as failures. The separate `localDocumentNavigation` check
covers the supported path.

| Original operation | Upstream file URL | Loopback HTTP |
| --- | --- | --- |
| Open an HTML page | Rejected | One frame at the requested URL |
| Load two child documents | Rejected | Three frames with resolved URLs |
| Follow a link and go back | Initial load rejected | Original document runs again and accepts evaluation |
| Read the navigation response | Rejected | HTTP 200 and the expected body |

After building the browser and installing the [test dependencies](../ROADMAP.md#animation-checks),
run from the project root

```sh
KS_HOST=out/ks-serve node test/playwright-features.mjs localDocumentNavigation
```

## Public loading

Public network destinations are outside the supported release boundary.
Goose Surf has no public browsing mode. A future release that admits
external content needs a separately reviewed design covering origin
isolation, all network entry points, local resource access, storage and
service lifetime. Decide which destinations the deployment authorizes
before exposing an option to enable it. Apply the same rules to main
documents, redirects, frames, workers, subresources and sockets.

For release evidence, record the reviewed commit, platform and dependency
versions, test results, reviewer and outstanding findings. An independent
reviewer must confirm the isolation boundary before this policy can
change. The local compatibility results and resource checks alone cannot
establish that boundary.

## Local evidence for independent review

The [v0.1.0-alpha.1 scorecard](releases/v0.1.0-alpha.1/README.md)
records local checks on both Linux packages at `803a908`. The
[review of release evidence](alpha-1-review.md) links those results to
the published archives. Independent review of isolation is still open.

Earlier checks used the engine and host from
[`715000b`](https://github.com/mewhhaha/goose-surf/commit/715000b94fe83804ddb0e8c89dd8be15bc0a05b0).
The platform was x86-64 Linux 7.3.8-1-cachyos with GooseW 2026.6-1,
Clang 23.1.5, libsoup 3.8.1, json-c 0.19, libcrypto 4.1.1, ICU 78.3
and Fontconfig 2.18.4.

The [process checks](../test/process-budgets.py) exercised per-page RSS,
elapsed time, CPU time, combined RSS, replacement of a stopped page and
refusal to start without Landlock. All passed. The [compatibility
results](../ROADMAP.md#image-replacement-css-and-animation-at-715000b)
cover trusted local fixtures. No independent reviewer has signed off.
External destinations and untrusted pages remain outside the release.
