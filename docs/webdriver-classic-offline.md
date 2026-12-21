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
