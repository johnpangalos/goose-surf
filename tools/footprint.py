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


def measure_kitesurf(image):
    # Count the application tree and its required workerd executable.
    # Resolve workerd's libraries in the image that actually runs it.
    image_id = subprocess.check_output(
        ["podman", "image", "inspect", "--format", "{{.Id}}", image], text=True
    ).strip()
    script = r"""
set -eu
cd /opt/kitesurf
test -x /usr/local/bin/workerd
find . -type f -printf '%s\n' | awk '{n+=$1} END{printf "%.0f\n", n}'
stat -Lc '%s' /usr/local/bin/workerd
deps=$(LC_ALL=C ldd /usr/local/bin/workerd)
case "$deps" in *"not found"*) echo "$deps" >&2; exit 1;; esac
printf '%s\n' "$deps" | awk '$2=="=>" {print $3} $1~/^\// {print $1}' |
while read -r lib; do readlink -f "$lib"; done |
sort -u | xargs -r stat -Lc '%s %n'
"""
    lines = subprocess.check_output([
        "podman", "run", "--pull=never", "--rm", "--network=none",
        "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--entrypoint", "/bin/sh", image_id, "-c", script,
    ], text=True).splitlines()
    app, executable = map(int, lines[:2])
    libraries = {path: int(size) for size, path in (s.split(" ", 1) for s in lines[2:])}
    if not app or not executable or not libraries:
        raise SystemExit("Incomplete Kitesurf runtime measurement")
    total = app + executable + sum(libraries.values())
    return dict(imageId=image_id, applicationBytes=app, workerdBytes=executable,
                installedBytes=app + executable, withLinkedLibrariesBytes=total,
                serviceLibraryIncrements={}, withAllLibrariesBytes=total, libraries=libraries)


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("runtime", type=Path, help="directory made by pack-assets.py --runtime")
parser.add_argument("--chromium", type=Path, help="chrome-headless-shell in its unpacked directory")
parser.add_argument("--kitesurf-image", help="local Podman image with /opt/kitesurf and workerd")
args = parser.parse_args()
root = args.runtime.resolve()
result = {"goose": measure(root, [root / "ks-engine", root / "ks-serve"],
                          sorted((root / "ks-modules").glob("*.so")))}
if args.chromium:
    shell = args.chromium.resolve()
    result["chromium"] = measure(shell.parent, [shell])
if args.kitesurf_image:
    result["kitesurf"] = measure_kitesurf(args.kitesurf_image)
print(json.dumps(result, indent=2))
