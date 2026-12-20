"""Check the archived Grid alignment and track selections in three WPT runs."""
import csv
import json
import sys
from collections import Counter
from pathlib import Path

root = Path(sys.argv[1])
with Path('docs/grid-alignment.tsv').open() as source:
    cases = {r['path']: r for r in csv.DictReader(source, delimiter='\t')
             if r['alpha 1 issue'] in ('#36', '#37')}
with Path('docs/issue-wpt-6b154a0.tsv').open() as source:
    issue = {r['path'] for r in csv.DictReader(source, delimiter='\t') if r['issue'] == '#37'}
assert len(issue) == 53 and len(cases) == 89
assert issue == {p for p, r in cases.items() if r['alpha 1 issue'] == '#37'}
baseline = '/css/css-grid/alignment/grid-baseline-001.html'
resolution = '/css/css-grid/parsing/grid-content-sized-columns-resolution.html'
assert {baseline, resolution} <= issue

def group(path):
    if path not in issue:
        return 'track controls'
    if '/css-gaps/' in path:
        return 'gap decorations'
    if '/grid-lanes/' in path:
        return 'lanes'
    if '.tentative.' in path:
        return 'intrinsic auto-repeat'
    if '/animation/' in path:
        return 'interpolation'
    if '/abspos/' in path or '/alignment/' in path:
        return 'position and alignment'
    return 'track declarations'

expected = {'chromium':'Chromium 159', 'node':'01e46ec Node', 'native':'01e46ec native'}
groups = sorted({group(p) for p in cases})
reference = json.loads((root / 'chromium.json').read_text())
for host, column in expected.items():
    rows = json.loads((root / (host + '.json')).read_text())
    for path, old in cases.items():
        row = rows[path]
        result = row['actual']
        reason = row['reason'] or ''
        assert result in ('PASS', 'FAIL'), (host, path, result)
        assert reason.startswith('reftest') or row['pass'] + len(row['failed']) > 0, (host, path, row)
        if old[column] == 'PASS' or reference[path]['actual'] == 'PASS':
            assert result == 'PASS', (host, path, row)
        if path == baseline:
            assert reason.startswith('reftest [match] byte-equal'), (host, row)
        if path == resolution:
            assert row['pass'] >= 37 and row['pass'] + len(row['failed']) == 42, (host, row)
            missed = {name for name, status, _ in row['failed'] if status == 'FAIL'}
            assert len(missed) == len(row['failed'])
            assert missed <= {entry[0] for entry in reference[path]['failed']}, (host, missed)
        if path == baseline or result == 'FAIL':
            print('#37', host, path, result, row['pass'], reason[:130], str(row['failed'][:1])[:130])
    for name in groups:
        part = [rows[p] for p in cases if group(p) == name]
        print('#37', host, name, dict(Counter(row['actual'] for row in part)),
              sum(row['pass'] for row in part), 'passing assertions')
    print('#37', host, 'complete', dict(Counter(rows[p]['actual'] for p in issue)))
