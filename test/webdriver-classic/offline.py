"""Test-only Classic request model. All messages and times are in memory."""
import json
from contextlib import contextmanager
from dataclasses import dataclass
from uuid import uuid4

FIXTURE = ("http://127.0.0.1:8123/webdriver/tests/support/inline.py?"
           "doc=%3C%21doctype+html%3E%0A%3Cmeta+charset%3DUTF-8%3E%0A%3Cp%3Eframe"
           "&mime=text%2Fhtml&charset=UTF-8")
DEFAULTS = {"implicit": 0, "pageLoad": 300000, "script": 30000}


def reply(value, status=200):
    headers = {"cache-control": "no-cache", "content-type": "application/json; charset=utf-8"}
    return status, headers, json.dumps({"value": value}, separators=(",", ":"))


def error(status, code, message):
    return reply({"error": code, "message": message, "stacktrace": ""}, status)


@dataclass(frozen=True)
class Event:
    ms: int = 2
    session: str = "owned-tab"
    frame: str = "root"
    loader: str = "document-1"
    name: str = "load"
    method: str = "Page.lifecycleEvent"


class Fake:
    """One scripted navigation. Times are offsets from its start, in milliseconds."""
    fixture = FIXTURE

    def __init__(self, events=(Event(),), commit_ms=1):
        self.events = events
        self.commit_ms = commit_ms
        self.commit = {"frameId": "root", "loaderId": "document-1"}
        self.root = {"id": "root", "loaderId": "blank", "url": "about:blank"}
        self.calls = []
        self.active = self.listening = False

    def open(self):
        self.calls.append("open")
        self.active = True
        return "owned-tab", self.root["id"], self.root["loaderId"]

    @contextmanager
    def listen(self):
        self.calls.append("listen")
        self.listening = True
        try:
            yield
        finally:
            self.listening = False
            self.calls.append("unlisten")

    def navigate(self, url, limit):
        assert self.active and self.listening and url == FIXTURE
        self.calls.append(("navigate", url, limit))
        if self.commit_ms > limit:
            return None
        self.root = {"id": self.commit["frameId"], "loaderId": self.commit["loaderId"],
                     "url": FIXTURE}
        return self.commit

    def observed(self, limit):
        # Includes events captured after arming but before the commit reply.
        assert self.listening
        self.calls.append("events")
        return (event for event in self.events if 0 <= event.ms <= limit)

    def frame_tree(self):
        assert self.active
        self.calls.append("frameTree")
        return {"frameTree": {"frame": self.root.copy()}}

    def close(self):
        assert self.active and not self.listening
        self.calls.append("close")
        self.active = False


class Smoke:
    """Exactly one local fixture scenario. Request bodies are decoded JSON values."""
    def __init__(self, fake):
        self.fake = fake
        self.sid = None
        self.started = self.attempted = False
        self.timeouts = DEFAULTS.copy()
        self.loaded = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        if self.sid is not None:
            self.sid = self.loaded = None
            self.fake.close()

    def request(self, method, path, body=None):
        if (method, path) == ("POST", "/session"):
            if self.started:
                return error(500, "session not created", "Single-use smoke")
            if body != {"capabilities": {"alwaysMatch": {}}}:
                return error(400, "invalid argument", "Expected empty alwaysMatch")
            self.tab, self.root, self.initial = self.fake.open()
            self.started = True
            self.sid = str(uuid4())
            return reply({"sessionId": self.sid,
                          "capabilities": {"setWindowRect": False, "pageLoadStrategy": "normal"}})

        parts = path.split("/")
        if len(parts) not in (3, 4) or parts[:2] != ["", "session"] or not parts[2]:
            return error(404, "unknown command", "No matching path")
        tail = parts[3:]
        if tail not in ([], ["url"], ["timeouts"]):
            return error(404, "unknown command", "No matching path")
        if parts[2] != self.sid:
            return error(404, "invalid session id", "Inactive test session")
        if not tail and method == "DELETE":
            self.close()
            return reply(None)
        if tail == ["timeouts"] and method == "POST":
            if (not isinstance(body, dict) or not body or
                    any(k not in DEFAULTS or type(v) is not int or not 0 <= v <= 2**53 - 1
                        for k, v in body.items())):
                return error(400, "invalid argument", "Expected integer timeouts")
            self.timeouts.update(body)
            return reply(None)
        if tail == ["url"] and method == "POST":
            if body != {"url": self.fake.fixture}:
                return error(400, "invalid argument", "Expected the fixed document")
            if self.attempted:
                return error(500, "unsupported operation", "Single navigation only")
            self.attempted = True
            return self._navigate()
        if tail == ["url"] and method == "GET":
            if self.loaded is None:
                return error(500, "unsupported operation", "No completed fixture navigation")
            frame = self.fake.frame_tree()["frameTree"]["frame"]
            if (frame["id"] != self.root or frame["loaderId"] != self.loaded or
                    not frame.get("url")):
                return error(500, "unknown error", "Expected the loaded root")
            return reply(frame["url"] + frame.get("urlFragment", ""))
        return error(405, "unknown method", "Unexpected method")

    def _navigate(self):
        limit = self.timeouts["pageLoad"]
        with self.fake.listen():
            commit = self.fake.navigate(self.fake.fixture, limit)
            if commit is None:
                return error(500, "timeout", "No commit by the deadline")
            loader = commit.get("loaderId")
            if (commit.get("errorText") or commit.get("frameId") != self.root or
                    not loader or loader == self.initial):
                return error(500, "unknown error", "No new root commit")
            for event in self.fake.observed(limit):
                if (event.method == "Page.lifecycleEvent" and event.name == "load" and
                        event.session == self.tab and event.frame == self.root and
                        event.loader == loader):
                    self.loaded = loader
                    return reply(None)
            return error(500, "timeout", "No matching load by the deadline")
