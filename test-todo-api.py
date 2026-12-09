"""Contract check for the upstream-shaped offline Goose API, not HTTP or JS."""
import json
import subprocess

from session_test_support import EXE, Client

PATH = b"/api/todos"
SEED = [{"id": 1, "title": "Buy milk"}, {"id": 2, "title": "Walk the dog"}]


def request(body, path=PATH):
    return b"postjson %d %d\n%s%s" % (len(path), len(body), path, body)


def reply(client, status, expected):
    tag, code, size = client.line().split(b" ")
    assert (tag, code) == (b"json", str(status).encode())
    data = client.payload(int(size), max_size=512)
    assert json.loads(data.decode("utf-8")) == expected, data


with Client("--todo-api") as c:
    assert c.line() == b"api-ready"
    c.send(b"get /api/todos\n")
    reply(c, 200, SEED)
    values = ['Write "tests" \\ now 🙂', "café", "", "é"*96]
    # Exercise both JSON.stringify-like raw UTF-8 and standard Unicode escapes.
    for i, title in enumerate(values, 3):
        data = json.dumps({"title": title}, ensure_ascii=(i in (3, 6))).encode()
        # Split through the header, payload and encoded string boundary.
        frame = request(data)
        c.send(frame[:6])
        c.send(frame[6:-2])
        c.send(frame[-2:])
        reply(c, 201, {"id": i, "title": title})
        c.send(b"get /api/todos\n")
        reply(c, 200, SEED)
    c.send(request(br'{ "ti\u0074le" : "with \/ slash" }'))
    reply(c, 201, {"id": 7, "title": "with / slash"})
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

INVALID = [
    b"{}", b"null", b"[]", b'{"Title":"x"}', b'{"title":1}', b'{"title":false}',
    b'{"title":"x","extra":0}', b'{"title":"x","title":"y"}', b'{"title":"x",}',
    b'{"title":"x"} trailing', b'\x0c{"title":"x"}', b'{"title":"x}',
    b'{"title":"a\x00b"}', b'{"title":"\xc0\x80"}', b'{"title":"'+b"x"*193+b'"}',
    br'{"title":"\uD83D"}', br'{"title":"\uDE42"}', br'{"title":"\uD83D\u0041"}',
    br'{"title":"\q"}', br'{"title":"\u123z"}', br'{"title":"\u0000"}',
    br'{"title":"\n"}',
]
ROUTES = [b"/api/todos/", b"//example.test/api/todos", b"/api/%74odos", b"/api/todos?x",
          b"/api/../api/todos", b"https://example.test/api/todos"]
with Client("--todo-api") as c:
    assert c.line() == b"api-ready"
    for data in INVALID:
        c.send(request(data))
        reply(c, 400, {"error": "invalid title"})
    for path in ROUTES:
        c.send(request(b'{"title":"x"}', path))
        reply(c, 404, {"error": "not found"})
    c.send(b"get /other\n")
    reply(c, 404, {"error": "not found"})
    c.send(request(b'{"title":"still aligned"}'))
    reply(c, 201, {"id": 3, "title": "still aligned"})
    c.command(b"quit", b"bye")
    assert c.p.wait(timeout=5) == 0

for broken in (b"postjson 10 1281\n", b"postjson 193 1\n", b"postjson 0 1\n",
               b"postjson 10\n", b"postjson 10 01\n", b"postjson 10 1 x\n",
               b"postjson 10 2\n/api/todos{", b"get /api/todos\n"*32+b"quit\n"):
    r = subprocess.run([EXE, "--todo-api"], input=broken, capture_output=True, timeout=5)
    assert r.returncode != 0 and b"bye\n" not in r.stdout, (broken[:40], r)

print("Offline API: seed GET, distinct single-object POSTs, UTF-8/JSON, rejection and framing limits passed")
