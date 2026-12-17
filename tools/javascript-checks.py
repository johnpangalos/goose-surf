#!/usr/bin/env python3
"""Compare a synchronous subset of Test262 built-ins with Node on Goose misses."""
import argparse
import concurrent.futures
import json
from pathlib import Path
import re
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("test262", type=Path, help="directory with harness/ and test/")
parser.add_argument("--engine", type=Path, default=Path("out/es"))
parser.add_argument("--out", type=Path, default=Path("out/javascript-checks.json"))
parser.add_argument("--regexp-buffer-boundaries", action="store_true",
                    help="enable experimental Unicode buffer assertions in Goose")
parser.add_argument("--workers", type=int, default=4)
args = parser.parse_args()
engine = [args.engine.resolve()]
if args.regexp_buffer_boundaries:
    engine.append("--regexp-buffer-boundaries")
base = args.test262 / "test/built-ins"
harness = args.test262 / "harness"
marker = b"Test262:end"


def run(command, source):
    try:
        proc = subprocess.run(command, input=source, capture_output=True, timeout=4)
    except subprocess.TimeoutExpired:
        return "TIMEOUT"
    if proc.returncode == 0 and marker in proc.stdout.splitlines():
        return "PASS"
    if proc.returncode < 0:
        return f"SIGNAL {-proc.returncode}"
    return "FAIL"


def check(path):
    body = path.read_text()
    if re.search(r"negative:|\$262|\$DONOTEVALUATE|flags:.*(?:async|module|raw)", body):
        return None
    includes = re.search(r"includes:\s*\[([^\]]*)\]", body)
    libs = ["sta.js", "assert.js"]
    if includes:
        libs.extend(x.strip() for x in includes[1].split(",") if x.strip())
    strict = '"use strict";\n' if re.search(r"flags:.*onlyStrict", body) else ""
    prelude = "\n".join((harness / lib).read_text() for lib in libs)
    script = (strict + "var print = console.log;\n" + prelude + "\n" + body + '\nconsole.log("Test262:end");').encode()
    result = {"goose": run(engine, script)}
    if result["goose"] != "PASS":
        result["node"] = run(["node", "-"], script)
    return path.relative_to(base).as_posix(), result


files = sorted(path for group in ("String/prototype", "RegExp", "Error", "JSON", "Object/is")
               for path in (base / group).rglob("*.js") if "property-escapes" not in path.parts)
if not files:
    parser.error("no built-in tests found")
with concurrent.futures.ThreadPoolExecutor(args.workers) as pool:
    results = dict(row for row in pool.map(check, files) if row)
args.out.write_text(json.dumps(results, indent=2) + "\n")
passed = sum(v["goose"] == "PASS" for v in results.values())
only_node = sum(v.get("node") == "PASS" for v in results.values())
print(f"{passed}/{len(results)} Goose passes, {only_node} misses passing in Node, "
      f"{len(results)-passed-only_node} misses on both")
