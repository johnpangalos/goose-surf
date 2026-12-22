"""Adapted client control only. Browser, socket, server and lifecycle are test doubles."""
from hashlib import sha256
import os
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch
from urllib.parse import urlunsplit

from audit.test_shapes import DOC, HEADERS
from offline import Smoke
from owned_url import _Local, _Page, check_owned_url

EXPECTED = DOC.replace("http:", "https:")


def setUpModule():
    # Read only a pinned, clean test checkout. Do not invoke a WPT runner.
    root = Path(os.environ["WPT_SRC"]).resolve()
    git = ["git", "-C", str(root)]
    if subprocess.check_output(git + ["rev-parse", "HEAD"]).decode().strip() != (
            "ed5a113c628a2fe255aad1861b2b6e6c230b1817"):
        raise ValueError("WPT pin mismatch")
    if subprocess.check_output(git + ["status", "--porcelain", "--", "webdriver", "tools"]):
        raise ValueError("expected clean WPT libraries and fixtures")
    source = root / "webdriver/tests/classic/get_current_url/get.py"
    if sha256(source.read_bytes()).hexdigest() != "d05e5ed7fe64f00406edff25fa02ba620deaa3af807ed1688742c8233da3ca2d":
        raise ValueError("fixture mismatch")
    unittest.addModuleCleanup(sys.path.__setitem__, slice(None), sys.path.copy())
    sys.path.insert(0, str(root / "tools"))
    import localpaths  # WPT's pinned Python libraries
    sys.path.insert(0, str(root / "webdriver"))
    from tests.classic.get_current_url import get
    if Path(get.__file__).resolve() != source:
        raise ValueError("unexpected fixture module")


class AdaptedClient(unittest.TestCase):
    def setUp(self):
        block = patch("socket.socket", side_effect=AssertionError("unexpected socket"))
        block.start()
        self.addCleanup(block.stop)
        self.server = MagicMock(started=True, use_ssl=True)
        self.server.httpd.scheme = "https"
        self.server.httpd.socket.getsockname.return_value = ("127.0.0.1", 8123)
        self.server.get_url.side_effect = lambda path, query: urlunsplit(
            ("https", "127.0.0.1:8123", path, query, ""))
        self.browser = MagicMock()
        self.context = self.browser.new_context.return_value
        self.context.__enter__.return_value = self.context
        self.page = self.context.new_page.return_value
        self.page.context = self.context
        self.cdp = self.context.new_cdp_session.return_value
        self.frame = dict(id="root", loaderId="initial", url="about:blank")
        self.cdp.send.side_effect = lambda method, *args: (
            {"frameTree": {"frame": self.frame.copy()}} if method == "Page.getFrameTree" else {})
        self.load_id = "committed"
        self.page.goto.side_effect = self.load

    def load(self, url, **options):
        self.frame.update(url=url, loaderId="committed")
        name, callback = self.cdp.on.call_args.args
        self.assertEqual(name, "Page.lifecycleEvent")
        callback(dict(frameId="root", loaderId=self.load_id, name="load"))
        return SimpleNamespace(status=200, url=url, request=SimpleNamespace(redirected_from=None))

    def released(self):
        self.cdp.remove_listener.assert_called_once_with(*self.cdp.on.call_args.args)
        self.cdp.detach.assert_called_once()
        self.context.__exit__.assert_called_once()

    def test_pinned_client_and_assertion(self):
        response = check_owned_url(self.browser, self.server)
        self.assertEqual(response.status, 200)
        self.assertEqual(response.body, {"value": EXPECTED})
        self.assertEqual(dict(response.headers), HEADERS)
        self.page.goto.assert_called_once_with(EXPECTED, wait_until="load", timeout=3000)
        self.released()

    def test_rejections_never_navigate(self):
        with Smoke(_Page(self.page, self.server)) as smoke:
            local = _Local(smoke)
            start = local.send("POST", "session", {"capabilities": {"alwaysMatch": {}}})
            path = "session/" + start.body["value"]["sessionId"]
            for method, uri, body, code, expected in [
                ("GET", "session/unknown/url", None, 404, "invalid session id"),
                ("POST", path + "/url", {"url": "foo"}, 400, "invalid argument"),
                ("POST", path + "/url", {"url": DOC}, 400, "invalid argument"),
            ]:
                result = local.send(method, uri, body)
                self.assertEqual((result.status, result.body["value"]["error"]), (code, expected))
            self.assertEqual(local.send("DELETE", path).body, {"value": None})
            ended = local.send("GET", path + "/url")
            self.assertEqual((ended.status, ended.body["value"]["error"]), (404, "invalid session id"))
        self.page.goto.assert_not_called()
        self.cdp.on.assert_not_called()
        self.cdp.detach.assert_called_once()

    def test_wrong_loader_cannot_complete(self):
        from webdriver.error import TimeoutException
        self.load_id = "initial"
        with self.assertRaises(TimeoutException):
            check_owned_url(self.browser, self.server)
        self.released()

    def test_unavailable_fixture(self):
        self.server.started = False
        with self.assertRaises(ValueError):
            check_owned_url(self.browser, self.server)
        self.page.goto.assert_not_called()
        self.context.__exit__.assert_called_once()

    def test_failed_setup_releases_session(self):
        self.frame["url"] = ""
        with self.assertRaisesRegex(ValueError, "expected a new page"):
            check_owned_url(self.browser, self.server)
        self.page.goto.assert_not_called()
        self.context.__exit__.assert_called_once()
        self.cdp.detach.assert_called_once()

    def test_interrupted_navigation(self):
        self.page.goto.side_effect = RuntimeError("synthetic interruption")
        with self.assertRaisesRegex(RuntimeError, "synthetic interruption"):
            check_owned_url(self.browser, self.server)
        self.released()
