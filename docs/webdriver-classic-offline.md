# Get Current URL offline checks

Run the synthetic checks from the repository root with Python 3 and its standard library.

```sh
(cd test/webdriver-classic && python3 -B -S -m unittest -v audit.test_shapes test_offline)
```

The dispatcher handles decoded requests in memory. Each instance owns one fake
session and permits one navigation to an exact loopback HTTP fixture string.
No port opens. Five response checks and ten dispatcher tests cover the JSON
envelopes, timeouts, load ordering, committed URL and cleanup. Invalid URLs
and unknown or ended IDs leave the fake call log unchanged. A valid navigation
with only unrelated load events times out without a frame read. These checks
provide no browser or official WPT results.

## Before a protected live test

- Use the [pinned pytest case](https://github.com/web-platform-tests/wpt/blob/ed5a113c628a2fe255aad1861b2b6e6c230b1817/webdriver/tests/classic/get_current_url/get.py#L26)
  `test_get_current_url_matches_location` unchanged with stock `WDSPEC_CONFIG_FILE`,
  session fixtures and timeout scaling. Its `inline("<p>frame")` document must
  use trusted WPT HTTPS with normal certificate validation and no exceptions.
  Keep the configured host, port and encoded query intact.
- Verify exclusive loopback ownership of every test endpoint and a fresh
  disposable process, context and tab. Require a matching top-level load for
  the owned tab, frame and new loader, including events received before the
  navigation reply. Compare the actual committed URL with the fixture string.
- Verify stock pytest cleanup, including timeout restoration, window, prompt
  and frame cleanup, and final session deletion. Record teardown errors even
  if pytest continues. On every exit path release the owned context, close
  connections and listeners and reap the child process before returning.

If any prerequisite is unavailable, leave the official case unverified.

## Pinned client integration, still offline

With a clean local WPT checkout at `ed5a113c628a2fe255aad1861b2b6e6c230b1817`
and its vendored Python dependencies, set `WPT_SRC` to its absolute path.
Use Python 3.12 with the source tree available.

```sh
(cd test/webdriver-classic && python3 -B -S -m unittest -v audit.test_shapes test_offline test_owned_url)
```

The six additional checks use a browser double and a server double with
socket creation blocked. The positive control calls the unchanged
`test_get_current_url_matches_location` function with the pinned WebDriver
client and `build_inline` helper. It substitutes an in-process transport for
HTTP and supplies the document and session directly. This exercises the
raw GET assertion, including the exact URL string and response headers.
The GET reads the current root independently of the navigation request.
These adapted checks produce **zero official results** on both hosts.

`owned_url.check_owned_url` has no launcher or driver listener. Its intended
caller owns both a fresh disposable browser with the synchronous Playwright
API and a running WPT WebTestHttpd limited to the trusted inline handler.
The caller must first ensure exclusive test isolation, including the
browser's own endpoint. Loopback alone cannot guarantee this on a shared
machine. The helper checks the server's own IPv4 loopback HTTPS binding and
the exact encoded document for `<p>frame`. It creates a new context, requires
a direct 200 response and correlates the page's load event with the root
loader. It releases its event subscription, page session and context. The
caller remains responsible for stopping the server and browser on all paths.
The checks supply doubles only. There is no live owner in this patch.

### What still blocks stock execution

The pinned `tools/serve/serve.py` defaults to `web-platform.test:8443`.
The pregenerated certificate covers WPT DNS names and lacks a loopback IP
subject alternative name. Replacing the host string alone will not work.

- The native broker accepts only literal loopback names and addresses
  (`src/native/host.c` and `src/native/net.c`). Its fixture-origin list
  must contain just the owned origin. The existing HTTP/2 test uses a
  dedicated 127.0.0.1 certificate and an isolated native trust store.
  That setup has no Classic fixture integration.
- The Node host uses Node HTTPS. The ordinary WPT suite's Node launch
  disables certificate verification and cannot supply trusted evidence.
  Neither that launcher nor its routing overrides are used here. A common
  live fixture needs an already trusted chain with the exact loopback IP
  identity on both hosts and unchanged certificate validation.

Stock wptrunner supplies `WDSPEC_CONFIG_FILE` with the Classic endpoint,
capabilities, timeout multiplier and WPT server configuration. The pinned
`webdriver/tests/conftest.py` registers the shared, Classic and BiDi fixture
plugins. The selected function uses Classic. The pytest-asyncio session
fixture can reuse matching sessions, sets window geometry when advertised
and posts implicit, page-load and script timeouts of 0, 3000 and 1000 ms
at multiplier one. The document uses the configured default HTTPS domain
and first port. Cleanup restores 0, 300000 and 30000 ms, validates windows,
dismisses prompts, restores geometry when applicable and resets the frame.
Session finish deletes the session. The in-process transport has no window,
prompt or frame commands. Even a future live page check through this helper
would still leave the stock HTTP transport and pytest lifecycle unverified.
