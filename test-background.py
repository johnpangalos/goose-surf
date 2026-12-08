"""Test block background paint through the native binary's SVG and PPM outputs."""
import subprocess
import xml.etree.ElementTree as ET

EXE = "./out/kitesurf"
PPM = b"P6\n800 600\n255\n"

def output(html, *args):
    return subprocess.run([EXE, *args], input=html, check=True, capture_output=True, timeout=5).stdout

def rgb_at(data, x, y):
    i = len(PPM) + (y * 800 + x) * 3
    return tuple(data[i:i+3])

def rectangles(svg):
    return [(e.get("x"), e.get("y"), e.get("width"), e.get("height"), e.get("fill"))
            for e in ET.fromstring(svg).findall("{*}rect") if e.get("x") is not None]

html = b"""<style>
div{background-color:#aac}
#inner{background-color:#700 !important}
</style><div>A<div id="inner" style="background-color:blue">B</div>C</div>
<p style="background-color:#def;background-color:nope">D</p>
<p style="background-color:blue;background-color:transparent">E</p>
<span style="background-color:blue">F</span>
<p style="display:none;background-color:red">G</p>
<div></div>"""
svg = output(html)
assert rectangles(svg) == [
    ("24", "32", "746", "72", "#aaaacc"),
    ("24", "56", "746", "24", "#770000"),
    ("24", "104", "746", "24", "#ddeeff"),
], rectangles(svg)
a = svg.index(b">A</text>")
b = svg.index(b">B</text>")
assert svg.index(b'fill="#aaaacc"') < a < svg.index(b'fill="#770000"') < b

ppm = output(html, "--ppm")
assert ppm.startswith(PPM)
assert rgb_at(ppm, 23, 40) == (255, 255, 255)
assert rgb_at(ppm, 24, 32) == (170, 170, 204)
assert rgb_at(ppm, 769, 56) == (119, 0, 0)
assert rgb_at(ppm, 770, 56) == (255, 255, 255)
assert rgb_at(ppm, 40, 80) == (170, 170, 204)
assert rgb_at(ppm, 40, 104) == (221, 238, 255)
assert rgb_at(ppm, 40, 128) == (255, 255, 255)
assert (23, 23, 23) in set(zip(ppm[len(PPM)::3], ppm[len(PPM)+1::3], ppm[len(PPM)+2::3]))
edge = output(b"<br>" * 23 + b"<div style='background-color:blue'>Z</div>", "--ppm")
assert rgb_at(edge, 24, 583) == (255, 255, 255)
assert rgb_at(edge, 24, 584) == (0, 0, 255)
assert rgb_at(edge, 24, 599) == (0, 0, 255)
above = output(b"<p style='background-color:blue;font-size:72px'>Z</p>", "--ppm")
assert rgb_at(above, 24, 0) == (0, 0, 255)
assert ppm == output(html, "--ppm")
print("Block background cascade, ordering, pixel bounds, clipping, and determinism passed")
