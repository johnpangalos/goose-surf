"""Join declared Wasm types. Static inspection only, before any startup data generation."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import re
import os

TYPES = {0x7f:'i32',0x7e:'i64',0x7d:'f32',0x7c:'f64',0x7b:'v128',0x70:'funcref',0x6f:'externref'}
KINDS = {0:'func',1:'table',2:'memory',3:'global',4:'tag'}
MAGIC = b'\0asm\x01\0\0\0'

class Reader:
    def __init__(self,raw):
        self.raw, self.pos = raw,0

    def get(self,n=1):
        end = self.pos+n
        if end > len(self.raw):
            raise ValueError('truncated section')
        data = self.raw[self.pos:end]
        self.pos = end
        return data

    def byte(self):
        return self.get()[0]

    def uint(self):
        n=0
        for i in range(10):
            x=self.byte()
            n|=(x&127)<<(7*i)
            if x<128:
                return n
        raise ValueError('bad unsigned LEB128')

    def blob(self):
        return self.get(self.uint())

    def name(self):
        return self.blob().decode()

    def done(self):
        return self.pos==len(self.raw)

    def limits(self):
        flags=self.uint()
        if flags&~7:
            raise ValueError('unexpected limits encoding')
        return dict(width=64 if flags&4 else 32,shared=bool(flags&2),minimum=self.uint(),
                    maximum=self.uint() if flags&1 else None)

    def val(self):
        kind=self.byte()
        if kind in (0x63,0x64):
            return 'ref'+('?' if kind==0x63 else '')+'#'+str(self.uint())
        if kind not in TYPES:
            raise ValueError(f'unsupported value type {kind:#x}')
        return TYPES[kind]

    def vector(self):
        return [self.val() for _ in range(self.uint())]

def sig(t):
    return '('+', '.join(t[0])+') -> ('+', '.join(t[1])+')'

def inventory(raw):
    rd=Reader(raw)
    assert rd.get(8)==MAGIC
    tys,imports,functions,exports,mems=[],[],[],[],[]
    names,wrappers={},{}
    start=None
    defined=0
    code_count=0
    while not rd.done():
        section=rd.byte()
        s=Reader(rd.blob())
        if section==0:
            if s.name()=='name':
                while not s.done():
                    kind=s.byte()
                    sub=Reader(s.blob())
                    if kind==1:
                        for i in range(sub.uint()):
                            idx=sub.uint()
                            names[idx]=sub.name()
            continue
        if section==1:
            for _ in range(s.uint()):
                if s.byte()!=0x60: raise ValueError('expected a flat Goose function type')
                tys.append([s.vector(),s.vector()])
        elif section==2:
            for _ in range(s.uint()):
                module,name,kind=s.name(),s.name(),KINDS[s.byte()]
                item=dict(module=module,name=name,kind=kind)
                if kind=='func':
                    tid=s.uint()
                    item.update(index=len(functions),type=tid,signature=sig(tys[tid]))
                    functions.append(tid)
                elif kind=='memory':
                    item.update(index=len(mems),limits=s.limits())
                    mems.append(item['limits'])
                elif kind=='table':
                    item.update(element=s.val(),limits=s.limits())
                elif kind=='global':
                    item.update(value=s.val(),mutable=bool(s.byte()))
                else:
                    item.update(attribute=s.byte(),type=s.uint())
                imports.append(item)
        elif section==3:
            defined=s.uint()
            functions.extend(s.uint() for _ in range(defined))
        elif section==5:
            mems.extend(s.limits() for _ in range(s.uint()))
        elif section==7:
            for _ in range(s.uint()):
                name,kind,idx=s.name(),KINDS[s.byte()],s.uint()
                exports.append(dict(name=name,kind=kind,index=idx))
        elif section==8:
            start=s.uint()
        elif section==10:
            code_count=s.uint()
            for i in range(code_count):
                body=s.blob()
                # Only describe a fully recognized direct-call wrapper, never
                # search arbitrary immediates for call opcodes.
                if body.startswith(b'\0\x10') and len(body)<=12:
                    call=Reader(body[2:])
                    target=call.uint()
                    if call.raw[call.pos:] in (b'\x0b',b'\x1a\x0b',b'\x41\x00\x0b'):
                        wrappers[len(functions)-defined+i]=target
        else:
            continue
        if not s.done(): raise ValueError('unexpected trailing bytes in section '+str(section))
    assert defined==code_count and all(t<len(tys) for t in functions)
    def function(idx):
        tid=functions[idx]
        return dict(index=idx,type=tid,signature=sig(tys[tid]),debug_name=names.get(idx))
    for ex in exports:
        if ex['kind']=='func':
            ex.update(function(ex['index']))
            if ex['index'] in wrappers:
                ex['direct_target']=function(wrappers[ex['index']])
            if ex['name']=='_start':
                ex['standalone_entry']=tys[ex['type']] in [[[],[]],[[],['i32']]]
        if ex['kind']=='memory':
            ex['limits']=mems[ex['index']]
    mains=[function(i) for i,n in names.items() if n in ('main','_start') or n.endswith('::main')]
    summary=dict(wasm_bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest(),type_count=len(tys),
                 function_count=len(functions),defined_count=defined,memories=mems,imports=imports,
                 exports=exports,start=None if start is None else function(start),named_entries=mains)
    return summary,tys,functions,names

def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def imports():
    # Never turn the inspected inventory into a binding policy. The upstream
    # host binds a fixed, independently pinned allowlist, including order.
    path=Path(os.environ['WTIME'])/'tests/fixtures/aot/surf-host.c'
    assert digest(path)=='2c0d2954dff9a00dd94720e5712575969bb99b64d0a3ef7bfa14ee73f55ff0cc'
    host=path.read_text()
    strings=re.search(r'static const char imports\[\] =\s*((?:"[^"]*"\s*)+);',host)[1]
    fixed=''.join(re.findall(r'"([^"]*)"',strings))
    info,types,_,_=inventory(Path('out/engine.wasm').read_bytes())
    print('inventory', info['sha256'],info['wasm_bytes'],info['type_count'],info['function_count'])
    codes=dict(i32='i',i64='I',f32='f',f64='F')
    declared=''
    assert len(info['imports'])==40 and info['start'] is None
    for i,imp in enumerate(info['imports']):
        assert imp['kind']=='func' and imp['index']==i
        module,name=imp['module'],imp['name']
        params,results=types[imp['type']]
        assert len(params)<=64 and len(results)<=1
        print('declared',i,module+'.'+name,imp['type'],imp['signature'])
        declared+=f"{len(module.encode())}:{module}{len(name.encode())}:{name}"
        declared+=''.join(codes[x] for x in params)+'>'+''.join(codes[x] for x in results)+';'
    assert declared==fixed
    print('exports',json.dumps(info['exports']))
    assert info['memories']==[dict(width=64,shared=False,minimum=16,maximum=262144)]
    assert len(info['exports'])==3
    assert {(e['name'],e['kind'],e.get('signature')) for e in info['exports']}=={
        ('memory','memory',None),('_start','func','() -> ()'),('goose.reserve','func','(i64, i64) -> (i64)')}
    print('approved static manifest',len(fixed),hashlib.sha256(fixed.encode()).hexdigest())
    Path(os.environ['RUNNER_TEMP'],'fixed-manifest').write_bytes(fixed.encode())

def readelf(path,*args):
    return subprocess.check_output(['readelf','-W',*args,path],text=True)

def library():
    path='out/engine.so'
    fixed=Path(os.environ['RUNNER_TEMP'],'fixed-manifest').read_bytes()
    assert len(fixed)>0 and Path(path).read_bytes().count(fixed)==1
    dyn=readelf(path,'-d')
    assert not re.search(r'\((?:NEEDED|INIT|INIT_ARRAY|PREINIT_ARRAY|TEXTREL)\)',dyn)
    strings=readelf(path,'--dyn-syms')
    for name in ['wtime_aot_import_manifest_v1','wtime_aot_new_typed_v1','wtime_aot_active_mem_data',
                 'wtime_aot_active_reserve_v1','wtime_aot_call_export','wtime_aot_drop']:
        assert re.search(r'\s'+name+r'\s*$',strings,re.M), name
    assert not re.search(r'\swtime_aot_new\s*$',strings,re.M)
    print('library',path,digest(path),Path(path).stat().st_size,'exact embedded manifest, typed ABI, no initializers')

def linked():
    path='out/ks-engine.new'
    obj='out/ks-sandbox.o'
    log=Path('out/link.map').read_text()
    assert re.search(r'\.init_array\s+0x[\da-f]+\s+0x8\s+out/ks-sandbox\.o\b',log)
    assert ' begin' in readelf(obj,'-s')
    assert 'DYN' in readelf(path,'-h')
    dyn=readelf(path,'-d')
    for token in ['(INIT_ARRAY)','(NEEDED)','[engine.so]','[$ORIGIN]','BIND_NOW']:
        assert token in dyn,token
    assert '__stack_chk_fail' in readelf(path,'--dyn-syms')
    assert 'GNU_RELRO' in readelf(path,'-l')
    assert 'GNU_STACK' in readelf(path,'-l')
    assert not re.search(r'GNU_STACK.*RWE',readelf(path,'-l'))
    assert digest('src/native/sandbox.c')=='0aa542339b9edb50d17fe307e8163f685a499a55a7f83cb90748240945df8723'
    assert digest('src/native/prelude.c')=='9dd3dc4c9b03a91985e8158a9de2498e419e3a402aeb10bcad3f743efef1d039'
    print('linked',digest(path),'sandbox.o',digest(obj),'constructor, sibling engine.so, stack protector, PIE, RELRO, NOW, NX stack verified')
    print('\n'.join(line.strip() for line in dyn.splitlines() if 'NEEDED' in line or 'RUNPATH' in line))

if __name__=='__main__':
    if not __debug__: raise RuntimeError('assertions required')
    dict(imports=imports, library=library, linked=linked)[sys.argv[1]]()
