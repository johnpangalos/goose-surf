"""Select the screen layout cases and compare hosted results path by path.

See docs/layout-acceptance.md for the pins and the separate decoration run.
"""
import argparse
import csv
import json
from pathlib import Path

DOCS = Path(__file__).resolve().parents[1] / 'docs'
ISSUES = (37, 40, 43, 44, 45, 46, 47, 48, 50, 52, 55, 62)
REFERENCES = {'/quirks/body-fills-html-quirk-ref2.html', '/quirks/reference/green-100px-square-no-red.html'}


def read(name):
    with (DOCS / (name + '.tsv')).open(newline='') as f:
        return list(csv.DictReader(f, delimiter='\t'))


def groups():
    rows = read('issue-wpt-6b154a0')
    for number in ISSUES:
        issue = f'#{number}'
        yield issue, {r['path'] for r in rows if r['issue'] == issue and r['path'] not in REFERENCES
                      and not any(t in r['path'] for t in ('.https.', '-print.', 'attr-security'))}
    yield 'clips', {r['path'] for r in read('column-clips')}


def passed(root, name, paths):
    summary = json.loads((root / (name + '-summary.json')).read_text())
    results = json.loads((root / (name + '.json')).read_text())
    if not summary['manifest']['ok'] or not summary['coverage']['ok'] or results.keys() != paths:
        raise ValueError(f'{root}/{name}: unexpected or incomplete selection')
    return {p for p, row in results.items() if row['actual'] == 'PASS'}


def anchors(args):
    rows = read('position-area')
    paths = {r['path'] for r in rows}
    issue = {r['path'] for r in read('issue-wpt-6b154a0') if r['issue'] == '#43'}
    expected = {r['path'] for r in rows if r['path'] in issue and r['Kitesurf expected'] == 'PASS'}
    if not issue <= paths or (len(paths), len(issue), len(expected)) != (191, 12, 3):
        raise ValueError('the pinned anchor selections have changed')
    if args.tests:
        args.tests.write_text(json.dumps(sorted(paths), indent=2) + '\n')
    if not args.results:
        return
    runs = {h: passed(args.results, h, paths) for h in ('node', 'native', 'chromium')}
    errors = []
    for host, current in runs.items():
        print(host, 'expected', len(expected & current), 'original', len(issue & current), 'full', len(current))
        if issue - current:
            errors.append((host, 'original misses', sorted(issue - current)))
        if args.before:
            old = passed(args.before, host, paths)
            print(host, 'gained', sorted(current - old), 'lost', sorted(old - current))
            if old - current:
                errors.append((host, 'lost', sorted(old - current)))
    for host in ('node', 'native'):
        print(host, 'Chromium passes missed', sorted(runs['chromium'] - runs[host]))
        print(host, 'shared misses', sorted(paths - runs[host] - runs['chromium']))
    if errors:
        raise SystemExit(str(errors))


def variables(args):
    rows = [r for r in read('issue-wpt-6b154a0') if r['issue'] == '#50']
    paths = {r['path'] for r in rows}
    expected = {r['path'] for r in read('releases/v0.1.0-alpha.1/wpt-remaining')
                if r['path'] in paths and r['kitesurfExpected'] == 'PASS'}
    if (len(paths), len(expected)) != (19, 3):
        raise ValueError('the pinned variable selection has changed')
    if args.tests:
        args.tests.write_text(json.dumps(sorted(paths), indent=2) + '\n')
    if not args.results:
        return
    mixed = '/css/css-variables/variable-presentation-attribute.html'
    for host, column in (('native', 'native'), ('node', 'Node'), ('chromium', 'Chromium')):
        current = passed(args.results, host, paths)
        required = {r['path'] for r in rows if r[column] == 'PASS'}
        report = json.loads((args.results / (host + '-summary.json')).read_text())
        if not report['once'] or report['retries'] or report['lostContext']:
            raise ValueError(f'{host}: expected a single complete run without retries')
        # Failing a default assertion skips all later values in that subtest.
        # Distinguish those failures from a lost mutation or actual SVG test.
        result = json.loads((args.results / (host + '.json')).read_text())[mixed]
        failures = {name for name, _, _ in result['failed']}
        print(host, 'original', len(current), 'Kitesurf expected', len(expected & current),
              'presentation assertions', result['pass'], 'failed', sorted(failures))
        if result['pass'] + len(failures) != 48:
            raise ValueError(f'{host}: incomplete presentation assertions')
        if host != 'chromium':
            required |= expected
            if result['pass'] < 37 or any(not name.startswith("Testing '") or 'Default value.' not in msg
                                          for name, _, msg in result['failed']):
                raise ValueError(f'{host}: unexpected presentation failure')
        if args.before:
            required |= passed(args.before, host, paths)
            before = json.loads((args.before / (host + '.json')).read_text())[mixed]
            new = failures - {name for name, _, _ in before['failed']}
            if new:
                raise ValueError(f'{host}: lost presentation assertions {sorted(new)}')
        if required - current:
            raise ValueError(f'{host}: lost WPT passes {sorted(required - current)}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--variables', action='store_true', help='only the 19 original files in issue #50')
    selection.add_argument('--anchors', action='store_true', help='only the 191 pinned anchor cases, including issue #43')
    parser.add_argument('--tests', type=Path, help='write the screen WPT manifest')
    parser.add_argument('--results', type=Path, help='unpacked hosted screen and decoration results')
    parser.add_argument('--before', type=Path, help='unpacked baseline with the smaller screen selection and decoration')
    args = parser.parse_args()
    if not (args.tests or args.results) or args.before and not args.results:
        parser.error('supply --tests or --results, optionally --before with --results')
    if args.variables:
        return variables(args)
    if args.anchors:
        return anchors(args)
    by_issue = dict(groups())
    priority = set.union(*by_issue.values())
    wide = [r for f in ('column-fragmentation', 'flex-fragmentation') for r in read(f)]
    by_issue['fragmentation'] = {r['path'] for r in wide}
    paths = priority | by_issue['fragmentation']
    decor = read('text-decoration')
    decoration = {r['path'] for r in decor}
    if (len(priority), len(paths), len(decoration)) != (343, 1054, 387):
        raise ValueError('the pinned selections have changed')
    if args.tests:
        args.tests.write_text(json.dumps(sorted(paths), indent=2) + '\n')
    if not args.results:
        return
    hosts = ('node', 'native', 'chromium')
    screen = [passed(args.results, h, paths) for h in hosts]
    full = [passed(args.results, 'full-decoration-' + h, decoration) for h in hosts[:2]]
    full.append({r['path'] for r in decor if r['Chromium 159'] == 'PASS'})
    emphasis = {p for p in decoration if Path(p).name.startswith('text-emphasis-')}
    print('group\tfiles\tnode\tnative\tchromium\tChromium passes missed by either host')
    for name, group in (by_issue | {'#123': emphasis, '#124': decoration - emphasis}).items():
        node, native, chrome = [(run & group) for run in (screen if name in by_issue else full)]
        print(name, len(group), len(node), len(native), len(chrome), len(chrome - (node & native)), sep='\t')
    # The original Actions artifact expires. Each host's sparse ledger
    # retains the non-passing paths, including harness errors.
    misses = read('layout-misses')
    lost = False
    for i, host in enumerate(hosts[:2]):
        suffix = 'Node' if i == 0 else host
        previous = {r['path'] for r in wide if r['d27cb43 ' + suffix] == 'PASS'}
        for name, group, new, prefix in [('priority', priority, screen[i] & priority, ''),
                                          ('decoration', decoration, full[i], 'full-decoration-'),
                                          ('fragmentation', by_issue['fragmentation'],
                                           screen[i] & by_issue['fragmentation'], None)]:
            old = previous
            if prefix is not None:
                old = group - {r['path'] for r in misses if r['selection'] == name and r['2b2b82c ' + suffix] != 'PASS'}
                if args.before and old != passed(args.before, prefix + host, group):
                    raise ValueError(f'{name} {host}: baseline differs from the recorded passes')
            expected = {'priority': 319, 'decoration': 367, 'fragmentation': 684}
            if len(old) != expected[name]:
                raise ValueError(f'{name} {host}: check the recorded baseline')
            print(host, name, 'gained', sorted(new - old), 'lost', sorted(old - new))
            lost |= bool(old - new)
    if lost:
        raise SystemExit('at least one previous pass was lost')


if __name__ == '__main__':
    main()
