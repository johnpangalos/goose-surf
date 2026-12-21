"""Join a pinned WPT print inventory to one historical print run, entirely offline."""
import argparse
from collections import Counter
from hashlib import sha256
from io import BytesIO
from itertools import zip_longest
import json
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
HOSTS = ('node', 'native', 'chromium')
FIXED = '/css/css-position/position-fixed-overflow-print.html'
# The reviewed sample at 187ddb19 was every page-range case plus eight controls.
CONTROLS = {
    FIXED,
    '/css/css-break/root-margin-001-print.html',
    '/css/css-page/root-element-display-none-print.html',
    '/css/printing/fragmented-inline-block-002-print.html',
    *('/infrastructure/reftest/reftest_' + name + '-print.html' for name in
      ('match', 'match_fail', 'mismatch-num-pages', 'mismatch_page_margins')),
}
# Workflow artifact SHA-256 -> (run, attempt, artifact). Never mix snapshots.
ARCHIVES = {
    '45a14f458dd86a9ababb993b3dd06145b4595924947528ba46de82621a5c9131': ('50855992946', '1', 17462566172),
    '3fd99eca6e70a4972ebdf999b1861c2d70aec20ad31d3a499a32febf3f2a85d9': ('50857734057', '1', 17462628430),
    '6969b248e2755d6cccdf601c68baa69b32d416095b5a0d0fe9d17b83dbeabba5': ('50858992006', '1', 17462248100),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def leaves(tree, prefix=''):
    for key, value in tree.items():
        path = prefix + '/' + key
        if isinstance(value, dict):
            yield from leaves(value, path)
        else:
            for variant, refs, meta in value[1:]:
                yield ('/' + variant if variant else path), refs, meta


def inventory(raw):
    baseline = json.loads((ROOT / 'tools/wpt-shards-baseline.json').read_bytes())
    pin = json.loads((ROOT / 'test/scorecard-manifest.json').read_bytes())['revisions']['wpt']
    require(pin == baseline['wpt'] and sha256(raw).hexdigest() == baseline['manifestSha256'],
            'WPT pin or manifest digest mismatch')

    def paths(name):
        lines = (ROOT / 'docs' / (name + '.tsv')).read_text().splitlines()
        return {line.split('\t')[0] for line in lines[1:]}

    historical = paths('fragmentation-print') | paths('print-page-checks')
    required = paths('rendering-checks') | {FIXED}
    data = json.loads(raw)
    require(data['version'] == 9 and data['url_base'] == '/', 'expected root-relative WPT manifest v9')
    rows = {}
    for url, refs, meta in leaves(data['items']['print-reftest']):
        require(url not in rows, 'duplicate print URL')
        rows[url] = dict(url=url, refs=refs, meta=meta, required=url in required,
                         historical=url in historical, sample='page_ranges' in meta or url in CONTROLS,
                         receipts={})
    require(len(rows) == 456 and len(required & rows.keys()) == 17 and
            len(historical) == 250 and historical <= rows.keys(), 'review changed print lists')
    return pin, rows


def verify_pages(archive, prefix, document):
    require(sha256(archive.read(prefix + '.pdf')).hexdigest() == document['pdf'], 'PDF mismatch')
    pages = document.get('pages')
    require(isinstance(pages, list) and pages, 'empty PDF receipt')
    paths = [prefix + '-' + str(i+1).zfill(len(str(len(pages)))) + '.ppm' for i in range(len(pages))]
    rasters = [n for n in archive.namelist() if n.startswith(prefix + '-') and n.endswith('.ppm')]
    require(sorted(rasters) == paths, 'missing or extra page raster')
    for number, (page, path) in enumerate(zip(pages, paths), 1):
        require(isinstance(page, dict) and all(type(page.get(k)) is int and page[k] > 0
                for k in ('number', 'width', 'height')), 'invalid page metadata')
        header, size, maximum, rgb = archive.read(path).split(b'\n', 3)
        require(header == b'P6' and maximum == b'255' and page['number'] == number and
                list(map(int, size.split())) == [page['width'], page['height']] and
                len(rgb) == 3 * page['width'] * page['height'] and
                sha256(rgb).hexdigest() == page.get('rgb'), 'page order, dimensions or pixels differ')
    return len(pages)


def verify_pairs(row, counts, pairs):
    # The pinned sample selects single pages and closed ranges. Audit
    # the indices on each side without inferring a verdict from the pixels.
    ranges = row['meta'].get('page_ranges', {})
    selected = []
    for url, count in zip((row['url'], row['refs'][0][0]), counts):
        spans = ranges.get(url, [[1, count]])
        require(all(1 <= span[0] <= span[-1] <= count for span in spans), 'missing selected page')
        selected.append([n for n in range(1, count+1) if any(s[0] <= n <= s[-1] for s in spans)])
    require(isinstance(pairs, list) and all(isinstance(p, dict) and
            {'testPage', 'refPage', 'difference'} <= p.keys() for p in pairs), 'missing pair metadata')
    require([(p['testPage'], p['refPage']) for p in pairs] == list(zip_longest(*selected)),
            'incomplete or reordered page pairs')


def attach(raw, pin, rows):
    digest = sha256(raw).hexdigest()
    require(digest in ARCHIVES, 'unknown or changed print archive')
    run, attempt, artifact = ARCHIVES[digest]
    snapshot = dict(run=run, attempt=attempt, artifact=artifact, sha256=digest, builds={})
    with ZipFile(BytesIO(raw)) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)), 'duplicate archive entry')
        for host in HOSTS:
            filename, = [n for n in names if n.startswith('print-wpt-' + host + '-') and n.endswith('/results.json')]
            result = json.loads(archive.read(filename))
            require((result['pin'], result['mode'], result['run'], result['attempt']) ==
                    (pin, host, run, attempt), 'receipt identity mismatch')
            for key in ('tree', 'commit', 'dpi', 'paper'):
                require(snapshot.setdefault(key, result[key]) == result[key], 'mixed print runs')
            snapshot['builds'][host] = result['build']
            for index, receipt in enumerate(result['results']):
                row = rows[receipt['url']]
                require(host not in row['receipts'] and row['refs'] == receipt['refs'] and
                        row['meta'] == receipt['meta'], 'duplicate or changed comparison')
                prefix = filename.rsplit('/', 1)[0] + '/' + str(index)
                counts = [verify_pages(archive, prefix + '-' + side, receipt[side]) for side in ('test', 'ref')]
                verify_pairs(row, counts, receipt.get('pairs'))
                row['receipts'][host] = dict(status=receipt['status'], pages=counts, pairs=receipt['pairs'])
    covered = {url for url, row in rows.items() if row['receipts']}
    require(len(covered) == 22 and covered == {url for url, row in rows.items() if row['sample']}
            and all(set(rows[url]['receipts']) == set(HOSTS) for url in covered),
            'incomplete print sample')
    return snapshot


def report(manifest, archive=None):
    pin, rows = inventory(manifest)
    snapshot = attach(archive, pin, rows) if archive is not None else None
    for row in rows.values():
        row['evidence'] = ('receipt' if row['receipts'] else 'sample-list' if row['sample']
                           else 'required-list' if row['required']
                           else 'historical-list' if row['historical'] else 'no-record')
    totals = Counter(row['evidence'] for row in rows.values())
    return dict(version=1, pin=pin, manifestSha256=sha256(manifest).hexdigest(), snapshot=snapshot,
                totals=totals, rows=[rows[url] for url in sorted(rows)])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path)
    parser.add_argument('--archive', type=Path)
    args = parser.parse_args()
    output = report(args.manifest.read_bytes(), args.archive.read_bytes() if args.archive else None)
    print(json.dumps(output, sort_keys=True, indent=2))
