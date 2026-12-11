#!/usr/bin/env python3
"""Exercise the new Goose engine directly, with no Node host or network."""
import base64
import json
from pathlib import Path
import struct
import subprocess

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "out" / "assets"
ENGINE = ROOT / "out" / "ks-engine"
SIZE = (96, 64)
IMAGE = (
    "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4n"
    "GNUnxXMwMDAwMDAxAADABN4ARiFyh/cAAAAAElFTkSuQmCC"
)
HTML = f"""<title>Offline fixture</title><style>body{{background:#e8c0a0}}
#block{{width:24px;height:20px;background:#a83010}}</style>
<p id=first>Hello</p><div id=block></div><img id=picture src="data:image/png;base64,{IMAGE}">
<script>window.count=40;Promise.resolve(2).then(n=>count+=n)</script>"""
EXPR = """({mode:document.compatMode,title:document.title,
    y:document.querySelector('#first').getBoundingClientRect().y,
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


def read(docs):
    frames = []
    formats = ("png", "jpeg", "webp", "png")
    for idx, html in enumerate(docs):
        off = idx * 10
        frames.append({"t": "commit", "url": "https://fixture.invalid/", "html": html,
                       "metrics": {"width": SIZE[0], "height": SIZE[1], "deviceScaleFactor": 1}})
        frames.append(cdp(off + 1, "Runtime.evaluate", expression=EXPR, returnByValue=True))
        frames.extend(cdp(off + i, "Page.captureScreenshot", format=fmt)
                      for i, fmt in enumerate(formats, 2))
    stdin = "".join(json.dumps(f, separators=(",", ":")) + "\n" for f in frames)
    run = subprocess.run(
        [str(ENGINE), str(ASSETS)],
        input=stdin, env={}, cwd=ROOT, capture_output=True, timeout=20, text=True, check=True,
    )
    assert run.stderr == "", run.stderr
    output = [json.loads(line) for line in run.stdout.splitlines()]
    signals = [v for v in output if "id" not in v]
    # The pipe reports a timer deadline after each input. A local load can
    # yield before its last scheduled task, so do not insist every deadline
    # is -1. Still require one reply per input and a settled final capture.
    expected = [{"committed": True}, {"lifecycle": "DOMContentLoaded"}, {"lifecycle": "load"}]
    lifecycle = [v for v in signals if "idle" not in v]
    assert lifecycle == expected * len(docs), signals
    deadlines = [v for v in signals if "idle" in v]
    assert len(deadlines) == len(frames), deadlines
    assert all(v.keys() == {"idle"} and type(v["idle"]) is int and v["idle"] >= -1
               for v in deadlines), deadlines
    commands_per_doc = 2 + len(formats)
    assert all(v == {"idle": -1} for v in deadlines[commands_per_doc - 1::commands_per_doc]), deadlines
    replies = [v for v in output if "id" in v]
    assert [v["id"] for v in replies] == [f["id"] for f in frames if "id" in f]
    result = []
    for idx in range(len(docs)):
        reply = replies[idx * 5:(idx + 1) * 5]
        value = reply[0]["result"]["result"]["value"]
        data = [base64.b64decode(v["result"]["data"], validate=True) for v in reply[1:]]
        assert dimensions(data[0], "png") == SIZE
        assert dimensions(data[1], "jpeg") == SIZE
        assert dimensions(data[2], "webp") == SIZE
        assert data[3] == data[0], "Capturing other formats must not change identical PNG captures"
        result.append((value, data[:3]))
    return result


# Switch document modes twice in the same process, then check paint determinism.
standards = "<!doctype html>" + HTML
first, quirks, returned = read([standards, HTML, standards])
assert first[0] == {"mode": "CSS1Compat", "title": "Offline fixture", "y": 16,
                    "result": 42, "image": [3, 2]}, first[0]
assert quirks[0] == {**first[0], "mode": "BackCompat", "y": 8}, quirks[0]
assert all(a != b for a, b in zip(first[1], quirks[1], strict=True)), "Geometry change must affect paint"
assert first == returned, "Returning to standards mode must restore the exact paint"
print("Offline engine: DOM and microtasks, bundled data PNG, standards/quirks switching, PNG/JPEG/WebP")
