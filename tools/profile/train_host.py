"""Collect PGO execution counts for ks-serve over local HTTP and CDP WebSocket."""

import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import signal
import socket
import struct
import subprocess
import sys
import threading

host_bin, engine_bin, assets_dir, prof_pattern = sys.argv[1:5]

ROWS_HTML = (
    "<!doctype html><style>body{margin:0;font:14px Arial}.r{height:24px;background:#eee}"
    ".r:nth-child(odd){background:#ddd}</style><main>"
    + "".join(f'<div class="r"><span>Item {i}</span><b>Details</b></div>' for i in range(120))
    + "</main>"
)
CARDS_HTML = (
    '<!doctype html><style>body{margin:0;font:13px Arial;background:#f0f4f8}'
    'section{display:flex;flex-wrap:wrap;gap:12px;padding:16px}'
    '.c{width:180px;padding:10px;border-radius:8px;background:#fff;box-shadow:0 2px 6px #0002;border:1px solid #d0d8e0}'
    '</style><section>'
    + "".join(f'<article class="c"><h3>Card {i}</h3><p>Metric {i}%</p></article>' for i in range(24))
    + "</section>"
)
FRAME_HTML = (
    '<!doctype html><style>body{margin:0}iframe{border:0;width:128px;height:64px}</style>'
    '<iframe src="/child"></iframe>'
)
CHILD_HTML = '<!doctype html><div id="b" style="width:64px;height:32px;background:#703aae"></div>'


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = ROWS_HTML if self.path.startswith("/rows") else (
            CARDS_HTML if self.path.startswith("/cards") else (
                FRAME_HTML if self.path.startswith("/frame") else CHILD_HTML
            )
        )
        raw = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self, *args):
        pass


class WsClient:
    def __init__(self, url):
        m = re.match(r"ws://127\.0\.0\.1:(\d+)(/.*)", url)
        assert m, url
        port, path = int(m.group(1)), m.group(2)
        self.sock = socket.create_connection(("127.0.0.1", port), timeout=15)
        self.buf = bytearray()
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
            f"Upgrade: websocket\r\nConnection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        while b"\r\n\r\n" not in self.buf:
            chunk = self.sock.recv(4096)
            assert chunk, "WS handshake EOF"
            self.buf.extend(chunk)
        end = self.buf.index(b"\r\n\r\n")
        assert b"101" in self.buf[:end], self.buf[:end]
        del self.buf[: end + 4]
        self.next_id = 0

    def _read_exact(self, n):
        while len(self.buf) < n:
            chunk = self.sock.recv(max(4096, n - len(self.buf)))
            assert chunk, "WS EOF"
            self.buf.extend(chunk)
        out = bytes(self.buf[:n])
        del self.buf[:n]
        return out

    def recv_json(self):
        while True:
            b0, b1 = self._read_exact(2)
            op = b0 & 0x0F
            length = b1 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]
            payload = self._read_exact(length)
            if op == 1:
                return json.loads(payload.decode("utf-8"))
            if op == 8:
                raise EOFError("WS closed")

    def send_raw(self, method, params=None, session_id=None):
        self.next_id += 1
        cid = self.next_id
        msg = {"id": cid, "method": method}
        if params is not None:
            msg["params"] = params
        if session_id is not None:
            msg["sessionId"] = session_id
        raw = json.dumps(msg, separators=(",", ":")).encode("utf-8")
        mask = os.urandom(4)
        hdr = bytearray([0x81])
        n = len(raw)
        if n < 126:
            hdr.append(0x80 | n)
        elif n < 65536:
            hdr.append(0x80 | 126)
            hdr.extend(struct.pack("!H", n))
        else:
            hdr.append(0x80 | 127)
            hdr.extend(struct.pack("!Q", n))
        hdr.extend(mask)
        masked = bytes(b ^ mask[i & 3] for i, b in enumerate(raw))
        self.sock.sendall(bytes(hdr) + masked)
        return cid

    def wait_ids(self, pending):
        results = {}
        while len(results) < len(pending):
            reply = self.recv_json()
            rid = reply.get("id")
            if rid in pending:
                assert "error" not in reply, reply
                results[rid] = reply.get("result", {})
        return results

    def send_cdp(self, method, params=None, session_id=None):
        cid = self.send_raw(method, params, session_id)
        return self.wait_ids({cid})[cid]

    def close(self):
        self.sock.close()


srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
srv.daemon_threads = True
port = srv.server_address[1]
t = threading.Thread(target=srv.serve_forever, daemon=True)
t.start()

env = dict(os.environ, LLVM_PROFILE_FILE=prof_pattern)
proc = subprocess.Popen(
    [host_bin, "--port", "0", "--engine", engine_bin, "--assets", assets_dir],
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
    env=env,
)
try:
    line = proc.stdout.readline().decode("utf-8", errors="replace").strip()
    m = re.search(r"(ws://\S+)", line)
    assert m, f"ks-serve failed to start: {line}"
    ws = WsClient(m.group(1))
    # Concurrent multi-target burst: create, navigate, evaluate, and screenshot 8 targets in parallel.
    cids = [ws.send_raw("Target.createTarget", {"url": "about:blank"}) for _ in range(8)]
    res = ws.wait_ids(set(cids))
    tids = [res[c]["targetId"] for c in cids]
    aids = [ws.send_raw("Target.attachToTarget", {"targetId": tid, "flatten": True}) for tid in tids]
    ares = ws.wait_ids(set(aids))
    sids = [ares[c]["sessionId"] for c in aids]
    setup = []
    for sid in sids:
        setup.append(ws.send_raw("Page.enable", {}, sid))
        setup.append(ws.send_raw("Runtime.enable", {}, sid))
        setup.append(ws.send_raw("Emulation.setDeviceMetricsOverride",
                                 {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False}, sid))
    ws.wait_ids(set(setup))
    navs = [ws.send_raw("Page.navigate", {"url": f"http://127.0.0.1:{port}/{'frame' if i % 4 == 3 else ('cards' if i % 4 == 2 else 'rows')}"}, sid)
            for i, sid in enumerate(sids)]
    ws.wait_ids(set(navs))
    for _ in range(3):
        evals = [ws.send_raw("Runtime.evaluate",
                             {"expression": "document.querySelectorAll('.r').length || document.querySelectorAll('.c').length || document.querySelectorAll('iframe').length",
                              "returnByValue": True}, sid) for sid in sids]
        eres = ws.wait_ids(set(evals))
        for i, c in enumerate(evals):
            expected = 1 if i % 4 == 3 else (24 if i % 4 == 2 else 120)
            assert eres[c]["result"]["value"] == expected, (i, eres[c])
        shots = [ws.send_raw("Page.captureScreenshot", {"format": "png"}, sid) for sid in sids]
        sres = ws.wait_ids(set(shots))
        for c in shots:
            assert sres[c].get("data")
    closes = [ws.send_raw("Target.closeTarget", {"targetId": tid}) for tid in tids]
    ws.wait_ids(set(closes))
    ws.close()
finally:
    proc.send_signal(signal.SIGTERM)
    _, err = proc.communicate(timeout=15)
    srv.shutdown()
    if proc.returncode != 0:
        raise RuntimeError(f"train_host exit {proc.returncode}: {err.decode(errors='replace')}")
