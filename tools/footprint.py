#!/usr/bin/env python3
"""Measure a packed Linux browser and the libraries linked on this machine."""

import argparse
import json
import os
from pathlib import Path
import subprocess


def linked(program):
    output = subprocess.check_output(
        ["ldd", program], text=True, env={**os.environ, "LC_ALL": "C"}
    )
    if "not found" in output:
        raise SystemExit(f"Unresolved dependencies for {program}\n{output}")
    paths = (line.rsplit(" => ", 1)[-1].rsplit(" (0x", 1)[0].strip()
             for line in output.splitlines())
    return {Path(p).resolve() for p in paths if p.startswith("/")}


def measure(directory, binaries, modules=()):
    # Apparent bytes, counting a shared library only once even when both
    # executables and several optional services link to it.
    files = [p for p in directory.rglob("*") if not p.is_symlink() and p.is_file()]
    installed = sum(p.stat().st_size for p in files)
    libraries = set()

    def include(program):
        libraries.update(p for p in linked(program) if not p.is_relative_to(directory))

    def total():
        return installed + sum(p.stat().st_size for p in libraries)

    for binary in binaries:
        include(binary)
    core = total()
    extra = {}
    for module in modules:
        before = total()
        include(module)
        extra[module.name] = total() - before
    return dict(installedBytes=installed, withLinkedLibrariesBytes=core,
                serviceLibraryIncrements=extra, withAllLibrariesBytes=total(),
                libraries={p.name: p.stat().st_size for p in sorted(libraries)})


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("runtime", type=Path, help="directory made by pack-assets.py --runtime")
parser.add_argument("--chromium", type=Path, help="chrome-headless-shell in its unpacked directory")
args = parser.parse_args()
root = args.runtime.resolve()
result = {"goose": measure(root, [root / "ks-engine", root / "ks-serve"],
                          sorted((root / "ks-modules").glob("*.so")))}
if args.chromium:
    shell = args.chromium.resolve()
    result["chromium"] = measure(shell.parent, [shell])
print(json.dumps(result, indent=2))
