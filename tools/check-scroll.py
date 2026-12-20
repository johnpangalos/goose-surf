"""Compare pinned scrolling URLs in the three complete browser reports."""
import json
import re
import sys
from collections import Counter
from pathlib import Path

root = Path(sys.argv[1])
fixtures = {row.split('\t')[1] for row in Path('docs/issue-wpt-6b154a0.tsv').read_text().splitlines()
            if row.startswith('#42\t')}
assert len(fixtures) == 15
fixed = '/css/cssom-view/add-background-attachment-fixed-during-smooth-scroll.html'
frames = '/dom/events/scrolling/scrollend-event-fires-to-iframe-'
# The reference is reached through rel=match. The iframe is loaded by its parent.
fixtures.remove(fixed.replace('.html', '-ref.html'))
fixtures.remove(frames + 'inner-frame.html')
fixtures.add(fixed)
selected = json.loads((root / 'tests.json').read_text())
cases = [p for p in selected if p.split('?')[0] in fixtures]
assert len(set(cases)) == len(cases) == 37
assert {p.split('?')[0] for p in cases} == fixtures
assert sum('?include=' in p for p in cases) == 28
counts = {
    'scrollend-event-fired-after-snap.html': 2,
    'scrollend-event-fires-on-visual-viewport.html': 3,
    'scrollend-event-for-user-scroll.html': 5,
    'scrollend-event-fires-to-iframe-window.html': 6,
    'wheel-event-transactions-target-resize.html': 2,
}

for host in ('chromium', 'node', 'native'):
    rows = json.loads((root / (host + '.json')).read_text())
    summary = Counter()
    assertions = 0
    for case in sorted(cases):
        row = rows[case]
        status, passed, failed = row['actual'], row['pass'], row['failed']
        summary[status] += 1
        assertions += passed
        if status != 'PASS' or case == fixed:
            print('#42', host, case, status, passed, str(row['reason'])[:160], str(failed[:1])[:180])
        if case == fixed:
            assert status == 'PASS' and row['reason'].startswith('reftest [match] byte-equal'), (host, row)
            continue
        count = counts.get(Path(case).name, 1)
        if host == 'chromium' and status == 'FAIL' and case.endswith('fires-on-visual-viewport.html'):
            # Chromium can timestamp both completions at the same instant.
            # Keep the tie visible and reject a missing or reversed event.
            assert passed == 2 and len(failed) == 1, row
            name, result, message = failed[0]
            assert name == 'visualviewport.onscrollend  and window scrollend order.' and result == 'FAIL', row
            assert re.fullmatch(r'assert_less_than: the visualViewport scrollend event is fired first '
                                r'expected a number less than (\d+(?:\.\d+)?) but got \1', message), row
            continue
        if (host == 'chromium' and status == 'FAIL' and 'wheel-event-transactions-' in case
                and 'transaction-not-bound-to-scroll-frame' not in case):
            # The eight shell disagreements concern the target of one or
            # both CDP wheel commands. Require complete assertion reports.
            assert failed and passed + len(failed) == count, (case, row)
            assert all(f[1] == 'FAIL' for f in failed), (case, row)
            continue
        if case == frames + 'window.html' and status == 'TIMEOUT':
            assert passed == 1 and len(failed) == 5, (host, row)
            assert 'clicking scrollbar' in failed[0][0] and failed[0][1] == 'TIMEOUT', (host, row)
            assert all(f[1] == 'NOTRUN' for f in failed[1:]), (host, row)
            continue
        assert status == 'PASS' and passed == count and not failed, (host, case, row)
    print('#42', host, dict(summary), assertions, 'passing assertions in', len(cases), 'URLs')
