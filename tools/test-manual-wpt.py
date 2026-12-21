"""Synthetic receipts only. PNGs are unrelated test bytes, never a real result."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import unittest
from unittest.mock import patch

from manual_wpt import ROOT, FILES, audit, cards, digest, surf_source


class Receipt(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name) / 'node-local'
        self.root = Path(tmp.name) / 'surf'
        self.root.mkdir()
        self.git('init', '-q')
        for name in ('host', 'src', 'out'):
            (self.root / name).mkdir()
        (self.root / '.gitignore').write_text('/out/\n')
        (self.root / 'host/ks-serve.mjs').write_bytes(b'node')
        (self.root / 'src/ks_engine.goose').write_bytes(b'source')
        self.git('add', '.')
        self.git('commit', '-qm', 'synthetic')
        self.source = dict(gitCommit=self.git('rev-parse', 'HEAD'), gitTree=self.git('rev-parse', 'HEAD^{tree}'))
        self.card = dict(kind='manual', host='node', surf=self.source, url='/synthetic', frames=['before', 'after'],
                         expectedResponses={'/cat': 'expected'}, checks=['catVisibleBefore', 'catScrolledOut'])

    def git(self, *args):
        return subprocess.check_output(['git', '-C', self.root, '-c', 'user.name=Synthetic',
                                        '-c', 'user.email=test@example.invalid', *args], text=True).strip()

    def write(self, name, obj):
        path = self.folder / (name + '.json')
        path.write_text(json.dumps(obj))
        return digest(path.read_bytes())

    def capture(self):
        self.folder.mkdir()
        frames = {}
        for i, name in enumerate(self.card['frames']):
            image = ROOT / 'docs/rendering-examples/line-break-anywhere-001' / ('goose.png', 'goose-ref.png')[i]
            data = image.read_bytes()
            (self.folder / (name + '.png')).write_bytes(data)
            frames[name] = dict(sha256=digest(data), viewport=[800, 600], windowScroll=[0, 0])
            if self.card['kind'] == 'manual':
                frames[name].update(target='#test-container', scrollTop=i * 120)
        (self.root / 'out/ks-engine').write_bytes(b'engine')
        (self.root / 'out/ks-serve').write_bytes(b'native')
        self.build = dict(self.source, hostMode=self.card['host'], ksEngineSha256=digest(b'engine'),
                          hostSha256=digest(self.card['host'].encode()))
        self.attempt = dict(card=self.card.copy(), execution='executed', producer=self.build,
                            responses=self.card['expectedResponses'].copy(), captures=frames)
        sha = self.write('attempt', self.attempt)
        self.review = dict(kind='human', reviewer='synthetic', attemptSha256=sha, verdict='PASS',
                           observations={k: dict(met=True, note='synthetic '+k) for k in self.card['checks']})

    def read(self):
        return audit(self.card, self.folder, self.root)

    def test_missing_and_blocked(self):
        self.assertEqual(self.read()['state'], 'no-result')
        self.folder.mkdir()
        self.write('attempt', dict(card=self.card, execution='blocked', reason='fixture unavailable'))
        self.assertEqual(self.read()['state'], 'blocked')
        self.assertIsNone(self.read()['verdict'])
        self.write('review', {'verdict': 'PASS'})
        with self.assertRaises(ValueError):
            self.read()

    def test_execution_never_supplies_verdict(self):
        self.capture()
        self.assertEqual(self.read()['state'], 'manual-required')
        self.assertIsNone(self.read()['verdict'])
        for key in ('verdict', 'chromiumMatch'):
            self.write('attempt', dict(self.attempt, **{key: 'PASS'}))
            with self.assertRaises(ValueError):
                self.read()

    def test_visual_requires_both_observations(self):
        self.card.update(kind='visual', frames=['view'], checks=['greenText', 'greenBulletOnLeft'])
        self.capture()
        self.assertIsNone(self.read()['verdict'])
        self.write('review', self.review)
        self.assertEqual(self.read()['verdict'], 'PASS')
        self.review['observations']['greenBulletOnLeft']['met'] = False
        self.write('review', self.review)
        with self.assertRaises(ValueError):
            self.read()
        self.write('review', dict(self.review, verdict='FAIL'))
        self.assertEqual(self.read()['verdict'], 'FAIL')

    def test_review_requires_bound_evidence(self):
        self.capture()
        for change in (dict(kind='comparison'), dict(reviewer=''), dict(observations={}),
                       dict(attemptSha256='0'*64), dict(verdict=None)):
            self.write('review', dict(self.review, **change))
            with self.assertRaises(ValueError):
                self.read()
        self.write('review', self.review)
        self.assertEqual(self.read()['state'], 'reviewed')
        self.write('attempt', dict(reversed(list(self.attempt.items()))))
        with self.assertRaises(ValueError):
            self.read()

    def test_manual_needs_visible_cat_and_distinct_evidence_for_pass(self):
        self.capture()
        self.review['observations']['catVisibleBefore']['met'] = False
        self.write('review', dict(self.review, verdict='FAIL'))
        with self.assertRaises(ValueError):
            self.read()
        self.review['observations']['catVisibleBefore']['met'] = True
        image = (self.folder / 'before.png').read_bytes()
        (self.folder / 'after.png').write_bytes(image)
        self.attempt['captures']['after']['sha256'] = digest(image)
        self.review['attemptSha256'] = self.write('attempt', self.attempt)
        self.write('review', self.review)
        with self.assertRaises(ValueError):
            self.read()

    def test_identity_and_resource_changes(self):
        self.capture()
        for key, value in [('card', dict(self.card, host='native')), ('card', dict(self.card, url='/other')),
                           ('responses', {}), ('responses', {'/cat': 'changed'}), ('producer', {})]:
            self.write('attempt', dict(self.attempt, **{key: value}))
            with self.assertRaises(ValueError):
                self.read()

    def test_plans_track_new_source_without_changing_wpt_or_implying_execution(self):
        inventory = ('f'*40, 'a'*64, {url: {} for url in FILES}, {url: 'synthetic' for url in FILES})
        with patch('manual_wpt.inventory', return_value=inventory):
            before = cards(None, None, self.root)
            self.git('commit', '--allow-empty', '-qm', 'same tree, new commit')
            after = cards(None, None, self.root)
        self.assertEqual(set(after), {'node-color', 'native-color', 'node-local', 'native-local'})
        for name, card in after.items():
            self.assertEqual(before[name]['surf'], self.source)
            self.assertEqual(card['surf']['gitCommit'], self.git('rev-parse', 'HEAD'))
            self.assertNotEqual(card['surf']['gitCommit'], self.source['gitCommit'])
            self.assertEqual(card['surf']['gitTree'], self.source['gitTree'])
            self.assertEqual((card['wpt'], card['manifestSha256']), inventory[:2])
            self.assertEqual(dict(before[name], surf=card['surf']), card)
            result = audit(card, self.folder.with_name(name), self.root)
            self.assertEqual((result['execution'], result['state'], result['verdict']),
                             ('no-result', 'no-result', None))

    def test_source_follows_clean_checkout_and_rejects_stale_receipt(self):
        self.assertEqual(surf_source(self.root), self.source)
        self.capture()
        (self.root / 'src/ks_engine.goose').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'dirty'):
            surf_source(self.root)
        self.git('commit', '-qam', 'new source')
        current = surf_source(self.root)
        for field in ('gitCommit', 'gitTree'):
            self.assertNotEqual(current[field], self.source[field])
            self.assertEqual(current[field], self.git('rev-parse', 'HEAD' if field == 'gitCommit' else 'HEAD^{tree}'))
        with self.assertRaisesRegex(ValueError, 'changed Surf source'):
            self.read()
        self.card['surf'] = current
        with self.assertRaisesRegex(ValueError, 'changed source'):
            self.read()

    def test_wrong_host_source_or_build_cannot_supply_evidence(self):
        self.capture()
        for change in [dict(hostMode='native'), dict(gitCommit='c'*40), dict(gitTree='d'*40),
                       dict(hostSha256=digest(b'native')), dict(ksEngineSha256=digest(b'other'))]:
            self.write('attempt', dict(self.attempt, producer=dict(self.build, **change)))
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'producer differs'):
                self.read()

    def test_native_requires_matching_artifacts_even_with_review(self):
        self.folder = self.folder.with_name('native-local')
        self.card['host'] = 'native'
        self.capture()
        self.write('review', self.review)
        self.assertEqual(self.read()['producer'], self.build)
        library = self.root / 'out/engine.so'
        library.write_bytes(b'library')
        with self.assertRaisesRegex(ValueError, 'producer differs'):
            self.read()
        library.unlink()
        (self.root / 'out/ks-serve').write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'producer differs'):
            self.read()
        (self.root / 'out/ks-engine').unlink()
        with self.assertRaises(FileNotFoundError):
            self.read()

    def test_container_scrolling_and_capture_integrity(self):
        self.capture()
        frames = self.attempt['captures']
        for change in (dict(target='window'), dict(windowScroll=[0, 120]), dict(scrollTop=0),
                       dict(scrollTop=98), dict(viewport=[799, 600]), dict(sha256='0'*64)):
            after = dict(frames['after'], **change)
            self.write('attempt', dict(self.attempt, captures=dict(frames, after=after)))
            with self.assertRaises(ValueError):
                self.read()
        self.write('attempt', self.attempt)
        (self.folder / 'before.png').unlink()
        with self.assertRaises(FileNotFoundError):
            self.read()


if __name__ == '__main__':
    unittest.main()
