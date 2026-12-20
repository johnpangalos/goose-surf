#!/usr/bin/env python3
"""Select runnable WPT cases for the browser API checks, or compare three reports."""
import argparse
import csv
import json
from collections import Counter
from pathlib import Path

DOCS = Path(__file__).resolve().parents[1] / 'docs'


def rows(file):
    with (DOCS / file).open() as source:
        yield from csv.DictReader(source, delimiter='\t')


def selection(group):
    # The 12 window URLs that timed out on #77 have no window variant.
    # Reuse the declared script URLs and separate the service worker host.
    workers = list(rows('worker-script-checks.tsv'))
    cases = {r['path'] for r in workers if r['host'] == group}
    if group == 'loopback':
        return cases
    for row in rows('issue-wpt-6b154a0.tsv'):
        issue, path = row['issue'], row['path']
        if issue in ('#72', '#73', '#74'):
            cases.add(path)
        elif issue == '#77' and row['Node'] != 'TIMEOUT':
            cases.add(path)
        elif issue == '#83' and '/modern-algos/' not in path:
            cases.add(path)
    return cases


def compare(paths, directory):
    reports = {}
    for name in ('node', 'native', 'chromium'):
        data = json.loads((directory / (name + '.json')).read_text())
        expected = paths if name != 'native' else {p for p in paths if '.https.' not in p}
        if set(data) != expected:
            raise ValueError(f'{name} mismatched paths {sorted(set(data) ^ expected)}')
        reports[name] = data
    for path in sorted(paths):
        reference = reports['chromium'][path]
        def failures(r):
            return Counter((name, status) for name, status, _ in r['failed'])
        for host in ('node', 'native'):
            row = reports[host].get(path)
            if not row:
                print(host, path, 'UNRUN (native HTTPS)')
                continue
            misses, other = failures(row), failures(reference)
            print(host, path, row['actual'], row['pass'], 'Chromium', reference['actual'],
                  reference['pass'], 'common', (misses & other).total(),
                  'Goose only', (misses - other).total(), 'Chromium only', (other - misses).total())
            for name, status in list(misses - other)[:3]:
                print(' ', json.dumps([status, name[:160]]))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('group', choices=['named', 'loopback'])
    cli.add_argument('directory', type=Path)
    cli.add_argument('--compare', action='store_true')
    args = cli.parse_args()
    paths = selection(args.group)
    if args.compare:
        compare(paths, args.directory)
    else:
        args.directory.mkdir(exist_ok=True, parents=True)
        (args.directory / 'tests.json').write_text(json.dumps(sorted(paths), indent=2) + '\n')
        print(len(paths), args.group, 'WPT URLs')
