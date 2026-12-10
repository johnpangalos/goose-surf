import os
import struct
import subprocess
import tempfile
import zlib
from pathlib import Path

EXE = Path("./out/kitesurf").resolve()
WHITE = b"\xff\xff\xff"
RED, GREEN, BLUE = b"\xff\0\0", b"\0\xff\0", b"\0\0\xff"
INK = b"\1\x0a\xff"


def ppm(w, h, pixels):
    return f"P6\n{w} {h}\n255\n".encode() + pixels


def bundle(frames, *commands):
    return b"KITESURF/1\n" + b"".join(
        b"%s %s %d\n%s\n" % (kind, path, len(data), data) for kind, path, data in frames
    ) + b"run\n" + b"".join(cmd + b"\n" for cmd in commands)


def browse(data, *, png=False, cwd=None, okay=True):
    result = subprocess.run([EXE, "--browse-png" if png else "--browse"], input=data,
                            capture_output=True, timeout=5, cwd=cwd)
    if okay:
        assert result.returncode == 0, result.stderr
        return result.stdout
    assert result.returncode != 0 and not result.stdout, (result.stderr, result.returncode)


def as_rgb(source):
    prefix = b"P6\n800 600\n255\n"
    assert source.startswith(prefix) and len(source) == len(prefix) + 800 * 600 * 3
    return source[len(prefix):]


def png_rgb(png):
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    encoded = bytearray()
    while pos < len(png):
        size, tag = struct.unpack_from(">I4s", png, pos)
        data = png[pos+8:pos+8+size]
        assert zlib.crc32(tag+data) == struct.unpack_from(">I", png, pos+8+size)[0]
        if tag == b"IDAT":
            encoded.extend(data)
        pos += 12 + size
    assert pos == len(png)
    pixels = zlib.decompress(encoded)
    assert len(pixels) == 600 * 2401
    assert pixels[::2401] == b"\0" * 600
    return b"".join(pixels[i+1:i+2401] for i in range(0, len(pixels), 2401))


def pixel(rgb, x, y):
    i = (y*800+x)*3
    return rgb[i:i+3]


def paint(rgb, x, y, colors):
    for j, row in enumerate(colors):
        i = ((y+j)*800+x)*3
        rgb[i:i+3*len(row)] = b"".join(row)


def image(path, source):
    return b"image", path, source


def page(path, source):
    return b"page", path, source


pixels = ppm(2, 2, RED+GREEN+BLUE+INK)
other = ppm(1, 1, BLUE)
frames = [
    page(b"/index.html", b"<a id='read' href='notes/read.html'>Read</a>"),
    page(b"/notes/read.html", b'<div style="padding:3px"><img src="tiles/a.ppm">'
        b'<img style="display:none" src="/a.ppm"><img src="/a.ppm"></div>'),
    image(b"/notes/tiles/a.ppm", pixels),
    image(b"/a.ppm", other),
]
commands = (b"open /index.html", b"follow read")
source = bundle(frames, *commands)
expected = bytearray(WHITE * (800 * 600))
paint(expected, 27, 35, ((RED, GREEN), (BLUE, INK)))
paint(expected, 27, 37, ((BLUE,),))
assert as_rgb(browse(source)) == expected
assert png_rgb(browse(source, png=True)) == expected
assert as_rgb(browse(bundle(frames, *commands, b"back"))) != expected
assert as_rgb(browse(bundle(frames, *commands, b"back", b"forward"))) == expected

with tempfile.TemporaryDirectory() as d:
    Path(d, "file.ppm").write_bytes(pixels)
    for path in [b"file.ppm", b"/file.ppm", b"../a.ppm", b"//a.ppm", b"./a.ppm",
                 b"/../a.ppm", b"/bad//a.ppm", b"/x/../../a.ppm", b"/a.ppm?x",
                 b"http://invalid.test/a.ppm", b"file:///tmp/a.ppm", b"data:image/ppm,x",
                 b"/%61.ppm", b"/A.ppm", b"a.ppm#frag", b""]:
        html = b'<img src="' + path + b'">'
        data = bundle([page(b"/notes/test.html", html), image(b"/a.ppm", pixels)],
                      b"open /notes/test.html")
        assert as_rgb(browse(data, cwd=d)) == WHITE * (800 * 600), path

for corrupt in [b"", b"p6\n2 2\n255\n"+RED*4, b"P3\n2 2\n255\n"+RED*4,
                ppm(129,1,RED*129), ppm(1,129,RED*129), ppm(0,1,b""), ppm(1,0,b""),
                b"P6\n01 1\n255\n"+RED, b"P6\n1 1\n65535\n"+RED,
                ppm(2,2,RED*3), ppm(2,2,RED*5)]:
    browse(bundle([page(b"/index.html",b"<p>safe</p>"),image(b"/bad.ppm",corrupt)],
                  b"open /index.html"), okay=False)
for path in [b"relative.ppm", b"/../a.ppm", b"/x//a.ppm", b"/bad.png"]:
    browse(bundle([page(b"/index.html",b""),image(path,pixels)],b"open /index.html"), okay=False)
for duplicate in [
    [image(b"/same.ppm", pixels), image(b"/same.ppm", pixels)],
    [image(b"/same.ppm", pixels), page(b"/same.ppm", b"")],
    [page(b"/same.ppm", b""), image(b"/same.ppm", pixels)],
    [image(f"/{i}.ppm".encode(), pixels) for i in range(17)],
]:
    browse(bundle([page(b"/index.html",b"")]+duplicate,b"open /index.html"), okay=False)

# A cropped raster must use the source's row pitch, not the clipped width.
edge = '<div style="margin-left:775px"><img src="/a.ppm"></div>'.encode()
source = bundle([page(b"/index.html", edge), image(b"/a.ppm", pixels)], b"open /index.html")
rgb = as_rgb(browse(source))
assert pixel(rgb,799,32) == RED and pixel(rgb,799,33) == BLUE
assert pixel(rgb,0,33) == WHITE

# More than four 128x128 paints cannot exceed the 65,536 pixel work limit.
big = ppm(128,128,GREEN*(128*128))
source = bundle([page(b"/index.html",b'<img src="/a.ppm">'*5),image(b"/a.ppm",big)],b"open /index.html")
rgb = as_rgb(browse(source))
assert pixel(rgb,24,543) == GREEN and pixel(rgb,24,544) == WHITE
print("Trusted PPM bundle: exact PNG and RGB, navigation, clipping, strict bounds, and no external IO")

# Binary image frames don't exempt adjacent HTML/script payloads from UTF-8 checks.
def cdp_start(frames, *, okay=True):
    payload = bundle(frames)
    data = b"bundle %d\n%s" % (len(payload), payload) + b'{"id":1,"method":"Browser.close"}\n'
    result = subprocess.run([EXE, "--cdp-tabs-fixture"], input=data,
                            capture_output=True, timeout=5)
    if okay:
        assert result.returncode == 0 and b'"id":1' in result.stdout, result.stderr
    else:
        assert result.returncode != 0 and not result.stdout
        assert b"invalid UTF-8 CDP fixture" in result.stderr or b"invalid PPM payload" in result.stderr


asset = image(b"/binary.ppm", pixels)
cdp_start([page(b"/", b'<img src="binary.ppm">'), asset])
cdp_start([page(b"/", b'<p>\xff</p>'), asset], okay=False)
cdp_start([page(b"/", b"<p>utf-8</p>"), asset,
           (b"script", b"/invalid.js", b"\xff")], okay=False)
cdp_start([page(b"/", b"<p>utf-8</p>"), image(b"/malformed.ppm", ppm(2, 2, RED))], okay=False)
print("CDP accepts RGB bytes without weakening document and script UTF-8 validation")
