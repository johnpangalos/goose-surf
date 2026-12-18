"""Check a compare-wpt.py status.tsv against both overlapping fragmentation histories."""

import argparse
import csv
import re
from pathlib import Path


DOCS = Path(__file__).resolve().parents[1] / 'docs'
STATUSES = {'PASS', 'FAIL', 'SKIP', 'NOTRUN', 'ERROR', 'CRASH', 'TIMEOUT'}


def read(path):
    with path.open(newline='') as f:
        reader = csv.DictReader(f, delimiter='\t')
        fields = reader.fieldnames or []
        if not fields or fields[0] != 'path' or len(set(fields)) != len(fields):
            raise ValueError(f'{path} needs a path and unique column names')
        results = {}
        for row in reader:
            name = row.pop('path')
            if not name or not name.startswith('/') or name in results or None in row or not set(row.values()) <= STATUSES:
                raise ValueError(f'{path} invalid or duplicate result on line {reader.line_num}')
            results[name] = row
        if not results:
            raise ValueError(f'{path} is empty')
        return fields, results


def record(status, revision):
    fields, run = read(status)
    if fields != ['path', 'before', 'after', 'peer', 'reference']:
        raise ValueError('Run compare-wpt.py with --peer, --reference and --out')
    tables = {name: read(DOCS / f'{name}-fragmentation.tsv') for name in ('column', 'flex')}
    columns, flex = (set(rows) for _, rows in tables.values())
    if run.keys() != columns | flex:
        raise ValueError('Selection differs at ' + min(run.keys() ^ (columns | flex)))
    for fields, rows in tables.values():
        native, peer = fields[-2:]
        if not native.endswith(' native') or peer != native.removesuffix(' native') + ' Node':
            raise ValueError('Missing paired host columns at the end of the history')
        if revision and any(f.startswith(revision + ' ') for f in fields):
            raise ValueError(f'{revision} already recorded')
        for path, row in rows.items():
            r = run[path]
            if row[native] != r['before'] or row[peer] != r['before'] or row['Chromium 159'] != r['reference']:
                raise ValueError(f'Baseline or Chromium result changed at {path}')
            if r['after'] != r['peer'] or r['before'] == 'PASS' and r['after'] != 'PASS':
                raise ValueError(f'Host difference or lost pass at {path}')
    for label, paths in [('column', columns), ('flex', flex), ('shared', columns & flex), ('distinct', columns | flex)]:
        before, after, chrome = ({p for p in paths if run[p][key] == 'PASS'} for key in ('before', 'after', 'reference'))
        print(f'{label} {len(before)} -> {len(after)}/{len(paths)}, both {len(after & chrome)}, '
              f'Goose only {len(after - chrome)}, Chromium only {len(chrome - after)}, neither {len(paths - after - chrome)}')
    if revision:
        for name, (fields, rows) in tables.items():
            with (DOCS / f'{name}-fragmentation.tsv').open('w', newline='') as f:
                writer = csv.writer(f, delimiter='\t', lineterminator='\n')
                writer.writerow([*fields, revision + ' native', revision + ' Node'])
                for path, row in rows.items():
                    writer.writerow([path, *row.values(), run[path]['after'], run[path]['peer']])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('status', type=Path, help='comparison with native after and Node peer')
    parser.add_argument('--append', metavar='COMMIT', help='append results to both histories after validation')
    args = parser.parse_args()
    if args.append is not None and not re.fullmatch('[a-f0-9]{7,40}', args.append):
        parser.error('expected a Git commit hash')
    try:
        record(args.status, args.append)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
