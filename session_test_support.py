"""Pipe client shared by native browser and offline app tests."""
import os
import select
import subprocess
import time

EXE = "./out/kitesurf"
def bundle(pages):
    body = b"KITESURF/1\n" + b"".join(b"page %s %d\n%s\n" % (path, len(html), html) for path, html in pages) + b"run\n"
    return b"bundle %d\n%s" % (len(body), body)

def render(html, mode="--png"):
    args = [EXE] + ([mode] if mode else [])
    return subprocess.run(args, input=html, check=True, capture_output=True, timeout=5).stdout

class Client:
    def __init__(self, mode="--session"):
        self.p = subprocess.Popen([EXE, mode], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE)
        self.pending = b""

    def send(self, data):
        self.p.stdin.write(data)
        self.p.stdin.flush()

    def fill(self, deadline):
        assert select.select([self.p.stdout], [], [], max(0, deadline - time.monotonic()))[0], "no response while stdin remains open"
        data = os.read(self.p.stdout.fileno(), 65536)
        assert data, "unexpected EOF"
        self.pending += data

    def line(self):
        deadline = time.monotonic() + 5
        while b"\n" not in self.pending:
            self.fill(deadline)
        line, self.pending = self.pending.split(b"\n", 1)
        return line

    def command(self, cmd, expected=b"ok"):
        self.send(cmd + b"\n")
        assert (seen := self.line()) == expected, (cmd, seen, expected)

    def payload(self, size, max_size=2_000_000):
        assert 0 <= size <= max_size, size
        deadline = time.monotonic() + 5
        while len(self.pending) < size:
            self.fill(deadline)
        data, self.pending = self.pending[:size], self.pending[size:]
        return data

    def frame(self, cmd, kind, expected):
        self.command(cmd, kind + b" " + str(len(expected)).encode())
        assert self.payload(len(expected)) == expected

    def __enter__(self):
        return self

    def __exit__(self, *_):
        if self.p.poll() is None:
            self.p.kill()
        self.p.communicate(timeout=5)
