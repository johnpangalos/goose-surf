"""Join declared Wasm types. Surf is never instantiated, loaded or executed."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import time

TYPES = {0x7f:'i32',0x7e:'i64',0x7d:'f32',0x7c:'f64',0x7b:'v128',0x70:'funcref',0x6f:'externref'}
CODES = {v:k for k,v in TYPES.items()}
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

def callback(t):
    # v0.18.7 src/aot/library.goose:40-51 and x64_library.goose:356-415.
    args,res=t
    if len(args)>2: return 'arity > 2'
    if len(args)==2 and not (args[0].endswith('ref') or args[0].startswith('ref')):
        return 'first of two is not a reference'
    if args and args[-1]=='v128': return 'v128 payload'
    if len(res)>1 or 'v128' in res: return 'unsupported result'
    return 'fits'

def callable_export(t):
    # v0.18.7 src/aot/x64_library.goose:627-655.
    a,r=t
    return len(a)<=1 and len(r)<=1 and 'v128' not in a+r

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
                    item.update(index=len(functions),type=tid,signature=sig(tys[tid]),callback=callback(tys[tid]))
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
        return dict(index=idx,type=tid,signature=sig(tys[tid]),debug_name=names.get(idx),
                    call_export=callable_export(tys[tid]))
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

def leb(n):
    return bytes([n]) if n<128 else bytes([128|(n&127)])+leb(n>>7)

def blob(b):
    return leb(len(b))+b

def section(n,b):
    return bytes([n])+blob(b)

def functype(args,res):
    return b'\x60'+blob(bytes(CODES[k] for k in args))+blob(bytes(CODES[k] for k in res))

def fixture(name,args,res,positive=False):
    # One-page memory64. The only executable fixture stores and loads its
    # scalar before calling the single test logger. The other fixtures use
    # small numeric constants and are compile-only.
    wrapper_args=['i64'] if positive else []
    wrapper_res=res or ['i64']
    types=b'\x02'+functype(args,res)+functype(wrapper_args,wrapper_res)
    imports=b'\x01'+blob(b'fixture')+blob(name.encode())+b'\0\0'
    exports=b'\x02'+blob(b'wtime:memory')+b'\x02\0'+blob(b'observe')+b'\0\x01'
    if positive:
        assert args==res==['i64']
        operands=b'\x42\0\x20\0\x37\x03\0\x42\0\x29\x03\0'
    else:
        assert len(args)<64 and len(res)<=1
        operands=b''.join({'i32':b'\x41'+bytes([i]),'i64':b'\x42'+bytes([i]),
                           'f32':b'\x43'+bytes(4),'f64':b'\x44'+bytes(8)}[t]
                          for i,t in enumerate(args,1))
    body=b'\0'+operands+b'\x10\0'+(b'' if res else b'\x42\x01')+b'\x0b'
    wasm=(MAGIC+section(1,types)+section(2,imports)+section(3,b'\x01\x01')+
          section(5,b'\x01\x05\x01\x02')+section(7,exports)+section(10,b'\x01'+blob(body)))
    data,parsed,_,_=inventory(wasm)
    assert data['memories'][0]['width']==64 and parsed==[[args,res],[wrapper_args,wrapper_res]]
    assert data['exports'][1]['call_export'] and data['imports'][0]['name']==name
    return wasm

def measure(aot,source,out,library):
    options=['--backend','x64']+(['--cdylib'] if library else [])
    start=time.monotonic_ns()
    p=subprocess.run([aot,source,*options,'-o',out],timeout=240,
                     stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    elapsed=(time.monotonic_ns()-start)//1000000
    info=dict(status=p.returncode,wall_ms=elapsed,output=out.is_file(),
              bytes=out.stat().st_size if out.is_file() else 0,message=p.stdout.strip())
    print('COMPILER',source.name,' '.join(options),json.dumps(info),flush=True)
    return info

def check_fixture(aot,root,name,t,positive=False):
    wasm=root/(name+'.wasm')
    wasm.write_bytes(fixture(name,*t,positive))
    out=root/('lib'+name+'.so')
    print('CONTROL',name,'memory64',sig(t),callback(t),len(wasm.read_bytes()))
    info=measure(aot,wasm,out,True)
    if callback(t)=='fits':
        assert info['status']==0 and info['bytes']>0
    else:
        assert info['status']>0 and not info['output'] and 'unsupported signature' in info['message']
    return info

def inspect_surf(aot,root,source,dest):
    data,types,funcs,names=inventory(source.read_bytes())
    assert data['memories'][0]['width']==64
    print('WASM',json.dumps({k:v for k,v in data.items() if k not in ('imports','exports')}))
    for direction in ('imports','exports'):
        for row in data[direction]:
            print('DECL',direction,json.dumps(row))
    with (dest/'types.tsv').open('w') as out:
        print('type','signature',sep='\t',file=out)
        for i,t in enumerate(types): print(i,sig(t),sep='\t',file=out)
    with (dest/'functions.tsv').open('w') as out:
        print('function','type','debug_name',sep='\t',file=out)
        for i,t in enumerate(funcs): print(i,t,json.dumps(names.get(i)),sep='\t',file=out)
    (dest/'summary.json').write_text(json.dumps(data,indent=2))
    data['decisions']={}
    for mode in ('standalone','cdylib'):
        target=root/('surf-check.'+mode)
        decision=measure(aot,source,target,mode=='cdylib')
        data['decisions'][mode]=decision
        target.unlink(missing_ok=True)
    (dest/'summary.json').write_text(json.dumps(data,indent=2))
    with (dest/'decisions.tsv').open('w') as out:
        print('mode','status','wall_ms','bytes','diagnostic',sep='\t',file=out)
        for mode,r in data['decisions'].items():
            print(mode,r['status'],r['wall_ms'],r['bytes'],json.dumps(r['message']),sep='\t',file=out)
    # Shape admission is checked on inert one-import modules. No guest body
    # or import name from Surf is copied, and none of these modules is run.
    shapes={}
    for row in data['imports']:
        if row['kind']!='func' or row['signature'] in shapes: continue
        t=types[row['type']]
        assert all(k in ('i32','i64','f32','f64') for k in t[0]+t[1]) and len(t[1])<=1
        assert len(shapes)<48
        name='shape_'+str(len(shapes))
        decision=check_fixture(aot,root,name,t)
        shapes[row['signature']]=dict(control=name,callback=row['callback'],status=decision['status'])
    data['shapes']=shapes
    print('SHAPES',json.dumps(shapes))
    (dest/'summary.json').write_text(json.dumps(data,indent=2))
    for mode,decision in data['decisions'].items():
        assert decision['status']>0 and not decision['output'] and 'import' in decision['message'],mode
    print('Expected import rejection in both modes. No Surf code was loaded or run.')

if __name__=='__main__':
    mode,aot,root=sys.argv[1],Path(sys.argv[2]),Path(sys.argv[3])
    if mode=='fixtures':
        check_fixture(aot,root,'log_i64',[['i64'],['i64']],True)
        check_fixture(aot,root,'note_pair',[['i64','i32'],[]])
        check_fixture(aot,root,'sum_eight',[['i64']*8,['i64']])
    elif mode=='surf':
        inspect_surf(aot,root,Path(sys.argv[4]),Path(sys.argv[5]))
    else:
        raise SystemExit(2)
