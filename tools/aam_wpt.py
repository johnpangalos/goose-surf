"""Inventory pinned accessibility mappings offline. Never import WPT or query a platform."""
import argparse
import ast
from collections import Counter
import json
import os
from pathlib import Path
import re
import subprocess

from manual_wpt import ROOT, digest, require

APIS = ('atspi', 'axapi', 'uia', 'ia2')
FILES = {'atspi': 300, 'axapi': 10, 'uia': 93, 'ia2': 2}
SOURCES = '5ff405a4a321a391b42b72e6da3f5197b13f45371c8663317dfcbbbb476048a9'
CANDIDATES = {
    '/core-aam/aamtests/role/button.py': '18181e6fe3beda5a69689d8780658b45f335b14fdd3eaf638c148f8edbda816f',
    '/core-aam/aamtests/attribute/aria_label.py': 'c1692219da85ad2cd128e6ac5907bb6b3c7d8096a701ae4117dcabad17ed02d6',
    '/core-aam/aamtests/attribute/aria_description.py': 'e0448c78db6e6f311c5c53dcd74115cd09a6860fa228e25103f52899f762b7ec',
}


def unique(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, 'duplicate manifest key ' + key)
        result[key] = value
    return result


def leaves(tree, prefix=''):
    require(isinstance(tree, dict) and tree, 'expected aamtest directory')
    for part, child in tree.items():
        require(re.fullmatch(r'[\w-]+(?:\.py)?', part), 'unexpected path component')
        url = prefix + '/' + part
        if isinstance(child, dict):
            yield from leaves(child, url)
        else:
            require(part.endswith('.py') and isinstance(child, list) and child[1:] == [[None, {}]]
                    and isinstance(child[0], str) and re.fullmatch('[0-9a-f]{40}', child[0]),
                    'unexpected aamtest leaf ' + url)
            yield url, child[0]


def manifest(raw, head, pin, baseline):
    require(head == pin == baseline['wpt'], 'WPT revision mismatch')
    require(digest(raw) == baseline['manifestSha256'], 'full manifest digest mismatch')
    data = json.loads(raw, object_pairs_hook=unique)
    require(data['version'] == 9 and data['url_base'] == '/', 'expected WPT v9 at /')
    return dict(leaves(data['items']['aamtest']))


def fixtures(data, url):
    # Include class methods (MathML link) but exclude commented-out porting examples.
    members = ast.parse(data, filename=url).body
    methods = [fn for cls in members if isinstance(cls, ast.ClassDef)
               and cls.name.startswith('Test') for fn in cls.body]
    found = set()
    for fn in members + methods:
        if isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)) and fn.name.startswith('test_'):
            args = {arg.arg for arg in fn.args.args}
            api = args.intersection(APIS)
            require(len(api) == 1 and {'inline', 'session'} <= args, 'unexpected fixtures ' + url)
            found.update(api)
    require(found, 'no platform fixtures ' + url)
    return [api for api in APIS if api in found]


def summarize(rows):
    checksums = ''.join(f"{row['sha256']}  {url}\n" for url, row in sorted(rows.items()))
    require(digest(checksums.encode()) == SOURCES, 'changed fixture set')
    require(all(rows[url]['sha256'] == sha for url, sha in CANDIDATES.items()), 'changed candidate')
    counts = Counter(api for row in rows.values() for api in row['fixtures'])
    require(len(rows) == 301 and counts == FILES, 'changed platform counts')
    return dict(urls=len(rows), byFixture=counts, sourcesSha256=SOURCES,
                executed={'node': 0, 'native': 0}, candidates=sorted(CANDIDATES), rows=rows)


def inventory(wpt, path):
    def git(*args):
        return subprocess.check_output(['git', '-C', wpt, *args],
                                       env=dict(os.environ, GIT_NO_LAZY_FETCH='1'))

    pin = json.loads((ROOT / 'test/scorecard-manifest.json').read_bytes())['revisions']['wpt']
    baseline = json.loads((ROOT / 'tools/wpt-shards-baseline.json').read_bytes())
    entries = manifest(path.read_bytes(), git('rev-parse', 'HEAD').decode().strip(), pin, baseline)
    paths = [url[1:] for url in entries]
    blobs = {}
    for line in git('ls-tree', '-rz', pin, '--', *paths).split(b'\0'):
        if line:
            meta, name = line.decode().split('\t')
            blobs['/' + name] = meta.split()[2]
    require(blobs == entries, 'manifest and Git blobs differ')
    rows = {}
    for url, blob in entries.items():
        data = (wpt / url[1:]).read_bytes()
        rows[url] = dict(blob=blob, sha256=digest(data), fixtures=fixtures(data, url))
    return dict(wpt=pin, manifestSha256=baseline['manifestSha256'], **summarize(rows))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--wpt', type=Path, required=True)
    parser.add_argument('--manifest', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(inventory(args.wpt, args.manifest), indent=2, sort_keys=True))
