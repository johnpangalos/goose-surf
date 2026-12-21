"""Synthetic Classic response checks. No sockets, browser, WPT import or session implementation."""
import json
import unittest
from uuid import UUID

HEADERS = {"cache-control": "no-cache", "content-type": "application/json; charset=utf-8"}
DOC = ("http://127.0.0.1:8123/webdriver/tests/support/inline.py?"
       "doc=%3C%21doctype+html%3E%0A%3Cmeta+charset%3DUTF-8%3E%0A%3Cp%3Eframe"
       "&mime=text%2Fhtml&charset=UTF-8")
# Example data only. This fixed port is never opened.
NEW = {"sessionId": "00000000-0000-4000-8000-000000000001",
       "capabilities": {"setWindowRect": False, "pageLoadStrategy": "normal"}}

def check(status, headers, body, command):
    for key, expected in HEADERS.items():
        if headers.get(key) != expected:
            raise ValueError(key)
    reply = json.loads(body)
    if not isinstance(reply, dict) or "value" not in reply:
        raise ValueError("response must contain value")
    v = reply["value"]
    codes = {"invalid session id": 404, "invalid argument": 400, "timeout": 500}
    if status != codes.get(command, 200):
        raise ValueError("HTTP status")
    if command in codes:
        ok = (isinstance(v, dict) and v.get("error") == command and
              all(isinstance(v.get(k), str) for k in ("message", "stacktrace")))
    elif command == "create":
        ok = (isinstance(v, dict) and isinstance(v.get("capabilities"), dict) and
              isinstance(v.get("sessionId"), str) and UUID(v["sessionId"]) is not None)
    elif command == "current":
        ok = isinstance(v, str) and v == DOC
    elif command in ("timeouts", "navigate", "delete"):
        ok = v is None
    else:
        raise ValueError("outside this smoke")
    if not ok:
        raise ValueError("value")
    return v

class Examples(unittest.TestCase):
    def test_session_envelope(self):
        self.assertEqual(check(200, HEADERS, json.dumps({"value": NEW}), "create"), NEW)
        for value in [dict(NEW, sessionId="bad"), dict(NEW, capabilities=[]), {}]:
            with self.assertRaises(ValueError):
                check(200, HEADERS, json.dumps({"value": value}), "create")

    def test_null_is_explicit(self):
        for command in ("timeouts", "navigate", "delete"):
            self.assertIsNone(check(200, HEADERS, '{"value":null}', command))
            for body in ['{}', '{"value":{}}', '{"value":false}']:
                with self.assertRaises(ValueError):
                    check(200, HEADERS, body, command)

    def test_exact_url(self):
        self.assertEqual(check(200, HEADERS, json.dumps({"value": DOC}), "current"), DOC)
        for wrong in [None, {"url": DOC}, 12, DOC.split("?")[0], DOC.replace("+", "%20")]:
            with self.assertRaises(ValueError):
                check(200, HEADERS, json.dumps({"value": wrong}), "current")

    def test_error_envelopes(self):
        for status, name in [(400, "invalid argument"), (404, "invalid session id"), (500, "timeout")]:
            value = {"error": name, "message": "synthetic", "stacktrace": ""}
            check(status, HEADERS, json.dumps({"value": value}), name)
            for wrong in [dict(value, message=1), dict(value, stacktrace=None), dict(value, error="no such window")]:
                with self.assertRaises(ValueError):
                    check(status, HEADERS, json.dumps({"value": wrong}), name)
            with self.assertRaises(ValueError):
                check(200, HEADERS, json.dumps({"value": value}), name)

    def test_required_headers(self):
        for headers in [{}, {"cache-control": "no-cache"}, {"content-type": HEADERS["content-type"]}]:
            with self.assertRaises(ValueError):
                check(200, headers, '{"value":null}', "delete")

if __name__ == "__main__":
    unittest.main()
