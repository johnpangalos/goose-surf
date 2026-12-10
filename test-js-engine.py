#!/usr/bin/env python3
"""Differential test: run fixtures/js/*.js in the Goose engine and in Node."""
import pathlib
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parent
engine = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else root / "out" / "es"
prelude = (root / "fixtures/js/prelude.js").read_text()
failed = 0
total = 0
for path in sorted((root / "fixtures/js").glob("*.js")):
    if path.name == "prelude.js":
        continue
    source = prelude + path.read_text()
    runs = []
    for command in (["node", "-"], [str(engine)]):
        done = subprocess.run(command, input=source, capture_output=True, text=True, timeout=60)
        runs.append(done.stdout.splitlines() + done.stderr.splitlines())
    expected, actual = runs
    total += len(expected)
    if expected != actual:
        for i in range(max(len(expected), len(actual))):
            want = expected[i] if i < len(expected) else "<missing>"
            got = actual[i] if i < len(actual) else "<missing>"
            if want != got:
                failed += 1
                print(f"{path.name}:{i + 1}\n  node  {ascii(want)[:300]}\n  goose {ascii(got)[:300]}")
if failed:
    sys.exit(f"{failed} of {total} JavaScript results differ from Node")
print(f"ok: {total} JavaScript results match Node")
