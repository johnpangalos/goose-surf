#!/usr/bin/env python3
"""Compare a packed browser, a development tree and locally edited built-ins."""
import json
from pathlib import Path
import select
import shutil
import subprocess
import sys
import tempfile
import time

root = Path(__file__).resolve().parents[1]
assets = root / 'out/assets'
engine = root / 'out/ks-engine'
if not (assets / 'web.seal').exists():
    raise SystemExit('Build the browser with the optional embedded prelude first')

# Exercise identical startup state through both loaders, including state
# generated at launch and the built-ins used to create another window.
probe = """(() => {
  const iframe = document.createElement('iframe');
  document.body.append(iframe);
  const W = iframe.contentWindow;
  const report = [
    window.__localEdit || null,
    document.title,
    document.querySelectorAll('iframe').length,
    W.parent === window,
    W.document.createElement('p') instanceof W.HTMLElement,
    W.eval('[]') instanceof W.Array,
    !(W.eval('[]') instanceof Array),
    W.Array.prototype.slice.call([1]) instanceof W.Array,
    [...W.Array.from('ABC').entries()].map(v => v[1]).join(''),
    new W.URL('../b','https://fixture.invalid/a/').pathname,
    new W.TextDecoder().decode(new Uint8Array([0x61,0xc3,0xa9])),
    W.performance.timeOrigin,
    performance.timeOrigin
  ];
  iframe.remove();
  return report;
})()"""
commands = [
    dict(t='commit', url='https://fixture.invalid/', html='<!doctype html><title>Local page</title>',
         metrics=dict(width=320, height=180)),
    dict(t='cdp', id=1, method='Runtime.evaluate', params=dict(expression=probe, returnByValue=True))
]
payload = ''.join(json.dumps(command)+'\n' for command in commands).encode()


def check(directory, edited=False):
    before = time.time() * 1000
    run = subprocess.run([engine, directory], input=payload, capture_output=True, timeout=15, check=True)
    after = time.time() * 1000
    rows = [json.loads(line) for line in run.stdout.splitlines()]
    replies = [r for r in rows if r.get('id') == 1]
    assert len(replies) == 1, (run.stderr, rows[:3])
    values = replies[0]['result']['result']['value']
    assert values[:-2] == ['edited' if edited else None, 'Local page', 1, True, True, True, True, True, 'ABC', '/b', 'aé'], values
    assert before - 1 <= values[-2] <= after + 1, (before, values[-2], after)
    assert before - 1 <= values[-1] <= after + 1, (before, values[-1], after)


def pack(src, dest):
    subprocess.run([sys.executable, root / 'tools/pack-assets.py', src, dest], check=True)


host = root / 'out/ks-serve'
has_host = host.exists() and (assets / 'host.seal').exists()


def check_host(directory, edited=False):
    if not has_host:
        return
    command = [host, '--engine', engine, '--assets', directory, '--port', '0']
    proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        assert select.select([proc.stdout], [], [], 15)[0], 'Controller startup timed out'
        line = proc.stdout.readline()
    finally:
        proc.terminate()
        _, errors = proc.communicate(timeout=10)
    assert b'ws://127.0.0.1:' in line, (line, errors)
    assert (b'local controller edit' in errors) == edited, errors


with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    check(assets)
    check_host(assets)
    packed = tmp / 'packed'
    pack(assets, packed)
    assert not (packed / 'web.js.lz4').exists()
    check(packed)
    check_host(packed)
    if has_host:
        assert not (packed / 'host.js').exists()
        (packed / 'host.seal').write_bytes(bytes(32))
        failed = subprocess.run([host, '--engine', engine, '--assets', packed, '--port', '0'],
                                capture_output=True, timeout=10)
        assert not failed.stdout and b'host.seal' in failed.stderr, failed
    # A packed tree from another build without matching source must not
    # silently start a page with the wrong built-ins.
    (packed / 'web.seal').write_bytes(bytes(32))
    failed = subprocess.run([engine, packed], input=payload, capture_output=True, timeout=10)
    assert not failed.stdout and b'web.js' in failed.stderr, failed
    local = tmp / 'local'
    shutil.copytree(assets, local)
    with (local / 'web.js').open('ab') as source:
        source.write(b"\nglobalThis.__localEdit = 'edited';\n")
    check(local, edited=True)
    if has_host:
        with (local / 'host.js').open('ab') as source:
            source.write(b"\nconsole.log('local controller edit');\n")
        check_host(local, edited=True)
    custom = tmp / 'custom'
    pack(local, custom)
    assert (custom / 'web.js.lz4').exists()
    check(custom, edited=True)
    check_host(custom, edited=True)
print('Embedded and edited preludes agree on startup, child windows and the current clock')
