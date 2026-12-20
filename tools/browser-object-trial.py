"""Ephemeral Clang object measurements for exact historical browser edits."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import json
import os
import shlex
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

SCRIPT = Path(__file__).resolve()
CLOCK = time.monotonic_ns
EDITS = {
    '139': ('763bf977469098f4fdf382ffc73aa483965c752a', 'c0be7b527bea468273bc37174efb076d2e4f5670'),
    '141': ('4a52e574f06d0f199418d88061b2106e6bdad10c', '0946fed69372f5681b72d3093e82e81b9e10f533'),
}
PINS = {
    'v2026.6-1': '1f2dcceaa84f865474ee9132c1b1c127cf4fa4c28247e99399d32848ccf148d6',
    'v2026.6-10': 'b82c4d414c970dad8f34e13b17707ba4d6f62cafcc01210b85fed7e30bb405a3',
}

def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()

def key(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()

def ms(start):
    return (CLOCK() - start) // 1000000

def compiler_identity(pin):
    exe = Path(shutil.which('clang')).resolve(strict=True)
    identity = [pin, PINS[pin], str(exe), sha(exe), sys.platform, os.uname().machine]
    for flag in ('--version', '-dumpmachine', '-print-resource-dir'):
        identity.append(subprocess.check_output(['clang',flag],text=True))
    paths = set()
    for line in subprocess.check_output(['ldd',exe],text=True).splitlines():
        for word in line.split():
            if word.startswith('/'):
                paths.add(Path(word).resolve(strict=True))
    identity += [(str(p),sha(p)) for p in sorted(paths)]
    options = ('PATH','LANG','LC_ALL','LD_LIBRARY_PATH','LD_PRELOAD','CPATH','C_INCLUDE_PATH',
               'CFLAGS','CPPFLAGS','COMPILER_PATH','GCC_EXEC_PREFIX','SDKROOT','SOURCE_DATE_EPOCH')
    identity += [{'KS_SPLIT_BROWSER':'1','CC':'clang','entry':'build.sh --browser'},
                 {k:os.environ.get(k) for k in options}]
    return key(identity)

def compile_phase(binary, *argv):
    started = CLOCK()
    mode = os.environ['TRIAL']
    root = Path(os.environ['MEASURE'])
    cache = root / 'objects' / binary
    records = root / mode
    files = sys.stdin.read().splitlines()
    assert files == Path('manifest.txt').read_text().splitlines()
    assert len(set(files)) == len(files) == {'ks-engine':14, 'ks-serve':10}[binary]
    assert all(Path(n).name == n and n.endswith('.c') and n[0] != '-' for n in files)
    assert argv == ('xargs','-P','4','-n','1','clang','-O2','-w','-fstack-protector-strong','-fPIE','-c')
    clang = argv[5:]
    misses = files
    hits = []
    lookup = restore = stored = 0
    keys = {}
    if mode != 'cold':
        config = [os.environ['BUILD_ID'], str(Path.cwd()), binary, list(clang)]
        def fingerprint(src):
            # Clang enumerates transitive local and system headers. Hash raw
            # dependency bytes as well as macro expansion, with no exclusions.
            depfile = Path(src).with_suffix('.deps')
            expanded = subprocess.check_output([*clang, '-E', '-MD','-MF',depfile,src])
            deps = shlex.split(depfile.read_text().replace('\\\n',' ').split(':',1)[1])
            depfile.unlink()
            assert src in deps and len(deps) > 0
            return key([config,src,sha(src),hashlib.sha256(expanded).hexdigest(),
                        [(p,str(Path(p).resolve(strict=True)),sha(p)) for p in sorted(set(deps))]])
        with ThreadPoolExecutor(max_workers=4) as pool:
            keys = dict(zip(files,pool.map(fingerprint, files)))
        if mode == 'seed':
            cache.mkdir(parents=True)
        elif mode == 'warm':
            index = json.loads((root/'seed'/(binary+'.json')).read_text())
            hits = [f for f in files if keys[f] == index['keys'].get(f)]
            misses = [f for f in files if f not in hits]
        else:
            raise ValueError(mode)
        lookup = ms(started)
        if hits:
            copy_start = CLOCK()
            for f in hits:
                entry = cache / (keys[f] + '.o')
                assert entry.is_file() and not entry.is_symlink()
                out = Path(f).with_suffix('.o')
                assert not out.exists()
                shutil.copyfile(entry,out)
                assert sha(out) == index['hashes'][f]
            restore = ms(copy_start)
    compile_start = CLOCK()
    if misses:
        subprocess.run(argv,input=''.join(f + '\n' for f in misses),text=True,check=True)
    compile_time = ms(compile_start)
    hashes = {f:sha(Path(f).with_suffix('.o')) for f in files}
    if mode == 'seed':
        save_start = CLOCK()
        for f in files:
            shutil.copyfile(Path(f).with_suffix('.o'),cache/(keys[f]+'.o'))
        stored = ms(save_start)
    data = dict(hashes=hashes, manifest=files, keys=keys, hits=hits, lookup_ms=lookup, restore_ms=restore,
                clang_ms=compile_time, store_ms=stored, total_ms=ms(started))
    (records/(binary+'.json')).write_text(json.dumps(data))
    print('UNITS',mode,binary,len(hits),'of',len(files),'lookup_ms',lookup,'restore_ms',restore,
          'clang_ms',compile_time,'store_ms',stored,'total_ms',ms(started),'hits',','.join(hits),flush=True)

def instrument(build,pin):
    assert sha(build) == 'c0ce2ad50a348acb88bbf87aa95a946d80ed27a6492c495eea1cfcef9c8ee6cb'
    text = build.read_text().replace('v2026.6-1',pin).replace(PINS['v2026.6-1'],PINS[pin])
    # Every trial starts in a newly extracted tree at the same absolute path.
    needle = 'dir="$(mktemp -d "$PWD/out/$binary.XXXXXXXX")"'
    assert text.count(needle) == 1
    text = text.replace(needle,'dir="$PWD/out/$binary.units"\n  mkdir "$dir"')
    needle = 'xargs -P 4 -n 1 "$cc"'
    assert text.count(needle) == 1
    text = text.replace(needle,'python3 "$MEASURE_SCRIPT" phase "$binary" '+needle)
    build.write_text(text)

def measure(root, edit, pin, history, publish=None):
    parent,child = EDITS[edit]
    def git(*args):
        return subprocess.check_output(['git','-C',history,*args],text=True).strip()
    assert git('rev-parse','HEAD') == child
    assert git('rev-parse','HEAD^1') == parent
    print('EDIT',edit,parent,child,pin,git('diff','--name-only',parent,child,'--','src'))
    archive = root/'goose.tar.gz'
    url = 'https://github.com/mewhhaha/goose-to-wasm/releases/download/'+pin+'/goose-to-wasm-'+pin+'-linux-x64.tar.gz'
    subprocess.run(['curl','-fsSL','--retry','2','-o',archive,url],check=True)
    assert sha(archive) == PINS[pin]
    results = {}
    for mode,rev in [('cold',child),('seed',parent),('warm',child)]:
        directory = root/'checkout'
        directory.mkdir()
        (root/mode).mkdir()
        source = root/'tree.tar'
        git('archive','--format=tar','-o',str(source),rev)
        with tarfile.open(source) as tar:
            tar.extractall(directory,filter='data')
        (directory/'toolchain').mkdir()
        (directory/'toolchain/goose.tar.gz').hardlink_to(archive)
        instrument(directory/'build.sh',pin)
        start = CLOCK()
        conf = 'unused' if mode == 'cold' else compiler_identity(pin)
        identity_ms = ms(start)
        env = {**os.environ,'CC':'clang','KS_SPLIT_BROWSER':'1','KS_BUILD_TIMINGS':'1',
               'MEASURE_SCRIPT':str(SCRIPT),'TRIAL':mode,'MEASURE':str(root),'BUILD_ID':conf}
        subprocess.run(['bash','build.sh','--browser'], cwd=directory,env=env,check=True,timeout=260)
        wall = ms(start)
        out = directory/'out'
        files = {str(p.relative_to(out)):sha(p) for p in sorted(out.rglob('*')) if p.is_file()}
        assert {'ks-engine','ks-serve','assets/web.js','assets/web.seal','assets/host.js','assets/host.seal'} <= set(files)
        parts = [json.loads((root/mode/(b+'.json')).read_text()) for b in ('ks-engine','ks-serve')]
        print('BUILD',mode,'wall_ms',wall,'identity_ms',identity_ms,'compiler',conf,'outputs',len(files),
              'engine',files['ks-engine'],'host',files['ks-serve'],'web',files['assets/web.js'],flush=True)
        results[mode] = (wall,files,parts,conf)
        if mode != 'warm':
            shutil.rmtree(directory)
    cold,seed,warm = (results[m] for m in ('cold','seed','warm'))
    changed = [n for n in set(cold[1])|set(warm[1]) if cold[1].get(n)!=warm[1].get(n)]
    assert seed[3] == warm[3] and seed[1]['assets/web.js'] != warm[1]['assets/web.js']
    same_order = all(a['manifest']==b['manifest'] for a,b in zip(cold[2],warm[2]))
    same_objects = all(a['hashes']==b['hashes'] for a,b in zip(cold[2],warm[2]))
    storage = sum(p.stat().st_size for p in (root/'objects').rglob('*.o'))
    print('PARITY',edit,pin,'changed',changed,'order',same_order,'objects',same_objects,
          'seed_bytes',storage,'saved_ms',cold[0]-warm[0],flush=True)
    if changed or not same_order or not same_objects:
        raise SystemExit('Clean and warm child builds differ')
    if publish is not None:
        assert not publish.exists()
        shutil.move(str(directory/'out'),str(publish))

if __name__ == '__main__':
    if sys.argv[1]=='phase':
        compile_phase(*sys.argv[2:])
    else:
        with tempfile.TemporaryDirectory() as temp:
            measure(Path(temp),sys.argv[1],sys.argv[2],Path(sys.argv[3]).resolve(),
                    Path(sys.argv[4]).resolve() if len(sys.argv)==5 else None)
