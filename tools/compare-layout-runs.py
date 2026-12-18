"""Compare two static --check-layout captures from compare-reftests.mjs."""

import argparse
import csv
import json
from pathlib import Path


def load(path):
    settings = json.loads(path.read_text())
    rows = settings.pop("results")
    if not settings.get("layout") or not rows:
        raise ValueError(f"{path} needs a nonempty --check-layout capture")
    for name, row in rows.items():
        if ("test" in row) == bool(row.get("skip")):
            raise ValueError(f"{path} needs either a capture or a skip reason for {name}")
    return settings, rows


def matches(page, styles):
    # firstStyle stops at a change in document order. Only count a style
    # match when the complete lists can be paired.
    result = {"geometry": page["firstBox"] is None, "pixels": page["differentPixels"] == 0}
    if styles:
        a, b = page["goose"], page["chromium"]
        result["styles"] = len(a) == len(b) and all(
            (x["tag"], x["id"], x.get("styles")) == (y["tag"], y["id"], y.get("styles"))
            for x, y in zip(a, b)
        )
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--out", type=Path, help="save a per-page TSV including skips and pixel counts")
    args = parser.parse_args()
    settings, old = load(args.before)
    current, new = load(args.after)
    if settings != current or old.keys() != new.keys():
        parser.error("different capture settings or path sets")
    checked = sorted(k for k in old if "test" in old[k])
    if not checked or any(old[k].get("skip") != new[k].get("skip") for k in old):
        parser.error("no comparable pages or different skips")
    print(f"{len(checked)} compared, {len(old) - len(checked)} skipped")
    rows = {k: {"path": k, "skip": old[k].get("skip", "")} for k in sorted(old)}
    metrics = ["geometry", "pixels"]
    if settings.get("styles"):
        metrics.append("styles")
    for label, run in (("before", old), ("after", new)):
        for path in checked:
            page = run[path]["test"]
            values = matches(page, settings.get("styles"))
            for metric, ok in values.items():
                rows[path][f"{label} {metric}"] = int(ok)
            rows[path][f"{label} differing pixels"] = page["differentPixels"]
    lost = False
    for metric in metrics:
        before, after = ({k for k in checked if rows[k][f"{label} {metric}"]}
                         for label in ("before", "after"))
        print(f"{metric}: {len(before)} -> {len(after)} of {len(checked)} exact")
        for k in sorted(before ^ after):
            print("  gained" if k in after else "  lost", k)
        lost |= bool(before - after)
    if args.out:
        with args.out.open("w", newline="") as stream:
            writer = csv.DictWriter(stream, fieldnames=rows[checked[0]], delimiter="\t", lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows.values())
    if lost:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
