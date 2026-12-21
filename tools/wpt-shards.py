"""Plan and audit WPT TESTS files offline. Never invoke a browser or edit a ledger."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
HOSTS = {
    'node': {'KS_HOST': '', 'WPT_LOOPBACK_SITES': '0', 'origin': 'web-platform.test'},
    'native': {'KS_HOST': 'out/ks-serve', 'WPT_LOOPBACK_SITES': '1', 'origin': 'localhost'},
}


def encode(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + '\n').encode()


def digest(data):
    return sha256(data).hexdigest()


def setup():
    scorecard = ROOT / 'test/scorecard-manifest.json'
    manifest = json.loads(scorecard.read_bytes())
    suite = manifest['suites']['wpt']
    return {
        'wpt': manifest['revisions']['wpt'], 'upstream': manifest['revisions']['upstream'],
        'scorecardSha256': digest(scorecard.read_bytes()),
        'runnerSha256': digest((ROOT / 'test/wpt-suite.mjs').read_bytes()),
        'platform': 'ubuntu-24.04-x64', 'hosts': HOSTS,
        'env': {'KS_ENGINE_BACKEND': 'clang', 'ONCE': '1', 'VERIFY_MANIFEST': '1',
                'WORKERS': str(suite['defaultWorkers']), 'TIMEOUT': str(suite['defaultTimeoutMs'])},
    }


RUNNER = {'testharness', 'reftest', 'print-reftest', 'crashtest'}


def leaves(tree, path=''):
    if isinstance(tree, list):
        yield path, tree[1:]
    else:
        for name, child in tree.items():
            yield from leaves(child, path + '/' + name)


def global_for(source, url):
    # WPT v9 emits one wrapper URL per global. The source may declare several.
    path = re.split('[?#]', url, 1)[0]
    if source.endswith('.any.js'):
        if path.endswith('.any.html'):
            return 'window'
        if path.endswith('.any.js'):
            return 'jsshell'
        wrapper = path.rsplit('.any.', 1)[-1].removesuffix('.html')
        return {'worker': 'dedicatedworker', 'worker-module': 'dedicatedworker-module'}.get(wrapper, wrapper)
    if source.endswith('.worker.js'):
        return 'dedicatedworker'
    return 'window'


def check_totals(baseline, counts, areas, runner):
    fingerprint = digest(''.join(url + '\n' for url in sorted(runner)).encode())
    if fingerprint != baseline['runnerSha256']:
        raise ValueError('inventory URL fingerprint mismatch')
    if (digest(encode({'types': counts, 'areas': areas})) != baseline['countsSha256']
            or sum(row[0] for row in counts.values()) != baseline['sourceFiles']
            or sum(areas.values()) != baseline['allUrls'] or len(runner) != baseline['runnerUrls']):
        raise ValueError('inventory type or area counts differ')
    # These are missing historical receipts within the four-type runner set.
    missing = baseline['missingReceipts']
    node, native, neither = (missing[k] for k in ('node', 'native', 'either'))
    if not (0 <= neither <= min(node, native) and node + native - neither <= len(runner)):
        raise ValueError('inconsistent inventory host counts')


def load_cases(inventory, selection, pin):
    baseline = json.loads((ROOT / 'tools/wpt-shards-baseline.json').read_bytes())
    if baseline['wpt'] != pin:
        raise ValueError('inventory WPT revision mismatch')
    # Check the exact bytes we parse, including source ownership,
    # reference lists, flags and other execution metadata omitted from URLs.
    raw = inventory.read_bytes()
    if digest(raw) != baseline['manifestSha256']:
        raise ValueError('full WPT manifest digest mismatch')
    data = json.loads(raw)
    if data['version'] != 9 or data['url_base'] != '/':
        raise ValueError('expected root-relative WPT manifest v9')
    urls = json.loads(selection.read_bytes())
    if not isinstance(urls, list) or not urls or len(set(urls)) != len(urls):
        raise ValueError('expected a nonempty coverage list with unique URLs')
    wanted = set(urls)
    seen, runner, cases, counts, areas = set(), set(), {}, {}, Counter()
    for kind, tree in data['items'].items():
        sources = entries = 0
        for source, variants in leaves(tree):
            sources += 1
            if kind == 'support':
                continue
            for variant in variants:
                url = '/' + variant[0] if variant and variant[0] else source
                if url in seen:
                    raise ValueError(f'ambiguous inventory URL: {url}')
                seen.add(url)
                entries += 1
                if kind in RUNNER:
                    runner.add(url)
                area = '/'.join(url.split('/')[1:3 if url.startswith('/css/') else 2])
                areas[area] += 1
                if url not in wanted:
                    continue
                if not url.startswith(('/html/', '/css/', '/svg/')):
                    raise ValueError(f'outside the ordinary pilot: {url}')
                path = re.split('[?#]', url, 1)[0]
                protocol = next((p for p in ('h2', 'h3', 'https') if f'.{p}.' in path), 'http')
                cases[url] = {'type': kind, 'url': url, 'source': source, 'feature': area,
                              'global': global_for(source, url), 'protocol': protocol}
        counts[kind] = (sources, entries, entries)  # Duplicate URLs already rejected.
    missing = wanted - cases.keys()
    if missing:
        raise ValueError(f'absent from inventory: {sorted(missing)}')
    check_totals(baseline, counts, areas, runner)
    return [cases[url] for url in sorted(cases)], baseline


def defer(case, host):
    if case['type'] not in ('testharness', 'reftest'):
        return 'other test type'
    if case['global'] != 'window':
        return 'other global'
    # Match the actual routing decision in test/wpt-suite.mjs. Never rewrite a URL.
    route = 'https' if '.https.' in case['url'] else 'http'
    if case['protocol'] != route:
        return 'other protocol or routing'
    if route == 'https' and host == 'native':
        return 'native HTTPS unavailable'
    return None


def generate(inventory, selection, size):
    config = setup()
    cases, baseline = load_cases(inventory, selection, config['wpt'])
    files = {}
    plan = {'version': 1, 'setup': config, 'size': size, 'baseline': baseline,
            'coverageSha256': digest(encode(cases)), 'cases': cases, 'hosts': {}}
    for host in HOSTS:
        groups = defaultdict(list)
        deferred = {}
        for case in cases:
            reason = defer(case, host)
            if reason:
                deferred[case['url']] = reason
            else:
                key = tuple(case[k] for k in ('feature', 'type', 'global', 'protocol'))
                groups[key].append(case['url'])
        shards = []
        for key, urls in sorted(groups.items()):
            for start in range(0, len(urls), size):
                batch = urls[start:start + size]
                path = f'{host}-{len(shards):04}.json'
                files[path] = encode(batch)
                shards.append({'tests': path, 'sha256': digest(files[path]), 'count': len(batch),
                               'feature': key[0], 'type': key[1], 'global': key[2], 'protocol': key[3]})
        # Eligibility and prior coverage supply no results for this plan.
        plan['hosts'][host] = {
            'denominator': len(cases), 'outcomes': {'unrun': len(cases)},
            'deferred': deferred, 'shards': shards,
        }
    files['plan.json'] = encode(plan)
    return plan, files


def audit(directory, plan, files):
    actual = {path.name for path in directory.iterdir()}
    if actual != files.keys():
        raise ValueError(f'missing or extra files: {sorted(actual ^ files.keys())}')
    if (directory / 'plan.json').read_bytes() != files['plan.json']:
        raise ValueError('plan differs from pinned setup or coverage')
    expected = Counter(case['url'] for case in plan['cases'])
    for host, entry in plan['hosts'].items():
        seen = Counter(entry['deferred'].keys())
        for shard in entry['shards']:
            name = shard['tests']
            data = (directory / name).read_bytes()
            if data != files[name]:
                raise ValueError(f'{name}: changed URLs, order or shard allocation')
            seen.update(json.loads(data))
        if seen != expected:
            raise ValueError(f'{host}: gaps, duplicate URLs or out-of-scope URLs')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['plan', 'verify'])
    parser.add_argument('inventory', type=Path, help='pinned WPT v9 MANIFEST.json')
    parser.add_argument('selection', type=Path)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--size', type=int, default=25)
    args = parser.parse_args()
    if args.size < 1:
        parser.error('size must be positive')
    try:
        plan, files = generate(args.inventory, args.selection, args.size)
        if args.action == 'plan':
            args.directory.mkdir()
            for name, data in files.items():
                (args.directory / name).write_bytes(data)
        audit(args.directory, plan, files)
    except (ValueError, TypeError, KeyError, OSError) as error:
        parser.error(str(error))
    print('plan sha256', digest(files['plan.json']))
    print('historical inventory', plan['baseline'])
    for host, entry in plan['hosts'].items():
        print(host, 'selected', entry['denominator'], 'planned', sum(s['count'] for s in entry['shards']),
              'deferred', len(entry['deferred']), 'shards', len(entry['shards']),
              'unrun', entry['outcomes']['unrun'])


if __name__ == '__main__':
    main()
