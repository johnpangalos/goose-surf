"""Offline CDP message contract tests against the native Goose entry point."""
import base64
import json
import re
import shutil
import subprocess
from session_test_support import Client, render

MODE = "--cdp-fixture"
HTML = b'<title>CDP fixture</title><p style="color:#008080">Native PNG</p><script>this is inert</script>'
START = b"document %d\n%s" % (len(HTML), HTML)


class Cdp(Client):
    def __init__(self, html=HTML):
        super().__init__(MODE)
        self.send(b"document %d\n%s" % (len(html), html))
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


def pdf_pixels(data):
    assert data.startswith(b"%PDF-1.4\n")
    xref_offset = int(data.rsplit(b"startxref\n", 1)[1].splitlines()[0])
    rows = data[xref_offset:].splitlines()
    assert rows[:3] == [b"xref", b"0 6", b"0000000000 65535 f "]
    for i, row in enumerate(rows[3:8], 1):
        assert re.fullmatch(rb"[0-9]{10} 00000 n ", row)
        assert data[int(row[:10]):].startswith(b"%d 0 obj\n" % i)
    image = re.search(rb"/Subtype /Image /Width 800 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate false /Length ([0-9]+) >>\nstream\n", data)
    assert image and int(image[1]) == 1_440_000
    end = image.end() + 1_440_000
    assert data[end:].startswith(b"\nendstream\nendobj\n")
    return data[image.end():end]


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
    c.error(-32000,"Page.printToPDF",session=sess)
    c.error(-32601,"Runtime.evaluate",{"expression":"document.title"},sess)
    c.error(-32601,"Page.navigate",{"url":"https://example.test/"},sess)
    c.error(-32601,"Page.navigate",{"url":"http://fixture.test/#foo"},sess)
    c.error(-32601,"Page.navigate",{"url":"http://fixture.test/","referrer":"http://example.test"},sess)
    assert c.ok("Page.navigate", {"url":"http://fixture.test/"},sess)["frameId"] == "fixture-frame"
    event = c.msg()
    assert event["method"] == "Page.loadEventFired" and event["sessionId"] == sess
    assert c.ok("Target.getTargets")["targetInfos"][0]["url"] == "http://fixture.test/"
    c.error(-32601,"Page.captureScreenshot",{"format":"jpeg"},sess)
    for options in ({"transferMode":"ReturnAsStream","landscape":True}, {"landscape":True},
                    {"paperWidth":10}, {"transferMode":True}):
        c.error(-32602,"Page.printToPDF",options,sess)
    expected_ppm = render(HTML,"--ppm")
    pdf = base64.b64decode(c.ok("Page.printToPDF",session=sess)["data"],validate=True)
    again = c.ok("Page.printToPDF",{"transferMode":"ReturnAsBase64"},sess)["data"]
    assert pdf == base64.b64decode(again,validate=True)
    assert pdf_pixels(pdf) == expected_ppm.split(b"\n",3)[3]
    if shutil.which("pdfinfo") and shutil.which("pdftoppm"):
        info = subprocess.run(["pdfinfo","-"],input=pdf,check=True,capture_output=True,timeout=5).stdout
        assert re.search(rb"Pages:\s+1\b",info)
        assert re.search(rb"Page size:\s+600 x 450 pts",info)
        raster = subprocess.run(["pdftoppm","-r","96","-"],input=pdf,check=True,capture_output=True,timeout=5).stdout
        assert raster.startswith(b"P6\n800 600\n255\n")
        # Poppler can smooth the image edge by a pixel; verify the image
        # orientation and position independently of its resampling.
        def ink_bounds(ppm):
            rgb = ppm.split(b"\n",3)[3]
            assert len(rgb) == 1_440_000
            ink = [i for i in range(800*600) if rgb[3*i:3*i+3] != b"\xff"*3]
            x, y = [i % 800 for i in ink], [i // 800 for i in ink]
            return min(x),min(y),max(x),max(y)
        assert all(abs(a-b) <= 1 for a,b in zip(ink_bounds(raster),ink_bounds(expected_ppm)))
    stream_opts = {"transferMode":"ReturnAsStream"}
    handle = c.ok("Page.printToPDF",stream_opts,sess)["stream"]
    c.error(-32000,"Page.printToPDF",stream_opts,sess)
    c.error(-32602,"IO.read",{"handle":handle,"size":262145},sess)
    c.error(-32602,"IO.read",{"handle":handle,"offset":0},sess)
    c.error(-32601,"IO.read",{"handle":handle})
    c.error(-32000,"IO.read",{"handle":handle+"0"},sess)
    chunks = []
    for i in range(12):
        chunk = c.ok("IO.read",{"handle":handle,"size":173333},sess)
        assert chunk["base64Encoded"] is True
        decoded = base64.b64decode(chunk["data"],validate=True)
        assert 0 < len(decoded) <= 173333
        chunks.append(decoded)
        if chunk["eof"]:
            break
    assert chunk["eof"] is True
    assert b"".join(chunks) == pdf
    assert c.ok("IO.read",{"handle":handle},sess) == {"base64Encoded":True,"data":"","eof":True}
    assert c.ok("IO.close",{"handle":handle},sess) == {}
    c.error(-32000,"IO.read",{"handle":handle},sess)
    pending = c.ok("Page.printToPDF",stream_opts,sess)["stream"]
    assert pending != handle
    c.ok("Page.navigate",{"url":"http://fixture.test/"},sess)
    assert c.msg()["method"] == "Page.loadEventFired"
    c.error(-32000,"IO.read",{"handle":pending},sess)
    for i in range(4):
        result = c.ok("Page.captureScreenshot", {"format":"png"},sess)
        assert base64.b64decode(result["data"],validate=True) == render(HTML)
    c.error(-32000,"Page.captureScreenshot",session=sess)
    c.error(-32000,"Page.printToPDF",session=sess)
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

dom_html = (
    '<title>DOM fixture</title><ul id="todos"><li class="chosen">One &amp; two</li>'
    '<li>Zażółć\n"quote" \\ <b>nested</b></li></ul><li id="outside">Outside</li>'
    '<script>document.getElementById("outside").textContent = "Not run";</script>'
).encode()
with Cdp(dom_html) as c:
    target = c.ok("Target.createTarget", {"url":"about:blank"})["targetId"]
    req = c.request("Target.attachToTarget", {"targetId":target,"flatten":True})
    sess = c.msg()["params"]["sessionId"]
    assert c.msg() == {"id":req,"result":{"sessionId":sess}}
    c.error(-32000,"DOM.getDocument",session=sess)
    c.ok("DOM.enable",session=sess)
    c.ok("Page.navigate",{"url":"http://fixture.test/"},sess)
    assert c.msg() == {"method":"DOM.documentUpdated","sessionId":sess,"params":{}}
    doc = c.ok("DOM.getDocument",{"depth":2},sess)["root"]
    root = doc["nodeId"]
    assert (doc["nodeType"],doc["nodeName"],doc["childNodeCount"]) == (9,"#document",4)
    title, ul, outside, script = doc["children"]
    assert ul["nodeName"] == "UL" and ul["attributes"] == ["id","todos"]
    assert title["children"][0]["nodeValue"] == "DOM fixture"
    assert outside["children"][0]["nodeValue"] == "Outside"
    assert "Not run" in script["children"][0]["nodeValue"]
    todos = [n["nodeId"] for n in ul["children"]]
    all_li = c.ok("DOM.querySelectorAll",{"nodeId":root,"selector":"#todos li"},sess)
    assert all_li == {"nodeIds":todos}
    assert c.ok("DOM.querySelectorAll",{"nodeId":ul["nodeId"],"selector":"UL> LI"},sess) == all_li
    # Result scope restricts the subjects, not the ancestors used for matching.
    assert c.ok("DOM.querySelectorAll",{"nodeId":todos[1],"selector":"ul > li > b"},sess)["nodeIds"]
    assert c.ok("DOM.querySelectorAll",{"nodeId":root,"selector":"ul > b"},sess) == {"nodeIds":[]}
    assert c.ok("DOM.querySelector",{"nodeId":root,"selector":"UL li.chosen"},sess) == {"nodeId":todos[0]}
    assert c.ok("DOM.querySelectorAll",{"nodeId":ul["nodeId"],"selector":"LI"},sess) == {"nodeIds":todos}
    assert c.ok("DOM.querySelector",{"nodeId":ul["nodeId"],"selector":"#outside"},sess) == {"nodeId":0}
    assert c.ok("DOM.querySelectorAll",{"nodeId":root,"selector":".absent"},sess) == {"nodeIds":[]}
    first = c.ok("DOM.describeNode",{"nodeId":todos[0],"depth":1},sess)["node"]
    second = c.ok("DOM.describeNode",{"nodeId":todos[1],"depth":2},sess)["node"]
    assert first["children"][0]["nodeValue"] == "One & two"
    assert second["children"][0]["nodeValue"] == 'Zażółć\n"quote" \\ '
    assert second["children"][1]["children"][0]["nodeValue"] == "nested"
    for unsupported in ["ul >> li","ul >","li:nth-child(2)","li, b","#","* " * 8 + "*","x" * 129]:
        c.error(-32602,"DOM.querySelector",{"nodeId":root,"selector":unsupported},sess)
    c.error(-32000,"DOM.querySelector",{"nodeId":first["children"][0]["nodeId"],"selector":"*"},sess)
    c.error(-32602,"DOM.getDocument",{"depth":-1},sess)
    c.error(-32602,"DOM.getDocument",{"depth":3},sess)
    c.error(-32602,"DOM.getDocument",{"pierce":True},sess)
    c.error(-32601,"DOM.setNodeValue",{"nodeId":todos[0],"value":"mutate"},sess)
    out = c.ok("Page.captureScreenshot",session=sess)
    assert base64.b64decode(out["data"],validate=True) == render(dom_html)
    c.ok("Page.navigate",{"url":"http://fixture.test/"},sess)
    assert c.msg()["method"] == "DOM.documentUpdated"
    c.error(-32000,"DOM.describeNode",{"nodeId":todos[0]},sess)
    assert c.ok("DOM.getDocument",{"depth":0},sess)["root"]["nodeId"] != root
    c.ok("DOM.disable",session=sess)
    c.ok("Page.navigate",{"url":"http://fixture.test/"},sess)
    assert c.ok("Browser.close") == {}

for bad, error in [
    (b"document 262145\n", b"budget"),
    (b"document 4\nabc", b"truncated"),
    (b"document 1\n\xff", b"UTF-8"),
    (START+b'{', b"truncated CDP"),
    (START+b'x'*4097+b"\n", b"4 KiB"),
]:
    r = subprocess.run(["./out/kitesurf",MODE],input=bad,capture_output=True,timeout=5)
    assert r.returncode != 0 and error in r.stderr

print("Native offline CDP fixture: discovery, target/session lifecycle, read-only DOM, stale nodes, exact PNG and PDF image, request validation and bounds passed")

# Browser-level argument shape taken from the pinned Playwright trace.
auto = {"autoAttach":True,"waitForDebuggerOnStart":True,"flatten":True}
with Cdp() as c:
    for bad in [{**auto,"flatten":False},{**auto,"filter":[]},
                {**auto,"waitForDebuggerOnStart":"true"},{**auto,"autoAttach":False}]:
        c.error(-32602,"Target.setAutoAttach",bad)
    assert c.ok("Target.setAutoAttach",auto) == {}
    target = c.ok("Target.createTarget",{"url":"about:blank"})["targetId"]
    attached = c.msg()
    assert attached["method"] == "Target.attachedToTarget"
    sess, info = attached["params"]["sessionId"], attached["params"]["targetInfo"]
    assert attached["params"]["waitingForDebugger"] is True
    assert (info["targetId"],info["url"],info["attached"]) == (target,"about:blank",True)
    assert c.ok("Target.getTargetInfo") == {"targetInfo":info}
    assert c.ok("Target.getTargetInfo",session=sess) == {"targetInfo":info}
    assert c.ok("Target.getTargetInfo",{"targetId":target}) == {"targetInfo":info}
    c.error(-32000,"Target.setAutoAttach",auto)
    c.error(-32602,"Target.attachToTarget",{"targetId":target,"flatten":True})
    c.error(-32000,"Page.navigate",{"url":"http://fixture.test/"},sess)
    c.error(-32601,"Runtime.evaluate",{"expression":"42"},sess)
    c.error(-32601,"Page.addScriptToEvaluateOnNewDocument",{"source":"42"},sess)
    c.error(-32602,"Page.setLifecycleEventsEnabled",{"enabled":1},sess)
    assert c.ok("Page.enable",session=sess) == {}
    frame = c.ok("Page.getFrameTree",session=sess)["frameTree"]["frame"]
    assert frame["id"] == "fixture-frame" and frame["url"] == "about:blank"
    assert c.ok("Page.setLifecycleEventsEnabled",{"enabled":True},sess) == {}
    for name in ("commit","DOMContentLoaded","load"):
        event = c.msg()
        assert event["method"] == "Page.lifecycleEvent" and event["sessionId"] == sess
        assert (event["params"]["name"],event["params"]["loaderId"],event["params"]["frameId"]) == (
            name,frame["loaderId"],frame["id"])
    assert c.ok("Page.setLifecycleEventsEnabled",{"enabled":True},sess) == {}
    assert c.ok("Runtime.runIfWaitingForDebugger",session=sess) == {}
    for _ in range(2):
        c.error(-32601,"Page.navigate",{"url":"https://example.test/"},sess)
        nav = c.ok("Page.navigate",{"url":"http://fixture.test/"},sess)
        assert nav["frameId"] == frame["id"] and nav["loaderId"] != frame["loaderId"]
        expected = ["Page.lifecycleEvent","Page.frameNavigated","Page.lifecycleEvent",
                    "Page.domContentEventFired","Page.lifecycleEvent","Page.loadEventFired"]
        events = [c.msg() for _ in expected]
        assert [e["method"] for e in events] == expected
        assert all(e["sessionId"] == sess for e in events)
        for i,name in [(0,"init"),(2,"DOMContentLoaded"),(4,"load")]:
            assert (events[i]["params"]["name"],events[i]["params"]["loaderId"]) == (name,nav["loaderId"])
        frame = c.ok("Page.getFrameTree",session=sess)["frameTree"]["frame"]
        assert frame == events[1]["params"]["frame"]
        assert (frame["url"],frame["loaderId"]) == ("http://fixture.test/",nav["loaderId"])
    assert c.ok("Page.setLifecycleEventsEnabled",{"enabled":False},sess) == {}
    c.ok("Page.navigate",{"url":"http://fixture.test/"},sess)
    assert c.msg()["method"] == "Page.loadEventFired"
    i = c.request("Target.closeTarget",{"targetId":target})
    assert c.msg()["params"]["sessionId"] == sess
    assert c.msg() == {"id":i,"result":{"success":True}}
    assert c.ok("Target.setAutoAttach",{**auto,"waitForDebuggerOnStart":False}) == {}
    replacement = c.ok("Target.createTarget",{"url":"about:blank"})["targetId"]
    params = c.msg()["params"]
    assert replacement != target and params["sessionId"] != sess and not params["waitingForDebugger"]
    c.error(-32001,"Page.getFrameTree",session=sess)
    assert c.ok("Page.getFrameTree",session=params["sessionId"])["frameTree"]["frame"]["url"] == "about:blank"
    assert c.ok("Browser.close") == {}
print("Native offline CDP startup: strict flattened auto-attach, pause/resume, frame/loader identity and opt-in lifecycle ordering passed")
