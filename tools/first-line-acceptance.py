"""Build the #45 selection or check one-pass WPT captures by path."""
import argparse
import csv
import json
from pathlib import Path

DOCS = Path(__file__).resolve().parents[1] / 'docs'
HOSTS = ('node', 'native', 'chromium')
RECOVERED = {'/css/css-writing-modes/bidi-line-break-001.html',
             '/quirks/line-height-preserved-segment-break.html'}


def rows(doc):
    with (DOCS / (doc + '.tsv')).open(newline='') as stream:
        return list(csv.DictReader(stream, delimiter='\t'))


def groups():
    original = {r['path'] for r in rows('first-line-rechecks')}
    wider = rows('text-layout') + rows('text-alignment')
    text = original | {r['path'] for r in wider}
    tracked = {r['path'] for r in wider if r['tracker'] == '#45'}
    vertical = {r['path'] for r in rows('writing-modes') if r['path'].startswith('/css/css-writing-modes/')}
    if tuple(map(len, (original, text, tracked, vertical))) != (24, 859, 23, 1259):
        raise ValueError('Review changed #45 path sets')
    return {'upstream': RECOVERED, 'original': original, 'text': text, 'tracked': tracked, 'vertical': vertical}


def passed(root, host, paths):
    summary = json.loads((root / (host + '-summary.json')).read_text())
    results = json.loads((root / (host + '.json')).read_text())
    if (not summary['manifest']['ok'] or not summary['coverage']['ok'] or results.keys() != paths
            or not summary['once'] or summary['retries'] or summary['lostContext']):
        raise ValueError(f'{root}/{host} needs a complete, pinned single pass')
    return {path for path, row in results.items() if row['actual'] == 'PASS'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tests', type=Path, help='write the TESTS JSON array')
    parser.add_argument('--results', type=Path, help='directory of <host>.json and <host>-summary.json')
    parser.add_argument('--before', type=Path, help='previous capture, reject any Goose losses')
    args = parser.parse_args()
    if not (args.tests or args.results) or args.before and not args.results:
        parser.error('provide --tests or --results, optionally --before with --results')
    selections = groups()
    paths = set.union(*selections.values())
    if args.tests:
        args.tests.write_text(json.dumps(sorted(paths), indent=2) + '\n')
    if not args.results:
        return
    runs = [passed(args.results, host, paths) for host in HOSTS]
    print('group / total /', *HOSTS)
    for label, cases in selections.items():
        print(label, len(cases), *(len(r & cases) for r in runs))
    for path in sorted(selections['tracked']):
        print(*(('PASS' if path in r else 'MISS') for r in runs), path)
    failed = False
    for host, current in zip(HOSTS[:2], runs):
        required = selections['original'] | {'/css/css-text/white-space/white-space-collapse-002.html'}
        for path in sorted(selections['text'] - selections['tracked'] - current):
            print(host, 'historical difference', path)
        if args.before:
            previous = passed(args.before, host, paths)
            required |= previous
            for path in sorted(current - previous):
                print(host, 'gained', path)
        for path in sorted(required - current):
            print(host, 'missing', path)
            failed = True
    if failed:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
