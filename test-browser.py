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
