#!/usr/bin/env python3
"""Select, run or compare the browser WPT cases on Node, native and Chromium."""
import argparse
import csv
import json
import os
import subprocess
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / 'docs'
HOSTS = ('node', 'native', 'chromium')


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
        if group == 'runtime':
            if issue == '#75' and path not in ('/hr-time/unload-manual.html',
                                               '/hr-time/cross-origin-isolated-timing-attack.https.html'):
                cases.add(path)
            if issue == '#82' and path != '/wasm/serialization/module/nested-worker-success.any.html':
                cases.add(path)
            if issue == '#83' and path.startswith(('/WebCryptoAPI/modern-algos/idlharness.',
                                                   '/WebCryptoAPI/modern-algos/supports')):
                cases.add(path)
        elif group == 'modules':
            if issue in ('#73', '#74'):
                cases.add(path)
        elif issue in ('#72', '#73', '#74'):
            cases.add(path)
        elif issue == '#77' and row['Node'] != 'TIMEOUT':
            cases.add(path)
        elif issue == '#83' and '/modern-algos/' not in path:
            cases.add(path)
    return cases


def run(group, directory):
    if not os.environ.get('CHROMIUM'):
        raise ValueError('Set CHROMIUM to the pinned browser executable')
    versions = json.loads((ROOT / 'examples/node_modules/playwright-core/browsers.json').read_text())
    pinned = next(b['browserVersion'] for b in versions['browsers'] if b['name'] == 'chromium-headless-shell')
    actual = subprocess.check_output([os.environ['CHROMIUM'], '--version'], text=True).strip()
    if actual.split()[-1] != pinned:
        raise ValueError(f'Expected Chromium {pinned}, got {actual}')
    defaults = json.loads((ROOT / 'test/scorecard-manifest.json').read_text())['suites']['wpt']
    env = dict(os.environ, TESTS=str(directory / 'tests.json'), SAMPLE='1', VERIFY_MANIFEST='1',
               ONCE='1', TIMEOUT=str(defaults['defaultTimeoutMs']),
               WORKERS='1' if group == 'loopback' else str(defaults['defaultWorkers']))
    for key in ('WPT_SRC', 'KITESURF_SRC', 'CHROMIUM'):
        if env.get(key):
            env[key] = str(Path(env[key]).resolve())
    env.pop('WPT_HOST', None)
    env.pop('WPT_LOOPBACK_SITES', None)
    if group == 'loopback':
        env['WPT_HOST'] = '127.0.0.1'
    for host in HOSTS:
        result = directory / (host + '.json')
        summary = directory / (host + '-summary.json')
        env.update(RESULTS=str(result), SUMMARY=str(summary),
                   KS_HOST='out/ks-serve' if host == 'native' else '')
        command = ['node', 'test/wpt-suite.mjs']
        if host == 'chromium':
            command.append('--chromium')
        done = subprocess.run(command, cwd=ROOT, env=env)
        # The suite exits 1 for comparison misses as well as incomplete runs.
        # Preserve measured failures, but never classify an incomplete run.
        if done.returncode not in (0, 1):
            done.check_returncode()
        info = json.loads(summary.read_text())
        if not info['coverage']['ok'] or info['retries']:
            raise ValueError(f'{host} incomplete or retried run: {info["coverage"]}')
        print(host, info['wptHost'], info['actual'], 'retries', info['retries'], flush=True)


def failures(row):
    return Counter((name, status) for name, status, _ in row['failed'])


def compare(paths, directory):
    reports = {}
    for name in HOSTS:
        data = json.loads((directory / (name + '.json')).read_text())
        expected = paths if name != 'native' else {p for p in paths if '.https.' not in p}
        if set(data) != expected:
            raise ValueError(f'{name} mismatched paths {sorted(set(data) ^ expected)}')
        reports[name] = data
    for path in sorted(paths):
        reference = reports['chromium'][path]
        for host in ('node', 'native'):
            row = reports[host].get(path)
            if not row:
                print(host, path, 'UNRUN (native HTTPS)')
                continue
            misses, other = failures(row), failures(reference)
            print(host, path, row['actual'], row['pass'], 'Chromium', reference['actual'],
                  reference['pass'], 'common', (misses & other).total(),
                  'Goose only', (misses - other).total(), 'Chromium only', (other - misses).total())
            for label, group in [('shared', misses & other), ('Goose', misses - other),
                                 ('Chromium', other - misses)]:
                for name, status in list(group)[:4]:
                    print(' ', label, json.dumps([status, name[:160]]))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('group', choices=['named', 'loopback', 'runtime', 'modules'])
    cli.add_argument('directory', type=Path)
    modes = cli.add_mutually_exclusive_group()
    modes.add_argument('--compare', action='store_true', help='Compare existing JSON reports')
    modes.add_argument('--run', action='store_true', help='Run the selected tests and compare new reports')
    args = cli.parse_args()
    paths = selection(args.group)
    args.directory = args.directory.resolve()
    if args.run and any((args.directory / (host + suffix)).exists()
                        for host in HOSTS for suffix in ('.json', '-summary.json')):
        cli.error('Choose a fresh results directory for --run')
    if not args.compare:
        args.directory.mkdir(exist_ok=True, parents=True)
        (args.directory / 'tests.json').write_text(json.dumps(sorted(paths), indent=2) + '\n')
        print(len(paths), args.group, 'WPT URLs', flush=True)
    if args.run:
        run(args.group, args.directory)
    if args.compare or args.run:
        compare(paths, args.directory)
