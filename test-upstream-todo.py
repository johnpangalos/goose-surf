"""Run exact pinned Cloudflare HTML and JS bytes against the offline broker."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path
from session_test_support import Client, render

ROOT = Path(__file__).parent / "fixtures" / "upstream-todo"
PAGE = (ROOT / "index.html").read_bytes()
SCRIPT = (ROOT / "app.js").read_bytes()
assert hashlib.sha256(PAGE).hexdigest() == "6a84d434c76ccb4a853c944a176e9fc1a5a1985b14ee5d6060788f7e1ad4f870"
assert hashlib.sha256(SCRIPT).hexdigest() == "a9f6dd2be5de6103d1488b7037b67afacd1f53fdf6a568fab69a5655c72df8e2"
MODE = "--script-fetch-session"


def pack(js, html=PAGE):
    body = (b"KITESURF/1\npage / %d\n%s\nscript /app.js %d\n%s\nrun\n"
            % (len(html), html, len(js), js))
    return b"bundle %d\n%s" % (len(body), body)


def start(client, js, html=PAGE):
    client.send(pack(js, html))
    assert client.line() == b"ready"
    client.command(b"open /")
    client.frame(b"title", b"title", b"Todos")


def request(client, ticket):
    client.send(b"request\n")
    kind, seen, size = client.line().split()
    assert kind == b"fetch" and int(seen) == ticket
    return client.payload(int(size), max_size=1300)


def forward(broker, wire):
    broker.send(wire)
    kind, status, size = broker.line().split()
    assert kind == b"json"
    return int(status), broker.payload(int(size), max_size=4096)


def resolve(client, ticket, status, body):
    client.send(b"resolve %d %d %d\n%s" % (ticket, status, len(body), body))
    assert client.line() == b"ok"


def painted(c, titles, count, capture=False):
    markup = PAGE.replace(b'aria-label="Todos"></ul>',
                          b'aria-label="Todos">'+b"".join(b"<li>"+x+b"</li>" for x in titles)+b"</ul>")
    markup = markup.replace(b'<p id="count"></p>', b'<p id="count">'+count+b"</p>")
    expected = render(markup)
    c.command(b"snapshot", b"png %d" % len(expected))
    actual = c.payload(len(expected))
    assert actual == expected
    if capture and "--capture" in sys.argv:
        Path("out/upstream-todo.png").write_bytes(actual)


def exercise(script, suffix):
    with Client(MODE) as c, Client("--todo-api") as broker:
        assert broker.line() == b"api-ready"
        start(c, script)
        c.frame(b"text #todos", b"text", b"")
        painted(c, [], b"")
        wire = request(c, 1)
        assert wire == b"get /api/todos\n"
        status, body = forward(broker, wire)
        c.frame(b"text #count", b"text", b"")
        resolve(c, 1, status, body)
        titles = [b"Buy milk"+suffix, b"Walk the dog"+suffix]
        c.frame(b"text #count", b"text", b"2 todos")
        painted(c, titles, b"2 todos")
        for idx, value in [(2, b"Write tests"), (3, b"Check another submission")]:
            c.command(b"fill #title "+value)
            c.command(b"click button")
            c.frame(b"value #title", b"value", value)
            c.frame(b"text #todos", b"text", b" ".join(titles))
            c.frame(b"text #count", b"text", b"%d todos" % idx)
            wire = request(c, idx)
            header, data = wire.split(b"\n", 1)
            assert header == b"postjson 10 %d" % (len(data)-10)
            assert data[:10] == b"/api/todos" and json.loads(data[10:]) == {"title": value.decode()}
            status, body = forward(broker, wire)
            assert status == 201 and json.loads(body)["title"] == value.decode()
            resolve(c, idx, status, body)
            titles.append(value+suffix)
            c.frame(b"text #todos", b"text", b" ".join(titles))
            c.frame(b"text #count", b"text", b"%d todos" % (idx+1))
            c.frame(b"value #title", b"value", b"")
            painted(c, titles, b"%d todos" % (idx+1), capture=idx == 3 and not suffix)
            c.command(b"request", b"missing")
        c.command(b"quit", b"bye")
        broker.command(b"quit", b"bye")
        assert c.p.wait(timeout=5) == broker.p.wait(timeout=5) == 0


exercise(SCRIPT, b"")
renamed = SCRIPT.replace(b"const list", b"const rows").replace(b"list.", b"rows.")
renamed = renamed.replace(b"const add", b"const appendRow").replace(b"forEach(add)", b"forEach(appendRow)").replace(b"  add(await", b"  appendRow(await")
renamed = renamed.replace(b"todo.title;", b'todo.title + " checked";').replace(b"(todo)", b"(record)").replace(b"todo.title", b"record.title")
exercise(renamed, b" checked")

with Client(MODE) as c:
    start(c, SCRIPT, PAGE.replace(b'<script src="/app.js"></script>', b""))
    c.command(b"request", b"missing")
    c.command(b"fill #title stays")
    c.command(b"click button", b"unsupported")
    c.command(b"request", b"missing")
    c.frame(b"value #title", b"value", b"stays")
    c.frame(b"text #todos", b"text", b"")
    c.command(b"quit", b"bye")

for script in (
    SCRIPT.replace(b"list.append(item);", b"list.append(unknown);"),
    SCRIPT.replace(b"const item =", b"const list ="),
    SCRIPT.replace(b"todos.forEach(add)", b"todos.forEach(unknown)"),
    SCRIPT.replace(b"add(await response.json())", b"add(await unknown.json())"),
    SCRIPT.replace(b'input.value = "";', b'input.value = steal();'),
    SCRIPT.replace(b'event.preventDefault();', b''),
):
    r = subprocess.run(["./out/kitesurf", MODE], input=pack(script)+b"open /\n", capture_output=True, timeout=5)
    assert r.returncode != 0 and r.stdout == b"ready\n", (r.stdout, r.stderr)

print("Pinned Cloudflare HTML and JS: native offline load, two async submits, exact PNG, changed-source/no-script and rejected bindings passed")
