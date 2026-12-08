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
