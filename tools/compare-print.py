#!/usr/bin/env python3
"""Locate differences in saved test/page-rules.mjs results without rescoring."""
import argparse
import csv
import hashlib
import itertools
import json
from pathlib import Path
import sys


def raster(root, browser, fixture, page, digest):
    # Poppler pads sheet numbers to the width of the document's page count.
    name = browser + "-" + fixture.removesuffix(".html").replace("/", "_")
    matches = [p for p in root.glob(name + "-*.ppm")
               if p.stem[len(name)+1:].isdigit() and int(p.stem[len(name)+1:]) == page]
    if len(matches) != 1:
        raise ValueError(f"Expected one raster for {name} sheet {page}")
    data = matches[0].read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Stale raster {matches[0]}")
    magic, dims, maxval, rgb = data.split(b"\n", 3)
    w, h = map(int, dims.split())
    if magic != b"P6" or maxval != b"255" or len(rgb) != 3 * w * h:
        raise ValueError(f"Unexpected pdftoppm output in {matches[0]}")
    return w, h, rgb


def differences(a, b):
    w, h, left = a
    if (w, h) != b[:2]:
        return [f"{w}x{h} vs {b[0]}x{b[1]}", "", "", ""]
    right = b[2]
    count = worst = 0
    x0, y0, x1, y1 = w, h, 0, 0
    for i in range(0, len(left), 3):
        if left[i:i+3] == right[i:i+3]:
            continue
        count += 1
        worst = max(worst, *(abs(left[j] - right[j]) for j in range(i, i+3)))
        y, x = divmod(i // 3, w)
        x0, y0, x1, y1 = min(x0, x), min(y0, y), max(x1, x), max(y1, y)
    bounds = f"{x0},{y0}..{x1},{y1}" if count else ""
    return ["pixels", count, worst, bounds]


def compare(root, browser, name, result):
    test, ref = result["test"], result["expected"]
    selected = result["page"]
    if selected is None:
        selected = range(1, len(test)+1)
    elif isinstance(selected, int):
        selected = [selected]
    for i, page in enumerate(itertools.zip_longest(selected, range(1, len(ref)+1))):
        actual, expected = page
        if actual is None or actual > len(test):
            detail = ["missing test page", "", "", ""]
        elif expected is None:
            detail = ["extra test page", "", "", ""]
        elif test[actual-1] == ref[i]:
            detail = ["identical", 0, 0, ""]
        else:
            detail = differences(raster(root, browser, name, actual, test[actual-1]),
                                 raster(root, browser, result["ref"], expected, ref[i]))
        yield [browser, name, result["relation"], result["match"], actual, expected, *detail]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("files", nargs="*", help="fixture names (default: misses in Goose)")
    args = parser.parse_args()
    root = args.directory
    goose = json.loads((root / "goose.json").read_text())
    browsers = {"goose": goose}
    if (root / "chromium.json").exists():
        browsers["chromium"] = json.loads((root / "chromium.json").read_text())
    out = csv.writer(sys.stdout, delimiter="\t", lineterminator="\n")
    out.writerow(["browser", "file", "relation", "passed", "testPage", "refPage",
                  "comparison", "pixels", "maxChannelDelta", "inclusiveBounds"])
    for name in args.files or [k for k, r in goose.items() if not r["match"]]:
        for browser, results in browsers.items():
            for row in compare(root, browser, name, results[name]):
                out.writerow(["-" if v is None or v == "" else v for v in row])


if __name__ == "__main__":
    main()
