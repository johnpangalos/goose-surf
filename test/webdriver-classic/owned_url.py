"""One in-process Classic check. No launcher, socket connection or driver listener."""
from contextlib import contextmanager
import json
from math import ceil
from time import monotonic

from offline import Event, FIXTURE, Smoke


def document(server):
    """Accept only the existing test's own running HTTPS WebTestHttpd."""
    from tests.support.inline import build_inline

    if not server.started or not server.use_ssl or server.httpd.scheme != "https":
        raise ValueError("expected a running HTTPS fixture")
    host, port = server.httpd.socket.getsockname()
    if host != "127.0.0.1" or not 1024 <= port <= 65535:
        raise ValueError("expected the owned IPv4 loopback binding")
    url = build_inline(server.get_url, "<p>frame")
    if url != f"https://127.0.0.1:{port}/" + FIXTURE.split("/", 3)[3]:
        raise ValueError("unexpected inline fixture")
    return url


class _Page:
    """The caller owns the fresh context. This adapter owns its sole page session."""
    def __init__(self, page, server):
        self.fixture = document(server)
        self.page = page
        self.tab = "owned-tab"  # Only this page-specific CDP session supplies events.

    def open(self):
        self.cdp = self.page.context.new_cdp_session(self.page)
        try:
            self.cdp.send("Page.enable")
            self.cdp.send("Page.setLifecycleEventsEnabled", {"enabled": True})
            root = self.frame_tree()["frameTree"]["frame"]
            if root["url"] != "about:blank":
                raise ValueError("expected a new page")
            self.root = root["id"]
            return self.tab, self.root, root["loaderId"]
        except Exception:
            self.close()
            raise

    def frame_tree(self):
        return self.cdp.send("Page.getFrameTree")

    @contextmanager
    def listen(self):
        self.loads = []
        self.start = monotonic()

        def record(params):
            if params["name"] == "load" and params["frameId"] == self.root:
                self.loads.append(Event(ceil((monotonic() - self.start) * 1000), self.tab,
                                        self.root, params["loaderId"]))

        self.cdp.on("Page.lifecycleEvent", record)
        try:
            yield
        finally:
            self.cdp.remove_listener("Page.lifecycleEvent", record)

    def navigate(self, url, limit):
        if url != self.fixture or limit != 3000:
            raise ValueError("only the selected fixture and unscaled page timeout")
        response = self.page.goto(url, wait_until="load", timeout=limit)
        if (response is None or response.status != 200 or response.url != url or
                response.request.redirected_from is not None):
            raise ValueError("expected a direct successful fixture response")
        frame = self.frame_tree()["frameTree"]["frame"]
        if frame["url"] != url or frame.get("urlFragment"):
            raise ValueError("unexpected root document")
        return {"frameId": frame["id"], "loaderId": frame["loaderId"]}

    def observed(self, limit):
        return (event for event in self.loads if event.ms <= limit)

    def close(self):
        self.cdp.detach()


class _Local:
    """Only the in-memory client boundary. The dispatcher owns the session lifetime."""
    def __init__(self, smoke):
        self.smoke = smoke
        self.current = None

    def close(self):
        pass  # Session.start closes an idle HTTP connection. There is none here.

    def send(self, method, uri, body=None, **kwargs):
        from webdriver.transport import Response, ResponseHeaders

        status, headers, raw = self.smoke.request(method, "/" + uri, body)
        response = Response(status, json.loads(raw), ResponseHeaders(list(headers.items())))
        if method == "GET" and status == 200:
            self.current = response
        return response


def check_owned_url(browser, server):
    """For an isolated test owner only. No existing contexts, addresses or URLs as input."""
    from webdriver import Session
    from tests.classic.get_current_url.get import test_get_current_url_matches_location

    with browser.new_context() as context:
        page = _Page(context.new_page(), server)
        with Smoke(page) as smoke:
            client = Session("127.0.0.1", 0, capabilities={"alwaysMatch": {}})
            client.transport = local = _Local(smoke)
            with client:
                client.timeouts.implicit = 0
                client.timeouts.page_load = 3
                client.timeouts.script = 1
                test_get_current_url_matches_location(client, page.fixture)
                value = local.current.body["value"]
                if local.current.status != 200 or type(value) is not str or value != page.fixture:
                    raise ValueError("unexpected Classic URL value")
                return local.current
