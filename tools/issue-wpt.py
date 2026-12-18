#!/usr/bin/env python3
"""Turn the alpha 1 GitHub issue lists into pinned WPT runs and a case ledger.

Save gh issue list --state open --limit 200 --json number,body as issues.json.
Run issue-wpt.py issues.json --tests cases.json, then set TESTS to cases.json
for each test/wpt-suite.mjs invocation. Pass all three result files back with
--native, --node and --chromium. Use the same issue snapshot for both steps.
The resulting TSV can replace issues.json for future runs. Use --issue 44
to extract just that list, even after the issue is closed.
"""
import argparse
import csv
import json
from pathlib import Path
import re
import sys


def select(issues, requested):
    table = Path(__file__).resolve().parents[1] / 'docs/releases/v0.1.0-alpha.1/wpt-remaining.tsv'
    with table.open() as f:
        baseline = {r['path']: (r['first'], r['kitesurfExpected']) for r in csv.DictReader(f, delimiter='\t')}
    groups = {}
    for issue in issues:
        number = issue['number']
        if requested and number not in requested:
            continue
        body = issue['body'].replace('\r\n', '\n')
        header = re.search(r'<summary>All (\d+) WPT cases?</summary>', body)
        if not header:
            continue
        block = re.match(r'\s*```text\n[^\n]*\n(.*?)\n```', body[header.end():], re.S)
        if not block:
            raise ValueError(f'Cannot parse WPT table in #{number}')
        paths = []
        for line in block[1].splitlines():
            first, expected, path = line.split()
            if baseline.get(path) != (first, expected):
                raise ValueError(f'#{number} disagrees with alpha 1 on {path}')
            paths.append(path)
        if len(set(paths)) != len(paths) or len(paths) != int(header[1]):
            raise ValueError(f'Incomplete or duplicate WPT rows in #{number}')
        groups[number] = paths
    missing = set(requested) - groups.keys()
    if missing or not groups:
        raise ValueError(f'No alpha 1 WPT list found for {sorted(missing) or "this snapshot"}')
    return dict(sorted(groups.items()))


def from_ledger(file, requested):
    groups = {}
    with file.open() as f:
        reader = csv.DictReader(f, delimiter='\t')
        for row in reader:
            number = int(row['issue'].removeprefix('#'))
            if requested and number not in requested:
                continue
            path = row['path']
            group = groups.setdefault(number, [])
            if not path.startswith('/') or path in group:
                raise ValueError(f'Bad or repeated path in #{number} on line {reader.line_num}')
            group.append(path)
    if not groups or set(requested) - groups.keys():
        raise ValueError('Missing issue selection in the ledger')
    return groups


def read_run(file, paths, *, native=False):
    data = json.loads(file.read_text())
    # The native runner deliberately leaves out the self-signed HTTPS
    # batch. Accept only that exact omission and retain a row per case.
    if native and data.keys() == {path for path in paths if '.https.' not in path}:
        for path in paths - data.keys():
            data[path] = {'actual': 'UNRUN'}
    if data.keys() != paths:
        raise ValueError(f'{file} has {len(paths - data.keys())} missing and {len(data.keys() - paths)} extra results')
    return {path: result['actual'] for path, result in data.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('issues', type=Path)
    parser.add_argument('--issue', type=int, action='append', default=[])
    parser.add_argument('--tests', type=Path)
    for name in ('native', 'node', 'chromium'):
        parser.add_argument('--' + name, type=Path)
    args = parser.parse_args()
    files = [args.native, args.node, args.chromium]
    if not all(files) and (any(files) or not args.tests):
        parser.error('Supply --tests or all three browser results')
    if args.issues.suffix == '.tsv':
        groups = from_ledger(args.issues, args.issue)
    else:
        groups = select(json.loads(args.issues.read_text()), args.issue)
    paths = {path for group in groups.values() for path in group}
    print(f'{len(paths)} WPT files across {len(groups)} issues', file=sys.stderr)
    if args.tests:
        args.tests.write_text(json.dumps(sorted(paths), indent=2) + '\n')
    if not all(files):
        return
    native = read_run(args.native, paths, native=True)
    node, chrome = read_run(args.node, paths), read_run(args.chromium, paths)
    out = csv.writer(sys.stdout, delimiter='\t', lineterminator='\n')
    out.writerow(['issue', 'path', 'native', 'Node', 'Chromium'])
    print('issue  both/total  native unrun  host differences  Chromium  Chromium passes missing on a tested host', file=sys.stderr)
    for number, group in groups.items():
        both = ref = disagree = missed = unrun = 0
        for path in group:
            n, j, c = native[path], node[path], chrome[path]
            out.writerow([f'#{number}', path, n, j, c])
            both += n == j == 'PASS'
            ref += c == 'PASS'
            unrun += n == 'UNRUN'
            disagree += n != 'UNRUN' and n != j
            missed += c == 'PASS' and (n not in ('PASS', 'UNRUN') or j != 'PASS')
        print(f'#{number:<4}  {both:3}/{len(group):<3}      {unrun:3}          {disagree:3}               {ref:3}       {missed:3}', file=sys.stderr)


if __name__ == '__main__':
    main()
