"""Offline checks for progress accounting in compare-wpt.py --subtests."""

import csv
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOL = Path(__file__).resolve().parents[1] / "tools" / "compare-wpt.py"


class FrameProgress(unittest.TestCase):
    def test_frame_reports(self):
        # Synthetic runner records. No pages are loaded by this test.
        waiting = ["child ready", "TIMEOUT", None]
        pending = ["parent console", "NOTRUN", None]
        early = {"actual": "TIMEOUT", "pass": 0, "failed": [waiting, pending]}
        silent = {"actual": "ERROR", "pass": 0, "failed": []}
        after = {
            "/frame-load.html": early,
            "/frame-ready.html": silent,
            "/parent-console.html": {"actual": "PASS", "pass": 2, "failed": []},
            "/ordinary.html": {"actual": "PASS", "pass": 1, "failed": []},
        }
        failure = ["first ready", "FAIL", "unexpected title"]
        other = ["still waiting", "PRECONDITION_FAILED", None]
        reference = {
            **after,
            "/frame-load.html": {**early, "pass": 1},
            "/parent-console.html": {"actual": "TIMEOUT", "failed": [failure, failure, other]},
        }
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            for name, report in (("after", after), ("reference", reference)):
                (out / name).write_text(json.dumps(report))
            cmd = [sys.executable, TOOL, "after", "after",
                   "--reference", "reference", "--out", ".", "--subtests"]
            subprocess.run(cmd, cwd=out, check=True, capture_output=True)
            # Both frame-load runs have identical non-passing rows.
            # Only one recorded a passing check before timing out.
            self.assertEqual(json.loads((out / "different_subtests.json").read_text()), [])
            self.assertEqual(json.loads((out / "remaining.json").read_text()),
                             ["/frame-load.html", "/frame-ready.html"])
            with (out / "progress.tsv").open() as f:
                rows = list(csv.reader(f, delimiter="\t"))
            self.assertEqual(rows, [
                ["path", "run", "actual", "pass", "fail", "timeout", "notrun", "other"],
                ["/frame-load.html", "after", "TIMEOUT", "0", "0", "1", "1", "0"],
                ["/frame-load.html", "reference", "TIMEOUT", "1", "0", "1", "1", "0"],
                ["/frame-ready.html", "after", "ERROR", "0", "0", "0", "0", "0"],
                ["/frame-ready.html", "reference", "ERROR", "0", "0", "0", "0", "0"],
                ["/parent-console.html", "after", "PASS", "2", "0", "0", "0", "0"],
                ["/parent-console.html", "reference", "TIMEOUT", "unknown", "2", "0", "0", "1"],
            ])
            for bad in (-1, True, "3"):
                with self.subTest(bad=bad):
                    early["pass"] = bad
                    (out / "after").write_text(json.dumps(after))
                    result = subprocess.run(cmd, cwd=out, capture_output=True, text=True)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn("invalid passing subtest count", result.stderr)

    def test_path_inventory_before_output(self):
        # A mismatched inventory must stop before write_progress looks
        # up the corresponding row or creates any comparison files.
        timeout = {"actual": "TIMEOUT", "pass": 0, "failed": []}
        paths = {"/load.html": timeout, "/ready.html": timeout}
        for run in ("reference", "after", "peer"):
            for change in ("missing", "extra"):
                with self.subTest(run=run, change=change), tempfile.TemporaryDirectory() as tmp:
                    root = Path(tmp)
                    for role in ("before", "after", "reference", "peer"):
                        rows = paths.copy()
                        if role == run:
                            if change == "missing":
                                del rows["/ready.html"]
                            else:
                                rows["/console.html"] = timeout
                        (root / role).write_text(json.dumps(rows))
                    result = subprocess.run(
                        [sys.executable, TOOL, "before", "after", "--reference", "reference",
                         "--peer", "peer", "--out", "report", "--subtests"],
                        cwd=root, capture_output=True, text=True)
                    self.assertEqual(result.returncode, 2, result.stderr)
                    expected = ("1 missing and 0 extra files. First difference at /ready.html"
                                if change == "missing" else
                                "0 missing and 1 extra files. First difference at /console.html")
                    self.assertIn(f"{run} has {expected}", result.stderr)
                    self.assertFalse((root / "report").exists())


if __name__ == "__main__":
    unittest.main()
