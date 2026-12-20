"""Compare two clean builds at the same path. Only the isolated copy uses typed x64."""
import hashlib
import os
from pathlib import Path
import re
import shutil
import statistics
import subprocess
import sys
import time

work=Path(os.environ['RUNNER_TEMP'])/'surf-work'
home=work.parent
base=os.environ['SURF']
workspace=Path(os.environ['GITHUB_WORKSPACE'])
inspect=workspace/'tools/typed-inspect.py'

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def make_typed(src):
    assert src.count('  compile_native ks_engine ks-engine -O2') == 1
    src=src.replace('  compile_native ks_engine ks-engine -O2',r'''  build_phase goose-to-wasm/ks-engine "toolchain/$goose/bin/goosew" src/ks_engine.goose \
    --target wasm-direct --wasm-memory64 --wasm-bundled-host --wasm-max-pages 262144 -O2 -o out/engine.wasm
  build_phase verify/imports python3 -B "$INSPECT" imports
  build_phase wtime-aot/ks-engine "$WTIME/build/wtime-aot" out/engine.wasm --backend x64 \
    --cdylib --typed-callbacks -o out/engine.so
  build_phase verify/library python3 -B "$INSPECT" library
  build_phase clang-object/typed-host "$cc" -O2 -fstack-protector-strong -fPIE \
    -c "$WTIME/tests/fixtures/aot/surf-host.c" -o out/typed-host.o''')
    assert src.count('out/ks-engine.o out/ks-sandbox.o')==1
    src=src.replace('out/ks-engine.o out/ks-sandbox.o',
                    '''out/typed-host.o out/ks-sandbox.o -Wl,-Map=out/link.map -Wl,-rpath,'$ORIGIN' -Lout -l:engine.so''')
    assert src.count('\n}\nlink_engine\n')==1
    return src.replace('\n}\nlink_engine\n','\n  build_phase verify/linked python3 -B "$INSPECT" linked\n}\nlink_engine\n')

def stages(trace):
    lines=[(float(t),cmd) for t,cmd in re.findall(r'^\++([0-9.]+) (.+)$',trace.read_text(),re.M)]
    # Use the first command after each invocation as its end timestamp.
    for i,(t,cmd) in enumerate(lines[:-1]):
        if cmd.startswith(('out/ks-engine --record-', 'out/ks-serve --record-','python3 tools/pack-assets.py',
                           'python3 tools/bundle-host.py')) or ' -c src/native/sandbox.c ' in cmd:
            print('startup phase',cmd,round((lines[i+1][0]-t)*1000,2),'ms')

def build(kind):
    print('cold start',kind,base,flush=True)
    work.mkdir()
    subprocess.run(['tar','-xf',home/'surf.tar','-C',work],check=True)
    src=work/'build.sh'
    assert sha(src)=='c0ce2ad50a348acb88bbf87aa95a946d80ed27a6492c495eea1cfcef9c8ee6cb'
    script=src.name
    if kind=='typed':
        script='typed.sh'
        (work/script).write_text(make_typed(src.read_text()))
    (work/'toolchain').mkdir()
    shutil.copyfile(home/'surf-goose.tar.gz',work/'toolchain/goose.tar.gz')
    trace=home/(kind+'.trace')
    # Same small trace hook for both paths. Do not alter the baseline script.
    hook=home/'timestamps.sh'
    hook.write_text("""if [[ $0 == build.sh || $0 == typed.sh ]]; then
  PS4='+${EPOCHREALTIME} '
  set -x
fi
""")
    env=dict(os.environ,KS_SPLIT_BROWSER='1',KS_BUILD_TIMINGS='1',CC='clang',
             BASH_ENV=str(hook),INSPECT=str(inspect),
             XDG_CACHE_HOME=str(work/'.cache'))
    t=time.monotonic()
    p=subprocess.run(['timeout','360s','bash',script,'--browser'],cwd=work,env=env,stderr=subprocess.PIPE)
    trace.write_bytes(p.stderr)
    print('\n'.join(line for line in p.stderr.decode(errors='replace').splitlines() if not line.startswith('+')))
    p.check_returncode()
    print('cold end',kind,round(1000*(time.monotonic()-t),2),'ms')
    stages(trace)
    out=work/'out'
    for file in ['ks-engine','ks-serve','assets/web.slots','assets/web.seal','assets/host.seal']:
        path=out/file
        assert path.stat().st_size>0
        print('output',kind,file,path.stat().st_size,sha(path))
    for name in ('web','host'):
        assert sha(out/'assets'/(name+'.js'))==(out/'assets'/(name+'.seal')).read_bytes().hex()
    work.rename(home/('surf-'+kind))

def compare(bench=False):
    dirs={k:home/('surf-'+k) for k in ['clang','typed']}
    for name in ('ks-serve','assets/host.js','assets/web.js','assets/host.seal','assets/web.seal','assets/scene_host.wasm'):
        equal=sha(dirs['clang']/'out'/name)==sha(dirs['typed']/'out'/name)
        print('identical',name,equal)
        if name!='ks-serve': assert equal
    failures=[]
    def pair(label,argv,timeout=90,native=True,count=1):
        elapsed={k:[] for k in dirs}
        for i in range(count):
            for k in list(dirs)[::(-1 if i%2 else 1)]:
                dirs[k].rename(work)
                try:
                    env=dict(os.environ,KITESURF_TEST_DEPS=str(workspace/'examples'),RUNS='5')
                    if native:
                        env['KS_HOST']='out/ks-serve'
                    else:
                        env.pop('KS_HOST',None)
                    start=time.monotonic()
                    p=subprocess.run(['timeout','-k','5s',str(timeout)+'s',*argv],cwd=work,env=env,
                                     stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
                    ms=round((time.monotonic()-start)*1000,2)
                    print('test',label,k,i+1,p.returncode,ms,'ms',flush=True)
                    log=p.stdout.decode(errors='replace')
                    if label.startswith('features-'):
                        seen=[]
                        for line in log.splitlines():
                            m=re.match(r'^(ok|FAIL) +([a-zA-Z0-9]+)(?: |:)',line)
                            if m:
                                seen.append(m[2])
                                print('case',label,k,*m.groups())
                            if line.startswith('array index out of bounds'):
                                print('diagnostic',label,k,line)
                        print('coverage',label,k,len(seen),'requested',len(names))
                        if sorted(seen)!=sorted(names):
                            failures.append((label,k,'coverage'))
                    if p.returncode:
                        failures.append((label,k,p.returncode))
                        print(log if len(log)<6000 else log[:2400]+'\n...\n'+log[-3500:])
                    else:
                        elapsed[k].append(ms)
                        if label.startswith('bench-'): print(log)
                        elif i==0: print(log[-650:])
                finally:
                    work.rename(dirs[k])
        if all(len(v)==count for v in elapsed.values()):
            print('paired',label,count,{k:round(statistics.median(v),2) for k,v in elapsed.items()},'ms')
    if bench:
        assert (home/'complete-parity').read_text()==base
        for workload in ('startup','dom','static'):
            pair('bench-'+workload,['node','tools/bench-browser.mjs','goose',workload],120)
        pair('gc',['python3','test-engine-gc.py'],120,False,count=3)
        if failures: raise SystemExit(1)
        return
    pair('startup-node',['node','test/target-start.mjs','--node'],25,False)
    pair('startup-native',['node','test/target-start.mjs'],25)
    # Extract only the two identical, plain test-name lists from the reviewed workflow.
    workflow=(dirs['clang']/'.github/workflows/browser-regressions.yml').read_text()
    checks=re.findall(r'^        run: node test/playwright-features.mjs ([a-zA-Z0-9 ]+)$',workflow,re.M)
    assert len(checks)==2 and checks[0]==checks[1] and checks[0].startswith('events resourceTiming ')
    names=checks[0].split()
    assert len(names)==len(set(names))==56
    print('feature list',len(names),names,flush=True)
    for host in ['node','native']:
        pair('features-'+host,['node','test/playwright-features.mjs',*names],120,host=='native')
    print('failed suites',failures)
    if failures: raise SystemExit(1)
    (home/'complete-parity').write_text(base)

if __name__=='__main__':
    if not __debug__: raise RuntimeError('assertions required')
    mode=sys.argv[1]
    assert mode in ('typed','clang','compare','benchmark')
    if mode in ('compare','benchmark'): compare(mode=='benchmark')
    else: build(mode)
