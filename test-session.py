"""Talk to the same native process over pipes without closing stdin."""
import os
import select
import subprocess
import time

EXE = "./out/kitesurf"
A = b"<title>  Home \n &amp; notes  </title><h1>Home</h1><a id='go' href='b'>Read</a>"
B = b"<svg><title>not the page title</title></svg><title>Read &lt;notes&gt;</title><p style='background-color:#aac'>Read</p>"
C = b"<p>No title here</p>"
PAGES = [(b"/a", A), (b"/b", B), (b"/c", C)]

def bundle(pages):
    body = b"KITESURF/1\n" + b"".join(b"page %s %d\n%s\n" % (path, len(html), html) for path, html in pages) + b"run\n"
    return b"bundle %d\n%s" % (len(body), body)

def render(html, mode="--png"):
    args = [EXE] + ([mode] if mode else [])
    return subprocess.run(args, input=html, check=True, capture_output=True, timeout=5).stdout

class Client:
    def __init__(self):
        self.p = subprocess.Popen([EXE, "--session"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE)
        self.pending = b""

    def send(self, data):
        self.p.stdin.write(data)
        self.p.stdin.flush()

    def fill(self, deadline):
        assert select.select([self.p.stdout], [], [], max(0, deadline - time.monotonic()))[0], "no response while stdin remains open"
        data = os.read(self.p.stdout.fileno(), 65536)
        assert data, "unexpected EOF"
        self.pending += data

    def line(self):
        deadline = time.monotonic() + 5
        while b"\n" not in self.pending:
            self.fill(deadline)
        line, self.pending = self.pending.split(b"\n", 1)
        return line

    def command(self, cmd, expected=b"ok"):
        self.send(cmd + b"\n")
        assert (seen := self.line()) == expected, (cmd, seen, expected)

    def frame(self, cmd, kind, expected):
        self.command(cmd, kind + b" " + str(len(expected)).encode())
        deadline = time.monotonic() + 5
        while len(self.pending) < len(expected):
            self.fill(deadline)
        data, self.pending = self.pending[:len(expected)], self.pending[len(expected):]
        assert data == expected

    def __enter__(self):
        return self

    def __exit__(self, *_):
        if self.p.poll() is None:
            self.p.kill()
        self.p.communicate(timeout=5)

with Client() as c:
    c.send(bundle(PAGES))
    assert c.line() == b"ready"
    c.command(b"open /a")
    c.frame(b"title", b"title", b"Home & notes")
    c.frame(b"snapshot", b"png", render(A))
    c.command(b"follow go")
    c.frame(b"title", b"title", b"Read <notes>")
    c.frame(b"snapshot", b"png", render(B))
    c.command(b"back")
    c.frame(b"title", b"title", b"Home & notes")
    c.command(b"forward")
    c.frame(b"title", b"title", b"Read <notes>")
    c.command(b"back")
    c.command(b"open /c")
    c.command(b"forward")
    c.frame(b"title", b"title", b"")
    c.frame(b"snapshot", b"png", render(C))
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0
# Query the same renderer's supported selector and display subset. Distinguish
# an empty element from a miss; then continue navigating in the same process.
doc = (b"<style>.gone{display:none!important}.first{display:block}</style>"
       b"<head><title id='meta'>Title</title></head>"
       b"<div class='first' style='display:none'><p id='hidden'>Hidden</p></div>"
       b"<div id='fixture'>  Inter<span>active</span>  <br>"
       b"<p>One &amp; two<span class='gone' style='display:inline'>bad</span></p>"
       b"<script>bad</script><template><p class='answer'>bad</p></template>"
       b"<p class='answer'>caf\xc3\xa9 &lt;3</p><p class='answer'>other</p>"
       b"<input id='empty' /></div>")
with Client() as c:
    c.send(bundle([(b"/query", doc), (b"/a", A)]))
    assert c.line() == b"ready"
    c.command(b"open /query")
    c.frame(b"text DIV#fixture", b"text", "Interactive One & two café <3 other".encode())
    c.frame(b"text p.answer", b"text", "café <3".encode())
    c.frame(b"text input#empty", b"text", b"")
    for selector in (b"#hidden", b"#meta", b".gone", b".Answer", b"#missing", b"div p", b"p,div"):
        c.command(b"text " + selector, b"missing")
    c.command(b"open /a")
    c.command(b"text .answer", b"missing")
    c.command(b"back")
    c.frame(b"text .answer", b"text", "café <3".encode())
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

form = (b"<form><input id='new' type='TEXT' value=' &amp;  milk '>"
        b"<input id='other'><input id='locked' readonly='false' value='locked'>"
        b"<fieldset disabled><input id='disabled' value='disabled'></fieldset>"
        b"<input id='off' hidden><input id='secret' type='password' value='not returned'>"
        b"<input id='check' type='checkbox'><button id='submit'>Add</button></form>")
with Client() as c:
    c.send(bundle([(b"/form", form), (b"/a", A)]))
    assert c.line() == b"ready"
    c.command(b"open /form")
    c.frame(b"value #new", b"value", b" &  milk ")
    c.frame(b"value #other", b"value", b"")
    typed = ' café &amp;  <x> '.encode()
    c.command(b"fill input#new " + typed)
    c.frame(b"value #new", b"value", typed)
    c.command(b"back")
    c.frame(b"value #new", b"value", typed)
    c.command(b"fill #new ")
    c.frame(b"value #new", b"value", b"")
    c.command(b"fill #new cropped" + b"x"*193, b"limit")
    c.command(b"fill #new bad\x00", b"invalid")
    c.frame(b"value #new", b"value", b"")
    for selector, expected in [(b"#locked", b"locked"), (b"#disabled", b"disabled")]:
        c.command(b"fill " + selector + b" override", b"readonly")
        c.frame(b"value " + selector, b"value", expected)
    for selector in (b"#check", b"#submit", b"#secret"):
        c.command(b"value " + selector, b"unsupported")
        c.command(b"fill " + selector + b" value", b"unsupported")
    c.command(b"value #off", b"missing")
    c.command(b"fill #missing value", b"missing")
    c.command(b"fill #new old page edit")
    c.command(b"open /a")
    c.command(b"value #new", b"missing")
    c.command(b"back")
    c.frame(b"value #new", b"value", b" &  milk ")
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

with Client() as c:
    fields = b"".join(b"<input id='i%d'>" % i for i in range(33))
    c.send(bundle([(b"/fields", fields)]))
    assert c.line() == b"ready"
    c.command(b"open /fields")
    for i in range(32):
        c.command(b"fill #i%d changed" % i)
    c.command(b"fill #i32 overflow", b"limit")
    c.command(b"fill #i0 replaced")
    c.frame(b"value #i0", b"value", b"replaced")
    c.frame(b"value #i31", b"value", b"changed")
    c.frame(b"value #i32", b"value", b"")
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

visual = b"<h1>Local form</h1><p>New todo <input id='new' value='Milk'></p>"
replacement = b"Write &amp; tests <next>"
quoted = visual.replace(b"Milk", b"Write &amp;amp; tests &lt;next&gt;")
with Client() as c:
    c.send(bundle([(b"/form",visual),(b"/a",A)]))
    assert c.line() == b"ready"
    c.command(b"open /form")
    before, after = render(visual), render(quoted)
    assert before != after
    c.frame(b"snapshot",b"png",before)
    c.command(b"fill #new " + replacement)
    c.frame(b"snapshot",b"png",after)
    c.command(b"open /a")
    c.command(b"back")
    c.frame(b"snapshot",b"png",before)
    c.command(b"quit",b"bye")
    assert c.p.wait(timeout=5) == 0

post_form = (b"<form action='/api/todos' method='POST'>"
             b"<p>New todo <input id='new' name='task' value='milk &amp; eggs'></p>"
             b"<button id='add'>Add</button></form>")
with Client() as c:
    c.send(bundle([(b"/form", post_form), (b"/a", A)]))
    assert c.line() == b"ready"
    c.command(b"open /form")
    def intent(value):
        payload = b"/api/todos" + b"task" + value
        c.command(b"click button#add", b"post 10 4 " + str(len(value)).encode())
        deadline = time.monotonic() + 5
        while len(c.pending) < len(payload):
            c.fill(deadline)
        assert c.pending[:len(payload)] == payload
        c.pending = c.pending[len(payload):]
    intent(b"milk & eggs")
    value = "Write café & <tests>".encode()
    c.command(b"fill #new " + value)
    intent(value)
    c.frame(b"value #new", b"value", value)
    c.command(b"fill #new ")
    intent(b"")
    c.command(b"click #new", b"unsupported")
    c.command(b"click #missing", b"missing")
    c.command(b"open /a")
    c.command(b"back")
    intent(b"milk & eggs")
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

invalid_clicks = [
    (post_form.replace(b"/api/todos", path), b"unsupported") for path in
    (b"https://example.test/todos", b"//example.test/todos", b"/x/../y",
     b"/x/./y", b"/x//y", b"/x/", b"/x?y", b"/x%2fy", b"relative", b"/", b"/x&sol;y")
]
invalid_clicks += [
    (post_form.replace(a, b), expected) for a,b,expected in [
        (b"method='POST'", b"method='get'", b"unsupported"),
        (b"method='POST'", b"method method='POST'", b"unsupported"),
        (b"id='add'", b"id='add' type='button'", b"unsupported"),
        (b"id='add'", b"id='add' formaction='/other'", b"unsupported"),
        (b"id='add'", b"id='add' disabled", b"readonly"),
        (b"id='add'", b"id='add' hidden", b"missing"),
        (b"name='task'", b"name='task' hidden", b"unsupported"),
        (b"name='task'", b"name='task' type='password'", b"unsupported"),
        (b"name='task'", b"name='task' required", b"unsupported"),
        (b"name='task'", b"name='task' style='display:none'", b"unsupported"),
        (b"name='task'", b"name", b"unsupported"),
        (b"</form>", b"<input name='other'></form>", b"unsupported"),
        (b"</form>", b"</form><input form='external' name='other'>", b"unsupported"),
        (b"milk &amp; eggs", b"x"*193, b"limit"),
    ]
]
with Client() as c:
    c.send(bundle([(b"/reject%d" % i, html) for i,(html,_) in enumerate(invalid_clicks)]))
    assert c.line() == b"ready"
    for i,(_, expected) in enumerate(invalid_clicks):
        c.command(b"open /reject%d" % i)
        c.command(b"click #add", expected)
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

assert b"notes" not in render(A, mode="")
assert b"Read &lt;notes&gt;" not in render(B, mode="")

with Client() as c:
    # Larger than a typical pipe buffer; verify bounded reads across writes.
    c.send(bundle([(b"/big", b"<!--"+b"x"*100_000+b"--><title>Big</title>")]))
    assert c.line() == b"ready"
    c.command(b"open /big")
    c.frame(b"title", b"title", b"Big")
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

with Client() as c:
    c.send(bundle(PAGES))
    assert c.line() == b"ready"
    c.command(b"open /a")
    png = render(A)
    for _ in range(16):
        c.frame(b"snapshot", b"png", png)
    c.send(b"snapshot\n")
    assert c.p.wait(timeout=5) != 0
    assert b"16 snapshots" in c.p.stderr.read()
    assert c.p.stdout.read() == b""

GOOD = bundle(PAGES)
for data in [b"bundle 2097153\n", b"bundle 50\nx", b"bundle x\n", b"wrong\n",
             bundle(PAGES + PAGES[:1]), b"bundle 18\nKITESURF/1\nrun\nabc",
             GOOD + b"title\n", GOOD + b"snapshot\n", GOOD + b"open /nope\n",
             GOOD + b"open https://example.test/\n", GOOD + b"open /a\n" + b"x"*257 + b"\n",
             GOOD + b"open /a\nback", GOOD + b"open /a\n" + b"back\n"*128]:
    result = subprocess.run([EXE, "--session"], input=data, capture_output=True, timeout=5)
    assert result.returncode != 0, data[:50]
    assert b"png " not in result.stdout, data[:50]

print("Live native sessions: navigation, queries, text inputs, local POST intents, exact PNG frames, and bounds passed")
