"""Synthetic offline controls for the print ledger. No WPT checkout or browser."""
from hashlib import sha256
import importlib.util
from io import BytesIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location('ledger', Path(__file__).with_name('print-ledger.py'))
ledger = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ledger)


class PrintLedger(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for sub in ('tools', 'test', 'docs'):
            (root / sub).mkdir()
        self.enterContext(patch.object(ledger, 'ROOT', root))
        urls = sorted(ledger.CONTROLS) + [f'/sample-{i}.html' for i in range(448)]
        items = {u[1:]: ['blob', [None, [['/ref.html', '==']], {}]] for u in urls}
        self.raw = json.dumps(dict(version=9, url_base='/', items={'print-reftest': items})).encode()
        (root / 'tools/wpt-shards-baseline.json').write_text(json.dumps(
            dict(wpt='synthetic', manifestSha256=sha256(self.raw).hexdigest())))
        (root / 'test/scorecard-manifest.json').write_text('{"revisions":{"wpt":"synthetic"}}')
        for name, paths in [('fragmentation-print', urls[:70]), ('print-page-checks', urls[70:250]),
                            ('rendering-checks', urls[:17])]:
            (root / 'docs' / (name + '.tsv')).write_text('path\n' + '\n'.join(paths))

    def test_changed_inputs(self):
        with self.assertRaisesRegex(ValueError, 'manifest digest'):
            ledger.report(self.raw + b' ')
        with self.assertRaisesRegex(ValueError, 'changed print archive'):
            ledger.report(self.raw, b'unrecognized')
        (ledger.ROOT / 'test/scorecard-manifest.json').write_text('{"revisions":{"wpt":"other"}}')
        with self.assertRaisesRegex(ValueError, 'WPT pin'):
            ledger.report(self.raw)

    def test_inventory_has_no_verdicts(self):
        report = ledger.report(self.raw)
        self.assertIsNone(report['snapshot'])
        self.assertEqual(len(report['rows']), 456)
        self.assertTrue(all(row['receipts'] == {} for row in report['rows']))
        self.assertNotIn('receipt', report['totals'])

    def test_page_provenance(self):
        with ZipFile(BytesIO(), 'w') as archive:
            archive.writestr('doc.pdf', b'synthetic')
            doc = dict(pdf=sha256(b'synthetic').hexdigest(), pages=[])
            for i, rgb in enumerate((b'red', b'ink'), 1):
                archive.writestr(f'doc-{i}.ppm', b'P6\n1 1\n255\n' + rgb)
                doc['pages'].append(dict(number=i, width=1, height=1, rgb=sha256(rgb).hexdigest()))
            self.assertEqual(ledger.verify_pages(archive, 'doc', doc), 2)
            for change in (dict(number=1), dict(width=2), dict(height=0), dict(rgb='stale'), dict(rgb=None)):
                with self.subTest(change=change), self.assertRaises(ValueError):
                    pages = [doc['pages'][0], doc['pages'][1] | change]
                    ledger.verify_pages(archive, 'doc', doc | dict(pages=pages))
            for pages in ([], doc['pages'][:1], doc['pages'] + [{}]):
                with self.subTest(count=len(pages)), self.assertRaises(ValueError):
                    ledger.verify_pages(archive, 'doc', doc | dict(pages=pages))

    def test_selected_page_pairs(self):
        row = dict(url='/a', refs=[['/b', '!=']], meta={'page_ranges': {'/a': [[2], [4]], '/b': [[1, 2]]}})
        pairs = [dict(testPage=n, refPage=n//2, difference=None) for n in (2, 4)]
        ledger.verify_pairs(row, [4, 3], pairs)
        for bad in (None, [], pairs[:1], pairs[::-1], [pairs[0], {}]):
            with self.subTest(pairs=bad), self.assertRaises(ValueError):
                ledger.verify_pairs(row, [4, 3], bad)
        with self.assertRaisesRegex(ValueError, 'missing selected page'):
            ledger.verify_pairs(row, [3, 3], pairs)

    def test_unequal_counts_keep_unmatched_page(self):
        row = dict(url='/a', refs=[['/b', '!=']], meta={})
        pairs = [dict(testPage=1, refPage=1, difference=None),
                 dict(testPage=None, refPage=2, difference='count')]
        ledger.verify_pairs(row, [1, 2], pairs)
        with self.assertRaisesRegex(ValueError, 'incomplete'):
            ledger.verify_pairs(row, [1, 2], pairs[:1])


if __name__ == '__main__':
    unittest.main()
