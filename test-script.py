"""Trusted fixture script mode lives in the Goosed/Wtime renderer, not Python."""
import subprocess

from session_test_support import EXE, Client, bundle, render

PAGE = (b"<title>Script fixture</title><p id='label'>before</p><p id='result'></p>"
        b"<button id='do' type='button'>Run</button>"
        b"<button id='disabled' type='button' disabled>No</button>")
SCRIPT = b"""
document.getElementById("label").textContent = 'page' + " ready";
document . getElementById ( "do" ) . addEventListener("click", () => {
    document.getElementById("result").textContent = "Clicked " + "&amp; <one>";
    document.getElementById("label").textContent = 'after click';
});
document.getElementById("disabled").addEventListener('click', () => {
    document.getElementById("result").textContent = 'disabled should not run';
});
"""


def page(script):
    return PAGE + (b"<script>" + script + b"</script>" if script else b"")


def scenario(script, output):
    with Client("--script-session") as c:
        c.send(bundle([(b"/p", page(script)), (b"/other", b"<p>Other</p>")]))
        assert c.line() == b"ready"
        c.command(b"open /p")
        c.frame(b"text #label", b"text", b"page ready" if script else b"before")
        c.frame(b"text #result", b"text", b"")
        c.command(b"settext #label host", b"unsupported")
        c.command(b"click #disabled", b"unsupported")
        c.frame(b"text #result", b"text", b"")
        c.command(b"click #do", b"ok" if script else b"unsupported")
        c.frame(b"text #result", b"text", output)
        c.frame(b"text #label", b"text", b"after click" if script else b"before")
        if script:
            escaped = output.replace(b"&", b"&amp;").replace(b"<", b"&lt;").replace(b">", b"&gt;")
            expected = PAGE.replace(b">before<", b">after click<").replace(
                b"id='result'></p>", b"id='result'>" + escaped + b"</p>")
            c.frame(b"snapshot", b"png", render(expected))
        c.command(b"open /other")
        c.command(b"back")
        c.frame(b"text #label", b"text", b"page ready" if script else b"before")
        c.frame(b"text #result", b"text", b"")
        c.command(b"quit", b"bye")
        assert c.p.wait(timeout=5) == 0


scenario(SCRIPT, b"Clicked &amp; <one>")
scenario(SCRIPT.replace(b"<one>", b"<two>"), b"Clicked &amp; <two>")
scenario(b"", b"")

with Client() as c:
    c.send(bundle([(b"/p", page(SCRIPT))]))
    assert c.line() == b"ready"
    c.command(b"open /p")
    c.frame(b"text #label", b"text", b"before")
    c.command(b"click #do", b"unsupported")
    c.frame(b"text #result", b"text", b"")
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

with Client("--script-session") as c:
    inert = (b"<script src>unsupported outside source()</script>"
             b"<script src='/app.js'>unsupported outside source()</script>"
             b"<script type='application/json'>noncode</script>"
             b"<template><script>unsupported template()</script></template>")
    valid = '''<script>document.getElementById('label').textContent = 'café \\'ok\\'';</script>'''.encode()
    c.send(bundle([(b"/p", PAGE + inert + valid)]))
    assert c.line() == b"ready"
    c.command(b"open /p")
    c.frame(b"text #label", b"text", "café 'ok'".encode())
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

ASSIGN = b"document.getElementById('label').textContent = 'OK';"
CASES = (
    (page(b"while (true) {}"), b"syntax"),
    (page(ASSIGN + b" fetch('/api/todos');"), b"syntax"),
    (page(ASSIGN.replace(b"'label'", b"'missing'")), b"not found"),
    (page(ASSIGN.replace(b"'label'", b"'do'")), b"text leaf"),
    (page(ASSIGN.replace(b"'OK'", b"'"+b"x"*193+b"'")), b"text budget"),
    (page(ASSIGN.replace(b"'OK'", b"'\xc0\x80'")), b"invalid fixture script text"),
    (page(ASSIGN.replace(b"'OK'", b"'\\q'")), b"unsupported fixture script escape"),
    (page(ASSIGN[:-1]), b"syntax"),
    (page(SCRIPT.replace(b'"click"', b'"submit"')), b"unsupported fixture script event"),
    (page(SCRIPT).replace(b"id='do' type='button'", b"id='do' type='submit'"), b"type=button"),
    (page(ASSIGN*33), b"32 operations"),
    (page(b" "*8193), b"source budget"),
    (PAGE + b"<script>" + ASSIGN + b"</script>" + b"<script> </script>"*8, b"source budget"),
)
for doc, detail in CASES:
    r = subprocess.run([EXE, "--script-session"], input=bundle([(b"/p", doc)])+b"open /p\nquit\n",
                       capture_output=True, timeout=5)
    assert r.returncode != 0 and r.stdout == b"ready\n" and detail in r.stderr, r
print("Trusted page scripts: load, click, changed-source and no-script controls, exact PNG and 13 rejections passed")
