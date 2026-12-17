"""Compare complete WPT runs and produce path lists for focused reftest probes."""

import argparse
import json
from collections import Counter
from pathlib import Path


def load(path):
    with path.open() as f:
        rows = json.load(f)
    if not isinstance(rows, dict) or not rows:
        raise ValueError(f"{path} needs a nonempty WPT results object")
    for name, result in rows.items():
        if not name.startswith("/") or not isinstance(result, dict) or not result.get("actual"):
            raise ValueError(f"{path} has an invalid WPT result for {name}")
    return {name: result["actual"] for name, result in rows.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--reference", type=Path, help="Chromium run on the same files")
    parser.add_argument("--out", type=Path, help="write JSON lists accepted by TESTS and compare-reftests.mjs")
    args = parser.parse_args()
    try:
        old = load(args.before)
        new = load(args.after)
        reference = load(args.reference) if args.reference else None
    except (OSError, ValueError) as error:
        parser.error(str(error))
    for path, run in [(args.after, new), (args.reference, reference)]:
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
    if args.out:
        args.out.mkdir(parents=True, exist_ok=True)
    for label, paths in groups.items():
        print(f"{label:16} {len(paths):5}")
        if args.out:
            (args.out / f"{label}.json").write_text(json.dumps(sorted(paths), indent=2) + "\n")
    for p in sorted(groups["lost"]):
        print(f"LOST {new[p]} {p}")
    for (before, after), count in sorted(Counter(
        (old[p], new[p]) for p in groups["remaining"] - previous if old[p] != new[p]
    ).items()):
        print(f"{count} other changes from {before} to {after}")
    print("Remaining by directory")
    print("   all   gained   lost   left   directory")
    counts = [Counter(p.rsplit("/", 1)[0] for p in paths)
              for paths in (names, groups["gained"], groups["lost"], groups["remaining"])]
    for directory in sorted(counts[-1], key=lambda k: (-counts[-1][k], k)):
        print(" ".join(f"{c[directory]:6}" for c in counts), directory)
    return int(bool(groups["lost"]))


if __name__ == "__main__":
    raise SystemExit(main())
