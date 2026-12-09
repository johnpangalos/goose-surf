"""Bounded same-bundle classic scripts, using the native renderer."""
from session_test_support import Client, render
import subprocess

MODE = "--script-fetch-session"
MARKUP = b'<p id="status">initial</p><p id="second">unloaded</p>'
ASSIGN = b'document.getElementById("status").textContent = "external";'
INLINE = b'document.getElementById("second").textContent = "inline";'
LATER = b'document.getElementById("status").textContent = "later";'


def pack(*frames):
    data = b"KITESURF/1\n" + b"".join(b"%s %s %d\n%s\n" % (kind, path, len(body), body)
                                    for kind, path, body in frames) + b"run\n"
    return b"bundle %d\n%s" % (len(data), data)


def start(client, data, path=b"/"):
    client.send(data)
    assert client.line() == b"ready"
    client.command(b"open " + path)


html = (MARKUP + b'<script src="/app.js">ignored invalid inline code</script>'
        + b'<script>' + INLINE + b'</script>'
        + b'<script SRC="scripts/later.js" src="/absent.js"></script>'
        + b'<template><script src="/absent.js"></script></template>'
        + b'<script src="/absent.js" type="module"></script>'
        + b'<p><a id="root" href="/">Home</a></p>')
for location, later in [(b"/", b"/scripts/later.js"), (b"/nested/index", b"/nested/scripts/later.js")]:
    with Client(MODE) as c:
        data = pack((b"script", b"/app.js", ASSIGN), (b"page", location, html),
                    (b"script", later, LATER), (b"page", b"/away", MARKUP),
                    *([(b"page", b"/", MARKUP)] if location != b"/" else []))
        start(c, data, location)
        c.frame(b"text #status", b"text", b"later")
        c.frame(b"text #second", b"text", b"inline")
        static = MARKUP.replace(b"initial", b"later").replace(b"unloaded", b"inline") + b'<p><a id="root" href="/">Home</a></p>'
        c.frame(b"snapshot", b"png", render(static))
        c.command(b"open /away")
        c.frame(b"text #status", b"text", b"initial")
        c.command(b"back")
        c.frame(b"text #status", b"text", b"later")
        c.command(b"follow root")
        c.frame(b"text #status", b"text", b"initial" if location != b"/" else b"later")
        c.command(b"quit", b"bye")
        assert c.p.wait(timeout=5) == 0

with Client(MODE) as c:
    start(c, pack((b"page", b"/", MARKUP), (b"script", b"/unreferenced.js", b"unsupported syntax")))
    c.frame(b"text #status", b"text", b"initial")
    c.command(b"quit", b"bye")

# Absent resources, rejected URL forms and ambiguous script attributes do not
# fall back to HTML pages, inline bodies, a file, or another origin.
for src in (b"/absent.js", b"/App.js", b"/page.js", b"https://example.test/a",
            b"//example.test/a", b"file:///tmp/a.js", b"/app.js?q=1", b"/app.js#x",
            b"/%61pp.js", b"/a&amp;b.js", b"../../app.js", b""):
    data = pack((b"page", b"/", MARKUP+b'<script src="'+src+b'">'+ASSIGN+b'</script>'),
                (b"page", b"/page.js", ASSIGN), (b"script", b"/app.js", ASSIGN))
    r = subprocess.run(["./out/kitesurf", MODE], input=data+b"open /\n", capture_output=True, timeout=5)
    assert r.returncode != 0 and r.stdout == b"ready\n", (src, r.stdout, r.stderr)

for attrs in (b"async", b"defer", b"nomodule", b"integrity='sha256-unknown'"):
    data = pack((b"page", b"/", MARKUP+b'<script '+attrs+b' src="/app.js"></script>'),
                (b"script", b"/app.js", ASSIGN))
    r = subprocess.run(["./out/kitesurf", MODE], input=data+b"open /\n", capture_output=True, timeout=5)
    assert r.returncode != 0 and b"script attributes" in r.stderr

over = b" " * 8192
for frames, error in [
    ([(b"script", b"/a", b""), (b"script", b"/a", b"")], b"duplicate"),
    ([(b"page", b"/a", b""), (b"script", b"/a", b"")], b"duplicate"),
    ([(b"script", b"/a", b""), (b"page", b"/a", b"")], b"duplicate"),
    ([(b"script", b"/a", over+b" ")], b"8 KiB"),
    ([(b"script", b"/a/../b", b"")], b"noncanonical"),
    ([(b"script", b"/p%d" % i, b"") for i in range(17)], b"resource frame"),
]:
    r = subprocess.run(["./out/kitesurf", MODE], input=pack(*frames), capture_output=True, timeout=5)
    assert r.returncode != 0 and error in r.stderr, r.stderr

for body in (b'<script src="/app.js"></script>'*9, b'<script src="/app.js"></script><script> </script>'):
    data = pack((b"page", b"/", body), (b"script", b"/app.js", over))
    r = subprocess.run(["./out/kitesurf", MODE], input=data+b"open /\n", capture_output=True, timeout=5)
    assert r.returncode != 0 and b"source budget" in r.stderr
data = pack((b"page", b"/index", MARKUP), (b"script", b"/app.js", ASSIGN))
for mode in ("--session", "--script-session"):
    r = subprocess.run(["./out/kitesurf", mode], input=data, capture_output=True, timeout=5)
    assert r.returncode != 0 and b"resource frame" in r.stderr
r = subprocess.run(["./out/kitesurf", MODE], input=data+b"open /app.js\n", capture_output=True, timeout=5)
assert r.returncode != 0 and b"page not found" in r.stderr
print("Native bundled scripts: exact PNG, ordering, paths, navigation, inert and limit cases passed")
