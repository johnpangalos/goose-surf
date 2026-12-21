"""Exercise the in-memory dispatcher using the unchanged packet as an oracle."""
import json
import unittest

from audit.test_shapes import DOC, HEADERS, NEW, check
from offline import Event, Fake, Smoke

CREATE = {"capabilities": {"alwaysMatch": {}}}


class DispatcherTests(unittest.TestCase):
    def start(self, fake=None):
        self.fake = fake if fake is not None else Fake()
        self.model = Smoke(self.fake)
        self.addCleanup(self.model.close)
        created = check(*self.model.request("POST", "/session", CREATE), "create")
        self.assertEqual(set(created), {"sessionId", "capabilities"})
        self.assertEqual(created["capabilities"], NEW["capabilities"])
        self.path = "/session/" + created["sessionId"]
        self.url = self.path + "/url"
        for field, value in [("implicit", 0), ("pageLoad", 3000), ("script", 1000)]:
            check(*self.model.request("POST", self.path + "/timeouts", {field: value}), "timeouts")
        self.assertEqual(self.model.timeouts, {"implicit": 0, "pageLoad": 3000, "script": 1000})
        self.assertEqual(self.fake.calls, ["open"])

    def expect_error(self, response, status, code):
        actual, headers, body = response
        self.assertEqual((actual, headers), (status, HEADERS))
        parsed = json.loads(body)
        self.assertEqual(set(parsed), {"value"})
        value = parsed["value"]
        self.assertEqual(set(value), {"error", "message", "stacktrace"})
        self.assertEqual(value["error"], code)
        self.assertTrue(all(isinstance(v, str) for v in value.values()))
        if code in ("invalid session id", "invalid argument", "timeout"):
            check(*response, code)

    def rejected(self, status, code, *request):
        before = self.fake.calls.copy()
        self.expect_error(self.model.request(*request), status, code)
        self.assertEqual(self.fake.calls, before)

    def navigate(self):
        return self.model.request("POST", self.url, {"url": DOC})

    def test_full_sequence_and_ended_session(self):
        self.start()
        with self.model:
            check(*self.navigate(), "navigate")
            check(*self.model.request("GET", self.url), "current")
            for k, v in [("implicit", 0), ("pageLoad", 300000), ("script", 30000)]:
                check(*self.model.request("POST", self.path + "/timeouts", {k: v}), "timeouts")
            self.assertEqual(self.model.timeouts, {"implicit": 0, "pageLoad": 300000, "script": 30000})
            check(*self.model.request("DELETE", self.path), "delete")
            self.rejected(404, "invalid session id", "GET", self.url)
            self.rejected(404, "invalid session id", "DELETE", self.path)
            self.rejected(500, "session not created", "POST", "/session", CREATE)
        self.assertEqual(self.fake.calls, ["open", "listen", ("navigate", DOC, 3000),
                                           "events", "unlisten", "frameTree", "close"])
        self.assertFalse(self.fake.active or self.fake.listening)

    def test_unknown_session_does_not_dispatch(self):
        self.start()
        for method, suffix, body in [("GET", "/url", None), ("POST", "/url", {"url": DOC}),
                                     ("POST", "/timeouts", {"pageLoad": 1}), ("DELETE", "", None)]:
            self.rejected(404, "invalid session id", method, "/session/unknown" + suffix, body)
        self.rejected(404, "unknown command", "GET", "/session//url")
        self.rejected(500, "session not created", "POST", "/session", CREATE)
        check(*self.navigate(), "navigate")
        self.assertIn(("navigate", DOC, 3000), self.fake.calls)

    def test_bad_document_does_not_consume_navigation(self):
        self.start()
        for body in [None, {}, {"url": 1}, {"url": "foo"}, {"url": DOC.split("?")[0]},
                     {"url": DOC.replace("+", "%20")}]:
            self.rejected(400, "invalid argument", "POST", self.url, body)
        check(*self.navigate(), "navigate")
        self.rejected(500, "unsupported operation", "POST", self.url, {"url": DOC})

    def test_bad_timeouts_are_atomic(self):
        self.start()
        for body in [{"pageLoad": True}, {"pageLoad": -1}, {"pageLoad": 5, "extra": 1}]:
            self.rejected(400, "invalid argument", "POST", self.path + "/timeouts", body)
        self.assertEqual(self.model.timeouts["pageLoad"], 3000)

    def test_unrelated_or_late_load_never_succeeds(self):
        for event in [Event(session="other"), Event(frame="child"), Event(loader="blank"),
                      Event(name="DOMContentLoaded"), Event(method="Page.loadEventFired"),
                      Event(ms=-1), Event(ms=3001)]:
            with self.subTest(event=event):
                self.start(Fake((event,)))
                with self.model:
                    self.expect_error(self.navigate(), 500, "timeout")
                    self.assertFalse(self.fake.listening)
                    self.rejected(500, "unsupported operation", "GET", self.url)
                self.assertEqual(self.fake.calls[-2:], ["unlisten", "close"])
                self.assertNotIn("frameTree", self.fake.calls)

    def test_fast_load_before_reply_and_normal_load(self):
        for instant in [1, 7]:
            with self.subTest(ms=instant):
                self.start(Fake((Event(ms=0, loader="blank"), Event(ms=instant)), commit_ms=5))
                with self.model:
                    check(*self.navigate(), "navigate")
                    check(*self.model.request("GET", self.url), "current")
                    self.assertFalse(self.fake.listening)

    def test_commit_deadline_is_shared_with_load(self):
        self.start(Fake((Event(ms=1),), commit_ms=3001))
        self.expect_error(self.navigate(), 500, "timeout")
        self.assertFalse(self.fake.listening)
        self.assertNotIn("events", self.fake.calls)

    def test_stale_or_failed_commit(self):
        for change in [{"frameId": "child"}, {"loaderId": "blank"}, {"loaderId": ""},
                       {"errorText": "synthetic cancellation"}]:
            with self.subTest(change=change):
                self.start()
                self.fake.commit.update(change)
                with self.model:
                    self.expect_error(self.navigate(), 500, "unknown error")
                    self.assertNotIn("events", self.fake.calls)
                    self.assertFalse(self.fake.listening)

    def test_get_uses_observed_root_instead_of_echo(self):
        self.start()
        check(*self.navigate(), "navigate")
        # Inert observation only. No navigation to the modified string.
        self.fake.root["urlFragment"] = "#observed"
        response = self.model.request("GET", self.url)
        self.assertEqual(json.loads(response[2]), {"value": DOC + "#observed"})
        with self.assertRaises(ValueError):
            check(*response, "current")
        committed = self.fake.root.copy()
        for change in [{"loaderId": "blank"}, {"id": "child"}, {"url": ""}]:
            with self.subTest(change=change):
                self.fake.root = {**committed, **change}
                self.expect_error(self.model.request("GET", self.url), 500, "unknown error")

    def test_exception_releases_listener_and_session_once(self):
        def interrupted():
            yield Event(loader="blank")
            raise RuntimeError("synthetic interruption")
        self.start(Fake(interrupted()))
        with self.assertRaisesRegex(RuntimeError, "synthetic interruption"):
            with self.model:
                self.navigate()
        self.assertEqual(self.fake.calls[-2:], ["unlisten", "close"])
        self.assertFalse(self.fake.active or self.fake.listening)
        self.rejected(404, "invalid session id", "GET", self.url)
        self.model.close()
        self.assertEqual(self.fake.calls.count("close"), 1)
