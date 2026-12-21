"""Resolve required browser files from the linked engine, even in a fresh shell."""
import os
from pathlib import Path
import re
import subprocess
import sys


def engine_files(root):
    binary = root / "ks-engine"
    dynamic = subprocess.check_output(["readelf", "-Wd", binary], text=True,
                                      env={**os.environ, "LC_ALL": "C"})
    sibling = root / "engine.so"
    if re.search(r"\(NEEDED\).*\[engine\.so\]", dynamic):
        if not sibling.is_file() or not sibling.stat().st_size or "[$ORIGIN]" not in dynamic:
            raise ValueError("AOT runtime requires engine.so beside ks-engine")
        return binary, sibling
    if sibling.exists():
        raise ValueError("Unexpected engine.so in a Clang runtime")
    return (binary,)


if __name__ == "__main__":
    directory, expected = sys.argv[1:]
    files = engine_files(Path(directory))
    actual = "aot" if len(files) == 2 else "clang"
    if actual != expected:
        raise SystemExit(f"Expected {expected}, found {actual}")
    print("Verified", actual, *files)
