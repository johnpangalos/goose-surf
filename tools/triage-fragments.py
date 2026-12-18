"""Group compare-reftests.mjs results. Geometry checks require --fragments."""

import argparse
import csv
import json
from collections import Counter, defaultdict
from fnmatch import fnmatchcase
from math import floor
from pathlib import Path


def load(path, *, pixels_only=False):
    data = json.loads(path.read_text())
    rows = data.pop("results")
    if data.get("layout") or not rows:
        raise ValueError(f"{path} needs a nonempty run with reference pages")
    if not pixels_only and not data.get("fragments"):
        raise ValueError(f"{path} needs --fragments for geometry checks")
    return data, rows


def edges(rect):
    # Round edges just as Math.round does in the capture script.
    x, y, w, h = rect
    return [floor(v + 0.5) for v in (x, y, x + w, y + h)]


def differences(page, exact):
    if exact:
        return page["firstBox"], page["firstFragment"]
    return page["firstRoundedBox"], page["firstRoundedFragment"]


def exact_offset(a, b):
    return "_".join(f"{key}{x-y:+}" for key, x, y in zip("xywh", a, b) if x != y)


def offset(page, exact=False):
    """Signed Goose minus Chromium changes at the first differing box."""
    box, fragment = differences(page, exact)
    if not box:
        if exact and fragment and fragment["goose"] and fragment["chromium"]:
            return "fragment-" + exact_offset(fragment["goose"], fragment["chromium"])
        return "fragments" if fragment else "boxes-match"
    a, b = box["goose"], box["chromium"]
    if not a or not b or (a["tag"], a["id"]) != (b["tag"], b["id"]):
        return "box-order"
    if exact:
        return exact_offset(a["rect"], b["rect"])
    # Subtract rounded edges, as a fractional translation alone can change
    # the number of pixel columns occupied by an otherwise identical box.
    x, y, right, bottom = edges(a["rect"])
    u, v, end, lower = edges(b["rect"])
    changes = x - u, y - v, (right - x) - (end - u), (bottom - y) - (lower - v)
    return "_".join(f"{name}{value:+d}" for name, value in zip("xywh", changes) if value)


def size_change(page, exact):
    """Find repeated size errors even when the first difference is a shifted ancestor."""
    a, b = page["goose"], page["chromium"]
    if len(a) != len(b):
        return "box-order"
    counts = Counter()
    for left, right in zip(a, b):
        if (left["tag"], left["id"]) != (right["tag"], right["id"]):
            return "box-order"
        # Round the difference itself. Fractional origins can move an edge
        # across a pixel boundary without changing the layout size.
        for axis, x, y in zip("wh", left["rect"][2:], right["rect"][2:]):
            delta = x - y
            if not exact:
                delta = (1 if delta > 0 else -1) * floor(abs(delta) + 0.5)
            if delta:
                counts[axis, delta] += 1
    if not counts:
        return "sizes-match"
    axis, delta = max(counts, key=lambda pair: (counts[pair], abs(pair[1])))
    return f"{axis}{delta:+}"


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


def exact_matches(row):
    # A reftest can pass in both engines when each engine makes the
    # same layout mistake on its test and reference pages. Also flag the
    # converse, when only the reference page differs across engines.
    matches = [engine for engine in ("goose", "chromium")
               if row[engine]["differentPixels"] == 0]
    return "both" if len(matches) == 2 else matches[0] if matches else "neither"


def pixel_group(row):
    """Keep cross-browser differences separate from within-browser mismatches."""
    changed = [side for side in ("test", "ref") if row[side]["differentPixels"]]
    cross = "-".join(changed) + "-differ" if changed else "identical"
    return f"{exact_matches(row)}-exact__{cross}"


def write_pixels(path, rows):
    with path.open("w", newline="") as output:
        table = csv.writer(output, delimiter="\t", lineterminator="\n")
        table.writerow(["path", "reference", "comparison", "test across browsers",
                        "reference across browsers", "Goose vs reference", "Chromium vs reference"])
        for name, row in sorted(rows.items()):
            if row.get("skip"):
                table.writerow([name, "-", row["skip"], "-", "-", "-", "-"])
                continue
            counts = [row[side]["differentPixels"] for side in ("test", "ref", "goose", "chromium")]
            table.writerow([name, row["reference"], pixel_group(row), *counts])


def agreement(row, exact=False):
    """Distinguish a matching reference from matching the other engine."""
    changed = [side for side in ("test", "ref") if any(differences(row[side], exact))]
    pixels = exact_matches(row)
    geometry = "-".join(changed) + "-differ" if changed else "aligned"
    return f"{pixels}-exact__{geometry}"


def write_agreement(path, rows, exact):
    with path.open("w", newline="") as output:
        table = csv.writer(output, delimiter="\t", lineterminator="\n")
        table.writerow(["path", "exact geometry comparison" if exact else "comparison",
                        "Goose differing pixels", "Chromium differing pixels",
                        "test offset", "reference offset"])
        for name, row in sorted(rows.items()):
            if row.get("skip"):
                table.writerow([name, "skipped", "-", "-", "-", "-"])
            else:
                table.writerow([name, agreement(row, exact), row["goose"]["differentPixels"],
                                row["chromium"]["differentPixels"], offset(row["test"], exact),
                                offset(row["ref"], exact)])


def box_errors(page, exact, *, fragments=False):
    """Return differing box indices, or None if indices aren't comparable."""
    goose, chrome = page["goose"], page["chromium"]
    if len(goose) != len(chrome):
        return None
    result = set()
    for i, (left, right) in enumerate(zip(goose, chrome)):
        if (left["tag"], left["id"]) != (right["tag"], right["id"]):
            return None
        if fragments:
            # Compare whole sequences per element. A missing first
            # fragment shouldn't make every later index look wrong.
            a, b = left.get("fragments", []), right.get("fragments", [])
            if not exact:
                a, b = list(map(edges, a)), list(map(edges, b))
        else:
            a, b = left["rect"], right["rect"]
            if not exact:
                a, b = edges(a), edges(b)
        if a != b:
            result.add(i)
    return result


def changed_matches(before, after, exact, *, fragments=False):
    """Compare element indices only when the Chromium capture stayed stable."""
    if before["chromium"] != after["chromium"]:
        return None
    prev = box_errors(before, exact, fragments=fragments)
    now = box_errors(after, exact, fragments=fragments)
    if prev is None or now is None:
        return None
    return prev - now, now - prev


def same_capture(before, after):
    # Older captures lack pixel bounds. Compare bounds when both
    # recorded them, without listing every old page as changed.
    if ("bounds" in before) != ("bounds" in after):
        return before | {"bounds": None} == after | {"bounds": None}
    return before == after


def write_changes(path, checked, old, rows, exact):
    """Show partial improvements and regressions inside still-failing pages."""
    with path.open("w", newline="") as output:
        table = csv.writer(output, delimiter="\t", lineterminator="\n")
        table.writerow(["path", "page", "geometry", "box errors before", "box errors after",
                        "boxes fixed", "boxes lost", "differing pixels before",
                        "differing pixels after", "pixel delta", "first offset before", "first offset after",
                        "fragment lists fixed", "fragment lists lost"])
        for name in checked:
            for side in ("test", "ref"):
                before, after = old[name][side], rows[name][side]
                if same_capture(before, after):
                    continue
                prev, now = box_errors(before, exact), box_errors(after, exact)
                bounds = changed_matches(before, after, exact)
                lists = changed_matches(before, after, exact, fragments=True)
                fixed, lost = map(len, bounds) if bounds else ("-", "-")
                a, b = before["differentPixels"], after["differentPixels"]
                table.writerow([name, side, "exact" if exact else "rounded",
                                len(prev) if prev is not None else "box-order",
                                len(now) if now is not None else "box-order",
                                fixed, lost, a, b, b - a, offset(before, exact), offset(after, exact),
                                *(map(len, lists) if lists else ("-", "-"))])


def losses(old, new, exact):
    for side in ("test", "ref"):
        if same_capture(old[side], new[side]):
            continue
        # A page may still differ overall while an individual item
        # regresses, even with identical bounding boxes and pixels.
        for fragments, name in [(False, "bounds"), (True, "fragments")]:
            changes = changed_matches(old[side], new[side], exact, fragments=fragments)
            if changes and changes[1]:
                yield f"{side} lost {name} at indices {sorted(changes[1])}"
        for key in ("firstRoundedBox", "firstRoundedFragment"):
            if not old[side][key] and new[side][key]:
                yield f"{side} lost {key.removeprefix('firstRounded').lower()} match"
        if exact:
            for key in ("firstBox", "firstFragment"):
                if not old[side][key] and new[side][key]:
                    yield f"{side} lost exact {key.removeprefix('first').lower()} match"
    for side in ("test", "ref", "goose", "chromium"):
        change = new[side]["differentPixels"] - old[side]["differentPixels"]
        if change > 0:
            yield f"{side} +{change} pixels"


def write_review(path, alerts, old, rows, wpt):
    """Keep the four pixel comparisons beside each geometry or pixel loss.

    Moving closer to a WPT reference can mean moving away from Chromium.
    Preserve both captures, since the Chromium output can also change.
    """
    comparisons = {"goose": "Goose vs reference", "chromium": "Chromium vs reference",
                   "test": "test across browsers", "ref": "reference across browsers"}
    with path.open("w", newline="") as output:
        table = csv.writer(output, delimiter="\t", lineterminator="\n")
        table.writerow(["path", "reference", "WPT after",
                        *(f"{label} {when}" for label in comparisons.values() for when in ("before", "after")),
                        "review"])
        for name, changes in sorted(alerts.items()):
            actual = wpt[name]["actual"] if wpt is not None else "-"
            table.writerow([name, rows[name]["reference"], actual,
                            *(run[name][side]["differentPixels"] for side in comparisons for run in (old, rows)),
                            ", ".join(changes)])


def inspect_fragments(name, row, exact):
    """Report each differing element, including changes inside identical bounds."""
    print(name)
    if row.get("skip"):
        print("  skipped", row["skip"])
        return
    for side in ("test", "ref"):
        page = row[side]
        print(f"  {side} ({page['differentPixels']} differing pixels)")
        if box_errors(page, exact) is None:
            print("    Element order or count differs, cannot pair by index")
            continue
        for index, (a, b) in enumerate(zip(page["goose"], page["chromium"])):
            label = a["tag"] + ("#" + a["id"] if a["id"] else "")
            for field in ("rect", "fragments"):
                # Text ranges are already emitted one rectangle at a time.
                left, right = a.get(field, []), b.get(field, [])
                if not exact:
                    if field == "rect":
                        left, right = edges(left), edges(right)
                    else:
                        left, right = list(map(edges, left)), list(map(edges, right))
                if left != right:
                    print(f"    [{index}] {label} {field} {a.get(field, [])} -> {b.get(field, [])}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("--before", type=Path, help="check the entire run for losses before filtering")
    parser.add_argument("--wpt", type=Path, help="group only non-passes from the same WPT selection")
    parser.add_argument("--out", type=Path,
                        help="write JSON groups, agreement.tsv with --agreement, changes.tsv and review.tsv with --before")
    parser.add_argument("--exact", action="store_true",
                        help="include subpixel differences in grouping and check exact matches in --before")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--offsets", action="store_true",
                       help="group by first rounded box changes on test and reference pages, in pixels")
    modes.add_argument("--sizes", action="store_true",
                       help="group by most frequent width or height difference, breaking ties by magnitude")
    modes.add_argument("--agreement", action="store_true",
                       help="group by exact test/reference pixels within each browser and rounded geometry across browsers")
    modes.add_argument("--pixels", action="store_true",
                       help="compare RGB across browsers and against each reference, writing pixels.tsv with --out")
    parser.add_argument("--inspect", metavar="GLOB",
                        help="also show differing test and reference rectangles for matching WPT paths")
    args = parser.parse_args()
    if args.exact and not (args.agreement or args.offsets or args.sizes or args.inspect):
        parser.error("--exact needs --agreement, --offsets, --sizes or --inspect")
    # Loss checks still compare geometry, regardless of how we group results.
    settings, rows = load(args.run, pixels_only=args.pixels and not args.before and not args.inspect)
    wpt = json.loads(args.wpt.read_text()) if args.wpt else None
    if wpt is not None and rows.keys() != wpt.keys():
        parser.error("WPT and geometry runs have different path sets")
    checked = sorted(k for k, r in rows.items() if not r.get("skip"))
    print(f"{len(checked)} compared, {len(rows) - len(checked)} skipped")
    alerts = {}
    if args.before:
        config, old = load(args.before)
        if settings != config or old.keys() != rows.keys():
            parser.error("different capture settings or path sets")
        for path, row in rows.items():
            for field in ("skip", "reference"):
                if old[path].get(field) != row.get(field):
                    parser.error(f"{path} changed {field}")
        for path in checked:
            changes = list(losses(old[path], rows[path], args.exact))
            if changes:
                alerts[path] = changes
                print(path, ", ".join(changes))
        print(f"{len(alerts)} paths need review")
    if args.inspect:
        selected = sorted(path for path in rows if fnmatchcase(path, args.inspect))
        if not selected:
            parser.error("no captured paths match --inspect")
        print("Goose -> Chromium in CSS pixels [x, y, width, height]")
        for path in selected:
            inspect_fragments(path, rows[path], args.exact)
    groups = defaultdict(list)
    for path in checked:
        if wpt is None or wpt[path]["actual"] != "PASS":
            row = rows[path]
            if args.pixels:
                groups[pixel_group(row)].append(path)
                continue
            key = agreement(row, args.exact) if args.agreement else group(row)
            if args.sizes:
                key = f'{size_change(row["test"], args.exact)}__ref-{size_change(row["ref"], args.exact)}'
            if args.offsets and any(row[side]["firstRoundedBox"] or
                                    (args.exact and any(differences(row[side], True))) for side in ("test", "ref")):
                key = f'{offset(row["test"], args.exact)}__ref-{offset(row["ref"], args.exact)}'
            groups[key].append(path)
    for key, paths in sorted(groups.items(), key=lambda item: (-len(item[1]), item[0])):
        print(f"{len(paths):4} {key:22} {paths[0]}")
    if args.out:
        args.out.mkdir(parents=True, exist_ok=False)
        if args.pixels:
            write_pixels(args.out / "pixels.tsv", rows)
        if args.agreement:
            write_agreement(args.out / "agreement.tsv", rows, args.exact)
        groups["skipped"] = sorted(rows.keys() - set(checked))
        if args.before:
            groups["review"] = list(alerts)
            write_review(args.out / "review.tsv", alerts, old, rows, wpt)
            write_changes(args.out / "changes.tsv", checked, old, rows, args.exact)
        for key, paths in groups.items():
            (args.out / f"{key}.json").write_text(json.dumps(paths, indent=2) + "\n")
    if alerts:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
