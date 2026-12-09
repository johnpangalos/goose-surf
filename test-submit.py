"""Form-owned submit handlers and synchronous cancellation in the native renderer."""
from session_test_support import Client, bundle, render

PAGE = (b"<h1>Submit fixture</h1><p id='status'>waiting</p><p id='second'>not called</p>"
        b"<ul id='items'></ul><form id='frm' action='/api/todos' method='post'>"
        b"<input id='new' name='task'><button id='add' type='submit'>Add</button></form>")
SCRIPT = b"""
document.getElementById("frm").addEventListener("submit", (event) => {
    document.getElementById("items").append(Object.assign(document.createElement("li"), {
        textContent: document.getElementById("new").value
    }));
    document.getElementById("status").textContent = document.getElementById("items").children.length + " added";
    event.preventDefault();
    document.getElementById("new").value = "";
});
document.getElementById("frm").addEventListener("submit", (event) => {
    document.getElementById("second").textContent = "also called";
});
"""


def page(script, markup=PAGE):
    return markup + (b"<script>" + script + b"</script>" if script else b"")


def start(c, script, markup=PAGE):
    c.send(bundle([(b"/p", page(script, markup)), (b"/away", b"<p>Away</p>")]))
    assert c.line() == b"ready"
    c.command(b"open /p")


def proposal(c, value):
    c.command(b"click #add", b"post 10 4 " + str(len(value)).encode())
    assert c.payload(14+len(value), max_size=206) == b"/api/todostask" + value


for submit_markup in (PAGE, PAGE.replace(b" action='/api/todos' method='post'", b"").replace(b" type='submit'", b"")):
    with Client("--script-session") as c:
        start(c, SCRIPT, submit_markup)
        for i, value in enumerate((b"First", b"Second"), 1):
            c.command(b"fill #new "+value)
            c.command(b"click #add", b"ok")  # Must not return a POST frame.
            c.frame(b"text #status", b"text", str(i).encode()+b" added")
            c.frame(b"text #second", b"text", b"also called")
            c.frame(b"value #new", b"value", b"")
        c.frame(b"text #items", b"text", b"First Second")
        static = submit_markup.replace(b">waiting<", b">2 added<").replace(
            b">not called<", b">also called<").replace(b"id='items'></ul>", b"id='items'><li>First</li><li>Second</li></ul>")
        c.frame(b"snapshot", b"png", render(static))
        c.command(b"open /away")
        c.command(b"back")
        c.frame(b"text #items", b"text", b"")
        c.frame(b"text #status", b"text", b"waiting")
        c.command(b"quit", b"bye")
        assert c.p.wait(timeout=5) == 0

# No cancellation: run listeners first, then serialize the current fields.
uncanceled = SCRIPT.replace(b"    event.preventDefault();\n", b"").replace(
    b'.value = "";', b'.value = "after listener";')
with Client("--script-session") as c:
    start(c, uncanceled)
    c.command(b"fill #new before listener")
    proposal(c, b"after listener")
    c.frame(b"text #items", b"text", b"before listener")
    c.frame(b"text #second", b"text", b"also called")
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

# Neither the default session nor the no-script control installs listeners.
for mode, script in (("--session", SCRIPT), ("--script-session", b"")):
    with Client(mode) as c:
        start(c, script)
        c.command(b"fill #new untouched")
        proposal(c, b"untouched")
        c.frame(b"text #status", b"text", b"waiting")
        c.frame(b"text #items", b"text", b"")
        c.frame(b"value #new", b"value", b"untouched")
        c.command(b"quit", b"bye")
        assert c.p.wait(timeout=5) == 0

for markup, result in [
    (PAGE.replace(b"id='add'", b"id='add' disabled"), b"readonly"),
    (PAGE.replace(b"id='add'", b"id='add' hidden"), b"missing"),
    (PAGE.replace(b"id='add'", b"id='add' formaction='/other'"), b"unsupported"),
    (PAGE.replace(b"id='new'", b"id='new' required"), b"unsupported"),
    (PAGE.replace(b"type='submit'", b"type='button'"), b"unsupported"),
]:
    with Client("--script-session") as c:
        start(c, SCRIPT, markup)
        c.command(b"click #add", result)
        c.frame(b"text #status", b"text", b"waiting")
        c.frame(b"text #items", b"text", b"")
        c.command(b"quit", b"bye")
        assert c.p.wait(timeout=5) == 0

print("Native submit: explicit/default buttons, cancellation, uncanceled serialization, controls and exact PNG passed")
