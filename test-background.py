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

from pathlib import Path
boxes = Path("fixtures/block-dimensions.html").read_bytes()
svg = output(boxes)
assert rectangles(svg) == [
    ("24", "32", "120", "56", "#aaaacc"),
    ("24", "32", "80", "24", "#ddeeff"),
    ("24", "56", "120", "32", "#ddeeff"),
    ("24", "88", "44", "16", "#0000ff"),
    ("24", "104", "100", "48", "#ffeedd"),
], rectangles(svg)
nodes = {t.text: (t.get("x"), t.get("y")) for t in ET.fromstring(svg).findall("{*}text")}
assert nodes["alpha"][1] == nodes["beta"][1]
assert nodes["gamma"][1] != nodes["beta"][1]
assert nodes["delta"][1] == nodes["epsilon"][1] == nodes["zeta"][1]
ppm = output(boxes, "--ppm")
assert rgb_at(ppm, 103, 55) == (221, 238, 255)
assert rgb_at(ppm, 104, 55) == (170, 170, 204)
assert rgb_at(ppm, 144, 56) == (255, 255, 255)
assert rgb_at(ppm, 67, 103) == (0, 0, 255)
assert rgb_at(ppm, 68, 103) == (255, 255, 255)
overflow = output(b"<div style='height:4px;background-color:red'>A<br>B</div><div style='height:8px;background-color:blue'></div>")
assert rectangles(overflow) == [
    ("24", "32", "746", "4", "#ff0000"), ("24", "36", "746", "8", "#0000ff"),
]
assert b">B</text>" in overflow
print("Block dimensions cascade, nested available width, wrap, overflow, and pixels passed")
narrow_input = output(b"<div style='width:32px'><input value='x'></div>")
assert rectangles(narrow_input)[0][:4] == ("24", "32", "176", "24")

padded = Path("fixtures/block-padding.html").read_bytes()
svg = output(padded)
assert rectangles(svg) == [
    ("24", "32", "130", "75", "#aaaacc"),
    ("36", "37", "110", "13", "#ddeeff"),
    ("36", "50", "110", "52", "#ffeedd"),
    ("24", "107", "48", "16", "#0000ff"),
], rectangles(svg)
nodes = {t.text: (t.get("x"), t.get("y")) for t in ET.fromstring(svg).findall("{*}text")}
assert nodes["alpha"] == ("38", "68")
assert nodes["beta"][1] == "68"
assert nodes["gamma"] == ("38", "92")
assert nodes["delta"][0] == "24"
assert nodes["delta"][1] == nodes["zeta"][1]
ppm = output(padded, "--ppm")
assert rgb_at(ppm, 35, 40) == (170, 170, 204)
assert rgb_at(ppm, 36, 40) == (221, 238, 255)
assert rgb_at(ppm, 145, 101) == (255, 238, 221)
assert rgb_at(ppm, 146, 101) == (170, 170, 204)
assert rgb_at(ppm, 153, 106) == (170, 170, 204)
assert rgb_at(ppm, 154, 106) == (255, 255, 255)
print("Block padding shorthand, side priority, nested pixels and word wrapping passed")

margined = Path("fixtures/block-margins.html").read_bytes()
svg = output(margined)
expected = [
    ("24", "32", "120", "40", "#aaaacc"),
    ("48", "32", "72", "16", "#ddeeff"),
    ("36", "48", "100", "10", "#ffeedd"),
    ("94", "58", "40", "8", "#0000ff"),
    ("24", "66", "124", "6", "#ff0000"),
]
assert rectangles(svg) == expected, rectangles(svg)
ppm = output(margined, "--ppm")
assert rgb_at(ppm, 47, 33) == (170, 170, 204)
assert rgb_at(ppm, 48, 33) == (221, 238, 255)
assert rgb_at(ppm, 120, 33) == (170, 170, 204)
assert rgb_at(ppm, 94, 58) == (0, 0, 255)
assert rgb_at(ppm, 134, 58) == (170, 170, 204)
assert rgb_at(ppm, 147, 66) == (255, 0, 0)
assert rectangles(output(margined.replace(b"0 8px 0 12px;", b"0 8px 0 12px; margin: 4px 50px; margin-left: -10px;"))) == expected
assert rectangles(output(b"<div style='width:61px;margin:0 auto;height:10px;background-color:red'></div>")) == [
    ("366", "32", "61", "10", "#ff0000")]
print("Horizontal block margin cascade, centering, overflow, and exact pixels passed")

bordered = Path("fixtures/block-borders.html").read_bytes()
svg = output(bordered)
r = rectangles(svg)
for expected in [
    ("24", "32", "134", "48", "#aaaacc"),
    ("24", "32", "134", "3", "#113344"),
    ("31", "39", "120", "16", "#ffeedd"),
    ("31", "39", "120", "2", "#008800"),
    ("67", "55", "48", "14", "#ccddff"),
    ("24", "80", "20", "7", "#0000ff"),
]:
    assert expected in r, (expected,r)
ppm = output(bordered, "--ppm")
for x,y,rgb in [
    (24,32,(17,51,68)), (156,78,(17,51,68)), (157,80,(255,255,255)),
    (27,35,(170,170,204)), (30,39,(170,170,204)),
    (31,39,(0,136,0)), (33,41,(255,238,221)), (149,52,(0,136,0)),
    (67,55,(204,221,255)), (114,68,(204,221,255)),
    (31,69,(255,0,0)), (34,72,(255,0,0)), (35,72,(170,170,204)),
    (24,80,(0,0,255)), (44,80,(255,255,255)),
]:
    assert rgb_at(ppm,x,y) == rgb, (x,y,rgb_at(ppm,x,y),rgb)
assert rectangles(output(bordered.replace(b"border: 5px solid red; border: none",
    b"border: 5px solid red; border: none; border: 8px dashed blue"))) == r
print("Solid and transparent block borders: cascade, nesting, pixels and zero content")

sized = Path("fixtures/block-box-sizing.html").read_bytes()
svg = output(sized)
for expected in [
    ("24", "32", "120", "67", "#aaaacc"),
    ("54", "32", "60", "24", "#ffeedd"),
    ("59", "38", "50", "5", "#008800"),
    ("76", "56", "16", "16", "#ccddff"),
    ("31", "89", "106", "10", "#ffeedd"),
]:
    assert expected in rectangles(svg), (expected,rectangles(svg))
ppm = output(sized, "--ppm")
for x,y,rgb in [
    (53,32,(170,170,204)), (54,32,(17,51,68)), (56,34,(255,238,221)),
    (59,38,(0,136,0)), (109,38,(255,238,221)), (113,55,(17,51,68)),
    (76,56,(204,221,255)), (91,71,(204,221,255)), (92,71,(170,170,204)),
    (24,72,(0,0,255)), (73,88,(0,0,255)), (74,88,(170,170,204)),
    (31,89,(17,51,68)), (33,91,(255,238,221)), (31,98,(17,51,68)),
    (31,99,(255,255,255)),
]:
    assert rgb_at(ppm,x,y) == rgb, (x,y,rgb_at(ppm,x,y),rgb)
print("Block box-sizing: explicit border boxes, clamped insets, auto sizes, and pixel boundaries")

limited = Path("fixtures/block-size-limits.html").read_bytes()
svg = output(limited)
for expected in [
    ("24", "32", "120", "59", "#aaaacc"),
    ("49", "32", "70", "20", "#ffeedd"),
    ("98", "52", "46", "16", "#ccddff"),
    ("24", "68", "120", "17", "#ffeedd"),
    ("26", "70", "35", "18", "#008800"),
    ("24", "85", "120", "6", "#0000ff"),
]:
    assert expected in rectangles(svg), (expected,rectangles(svg))
ppm = output(limited, "--ppm")
for x,y,rgb in [
    (48,32,(170,170,204)), (49,32,(17,51,68)), (51,34,(255,238,221)),
    (118,51,(17,51,68)), (119,51,(170,170,204)),
    (97,52,(170,170,204)), (98,52,(204,221,255)),
    (26,84,(0,136,0)), (26,85,(0,0,255)), (26,90,(0,0,255)),
    (24,91,(255,255,255)),
]:
    assert rgb_at(ppm,x,y) == rgb, (x,y,rgb_at(ppm,x,y),rgb)
print("Block size limits: constrained auto widths, minimum priority, overflow paint order and reset")
