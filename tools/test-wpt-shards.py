"""Offline CLI tests for WPT shard planning and independent replay."""

from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
PIN = json.loads((ROOT / 'test/scorecard-manifest.json').read_text())['revisions']['wpt']


def case(url, kind='testharness'):
    source = '/html/semantics/shape.any.js' if 'shape.any.' in url else url.split('?')[0]
    return {'type': kind, 'url': url, 'source': source}


class Shards(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cases = [
            case('/css/css-display/display.html?a=1&b=2#part'),
            case('/css/css-display/display.html?b=2&a=1#part'),
            case('/css/css-display/display.html?a=1&b=2#other'),
            case('/svg/shapes/rect.svg', 'reftest'),
            case('/html/semantics/shape.any.html'),
            case('/html/semantics/shape.any.worker.html'),
            case('/html/semantics/shape.any.sharedworker.html'),
            case('/html/semantics/shape.https.html'),
            case('/svg/shapes/page.html', 'print-reftest'),
            case('/html/semantics/other.h2.html'),
        ]
        self.urls = [row['url'] for row in self.cases]
        self.inputs()

    def inputs(self, pin=PIN, alter='', native=2, html=5):
        items = {}
        for case in self.cases:
            kind, url, source = case['type'], case['url'], case['source']
            leaf = items.setdefault(kind, {}).setdefault(source[1:], ['filehash'])
            leaf.append([None if url == source else url[1:], {}])
        manifest = {'version': 9, 'url_base': '/', 'items': items}
        (self.root / 'inventory').write_text(json.dumps(manifest))
        (self.root / 'selection').write_text(json.dumps(self.urls))
        fingerprint = sha256(''.join(url + '\n' for url in sorted(self.urls)).encode()).hexdigest()
        with ZipFile(self.root / 'audit.zip', 'w') as audit:
            audit.writestr('README.md', pin)
            audit.writestr('report/summary.txt', 'runner inventory sha256 sorted lines ' + fingerprint + alter)
            audit.writestr('report/types.tsv',
                           'type\tsource_files\tentries\tdistinct_urls\tnode\tnative\tgoose_either\tno_goose\n'
                           'reftest\t1\t1\t1\t1\t0\t1\t0\n'
                           f'testharness\t4\t8\t8\t3\t{native}\t4\t4\n'
                           'print-reftest\t1\t1\t1\t0\t0\t0\t1\n')
            audit.writestr('report/area.tsv', f'area\tdistinct_urls\ncss/css-display\t3\nhtml\t{html}\nsvg\t2\n')

    def cli(self, action='plan', output='out', error=None):
        result = subprocess.run([sys.executable, ROOT / 'tools/wpt-shards.py', action, 'inventory',
                                 'selection', output, '--size', '2', '--audit', 'audit.zip'], cwd=self.root,
                                capture_output=True, text=True)
        if error:
            self.assertEqual(result.returncode, 2)
            self.assertIn(error, result.stderr)
        else:
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_exact_coverage_and_host_contract(self):
        self.cli()
        self.cli('verify')
        plan = json.loads((self.root / 'out/plan.json').read_bytes())
        self.assertEqual(plan['setup']['env'], {'KS_ENGINE_BACKEND': 'clang', 'ONCE': '1',
                                                'TIMEOUT': '31000', 'VERIFY_MANIFEST': '1', 'WORKERS': '5'})
        self.assertEqual(plan['baseline']['missingReceipts'], {'node': 6, 'native': 8, 'either': 5})
        self.assertEqual({c['global'] for c in plan['cases'] if c['source'].endswith('.any.js')},
                         {'window', 'dedicatedworker', 'sharedworker'})
        for host, result in plan['hosts'].items():
            planned = []
            for shard in result['shards']:
                batch = json.loads((self.root / 'out' / shard['tests']).read_bytes())
                self.assertTrue(1 <= len(batch) <= 2)
                planned.extend(batch)
            self.assertCountEqual(planned + list(result['deferred']), self.urls)
            self.assertEqual(result['denominator'], len(self.urls))
            self.assertEqual(result['outcomes'], {'unrun': len(self.urls)})
            self.assertCountEqual(planned, self.urls[:5] + (self.urls[7:8] if host == 'node' else []))

    def test_input_order_does_not_affect_bytes(self):
        self.cli()
        self.cases.reverse()
        self.urls.reverse()
        self.inputs()
        self.cli('verify')
        self.cli(output='copy')
        def contents(name):
            return {p.name: p.read_bytes() for p in (self.root / name).iterdir()}
        self.assertEqual(contents('out'), contents('copy'))

    def test_corrupted_shard_or_partial_plan(self):
        self.cli()
        path = self.root / 'out/node-0000.json'
        original = json.loads(path.read_bytes())
        for damaged in [original[:1], original * 2, original[::-1], [self.urls[3]]]:
            path.write_text(json.dumps(damaged))
            self.cli('verify', error='changed URLs')
        path.unlink()
        self.cli('verify', error='missing or extra')

    def test_export_disagreement(self):
        self.inputs(native=6)
        self.cli(error='inconsistent inventory host counts')
        self.inputs(html=4)
        self.cli(error='area counts differ')
        self.inputs(alter='stale')
        self.cli(error='fingerprint mismatch')
        self.cases[0]['type'] = 'reftest'
        self.inputs()
        self.cli(error='type counts differ')

    def test_stale_setup(self):
        self.cli()
        path = self.root / 'out/plan.json'
        path.write_text(path.read_text().replace('31000', '31001'))
        self.cli('verify', error='differs from pinned setup')
        self.inputs('stale')
        self.cli('verify', error='revision mismatch')

    def test_inventory_conflicts_or_coverage_gap(self):
        self.cases.append(dict(self.cases[0], type='reftest'))
        self.inputs()
        self.cli(error='ambiguous inventory')
        self.cases.pop()
        self.cases.pop()
        self.inputs()
        self.cli(error='absent from inventory')
        self.urls.append(self.urls[0])
        self.inputs()
        self.cli(error='unique URLs')


if __name__ == '__main__':
    unittest.main()
