"""Run the standard trusted-local checks with only the packed browser in out/."""
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

from engine_layout import engine_files


def run(*args, **options):
    subprocess.run(args, check=True, **options)


def versions(platform):
    expected = {
        'ubuntu-24.04-x64': ('3.4.', '74.', '3.'),
        'linux-x64': ('3.8.', '78.', '4.'),
    }[platform]
    for pkg, prefix in zip(('libsoup-3.0', 'icu-uc', 'openssl'), expected):
        version = subprocess.check_output(['pkg-config', '--modversion', pkg], text=True).strip()
        print(platform, pkg, version)
        if not version.startswith(prefix):
            raise SystemExit(f'{platform} requires {pkg} {prefix}x')


def check(root, backend):
    runtime = root / 'out'
    run(sys.executable, '-B', 'tools/pack-assets.py', '--runtime', 'out', runtime)
    run(sys.executable, '-B', 'tools/engine_layout.py', runtime, backend)
    for file in engine_files(runtime):
        if file.read_bytes() != (Path('out') / file.name).read_bytes():
            raise SystemExit(f'{file.name} changed during packing')
    shutil.copytree('tools', root / 'tools')
    with (root / 'SHA256SUMS').open('w') as manifest:
        for file in sorted(runtime.rglob('*')):
            if file.is_file():
                digest = hashlib.sha256(file.read_bytes()).hexdigest()
                manifest.write(f'{digest}  {file.relative_to(root)}\n')
                if file.parent == runtime:
                    print('packed', file.name, file.stat().st_size, digest)
    run('bash', 'tools/check-runtime', cwd=root)
    run('node', Path('examples/screenshot.mjs').resolve(), cwd=root, timeout=60)
    print('screenshot', hashlib.sha256((runtime / 'first.png').read_bytes()).hexdigest())

    # Use the existing Node defaults relative to host/, without the build tree,
    # uncompressed JavaScript, or the development-only Node extension.
    for folder in ('host', 'test', 'fonts'):
        shutil.copytree(folder, root / folder)
    # The test runner imports scene-stream.mjs, which needs this client outside out/.
    (root / 'examples').mkdir()
    shutil.copy('examples/scene-client.mjs', root / 'examples')
    workflow = Path('.github/workflows/browser-regressions.yml').read_text()
    selections = re.findall(r'^        run: node test/playwright-features\.mjs ([a-zA-Z0-9 ]+)$',
                            workflow, re.M)
    if len(selections) != 2 or selections[0] != selections[1]:
        raise SystemExit('Expected the same standard selection for both hosts')
    cases = selections[0].split()
    if len(set(cases)) != len(cases) or len(cases) < 56:
        raise SystemExit('Incomplete browser selection')
    env = dict(os.environ, KITESURF_TEST_DEPS=str(Path('examples').resolve()))
    env.pop('KS_HOST', None)
    failed = []
    for host, flags in [('node', ['--node']), ('native', [])]:
        if host == 'native':
            env['KS_HOST'] = 'out/ks-serve'
        run('node', 'test/target-start.mjs', *flags, cwd=root, env=env, timeout=25)
        result = subprocess.run(['node', 'test/playwright-features.mjs', *cases], cwd=root,
                                env=env, text=True, stdout=subprocess.PIPE, timeout=120)
        passed = re.findall(r'^ok +(\w+) ', result.stdout, re.M)
        print(host, 'passed', len(passed), 'of', len(cases))
        if result.returncode or sorted(passed) != sorted(cases):
            failed.append((host, sorted(set(cases) - set(passed))))
    if failed:
        raise SystemExit(f'Packaged regressions: {failed}')
    run('node', 'test/native-limits.mjs', cwd=root, env=env, timeout=120)
    run('node', 'test/worker-lifetime.mjs', cwd=root, env=env, timeout=120)


if __name__ == '__main__':
    versions(sys.argv[1])
    with tempfile.TemporaryDirectory() as directory:
        check(Path(directory), os.environ['KS_ENGINE_BACKEND'])
