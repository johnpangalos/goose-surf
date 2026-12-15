#!/usr/bin/env python3
"""Exercise the new Goose engine directly, with no Node host or network."""
import base64
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import zlib

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "out" / "assets"
ENGINE = ROOT / "out" / "ks-engine"
SIZE = (96, 64)
IMAGE = (
    "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4n"
    "GNUnxXMwMDAwMDAxAADABN4ARiFyh/cAAAAAElFTkSuQmCC"
)
HTML = f"""<title>Offline fixture</title><style>body{{background:#e8c0a0}}
#block{{width:24px;height:50%;background:#a83010}}</style>
<p id=first>Hello</p><div id=block></div><img id=picture src="data:image/png;base64,{IMAGE}">
<script>window.count=40;Promise.resolve(2).then(n=>count+=n)</script>"""
EXPR = """({mode:document.compatMode,title:document.title,
    h:document.querySelector('#block').getBoundingClientRect().height,
    result:count,image:[picture.naturalWidth,picture.naturalHeight]})"""


def dimensions(data, fmt):
    if fmt == "png":
        assert data[:16] == b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
        assert data[-8:-4] == b"IEND"
        return struct.unpack_from(">II", data, 16)
    if fmt == "jpeg":
        assert data[:2] == b"\xff\xd8" and data[-2:] == b"\xff\xd9"
        pos = 2
        while pos + 9 <= len(data):
            assert data[pos] == 255 and data[pos + 1] not in (0xDA, 0xD9)
            length = int.from_bytes(data[pos + 2:pos + 4], "big")
            assert 2 <= length <= len(data) - pos - 2
            if data[pos + 1] == 0xC0:
                height, width = struct.unpack_from(">HH", data, pos + 5)
                return width, height
            pos += 2 + length
        raise AssertionError("JPEG has no baseline frame header")
    assert fmt == "webp"
    assert data[:4] == b"RIFF" and data[8:16] == b"WEBPVP8L"
    assert struct.unpack_from("<I", data, 4)[0] + 8 == len(data)
    assert data[20] == 0x2F
    sizes = struct.unpack_from("<I", data, 21)[0]
    return (sizes & 0x3FFF) + 1, (sizes >> 14 & 0x3FFF) + 1


def cdp(id_, method, **params):
    return {"t": "cdp", "id": id_, "method": method, "params": params}


def submit(html, size, requests):
    frames = [{"t": "commit", "url": "https://fixture.invalid/", "html": html,
               "metrics": {"width": size[0], "height": size[1], "deviceScaleFactor": 1}},
              *requests]
    stdin = "".join(json.dumps(f, separators=(",", ":")) + "\n" for f in frames)
    run = subprocess.run(
        [str(ENGINE), str(ASSETS)],
        input=stdin, env={}, cwd=ROOT, capture_output=True, timeout=20, text=True, check=True,
    )
    assert run.stderr == "", run.stderr
    return [json.loads(line) for line in run.stdout.splitlines()]


def read(html):
    formats = ("png", "jpeg", "webp", "png")
    frames = [cdp(1, "Runtime.evaluate", expression=EXPR, returnByValue=True)]
    frames.extend(cdp(i, "Page.captureScreenshot", format=fmt)
                  for i, fmt in enumerate(formats, 2))
    output = submit(html, SIZE, frames)
    signals = [v for v in output if "id" not in v]
    # The pipe reports a timer deadline after each input. A local load can
    # yield before its last scheduled task, so do not insist every deadline
    # is -1. Still require one reply per input and a settled final capture.
    expected = [{"committed": True}, {"lifecycle": "DOMContentLoaded"}, {"lifecycle": "load"}]
    lifecycle = [v for v in signals if "idle" not in v]
    assert lifecycle == expected, signals
    deadlines = [v for v in signals if "idle" in v]
    assert len(deadlines) == len(frames) + 1, deadlines
    assert all(v.keys() == {"idle"} and type(v["idle"]) is int and v["idle"] >= -1
               for v in deadlines), deadlines
    assert deadlines[-1] == {"idle": -1}, deadlines
    replies = [v for v in output if "id" in v]
    assert [v["id"] for v in replies] == [f["id"] for f in frames if "id" in f]
    value = replies[0]["result"]["result"]["value"]
    data = [base64.b64decode(v["result"]["data"], validate=True) for v in replies[1:]]
    assert dimensions(data[0], "png") == SIZE
    assert dimensions(data[1], "jpeg") == SIZE
    assert dimensions(data[2], "webp") == SIZE
    assert data[3] == data[0], "Capturing other formats must not change identical PNG captures"
    return value, data[:3]


def scanlines(reply, width, height, alpha=False):
    png = base64.b64decode(reply["result"]["data"], validate=True)
    assert dimensions(png, "png") == (width, height)
    assert png[24:29] == bytes((8, 6 if alpha else 2, 0, 0, 0))
    decoder = zlib.decompressobj()
    rows = bytearray()
    pos = 8
    while pos < len(png):
        length, tag = struct.unpack_from(">I4s", png, pos)
        end = pos + 8 + length
        assert zlib.crc32(png[pos + 4:end]) == struct.unpack_from(">I", png, end)[0], tag
        if tag == b"IDAT":
            rows.extend(decoder.decompress(png[pos + 8:end]))
        pos = end + 4
    assert pos == len(png) and decoder.eof and not decoder.unused_data
    return rows


def check_capture(width, height):
    # Cross row, band and dictionary boundaries. A transparent capture and
    # a paint change between two opaque shots must leave no stale references.
    html = """<!doctype html><style>body{margin:0}
      div{width:75%;height:49px;background:#0756ce}
      b{display:block;width:25%;height:23px;background:#f1db3a}
    </style><div><b></b></div>"""
    out = submit(html, (width, height), [
        cdp(1, "Page.captureScreenshot", format="png"),
        cdp(2, "Page.captureScreenshot", format="png", omitBackground=True, sceneTicket=1),
        cdp(3, "Runtime.evaluate", expression="document.querySelector('b').style.display='none'"),
        cdp(4, "Page.captureScreenshot", format="png"),
    ])
    replies = {v["id"]: v for v in out if "id" in v}
    for key in (1, 2, 4):
        alpha = key == 2
        suffix = b"\xff" if alpha else b""
        blank = b"\0" * 4 if alpha else b"\xff" * 3
        blue, yellow = b"\x07\x56\xce" + suffix, b"\xf1\xdb\x3a" + suffix
        expected = bytearray()
        for y in range(height):
            base = width * 3 // 4 if y < 49 else 0
            mark = base // 4 if y < 23 and key != 4 else 0
            expected += b"\0" + yellow * mark + blue * (base - mark) + blank * (width - base)
        assert scanlines(replies[key], width, height, alpha) == expected, (width, height, key)


def check_noise():
    # Incompressible rows force the encoder to discard speculative output
    # and emit stored blocks. Construct the reference independently.
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    w, h = 613, 311
    rows = b"".join(b"\0" + hashlib.shake_128(str(y).encode()).digest(3 * w) for y in range(h))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    html = '<!doctype html><body style="margin:0"><img src="data:image/png;base64,' + base64.b64encode(png).decode() + '">'
    out = submit(html, (w, h), [cdp(1, "Page.captureScreenshot", format="png", skipPartial=True)])
    reply, = (v for v in out if "id" in v)
    assert scanlines(reply, w, h) == rows


# The host uses a new engine process for each top-level document.
standards = "<!doctype html>" + HTML
first, quirks, returned = (read(html) for html in (standards, HTML, standards))
assert first[0] == {"mode": "CSS1Compat", "title": "Offline fixture", "h": 0,
                    "result": 42, "image": [3, 2]}, first[0]
assert quirks[0] == {**first[0], "mode": "BackCompat", "h": 24}, quirks[0]
assert all(a != b for a, b in zip(first[1], quirks[1], strict=True)), "Geometry change must affect paint"
assert first == returned, "Returning to standards mode must restore the exact paint"
print("Offline engine: DOM and microtasks, bundled data PNG, standards/quirks switching, PNG/JPEG/WebP")

for shape in ((16, 11900), (512, 342), (1936, 804)):
    check_capture(*shape)
check_noise()
print("PNG checksums and RGB/RGBA scanlines match after edits and on high-entropy images")
