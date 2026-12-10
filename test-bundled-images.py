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

# CSS sizing changes both paint and flow. A single explicit dimension keeps
# the intrinsic ratio, and a clipped destination still samples both source rows.
styled = b'''<style>img{width:4px} #tall {width:auto;height:3px}</style>
<img src="/a.ppm"><img id="tall" src="/a.ppm">
<div style="margin-left:775px"><img src="/a.ppm"></div>'''
src = bundle([page(b"/index.html", styled), image(b"/a.ppm", pixels)], b"open /index.html")
expected = bytearray(WHITE * (800 * 600))
paint(expected, 24, 32, ((RED, RED, GREEN, GREEN), (RED, RED, GREEN, GREEN),
                         (BLUE, BLUE, INK, INK), (BLUE, BLUE, INK, INK)))
paint(expected, 24, 36, ((RED, GREEN, GREEN), (BLUE, INK, INK), (BLUE, INK, INK)))
paint(expected, 799, 39, ((RED,), (RED,), (BLUE,), (BLUE,)))
assert as_rgb(browse(src)) == expected
assert png_rgb(browse(src, png=True)) == expected

# Replaced block boxes use the same padding, border and auto margins as
# normal blocks. Its inner pixels use the border-box content size.
boxed = b'''<div style="width:24px"><img src="/a.ppm"
style="box-sizing:border-box;width:10px;height:8px; padding:1px;
border:2px solid #ff0000;margin:auto;background-color:#0000ff"></div>'''
src = bundle([page(b"/index.html", boxed), image(b"/a.ppm", pixels)], b"open /index.html")
rgb = as_rgb(browse(src))
assert pixel(rgb, 30, 32) == WHITE and pixel(rgb, 31, 32) == RED
assert pixel(rgb, 33, 34) == BLUE and pixel(rgb, 34, 35) == RED
assert pixel(rgb, 36, 36) == INK and pixel(rgb, 41, 36) == WHITE

# A 1-pixel asset cannot bypass the raster budget by scaling up repeatedly.
src = bundle([page(b"/index.html",b'<img style="width:256px" src="/a.ppm">'
                   b'<img src="/a.ppm">'), image(b"/a.ppm",other)], b"open /index.html")
rgb = as_rgb(browse(src))
assert pixel(rgb,279,287) == BLUE and pixel(rgb,24,288) == WHITE

# Zero-size CSS preserves normal box handling, but never samples the raster.
src = bundle([page(b"/index.html",b'<img style="width:0px" src="/a.ppm">'
                   b'<img src="/a.ppm">'), image(b"/a.ppm",other)], b"open /index.html")
rgb = as_rgb(browse(src))
assert pixel(rgb,24,32) == BLUE and pixel(rgb,24,33) == WHITE
# A max-width constrains the requested width before deriving auto height.
src = bundle([page(b"/index.html",b'<img style="width:8px;max-width:6px" src="/a.ppm">'
                   b'<img src="/a.ppm">'), image(b"/a.ppm",pixels)], b"open /index.html")
rgb = as_rgb(browse(src))
assert pixel(rgb,29,37) == INK and pixel(rgb,30,37) == WHITE
assert pixel(rgb,24,38) == RED and pixel(rgb,24,39) == BLUE
print("Scaled images: exact aspect, source sampling, clipping, box paint and raster work budget")

# A taller second inline raster lowers the first one's baseline, and an
# explicit break starts a new line with unadjusted ascent.
inline = b'''<img style="display:inline;width:10px;height:4px" src="/a.ppm"><img
style="display:inline;width:4px;height:24px" src="/a.ppm"><br><img
style="display:inline" src="/a.ppm">'''
src = bundle([page(b"/index.html",inline), image(b"/a.ppm",pixels)], b"open /index.html")
rgb = as_rgb(browse(src))
assert pixel(rgb,24,51) == WHITE and pixel(rgb,24,52) == RED
assert pixel(rgb,33,55) == INK and pixel(rgb,34,32) == RED
assert pixel(rgb,37,55) == INK and pixel(rgb,24,78) == RED
assert png_rgb(browse(src,png=True)) == rgb

# Replaced inline boxes can wrap on either side, with or without whitespace.
inline = b'<div style="width:18px">AA<img style="display:inline;width:4px" src="/a.ppm">BB</div>'
src = bundle([page(b"/index.html",inline), image(b"/a.ppm",pixels)], b"open /index.html")
rgb = as_rgb(browse(src))
assert pixel(rgb,40,44) == WHITE and pixel(rgb,24,68) == RED and pixel(rgb,27,71) == INK
# The line after the image contains text, but no second copy of the raster.
assert pixel(rgb,24,92) != RED and pixel(rgb,27,95) != INK

# Insets and margins remain separate on inline rasters.
inline = b'''<img src="/a.ppm" style="display:inline;width:4px;height:4px;
padding:1px;border:1px solid red;margin-left:2px;background-color:blue">'''
src = bundle([page(b"/index.html",inline), image(b"/a.ppm",pixels)], b"open /index.html")
rgb = as_rgb(browse(src))
assert pixel(rgb,25,40) == WHITE and pixel(rgb,26,40) == RED
assert pixel(rgb,27,41) == BLUE and pixel(rgb,28,42) == RED and pixel(rgb,31,45) == INK
print("Inline rasters: shared baseline, retroactive lift, wrap and box spacing")

hidden = b'''<div style="visibility:hidden"><img src="/a.ppm"><img
style="visibility:visible" src="/a.ppm"></div>'''
src = bundle([page(b"/index.html",hidden), image(b"/a.ppm",pixels)], b"open /index.html")
rgb = as_rgb(browse(src))
assert pixel(rgb,24,32) == WHITE and pixel(rgb,24,33) == WHITE
assert pixel(rgb,24,34) == RED and pixel(rgb,24,35) == BLUE
assert png_rgb(browse(src,png=True)) == rgb
print("Visibility retains the hidden raster's space without copying it to the viewport")
