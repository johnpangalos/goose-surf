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
import re
import time

SCRIPT = Path(__file__).resolve()
CLOCK = time.monotonic_ns
EDITS = {
    '139': ('763bf977469098f4fdf382ffc73aa483965c752a', 'c0be7b527bea468273bc37174efb076d2e4f5670'),
    '141': ('4a52e574f06d0f199418d88061b2106e6bdad10c', '0946fed69372f5681b72d3093e82e81b9e10f533'),
}
PINS = {
    'v2026.6-1': '1f2dcceaa84f865474ee9132c1b1c127cf4fa4c28247e99399d32848ccf148d6',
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
    assert pin == 'v2026.6-1'
    text = build.read_text()
    # Every trial starts in a newly extracted tree at the same absolute path.
    needle = 'dir="$(mktemp -d "$PWD/out/$binary.XXXXXXXX")"'
    assert text.count(needle) == 1
    text = text.replace(needle,'dir="$PWD/out/$binary.units"\n  mkdir "$dir"')
    needle = 'xargs -P 4 -n 1 "$cc"'
    assert text.count(needle) == 1
    text = text.replace(needle,'python3 "$MEASURE_SCRIPT" phase "$binary" '+needle)
    build.write_text(text)

PIN = 'v2026.6-1'
BINS = {'ks-engine': 12, 'ks-serve': 8}
BUILD_SHA = 'c0ce2ad50a348acb88bbf87aa95a946d80ed27a6492c495eea1cfcef9c8ee6cb'

def require(cond, msg):
    if not cond:
        raise ValueError(msg)

def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(',',':')).encode()

def layout(binary):
    return ['runtime.c','unit-entry.c'] + [f'unit-{i:02}.c' for i in range(BINS[binary])]

def objname(binary, source):
    return binary + '-' + source[:-2] + '.o'

def provenance(edit, conf):
    parent,child = EDITS[edit]
    return dict(schema=1, repository=os.environ['GITHUB_REPOSITORY'],
                run=os.environ['GITHUB_RUN_ID'], attempt=os.environ['GITHUB_RUN_ATTEMPT'],
                revision=os.environ['GITHUB_SHA'], parent=parent, child=child, pin=PIN,
                goose_release=PINS[PIN], compiler=conf, build_script=BUILD_SHA,
                image=[os.environ['ImageOS'],os.environ['ImageVersion']],
                target=[os.environ['RUNNER_OS'],os.environ['RUNNER_ARCH']],
                checkout=str(ROOT/'checkout'),
                flags=['-O2','-w','-fstack-protector-strong','-fPIE','-c'])

def git(*args):
    return subprocess.check_output(['git','-C','.history',*args],text=True).strip()

def setup(edit):
    parent,child = EDITS[edit]
    require(os.environ['PARENT']==parent and os.environ['CHILD']==child, 'wrong historical edit')
    require(git('rev-parse','HEAD')==child and git('rev-parse','HEAD^1')==parent,'wrong source revisions')
    require(subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()==os.environ['GITHUB_SHA'],'wrong diagnostic')
    print('INPUT',edit,parent,child,os.environ['ImageOS'],os.environ['ImageVersion'],ROOT)
    ROOT.mkdir()
    url = f'https://github.com/mewhhaha/goose-to-wasm/releases/download/{PIN}/goose-to-wasm-{PIN}-linux-x64.tar.gz'
    release = ROOT/'goose.tar.gz'
    subprocess.run(['curl','-fsSL','--retry','2','-o',release,url],check=True)
    require(sha(release)==PINS[PIN],'wrong release digest')

def build(mode,rev,conf):
    started = CLOCK()
    directory = ROOT/'checkout'
    directory.mkdir()
    (ROOT/mode).mkdir()
    source = ROOT/'tree.tar'
    git('archive','--format=tar','-o',str(source),rev)
    with tarfile.open(source) as tar:
        tar.extractall(directory,filter='data')
    (directory/'toolchain').mkdir()
    (directory/'toolchain/goose.tar.gz').hardlink_to(ROOT/'goose.tar.gz')
    instrument(directory/'build.sh',PIN)
    env = {**os.environ,'CC':'clang','KS_SPLIT_BROWSER':'1','KS_BUILD_TIMINGS':'1',
           'MEASURE_SCRIPT':str(SCRIPT),'TRIAL':mode,'MEASURE':str(ROOT),'BUILD_ID':conf}
    subprocess.run(['bash','build.sh','--browser'],cwd=directory,env=env,check=True,timeout=285)
    out = directory/'out'
    files = {str(p.relative_to(out)):sha(p) for p in sorted(out.rglob('*')) if p.is_file()}
    require({'ks-engine','ks-serve','assets/web.js','assets/host.js','assets/web.seal','assets/host.seal'}<=set(files),'missing outputs')
    for asset in ('web','host'):
        require((out/'assets'/(asset+'.seal')).read_bytes().hex()==files['assets/'+asset+'.js'],'wrong prelude seal')
    parts = {b:json.loads((ROOT/mode/(b+'.json')).read_text()) for b in BINS}
    for b,part in parts.items():
        require(part['manifest']==layout(b), 'unexpected compiler manifest')
    elapsed = ms(started)
    print('BUILD',mode,rev,'ms',elapsed,'outputs',len(files),'engine',files['ks-engine'],'host',files['ks-serve'],'web',files['assets/web.js'])
    return files,parts,elapsed

def object_info(path):
    require(path.is_file() and not path.is_symlink() and 64 <= path.stat().st_size <= 24*1024**2, 'bad object file')
    with path.open('rb') as stream:
        header=stream.read(20)
    # x86-64 little-endian relocatable ELF, no executables or shared libraries.
    require(header[:7]==b'\x7fELF\x02\x01\x01' and header[16:20]==b'\x01\x00\x3e\x00','not an x86-64 object')
    return {'size':path.stat().st_size,'sha256':sha(path)}

def produce(edit):
    start=CLOCK()
    conf=compiler_identity(PIN)
    identity=ms(start)
    context=provenance(edit,conf)
    print('IDENTITY',conf,'ms',identity,'image',context['image'])
    _,parts,wall=build('seed',EDITS[edit][0],conf)
    seal=CLOCK()
    PACKAGE.mkdir()
    units={}
    for b,part in parts.items():
        for f in layout(b):
            k=part['keys'][f]
            name=objname(b,f)
            dst=PACKAGE/name
            shutil.copyfile(ROOT/'objects'/b/(k+'.o'),dst)
            record=object_info(dst)
            require(record['sha256']==part['hashes'][f],'wrong source object')
            units[name]=dict(record,key=k)
    data=canonical(dict(context=context,objects=units))
    (PACKAGE/'manifest.json').write_bytes(data)
    digest=sha(PACKAGE/'manifest.json')
    print('PUBLISH','count',len(units),'object_bytes',sum(o['size'] for o in units.values()),
          'manifest_bytes',len(data),'digest',digest,'seal_ms',ms(seal),'total_ms',ms(start))
    with open(os.environ['GITHUB_OUTPUT'],'a') as out:
        print('manifest='+digest,file=out)
        print('attempt='+context['attempt'],file=out)

def validate(package,context,expected_sha):
    require(package.is_dir() and not package.is_symlink(), 'missing directory')
    names={objname(b,f) for b in BINS for f in layout(b)}
    require({p.name for p in package.iterdir()}==names|{'manifest.json'},'wrong file inventory')
    meta=package/'manifest.json'
    require(meta.is_file() and not meta.is_symlink() and meta.stat().st_size<=32768,'wrong manifest shape')
    raw=meta.read_bytes()
    require(hashlib.sha256(raw).hexdigest()==expected_sha,'wrong manifest digest')
    doc=json.loads(raw)
    require(isinstance(doc,dict) and set(doc)=={'context','objects'} and canonical(doc)==raw,'noncanonical manifest')
    require(isinstance(doc['context'],dict),'malformed context')
    for field,value in context.items():
        require(doc['context'].get(field)==value,'context mismatch '+field)
    require(canonical(doc['context'])==canonical(context),'unexpected context')
    units=doc['objects']
    require(isinstance(units,dict) and set(units)==names,'wrong object inventory')
    for name,entry in units.items():
        require(isinstance(entry,dict) and set(entry)=={'size','sha256','key'},'malformed object record')
        require(isinstance(entry['key'],str) and re.fullmatch('[a-f0-9]{64}',entry['key']),'invalid unit key')
        require(type(entry['size']) is int and entry==dict(object_info(package/name),key=entry['key']),
                'object digest or size mismatch')
    require(len({entry['key'] for entry in units.values()})==len(names),'duplicate object keys')
    return units

def select_source(package,context,digest):
    try:
        return validate(package,context,digest)
    except (OSError,ValueError,TypeError,KeyError) as exc:
        print('FALLBACK',str(exc))
        return None

def stage(units):
    (ROOT/'seed').mkdir()
    for b in BINS:
        directory=ROOT/'objects'/b
        directory.mkdir(parents=True)
        records={'keys':{},'hashes':{}}
        for src in layout(b):
            name=objname(b,src)
            item=units[name]
            records['keys'][src]=item['key']
            records['hashes'][src]=item['sha256']
            shutil.copyfile(PACKAGE/name,directory/(item['key']+'.o'))
        (ROOT/'seed'/(b+'.json')).write_bytes(canonical(records))

def consume(edit):
    start=int(os.environ['CLOCK_START'])
    transfer=ms(start)
    identity_start=CLOCK()
    conf=compiler_identity(PIN)
    identity=ms(identity_start)
    context=provenance(edit,conf)
    print('IDENTITY',conf,'ms',identity,'image',context['image'])
    validation_start=CLOCK()
    digest=os.environ['MANIFEST_SHA']
    units=select_source(PACKAGE,context,digest) if os.environ['DOWNLOADED']=='success' else None
    if units is None:
        # Never use an incomplete transfer or report it as a successful hit.
        build('cold',EDITS[edit][1],'unused')
        raise SystemExit('Cold fallback completed. No usable artifact for the measurement.')
    validated=ms(validation_start)
    stage_start=CLOCK()
    stage(units)
    staged=ms(stage_start)
    warm,used,warm_ms=build('warm',EDITS[edit][1],conf)
    elapsed=ms(start)
    print('CONSUMER','download_to_python_ms',transfer,'identity_ms',identity,'validate_ms',validated,
          'stage_ms',staged,'build_ms',warm_ms,'elapsed_ms',elapsed)
    # Actually exercise the cold path after rejecting a stale attempt. Remove
    # local objects before the clean control, and freshly extract the same tree.
    shutil.rmtree(ROOT/'checkout')
    shutil.rmtree(ROOT/'objects')
    shutil.rmtree(ROOT/'seed')
    require(select_source(PACKAGE.with_name('no-artifact'),context,digest) is None,'missing accepted')
    require(select_source(PACKAGE,dict(context,compiler='bad-identity'),digest) is None,'wrong compiler accepted')
    require(select_source(PACKAGE,context,'0'*64) is None,'invalid digest accepted')
    fallback_start=CLOCK()
    rejected=select_source(PACKAGE,dict(context,attempt='stale-attempt'),digest)
    require(rejected is None,'stale attempt accepted')
    cold,control,cold_ms=build('cold',EDITS[edit][1],'unused')
    fallback=ms(fallback_start)
    objects=all(control[b]['hashes']==used[b]['hashes'] for b in BINS)
    order=all(control[b]['manifest']==used[b]['manifest'] for b in BINS)
    different=[p for p in sorted(set(cold)|set(warm)) if cold.get(p)!=warm.get(p)]
    print('PARITY',edit,'objects',objects,'order',order,'changed',different,
          'cold_ms',cold_ms,'fallback_ms',fallback,'net_ms',cold_ms-elapsed)
    require(objects and order and not different,'output mismatch')

if __name__=='__main__':
    require(__debug__, 'assertions required')
    ROOT=Path(os.environ['RUNNER_TEMP'])/'browser-object-test'
    PACKAGE=Path(os.environ['RUNNER_TEMP'])/'unit-transfer'
    if sys.argv[1]=='phase':
        compile_phase(*sys.argv[2:])
    else:
        {'setup':setup,'produce':produce,'consume':consume}[sys.argv[1]](os.environ['EDIT'])
