"""Decode Goose screenshots independently with Pillow and libwebp."""
import base64
import io
import json
from pathlib import Path
import subprocess

from PIL import Image, ImageChops, ImageStat

ROOT = Path(__file__).resolve().parent
# Odd dimensions exercise padding in both luma and subsampled chroma.
size = (251, 135)
commands = [dict(t="commit", url="https://fixture.invalid/",
                 metrics=dict(width=size[0], height=size[1], deviceScaleFactor=1),
                 html="""<!doctype html><style>
                    body{margin:0}div{width:221px;height:104px;color:white;font:bold 34px Arial;
                    background:linear-gradient(43deg,#bb2277,#ffed23,#4a6486)}
                    </style><div>Goose 42!</div>""")]


def command(method, **params):
    commands.append(dict(t="cdp", id=len(commands), method=method, params=params))


command("Page.captureScreenshot", format="png")
command("Page.captureScreenshot", format="webp")
for quality in (100, 0, 80, 99):
    command("Page.captureScreenshot", format="webp", quality=quality)
command("Emulation.setDefaultBackgroundColorOverride", color=dict(r=0, g=0, b=0, a=0))
command("Page.captureScreenshot", format="webp", quality=80)
run = subprocess.run(
    ["out/ks-engine", "out/assets"], cwd=ROOT, env={}, check=True, timeout=20,
    input="".join(json.dumps(c) + "\n" for c in commands), text=True, capture_output=True,
)
replies = [json.loads(line) for line in run.stdout.splitlines()]
assert not any("error" in reply for reply in replies), replies
images = [base64.b64decode(r["result"]["data"]) for r in replies if "data" in r.get("result", {})]
png, default, full, low, medium, high, transparent = images
decoded = [Image.open(io.BytesIO(data)).convert("RGBA") for data in images]
assert all(im.size == size for im in decoded)
assert decoded[0].tobytes() == decoded[1].tobytes() == decoded[2].tobytes()
assert all(data[12:16] == b"VP8 " for data in (low, medium, high))
assert len(low) < len(high)
reference = decoded[0].convert("RGB")
errors = [sum(ImageStat.Stat(ImageChops.difference(reference, im.convert("RGB"))).mean) / 3
          for im in decoded[3:6]]
assert errors[2] < errors[0] and errors[1] < 10, errors
assert decoded[-1].getpixel((250, 134))[3] == 0
assert decoded[-1].getpixel((22, 38))[3] == 255
print("Lossless WebP, three lossy qualities and transparent edges passed")
