# Local Surf CLI pilot

Run from a Linux source checkout with Node 24, the normal protected
native build (`bash build.sh --browser`) and the existing client
(`npm ci --prefix examples --ignore-scripts`). See the
[loading policy](loading-policy.md). Only use a trusted fixture you
control. The client starts its own native Surf host on an ephemeral
loopback port. Playwright connects through its CDP client. It keeps the child endpoint internal and never
starts Chromium or attaches to an existing profile or session.

## Try it

```sh
node --test tools/test-surf-cli.mjs
node tools/test-surf-cli.mjs --lifecycle
node tools/test-surf-cli.mjs --live
```

Use `--lifecycle` for host startup, empty page listing and shutdown alone.
The live test starts an in-memory loopback form, drives the CLI through
stdin, checks stable references and submitted text, and compares a
640×360 capture against a separately rendered static result. It also
checks the timeout and stale-reference errors and host shutdown. It
uses a temporary directory and removes its PNGs on completion.

For your own equivalent fixture with a text field, submit button and
visible status element, keep one process open. Replace the port and
IDs with the ones from your fixture. Omit `--json` for human output.

```sh
node tools/surf.mjs --json --viewport 640x360 http://127.0.0.1:8123 <<'END'
open /
wait #result Ready
snapshot
fill #name Ada Lovelace
click #save
wait #result Saved Ada Lovelace
snapshot
screenshot saved.png
quit
END
```

Read one response per line, starting with the startup record. JSON
version 1 carries `command`, `ok` and either result fields or an
`error` object with `code` and `message`. The first error ends the
session. Exit codes are 0 for success, 1 for operational errors,
2 for usage and 3 for timeouts. The client timeout defaults to
5000 ms per operation and accepts 1–30000 via `--timeout`.
Host diagnostics stay on stderr. EOF and `quit` release the owned host.

## Commands and scope

- `pages`, `open /path`, `use p1`, `goto /path`, `reload` and `close`
  manage CLI-created pages. IDs last for one session. Opening selects
  a page. Closing it clears selection. The origin must be literal
  loopback HTTP on an explicit non-default port. The CLI passes just
  that origin as `KS_FIXTURE_ORIGINS` and rejects a conflicting setting.
  It checks the selected page origin before inspecting or interacting
  and again after actions. Leaving the fixture ends the session with
  an `origin` error.
- `wait #id` waits for visibility. Supply exact text after the ID to
  wait for that content too. `snapshot` returns the accessibility tree
  and control references. Use a unique simple ID or the returned
  `@1`-style reference for actions. References belong to the selected
  page and DOM node. Navigation invalidates them. Take a fresh snapshot
  after replacing controls.
- `fill` replaces text in a text input or textarea. `click`, `scroll`
  (into view) and `press` also support buttons. Keys are Enter, Tab,
  Escape, Space, Backspace and the arrow keys. Use single spaces between
  arguments. Text occupies the rest of a line, with trailing whitespace
  trimmed. No shell quoting or evaluation occurs.
- `screenshot name.png` creates a new PNG in the working directory.
  Choose a simple basename. Directories and overwrites are unsupported.
  Viewports default to 720×360, up to 1920×1080.

## Later work

Map history and activation to the documented Page and Target operations,
then add context isolation and page event subscriptions, viewport and
media changes, and explicit PDF output where Surf supports them. Each
needs its own local contract. The [CDP inventory](../CDP.md) describes
partial implementations. Raw commands, script evaluation by users,
remote listeners, file navigation and profile import stay out of scope.
