#!/usr/bin/env python3
"""Exercise collection during and between page commands, including CDP-only roots."""
import json
from pathlib import Path
import subprocess
import sys
import time

root = Path(__file__).resolve().parent
engine = sys.argv[1] if len(sys.argv) > 1 else root / 'out/ks-engine'
setup = """
let stable = {value: 20};
(() => {
  // Put an unreachable environment before every retained scope, forcing
  // both the frame and the catch handler to move on the next collection.
  const make = x => () => x;
  for (let i=0; i<150; i++) make(i);
  const saved = make({value: 22});
  window.resume = (function*() {
    try { yield 'paused'; } catch (e) { yield stable.value + saved().value + e; }
  })();
  resume.next();
  window.after = async () => {
    const local = {n:12};
    await new Promise(resolve => window.finish = resolve);
    window.answer = local.n + saved().value;
  };
  after();
  const cyclic = {value: 42, a:1, b:2, c:3, d:4, e:5, f:6, g:7};
  delete cyclic.d;
  cyclic.self = cyclic;
  // Keep the head of an indexed property list, then append across a gap
  // left by dead indexed objects. Their keys must die with their owners.
  const token = Symbol('tail');
  for (let i=0; i<512; i++) {
    const dead = {a:1,b:2,c:3,d:4,e:5,f:6,g:7,formerOwner:i};
    dead.self = dead;
  }
  cyclic[token] = 19;
  window.checkIndex = () => {
    for (let i=0; i<4000; i++) {
      const fresh = {a:1,b:2,c:3,d:4,e:5,f:6,g:7};
      if (Object.hasOwn(fresh, 'formerOwner')) return false;
    }
    const tail = cyclic[token];
    delete cyclic[token];
    return [cyclic.value, tail, token in cyclic, cyclic.self === cyclic];
  };
  const list = [cyclic,,cyclic];
  const map = new Map([[cyclic, {value: 'mapped'}]]);
  // Walk past deleted entries even when collection moves the cursor.
  // An exhausted cursor stays exhausted, one on a cleared set can see adds.
  const changing = new Map([['a',1], ['b',2], ['c',3]]);
  const entries = changing.entries();
  entries.next(); entries.next();
  changing.delete('b');
  const cleared = new Set([1, 2]);
  const pending = cleared.values();
  pending.next();
  cleared.clear();
  const exhausted = cleared.values();
  exhausted.next();
  window.resumeCollections = () => {
    changing.set('b', 4);
    cleared.add(9);
    return [entries.next().value, entries.next().value, pending.next().value,
            exhausted.next().done, changing.get('a'), changing.get('b')];
  };
  const closure = () => list;
  // Each iterator is the only remaining handle to its target. Suspend
  // with a partially consumed cursor, then resume after several collections.
  const values = [{n: 1}, {n: 42}].values();
  const keys = new Map([[{n: 3}, 0], [{n: 21}, 1]]).keys();
  const letters = 'a🪿'[Symbol.iterator]();
  const matches = 'a1b22'.matchAll(/[0-9]+/g);
  const props = (function*() { for (const k in {a:1, b:2}) yield k; })();
  values.next(); keys.next(); letters.next(); matches.next(); props.next();
  window.iterate = () => [values.next().value.n, keys.next().value.n, letters.next().value,
                         matches.next().value[0], props.next().value];
  const gen = (function*() { const local = {n: 25}; yield 1; yield local; })();
  gen.next();
  const proxy = new Proxy({value: 38}, {});
  window.check = () => {
    const a = closure();
    a.push(2);
    return [a[2].self.value, 1 in a, a[3], Object.keys(a[0]).join(','),
            map.get(a[2]).value, gen.next().value.n, proxy.value, document.title];
  };
  // Leave holes before both halves of a retained accessor descriptor.
  for (let i=0; i<128; ++i) Object.defineProperty({}, 'gap', {get: () => i});
  return {get secret() {return this.items[0].x}, set secret(x) {this.items[0].x=x}, items:[{x:101}]};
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
            if message.get('method') == 'Runtime.getHeapUsage':
                reply = event['result']
            elif message.get('method') == 'HeapProfiler.collectGarbage':
                assert event['result'] == {}, event
            else:
                reply = event['result']['result']
    raise RuntimeError(f'engine stopped with status {page.wait()}')


def rss_kib(page):
    status = Path(f'/proc/{page.pid}/status').read_text()
    return int(status.split('VmRSS:')[1].split()[0])


# Bundled scripts put many sibling closures under one large scope. A
# separate copy of the outer bindings for every closure cost over 60 MiB
# here, even though the entire input fits in 60 KiB.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html><body>', metrics={'width': 640, 'height': 480})
    count = 2000
    values = ','.join(f'x{i}={i}' for i in range(count))
    readers = ','.join(f'()=>x{i}' for i in range(count))
    source = f'window.readers=(()=>{{let {values};return [{readers}]}})();readers.length'
    start = rss_kib(page)
    result = exchange(page, t='cdp', id=1, method='Runtime.evaluate', params={'expression':source})
    assert result['value'] == count, result
    growth = rss_kib(page) - start
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage', params={})
    result = exchange(page, t='cdp', id=3, method='Runtime.evaluate',
                      params={'expression':'readers.every((f,i)=>f()===i)'})
    assert result['value'] is True, result
    print('2,000 sibling closures, RSS growth (KiB)', growth)
    assert growth < 24 * 1024, growth
    page.stdin.close()
    assert page.wait(timeout=5) == 0


# A script can touch many empty documents before yielding to the host.
# Setting up all browser interfaces from scratch for each one used to
# exhaust the default page limit during the URL parser suite.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html><body>', metrics={'width': 640, 'height': 480})
    start = time.monotonic()
    result = exchange(page, t='cdp', id=1, method='Runtime.evaluate', params={'expression':"""
      (() => {
        let count = 0;
        for (let i=0; i<72; i++) {
          const frame = document.body.appendChild(document.createElement('iframe'));
          const w = frame.contentWindow;
          if (w.document.body && w.document.defaultView === w && !w.document.hasFocus()) count++;
          frame.remove();
        }
        return count;
      })()
    """, 'returnByValue':True})
    script_end = time.monotonic()
    follow = exchange(page, t='cdp', id=2, method='Runtime.evaluate',
                      params={'expression':'document.body.children.length','returnByValue':True})
    read_end = time.monotonic()
    assert result['value'] == 72 and follow['value'] == 0, (result, follow)
    status = Path(f'/proc/{page.pid}/status').read_text()
    peak = int(status.split('VmHWM:')[1].split()[0])
    print('72 child documents in one script, peak RSS (KiB)', peak,
          'final RSS (KiB)', rss_kib(page), 'script (ms)', round((script_end-start)*1000, 3),
          'through next read (ms)', round((read_end-start)*1000, 3))
    if len(sys.argv) == 1:
        assert peak < 96 * 1024, 'synchronous frame creation used too much memory'
    page.stdin.close()
    assert page.wait(timeout=10) == 0


# The receiver, stack operands, catch and finally blocks must stay valid
# across frame churn. The caller also keeps a suspended generator and
# the first detached document while all later documents become garbage.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html><body>', metrics={'width': 640, 'height': 480})
    receiver = exchange(page, t='cdp', id=1, method='Runtime.evaluate',
                        params={'expression':'({token: 7})'})
    result = exchange(page, t='cdp', id=2, method='Runtime.callFunctionOn', params={
        'objectId':receiver['objectId'], 'arguments':[{'value':{'count':72}}],
        'returnByValue':True, 'awaitPromise':True, 'functionDeclaration':"""
        function (options) {
          const saved = [], token = this;
          const paused = (function*() {
            try { yield 1; } catch (e) { yield e === token; }
          })();
          paused.next();
          const then = Promise.resolve(token).then(x => x.token);
          const bytes = new Uint8Array(new WebAssembly.Memory({initial:1}).buffer);
          bytes[65535] = 87;
          const context = document.createElement('canvas').getContext('2d');
          context.fillStyle = '#ab1122';
          context.fillRect(0,0,1,1);
          function Worker() {
            let removed;
            try {
              for (let i=0; i<options.count; i++) {
                const f = document.body.appendChild(document.createElement('iframe'));
                const d = f.contentDocument;
                d.body.textContent = String(i);
                if (i % 6 === 0) {
                  new WebAssembly.Memory({initial:1});
                  d.createElement('canvas').getContext('2d').fillRect(0,0,1,1);
                }
                if (!i) removed = d.body;
                if (i % 15 === 0) saved.push(() => i);
                f.remove();
              }
              this.doc = removed;
              throw token;
            } catch (e) {
              this.ok = e === token && new.target === Worker;
            } finally { this.done = true; }
          }
          function join(left, right) {
            return [left.n, right.doc.textContent, right.ok, right.done, saved.map(f => f())];
          }
          const results = join({n: this.token}, new Worker());
          results.push(paused.throw(token).value);
          results.push(bytes[65535], context.getImageData(0,0,1,1).data[0]);
          return then.then(value => [value, results]);
        }
    """})
    assert result['value'] == [7, [7, '0', True, True, [0,15,30,45,60], True, 87, 171]], result
    assert exchange(page, t='cdp', id=3, method='Runtime.callFunctionOn',
                    params={'objectId':receiver['objectId'], 'returnByValue':True,
                            'functionDeclaration':'function () { return this.token; }'})['value'] == 7
    page.stdin.close()
    assert page.wait(timeout=10) == 0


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
    tables = []
    for i in range(24):
        result = exchange(page, t='cdp', id=200+i, method='Runtime.evaluate',
                          params={'expression':"""(() => {
                            let total = 0;
                            for (let i=0; i<1000; i++) {
                              const map = new Map(), set = new Set();
                              map.set(set, map);
                              set.add(map);
                              map.set('point', {x:i});
                              total += map.get('point').x;
                            }
                            return total;
                          })()""", 'returnByValue':True})
        assert result['value'] == 499500, result
        if i % 4 == 3:
            tables.append(rss_kib(page))
    print('24,000 cyclic Map/Set pairs, RSS (KiB) every four batches', tables)
    if len(sys.argv) == 1:
        assert max(tables[1:]) - min(tables[1:]) < 8 * 1024, 'collection storage kept growing'
    scopes = []
    for i in range(40):
        result = exchange(page, t='cdp', id=100+i, method='Runtime.evaluate',
                          params={'expression':'''(() => {
                            let s=0;
                            for (let i=0; i<2000; i++) {
                              const f = (x => () => x)({x:i});
                              s += f().x;
                            }
                            return s;
                          })()''', 'returnByValue':True})
        assert result['value'] == 1999000, result
        if i % 10 == 9:
            scopes.append(rss_kib(page))
    exchange(page, t='cdp', id=141, method='Runtime.evaluate',
             params={'expression':'finish()','returnByValue':True})
    resumed = exchange(page, t='cdp', id=142, method='Runtime.evaluate',
                       params={'expression':'[resume.throw(7).value,answer]','returnByValue':True})
    assert resumed['value'] == [49,34], resumed
    print('80,000 temporary closures, RSS (KiB) every ten batches', scopes)
    if len(sys.argv) == 1:
        assert max(scopes) - min(scopes) < 8 * 1024, 'closure environments kept growing'
    check = exchange(page, t='cdp', id=62, method='Runtime.evaluate',
                     params={'expression':'check()', 'returnByValue':True})
    assert check['value'] == [42, False, 2, 'value,a,b,c,e,f,g,self', 'mapped', 25, 38, 'preserved'], check
    index = exchange(page, t='cdp', id=145, method='Runtime.evaluate',
                     params={'expression':'checkIndex()', 'returnByValue':True})
    assert index['value'] == [42, 19, False, True], index
    iterators = exchange(page, t='cdp', id=143, method='Runtime.evaluate',
                         params={'expression':'iterate()', 'returnByValue':True})
    assert iterators['value'] == [42, 21, '🪿', '22', 'b'], iterators
    resumed_maps = exchange(page, t='cdp', id=144, method='Runtime.evaluate',
                            params={'expression':'resumeCollections()', 'returnByValue':True})
    assert resumed_maps['value'] == [['c', 3], ['b', 4], 9, True, 1, 4], resumed_maps
    secret = exchange(page, t='cdp', id=63, method='Runtime.callFunctionOn',
                      params={'objectId':remote['objectId'], 'returnByValue':True,
                              'functionDeclaration':'function(){ const a = this.secret; this.secret = 42; return [a, this.secret]; }'})
    assert secret['value'] == [101, 42], secret
    print(f'240,000 cyclic objects in {elapsed*1000:.1f} ms, RSS (KiB) every ten batches: {samples}')
    if len(sys.argv) == 1:
        assert max(samples[2:]) - min(samples[2:]) < 8 * 1024, 'heap continued growing after warmup'
    # Slices alias backing storage. Preserve both ends of a string that
    # spans discarded blocks as well as native DOM and iterator references.
    exchange(page, t='cdp', id=150, method='Runtime.evaluate', params={'expression':"""
      (() => {
        const node = document.createElement('span');
        node.textContent = '反'.repeat(3072);
        const data = 'αβ'.repeat(10000);
        const keep = [data.slice(17, 66), data.slice(-48)];
        // Identical independently constructed ranges with live slices,
        // followed by appends on opposite sides after compaction.
        const first = 'π'.repeat(10000) + 'ab';
        const second = 'π'.repeat(10000) + 'ab';
        const edge = second.slice(-4);
        window.afterShare = () => [(first+'cd').slice(-5), ('xy'+second).slice(0,4), edge, first === second];
        const it = 'Ω'.repeat(10000)[Symbol.iterator]();
        window.kept = () => [node.textContent.length, node.textContent[512],
                             keep[0], keep[1], it.next().value];
      })()
    """})
    text_rss = []
    for i in range(40):
        result = exchange(page, t='cdp', id=i+151, method='Runtime.evaluate',
                          params={'expression':'''(() => {
                            let n=0;
                            for (let j=0; j<32; j++) n += String(j).repeat(10000).length;
                            return n;
                          })()''', 'returnByValue':True})
        assert result['value'] == 540000, result
        if i % 10 == 9:
            text_rss.append(rss_kib(page))
    kept = exchange(page, t='cdp', id=200, method='Runtime.evaluate',
                    params={'expression':'kept()', 'returnByValue':True})
    assert kept['value'] == [3072, '反', 'βα'*24+'β', 'αβ'*24, 'Ω'], kept
    shared = exchange(page, t='cdp', id=201, method='Runtime.evaluate',
                      params={'expression':'afterShare()', 'returnByValue':True})
    assert shared['value'] == ['πabcd','xyππ','ππab',True], shared
    print('21.6 million temporary UTF-16 units, RSS (KiB) every ten batches', text_rss)
    if len(sys.argv) == 1:
        assert max(text_rss) - min(text_rss) < 8 * 1024, 'temporary text kept growing'
    # Adjacent live short strings pin the boundary words of long ones.
    # Check exact ranges, including a slice surviving reuse of its source ID.
    exchange(page, t='cdp', id=501, method='Runtime.evaluate', params={'expression':"""
        window.liveSlice = 'β'.repeat(1025).slice(3, 92);
        window.decimal = '' + 73991;
        window.indexed = {['' + 73992]: 'key'};
        window.burst = () => {
          let count = 0;
          for (let i=0; i<4096; i++) {
            const s = ('' + (i + 70000)).padStart(513 + i % 7, '反');
            count += s.charCodeAt(127) === 21453;
          }
          return [count, liveSlice, decimal, indexed[73992], kept()[2]];
        };
    """})
    boundaries = []
    for i in range(24):
        result = exchange(page, t='cdp', id=502+i, method='Runtime.evaluate',
                          params={'expression':'burst()', 'returnByValue':True})
        assert result['value'] == [4096, 'β'*89, '73991', 'key', ('αβ'*50)[17:66]], result
        if i % 4 == 3:
            boundaries.append(rss_kib(page))
    print('98,304 padded results with unaligned lengths, RSS (KiB)', boundaries)
    if len(sys.argv) == 1:
        assert max(boundaries[1:]) - min(boundaries[1:]) < 4096, 'discarded padding accumulated'
    # Different wrappers and equal tails exercise both creation orders.
    # Keep an unequal string with the same suffix and a live interior slice.
    exchange(page, t='cdp', id=561, method='Runtime.evaluate', params={'expression':"""
      window.longValues = [];
      for (let i=0; i<180; ++i) {
        const part = String.fromCharCode(200+i).repeat(3800) + 'abcdefgh'.repeat(12);
        const outer = '[' + part + ']';
        longValues.push([part, outer, outer.slice(100,3000), '!' + outer.slice(1)]);
      }
    """})
    result = exchange(page, t='cdp', id=562, method='Runtime.evaluate',
                      params={'expression':"""
      longValues.every(([part, outer, middle, other],i) => {
        const expected = String.fromCharCode(200+i).repeat(3800) + 'abcdefgh'.repeat(12);
        return part===expected && outer==='['+expected+']' &&
          middle===expected.slice(99,2999) && other==='!'+expected+']';
      })
    """,'returnByValue':True})
    assert result['value'] is True, result
    exchange(page, t='cdp', id=563, method='Runtime.evaluate', params={'expression':'delete window.longValues'})
    # A small set of recurring CSS strings and numbers should level off.
    # Keep one concatenation live across BigInt conversion and collections.
    exchange(page, t='cdp', id=201, method='Runtime.evaluate', params={'expression':"""
      window.label = '反' + String(42) + 'Ω';
      window.loop = () => {
        let last;
        for (let i=0; i<5000; i++) {
          const x = i % 64;
          last = 'translateX(' + x + 'px)';
          if (i % 40 === 0 && String(BigInt(x) + 1n) !== String(x + 1)) throw Error('integer');
        }
        return [label, last];
      };
    """})
    repeated = []
    for i in range(32):
        result = exchange(page, t='cdp', id=202+i, method='Runtime.evaluate',
                          params={'expression':'loop()', 'returnByValue':True})
        assert result['value'] == ['反42Ω', 'translateX(7px)'], result
        if i % 8 == 7:
            repeated.append(rss_kib(page))
    print('160,000 recurring transforms, RSS (KiB) every eight batches', repeated)
    if len(sys.argv) == 1:
        assert max(repeated) - min(repeated) < 8 * 1024, 'recurring text kept growing'
    # Module imports an i32 -> i32 callback and exports a forwarding
    # function, one page of linear memory and a two-slot externref table.
    # Run last so a regression disabling collection cannot mask other cases.
    exchange(page, t='cdp', id=300, method='Runtime.evaluate', params={'expression':"""
      (() => {
        const module = new WebAssembly.Module(new Uint8Array([
          0,97,115,109,1,0,0,0,1,6,1,96,1,127,1,127,2,11,1,3,101,110,118,3,105,110,
          99,0,0,3,2,1,0,4,4,1,111,0,2,5,3,1,0,1,7,24,3,6,105,110,118,111,107,101,
          0,1,3,109,101,109,2,0,5,105,116,101,109,115,1,0,10,8,1,6,0,32,0,16,0,11
        ]));
        const inc = (delta => x => x + delta)(5);
        const {items, mem, invoke} = new WebAssembly.Instance(module, {env:{inc}}).exports;
        items.set(0, {n:37});
        items.set(1, 'λ'.repeat(4096));
        new Uint8Array(mem.buffer)[0] = 67;
        window.wasmCheck = () => [invoke(items.get(0).n), items.get(1).length,
                                  new Uint8Array(mem.buffer)[0]];
      })()
    """})
    wasm_rss = []
    for i in range(32):
        result = exchange(page, t='cdp', id=301+i, method='Runtime.evaluate',
                          params={'expression':churn, 'returnByValue':True})
        assert result['value'] == 8006000, result
        if i % 8 == 7:
            wasm_rss.append(rss_kib(page))
    result = exchange(page, t='cdp', id=340, method='Runtime.evaluate',
                      params={'expression':'wasmCheck()', 'returnByValue':True})
    assert result['value'] == [42,4096,67], result
    print('128,000 cyclic objects beside a live Wasm instance, RSS (KiB)', wasm_rss)
    if len(sys.argv) == 1:
        assert max(wasm_rss) - min(wasm_rss) < 8 * 1024, 'WebAssembly instance blocked collection'
    # Leave gaps before each live range. Preserve a view across suspension,
    # an imported memory, a transferred canvas and two detached DOM trees.
    exchange(page, t='cdp', id=350, method='Runtime.evaluate', params={'expression':"""
      (async () => {
        new Uint8Array(10003).fill(19);
        const suspended = new Uint16Array([41,42]);
        await new Promise(resolve => window.resumeView = resolve);
        window.viewResult = suspended[1];
      })();
      (() => {
        const buf = new ArrayBuffer(17, {maxByteLength:1024});
        const data = new DataView(buf,3);
        const view = new Uint8Array(buf,3);
        view.fill(38,1,7);
        buf.resize(9);
        const copy = new Uint8Array(new Uint8Array([37]).buffer.transfer(5));
        const m = new WebAssembly.Memory({initial:1, maximum:3});
        const mod = new WebAssembly.Module(new Uint8Array([
          0,97,115,109,1,0,0,0,2,10,1,3,101,110,118,1,109,2,0,1,7,5,1,1,109,2,0]));
        const inst = new WebAssembly.Instance(mod,{env:{m}});
        new Uint8Array(m.buffer)[128]=39;
        const standalone = new WebAssembly.Memory({initial:1}).buffer;
        new Uint8Array(standalone)[512]=40;
        // Each instance exports a memory and a function reading byte zero.
        // Retain distinct paths, including a function stored only in a table.
        window.readerModule = new WebAssembly.Module(new Uint8Array([
          0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,3,2,1,0,5,3,1,0,4,
          7,9,2,1,109,2,0,1,102,0,0,10,9,1,7,0,65,0,45,0,0,11]));
        const seed = v => {
          const e = new WebAssembly.Instance(readerModule).exports;
          new Uint8Array(e.m.buffer)[0] = v;
          return e;
        };
        window.readFirst = seed(21).f;
        window.keptBuffer = seed(22).m.buffer;
        window.keptMemory = seed(23).m;
        window.keptTable = new WebAssembly.Table({element:'anyfunc', initial:1});
        keptTable.set(0, seed(24).f);
        window.readerImport = new WebAssembly.Module(new Uint8Array([
          0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,2,10,1,3,101,110,118,1,109,2,0,1,
          3,2,1,0,7,5,1,1,102,0,0,10,9,1,7,0,65,0,45,0,0,11]));
        const caller = new WebAssembly.Module(new Uint8Array([
          0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,2,9,1,3,101,110,118,1,102,0,0,
          3,2,1,0,7,5,1,1,103,0,1,10,6,1,4,0,16,0,11]));
        const call = f => new WebAssembly.Instance(caller,{env:{f}}).exports.g;
        window.indirect = (() => {
          const m = new WebAssembly.Memory({initial:1});
          new Uint8Array(m.buffer)[0]=25;
          return call(new WebAssembly.Instance(readerImport,{env:{m}}).exports.f);
        })();
        window.hostCall = call(() => 26);
        const shared = new WebAssembly.Memory({initial:1, maximum:3, shared:true});
        const prefix = new Uint8Array(shared.buffer);
        new Uint8Array(10003);
        shared.grow(1);
        window.byteCheck = () => {
          prefix[1]=27;
          const grown = new Uint8Array(shared.buffer);
          grown[2]=28;
          buf.resize(514);
          const old = m.grow(1);
          return [indirect(),hostCall(),prefix.length,grown[1],prefix[2],view[0], data.getUint8(1), view[6], view[510], copy[0], copy[4],
                  inst.exports.m === m, old, new Uint8Array(m.buffer)[128],
                  new Uint8Array(m.buffer)[65536],new Uint8Array(standalone)[512]];
        };
      })();
      (() => {
        const box = document.createElement('div');
        box.innerHTML = '<canvas></canvas><span></span>';
        box.note = 7;
        box.firstChild.getContext('2d').fillRect(0,0,1,1);
        window.childOnly = box.lastChild;
        const c = new OffscreenCanvas(2,2);
        const x = c.getContext('2d');
        x.fillStyle='red'; x.fillRect(0,0,1,1);
        window.snapshot = c.transferToImageBitmap();
        c.width=30;
      })()
    """})
    samples = []
    for i in range(24):
        result = exchange(page, t='cdp', id=351+i, method='Runtime.evaluate',
                          params={'expression':"""
          (() => {
            let count = 0;
            for (let j=0; j<8; ++j) {
              const e = new WebAssembly.Instance(readerModule).exports;
              new Uint8Array(e.m.buffer)[0] = j;
              if (e.f() !== j) throw Error('stale function');
              const v = new Uint8Array(65537+j);
              if (v[17] || v[65536]) throw Error('uncleared bytes');
              v[17] = j;
              const m = new WebAssembly.Memory({initial:1});
              new Uint8Array(m.buffer)[0]=j;
              const reader = new WebAssembly.Instance(readerImport,{env:{m}});
              if (reader.exports.f() !== j) throw Error('imported memory');
              const shared = new WebAssembly.Memory({initial:1,maximum:3,shared:true});
              new Uint8Array(shared.buffer)[0]=j;
              const c = document.createElement('canvas');
              c.getContext('2d').fillRect(0,0,1,1);
              count += v[17] + new Uint8Array(m.buffer)[0];
            }
            return count;
          })()
        """, 'returnByValue':True})
        assert result['value'] == 56, result
        if i % 4 == 3:
            samples.append(rss_kib(page))
    exchange(page, t='cdp', id=380, method='Runtime.evaluate', params={'expression':'resumeView()'})
    result = exchange(page, t='cdp', id=381, method='Runtime.evaluate', params={'expression':"""
      (() => {
        const x=childOnly.previousSibling.getContext('2d');
        const alpha=x.getImageData(0,0,1,1).data[3];
        x.drawImage(snapshot,0,0);
        return [readFirst(),new Uint8Array(keptBuffer)[0],new Uint8Array(keptMemory.buffer)[0],
                keptTable.get(0)(),byteCheck(),viewResult,childOnly.parentNode.note,alpha,x.getImageData(0,0,1,1).data[0]];
      })()
    """, 'returnByValue':True})
    assert result['value'] == [21,22,23,24,[25,26,65536,27,28,0,38,0,0,37,0,True,1,39,0,40],42,7,255,255], result
    print('Temporary buffers, Wasm memories and canvases, RSS (KiB)', samples)
    if len(sys.argv) == 1:
        assert max(samples[2:]) - min(samples[2:]) < 8 * 1024, 'native storage retained'
    # A constructor may instantiate a nested function for the first time
    # after newer, unreachable compilation units have been reclaimed.
    exchange(page, t='cdp', id=400, method='Runtime.evaluate', params={'expression':"""
      window.makeLater = new Function('x','return y => x+y+0.25');
      window.lateIter = new Function('return (function*(){ yield 0; yield 17.5; })()')();
      lateIter.next();
    """})
    samples = []
    for i in range(60):
        result = exchange(page, t='cdp', id=401+i, method='Runtime.evaluate',
                          params={'expression':"""
          (() => {
            let count = 0;
            for (let j=0; j<300; ++j) {
              const f = new Function('v','return v + ' + (START+j));
              count += f(j);
            }
            return count;
          })()
        """.replace('START', str(i*300)), 'returnByValue':True})
        assert result['value'] == 89700 + 90000*i, result
        if i % 10 == 9:
            samples.append(rss_kib(page))
    result = exchange(page, t='cdp', id=462, method='Runtime.evaluate', params={'expression':"""
        [makeLater(40)(2), lateIter.next().value, makeLater.toString().includes('x+y+0.25')]
    """, 'returnByValue':True})
    assert result['value'] == [42.25,17.5,True], result
    print('18,000 temporary functions beside live nested and suspended code, RSS (KiB)', samples)
    if len(sys.argv) == 1:
        assert max(samples[2:]) - min(samples[2:]) < 8 * 1024, 'generated code retained'
    # Keep names alive through different owners after the installing code
    # has been discarded. A later script must still resolve the global
    # lexical binding, the property name and the escaped CSS class.
    exchange(page, t='cdp', id=463, method='Runtime.evaluate', params={'expression':r"""
      const privateLabel91 = 'kept literal 91';
      window.savedNames = { 'first-key-91': 47, rôle91: 'retained' };
      document.body.insertAdjacentHTML('beforeend',
        '<style>.parent91:has(.child91) { width: 213px }</style>' +
        '<div class="parent91"><i class="child91 extra91"></i></div>');
      void document.querySelector('.parent91').offsetWidth;
    """})
    for i in range(10):
        exchange(page, t='cdp', id=464+i*2, method='HeapProfiler.collectGarbage', params={})
        # Reuse the reclaimed string slots for new identifiers and values.
        source = ','.join(f"temporary{i}_{j}:'item {i}/{j}'" for j in range(180))
        exchange(page, t='cdp', id=465+i*2, method='Runtime.evaluate',
                 params={'expression':f"void ({{{source}}})"})
    result = exchange(page, t='cdp', id=484, method='Runtime.evaluate', params={'expression':r"""
      (() => {
        const element = document.querySelector('.parent91');
        const child = element.querySelector('.child\\39 1');
        return [privateLabel91, savedNames['first-key-91'], savedNames.rôle91,
          child.matches('.extra91'), getComputedStyle(element).width];
      })()
    """, 'returnByValue':True})
    assert result['value'] == ['kept literal 91',47,'retained',True,'213px'], result
    # Keep both a resolver and a settled result across many collections.
    # Dropped chains must release their handlers and any captured values.
    exchange(page, t='cdp', id=550, method='Runtime.evaluate', params={'expression':"""
      window.eventually = new Promise(r => window.settleLater = r).then(v => v + 7);
      window.keptResult = Promise.resolve({value:42});
      window.chains = () => {
        for (let i=0; i<1500; i++) Promise.resolve(i).then(x => x+1);
      };
      void 0
    """})
    chains = []
    for i in range(32):
        exchange(page, t='cdp', id=551+i, method='Runtime.evaluate',
                 params={'expression':'chains()'})
        if i % 8 == 7:
            chains.append(rss_kib(page))
    exchange(page, t='cdp', id=590, method='Runtime.evaluate', params={'expression':"""
      settleLater(35);
      eventually.then(x => window.done = x);
      keptResult.then(x => window.keptValue = x.value);
      void 0
    """})
    result = exchange(page, t='cdp', id=591, method='Runtime.evaluate',
                      params={'expression':'[done, keptValue]', 'returnByValue':True})
    assert result['value'] == [42,42], result
    print('48,000 dropped promise chains beside live promises, RSS (KiB)', chains)
    if len(sys.argv) == 1:
        assert max(chains) - min(chains) < 8 * 1024, 'completed promise chains kept growing'

# Tokenizing the same line used to retain a new string record for each
# field, character and capture even after the arrays became unreachable.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html>', metrics={'width': 640, 'height': 480})
    exchange(page, t='cdp', id=1, method='Runtime.evaluate', params={'expression':r"""
      window.readRows = () => {
        let sum = 0;
        for (let i=0; i<1000; i++) {
          const line = i % 2 ? 'alpha|βeta|03' : 'delta|猫|17';
          const fields = line.split('|');
          const match = /([^|]+)\|([^|]+)\|(\d+)/.exec(line);
          if (fields[1] !== match[2] || match[1][0] !== line[0]) throw Error('field');
          sum += Number(match[3]);
        }
        return sum;
      };
    """})
    tokens = []
    for i in range(32):
        result = exchange(page, t='cdp', id=2+i, method='Runtime.evaluate',
                          params={'expression':'readRows()', 'returnByValue':True})
        assert result['value'] == 10000, result
        if i % 8 == 7:
            tokens.append(rss_kib(page))
    print('32,000 repeated delimited rows, RSS (KiB) every eight batches', tokens)
    if len(sys.argv) == 1:
        assert max(tokens) - min(tokens) < 8 * 1024, 'repeated fields kept growing'
    page.stdin.close()
    assert page.wait(timeout=10) == 0

# Stack order can differ from generator creation order. Suspend the older
# generator again while running its finally block, then collect many dead
# generators and completed async calls around both live frames.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html>', metrics={'width': 640, 'height': 480})
    exchange(page, t='cdp', id=1, method='Runtime.evaluate', params={'expression':"""
      function* range(x) {
        try { yield x; yield x + 1; } finally { yield x + 2; }
      }
      window.burst = async () => {
        for (let i=0; i<600; i++) {
          const it = range(i);
          it.next();
          if (i%2 === 0) it.next();
          await Promise.resolve(i);
        }
        return 42;
      };
      range(0).next();
      window.first = range(12); first.next();
      window.second = range(40); second.next();
      first.return(77);
      window.pending = (async () => {
        const val = await new Promise(resolve => window.wake = resolve);
        return val + 2;
      })();
      void 0
    """})
    frames = []
    for i in range(32):
        result = exchange(page, t='cdp', id=i+2, method='Runtime.evaluate',
                          params={'expression':'burst()', 'awaitPromise':True, 'returnByValue':True})
        assert result['value'] == 42, result
        if i % 4 == 3:
            frames.append(rss_kib(page))
    result = exchange(page, t='cdp', id=34, method='Runtime.evaluate', params={
        'expression':'[first.next(), second.next(), second.next(), second.next()]', 'returnByValue':True})
    assert result['value'] == [{'value':77, 'done':True}, {'value':41, 'done':False},
                               {'value':42, 'done':False}, {'done':True}], result
    result = exchange(page, t='cdp', id=35, method='Runtime.evaluate', params={
        'expression':'wake(40); pending', 'awaitPromise':True, 'returnByValue':True})
    assert result['value'] == 42, result
    print('19,200 discarded generators and awaits, RSS (KiB) every four batches', frames)
    if len(sys.argv) == 1:
        assert max(frames[2:]) - min(frames[2:]) < 8 * 1024, 'suspended frames kept growing'
    page.stdin.close()
    assert page.wait(timeout=10) == 0

# Distinct short strings exercise the result cache, sliced backing stores
# and native attribute references after many other entries have been reused.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html>', metrics={'width': 640, 'height': 480})
    exchange(page, t='cdp', id=1, method='Runtime.evaluate', params={'expression':"""
      let tick = 10000;
      window.labels = () => {
        let item;
        for (let i=0; i<1200; i++) {
          tick++;
          const s = (tick % 2 ? 'item-' + tick : `item-${tick}`).toUpperCase();
          item = s.slice(1);
          if (tick === 11234) {
            const box = document.createElement('span');
            box.title = item;
            const keys = new Map([[s, item]]);
            const stem = item.slice(1);
            const label = `${-tick}`;
            window.again = () => [box.title, keys.get('ITEM-11234'), stem, s, label];
          }
        }
        return item;
      };
      void 0
    """})
    labels = []
    for i in range(32):
        result = exchange(page, t='cdp', id=i+2, method='Runtime.evaluate',
                          params={'expression':'labels()', 'returnByValue':True})
        assert result['value'] == 'TEM-' + str(10000 + 1200 * (i+1)), result
        if i % 4 == 3:
            labels.append(rss_kib(page))
    result = exchange(page, t='cdp', id=34, method='Runtime.evaluate',
                      params={'expression':'again()', 'returnByValue':True})
    assert result['value'] == ['TEM-11234', 'TEM-11234', 'EM-11234', 'ITEM-11234', '-11234'], result
    print('38,400 distinct short labels, RSS (KiB) every four batches', labels)
    if len(sys.argv) == 1:
        assert max(labels[1:]) - min(labels[1:]) < 8 * 1024, 'short labels kept growing'
    page.stdin.close()
    assert page.wait(timeout=10) == 0

# Complete batches of promise combinators without losing callbacks or saved
# values suspended on a different promise. Check both finally outcomes.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html>', metrics={'width': 640, 'height': 480})
    exchange(page, t='cdp', id=1, method='Runtime.evaluate', params={'expression':"""
      const barrier = new Promise(resolve => window.resume = resolve);
      window.pending = Promise.all([
        Promise.all([{answer:40}, barrier]).then(([o,d]) => o.answer+d),
        Promise.allSettled([barrier, Promise.reject('c')]).then(([a,b]) => [a.value,b.reason]),
        Promise.any([Promise.reject('z'), barrier]),
        Promise.resolve({label:'saved'}).finally(() => barrier).then(o => o.label),
        Promise.reject('r').finally(() => barrier).catch(x => x),
        barrier.finally(() => window.done = true).then(() => window.done)
      ]);
      window.churn = async () => {
        let n = 0;
        for (let i=0; i<120; i++) {
          const a = await Promise.all([i,1,2,3]).finally(() => 1);
          const b = await Promise.allSettled([i,4]);
          const v = await Promise.any([a[0], b[1].value]);
          const {proxy,revoke} = Proxy.revocable({x:1},{});
          n += v + proxy.x;
          revoke();
        }
        return n;
      };
      void 0
    """})
    callbacks = []
    for i in range(32):
        result = exchange(page, t='cdp', id=i+2, method='Runtime.evaluate',
                          params={'expression':'churn()', 'returnByValue':True, 'awaitPromise':True})
        assert result['value'] == 7260, result
        if i % 4 == 3:
            callbacks.append(rss_kib(page))
    result = exchange(page, t='cdp', id=34, method='Runtime.evaluate',
                      params={'expression':'resume(2); pending', 'returnByValue':True, 'awaitPromise':True})
    assert result['value'] == [42, [2,'c'], 2, 'saved', 'r', True], result
    print('3,840 sets of promise combinators and revocable proxies, RSS (KiB)', callbacks)
    if len(sys.argv) == 1:
        assert max(callbacks[1:]) - min(callbacks[1:]) < 8 * 1024, 'completed callbacks kept growing'
    page.stdin.close()
    assert page.wait(timeout=10) == 0


# Each value points back to its weak key. Only the last key is reachable
# outside the map. Retain the current batch of wrappers to check clearing
# and release the previous batch to check the wrappers' own lifetime.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html>', metrics={'width': 640, 'height': 480})

    def weak_eval(expression):
        reply = exchange(page, t='cdp', id=1, method='Runtime.evaluate',
                         params={'expression':expression, 'returnByValue':True})
        return reply['value']

    # Disposing resources on abrupt exits must release the registration
    # and its receiver. Keep weak references across a collection to check.
    assert weak_eval("""
      window.disposed = 0;
      window.dropped = [];
      (() => {
        function acquire(fail) {
          using item = { [Symbol.dispose]() { ++disposed; } };
          dropped.push(new WeakRef(item));
          if (fail) throw 1;
          return 2;
        }
        let sum = 0;
        for (let i = 0; i < 128; ++i) {
          try { sum += acquire(i % 2); } catch (e) { sum += e; }
        }
        return [sum, disposed, dropped.length];
      })()
    """) == [192, 128, 128]
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
    assert weak_eval('dropped.every(ref => ref.deref() === undefined)')

    # Keep one raw value while dropping the other. The survivor must still
    # serialize the original digits after the text arena is compacted.
    weak_eval("""
      window.rawKeep = JSON.rawJSON('123456789012345678901234567890');
      window.rawDrop = new WeakRef(JSON.rawJSON('1.000e2'));
      true
    """)
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
    assert weak_eval('[rawDrop.deref() === undefined, JSON.stringify(rawKeep)]') == [
        True, '123456789012345678901234567890']

    weak_eval("""
      window.map = new WeakMap();
      window.seen = new WeakSet();
      window.batch = () => {
        const refs = [];
        for (let i = 0; i < 4096; i++) {
          const key = {i}, value = {key, data: new Array(24).fill(i)};
          map.set(key, value);
          seen.add(value);
          refs.push(new WeakRef(key), new WeakRef(value));
          if (i === 4095) window.hold = key;
        }
        window.refs = refs;
        return refs.length;
      };
      true
    """)
    weak_heap = []
    for _ in range(9):
        assert weak_eval('batch()') == 8192
        exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
        weak_heap.append(exchange(page, t='cdp', id=3, method='Runtime.getHeapUsage')['usedSize'])
        assert weak_eval("""[
          refs.reduce((n, ref) => n + Number(ref.deref() !== undefined), 0),
          map.get(hold).key === hold, seen.has(map.get(hold)), map.get(hold).data[23]
        ]""") == [2, True, True, 4095]
    print('Weak collection heap after each batch (bytes)', weak_heap)
    assert max(weak_heap[2:]) - min(weak_heap[2:]) < 256 * 1024, 'weak collections kept growing'

# Keep the middle unit alive, drop a large earlier one and keep appending
# newer ones. This moves a suspended PC and its catch/finally targets, turns
# wide constant operands into small ones, and changes template-site keys.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html>', metrics={'width': 640, 'height': 480})

    def run(expression, wait=False):
        reply = exchange(page, t='cdp', id=1, method='Runtime.evaluate', params={
            'expression':expression, 'returnByValue':True, 'awaitPromise':wait})
        return reply.get('value')

    def after_collection():
        exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
        return exchange(page, t='cdp', id=3, method='Runtime.getHeapUsage')['usedSize']

    run('window.bulk=()=>[' + ','.join(map(str, range(66000))) + ']; void 0')
    run("""
      window.saved = (function() {
        function capture(strings) { return strings; }
        function tagged() { return capture`test`; }
        function hot(a) { return a + 13.25; }
        function make(x) {
          return new class { field = x + 12; value() { return () => this.field + 7; } };
        }
        function stack() {
          return new Error('marker').stack;
        }
        function* flow() {
          try { yield 100; } catch (x) { yield x + 9; } finally { yield 31; }
        }
        async function wait() {
          try { await new Promise((_, reject) => window.rejectNext = reject); }
          catch (x) { return hot(x); }
        }
        const it = flow(); it.next();
        for (let i=0; i<40; i++) hot(i);
        return {it, tagged, before:tagged(), stack, trace:stack().split("\\n")[1],
                hot, make, pending:wait()};
      })(); void 0
      //# sourceURL=relocated.js
    """)
    before = after_collection()
    # Leave only the last of these closures alive past each collection.
    for j in range(2):
        run("""
          window.bulk = null;
          for (let i=0; i<170; i++) window.last = new Function('return ' + (START + i));
          void 0
        """.replace('START', str(1000*j)))
        after = after_collection()
        assert run("""[
            saved.tagged() === saved.before, saved.stack().split("\\n")[1] === saved.trace,
            saved.hot(1), saved.make(23).value()(), saved.hot.toString().includes('13.25'),
            last()
        ]""") == [True, True, 14.25, 42, True, 1000*j+169]
    assert run('[saved.it.throw(11).value, saved.it.next().value, saved.it.next().done]') == [20, 31, True]
    assert run('rejectNext(4); saved.pending', True) == 17.25
    print('Released older bytecode and constants (bytes)', before-after)
    assert before-after > 1024*1024, 'newer closures pinned discarded scripts'

# Force large jumps in a retained function and large constant indices in
# discarded scripts. Reusing the discarded addresses must preserve both.
with subprocess.Popen([engine, root / 'out/assets'], stdin=subprocess.PIPE,
                      stdout=subprocess.PIPE, text=True, env={}) as page:
    exchange(page, t='commit', url='https://fixture.invalid/',
             html='<!doctype html>', metrics={'width': 640, 'height': 480})

    def evaluate(expression):
        reply = exchange(page, t='cdp', id=1, method='Runtime.evaluate',
                         params={'expression':expression, 'returnByValue':True})
        return reply['value']

    body = 'x+=1;' * 12000
    install = 'window.large = flag => {let x=0; if (flag) {' + body + '} return x+11}'
    assert evaluate(install + ';[large(false), large(true)]') == [11, 12011]
    for j in range(3):
        data = ','.join(str(i+j) for i in range(66000))
        script = '(()=>{const a=[' + data + ']; return [a[0], a[65280], a.at(-1), large(true)]})()'
        assert evaluate(script) == [j, 65280+j, 65999+j, 12011]
        exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
        assert evaluate('[large(true), large(false)]') == [12011, 11]
    # Function length and argument binding can span more than 16 bits.
    params = ','.join(f'a{i}' for i in range(65538))
    assert evaluate('window.wide = function(' + params + '){'
                    'return [arguments.length,a0,typeof a65537]}; wide.length') == 65538
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
    assert evaluate('[wide.length, wide(8)]') == [65538, [1,8,'undefined']]
    # Move the array between isolated writes, a second write nearby and
    # expansion. The array is the sole owner of each surviving object.
    assert evaluate("""
      Array(1000).fill(1);
      window.patches = Array(70003).fill({n:1});
      patches[255] = {n:2}; patches[256] = {n:3};
      patches[10003] = {n:4}; patches[44015] = {n:5}; true
    """)
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
    assert evaluate("""
      patches[254] = {n:6}; delete patches[256];
      patches[10003].n++; patches.length = 44012;
      [patches[254].n, patches[255].n, 256 in patches, patches[10003].n]
    """) == [6, 2, False, 5]
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
    assert evaluate("""
      patches.length = 50000;
      [patches[255].n, 256 in patches, patches[257] === patches[44011],
       patches[10003].n, 44012 in patches, 44015 in patches]
    """) == [2, False, True, 5, False, False]
    # Extend a sparse array across multiple collections, then discard
    # almost all of the overrides. Growing again must leave holes.
    assert evaluate("""
      window.sparse = new Array(1000000);
      sparse[13] = {n:18};
      for (let i=1; i<=200; ++i) sparse[4900*i] = {n:i};
      sparse.push({n:3});
      [sparse.length, sparse[980000].n, sparse[1000000].n]
    """) == [1000001, 200, 3]
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
    assert evaluate("""
      sparse.length = 7200;
      sparse.length = 1000000;
      [Object.keys(sparse), sparse[13].n, sparse[4900].n, 980000 in sparse]
    """) == [['13','4900'], 18, 1, False]
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
    assert evaluate("sparse.push(8); [sparse[4900].n, sparse[1000000]]") == [1, 8]
    # JIT-compiled functions using `arguments` must stay in sync with gc_free
    # across GC collections so subsequent object literals never alias `arguments`.
    assert evaluate("""
      (function() {
        "use strict";
        window.mkEl = function(e, t, n) {
          var i = {};
          if (t != null) for (var r in t) i[r] = t[r];
          if (arguments.length - 2 === 1) i.children = n;
          return i;
        };
        var p0 = { value: undefined };
        for (var k = 0; k < 500; k++) mkEl("P", p0, { ok: k });
        var tmp = [];
        for (var j = 0; j < 20000; j++) tmp.push({ a: j });
        window.gcPin = { tail: 1 };
        tmp = null;
        return true;
      })()
    """) is True
    exchange(page, t='cdp', id=2, method='HeapProfiler.collectGarbage')
    assert evaluate("""
      (function() {
        var p0 = { value: undefined }, ch = { ok: 1 }, bad = 0;
        for (var k = 0; k < 200; k++) {
          var props = mkEl("P", p0, ch);
          if (!("children" in props) || props.children !== ch) bad++;
        }
        return bad;
      })()
    """) == 0
    page.stdin.close()
    assert page.wait(timeout=10) == 0
