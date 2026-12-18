"""Compare complete WPT runs and produce path lists for focused reftest probes."""

import argparse
import csv
import json
import re
from collections import Counter
from pathlib import Path


def load(path):
    # Historical per-file results are committed as TSVs. Require a named
    # column so that adding a new run never changes a previous comparison.
    table, sep, column = str(path).partition("::")
    if sep:
        with Path(table).open(newline="") as f:
            reader = csv.DictReader(f, delimiter="\t")
            fields = reader.fieldnames or []
            if fields.count("path") != 1 or fields.count(column) != 1 or column == "path":
                raise ValueError(f"{table} needs unique path and {column!r} columns")
            results = {}
            for row in reader:
                name, status = row["path"], row[column]
                if not name or not name.startswith("/") or name in results:
                    raise ValueError(f"{table} has an invalid or repeated path on line {reader.line_num}")
                if status not in {"PASS", "FAIL", "TIMEOUT", "ERROR", "CRASH", "SKIP", "NOTRUN"}:
                    raise ValueError(f"{path} has an invalid WPT result for {name}: {status!r}")
                results[name] = status
        if not results:
            raise ValueError(f"{table} has no WPT results")
        return results
    with path.open() as f:
        rows = json.load(f)
    if not isinstance(rows, dict) or not rows:
        raise ValueError(f"{path} needs a nonempty WPT results object")
    for name, result in rows.items():
        if not name.startswith("/") or not isinstance(result, dict) or not result.get("actual"):
            raise ValueError(f"{path} has an invalid WPT result for {name}")
    return {name: result["actual"] for name, result in rows.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__, epilog=(
        'Each run can be a JSON file or a table with a named result column, '
        'e.g. "docs/flex-baselines.tsv::Chromium 159".'))
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--reference", type=Path, help="Chromium run on the same files")
    parser.add_argument("--peer", type=Path, help="require the other host to match every after status")
    parser.add_argument("--out", type=Path, help="write status.tsv and JSON lists for TESTS and compare-reftests.mjs")
    parser.add_argument("--by-stem", action="store_true",
                        help="group numbered tests in each directory, e.g. flex-aspect-ratio-001.html")
    args = parser.parse_args()
    try:
        old = load(args.before)
        new = load(args.after)
        reference = load(args.reference) if args.reference else None
        peer = load(args.peer) if args.peer else None
    except (OSError, ValueError) as error:
        parser.error(str(error))
    for path, run in [(args.after, new), (args.reference, reference), (args.peer, peer)]:
        if run is None or old.keys() == run.keys():
            continue
        missing, extra = old.keys() - run.keys(), run.keys() - old.keys()
        parser.error(f"{path} has {len(missing)} missing and {len(extra)} extra files. "
                     f"First difference at {min(missing | extra)}")

    names = sorted(old)
    passed = {p for p in names if new[p] == "PASS"}
    previous = {p for p in names if old[p] == "PASS"}
    groups = {"gained": passed - previous, "lost": previous - passed,
              "remaining": new.keys() - passed}
    print(f"{len(previous)} -> {len(passed)} of {len(names)} passed")
    if reference is not None:
        chrome = {p for p in names if reference[p] == "PASS"}
        groups.update(reference_only=chrome - passed, browser_only=passed - chrome,
                      both_missed=groups["remaining"] - chrome)
        print(f"{len(chrome)} reference passes, {len(chrome & passed)} shared passes")
    if peer is not None:
        groups["host_differences"] = {p for p in names if peer[p] != new[p]}
        print(f"{sum(peer[p] == 'PASS' for p in names)} peer passes")
    if args.out:
        args.out.mkdir(parents=True, exist_ok=True)
        runs = {"before": old, "after": new}
        if peer is not None:
            runs["peer"] = peer
        if reference is not None:
            runs["reference"] = reference
        with (args.out / "status.tsv").open("w", newline="") as f:
            writer = csv.writer(f, delimiter="\t", lineterminator="\n")
            writer.writerow(["path", *runs])
            for name in names:
                writer.writerow([name, *(run[name] for run in runs.values())])
    for label, paths in groups.items():
        print(f"{label:16} {len(paths):5}")
        if args.out:
            (args.out / f"{label}.json").write_text(json.dumps(sorted(paths), indent=2) + "\n")
    for p in sorted(groups["lost"]):
        print(f"LOST {new[p]} {p}")
    for p in sorted(groups.get("host_differences", ())):
        print(f"HOST after={new[p]} peer={peer[p]} {p}")
    for (before, after), count in sorted(Counter(
        (old[p], new[p]) for p in groups["remaining"] - previous if old[p] != new[p]
    ).items()):
        print(f"{count} other changes from {before} to {after}")
    def group(path):
        directory, filename = path.rsplit("/", 1)
        if args.by_stem:
            # Keep unrelated names and the original test paths intact.
            stem = re.sub(r"[-_]\d+(?:\.\w+)*$", "", filename)
            return directory + "/" + stem
        return directory

    label = "filename stem" if args.by_stem else "directory"
    print("Remaining by", label)
    print("   all   gained   lost   left  ", label)
    counts = [Counter(group(p) for p in paths)
              for paths in (names, groups["gained"], groups["lost"], groups["remaining"])]
    for directory in sorted(counts[-1], key=lambda k: (-counts[-1][k], k)):
        print(" ".join(f"{c[directory]:6}" for c in counts), directory)
    return int(bool(groups["lost"] or groups.get("host_differences")))


if __name__ == "__main__":
    raise SystemExit(main())
