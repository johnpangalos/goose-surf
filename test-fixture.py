"""Goose native renderer -> exact local POST frame -> Goose fixture broker."""
import json
from pathlib import Path
import subprocess
import sys
from session_test_support import Client, bundle, render

EXE = "./out/kitesurf"


def run(mode, data):
    return subprocess.run([EXE, mode], input=data, capture_output=True, timeout=5)


def post(value, path=b"/api/todos", name=b"task"):
    return b"post %d %d %d\n%s%s%s" % (len(path), len(name), len(value), path, name, value)


def pop_line(data):
    line, tail = data.split(b"\n", 1)
    return line, tail


def json_response(data, code, expected):
    header, rest = pop_line(data)
    kind, status, size = header.split(b" ")
    assert (kind, status) == (b"json", str(code).encode())
    n = int(size)
    assert 0 < n <= len(rest)
    assert json.loads(rest[:n]) == expected
    return rest[n:]


html = b"""<form method="post" action="/api/todos"><input id="new" name="task">
<button id="add">Add</button></form>"""
body = b"KITESURF/1\npage /todo %d\n%s\nrun\n" % (len(html), html)
value = 'Write "café" \\ tests 🙂'
browser = run("--session", b"bundle %d\n%sopen /todo\nfill #new %s\nclick #add\nquit\n" %
              (len(body), body, value.encode()))
assert browser.returncode == 0, browser.stderr
payload = post(value.encode())
assert browser.stdout == b"ready\nok\nok\n" + payload + b"bye\n"
observed = browser.stdout.removeprefix(b"ready\nok\nok\n").removesuffix(b"bye\n")

seed = ["Buy milk", "Walk the dog"]
todo = run("--todo-fixture", b"get /api/todos\n" + observed + b"get /api/todos\nquit\n")
assert todo.returncode == 0, todo.stderr
line, rest = pop_line(todo.stdout)
assert line == b"fixture-ready"
rest = json_response(rest, 200, seed)
rest = json_response(rest, 201, seed + [value])
rest = json_response(rest, 200, seed + [value])
assert rest == b"bye\n"

denied = [
    b"get /api/other\n", b"get https://example.test/api/todos\n",
    b"delete /api/todos\n", b"GET /api/todos\n",
    *(post(b"test", path) for path in
      [b"//example.test/api/todos", b"/api/todos/", b"/api/./todos",
       b"/api/a/../todos", b"/api/%74odos", b"/api/todos?x", b"/API/todos"]),
    post(b"test", name=b"__proto__"), post(b"test", name=b"Task"),
    *(post(v) for v in [b"", b"x\x00", b"x\nx", b"\x7f", b"\xc0\x80",
                        b"\x80", b"\xc2", b"\xed\xa0\x80", b"\xf4\x90\x80\x80",
                        b"\xf0\x80\x80\x80"]),
]
r = run("--todo-fixture", b"".join(denied) + b"get /api/todos\nquit\n")
assert r.returncode == 0, r.stderr
rest = r.stdout
for expected in [b"fixture-ready"] + [b"denied"] * len(denied):
    line, rest = pop_line(rest)
    assert line == expected
assert json_response(rest, 200, seed) == b"bye\n"

r = run("--todo-fixture", b"".join(post(str(i).encode()) for i in range(15)) +
        b"get /api/todos\nquit\n")
assert r.returncode == 0, r.stderr
_, rest = pop_line(r.stdout)
expected = seed[:]
for i in range(14):
    expected.append(str(i))
    rest = json_response(rest, 201, expected)
assert rest.startswith(b"limit\n")
assert json_response(rest[6:], 200, expected) == b"bye\n"

for bad in (b"post 10 4 193\n", b"post 193 4 1\n", b"post 10 65 1\n",
            b"post 010 4 1\n", b"post -1 4 1\n", b"post 10  1\n",
            b"post 10 4 1 4\n", b"post 10 4 2\n/api/todostaskx",
            b"x"*257+b"\n", b"get /api/todos\n"*32 + b"quit\n"):
    r = run("--todo-fixture", bad)
    assert r.returncode != 0 and b"bye\n" not in r.stdout, bad[:50]

print("Native fixture broker: actual browser POST frame, JSON state, 22 denials, and bounds passed")

# Keep the renderer alive while the verified local broker processes a button
# intent, then use only host-issued text commands to reflect the JSON reply.
app = (b"<title>Todos</title><style>h1{color:#235357} #count{color:#284666} "
       b"li{color:#274547} form{display:block;background-color:#f0f8f6}</style>"
       b"<h1>Todos</h1><p id='count'>2</p>"
       b"<ul id='items'><li>Buy milk</li><li>Walk the dog</li><li id='new-item'></li></ul>" + html)
task = 'Write tests &amp; <next>'
with Client() as c:
    c.send(bundle([(b"/todo", app)]))
    assert c.line() == b"ready"
    c.command(b"open /todo")
    c.frame(b"title", b"title", b"Todos")
    c.frame(b"text #count", b"text", b"2")
    c.frame(b"text #items", b"text", b"Buy milk Walk the dog")
    before = render(app)
    def capture(name, expected):
        c.command(b"snapshot", b"png " + str(len(expected)).encode())
        actual = c.payload(len(expected))
        assert actual == expected
        if "--capture" in sys.argv[1:]:
            Path(f"out/todo-{name}.png").write_bytes(actual)

    capture("before", before)
    c.command(b"fill #new " + task.encode())
    c.send(b"click #add\n")
    header = c.line()
    tag, *lengths = header.split(b" ")
    assert tag == b"post" and len(lengths) == 3
    wire = header + b"\n" + c.payload(sum(map(int,lengths)), max_size=448)
    assert wire == post(task.encode())
    reply = run("--todo-fixture", wire + b"get /api/todos\nquit\n")
    assert reply.returncode == 0, reply.stderr
    ready, rest = pop_line(reply.stdout)
    assert ready == b"fixture-ready"
    header, rest = pop_line(rest)
    kind, status, size = header.split(b" ")
    assert (kind, status) == (b"json", b"201")
    size = int(size)
    tasks = json.loads(rest[:size])
    assert tasks == seed + [task]
    assert json_response(rest[size:], 200, tasks) == b"bye\n"
    c.command(b"settext #new-item " + tasks[-1].encode())
    c.command(b"settext #count " + str(len(tasks)).encode())
    c.command(b"fill #new ")
    c.frame(b"text #items", b"text", ("Buy milk Walk the dog " + task).encode())
    c.frame(b"text #count", b"text", b"3")
    c.frame(b"value #new", b"value", b"")
    expected = render(app.replace(b">2</p>", b">3</p>").replace(
        b"id='new-item'></li>", b"id='new-item'>Write tests &amp;amp; &lt;next&gt;</li>"))
    assert expected != before
    capture("after", expected)
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

print("Offline todo loop: real click, broker response, visible third task, count and cleared input")
