#!/usr/bin/env python3
"""Replay the exact pinned Chromium WPT oracle without caching unstable cases."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

STABLE = {"PASS", "FAIL"}


def read(path):
    return json.loads(path.read_text())


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, sort_keys=True) + "\n")


def validate(rows, cases):
    if not isinstance(rows, dict) or set(rows) != set(cases):
        raise ValueError("Chromium report does not cover the selected cases")
    for row in rows.values():
        if (not isinstance(row, dict) or not isinstance(row.get("actual"), str)
                or type(row.get("pass")) is not int or row["pass"] < 0
                or not isinstance(row.get("failed"), list)):
            raise ValueError("Malformed Chromium case result")
        for record in row["failed"]:
            if (not isinstance(record, list) or len(record) != 3
                    or not isinstance(record[0], str) or not isinstance(record[1], str)):
                raise ValueError("Malformed Chromium assertion")


def stable(row):
    return row["actual"] in STABLE and all(record[1] == "FAIL" for record in row["failed"])


def reference(cases, env):
    if not cases:
        return {}
    with tempfile.TemporaryDirectory(prefix="surf-oracle-") as path:
        root = Path(path)
        case_file, results, summary = [root / n for n in ("cases.json", "results.json", "summary.json")]
        write(case_file, cases)
        proc = subprocess.run(
            ["node", "test/wpt-suite.mjs", "--list", "--chromium"],
            env={**env, "TESTS": str(case_file), "RESULTS": str(results), "SUMMARY": str(summary),
                 "KS_HOST": "", "WPT_HOST": "web-platform.test", "WPT_LOOPBACK_SITES": "0"},
            check=False,
        )
        if proc.returncode not in (0, 1):
            raise RuntimeError(f"Chromium WPT exited {proc.returncode}")
        rows = read(results)
        stats = read(summary)
        validate(rows, cases)
        if (not stats["coverage"]["ok"] or stats["retries"] != 0
                or stats["total"] != len(cases) or stats["build"]["chromium"] != env["ORACLE_VERSION"]):
            raise ValueError("Chromium report has wrong browser, retries, or incomplete coverage")
        return rows


def replay(cases, snapshot, identity, permit_restore, fetch):
    fallback = None
    if permit_restore and identity and snapshot.is_file():
        try:
            seed = read(snapshot)
            if seed["identity"] != identity or seed["cases"] != cases:
                raise ValueError("different key or selection")
            if not isinstance(seed["run"], str) or not seed["run"].isdigit():
                raise ValueError("missing seed run")
            rows = seed["rows"]
            validate(rows, cases)
        except (ValueError, KeyError, TypeError, OSError) as exc:
            fallback = f"invalid cache ignored: {exc}"
        else:
            live = [case for case in cases if not stable(rows[case])]
            fresh = fetch(live)
            validate(fresh, live)
            return {**rows, **fresh}, seed["run"], live, None
    fresh = fetch(cases)
    validate(fresh, cases)
    return fresh, None, cases, fallback


def self_test():
    sample = lambda value, assertions=None: {"actual": value, "pass": 1, "failed": assertions or []}
    with tempfile.TemporaryDirectory() as path:
        snapshot = Path(path) / "oracle.json"
        cases = ["pass", "fail", "timeout", "assertion-timeout"]
        rows = dict(zip(cases, [sample("PASS"), sample("FAIL", [["x", "FAIL", None]]),
                                sample("TIMEOUT"), sample("FAIL", [["x", "TIMEOUT", None]])]))
        write(snapshot, {"identity": "key", "run": "123", "cases": cases, "rows": rows})
        def fetch(selected):
            return {case: sample("PASS") for case in selected}
        result, seed, live, _ = replay(cases, snapshot, "key", True, fetch)
        assert seed == "123" and live == cases[2:] and result["fail"]["actual"] == "FAIL"
        assert result["timeout"]["actual"] == "PASS"
        for identity, restore in [("changed", True), ("key", False), ("", True)]:
            _, seed, live, _ = replay(cases, snapshot, identity, restore, fetch)
            assert seed is None and live == cases
        snapshot.write_text("{bad")
        _, seed, live, why = replay(cases, snapshot, "key", True, fetch)
        assert seed is None and live == cases and why
    print("Chromium oracle cache self-tests passed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--root", type=Path)
    parser.add_argument("--snapshot", type=Path)
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    root, snapshot = args.root, args.snapshot
    cases = read(root / "chromium-tests.json")
    if len(cases) != len(set(cases)):
        raise ValueError("Duplicate Chromium cases")
    env = os.environ.copy()
    identity = env.get("ORACLE_KEY", "")
    rows, seed, live, why = replay(cases, snapshot, identity, env.get("ORACLE_HIT") == "true",
                                  lambda paths: reference(paths, env))
    if why:
        print(why)
    if seed is None and identity and env.get("ORACLE_SEED") == "true":
        write(snapshot, {"identity": identity, "run": env["GITHUB_RUN_ID"], "cases": cases, "rows": rows})
    write(root / "chromium.json", rows)
    write(root / "chromium-summary.json", {"coverage": {"ok": True},
          "seed_run": seed, "live": live, "reused": len(cases) - len(live)})
    print(f"Chromium WPT oracle: {len(cases) - len(live)} reused; {len(live)} live; seed={seed}")


if __name__ == "__main__":
    main()
