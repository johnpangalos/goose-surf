#!/usr/bin/env python3
"""Select DOM acceptance cases and compare named failures in pinned WPT reports.

python3 tools/dom-wpt.py --tests out/dom/tests.json
# Run test/wpt-suite.mjs as in browser-regressions.yml for all three hosts,
# using TESTS and RESULTS under out/dom, with VERIFY_MANIFEST=1 and ONCE=1.
python3 tools/dom-wpt.py --results out/dom
"""
import argparse
import csv
import json
from collections import Counter
from pathlib import Path

LEDGER = Path(__file__).resolve().parents[1] / 'docs/issue-wpt-6b154a0.tsv'
COUNTS = {22: 10, 63: 38, 64: 53, 65: 49, 66: 18, 67: 37, 68: 11, 69: 22, 70: 19, 78: 30}
# Historical URLs which cannot produce automatic assertions on their own.
SKIP = {
    '/selection/dir-manual.html': 'manual',
    '/html/dom/elements/global-attributes/title-manual.html': 'manual',
    '/html/semantics/forms/attributes-common-to-form-controls/dirname-rtl-manual.html': 'manual',
    '/html/semantics/forms/the-label-element/iframe-label-attributes.html': 'iframe helper',
    '/dom/idlharness.any.html': 'worker only',
}
SELECTION = '/html/semantics/forms/textfieldselection/selection-not-application.html'


def cases():
    groups = {}
    counts = Counter()
    with LEDGER.open() as source:
        for row in csv.DictReader(source, delimiter='\t'):
            issue = int(row['issue'][1:])
            if issue not in COUNTS:
                continue
            counts[issue] += 1
            path = row['path']
            if path in SKIP:
                continue
            suffixes = ['?default', '?week,month'] if path == SELECTION else ['']
            for suffix in suffixes:
                if path + suffix in groups:
                    raise ValueError(f'Duplicate WPT case {path + suffix}')
                groups[path + suffix] = issue
    if counts != COUNTS:
        raise ValueError(f'Unexpected issue coverage {counts}')
    return groups


def report(root, groups):
    def load(name):
        rows = json.loads((root / (name + '.json')).read_text())
        expected = {path for path in groups if name != 'native' or '.https.' not in path}
        if rows.keys() != expected:
            raise ValueError(f'{name} coverage differs by {sorted(rows.keys() ^ expected)}')
        return rows

    def misses(row):
        return Counter((test, status) for test, status, _ in row['failed'])

    def total(row):
        return row['pass'] + len(row['failed'])

    native, node, chrome = map(load, ('native', 'node', 'chromium'))
    for path, issue in groups.items():
        reference = chrome[path]
        for host, results in [('node', node), ('native', native)]:
            if path not in results:
                print(issue, host, path, 'UNRUN HTTPS')
                continue
            row = results[path]
            print(issue, host, path, row['actual'], f"{row['pass']}/{total(row)}",
                  'Chromium', reference['actual'], f"{reference['pass']}/{total(reference)}")
            # Equal counts cannot prove equal assertion sets. Compare failed
            # names only, preserving duplicate counts and different statuses.
            if total(row) and total(row) == total(reference) and all(
                    r['actual'] in ('PASS', 'FAIL') for r in (row, reference)):
                left, right = misses(row), misses(reference)
                only = left - right
                print('  shared', (left & right).total(), 'only Goose', only.total(),
                      'only Chromium', (right - left).total())
                for name, status in list(only)[:5]:
                    print('  ', json.dumps([status, name[:260]]))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--tests', type=Path)
    action.add_argument('--results', type=Path)
    args = parser.parse_args()
    selected = cases()
    if args.tests:
        args.tests.parent.mkdir(parents=True, exist_ok=True)
        args.tests.write_text(json.dumps(list(selected), indent=2) + '\n')
        print(len(selected), 'automatic cases')
        for path, reason in SKIP.items():
            print('excluded', reason, path)
    else:
        report(args.results, selected)
