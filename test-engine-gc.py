#!/usr/bin/env python3
"""Exercise collection between page commands, including CDP-only roots."""
import json
from pathlib import Path
import subprocess
import sys
import time

root = Path(__file__).resolve().parent
engine = sys.argv[1] if len(sys.argv) > 1 else root / 'out/ks-engine'
setup = """
(() => {
  const cyclic = {value: 42, a:1, b:2, c:3, d:4, e:5, f:6, g:7};
  delete cyclic.d;
  cyclic.self = cyclic;
  const list = [cyclic,,cyclic];
  const map = new Map([[cyclic, {value: 'mapped'}]]);
  const closure = () => list;
  const gen = (function*() { const local = {n: 25}; yield 1; yield local; })();
  gen.next();
  const proxy = new Proxy({value: 38}, {});
  window.check = () => {
    const a = closure();
    a.push(2);
    return [a[2].self.value, 1 in a, a[3], Object.keys(a[0]).join(','),
            map.get(a[2]).value, gen.next().value.n, proxy.value, document.title];
  };
  return {get secret() {return this.items[0].x}, items:[{x:101}]};
})()
"""
churn = """(() => {
  let sum = 0;
  for (let i = 0; i < 4000; i++) {
    const o = {x:i, y:2};
    o.self = o;
    sum += o.x + o.y;
  }
  return sum;
})()"""


def exchange(page, **message):
    page.stdin.write(json.dumps(message, separators=(',', ':')) + '\n')
    page.stdin.flush()
    reply = None
    for line in page.stdout:
        event = json.loads(line)
        if 'idle' in event:
            return reply
        if 'id' in event:
            assert event['id'] == message['id'] and 'result' in event, event
            assert 'exceptionDetails' not in event['result'], event
            reply = event['result']['result']
    raise RuntimeError(f'engine stopped with status {page.wait()}')


def rss_kib(page):
    status = Path(f'/proc/{page.pid}/status').read_text()
    return int(status.split('VmRSS:')[1].split()[0])


with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html><title>preserved</title>', metrics={'width': 640, 'height': 480})
    remote = exchange(page, t='cdp', id=1, method='Runtime.evaluate', params={'expression':setup})
    samples = [rss_kib(page)]
    start = time.monotonic()
    for i in range(60):
        result = exchange(page, t='cdp', id=i+2, method='Runtime.evaluate',
                          params={'expression':churn, 'returnByValue':True})
        assert result['value'] == 8006000, result
        if i % 10 == 9:
            samples.append(rss_kib(page))
    elapsed = time.monotonic() - start
    check = exchange(page, t='cdp', id=62, method='Runtime.evaluate',
                     params={'expression':'check()', 'returnByValue':True})
    assert check['value'] == [42, False, 2, 'value,a,b,c,e,f,g,self', 'mapped', 25, 38, 'preserved'], check
    secret = exchange(page, t='cdp', id=63, method='Runtime.callFunctionOn',
                      params={'objectId':remote['objectId'], 'returnByValue':True,
                              'functionDeclaration':'function(){ return this.secret; }'})
    assert secret['value'] == 101, secret
    print(f'240,000 cyclic objects in {elapsed*1000:.1f} ms, RSS (KiB) every ten batches: {samples}')
    if len(sys.argv) == 1:
        assert max(samples[2:]) - min(samples[2:]) < 8 * 1024, 'heap continued growing after warmup'
