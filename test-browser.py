import subprocess
import xml.etree.ElementTree as ET

EXE = "./out/kitesurf"
NS = {"s": "http://www.w3.org/2000/svg"}

def run(data):
    return subprocess.run([EXE], input=data, capture_output=True, timeout=5)

def check(html):
    result = run(html)
    assert result.returncode == 0, result.stderr
    root = ET.fromstring(result.stdout)
    assert root.tag == "{http://www.w3.org/2000/svg}svg"
    return root.findall("s:text", NS)

nodes = check(open("fixtures/hello.html", "rb").read())
words = [t.text for t in nodes]
assert words[:3] == ["Kitesurf", "in", "Goose"]
assert "AOT." in words and "&" in words and "→" in words
assert nodes[0].get("fill") == "#2755a8"
assert nodes[0].get("font-size") == "38"
assert all(t.get("font-size") == "20" for t in nodes[words.index("Local"):])
assert nodes[words.index("GooseW")].get("font-weight") == "bold"
assert int(nodes[words.index("The")].get("y")) > int(nodes[0].get("y"))
assert [t.text for t in check(b"<p data-v='>'>A<!--hidden-->B<script>bad <tag></script>C</p>")] == ["A", "B", "C"]
assert [t.text for t in check(b"<p>&lt;test&gt;<br>literal & non-entity")] == ["<test>", "literal", "&", "non-entity"]
assert check(b"") == []
escaped = check(b"<p style='color: url(https://example.test/)'>ok</p>")
assert escaped[0].get("fill") == "#171717"
assert run(b"x" * 262145).returncode != 0
assert run(b"<div>" * 65).returncode != 0
assert run(b"<br>" * 8192).returncode != 0
assert run(b"<p>same test</p>").stdout == run(b"<p>same test</p>").stdout
print("Renderer smoke, style, text escaping, bounds and deterministic-output checks passed")

nodes = check(open("fixtures/styles.html", "rb").read())
words = {t.text: t for t in nodes}
for label, color, size in [
    ("First", "#147c65", "20"),
    ("Inherited", "#147c65", "20"),
    ("Second", "#5522cc", "20"),
    ("Inline", "#ffaa00", "23"),
    ("Important", "#aa0000", "15"),
    ("InlineImportant", "#0000ff", "15"),
]:
    assert words[label].get("fill") == color, (label, words[label].attrib)
    assert words[label].get("font-size") == size, (label, words[label].attrib)
assert "OmitMe" not in words and "OmitChildren" not in words
assert "Shown" in words and words["First"].get("font-weight") is None
assert int(words["Before"].get("y")) < int(words["Block"].get("y")) < int(words["After"].get("y"))
assert run(b"<style>" + b"p{color:red}" * 257 + b"</style><p>X</p>").returncode != 0
assert check(b"<style>p{color:red</style><p>X</p>")[0].get("fill") == "#171717"
assert check(b"<style>p{color:red;color:invalid}</style><p>X</p>")[0].get("fill") == "#ff0000"
assert check(b"<style>.A{color:red}</style><p class=a>X</p>")[0].get("fill") == "#171717"
assert check(b"<style>.A{color:red}</style><p CLASS='b A   c'>X</p>")[0].get("fill") == "#ff0000"
print("Stylesheet selector, cascade, inheritance, display and bounded-parser checks passed")

def point(html, word):
    token = next(t for t in check(html) if t.text == word)
    return int(token.get("x")), int(token.get("y"))

cases = [
    (point(b"A <span> B</span>", "B") == point(b"A B", "B"), "one space across inline nodes"),
    (point(b"A<br><br>B", "B")[1] > point(b"A<br>B", "B")[1], "consecutive breaks"),
    (point(b"&quot; Z", "Z") == point(b'" Z', "Z"), "entity width"),
    (point("é Z".encode(), "Z") == point(b"e Z", "Z"), "UTF-8 scalar width"),
]
assert all(ok for ok, _ in cases), [name for ok, name in cases if not ok]
assert point(b"<br>B", "B")[1] > point(b"B", "B")[1]
assert point(b"A <br> B", "B")[0] == point(b"B", "B")[0]
assert point(b"x" * 93 + b" <span> Z</span>", "Z") == (24, 72)
assert point(b"x" * 93 + b"<span>Z</span>", "Z")[1] == 48
assert point(b"<span style='font-size:30px'>Tall</span><br>Z", "Z")[1] == 86
print("Inline whitespace, explicit breaks, line height, and approximate wrap checks passed")

prefix = b"<p>" + b"x " * 44
plain = point(prefix + b"abcdef</p>", "abcdef")
styled = check(prefix + b"abc<span style='color:red'>def</span></p>")
abc, end = styled[-2:]
assert (int(abc.get("x")), int(abc.get("y"))) == plain == (24, 72)
assert (end.text, end.get("x"), end.get("y"), end.get("fill")) == ("def", "48", "72", "#ff0000")
assert point(prefix + b"abc<!--ignored--><i style='display:none'>hidden</i>def</p>", "abc") == plain
fits = b"<p>" + b"x " * 43
assert point(fits + b"abc<span>def</span></p>", "abc") == point(fits + b"abcdef</p>", "abcdef")
assert point(b"<p style='font-size:15px'>abcdef Z</p>", "Z") == point(
    b"<p style='font-size:15px'>abc<span>def</span> Z</p>", "Z"
)
assert point(b"abc<span>def</span><div>Z</div>", "Z") == point(b"abcdef<div>Z</div>", "Z")
print("Unbroken styled words, exact fit, hidden fragments, odd sizes, and block boundaries passed")

def bitmap(html):
    result = subprocess.run([EXE, "--ppm"], input=html, capture_output=True, timeout=5)
    assert result.returncode == 0, result.stderr
    header = b"P6\n800 600\n255\n"
    assert result.stdout.startswith(header)
    rgb = result.stdout[len(header):]
    assert len(rgb) == 800 * 600 * 3
    return rgb

def colors(rgb):
    return set(zip(rgb[0::3], rgb[1::3], rgb[2::3]))

white = (255, 255, 255)
red = (255, 0, 0)
assert colors(bitmap(b"")) == {white}
example = b"<style>.red{color:red}</style><p class=red>A &amp; B</p><p style='display:none'>C</p>"
pixels = bitmap(example)
assert colors(pixels) == {red, white}
assert pixels == bitmap(example)
assert pixels == bitmap(b"<p style='color:red'>A &amp; B</p>")
assert colors(bitmap(b"<br>" * 25 + b"<p style='color:red'>A</p>")) == {white}
assert colors(bitmap(b"<p style='color:red'>" + b"A" * 1000 + b"</p>")) == {red, white}
assert subprocess.run([EXE, "--unknown"], capture_output=True, timeout=5).returncode != 0
print("Direct bitmap size, color, hidden content, clipping, and determinism checks passed")

# Plain controls use the shared paint list, not an embedded/live SVG element.
field = b"<input value='&lt;safe&gt; &amp;amp;' />"
result = run(field)
svg = ET.fromstring(result.stdout)
rects = svg.findall("{*}rect")
assert len(rects) == 3, result.stdout
assert (rects[1].get("x"), rects[1].get("y"), rects[1].get("width"), rects[1].get("height")) == ("24", "32", "176", "24")
assert svg.find("{*}text").text == "<safe> &amp;"
assert not svg.findall("{*}safe")
rgb = bitmap(field)
def pixel(x, y):
    i = (y*800+x)*3
    return tuple(rgb[i:i+3])
assert pixel(23,32) == white and pixel(24,32) == (115,115,115)
assert pixel(199,55) == (115,115,115) and pixel(200,55) == white
assert pixel(25,33) == white
assert bitmap(b"<input type=password value=secret><input hidden value=secret>") == bitmap(b"")
assert bitmap(b"<input value='" + b"A"*40 + b"'>") == bitmap(b"<input value='" + b"A"*20 + b"'>")
assert bitmap(b"<input value='&amp;amp;'>") != bitmap(b"<input value='&amp;'>")
print("Literal input paint, exact border pixels, clipping, and hidden inputs passed")

# A nearer .branch does not satisfy the child step; the outer .branch still can.
from pathlib import Path
fixture = Path("fixtures/selector-chains.html").read_bytes()
svg = ET.fromstring(run(fixture).stdout)
styles = {t.text: (t.get("fill"), t.get("font-size")) for t in svg.findall("s:text", NS)}
assert styles == {
    "Deep": ("#aa1111", "30"), "Tie": ("#331177", "16"),
    "Specific": ("#338822", "16"), "Priority": ("#ff0000", "16"),
    "Direct": ("#0000ff", "16"), "Shown": ("#171717", "16"),
    "Outside": ("#000000", "16"),
}, styles
assert sum(r.get("fill") == "#ddeeff" for r in svg.findall("s:rect", NS)) == 3
assert bitmap(b"<style>section > p{color:red}</style><section><p>A</p></section>") == bitmap(
    b"<section><p style='color:red'>A</p></section>"
)
for unsupported in (b"section >> p", b"section > > p", b"section + p", b"section p >",
                    b"section/* comment only */p", b"* " * 8 + b"p"):
    markup = b"<style>" + unsupported + b"{color:red}</style><section><p>A</p></section>"
    assert check(markup)[0].get("fill") == "#171717", unsupported

from session_test_support import Client, bundle, render
with Client() as c:
    c.send(bundle([(b"/selectors", fixture)]))
    assert c.line() == b"ready"
    c.command(b"open /selectors")
    c.command(b"text #gone", b"missing")
    c.frame(b"text #shown", b"text", b"Shown")
    c.frame(b"snapshot", b"png", render(fixture))
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0
print("CSS ancestry, specificity, malformed selectors and native session visibility passed")

attrs = Path("fixtures/attribute-selectors.html").read_bytes()
svg = ET.fromstring(run(attrs).stdout)
styles = {t.text: (t.get("fill"), t.get("font-size")) for t in svg.findall("s:text", NS)}
assert styles == {
    "First": ("#118811", "30"), "Second": ("#0000ff", "16"),
    "Nested": ("#008080", "16"), "Empty": ("#008080", "16"),
    "Other": ("#171717", "16"),
}, styles
assert sum(r.get("fill") == "#ddeeff" for r in svg.findall("s:rect", NS)) == 1
assert bitmap(b"<style>p[data-role='one, two']{color:red}</style><p data-role='one, two'>A</p>") == bitmap(
    b"<p data-role='one, two' style='color:red'>A</p>"
)
print("Attribute selectors paint the expected cascade and do not match inside unrelated attributes")


attribute_values = Path("fixtures/attribute-value-selectors.html").read_bytes()
paints = {t.text: (t.get("fill"), t.get("font-size")) for t in check(attribute_values)}
assert paints == {
    "One": ("#008800","16"), "Two": ("#0000ff","30"),
    "Three": ("#171717","16"), "Four": ("#171717","16"),
    "EmptyKey": ("#171717","16"), "Unmatched": ("#171717","16"),
}, paints
print("Attribute-value operators also control actual CSS paint and cascade")

siblings = Path("fixtures/sibling-selectors.html").read_bytes()
svg = ET.fromstring(run(siblings).stdout)
paints = {t.text: (t.get("fill"), t.get("font-size")) for t in svg.findall("s:text", NS)}
for label, style in {
    "First": ("#008800", "16"), "Second": ("#000000", "16"),
    "Third": ("#0000ff", "30"), "Fourth": ("#0000ff", "30"),
    "Nested": ("#000000", "16"), "Outside": ("#000000", "16"),
    "Innerone": ("#aa0000", "16"), "Innertwo": ("#800080", "16"),
}.items():
    assert paints[label] == style, (label, paints)
assert sum(r.get("fill") == "#ddeeff" for r in svg.findall("s:rect", NS)) == 1
assert bitmap(b'<style>#a+p{color:blue}</style><div id="a"></div>Text<p>B</p>') == bitmap(
    b'<div id="a"></div>Text<p style="color:blue">B</p>')
print("Sibling selectors control SVG and PNG paint and ignore intervening text")

children = Path("fixtures/child-pseudos.html").read_bytes()
svg = ET.fromstring(run(children).stdout)
paints = {t.text: (t.get("fill"), t.get("font-size")) for t in svg.findall("s:text", NS)}
for label, style in {
    "First": ("#008800", "16"), "Middle": ("#000000", "16"),
    "Last": ("#0000ff", "16"), "Only": ("#aa0000", "30"),
    "AfterHidden": ("#000000", "16"),
}.items():
    assert paints[label] == style, (label, paints)
assert sum(r.get("fill") == "#ddeeff" for r in svg.findall("s:rect", NS)) == 3
assert bitmap(b'<style>p:only-child{color:blue}</style><div>A <p>B</p> C</div>') == bitmap(
    b'<div>A <p style="color:blue">B</p> C</div>')
print("Structural pseudo-classes match element children and have class specificity")

nowrap = Path("fixtures/white-space.html").read_bytes()
xy = {t.text: (int(t.get("x")), int(t.get("y"))) for t in check(nowrap)}
for left, right in [("Fire","Snow"),("Dusk","Moon"),("Blue","Gold"),("Silk","Wool")]:
    assert xy[right] == (xy[left][0]+40,xy[left][1]), (left,right,xy)
for left, right in [("Warm","Cold"),("Fire","Rain"),("Dawn","Star")]:
    assert xy[right] == (xy[left][0],xy[left][1]+24), (left,right,xy)
assert bitmap(b'<div style="width:48px;white-space:nowrap">Fire      Snow</div>') == bitmap(
    b'<div style="width:100px">Fire Snow</div>')
print("No-wrap paint retains collapsed spaces, explicit breaks, cascade and inheritance")

alignment = Path("fixtures/text-alignment.html").read_bytes()
runs = {t.text: (int(t.get("x")), int(t.get("y"))) for t in check(alignment)}
assert runs == {
    "Start": (34,58), "Center": (134,102), "Right": (242,146),
    "FirstSecond": (62,190), "ThirdWord": (78,214), "Fourth": (102,238),
    "Inherited": (58,282), "Override": (34,306),
}, runs
normal = bitmap(b'<div style="width:160px">Start</div>')
center = bitmap(b'<div style="width:160px;text-align:center">Start</div>')
for x0, x1 in ((24,84), (184,200)):
    for y in range(32,49):
        assert center[3*(800*y+x0):3*(800*y+x1)] == bytes([255])*(3*(x1-x0))
for y in range(32,49):
    assert normal[3*(800*y+24):3*(800*y+64)] == center[3*(800*y+84):3*(800*y+124)]
assert point(b'<div style="width:4px;text-align:right">Overflow</div>', "Overflow")[0] == 24
assert point(b'<div style="width:180px;text-align:center">First<span style="text-align:right">Second</span></div>',"First")[0] == 70
print("Inline line alignment, block inheritance, wraps, resets and exact pixel translation passed")

visibility = Path("fixtures/visibility.html").read_bytes()
svg = ET.fromstring(run(visibility).stdout)
texts = {t.text: (int(t.get("x")), int(t.get("y"))) for t in svg.findall("s:text", NS)}
assert set(texts) == {"VisibleAgain", "ResetVisible", "ShownValue", "AfterPanel"}, texts
unhidden = ET.fromstring(run(visibility.replace(b"#panel { visibility:hidden;",b"#panel { visibility:visible;")).stdout)
all_texts = {t.text: (int(t.get("x")),int(t.get("y"))) for t in unhidden.findall("s:text", NS)}
assert all(all_texts[k] == xy for k,xy in texts.items()), (all_texts,texts)
assert texts["AfterPanel"][1] > texts["ShownValue"][1]
rect_colors = {r.get("fill") for r in svg.findall("s:rect", NS)}
assert {"#ee0033", "#ff66aa"}.isdisjoint(rect_colors) and "#ddeecc" in rect_colors, rect_colors
pixels = bitmap(visibility)
assert bytes.fromhex("ff66aa") not in pixels and bytes.fromhex("ee0033") not in pixels
assert bytes.fromhex("ddeecc")*12 in pixels
without = ET.fromstring(run(visibility.replace(b"visibility:hidden; border",b"display:none; border")).stdout)
after = next(t for t in without.findall("s:text", NS) if t.text == "AfterPanel")
assert int(after.get("y")) < texts["AfterPanel"][1]
print("Visibility preserves flow and input boxes while omitting hidden text, fills and borders")
