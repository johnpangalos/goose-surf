import struct
import subprocess
import zlib
from pathlib import Path

EXE = "./out/kitesurf"

def run(mode, source):
    return subprocess.run([EXE, mode], input=source, capture_output=True, timeout=5, check=True).stdout

def rgb(png):
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    chunks = []
    while pos < len(png):
        size = struct.unpack_from(">I", png, pos)[0]
        tag = png[pos + 4:pos + 8]
        body = png[pos + 8:pos + 8 + size]
        crc = struct.unpack_from(">I", png, pos + size + 8)[0]
        assert zlib.crc32(tag + body) == crc
        chunks.append((tag, body))
        pos += size + 12
    assert pos == len(png)
    assert [tag for tag, _ in chunks] == [b"IHDR", b"IDAT", b"IEND"]
    assert struct.unpack(">IIBBBBB", chunks[0][1]) == (800, 600, 8, 2, 0, 0, 0)
    assert chunks[-1][1] == b""
    deflate = zlib.decompressobj()
    raw = deflate.decompress(chunks[1][1]) + deflate.flush()
    assert deflate.eof and not deflate.unused_data
    assert len(raw) == 2401 * 600
    rows = [raw[i:i+2401] for i in range(0, len(raw), 2401)]
    assert all(row[0] == 0 for row in rows)
    return b"".join(row[1:] for row in rows)

for html in (b"", Path("fixtures/hello.html").read_bytes(),
             Path("fixtures/styles.html").read_bytes(), b"<br>" * 25 + b"<p>offscreen</p>"):
    png = run("--png", html)
    assert png == run("--png", html)
    assert rgb(png) == run("--ppm", html).split(b"\n", 3)[3]

a = b'<a id="next" href="b.html">Next</a>'
b = b'<p style="color:red;background-color:#aac">Second page</p>'
session = b"KITESURF/1\npage /a.html %d\n%s\npage /b.html %d\n%s\nrun\nopen /a.html\nfollow next\n" % (len(a), a, len(b), b)
assert run("--browse-png", session) == run("--png", b)
print("PNG framing, chunk CRCs, zlib, exact RGB, and navigation screenshots passed")
