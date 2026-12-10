"""Drive the unchanged upstream todo app through the native offline protocol."""
import base64
import hashlib
import html as markup
import json
from subprocess import check_output
import xml.etree.ElementTree as ET
from pathlib import Path
from session_test_support import Client, render

ROOT = Path(__file__).parent / "fixtures" / "upstream-todo"
PAGE = (ROOT / "index.html").read_bytes()
SCRIPT = (ROOT / "app.js").read_bytes()
assert hashlib.sha256(PAGE).hexdigest() == "6a84d434c76ccb4a853c944a176e9fc1a5a1985b14ee5d6060788f7e1ad4f870"
assert hashlib.sha256(SCRIPT).hexdigest() == "a9f6dd2be5de6103d1488b7037b67afacd1f53fdf6a568fab69a5655c72df8e2"


class Fixture(Client):
    def __init__(self, source=PAGE, script=SCRIPT, *, tabs=False):
        super().__init__("--cdp-tabs-fixture" if tabs else "--cdp-script-fixture")
        payload = (b"KITESURF/1\npage / %d\n%s\nscript /app.js %d\n%s\nrun\n"
                   % (len(source), source, len(script), script))
        self.send(b"bundle %d\n%s" % (len(payload), payload))
        self.id = 0
        self.sess = None
        if tabs:
            return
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

# The default tab and the explicitly created tab share the read-only app
# bundle, but neither can read or mutate the other's document or API request.
with Fixture(tabs=True) as c:
    default, = c.call("Target.getTargets")["targetInfos"]
    assert default["url"] == "about:blank" and not default["attached"]
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    start = c.event("Target.attachedToTarget",None)["params"]
    assert c.response() == {}
    assert start["targetInfo"]["targetId"] == default["targetId"]
    assert start["waitingForDebugger"] is False
    c.issue("Target.createTarget",{"url":"about:blank"})
    created = c.event("Target.attachedToTarget",None)["params"]
    target = c.response()["targetId"]
    assert created["targetInfo"]["targetId"] == target
    assert created["waitingForDebugger"] is True
    c.call("Target.createTarget",{"url":"about:blank"},code=-32000)
    c.call("Target.createTarget",{"url":"http://fixture.test/"},code=-32601)
    default_sess, created_sess = start["sessionId"],created["sessionId"]
    assert default_sess != created_sess
    c.sess = created_sess
    frame = c.call("Page.getFrameTree")["frameTree"]["frame"]
    assert frame["id"] == target
    c.call("Page.navigate",{"url":"http://fixture.test/","frameId":default["targetId"],"referrerPolicy":"unsafeUrl"},code=-32601)
    c.call("Page.navigate",{"url":"http://fixture.test/","frameId":target,"referrer":"https://outside.invalid/"},code=-32601)
    c.call("Network.enable",{"maxTotalBufferSize":1000},code=-32601)
    c.call("Runtime.evaluate",{"expression":"42"},code=-32000)
    world = "__playwright_utility_world_page@"+"a"*32
    c.call("Page.addScriptToEvaluateOnNewDocument",{"source":"42","worldName":world},code=-32601)
    c.call("Page.createIsolatedWorld",{"worldName":world,"frameId":target,"grantUniveralAccess":True},code=-32601)
    assert c.call("Page.addScriptToEvaluateOnNewDocument",{"source":"","worldName":world}) == {"identifier":"empty-fixture-preload"}
    c.call("Page.addScriptToEvaluateOnNewDocument",{"source":"","worldName":world},code=-32601)
    c.call("Page.navigate",{"url":"http://fixture.test/"},code=-32000)
    c.call("Runtime.runIfWaitingForDebugger")
    frames, roots, requests = [], [], []
    for session in (default_sess,created_sess):
        c.sess = session
        c.call("DOM.enable")
        c.navigate()
        frames.append(c.call("Page.getFrameTree")["frameTree"]["frame"])
        roots.append(c.root())
        requests.append(c.call("Fixture.takeRequest"))
        assert requests[-1]["wire"] == "get /api/todos\n"
    assert frames[0]["id"] != frames[1]["id"]
    assert frames[0]["loaderId"] != frames[1]["loaderId"]
    assert roots[0] != roots[1]
    assert requests[0]["ticket"] != requests[1]["ticket"]
    c.call("DOM.describeNode",{"nodeId":roots[0]},code=-32000)
    second_body = b'[{"id":11,"title":"Second tab only"}]'
    c.resolve(requests[0]["ticket"],200,second_body,code=-32000)
    c.resolve(requests[1]["ticket"],200,second_body)
    screenshot(c,["Second tab only"])
    c.sess = default_sess
    c.call("DOM.describeNode",{"nodeId":roots[1]},code=-32000)
    assert c.query("#todos li") == []
    c.resolve(requests[0]["ticket"],200,b'[{"id":7,"title":"Default tab only"}]')
    field, = c.query("#title")
    c.call("Fixture.fill",{"nodeId":field,"value":"Default draft"})
    c.sess = created_sess
    c.call("Fixture.value",{"nodeId":field},code=-32000)
    assert c.call("Fixture.value",{"nodeId":c.query("#title")[0]}) == {"value":""}
    assert [c.text(n) for n in c.query("#todos li")] == ["Second tab only"]
    c.navigate() # Leave the second tab's request pending while closing it.
    discarded = c.call("Fixture.takeRequest")["ticket"]
    c.sess = None
    c.issue("Target.closeTarget",{"targetId":target})
    detached = c.event("Target.detachedFromTarget",None)["params"]
    assert detached == {"targetId":target,"sessionId":created_sess}
    assert c.response() == {"success":True}
    c.sess = created_sess
    c.issue("Page.getFrameTree")
    c.sess = None # Errors for unknown session IDs are browser-scoped.
    c.response(code=-32001)
    c.issue("Target.createTarget",{"url":"about:blank"})
    new = c.event("Target.attachedToTarget",None)["params"]
    reopened = c.response()["targetId"]
    assert reopened != target and new["sessionId"] != created_sess
    c.sess = new["sessionId"]
    c.call("Runtime.runIfWaitingForDebugger")
    c.call("DOM.enable")
    c.navigate()
    fresh = c.call("Fixture.takeRequest")["ticket"]
    assert fresh > discarded
    assert c.query("#todos li") == []
    assert c.call("Fixture.value",{"nodeId":c.query("#title")[0]}) == {"value":""}
    c.resolve(discarded,200,second_body,code=-32000)
    c.sess = default_sess
    assert [c.text(n) for n in c.query("#todos li")] == ["Default tab only"]
    assert c.call("Fixture.value",{"nodeId":c.query("#title")[0]}) == {"value":"Default draft"}
    c.call("Fixture.fill",{"nodeId":c.query("#title")[0],"value":""})
    screenshot(c,["Default tab only"])
    c.close()
print("Two-tab CDP fixture: default-target attach, independent documents, pixels, inputs, request tickets, and slot reuse passed")

with Fixture(tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    c.event("Target.attachedToTarget",None)
    assert c.response() == {}
    c.issue("Target.createTarget",{"url":"about:blank"})
    attached = c.event("Target.attachedToTarget",None)["params"]
    target = c.response()["targetId"]
    assert attached["waitingForDebugger"]
    control = attached["sessionId"]
    browser = c.call("Target.attachToBrowserTarget")["sessionId"]
    c.call("Target.attachToBrowserTarget",code=-32601)
    c.sess = browser
    c.call("Browser.close",code=-32601)
    c.call("Target.detachFromTarget",{"sessionId":control},code=-32001)
    observer = c.call("Target.attachToTarget",{"targetId":target,"flatten":True})["sessionId"]
    c.sess = observer
    c.call("Runtime.runIfWaitingForDebugger") # Read-only detach handshake is inert.
    c.call("DOM.enable",code=-32601)
    c.call("Fixture.takeRequest",code=-32601)
    c.sess = control
    c.call("Page.navigate",{"url":"http://fixture.test/"},code=-32000)
    c.call("Runtime.runIfWaitingForDebugger")
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    c.sess = observer
    root = c.root()
    assert c.call("DOM.querySelectorAll",{"nodeId":root,"selector":"#todos li"}) == {"nodeIds":[]}
    c.sess = control
    c.call("Page.navigate",{"url":"http://fixture.test/"}) # Observer gets no DOM subscription.
    c.sess = browser
    c.issue("Target.detachFromTarget",{"sessionId":observer})
    assert c.event("Target.detachedFromTarget",browser)["params"] == {"sessionId":observer}
    assert c.response() == {}
    c.sess = observer
    c.issue("DOM.getDocument")
    c.sess = None
    c.response(code=-32001)
    c.close()
print("Read-only CDP observer: cannot resume, close, consume requests or subscribe; detached IDs are rejected")

# Real Playwright covers the standard keyboard transport; the trusted native
# fixture adapter separately inspects the exact offline submit and its reply.
with Fixture(tabs=True) as c, Client("--todo-api") as broker:
    assert broker.line() == b"api-ready"
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("DOM.enable")
    c.navigate()
    get = c.call("Fixture.takeRequest")
    c.resolve(get["ticket"],200,b'[]')
    c.call("Input.insertText",{"text":"no focus"},code=-32000)
    c.call("Input.dispatchKeyEvent",{"key":"Tab","type":"rawKeyDown","modifiers":2},code=-32602)
    c.call("Input.insertText",{"text":"still no focus"},code=-32000)
    c.call("Input.dispatchKeyEvent",{"key":"Tab","type":"rawKeyDown"})
    c.call("Input.dispatchKeyEvent",{"key":"Tab","type":"keyUp"})
    c.call("Input.insertText",{"text":"Test "})
    c.call("Input.insertText",{"text":"żółć"})
    field, = c.query("#title")
    assert c.call("Fixture.value",{"nodeId":field}) == {"value":"Test żółć"}
    c.call("Input.insertText",{"text":"x"*192},code=-32602)
    c.call("Input.dispatchKeyEvent",{"key":"Enter","type":"rawKeyDown"},code=-32601)
    assert c.call("Fixture.takeRequest") == {}
    c.call("Input.dispatchKeyEvent",{"key":"Tab","type":"rawKeyDown"})
    c.call("Input.dispatchKeyEvent",{"key":"Enter","type":"keyDown","text":"\r"})
    c.event("DOM.documentUpdated")
    c.call("Input.dispatchKeyEvent",{"key":"Enter","type":"keyUp"})
    posted = c.call("Fixture.takeRequest")
    wire = posted["wire"].encode()
    header, data = wire.split(b"\n",1)
    assert header == b"postjson 10 %d" % (len(data)-10)
    assert data[:10] == b"/api/todos" and json.loads(data[10:]) == {"title":"Test żółć"}
    assert c.call("Fixture.takeRequest") == {}
    status, body = broker_reply(broker,wire)
    assert status == 201 and json.loads(body)["title"] == "Test żółć"
    c.resolve(posted["ticket"],status,body)
    assert [c.text(n) for n in c.query("#todos li")] == ["Test żółć"]
    assert c.call("Fixture.value",{"nodeId":c.query("#title")[0]}) == {"value":""}
    c.navigate()
    c.call("Input.insertText",{"text":"navigation reset focus"},code=-32000)
    c.sess = None
    c.close()
print("Fixture keyboard: bounded text, Tab focus, Enter submits once, exact UTF-8, navigation reset passed")

# Move the control with real native layout. The old coordinates now hit
# ordinary text, not the submit button. A hidden button contributes no hits.
moved = PAGE.replace(b'<button type="submit">Add</button>',
    b'<span>Padding between controls</span><button hidden>Ghost</button>'
    b'<div style="padding-left:320px;padding-top:12px"><button type="submit"><strong>Add</strong></button></div>')
paint = ET.fromstring(check_output([str(ROOT.parent.parent / "out" / "kitesurf")], input=moved))
assert not any(e.text == "Ghost" for e in paint)
add, = [e for e in paint if e.text == "Add"]
x, y = int(add.attrib["x"])+4, int(add.attrib["y"])-4
assert x > 304

with Fixture(source=moved,tabs=True) as c, Client("--todo-api") as broker:
    assert broker.line() == b"api-ready"
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("DOM.enable")
    c.navigate()
    get = c.call("Fixture.takeRequest")
    c.resolve(get["ticket"],200,b'[]')

    def mouse(phase, x, y, code=None, **extra):
        params = {"type":"mouse"+phase,"x":x,"y":y,"button":"left","buttons":int(phase=="Pressed"),"clickCount":1}
        params.update(extra)
        c.call("Input.dispatchMouseEvent",params,code=code)

    mouse("Released",x,y)  # No matching press.
    mouse("Pressed",284,90)
    mouse("Released",284,90)  # Old button position.
    mouse("Pressed",x,y)
    mouse("Released",1,1)  # Another target.
    mouse("Pressed",800,y,code=-32602)
    mouse("Pressed",x,y,code=-32602,button="right")
    assert c.call("Fixture.takeRequest") == {}
    mouse("Pressed",100,84)
    mouse("Released",100,84)
    c.call("Input.insertText",{"text":"Clicked"})
    mouse("Pressed",x,y)
    assert c.call("Fixture.takeRequest") == {}
    mouse("Released",x,y)
    c.event("DOM.documentUpdated")
    mouse("Released",x,y)
    posted = c.call("Fixture.takeRequest")
    wire = posted["wire"].encode()
    assert wire.split(b"\n",1)[1] == b'/api/todos{"title":"Clicked"}'
    assert c.call("Fixture.takeRequest") == {}
    status, body = broker_reply(broker,wire)
    c.resolve(posted["ticket"],status,body)
    assert [c.text(n) for n in c.query("#todos li")] == ["Clicked"]
    read = lambda expression, **extra: c.call("Runtime.evaluate", {"expression":expression, **extra})["result"]
    assert read(' document . querySelector( "#todos li" ) . textContent ') == {"type":"string","value":"Clicked"}
    assert read("document.querySelectorAll('body > #todos > li').length") == {"type":"number","value":1}
    assert read("document.querySelector('#title').value",returnByValue=True) == {"type":"string","value":""}
    assert read("document.querySelector('#absent')?.textContent") == {"type":"undefined"}
    c.call("Runtime.evaluate",{"expression":"document.querySelector('#absent').textContent"},code=-32000)
    c.call("Runtime.evaluate",{"expression":"document.querySelector('#title').value","contextId":999},code=-32602)
    for invalid in (
        "document.cookie",
        "document.querySelector('#title').remove()",
        "document.querySelector('#title');",
        "document.querySelectorAll('#title')",
        "document.querySelectorAll('#todos li').length + 1",
        "document.querySelector('input[type^ =text]').value",
        "document.querySelector('#title').value = 'Injected'",
        "document.querySelector('#title').value; fetch('/api/todos')",
    ):
        c.call("Runtime.evaluate",{"expression":invalid},code=-32601)
    assert c.call("Fixture.takeRequest") == {}
    mouse("Pressed",x,y)
    c.navigate()
    get = c.call("Fixture.takeRequest")
    c.resolve(get["ticket"],200,b'[]')
    mouse("Released",x,y)
    assert c.call("Fixture.takeRequest") == {}
    c.close()
print("Fixture pointer + scalar reads: moved control, exact click submit, strict grammar, and navigation reset passed")


large = PAGE.replace(b'<h1>Todos</h1>', b'<h1>Polish &amp; text <b>\xc5\xbc</b></h1><p id="big">' + b"x"*4097 + b'</p>')
with Fixture(source=large,tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    assert c.call("Runtime.evaluate",{"expression":"document.querySelector('h1').textContent"}) == {
        "result":{"type":"string","value":"Polish & text ż"}}
    c.call("Runtime.evaluate",{"expression":"document.querySelector('#big').textContent"},code=-32000)
    assert c.call("Runtime.evaluate",{"expression":"document.querySelectorAll('p').length"}) == {
        "result":{"type":"number","value":2}}
    c.close()
print("Fixture scalar evaluation: nested decoded text, UTF-8, strict result limit and survival passed")

# Use the same mixed ancestry fixture tested by the stylesheet cascade.
with Fixture(source=(ROOT.parent / "selector-chains.html").read_bytes(),tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    for selector, ids in (
        (".outer > .branch .target", ["deep"]),
        (".outer > .target", ["direct"]),
        (".outer .target", ["deep", "tie", "direct"]),
        (".outer > .gone", ["gone"]),
        (".outer > .near .target", []),
    ):
        result = c.query(selector)
        assert [node for ident in ids for node in c.query("#" + ident)] == result
        r = c.call("Runtime.evaluate",{"expression":f"document.querySelectorAll('{selector}').length"})
        assert r["result"] == {"type":"number","value":len(ids)}, (selector,r)
    c.close()
print("Stylesheet and DOM/evaluation selector chains share ancestry matching")

with Fixture(tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    first = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.issue("Target.createTarget",{"url":"about:blank"})
    second = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    target = c.response()["targetId"]
    opts = {"transferMode":"ReturnAsStream"}
    for sess in (first,second):
        c.sess = sess
        c.call("Runtime.runIfWaitingForDebugger")
        c.call("Page.navigate",{"url":"http://fixture.test/"})
    first_read = c.call("Page.printToPDF",opts)
    c.sess = first
    other = {"handle":first_read["stream"]}
    c.call("IO.read",other,code=-32000)
    c.call("IO.close",other,code=-32000)
    own = {"handle":c.call("Page.printToPDF",opts)["stream"]}
    assert own != other
    assert c.call("IO.read",{"size":5,**own}) == {
        "base64Encoded":True,"data":"JVBERi0=","eof":False,
    }
    c.sess = second
    assert c.call("IO.read",{"size":5,**other})["data"] == "JVBERi0="
    c.sess = None
    c.issue("Target.closeTarget",{"targetId":target})
    c.event("Target.detachedFromTarget",None)
    assert c.response() == {"success":True}
    c.issue("Target.createTarget",{"url":"about:blank"})
    replacement = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    c.response()
    c.sess = replacement
    c.call("Runtime.runIfWaitingForDebugger")
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    c.call("IO.read",other,code=-32000)
    c.sess = first
    assert c.call("IO.read",{"size":3,**own})["data"] == "MS40"
    assert c.call("IO.close",own) == {}
    c.close()
print("PDF streams are private to the issuing control session and do not survive tab replacement")

with Fixture(source=(ROOT.parent / "attribute-selectors.html").read_bytes(),tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    for selector, ids in (
        ("[data-state]", ["first","second","nested","hidden-item","empty"]),
        (".card > p[DATA-STATE=Ready][data-extra]", ["first"]),
        ('.card > p[data-state="Ready" i][data-extra]', ["first","second"]),
        ('.card p[data-label="one ], two & three"]', ["first"]),
        ('p[hidden][data-state]', ["hidden-item"]),
        ('[data-empty=""]', ["empty"]),
        ('[data-state="wrong"]', []),
        ('input[type=submit]', ["submit-item"]),
        ('input[type=submit s]', []),
        ('input[name=title]', []),
        ('input[name=title i]', ["submit-item"]),
    ):
        result = c.query(selector)
        assert [node for ident in ids for node in c.query("#" + ident)] == result, (selector,result)
        r = c.call("Runtime.evaluate",{"expression":f"document.querySelectorAll('{selector}').length"})
        assert r["result"] == {"type":"number","value":len(ids)}, (selector,r)
    for ident, expected in {
        "first":["id","first","data-state","Ready","data-extra","","data-label","one ], two & three"],
        "second":["id","second","data-state","ready","data-extra","yes"],
        "empty":["id","empty","data-empty","","data-state","Ready"],
        "hidden-item":["id","hidden-item","hidden","","data-state","ready"],
        "submit-item":["id","submit-item","type","SUBMIT","name","Title"],
    }.items():
        element, = c.query("#" + ident)
        assert c.call("DOM.getAttributes",{"nodeId":element}) == {"attributes":expected}
    tag, = c.query("section > div")
    assert c.call("DOM.getAttributes",{"nodeId":tag}) == {"attributes":[]}
    text, = c.call("DOM.describeNode",{"nodeId":c.query("#first")[0],"depth":1})["node"]["children"]
    c.call("DOM.getAttributes",{"nodeId":text["nodeId"]},code=-32000)
    c.call("DOM.getAttributes",{"nodeId":c.root()},code=-32000)
    c.call("DOM.getAttributes",{"nodeId":element,"depth":1},code=-32602)
    c.call("DOM.setAttributeValue",{"nodeId":element,"name":"type","value":"text"},code=-32601)
    root = c.root()
    for sel in ("[name^ =t]","[name$]","[name!t]","[name=123]","[name=title z]","[name=]","[name","[=title]","[type=submit i] [ ]"):
        c.call("DOM.querySelectorAll",{"nodeId":root,"selector":sel},code=-32602)
    c.close()
print("Stylesheet, DOM and bounded evaluation share attribute selector grammar and matching")

with Fixture(source=(ROOT.parent / "attribute-value-selectors.html").read_bytes(),tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    for selector, ids in json.loads((ROOT.parent / "attribute-value-queries.json").read_text()):
        result = c.query(selector)
        assert [node for ident in ids for node in c.query("#" + ident)] == result, (selector,result)
        length = c.call("Runtime.evaluate",{"expression":f"document.querySelectorAll('{selector}').length"})
        assert length["result"] == {"type":"number","value":len(ids)}, (selector,length)
    c.close()
print("CDP and bounded evaluation match ordered attribute-value queries")

with Fixture(source=(ROOT.parent / "sibling-selectors.html").read_bytes(),tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    for selector, ids in json.loads((ROOT.parent / "sibling-queries.json").read_text()):
        result = c.query(selector)
        assert [node for ident in ids for node in c.query("#" + ident)] == result, (selector,result)
        length = c.call("Runtime.evaluate",{"expression":f'document.querySelectorAll("{selector}").length'})
        assert length["result"] == {"type":"number","value":len(ids)}, (selector,length)
    for selector in ("+ p", "p ~", "p + ~ p", "p ~~ p", "p || p"):
        c.call("DOM.querySelectorAll",{"nodeId":c.root(),"selector":selector},code=-32602)
    scoped = c.query("#scope")[0]
    assert c.call("DOM.querySelectorAll",{"nodeId":scoped,"selector":"#scope + section > .target"}) == {"nodeIds":[]}
    c.close()
print("CDP and bounded evaluation match ordered sibling queries")

with Fixture(source=(ROOT.parent / "child-pseudos.html").read_bytes(),tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    for selector, ids in json.loads((ROOT.parent / "child-pseudo-queries.json").read_text()):
        result = c.query(selector)
        assert [node for ident in ids for node in c.query("#" + ident)] == result, (selector,result)
        length = c.call("Runtime.evaluate",{"expression":f'document.querySelectorAll("{selector}").length'})
        assert length["result"] == {"type":"number","value":len(ids)}, (selector,length)
    for selector in ("p::first-child", "p:last-child()", "p:nth-child(2)", "p:hover", "p:"):
        c.call("DOM.querySelectorAll",{"nodeId":c.root(),"selector":selector},code=-32602)
    scoped = c.query("#group")[0]
    assert c.call("DOM.querySelectorAll",{"nodeId":scoped,"selector":"#singleton > :only-child"}) == {"nodeIds":[]}
    c.close()
print("CDP and bounded evaluation match ordered structural pseudo-class queries")

nowrap_fields = b"""<div style="width:185px;display:block">Lead <input id="wrap"></div>
<div style="width:185px;display:block;white-space:nowrap">Lead <input id="nowrap"></div>"""
with Fixture(source=nowrap_fields,tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    wrap = c.call("DOM.getBoxModel",{"nodeId":c.query("#wrap")[0]})["model"]
    nowrap = c.call("DOM.getBoxModel",{"nodeId":c.query("#nowrap")[0]})["model"]
    assert wrap["width"] == nowrap["width"] == 176
    assert nowrap["border"][0] - wrap["border"][0] == 40
    c.close()
print("CDP geometry follows input wrapping and no-wrap overflow")

scroll_fixture = b'<div style="background-color:#224466;width:100px;height:720px"></div><div style="height:600px"></div>'
with Fixture(source=scroll_fixture,tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True})
    sess = c.event("Target.attachedToTarget",None)["params"]["sessionId"]
    assert c.response() == {}
    c.sess = sess
    c.call("Page.navigate",{"url":"http://fixture.test/"})
    wheel = {"type":"mouseWheel","x":30,"y":30,"deltaX":0,"deltaY":64}
    for invalid in ({"deltaX":1},{"deltaY":1000001},{"deltaY":1.5},{"y":600},{"modifiers":2}):
        c.call("Input.dispatchMouseEvent",wheel|invalid,code=-32602)
    assert c.call("Page.getLayoutMetrics")["cssLayoutViewport"]["pageY"] == 0
    assert c.call("Input.dispatchMouseEvent",wheel) == {}
    assert c.call("Page.getLayoutMetrics")["cssLayoutViewport"]["pageY"] == 64
    pdf = base64.b64decode(c.call("Page.printToPDF")["data"])
    pixel_start = pdf.index(b"\nstream\n")+8
    for x,y,rgb in [(24,0,b"\x22\x44\x66"),(24,599,b"\x22\x44\x66"),(23,0,b"\xff\xff\xff")]:
        offset = pixel_start+(800*y+x)*3
        assert pdf[offset:offset+3] == rgb
    c.close()
print("Root scroll rejects unsupported wheel input and clips painted boxes at the top")

# Geometry comes from the same layout as the SVG/bitmap, including nested
# padding and zero-size boxes. Hidden/unsupported/stale nodes never resolve.
padded = (ROOT.parent / "block-padding.html").read_bytes()
padded = padded.replace(b"</body>", b'<div id="hidden-box" hidden><div id="hidden-child"></div></div>'
                        b'<span id="inline-box">inline</span><div id="empty-box"></div></body>')
def quad(x, y, w, h):
    return [x,y,x+w,y,x+w,y+h,x,y+h]

with Fixture(source=padded) as c:
    for selector, outer, inner in [
        ("#pad-outer", (24,32,130,75), (36,37,110,65)),
        ("#pad-first", (36,37,110,13), (40,38,102,10)),
        ("#pad-wrap", (36,50,110,52), (38,52,102,48)),
        ("#pad-next", (24,107,48,16), (28,111,40,8)),
        ("#empty-box", (24,171,746,0), (24,171,746,0)),
    ]:
        node, = c.query(selector)
        actual = c.call("DOM.getBoxModel", {"nodeId":node})["model"]
        assert actual == {"content":quad(*inner),"padding":quad(*outer),
                          "border":quad(*outer),"margin":quad(*outer),
                          "width":outer[2],"height":outer[3]}, actual
    for selector in ("#hidden-box","#hidden-child","#inline-box"):
        node, = c.query(selector)
        c.call("DOM.getBoxModel", {"nodeId":node},code=-32000)
    node, = c.query("#pad-wrap")
    c.call("DOM.getBoxModel",{"backendNodeId":node},code=-32602)
    c.call("DOM.getBoxModel",{"nodeId":node,"objectId":"unsafe"},code=-32602)
    c.navigate()
    c.call("DOM.getBoxModel",{"nodeId":node},code=-32000)
    c.close()
print("CDP box geometry matches painted layout with padding, hidden nodes, and navigation invalidation")

# A handle owns no general JS object, cannot cross a session or tab, has a
# live per-session cap, and is invalidated on release and projection changes.
with Fixture(source=padded, tabs=True) as c:
    c.issue("Target.setAutoAttach",{"autoAttach":True,"waitForDebuggerOnStart":False,"flatten":True})
    p1 = c.event("Target.attachedToTarget", None)["params"]
    assert c.response() == {}
    c.sess = p1["sessionId"]
    c.call("DOM.enable")
    c.navigate()
    node, = c.query("#pad-wrap")
    c.call("DOM.resolveNode",{"nodeId":node,"executionContextId":123},code=-32602)
    expression = " document . querySelector( '#pad-wrap' ) "
    evaluate = lambda **params: c.call("Runtime.evaluate", {"expression":expression, **params})["result"]
    c.call("Runtime.evaluate",{"expression":expression,"returnByValue":True},code=-32601)
    c.call("Runtime.evaluate",{"expression":expression,"returnByValue":"false"},code=-32602)
    c.call("Runtime.evaluate",{"expression":expression,"objectGroup":"other"},code=-32602)
    assert c.call("Runtime.evaluate",{"expression":"document.querySelector('#absent')"})["result"] == {
        "type":"object","subtype":"null","value":None}
    handles = [evaluate(returnByValue=False)] + [
        c.call("DOM.resolveNode", {"nodeId":node})["object"] for _ in range(7)]
    ids = [h["objectId"] for h in handles]
    assert len(set(ids)) == 8
    assert all(h["type"] == "object" and h["subtype"] == "node" for h in handles)
    c.call("DOM.resolveNode",{"nodeId":node},code=-32000)
    c.call("Runtime.evaluate",{"expression":expression},code=-32000)
    assert c.call("Runtime.evaluate",{"expression":"document.querySelector('#absent')"})["result"]["value"] is None
    model = c.call("DOM.getBoxModel",{"nodeId":node})
    assert c.call("DOM.getBoxModel",{"objectId":ids[0]}) == model
    assert c.call("DOM.requestNode",{"objectId":ids[0]}) == {"nodeId":node}
    c.call("Runtime.releaseObject",{"objectId":ids[0]})
    c.call("DOM.requestNode",{"objectId":ids[0]},code=-32000)
    reused = evaluate()["objectId"]
    assert reused not in ids
    c.sess = None
    browser_observer = c.call("Target.attachToBrowserTarget")["sessionId"]
    c.sess = browser_observer
    inspector = c.call("Target.attachToTarget",{"targetId":p1["targetInfo"]["targetId"],"flatten":True})["sessionId"]
    c.sess = inspector
    c.call("DOM.requestNode",{"objectId":reused},code=-32000)
    observer_ids = [evaluate()["objectId"] for _ in range(8)]
    assert c.call("DOM.requestNode",{"objectId":observer_ids[0]}) == {"nodeId":node}
    c.sess = p1["sessionId"]
    c.call("Runtime.releaseObject",{"objectId":observer_ids[0]},code=-32000)
    c.sess = browser_observer
    c.issue("Target.detachFromTarget",{"sessionId":inspector})
    c.event("Target.detachedFromTarget")
    assert c.response() == {}
    c.sess = c.call("Target.attachToTarget",{"targetId":p1["targetInfo"]["targetId"],"flatten":True})["sessionId"]
    c.call("DOM.requestNode",{"objectId":observer_ids[0]},code=-32000)
    fresh = c.call("DOM.resolveNode",{"nodeId":node})["object"]["objectId"]
    assert fresh not in observer_ids
    c.sess = None
    c.issue("Target.createTarget",{"url":"about:blank"})
    p2 = c.event("Target.attachedToTarget", None)["params"]
    assert c.response()["targetId"] == p2["targetInfo"]["targetId"]
    c.sess = p2["sessionId"]
    c.call("DOM.enable")
    c.navigate()
    c.call("DOM.requestNode",{"objectId":reused},code=-32000)
    c.call("DOM.getAttributes",{"nodeId":node},code=-32000)
    c.sess = p1["sessionId"]
    c.navigate()
    c.call("DOM.getAttributes",{"nodeId":node},code=-32000)
    for stale in (reused,fresh,ids[1]):
        c.call("DOM.requestNode",{"objectId":stale},code=-32000)
    node, = c.query("#pad-wrap")
    assert c.call("DOM.resolveNode",{"nodeId":node})["object"]["objectId"] != reused
    c.close()
print("Fixture node handles enforce lifetime, capacity, session ownership and tab independence")

with Fixture(source=(b'<p id="edge"' + b' data-x="x"'*90 +
                     b'>duplicate</p><p id="many"' +
                     b"".join(b" data-a%d" % k for k in range(64)) +
                     b'>many</p><p id="large" data-large="' + b"x"*4097 +
                     b'">large</p>')) as c:
    edge, = c.query("#edge")
    assert c.call("DOM.getAttributes",{"nodeId":edge}) == {"attributes":["id","edge","data-x","x"]}
    for selector in ("#many","#large"):
        element, = c.query(selector)
        c.call("DOM.getAttributes",{"nodeId":element},code=-32000)
    assert c.call("DOM.getAttributes",{"nodeId":edge}) == {"attributes":["id","edge","data-x","x"]}
    c.close()
print("Fixture attribute inspection enforces source and distinct-name budgets without affecting later reads")

with Fixture(source=(ROOT.parent / "block-margins.html").read_bytes()) as c:
    def quad(x,y,w,h):
        return [x,y,x+w,y,x+w,y+h,x,y+h]
    for ident, border, inner, outside in (
        ("margin-center",(48,32,72,16),(52,34,64,12),(24,32,120,16)),
        ("margin-fluid",(36,48,100,10),(36,48,100,10),(24,48,120,10)),
        ("margin-right",(94,58,40,8),(94,58,40,8),(24,58,120,8)),
        ("margin-overflow",(24,66,124,6),(24,66,124,6),(24,66,120,6)),
    ):
        node, = c.query("#" + ident)
        result = c.call("DOM.getBoxModel",{"nodeId":node})["model"]
        assert result == {"content":quad(*inner),"padding":quad(*border),
                          "border":quad(*border),"margin":quad(*outside),
                          "width":border[2],"height":border[3]}, result
    c.close()
print("CDP box geometry separates resolved horizontal margins from the painted border box")

with Fixture(source=(ROOT.parent / "block-borders.html").read_bytes()) as c:
    for ident, border, padding, inner, outside in (
        ("border-parent",(24,32,134,48),(27,35,128,42),(31,39,120,34),(24,32,134,48)),
        ("border-fluid",(31,39,120,16),(33,41,116,12),(35,43,112,8),(31,39,120,16)),
        ("border-center",(67,55,48,14),(71,59,40,6),(71,59,40,6),(31,55,120,14)),
        ("border-zero",(31,69,4,4),(33,71,0,0),(33,71,0,0),(31,69,4,4)),
        ("border-next",(24,80,20,7),(24,80,20,7),(24,80,20,7),(24,80,20,7)),
    ):
        node, = c.query("#" + ident)
        result = c.call("DOM.getBoxModel",{"nodeId":node})["model"]
        assert result == {"content":quad(*inner),"padding":quad(*padding),
                          "border":quad(*border),"margin":quad(*outside),
                          "width":border[2],"height":border[3]}, result
    c.close()
print("CDP box geometry separates solid and transparent borders from padding and content")

with Fixture(source=(ROOT.parent / "block-box-sizing.html").read_bytes()) as c:
    for ident, border, padding, inner, outside in (
        ("sizing-parent",(24,32,120,67),(24,32,120,67),(24,32,120,67),(24,32,120,67)),
        ("sizing-card",(54,32,60,24),(56,34,56,20),(59,38,50,12),(24,32,120,24)),
        ("sizing-child",(59,38,50,5),(59,38,50,5),(59,38,50,5),(59,38,50,5)),
        ("sizing-small",(76,56,16,16),(79,59,10,10),(84,64,0,0),(24,56,120,16)),
        ("sizing-content",(24,72,50,17),(26,74,46,13),(29,77,40,7),(24,72,50,17)),
        ("sizing-auto",(31,89,106,10),(33,91,102,6),(36,94,96,0),(24,89,120,10)),
    ):
        node, = c.query("#" + ident)
        result = c.call("DOM.getBoxModel",{"nodeId":node})["model"]
        assert result == {"content":quad(*inner),"padding":quad(*padding),
                          "border":quad(*border),"margin":quad(*outside),
                          "width":border[2],"height":border[3]}, result

    c.close()
print("CDP box-sizing resolves border-box and content-box with consistent nested geometry")

with Fixture(source=(ROOT.parent / "block-size-limits.html").read_bytes()) as c:
    for ident, border, padding, inner, outside in (
        ("size-parent",(24,32,120,59),(24,32,120,59),(24,32,120,59),(24,32,120,59)),
        ("size-max",(49,32,70,20),(51,34,66,16),(54,37,60,10),(24,32,120,20)),
        ("size-conflict",(98,52,46,16),(98,52,46,16),(100,54,42,12),(24,52,120,16)),
        ("size-capped",(24,68,120,17),(24,68,120,17),(26,70,116,13),(24,68,120,17)),
        ("size-child",(26,70,35,18),(26,70,35,18),(26,70,35,18),(26,70,35,18)),
        ("size-reset",(24,85,120,6),(24,85,120,6),(24,85,120,6),(24,85,120,6)),
    ):
        node, = c.query("#" + ident)
        result = c.call("DOM.getBoxModel",{"nodeId":node})["model"]
        assert result == {"content":quad(*inner),"padding":quad(*padding),
                          "border":quad(*border),"margin":quad(*outside),
                          "width":border[2],"height":border[3]}, result
    c.close()
print("CDP box dimensions share bounded min/max sizing and normal-flow positions")
