"""Offline cards for two human WPT checks. Nothing here renders or judges pixels."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import struct
import subprocess

ROOT = Path(__file__).resolve().parents[1]
COLOR = '/css/CSS2/colors/color-applies-to-010.xht'
LOCAL = '/css/css-backgrounds/background-attachment-local.html'
CAT = '/css/css-backgrounds/support/cat.png'
FILES = {
    COLOR: ('visual', 'application/xhtml+xml', '3f2606594d67d8892412c35bb09f6951d136ce420897da437bb10dbf40298427'),
    LOCAL: ('manual', 'text/html', '3bb4bfef6833af2310890e781b05bf35107d34230101ae95231f1dd2ceb7d103'),
    CAT: ('support', 'image/png', '18ca1a3f23c106c4b31f0faec34a24cb17d4f2cb31abd1a51df814ba3f58ed7d'),
}
CASES = {
    'color': (COLOR, ('greenText', 'greenBulletOnLeft'), ('view',)),
    'local': (LOCAL, ('catVisibleBefore', 'catScrolledOut'), ('before', 'after')),
}


def require(ok, why):
    if not ok:
        raise ValueError(why)


def digest(data):
    return sha256(data).hexdigest()


def surf_source(root):
    def git(*args):
        return subprocess.check_output(['git', '-C', root, *args], text=True).strip()

    require(Path(git('rev-parse', '--show-toplevel')).resolve() == root.resolve(), 'expected Surf root')
    commit, tree = git('rev-parse', 'HEAD^{commit}', 'HEAD^{tree}').splitlines()
    git('ls-files', '--error-unmatch', 'src/ks_engine.goose', 'host/ks-serve.mjs')
    require(not git('status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none')
            and git('rev-parse', 'HEAD') == commit, 'Surf checkout changed or dirty')
    return dict(gitCommit=commit, gitTree=tree)


def producer(root, host):
    # Same build identifiers as test/manifest.mjs, plus the source tree.
    entry = {'node': 'host/ks-serve.mjs', 'native': 'out/ks-serve'}[host]
    record = dict(surf_source(root), hostMode=host, hostSha256=digest((root / entry).read_bytes()),
                  ksEngineSha256=digest((root / 'out/ks-engine').read_bytes()))
    library = root / 'out/engine.so'
    if library.exists():
        record['ksEngineLibrarySha256'] = digest(library.read_bytes())
    return record


def inventory(wpt, manifest):
    baseline = json.loads((ROOT / 'tools/wpt-shards-baseline.json').read_bytes())
    pin = json.loads((ROOT / 'test/scorecard-manifest.json').read_bytes())['revisions']['wpt']
    head = subprocess.check_output(['git', '-C', wpt, 'rev-parse', 'HEAD'], text=True).strip()
    raw = manifest.read_bytes()
    require(pin == head == baseline['wpt'] and digest(raw) == baseline['manifestSha256'], 'WPT identity')
    items = json.loads(raw)['items']
    files, criteria = {}, {}
    for url, (kind, mime, expected) in FILES.items():
        leaf = items[kind]
        for part in url[1:].split('/'):
            leaf = leaf[part]
        data = (wpt / url[1:]).read_bytes()
        blob = subprocess.check_output(['git', '-C', wpt, 'rev-parse', 'HEAD:' + url[1:]], text=True).strip()
        require(blob == leaf[0] and digest(data) == expected, 'changed fixture ' + url)
        files[url] = dict(sha256=expected, blob=leaf[0], mime=mime, status=200)
        if kind != 'support':
            require(leaf[1:] == [[None, {}]], 'unexpected WPT variant')
            criteria[url] = ' '.join(re.search(r'<p>(.*?)</p>', data.decode(), re.S)[1].split())
    return pin, baseline['manifestSha256'], files, criteria


def cards(wpt, manifest, surf=ROOT):
    source = surf_source(surf)
    pin, manifest_sha, files, criteria = inventory(wpt, manifest)
    result = {}
    for host in ('node', 'native'):
        for name, (url, checks, frames) in CASES.items():
            urls = [url, CAT] if url == LOCAL else [url]
            result[host + '-' + name] = dict(
                host=host, surf=source, wpt=pin,
                manifestSha256=manifest_sha, url=url, kind=FILES[url][0],
                criterion=criteria[url], checks=list(checks), frames=list(frames),
                expectedResponses={u: files[u] for u in urls})
    return result


def fields(obj, expected):
    require(type(obj) is dict and set(obj) == set(expected), 'missing or unexpected fields')


def text(value):
    return isinstance(value, str) and bool(value.strip())


def audit(card, folder, surf=ROOT):
    result = dict(card=card, execution='no-result', state='no-result', verdict=None)
    if not folder.exists():
        return result
    raw = (folder / 'attempt.json').read_bytes()
    attempt = json.loads(raw)
    require(attempt['card'] == card, 'changed source, fixture, criteria or host')
    review = folder / 'review.json'
    if attempt['execution'] == 'blocked':
        fields(attempt, ['card', 'execution', 'reason'])
        require(text(attempt['reason']) and not review.exists(), 'invalid blocked record')
        return dict(result, execution='blocked', state='blocked', reason=attempt['reason'])

    fields(attempt, ['card', 'execution', 'producer', 'responses', 'captures'])
    require(attempt['execution'] == 'executed', 'unknown execution')
    build = producer(surf, card['host'])
    require(card['surf'] == {k: build[k] for k in ('gitCommit', 'gitTree')}, 'changed Surf source')
    require(attempt['producer'] == build, 'producer differs from selected host or source')
    require(attempt['responses'] == card['expectedResponses'], 'missing or changed resource')
    frames = attempt['captures']
    fields(frames, card['frames'])
    manual = card['kind'] == 'manual'
    for name in card['frames']:
        f = frames[name]
        fields(f, ['sha256', 'viewport', 'windowScroll'] + (['target', 'scrollTop'] if manual else []))
        image = (folder / (name + '.png')).read_bytes()
        require(digest(image) == f['sha256'] and image.startswith(b'\x89PNG\r\n\x1a\n\0\0\0\rIHDR')
                and image.endswith(b'IEND\xaeB`\x82') and b'IDAT' in image, 'missing or changed PNG')
        sizes = list(struct.unpack('>II', image[16:24]))
        require(min(sizes) > 0 and sizes == f['viewport'] and f['windowScroll'] == [0, 0], 'viewport')
        if manual:
            require(f['target'] == '#test-container' and type(f['scrollTop']) is int, 'scroll target')
    if manual:
        a, b = frames['before'], frames['after']
        require(a['viewport'] == b['viewport'] and a['scrollTop'] == 0 and b['scrollTop'] >= 99,
                'need a stable viewport and a container scroll of at least the cat image height')
    result.update(execution='executed', state='manual-required', attemptSha256=digest(raw), producer=build)
    if not review.exists():
        return result
    evidence = review.read_bytes()
    r = json.loads(evidence)
    fields(r, ['attemptSha256', 'reviewer', 'observations', 'verdict', 'kind'])
    require(r['kind'] == 'human' and r['attemptSha256'] == digest(raw) and text(r['reviewer']),
            'missing or stale human review')
    fields(r['observations'], card['checks'])
    for obs in r['observations'].values():
        fields(obs, ['met', 'note'])
        require(type(obs['met']) is bool and text(obs['note']), 'missing human observation')
    if manual:
        require(r['verdict'] != 'PASS' or a['sha256'] != b['sha256'], 'same frame cannot show removal')
        require(r['observations']['catVisibleBefore']['met'], 'block if image never visible')
    require(r['verdict'] in ('PASS', 'FAIL') and
            (r['verdict'] == 'PASS') == all(o['met'] for o in r['observations'].values()),
            'explicit verdict inconsistent with review')
    return dict(result, state='reviewed', reviewer=r['reviewer'], reviewSha256=digest(evidence),
                verdict=r['verdict'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('wpt', 'manifest', 'receipts'):
        parser.add_argument(name, type=Path)
    parser.add_argument('--surf', type=Path, default=ROOT, help='clean Surf source and build checkout')
    args = parser.parse_args()
    expected = cards(args.wpt, args.manifest, args.surf)
    if args.receipts.exists():
        require(all(f.name in expected for f in args.receipts.iterdir()), 'unknown receipt')
    print(json.dumps({key: audit(card, args.receipts / key, args.surf) for key, card in expected.items()}, indent=2))
