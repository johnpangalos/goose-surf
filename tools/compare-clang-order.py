"""Branch-only four-slot scheduling measurement. Never runs an alternative engine."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import time

script = Path(__file__).resolve()
clock = time.monotonic_ns

def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def unit(compiler, *flags):
    path = Path(flags[-1])
    start = clock()
    subprocess.run([compiler, *flags], check=True)
    ms = (clock() - start) // 1000000
    path.with_suffix('.ms').write_text(str(ms))

def schedule(binary, *cmd):
    assert cmd[:5] == ('xargs', '-P', '4', '-n', '1')
    assert cmd[5:] == ('clang', '-O2', '-w', '-fstack-protector-strong', '-fPIE', '-c')
    trial = os.environ['TRIAL']
    base = Path(os.environ['MEASUREMENTS'])
    manifest = Path('manifest.txt').read_text().splitlines()
    assert manifest == sys.stdin.read().splitlines()
    assert len(manifest) == len(set(manifest)) == {'ks-engine': 14, 'ks-serve': 10}[binary]
    assert all(Path(name).name == name and name.endswith('.c') and not name.startswith('-') for name in manifest)
    sources = {str(f): sha(f) for f in Path('.').rglob('*') if f.is_file()}
    order = manifest[:]
    if trial.startswith('B'):
        costs = json.loads((base / ('A1-' + binary)).read_text())['costs']
        assert set(costs) == set(order)
        order.sort(key=lambda name: -costs[name])
    print(trial, binary, 'dispatch', *order, flush=True)
    start = clock()
    subprocess.run([*cmd[:5], sys.executable, str(script), 'unit', *cmd[5:]],
                   input=''.join(name + '\n' for name in order), text=True, check=True)
    elapsed = (clock() - start) // 1000000
    costs = {f: int(Path(f).with_suffix('.ms').read_text()) for f in manifest}
    objects = {f: sha(Path(f).with_suffix('.o')) for f in manifest}
    print(trial, binary, 'compile_ms', elapsed, 'unit_ms', json.dumps(costs), flush=True)
    (base / (trial + '-' + binary)).write_text(json.dumps(
        dict(costs=costs, sources=sources, objects=objects, manifest=manifest, elapsed=elapsed)))

def run(root):
    source = root / 'source.tar'
    subprocess.run(['git', 'archive', 'HEAD', '-o', source], check=True)
    compiler = root / 'goose.tar.gz'
    subprocess.run(['curl', '--fail', '--silent', '--show-error', '--location', '-o', compiler,
                    'https://github.com/mewhhaha/goose-to-wasm/releases/download/v2026.6-1/goose-to-wasm-v2026.6-1-linux-x64.tar.gz'], check=True)
    # build.sh rechecks this release digest in each fresh directory.
    assert sha(compiler) == '1f2dcceaa84f865474ee9132c1b1c127cf4fa4c28247e99399d32848ccf148d6'
    samples = {}
    for trial in ('A1', 'B1'):
        cwd = root / 'checkout'
        cwd.mkdir()
        with tarfile.open(source) as archive:
            archive.extractall(cwd, filter='data')
        (cwd / 'toolchain').mkdir()
        (cwd / 'toolchain/goose.tar.gz').hardlink_to(compiler)
        # Interpose timing only around xargs in a scratch copy. mapfile and
        # the original manifest-order combine and final links are untouched.
        build = cwd / 'build.sh'
        text = build.read_text()
        needle = 'xargs -P 4 -n 1 "$cc"'
        assert text.count(needle) == 1
        build.write_text(text.replace(needle, 'python3 "$MEASURE_SCRIPT" schedule "$binary" ' + needle))
        env = {**os.environ, 'CC': 'clang', 'KS_SPLIT_BROWSER':'1', 'KS_BUILD_TIMINGS':'1',
               'TRIAL': trial, 'MEASUREMENTS': str(root), 'MEASURE_SCRIPT': str(script)}
        start = clock()
        subprocess.run(['bash','build.sh','--browser'], cwd=cwd, env=env, check=True, timeout=195)
        wall = (clock() - start) // 1000000
        outputs = {str(p.relative_to(cwd)): sha(p) for p in sorted((cwd / 'out').rglob('*')) if p.is_file()}
        assert {'out/ks-engine', 'out/ks-serve', 'out/assets/web.seal', 'out/assets/host.seal'} <= set(outputs)
        work = [json.loads((root / (trial + '-' + b)).read_text()) for b in ('ks-engine','ks-serve')]
        total = sum(w['elapsed'] for w in work)
        print('RESULT', trial, 'wall_ms', wall, 'compile_ms', total, 'outputs', len(outputs),
              outputs['out/ks-engine'], outputs['out/ks-serve'])
        samples[trial] = (wall, total, outputs, work)
        # Keep the next build at the same absolute path, with fresh inputs.
        cwd.rename(root / trial)
    _, _, reference, baseline = samples['A1']
    changed = False
    for trial, (_, _, files, work) in samples.items():
        diffs = sorted(k for k in set(files) | set(reference) if files.get(k) != reference.get(k))
        same_link = all(a['manifest'] == b['manifest'] for a,b in zip(baseline,work))
        same_objects = all(a['objects'] == b['objects'] for a,b in zip(baseline,work))
        for binary,left,right in zip(('ks-engine','ks-serve'),baseline,work):
            for field in ('sources','objects'):
                changed_names = sorted(k for k in set(left[field]) | set(right[field])
                                       if left[field].get(k) != right[field].get(k))
                print('DETAIL', trial, binary, field, 'changed', changed_names)
                changed |= bool(changed_names)
        print('PARITY', trial, 'link_order', same_link, 'objects', same_objects, 'changed_files', diffs)
        changed |= bool(diffs) or not same_link or not same_objects
    for a,b in [('A1','B1')]:
        print('DELTA', a, b, 'wall_ms_saved', samples[a][0] - samples[b][0],
              'compile_ms_saved', samples[a][1] - samples[b][1])
    if changed:
        raise SystemExit('Outputs or link order differed')

if __name__ == '__main__':
    if len(sys.argv) == 1:
        with tempfile.TemporaryDirectory() as temp:
            run(Path(temp))
    elif sys.argv[1] == 'unit':
        unit(*sys.argv[2:])
    elif sys.argv[1] == 'schedule':
        schedule(*sys.argv[2:])
    else:
        raise SystemExit(2)
