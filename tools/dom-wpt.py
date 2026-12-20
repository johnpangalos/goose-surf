#!/usr/bin/env python3
"""Select DOM acceptance cases and compare named failures in pinned WPT reports.

python3 tools/dom-wpt.py --tests out/dom/tests.json
# Run test/wpt-suite.mjs as in browser-regressions.yml for all three hosts,
# using TESTS and RESULTS under out/dom, with VERIFY_MANIFEST=1 and ONCE=1.
python3 tools/dom-wpt.py --results out/dom
# Pass the same --issue flags to both commands for a smaller selection.
# For the #65 slice ledger and a named diff of two CI reports:
# python3 tools/dom-wpt.py --style-results out/after --before out/before
# Add --templates "$WPT_SRC" to both commands to include the historical
# 76-case sample. Its reflect-html-for.html also appears in issue 66.
"""
import argparse
import csv
import json
from collections import Counter
from pathlib import Path

LEDGER = Path(__file__).resolve().parents[1] / 'docs/issue-wpt-6b154a0.tsv'
COUNTS = {22: 10, 63: 38, 64: 53, 65: 49, 66: 18, 67: 37, 68: 11, 69: 22, 70: 19, 78: 30}
# Keep the release rows intact. Helper documents need their parent tests.
# Two workers and two frame parents already have entries in the selection.
SKIP = {
    '/selection/dir-manual.html': 'manual',
    '/html/dom/elements/global-attributes/title-manual.html': 'manual',
    '/html/semantics/forms/attributes-common-to-form-controls/dirname-rtl-manual.html': 'manual',
    '/dom/idlharness.any.html': 'worker only',
    '/html/dom/idlharness.any.html': 'worker only',
    '/html/semantics/forms/the-label-element/iframe-label-attributes.html': 'label-attributes.sub.html helper',
    '/dom/nodes/ParentNode-querySelector-All-content.html': 'Element-webkitMatchesSelector.html helper',
}
AGENTS = '/html/webappapis/scripting/processing-model-2/integration-with-the-javascript-agent-formalism/'
PARENTS = {
    # requires-success declares dedicatedworker and sharedworker only.
    # The release already covers the dedicated worker.
    AGENTS + 'requires-success.any.html': [AGENTS + 'requires-success.any.sharedworker.html'],
    '/selection/test-iframe.html': ['/selection/deleteFromDocument.html'],
    '/dom/nodes/Node-parentNode-iframe.html': ['/dom/nodes/Node-parentNode.html'],
    '/dom/nodes/getElementsByClassNameFrame.htm': ['/dom/nodes/getElementsByClassName-31.htm'],
    '/html/dom/elements/global-attributes/cdata-iframe.xhtml': ['/html/dom/elements/global-attributes/cdata-dir_auto.html'],
    '/webmessaging/without-ports/019-1.html': ['/webmessaging/without-ports/019.html'],
    '/webmessaging/without-ports/020-1.html': ['/webmessaging/without-ports/020.html'],
    # The standalone reflection debugger has no testharness assertions.
    '/html/dom/reflection-original.html': [
        f'/html/dom/reflection-{section}.html' for section in
        ('metadata', 'sections', 'grouping', 'text', 'embedded', 'tabular', 'forms', 'misc', 'obsolete')
    ],
}
VARIANTS = {
    '/html/semantics/forms/textfieldselection/selection-not-application.html': ['?default', '?week,month'],
    '/selection/contenteditable/initial-selection-on-focus.tentative.html': ['?div', '?span'],
    '/selection/selection-range-in-shadow-after-the-shadow-removed.tentative.html': ['?mode=open', '?mode=closed'],
    '/selection/shadow-dom/tentative/Selection-getComposedRanges-dom-mutations-removal.html': ['?mode=open', '?mode=closed'],
    '/dom/idlharness.window.html': ['?include=Node', '?exclude=Node'],
    '/html/dom/idlharness.https.html': ['?include=(Document|Window)', '?include=HTML.+',
                                       '?exclude=(Document|Window|HTML.+)'],
}


def cases(issues=None):
    groups = {}
    counts = Counter()
    with LEDGER.open() as source:
        for row in csv.DictReader(source, delimiter='\t'):
            issue = int(row['issue'][1:])
            if issue not in COUNTS:
                continue
            counts[issue] += 1
            path = row['path']
            if (issues and issue not in issues) or path in SKIP:
                continue
            targets = PARENTS.get(path) or [path + suffix for suffix in VARIANTS.get(path, [''])]
            for target in targets:
                if target in groups:
                    raise ValueError(f'Duplicate WPT case {target}')
                groups[target] = issue
    if counts != COUNTS:
        raise ValueError(f'Unexpected issue coverage {counts}')
    # The second incumbent test obtains the bound function from the child.
    if not issues or 68 in issues:
        groups['/dom/events/EventListener-incumbent-global-2.sub.html'] = 68
    if not issues or 78 in issues:
        groups[AGENTS + 'atomics-wait-async.https.any.worker.html'] = 78
    return groups


def template_cases(checkout):
    if not checkout:
        return []
    folder = checkout / 'html/semantics/scripting-1/the-template-element'
    paths = ['/' + p.relative_to(checkout).as_posix() for p in sorted(folder.rglob('*.html'))
             if b'/resources/testharness.js' in p.read_bytes().lower()]
    if len(paths) != 76:
        raise ValueError(f'Expected 76 pinned template testharness files, found {len(paths)}')
    return paths


def idl_interface(name):
    # Constructor stringification tests belong with their interface.
    return name.removeprefix('Stringification of new ').split('(', 1)[0].split(' ', 1)[0]


def idl_ledger(root):
    """Separate the seven #67 IDL harness URLs from the query assertions."""
    paths = [p for p in cases([67]) if '/idlharness.' in p]
    rows = [['path', 'host', 'interface', 'failed', 'also_failed_in_chromium']]
    reports = {h: json.loads((root / f'{h}.json').read_text()) for h in ('chromium', 'node', 'native')}
    for path in paths:
        reference = Counter((name, status) for name, status, _ in reports['chromium'][path]['failed'])
        for host, report in reports.items():
            if host == 'native' and '.https.' in path:
                rows.append([path, host, 'UNRUN_HTTPS', '-', '-'])
                continue
            row = report[path]
            if row['actual'] not in ('PASS', 'FAIL') or not (row['pass'] or row['failed']):
                raise ValueError(f'{host} incomplete IDL run for {path}')
            failures = Counter((name, status) for name, status, _ in row['failed'])
            # Object stringification labels omit the interface. Pair them
            # with the primary interface check from the same harness.
            primary = {f'Stringification of {obj}': interface
                       for name, _ in failures
                       for interface, sep, obj in [name.partition(' must be primary interface of ')] if sep}
            counts = Counter()
            shared = Counter()
            for key, count in failures.items():
                interface = primary.get(key[0]) or idl_interface(key[0])
                counts[interface] += count
                shared[interface] += min(count, reference[key])
            for interface in sorted(counts) or ['-']:
                rows.append([path, host, interface, counts[interface],
                             '-' if host == 'chromium' else shared[interface]])
    with (root / 'dom-idl.tsv').open('w', newline='') as out:
        csv.writer(out, delimiter='\t', lineterminator='\n').writerows(rows)


def edit_ledger(root, issue=64, before=None):
    """Compare the original editing subtests by name, preserving duplicate failures."""
    def reports_at(folder):
        return {h: json.loads((folder / f'{h}.json').read_text()) for h in ('node', 'native', 'chromium')}

    def misses(row):
        return Counter((name, status) for name, status, _ in row['failed'])

    reports = reports_at(root)
    baseline = reports_at(before) if before else None
    rows = [['path', 'node', 'native', 'chromium', 'shared', 'goose_only', 'chromium_only']]
    for path in cases([issue]):
        scores, failed = [], []
        for host, report in reports.items():
            row = report[path]
            total = row['pass'] + len(row['failed'])
            if not total or row['actual'] not in ('PASS', 'FAIL'):
                raise ValueError(f'{host} incomplete editing run for {path}')
            scores.append(f"{row['pass']}/{total}")
            failed.append(misses(row))
            if baseline:
                old = baseline[host][path]
                if old['actual'] not in ('PASS', 'FAIL') or old['pass'] + len(old['failed']) != total:
                    raise ValueError(f'{host} incomparable baseline for {path}')
                previous = misses(old)
                print(host, path, 'failed', previous.total(), '->', failed[-1].total())
                for label, delta in [('removed', previous - failed[-1]), ('added', failed[-1] - previous)]:
                    for key, count in sorted(delta.items()):
                        print(' ', label, count, json.dumps(key))
        goose, native, reference = failed
        if scores[0] != scores[1] or goose != native:
            raise ValueError(f'Editing hosts disagree on {path}')
        rows.append([path, *scores, (goose & reference).total(),
                     (goose - reference).total(), (reference - goose).total()])
    name = 'edit-tree.tsv' if issue == 64 else 'edit-style.tsv'
    with (root / name).open('w', newline='') as out:
        csv.writer(out, delimiter='\t', lineterminator='\n').writerows(rows)


def report(root, groups, templates=(), ledger=None):
    builds = {}

    def load(name):
        rows = json.loads((root / (name + '.json')).read_text())
        summary = json.loads((root / (name + '-summary.json')).read_text())
        if not (summary['manifest']['ok'] and summary['coverage']['ok'] and summary['once']):
            raise ValueError(f'{name} needs a complete pinned first attempt')
        if summary['retries']:
            raise ValueError(f'{name} contains {summary["retries"]} retries')
        if summary['total'] != len(rows) or summary['actual'] != Counter(row['actual'] for row in rows.values()):
            raise ValueError(f'{name} results do not match the summary')
        builds[name] = summary['build']
        print(name, json.dumps(summary['build']), json.dumps(summary['actual']))
        expected = {path for path in groups if name != 'native' or '.https.' not in path}
        if rows.keys() != expected:
            raise ValueError(f'{name} coverage differs by {sorted(rows.keys() ^ expected)}')
        return rows

    def misses(row):
        return Counter((test, status) for test, status, _ in row['failed'])

    def total(row):
        return row['pass'] + len(row['failed'])

    def outcome(row):
        if row is None:
            return ['UNRUN_HTTPS', '-']
        score = f"{row['pass']}/{total(row)}" if row['actual'] in ('PASS', 'FAIL') and total(row) else '-'
        return [row['actual'], score]

    native, node, chrome = map(load, ('native', 'node', 'chromium'))
    for key in ('gitCommit', 'ksEngineSha256'):
        if builds['native'][key] != builds['node'][key]:
            raise ValueError(f'Goose hosts differ in {key}')
    table = [['issue', 'path', 'native', 'native_score', 'node', 'node_score', 'chromium', 'chromium_score',
              'node_shared', 'node_only', 'chromium_only_vs_node',
              'native_shared', 'native_only', 'chromium_only_vs_native']]
    if templates:
        for host, rows in [('node', node), ('native', native), ('chromium', chrome)]:
            outcomes = Counter(rows[path]['actual'] for path in templates)
            print(host, 'separate template sample', len(templates), json.dumps(outcomes))
    for path, issue in groups.items():
        reference = chrome[path]
        line = [f'#{issue}' if isinstance(issue, int) else issue, path, *outcome(native.get(path)),
                *outcome(node[path]), *outcome(reference)]
        for host, results in [('node', node), ('native', native)]:
            if path not in results:
                print(issue, host, path, 'UNRUN HTTPS')
                line.extend(['-'] * 3)
                continue
            row = results[path]
            print(issue, host, path, row['actual'], f"{row['pass']}/{total(row)}",
                  'Chromium', reference['actual'], f"{reference['pass']}/{total(reference)}")
            if path.startswith('/dom/idlharness.window.html'):
                for label, result in [('Goose', row), ('Chromium', reference)]:
                    counts = Counter(idl_interface(name) for name, status, message in result['failed'])
                    print('  ', label, 'IDL failures by interface', json.dumps(counts, sort_keys=True))
            # Equal counts cannot prove equal assertion sets. Compare failed
            # names only, preserving duplicate counts and different statuses.
            if total(row) and total(row) == total(reference) and all(
                    r['actual'] in ('PASS', 'FAIL') for r in (row, reference)):
                left, right = misses(row), misses(reference)
                only = left - right
                shared, extra = (left & right).total(), (right - left).total()
                line.extend([shared, only.total(), extra])
                print('  shared', shared, 'only Goose', only.total(), 'only Chromium', extra)
                for name, status in list(only)[:5]:
                    print('  ', json.dumps([status, name[:260]]))
            else:
                line.extend(['-'] * 3)
        table.append(line)
    if ledger:
        with ledger.open('w', newline='') as out:
            csv.writer(out, delimiter='\t', lineterminator='\n').writerows(table)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--tests', type=Path)
    action.add_argument('--results', type=Path)
    action.add_argument('--idl-results', type=Path, help='write dom-idl.tsv for the #67 IDL harnesses in a CI report')
    action.add_argument('--edit-results', type=Path, help='write edit-tree.tsv for the #64 cases in a CI report')
    action.add_argument('--style-results', type=Path, help='write edit-style.tsv for the #65 cases in a CI report')
    parser.add_argument('--before', type=Path, help='compare named failures to an earlier editing report')
    parser.add_argument('--ledger', type=Path, help='write per-file scores and named failure counts with --results')
    parser.add_argument('--issue', action='append', type=int, choices=tuple(COUNTS), help='restrict to an issue, repeatable')
    parser.add_argument('--templates', type=Path, metavar='WPT_SRC', help='include the separate template sample')
    args = parser.parse_args()
    if args.ledger and not args.results:
        parser.error('--ledger requires --results')
    if args.before and not (args.edit_results or args.style_results):
        parser.error('--before requires --edit-results or --style-results')
    if args.idl_results:
        idl_ledger(args.idl_results)
        raise SystemExit
    if args.edit_results or args.style_results:
        edit_ledger(args.edit_results or args.style_results, 64 if args.edit_results else 65, args.before)
        raise SystemExit
    selected = cases(args.issue)
    templates = template_cases(args.templates)
    for path in templates:
        selected.setdefault(path, 'template')
    if args.tests:
        args.tests.parent.mkdir(parents=True, exist_ok=True)
        args.tests.write_text(json.dumps(list(selected), indent=2) + '\n')
        print(len(selected), 'automatic cases')
        if not args.issue:
            for path, reason in SKIP.items():
                print('excluded', reason, path)
        for path, targets in PARENTS.items():
            if any(t in selected for t in targets):
                print('running', ', '.join(targets), 'for', path)
    else:
        report(args.results, selected, templates, args.ledger)
