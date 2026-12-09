"""Offline CDP message contract tests against the native Goose entry point."""
import base64
import json
import subprocess
from session_test_support import Client, render

MODE = "--cdp-fixture"
HTML = b'<title>CDP fixture</title><p style="color:#008080">Native PNG</p><script>this is inert</script>'
START = b"document %d\n%s" % (len(HTML), HTML)


class Cdp(Client):
    def __init__(self):
        super().__init__(MODE)
        self.send(START)
        self.id = 0

    def request(self, method, params=None, session=None):
        self.id += 1
        req = {"id": self.id, "method": method}
        if params is not None:
            req["params"] = params
        if session is not None:
            req["sessionId"] = session
        self.send(json.dumps(req).encode()+b"\n")
        return self.id

    def msg(self):
        return json.loads(self.line())

    def ok(self, method, params=None, session=None):
        i = self.request(method, params, session)
        reply = self.msg()
        assert reply["id"] == i and "result" in reply and reply.get("sessionId") == session
        return reply["result"]

    def error(self, code, method, params=None, session=None):
        i = self.request(method, params, session)
        reply = self.msg()
        assert reply["id"] == i and reply["error"]["code"] == code, reply


with Cdp() as c:
    assert c.ok("Browser.getVersion")["product"] == "Kitesurf-Goose/0.1"
    assert c.ok("Target.getBrowserContexts") == {"browserContextIds":[]}
    assert c.ok("Target.getTargets") == {"targetInfos":[]}
    assert c.ok("Target.setDiscoverTargets", {"discover":True}) == {}
    target = c.ok("Target.createTarget", {"url":"about:blank"})["targetId"]
    event = c.msg()
    assert event["method"] == "Target.targetCreated"
    assert event["params"]["targetInfo"]["url"] == "about:blank"
    assert event["params"]["targetInfo"]["targetId"] == target
    c.error(-32000,"Target.createTarget",{"url":"about:blank"})
    c.error(-32602,"Target.attachToTarget",{"targetId":target,"flatten":False})
    i = c.request("Target.attachToTarget", {"targetId":target,"flatten":True})
    event = c.msg()
    assert event["method"] == "Target.attachedToTarget"
    sess = event["params"]["sessionId"]
    assert c.msg() == {"id":i,"result":{"sessionId":sess}}
    assert c.ok("Page.enable", session=sess) == {}
    c.error(-32000,"Page.captureScreenshot",session=sess)
    c.error(-32601,"Runtime.evaluate",{"expression":"document.title"},sess)
    c.error(-32601,"Page.navigate",{"url":"https://example.test/"},sess)
    c.error(-32601,"Page.navigate",{"url":"http://fixture.test/#foo"},sess)
    c.error(-32601,"Page.navigate",{"url":"http://fixture.test/","referrer":"http://example.test"},sess)
    assert c.ok("Page.navigate", {"url":"http://fixture.test/"},sess)["frameId"] == "fixture-frame"
    event = c.msg()
    assert event["method"] == "Page.loadEventFired" and event["sessionId"] == sess
    assert c.ok("Target.getTargets")["targetInfos"][0]["url"] == "http://fixture.test/"
    c.error(-32601,"Page.captureScreenshot",{"format":"jpeg"},sess)
    for i in range(8):
        result = c.ok("Page.captureScreenshot", {"format":"png"},sess)
        assert base64.b64decode(result["data"],validate=True) == render(HTML)
    c.error(-32000,"Page.captureScreenshot",session=sess)
    i = c.request("Target.closeTarget",{"targetId":target})
    assert c.msg() == {"method":"Target.detachedFromTarget","params":{"sessionId":sess,"targetId":target}}
    assert c.msg() == {"method":"Target.targetDestroyed","params":{"targetId":target}}
    assert c.msg() == {"id":i,"result":{"success":True}}
    assert c.ok("Target.getTargets") == {"targetInfos":[]}
    tgt2 = c.ok("Target.createTarget",{"url":"about:blank"})["targetId"]
    assert tgt2 != target and c.msg()["params"]["targetInfo"]["targetId"] == tgt2
    c.error(-32001,"Page.captureScreenshot",session=sess)
    assert c.ok("Browser.close") == {}
    assert c.p.wait(timeout=5) == 0

with Cdp() as c:
    for raw, code in [
        (b'{"id":1,"id":2,"method":"Browser.getVersion"}',-32700),
        (b'{"id":"7","method":"Browser.getVersion"}',-32600),
        (b'{"id":1.5,"method":"Browser.getVersion"}',-32600),
        (b'{"id":1000000000,"method":"Browser.getVersion"}',-32600),
        (b'{"id":1,"method":"Browser.getVersion","params":[]}',-32602),
        (b'{"id":1,"method":"Browser.getVersion","params":{"x":1,"x":2}}',-32602),
        (b'{"id":1,"method":"Browser.getVersion","params":{"x":[01]}}',-32700),
        (b'{"id":1,"method":"Browser.getVersion","params":{"x":[1,]}}',-32700),
        (b'{"id":1,"method":"Browser.getVersion","params":{"x":'+b'['*15+b'0'+b']'*15+b'}}',-32700),
        (b'{"id":1,"method":"Browser.getVersion"} trailing',-32700),
    ]:
        c.send(raw+b"\n")
        assert c.msg()["error"]["code"] == code, raw
    assert c.ok("Browser.close") == {}

for bad, error in [
    (b"document 262145\n", b"budget"),
    (b"document 4\nabc", b"truncated"),
    (START+b'{', b"truncated CDP"),
    (START+b'x'*4097+b"\n", b"4 KiB"),
]:
    r = subprocess.run(["./out/kitesurf",MODE],input=bad,capture_output=True,timeout=5)
    assert r.returncode != 0 and error in r.stderr

print("Native offline CDP fixture: discovery, target/session lifecycle, exact PNG, request validation and bounds passed")
