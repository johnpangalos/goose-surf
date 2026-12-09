"""Trusted page-authored fetch through an offline Goose broker; host relays bytes."""
import json
from session_test_support import Client, bundle, render

PAGE = (b"<h1>Todos</h1><p id='count'>Waiting</p><ul id='items'></ul>"
        b"<form id='frm'><label for='new'>New todo</label>"
        b"<input id='new' name='title'><button id='add'>Add</button></form>")
ADD = b"""
    document.getElementById("items").append(Object.assign(document.createElement("li"), {
        textContent: item.title
    }));
    document.getElementById("count").textContent = document.getElementById("items").children.length + " todos";
"""
SCRIPT = (b"""
fetch("/api/todos").then((response) => response.json()).then((items) => {
    items.forEach((item) => {
""" + ADD + b"""
    });
});
document.getElementById("frm").addEventListener("submit", (event) => {
    event.preventDefault();
    fetch("/api/todos", {method:"POST", headers:{"content-type":"application/json"},
        body:JSON.stringify({title:document.getElementById("new").value})})
    .then((response) => response.json()).then((item) => {
""" + ADD + b"""
        document.getElementById("new").value = "";
    });
});
""")


def pack(script, external=False):
    if external:
        html = PAGE + b'<script src="/app.js"></script>'
        body = (b"KITESURF/1\npage /p %d\n%s\nscript /app.js %d\n%s\n"
                b"page /away 11\n<p>Away</p>\nrun\n") % (len(html), html, len(script), script)
        return b"bundle %d\n%s" % (len(body), body)
    html = PAGE + (b"<script>" + script + b"</script>" if script else b"")
    return bundle([(b"/p", html), (b"/away", b"<p>Away</p>")])


def start(client, script=SCRIPT, external=False):
    client.send(pack(script, external))
    assert client.line() == b"ready"
    client.command(b"open /p")


def request(client, ticket):
    client.send(b"request\n")
    kind, seen, size = client.line().split()
    assert kind == b"fetch" and int(seen) == ticket
    wire = client.payload(int(size), max_size=1300)
    client.command(b"request", b"missing")
    return wire


def resolve(client, ticket, status, body, expected=b"ok"):
    client.send(b"resolve %d %d %d\n%s" % (ticket, status, len(body), body))
    assert client.line() == expected


def forward(broker, wire):
    broker.send(wire)
    kind, status, size = broker.line().split()
    assert kind == b"json"
    return int(status), broker.payload(int(size), max_size=4096)


def screenshot(client, items, count, value=b""):
    static = PAGE.replace(b">Waiting<", b">"+count+b"<").replace(
        b"id='items'></ul>", b"id='items'>"+b"".join(b"<li>"+x+b"</li>" for x in items)+b"</ul>")
    if value:
        static = static.replace(b"name='title'", b"name='title' value='"+value+b"'")
    client.frame(b"snapshot", b"png", render(static))


for suffix in (b"", b" checked"):
    script = SCRIPT if not suffix else SCRIPT.replace(b"textContent: item.title", b'textContent: item.title + "'+suffix+b'"')
    with Client("--script-fetch-session") as c, Client("--todo-api") as broker:
        assert broker.line() == b"api-ready"
        start(c, script, external=bool(suffix))
        c.frame(b"text #items", b"text", b"")
        screenshot(c, [], b"Waiting")
        c.command(b"click #add", b"busy")
        wire = request(c, 1)
        assert wire == b"get /api/todos\n"
        status, body = forward(broker, wire)
        assert status == 200 and len(json.loads(body)) == 2
        resolve(c, 2, status, body, b"stale")
        c.frame(b"text #items", b"text", b"")
        resolve(c, 1, status, body)
        resolve(c, 1, status, body, b"stale")
        items = [b"Buy milk"+suffix, b"Walk the dog"+suffix]
        screenshot(c, items, b"2 todos")
        for ticket, value in [(2, b"Write tests"), (3, 'Check "Goose" 🪿'.encode())]:
            c.command(b"fill #new "+value)
            c.command(b"click #add")
            c.frame(b"value #new", b"value", value)
            c.frame(b"text #items", b"text", b" ".join(items))
            wire = request(c, ticket)
            header, payload = wire.split(b"\n", 1)
            assert header == b"postjson 10 %d" % (len(payload)-10)
            assert payload[:10] == b"/api/todos"
            assert json.loads(payload[10:]) == {"title": value.decode()}
            status, body = forward(broker, wire)
            assert status == 201 and json.loads(body) == {"id": ticket+1, "title": value.decode()}
            resolve(c, ticket, status, body)
            items.append(value+suffix)
            c.frame(b"text #items", b"text", b" ".join(items))
            c.frame(b"value #new", b"value", b"")
        screenshot(c, items, b"4 todos")
        c.command(b"request", b"missing")
        c.command(b"quit", b"bye")
        broker.command(b"quit", b"bye")
        assert c.p.wait(timeout=5) == broker.p.wait(timeout=5) == 0

for mode, script in [("--script-fetch-session", b""), ("--session", SCRIPT)]:
    with Client(mode) as c:
        start(c, script)
        c.frame(b"text #items", b"text", b"")
        if mode == "--script-fetch-session":
            c.command(b"request", b"missing")
            c.command(b"fill #new untouched")
            c.command(b"click #add", b"unsupported")
            c.command(b"request", b"missing")
        c.command(b"quit", b"bye")

invalid = [
    (404, b'[]'), (200, b'{"id":1,"title":"object instead"}'),
    (200, b'[{"id":1,"title":"valid"},{"id":1,"title":3}]'),
    (200, b'[{"id":1,"id":2}]'), (200, b'[{"id":01,"title":"bad ID"}]'),
    (200, b'[{"id":1,"title":"bad\\ud800"}]'), (200, b'[{"id":1,"title":"x"}] x'),
    (200, b'[{"id":1,"title":"x"},]'), (200, b'[{"id":1,"title":"x","extra":0}]'),
    (200, b'['+b','.join([b'{"id":1,"title":"x"}']*17)+b']'),
    (200, b'[{"id":1,"title":"'+b'a'*193+b'"}]'),
]
for status, body in invalid:
    with Client("--script-fetch-session") as c:
        start(c)
        request(c, 1)
        resolve(c, 1, status, body, b"invalid")
        c.frame(b"text #items", b"text", b"")
        c.frame(b"text #count", b"text", b"Waiting")
        resolve(c, 1, 200, b'[]', b"stale")
        c.command(b"quit", b"bye")

with Client("--script-fetch-session") as c:
    start(c)
    valid = b'[{"title":"replacement","id":9}]'
    resolve(c, 1, 200, valid, b"stale")  # not yet issued
    request(c, 1)
    c.command(b"open /away")
    resolve(c, 1, 200, valid, b"stale")
    c.command(b"back")
    request(c, 2)
    resolve(c, 1, 200, valid, b"stale")
    resolve(c, 2, 200, valid)
    c.frame(b"text #items", b"text", b"replacement")
    c.command(b"fill #new keep")
    c.command(b"click #add")
    request(c, 3)
    resolve(c, 3, 201, b'[]', b"invalid")
    c.frame(b"value #new", b"value", b"keep")
    c.frame(b"text #items", b"text", b"replacement")
    c.command(b"quit", b"bye")

for script in (
    SCRIPT.replace(b'"/api/todos"', b'"https://example.test/todos"', 1),
    SCRIPT.replace(b'method:"POST"', b'method:"DELETE"'),
    SCRIPT.replace(b'"application/json"', b'"text/plain"'),
    SCRIPT.replace(b"event.preventDefault();", b""),
):
    with Client("--script-fetch-session") as c:
        c.send(pack(script))
        assert c.line() == b"ready"
        c.send(b"open /p\n")
        _, stderr = c.p.communicate(timeout=5)
        assert c.p.returncode != 0 and (b"fixture" in stderr or b"unsupported local fetch" in stderr), stderr

print("Native scripted fetch: exact broker relay, delayed DOM/PNG updates, stale/invalid/unsupported cases passed")
