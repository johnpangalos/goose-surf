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
    if group == 'webgl':
        return {r['path'] for r in rows('issue-wpt-6b154a0.tsv') if r['issue'] == '#74'}
    if group == 'tracks':
        # Run the decoder-independent cases in the ordinary build. The
        # separate movie fixture exercises active cues and format support.
        return {r['path'] for r in rows('issue-wpt-6b154a0.tsv')
                if r['issue'] == '#73' and not r['path'].endswith((
                    '/TextTrack/activeCues.html', '/mime-types/canPlayType.html',
                    '/webaudio/idlharness.https.window.html'))}
    # The 12 window URLs that timed out on #77 have no window variant.
    # Reuse the declared script URLs and separate the service worker host.
    workers = list(rows('worker-script-checks.tsv'))
    host = 'named' if group == 'scripts' else group
    cases = {r['path'] for r in workers if r['host'] == host}
    if group == 'scripts':
        return cases | {r['path'] for r in rows('issue-wpt-6b154a0.tsv')
                        if r['issue'] == '#77' and r['Node'] != 'TIMEOUT'}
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


def check_scripts(group, reports):
    """Keep the 26 declared worker variants and all original runnable cases."""
    workers = {r['path']: int(r['assertions each']) for r in rows('worker-script-checks.tsv')}
    files, assertions = (4, 14) if group == 'loopback' else (40, 1430)
    for host, results in reports.items():
        total = 0
        for path, row in results.items():
            failed = failures(row)
            count = row['pass'] + failed.total()
            total += count
            if (not count or count != workers.get(path, count)
                    or row['actual'] != ('FAIL' if failed else 'PASS')):
                raise ValueError(f'{host} incomplete script check: {path}')
            if '/text-module/ignore-content-type.' in path:
                # The shared failures use header values outside the byte
                # range. Only Goose rejects the four embedded line breaks.
                reference = failures(reports['chromium'][path])
                if (count != 106 or reference.total() > 10 or failed.total() > 14
                        or any(all(ord(ch) <= 255 for ch in name) for name, _ in reference)
                        or any(status != 'FAIL' for _, status in failed)
                        or any('\r' not in name and '\n' not in name for name, _ in failed - reference)):
                    raise ValueError(f'{host} unexpected text MIME results: {failed}')
            elif failed:
                raise ValueError(f'{host} {path}: {failed}')
        if (len(results), total) != (files, assertions):
            raise ValueError(f'{host} incomplete script suite: {len(results)} files, {total} assertions')
        print(host, group, 'passing assertions', sum(r['pass'] for r in results.values()), 'of', total)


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
    return reports


def check_webgl(reports):
    # These overload-name checks also fail in pinned Chromium. Keep the
    # Chromium-only label result separate from any missing Goose members.
    shared = {
        ('WebGLRenderingContext includes WebGLRenderingContextOverloads: member names are unique', 'FAIL'),
        ('WebGL2RenderingContext includes WebGL2RenderingContextBase: member names are unique', 'FAIL'),
        ('WebGL2RenderingContext includes WebGL2RenderingContextOverloads: member names are unique', 'FAIL'),
    }
    for host, results in reports.items():
        allowed = shared.copy()
        if host == 'chromium':
            allowed.add(('WebGLObject interface: attribute label', 'FAIL'))
        if len(results) != 2:
            raise ValueError(f'{host} expected both WebGL globals')
        for path, row in results.items():
            failed = failures(row)
            if (row['pass'] + failed.total() != 2099 or failed - Counter(allowed)
                    or row['actual'] != ('FAIL' if failed else 'PASS')):
                raise ValueError(f'{host} unexpected WebGL IDL result for {path}: {failed}')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('group', choices=['named', 'loopback', 'runtime', 'modules', 'scripts', 'tracks', 'webgl'])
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
        reports = compare(paths, args.directory)
        if args.group in ('scripts', 'loopback'):
            check_scripts(args.group, reports)
        if args.group == 'webgl':
            check_webgl(reports)
        if args.group == 'tracks':
            for host, size, expected in [('node', 16, 719), ('native', 14, 89)]:
                data = reports[host]
                passed = sum(r['pass'] for r in data.values())
                print(host, 'track assertions', passed, 'of', expected)
                if len(data) != size or passed != expected or any(r['actual'] != 'PASS' for r in data.values()):
                    raise ValueError(f'{host} incomplete or failing track fixture')
            for path, row in reports['chromium'].items():
                if path.endswith('/TextTrack/cues.html') and row['actual'] == 'ERROR' and row['pass'] == 4:
                    continue
                if path == '/webvtt/api/idlharness.window.html' and row['actual'] == 'FAIL' and row['pass'] >= 26:
                    continue
                if row['actual'] != 'PASS' or row['pass'] != reports['node'][path]['pass']:
                    raise ValueError(f'Unexpected Chromium track result for {path}: {row}')
