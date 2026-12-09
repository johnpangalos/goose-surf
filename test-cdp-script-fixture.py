"""Drive the unchanged upstream todo app through the native offline protocol."""
import base64
import hashlib
import html as markup
import json
from pathlib import Path
from session_test_support import Client, render

ROOT = Path(__file__).parent / "fixtures" / "upstream-todo"
PAGE = (ROOT / "index.html").read_bytes()
SCRIPT = (ROOT / "app.js").read_bytes()
assert hashlib.sha256(PAGE).hexdigest() == "6a84d434c76ccb4a853c944a176e9fc1a5a1985b14ee5d6060788f7e1ad4f870"
assert hashlib.sha256(SCRIPT).hexdigest() == "a9f6dd2be5de6103d1488b7037b67afacd1f53fdf6a568fab69a5655c72df8e2"


class Fixture(Client):
    def __init__(self, source=PAGE, script=SCRIPT):
        super().__init__("--cdp-script-fixture")
        payload = (b"KITESURF/1\npage / %d\n%s\nscript /app.js %d\n%s\nrun\n"
                   % (len(source), source, len(script), script))
        self.send(b"bundle %d\n%s" % (len(payload), payload))
        self.id = 0
        self.sess = None
        target = self.call("Target.createTarget", {"url":"about:blank"})["targetId"]
        self.issue("Target.attachToTarget", {"targetId":target,"flatten":True})
        sess = self.event("Target.attachedToTarget", None)["params"]["sessionId"]
        assert self.response() == {"sessionId":sess}
        self.sess = sess
        self.call("DOM.enable")
        self.navigate()

    def issue(self, method, params=None, raw=None):
        self.id += 1
        msg = {"id":self.id,"method":method}
        if self.sess is not None:
            msg["sessionId"] = self.sess
        if params is not None:
            msg["params"] = params
        line = json.dumps(msg).encode()
        if raw is not None:
            line = line[:-2] + b', "body":' + raw + b'}}'
        self.send(line+b"\n")

    def response(self, code=None):
        reply = json.loads(self.line())
        assert reply["id"] == self.id and reply.get("sessionId") == self.sess, reply
        if code is not None:
            assert reply["error"]["code"] == code, reply
            return
        return reply["result"]

    def call(self, method, params=None, code=None, raw=None):
        self.issue(method,params,raw)
        return self.response(code)

    def event(self, method, session="current"):
        msg = json.loads(self.line())
        assert msg["method"] == method, msg
        assert msg.get("sessionId") == (self.sess if session == "current" else session)
        return msg

    def navigate(self):
        self.call("Page.navigate",{"url":"http://fixture.test/"})
        self.event("DOM.documentUpdated")

    def root(self):
        return self.call("DOM.getDocument",{"depth":0})["root"]["nodeId"]

    def query(self, selector):
        return self.call("DOM.querySelectorAll",{"nodeId":self.root(),"selector":selector})["nodeIds"]

    def text(self, node):
        n = self.call("DOM.describeNode",{"nodeId":node,"depth":1})["node"]
        return "".join(x["nodeValue"] for x in n.get("children",[]))

    def resolve(self, ticket, status, body, code=None):
        self.call("Fixture.resolve",{"ticket":ticket,"status":status},raw=body,code=code)
        if code is None:
            self.event("DOM.documentUpdated")

    def close(self):
        self.sess = None
        self.call("Browser.close")
        assert self.p.wait(timeout=5) == 0


def broker_reply(broker, wire):
    broker.send(wire)
    kind, status, size = broker.line().split()
    assert kind == b"json"
    return int(status), broker.payload(int(size),max_size=4096)


def screenshot(c, titles):
    png = c.call("Page.captureScreenshot")["data"]
    rows = "".join("<li>"+markup.escape(x)+"</li>" for x in titles).encode()
    page = PAGE.replace(b'aria-label="Todos"></ul>', b'aria-label="Todos">'+rows+b'</ul>')
    count = (b"%d todos" % len(titles)) if titles else b""
    page = page.replace(b'<p id="count"></p>', b'<p id="count">'+count+b'</p>')
    assert base64.b64decode(png,validate=True) == render(page)


def run(script, suffix):
    with Fixture(script=script) as c, Client("--todo-api") as broker:
        assert broker.line() == b"api-ready"
        old = c.root()
        assert c.query("#todos li") == [] and c.text(c.query("#count")[0]) == ""
        screenshot(c,[])
        c.resolve(1,200,b"[]",code=-32000)
        pending = c.call("Fixture.takeRequest")
        assert pending == {"ticket":1,"wire":"get /api/todos\n"}
        assert c.call("Fixture.takeRequest") == {}
        status, body = broker_reply(broker,pending["wire"].encode())
        assert status == 200 and c.query("#todos li") == []
        c.resolve(2,status,body,code=-32000)
        c.resolve(1,status,body)
        c.call("DOM.describeNode",{"nodeId":old},code=-32000)
        titles = ["Buy milk"+suffix,"Walk the dog"+suffix]
        items = c.query("#todos li")
        assert [c.text(n) for n in items] == titles
        assert c.call("DOM.querySelectorAll",{"nodeId":c.query("#todos")[0],"selector":"li"}) == {"nodeIds":items}
        assert c.text(c.query("#count")[0]) == "2 todos"
        for new in ["Write tests","Literal &amp; text"]:
            field, = c.query("#title")
            button, = c.query("button")
            c.call("Fixture.fill",{"nodeId":field,"value":new})
            c.call("Fixture.click",{"nodeId":button})
            c.event("DOM.documentUpdated")
            assert [c.text(n) for n in c.query("#todos li")] == titles
            assert c.call("Fixture.value",{"nodeId":c.query("#title")[0]}) == {"value":new}
            c.call("Fixture.click",{"nodeId":c.query("button")[0]},code=-32000)
            pending = c.call("Fixture.takeRequest")
            wire = pending["wire"].encode()
            head, data = wire.split(b"\n",1)
            assert head == b"postjson 10 %d" % (len(data)-10)
            assert data[:10] == b"/api/todos" and json.loads(data[10:]) == {"title":new}
            status, body = broker_reply(broker,wire)
            assert status == 201
            c.resolve(pending["ticket"],status,body)
            c.resolve(pending["ticket"],status,body,code=-32000)
            titles.append(new+suffix)
            assert [c.text(n) for n in c.query("#todos li")] == titles
            assert c.text(c.query("#count")[0]) == f"{len(titles)} todos"
            assert c.call("Fixture.value",{"nodeId":c.query("#title")[0]}) == {"value":""}
            screenshot(c,titles)
        c.navigate()
        c.resolve(3,201,body,code=-32000)
        assert c.query("#todos li") == []
        newer = c.call("Fixture.takeRequest")
        assert newer["ticket"] == 4
        c.resolve(4,404,b"[]",code=-32602)
        assert c.query("#todos li") == []
        c.close()


run(SCRIPT,"")
run(SCRIPT.replace(b"todo.title;",b'todo.title + " checked";')," checked")
with Fixture(source=PAGE.replace(b'<script src="/app.js"></script>',b"")) as c:
    assert c.call("Fixture.takeRequest") == {}
    c.call("Fixture.click",{"nodeId":c.query("button")[0]},code=-32000)
    c.call("Runtime.evaluate",{"expression":"document.cookie"},code=-32601)
    assert c.query("#todos li") == []
    c.close()
# A submit handler that does not cancel the unsupported default is not
# activated by the fixture protocol and cannot partially mutate the page.
uncanceled = b'document.getElementById("new-todo").addEventListener("submit", (event) => {document.getElementById("count").textContent = "changed";});'
with Fixture(script=uncanceled) as c:
    c.call("Fixture.click",{"nodeId":c.query("button")[0]},code=-32000)
    assert c.text(c.query("#count")[0]) == ""
    assert c.call("Fixture.takeRequest") == {}
    c.close()
print("Scripted CDP: unchanged pinned app, delayed GET, two submits, shared DOM/PNG, stale replies and inert control passed")
