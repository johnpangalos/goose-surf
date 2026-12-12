"""Linux engine factory budgets, measured by an independent parent."""
import json
import os
from pathlib import Path
import resource
import socket
import subprocess
import tempfile
import time

engine = os.environ.get('KS_ENGINE', 'out/ks-engine')

def check(kind, busy=False):
    with tempfile.TemporaryDirectory() as root:
        path = str(Path(root) / 'page')
        env = {kind: '1'}
        with subprocess.Popen([engine, '--from', path, 'out/assets'], env=env,
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE) as factory:
            try:
                assert factory.stdout.read(1) == b'\n'
                with socket.socket(socket.AF_UNIX) as page:
                    page.settimeout(15)
                    page.connect(path)
                    start = time.monotonic()
                    with page.makefile('rb') as lines:
                        pid = json.loads(lines.readline())['pid']
                        if busy:
                            page.sendall((json.dumps(dict(t='commit', url='http://127.0.0.1/',
                                html='<p>ready</p>', metrics=dict(width=160, height=100))) + '\n').encode())
                            while 'idle' not in json.loads(lines.readline()):
                                pass
                            status = dict(line.split(':', 1) for line in Path(f'/proc/{pid}/status').read_text().splitlines())
                            assert int(status['NoNewPrivs']) == 1 and int(status['Seccomp']) == 2
                            assert resource.prlimit(pid, resource.RLIMIT_CPU) == (1, 1)
                            page.sendall((json.dumps(dict(t='cdp', id=1, method='Runtime.evaluate',
                                params=dict(expression='let n=0; for(let i=0;i<1000000000;i++) n += Math.sqrt(i)'))) + '\n').encode())
                        while lines.readline():
                            pass
                    elapsed = time.monotonic() - start
                    if kind.endswith('WALL_SECONDS'):
                        assert .85 < elapsed < 5
                    assert factory.poll() is None
                    print(kind, 'page exited after %.2f seconds, factory alive' % elapsed)
            finally:
                factory.stdin.close()
                factory.wait(timeout=5)

check('KS_PAGE_RSS_MIB')
check('KS_PAGE_WALL_SECONDS')
check('KS_PAGE_CPU_SECONDS', True)

# Build the engine entry point with headers that lack Landlock. It must
# terminate before calling main. The production binary has no test toggle.
with tempfile.TemporaryDirectory() as root:
    probe = str(Path(root) / 'no-landlock')
    source = '''#define _GNU_SOURCE
#include <sys/syscall.h>
#undef __NR_landlock_create_ruleset
#include "src/native/sandbox.c"
int main(void) { return 0; }
'''
    subprocess.run([os.environ.get('CC', 'cc'), '-x', 'c', '-', '-o', probe],
                   check=True, input=source, text=True)
    result = subprocess.run([probe, 'out/assets'], capture_output=True, text=True)
    assert result.returncode == 70 and 'Landlock required' in result.stderr, result
    print('Engine refused startup with no Landlock support')
