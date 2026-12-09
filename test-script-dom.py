"""Page-owned list insertion and input updates, without a fixture broker."""
import subprocess

from session_test_support import EXE, Client, bundle, render

PAGE = (b"<style>li{color:#215344}</style><h1>Scripted list</h1>"
        b"<ul id='items'></ul><p id='count'></p><input id='new'>"
        b"<button id='add' type='button'>Add local</button>")
SOURCE = b"""
document.getElementById("items").append(Object.assign(document.createElement("li"), {textContent: "Buy milk"}));
document.getElementById("items").append(Object.assign(document.createElement("li"), {textContent: "Walk the dog"}));
document.getElementById("count").textContent = document.getElementById("items").children.length + " todos";
document.getElementById("add").addEventListener("click", () => {
    document.getElementById("items").append(Object.assign(document.createElement("li"), {
        textContent: document.getElementById("new").value + ""
    }));
    document.getElementById("count").textContent = document.getElementById("items").children.length + " todos";
    document.getElementById("new").value = "";
});
"""


def doc(source):
    return PAGE + (b"<script>" + source + b"</script>" if source else b"")


def expect(c, items, count):
    c.frame(b"text #items", b"text", b" ".join(items))
    c.frame(b"text #count", b"text", count)
    c.frame(b"value #new", b"value", b"")


def escape(s):
    return s.replace(b"&", b"&amp;").replace(b"<", b"&lt;").replace(b">", b"&gt;")


def test(source, suffix):
    with Client("--script-session") as c:
        c.send(bundle([(b"/p", doc(source)), (b"/away", b"<p>Away</p>")]))
        assert c.line() == b"ready"
        c.command(b"open /p")
        seed = [b"Buy milk", b"Walk the dog"]
        expect(c, seed, b"2 todos")
        c.frame(b"text li", b"text", seed[0])
        c.command(b"settext #count host", b"unsupported")
        items = seed[:]
        for task in (b"Write &amp; tests <next>", "Test café 🙂".encode()):
            c.command(b"fill #new " + task)
            c.command(b"click #add")
            items.append(task + suffix)
            expect(c, items, str(len(items)).encode()+b" todos")
        markup = b"".join(b"<li>"+escape(x)+b"</li>" for x in items)
        expected = PAGE.replace(b"id='items'></ul>", b"id='items'>"+markup+b"</ul>").replace(
            b"id='count'></p>", b"id='count'>4 todos</p>")
        c.frame(b"snapshot", b"png", render(expected))
        c.command(b"open /away")
        c.command(b"back")
        expect(c, seed, b"2 todos")
        c.command(b"quit", b"bye")
        assert c.p.wait(timeout=5) == 0


test(SOURCE, b"")
test(SOURCE.replace(b'.value + ""', b'.value + "!"'), b"!")

with Client("--script-session") as c:
    c.send(bundle([(b"/p", doc(b""))]))
    assert c.line() == b"ready"
    c.command(b"open /p")
    expect(c, [], b"")
    c.command(b"fill #new still here")
    c.command(b"click #add", b"unsupported")
    c.frame(b"text #items", b"text", b"")
    c.frame(b"value #new", b"value", b"still here")
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

for script, error in [
    (SOURCE.replace(b'createElement("li")', b'createElement("script")'), b"only create li"),
    (SOURCE.replace(b'"items").append', b'"count").append'), b"requires ul or ol"),
    (SOURCE.replace(b'("new").value +', b'("count").value +'), b"plain text input"),
    (SOURCE.replace(b'("new").value =', b'("count").value ='), b"target is not editable"),
]:
    r = subprocess.run([EXE, "--script-session"], input=bundle([(b"/p", doc(script))])+b"open /p\n",
                       capture_output=True, timeout=5)
    assert r.returncode != 0 and error in r.stderr and r.stdout == b"ready\n", r

r = subprocess.run([EXE, "--script-session"],
                   input=bundle([(b"/p", doc(SOURCE))])+b"open /p\n"+b"click #add\n"*31,
                   capture_output=True, timeout=5)
assert r.returncode != 0 and b"node budget" in r.stderr, r
assert r.stdout == b"ready\n"+b"ok\n"*31
print("Trusted script DOM: seed, two insertions, count, input reset, exact PNG, controls and limits passed")
