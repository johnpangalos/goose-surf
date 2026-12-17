"""Group compare-reftests.mjs --fragments results and check for losses."""

import argparse
import csv
import json
from collections import defaultdict
from math import floor
from pathlib import Path


def load(path):
    data = json.loads(path.read_text())
    rows = data.pop("results")
    if not data.get("fragments") or not rows:
        raise ValueError(f"{path} needs a nonempty --fragments run")
    return data, rows


def edges(rect):
    # Round edges just as Math.round does in the capture script.
    x, y, w, h = rect
    return [floor(v + 0.5) for v in (x, y, x + w, y + h)]


def offset(page):
    """Signed Goose minus Chromium changes at the first differing rounded box."""
    box = page["firstRoundedBox"]
    if not box:
        return "fragments" if page["firstRoundedFragment"] else "boxes-match"
    a, b = box["goose"], box["chromium"]
    if not a or not b or (a["tag"], a["id"]) != (b["tag"], b["id"]):
        return "box-order"
    # Subtract rounded edges, as a fractional translation alone can change
    # the number of pixel columns occupied by an otherwise identical box.
    x, y, right, bottom = edges(a["rect"])
    u, v, end, lower = edges(b["rect"])
    changes = x - u, y - v, (right - x) - (end - u), (bottom - y) - (lower - v)
    return "_".join(f"{name}{value:+d}" for name, value in zip("xywh", changes) if value)


def group(row):
    # A missing box shifts every later index. Stop before comparing two
    # unrelated elements, even if they happen to have the same size.
    test = row["test"]
    box = test["firstRoundedBox"]
    diff = test["firstRoundedFragment"]
    if box and (not diff or box["index"] <= diff["index"]):
        a, b = box["goose"], box["chromium"]
        if not a or not b or (a["tag"], a["id"]) != (b["tag"], b["id"]):
            return "box-order"
    if not diff:
        if box:
            return "box-only"
        if test["differentPixels"]:
            return "paint-or-subpixel"
        if row["ref"]["differentPixels"]:
            return "reference-only"
        return "matching-pixels"
    a, b = diff["goose"], diff["chromium"]
    if not a or not b:
        return "extra-fragment" if a else "missing-fragment"
    x, y, right, bottom = edges(a)
    u, v, end, lower = edges(b)
    if x != u:
        return "shift-xy" if y != v else "shift-x"
    if y != v:
        return "shift-y"
    if right != end and bottom != lower:
        return "size"
    if right != end:
        return "wider" if right > end else "narrower"
    return "taller" if bottom > lower else "shorter"


def agreement(row):
    """Distinguish a matching reference from matching the other engine."""
    # A reftest can pass in both engines when each engine makes the
    # same layout mistake on its test and reference pages. Also flag the
    # converse, when only the reference page differs across engines.
    matches = [engine for engine in ("goose", "chromium")
               if row[engine]["differentPixels"] == 0]
    changed = [side for side in ("test", "ref")
               if row[side]["firstRoundedBox"] or row[side]["firstRoundedFragment"]]
    pixels = "both" if len(matches) == 2 else matches[0] if matches else "neither"
    geometry = "-".join(changed) + "-differ" if changed else "aligned"
    return f"{pixels}-exact__{geometry}"


def write_agreement(path, rows):
    with path.open("w", newline="") as output:
        table = csv.writer(output, delimiter="\t", lineterminator="\n")
        table.writerow(["path", "comparison", "Goose differing pixels", "Chromium differing pixels",
                        "test offset", "reference offset"])
        for name, row in sorted(rows.items()):
            if row.get("skip"):
                table.writerow([name, "skipped", "-", "-", "-", "-"])
            else:
                table.writerow([name, agreement(row), row["goose"]["differentPixels"],
                                row["chromium"]["differentPixels"], offset(row["test"]), offset(row["ref"])])


def losses(old, new):
    for side in ("test", "ref"):
        for key in ("firstRoundedBox", "firstRoundedFragment"):
            if not old[side][key] and new[side][key]:
                yield f"{side} lost {key.removeprefix('firstRounded').lower()} match"
    for side in ("test", "ref", "goose", "chromium"):
        change = new[side]["differentPixels"] - old[side]["differentPixels"]
        if change > 0:
            yield f"{side} +{change} pixels"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--before", type=Path, help="check the entire run for losses before filtering")
    parser.add_argument("--wpt", type=Path, help="group only non-passes from the same WPT selection")
    parser.add_argument("--out", type=Path, help="write JSON groups and, with --agreement, a table of the full capture")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--offsets", action="store_true",
                       help="group by first rounded box changes on test and reference pages, in pixels")
    modes.add_argument("--agreement", action="store_true",
                       help="group by exact test/reference pixels within each browser and rounded geometry across browsers")
    args = parser.parse_args()
    settings, rows = load(args.run)
    wpt = json.loads(args.wpt.read_text()) if args.wpt else None
    if wpt is not None and rows.keys() != wpt.keys():
        parser.error("WPT and geometry runs have different path sets")
    checked = sorted(k for k, r in rows.items() if not r.get("skip"))
    print(f"{len(checked)} compared, {len(rows) - len(checked)} skipped")
    alerts = []
    if args.before:
        config, old = load(args.before)
        if settings != config or old.keys() != rows.keys():
            parser.error("different capture settings or path sets")
        for path, row in rows.items():
            for field in ("skip", "reference"):
                if old[path].get(field) != row.get(field):
                    parser.error(f"{path} changed {field}")
        for path in checked:
            changes = list(losses(old[path], rows[path]))
            if changes:
                alerts.append(path)
                print(path, ", ".join(changes))
        print(f"{len(alerts)} paths need review")
    groups = defaultdict(list)
    for path in checked:
        if wpt is None or wpt[path]["actual"] != "PASS":
            row = rows[path]
            key = agreement(row) if args.agreement else group(row)
            if args.offsets and (row["test"]["firstRoundedBox"] or row["ref"]["firstRoundedBox"]):
                key = f'{offset(row["test"])}__ref-{offset(row["ref"])}'
            groups[key].append(path)
    for key, paths in sorted(groups.items(), key=lambda item: (-len(item[1]), item[0])):
        print(f"{len(paths):4} {key:22} {paths[0]}")
    if args.out:
        args.out.mkdir(parents=True, exist_ok=False)
        if args.agreement:
            write_agreement(args.out / "agreement.tsv", rows)
        groups["skipped"] = sorted(rows.keys() - set(checked))
        if args.before:
            groups["review"] = alerts
        for key, paths in groups.items():
            (args.out / f"{key}.json").write_text(json.dumps(paths, indent=2) + "\n")
    if alerts:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
