"""Run the offline Chromium comparisons in parallel and retain every suite's output."""

import argparse
import os
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from time import monotonic


ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--playwright", type=Path, help="path to the playwright-core package directory")
    parser.add_argument("--chromium", default=os.environ.get("CHROMIUM"))
    args = parser.parse_args()
    if args.workers <= 0:
        parser.error("--workers must be positive")
    package = args.playwright
    if not package and os.environ.get("KITESURF_TEST_DEPS"):
        package = Path(os.environ["KITESURF_TEST_DEPS"]) / "node_modules/playwright-core"
    if not package or not (package / "package.json").is_file():
        parser.error("set KITESURF_TEST_DEPS or pass --playwright pointing at playwright-core")
    if not args.chromium or not Path(args.chromium).is_file():
        parser.error("set CHROMIUM or pass --chromium pointing at the pinned browser")
    suites = sorted(ROOT.glob("test-engine-*.mjs"))
    if not suites or not (ROOT / "out/ks-engine").is_file():
        parser.error("expected layout suites and a built out/ks-engine")
    logs = Path(tempfile.mkdtemp(dir=ROOT / "out", prefix="layout-"))
    print(f"Running {len(suites)} suites with {args.workers} workers. Logs in {logs}", flush=True)
    reference = [package.resolve(), Path(args.chromium).resolve()]

    def run(suite):
        start = monotonic()
        with (logs / (suite.name + ".log")).open("wb") as output:
            result = subprocess.run(["node", suite, *reference], cwd=ROOT, stdout=output,
                                    stderr=subprocess.STDOUT)
        return suite.name, result.returncode, monotonic() - start

    start = monotonic()
    failures = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for future in as_completed([pool.submit(run, suite) for suite in suites]):
            name, code, elapsed = future.result()
            if code:
                failures.append(name)
            print(f"{'FAIL' if code else 'PASS'} {name} ({elapsed:.1f}s)", flush=True)
    print(f"{len(suites) - len(failures)}/{len(suites)} layout suites passed in {monotonic() - start:.1f}s")
    if failures:
        raise SystemExit("Failed suites in " + str(logs) + "\n" + "\n".join(sorted(failures)))


if __name__ == "__main__":
    main()
