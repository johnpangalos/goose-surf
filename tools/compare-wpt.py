"""Compare complete WPT runs and produce path lists for focused reftest probes."""

import argparse
import csv
import json
import re
from collections import Counter
from pathlib import Path
from typing import NamedTuple, Optional


class Subtests(NamedTuple):
    actual: str
    passed: Optional[int]
    failures: Counter


def load(path, subtests=None):
    # Historical per-file results are committed as TSVs. Require a named
    # column so that adding a new run never changes a previous comparison.
    table, sep, column = str(path).partition("::")
    if sep:
        if subtests is not None:
            raise ValueError(f"{path} lacks subtest data. Use the runner JSON for --subtests")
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
        if subtests is not None:
            failed = result.get("failed")
            if not isinstance(failed, list) or any(
                not isinstance(item, list) or len(item) != 3 or
                not isinstance(item[0], str) or not isinstance(item[1], str)
                for item in failed
            ):
                raise ValueError(f"{path} lacks a valid failed subtest list for {name}")
            passed = result.get("pass")
            if passed is not None and (type(passed) is not int or passed < 0):
                raise ValueError(f"{path} has an invalid passing subtest count for {name}")
            failures = Counter((test, status) for test, status, _ in failed)
            subtests[name] = Subtests(result["actual"], passed, failures)
    return {name: result["actual"] for name, result in rows.items()}


def compare_subtests(out, shared, after, reference):
    # The runner names only non-passing subtests. A name missing from
    # one list might never have run there. Keep file outcomes unchanged.
    different = []
    with (out / "subtests.tsv").open("w", newline="") as f:
        writer = csv.writer(f, delimiter="\t", lineterminator="\n")
        writer.writerow(["path", "subtest", "status", "afterCount", "referenceCount"])
        for path in sorted(shared):
            a, b = after[path].failures, reference[path].failures
            if a != b:
                different.append(path)
            for name, status in sorted(a.keys() | b.keys()):
                writer.writerow([path, name, status, a[name, status], b[name, status]])
    (out / "different_subtests.json").write_text(json.dumps(different, indent=2) + "\n")
    print(f"{len(different)} of {len(shared)} shared misses have different non-passing subtests")


def write_progress(out, after, reference):
    # Identical non-passing lists can hide progress before a timeout.
    # Include both runs even when only one errored or timed out. A zero
    # count describes the report and says nothing about the cause.
    with (out / "progress.tsv").open("w", newline="") as f:
        writer = csv.writer(f, delimiter="\t", lineterminator="\n")
        writer.writerow(["path", "run", "actual", "pass", "fail", "timeout", "notrun", "other"])
        for path in sorted(after):
            runs = (("after", after[path]), ("reference", reference[path]))
            if not any(row.actual in {"TIMEOUT", "ERROR"} for _, row in runs):
                continue
            for role, row in runs:
                counts = Counter()
                for (_, status), count in row.failures.items():
                    counts[status] += count
                passed = row.passed if row.passed is not None else "unknown"
                known = [counts[s] for s in ("FAIL", "TIMEOUT", "NOTRUN")]
                writer.writerow([path, role, row.actual, passed, *known, sum(counts.values()) - sum(known)])


def main():
    parser = argparse.ArgumentParser(description=__doc__, epilog=(
        'Each run can be a JSON file or a table with a named result column, '
        'e.g. "docs/flex-baselines.tsv::Chromium 159".'))
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--reference", type=Path, help="Chromium run on the same files")
    parser.add_argument("--peer", type=Path, help="require the other host to match every after status")
    parser.add_argument("--out", type=Path, help="write status.tsv and JSON lists for TESTS and compare-reftests.mjs")
    parser.add_argument("--subtests", action="store_true",
                        help="compare non-passing subtest names and statuses in files missed by both "
                             "after and reference runs, plus progress.tsv for timeouts and errors "
                             "(requires runner JSON and --out)")
    parser.add_argument("--by-stem", action="store_true",
                        help="group numbered tests in each directory, e.g. flex-aspect-ratio-001.html")
    args = parser.parse_args()
    if args.subtests and not (args.out and args.reference):
        parser.error("--subtests requires --reference and --out")
    after_subtests = {} if args.subtests else None
    reference_subtests = {} if args.subtests else None
    try:
        old = load(args.before)
        new = load(args.after, after_subtests)
        reference = load(args.reference, reference_subtests) if args.reference else None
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
        if args.subtests:
            compare_subtests(args.out, groups["both_missed"], after_subtests, reference_subtests)
            write_progress(args.out, after_subtests, reference_subtests)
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
