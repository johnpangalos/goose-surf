import os
import subprocess
import tempfile

EXE = os.path.abspath("./out/kitesurf")
A = b"<h1>Home</h1><a id='read' href='notes/read.html'>Read</a><a id='next' href='/next.html'>Next</a>"
B = b"<h1>Read</h1><a id='home' href='.././index.html'>Home</a>"
C = b"<h1>Next</h1>"
PAGES = [(b"/index.html", A), (b"/notes/read.html", B), (b"/next.html", C)]

def bundle(pages, *commands):
    frames = [b"page %s %d\n%s\n" % (path, len(html), html) for path, html in pages]
    return b"KITESURF/1\n" + b"".join(frames) + b"run\n" + b"".join(c + b"\n" for c in commands)

def browse(data, cwd=None):
    return subprocess.run([EXE, "--browse"], input=data, capture_output=True, timeout=5, cwd=cwd)

def raster(html):
    return subprocess.run([EXE, "--ppm"], input=html, capture_output=True, timeout=5, check=True).stdout

def expect(expected, *commands):
    output = browse(bundle(PAGES, *commands))
    assert output.returncode == 0, output.stderr
    assert output.stdout == raster(expected)

open_a = b"open /index.html"
read = b"follow read"
expect(A, open_a)
expect(B, open_a, read)
expect(A, open_a, read, b"back")
expect(B, open_a, read, b"back", b"forward")
expect(C, open_a, read, b"back", b"follow next", b"forward")
expect(A, open_a, read, b"follow home")
expect(A, open_a, b"back", b"forward")

for target in [b"../../index.html", b"https://example.test/x", b"//index.html",
               b"file:///tmp/secret.txt", b"../%2e%2e/index.html", b"missing.html"]:
    html = b'<a id="bad" href="%s">link</a>' % target
    r = browse(bundle([(b"/p.html", html)], b"open /p.html", b"follow bad"))
    assert r.returncode != 0 and not r.stdout, target

with tempfile.TemporaryDirectory() as d:
    with open(os.path.join(d, "secret.html"), "wb") as f:
        f.write(b"<h1>not explicitly bundled</h1>")
    result = browse(bundle(PAGES, b"open /secret.html"), cwd=d)
    assert result.returncode != 0 and not result.stdout

for bad in [
    bundle(PAGES + PAGES[:1], open_a),
    bundle([(b"/a/../index.html", A)], open_a),
    bundle(PAGES, b"open /INDEX.html"),
    bundle(PAGES, b"follow read"),
    bundle(PAGES, b"open index.html"),
    bundle(PAGES, open_a, b"follow READ"),
    bundle(PAGES, open_a, *[b"back"] * 128),
    bundle(PAGES, open_a)[:-1],
    b"KITESURF/1\npage /a 42\nx\nrun\nopen /a\n",
    b"x" * (2097152 + 1),
]:
    result = browse(bad)
    assert result.returncode != 0 and not result.stdout

print("Bundled navigation, history, screenshots, bounds, and no-filesystem tests passed")
