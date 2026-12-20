#!/usr/bin/env python3
"""Run the automated #75 selection with the pinned WPT runner, then check each assertion total."""
import json
import os
import subprocess
import sys
from pathlib import Path

# Explicit selection excludes the manual unload and isolated attack fixtures.
# Values include known failed assertions, so a partial IDL run cannot pass.
cases = {
    '/hr-time/clamped-time-origin-isolated.https.html': 1,
    '/html/webappapis/timers/evil-spec-example.any.html': 1,
    '/html/webappapis/timers/type-long-setinterval.any.html': 1,
    '/html/webappapis/timers/type-long-settimeout.any.html': 1,
    '/navigation-timing/idlharness.window.html': 163,
    '/performance-timeline/case-sensitivity.any.worker.html': 3,
}
for scope in ('', '.worker'):
    cases[f'/hr-time/idlharness.any{scope}.html'] = 31
    cases[f'/performance-timeline/droppedentriescount.any{scope}.html'] = 5
    cases[f'/performance-timeline/idlharness.any{scope}.html'] = 58
    cases[f'/resource-timing/idlharness.any{scope}.html'] = 79


def check(host, results, summary):
    expected = {p for p in cases if host != 'native' or '.https.' not in p}
    if set(results) != expected or not summary['coverage']['ok'] or summary['retries']:
        raise ValueError(f'{host}: incomplete, unexpected or retried cases')
    if host == 'native' and summary['wptHost'] != 'localhost':
        raise ValueError('The worker case-sensitivity check requires a hostname with letters')
    for path, row in sorted(results.items()):
        failures = [(name, status) for name, status, _ in row['failed']]
        print(host, path, row['actual'], row['pass'], failures, flush=True)
        allowed = []
        if path.startswith(('/hr-time/idlharness.', '/navigation-timing/idlharness.')):
            allowed = [('Partial interface AudioWorkletGlobalScope: original interface defined', 'FAIL')]
        elif host == 'chromium' and path.startswith('/performance-timeline/idlharness.'):
            allowed = [('PerformanceEntry interface: attribute id', 'FAIL')]
        if (row['pass'] + len(failures) != cases[path] or (failures and failures != allowed)
                or row['actual'] != ('FAIL' if failures else 'PASS')):
            raise ValueError(f'{host} unexpected timing result for {path}: {row}')
    print(host, summary['wptHost'], summary['actual'], 'retries', summary['retries'], flush=True)


if __name__ == '__main__':
    if len(sys.argv) != 2 or not os.environ.get('CHROMIUM'):
        sys.exit('Set CHROMIUM to the pinned headless shell and run tools/check-timing.py NEW_DIRECTORY')
    builds = json.loads(Path('examples/node_modules/playwright-core/browsers.json').read_text())
    pin = next(b['browserVersion'] for b in builds['browsers'] if b['name'] == 'chromium-headless-shell')
    version = subprocess.check_output([os.environ['CHROMIUM'], '--version'], text=True).strip()
    if version.split()[-1] != pin:
        sys.exit(f'Expected Chromium {pin}, got {version}')
    out = Path(sys.argv[1]).resolve()
    out.mkdir(parents=True, exist_ok=False)
    tests = out / 'tests.json'
    tests.write_text(json.dumps(sorted(cases), indent=2) + '\n')
    for host in ('node', 'native', 'chromium'):
        results = out / (host + '.json')
        summary = out / (host + '-summary.json')
        env = dict(os.environ, TESTS=str(tests), RESULTS=str(results), SUMMARY=str(summary),
                   VERIFY_MANIFEST='1', ONCE='1', SAMPLE='1', TIMEOUT='31000', WORKERS='5',
                   WPT_LOOPBACK_SITES='1' if host == 'native' else '0',
                   KS_HOST='out/ks-serve' if host == 'native' else '')
        env.pop('WPT_HOST', None)
        cmd = ['node', 'test/wpt-suite.mjs']
        if host == 'chromium':
            cmd.append('--chromium')
        run = subprocess.run(cmd, env=env)
        # Exit 1 also covers comparison misses. Require complete fresh reports.
        if run.returncode not in (0, 1):
            run.check_returncode()
        check(host, json.loads(results.read_text()), json.loads(summary.read_text()))
