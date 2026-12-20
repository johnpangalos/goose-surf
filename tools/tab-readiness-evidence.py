"""Temporary, fixed-size diagnostic. Each sample starts an independent full Chrome."""
from collections import Counter
import ast
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

tmp=Path(os.environ['RUNNER_TEMP'])/'tabs'
tmp.mkdir()
base='586aad559b0835204fef604b3b9a523de02336be'
name='test/target-start.mjs'
before=subprocess.check_output(['git','show',base+':'+name]).decode()
after=Path(name).read_text()
assert hashlib.sha256(before.encode()).hexdigest()=='c2100a61fd4ae20f7489cf31d47300f3e46d4cae44effd8eb663a838b4f69037'
assert hashlib.sha256(after.encode()).hexdigest()=='18965b2d1155101dc4a28a8357108730724210d87d1699a95c9b4b51f68b4a3a'
def replace(s,old,new):
    assert s.count(old)==1,old
    return s.replace(old,new)
def traced(src):
    if src==after:
        # Same readiness predicate and messages. Report whether it initially returned false.
        src=replace(src, "  if (reference) await until(() => a.evaluate('!document.hidden && document.hasFocus()'));", """  let pendingActivation=false;
  if (reference) await until(async () => {
    const active=await a.evaluate('!document.hidden && document.hasFocus()');
    if (!active) pendingActivation=true;
    return active;
  });""")
    # Return state in the original evaluation, without inserting any CDP messages.
    src=replace(src,"  await a.evaluate(\x60document.body.innerHTML='<input>", "  const setup = await a.evaluate(\x60document.body.innerHTML='<input>")
    src=replace(src,'.focus();${listen}\x60);','.focus();${listen} ${state}\x60);')
    return replace(src,'  const b = await create();',"""  const b = await create();
  console.log('SETUP',JSON.stringify(setup));
  if (typeof pendingActivation !== 'undefined') console.log('WAITED',pendingActivation);""")

def variant(text):
    return replace(traced(after),'${listen} ${state}',text+' ${state}')

cases={'before':before,'after':after,'trace-before':traced(before),'trace-after':traced(after),
       'missing':variant("""addEventListener('focusout', e=>e.stopImmediatePropagation(), {capture:true,once:true}); ${listen}"""),
       'extra':variant("""${listen}
         document.querySelector('button').focus(); document.querySelector('input').focus();""")}
for tag,src in cases.items():
    path=tmp/tag/'test'
    path.mkdir(parents=True)
    (path/'target-start.mjs').write_text(src)
    subprocess.run(['node','--check',name],cwd=path.parent,check=True)

expected=[['blur','INPUT','visible',False],['focusout','INPUT','visible',False],
          ['blur','window','visible',False],['visibilitychange','#document','hidden',False]]
prefix=[['focus','window','visible',True],['focus','INPUT','visible',True],['focusin','INPUT','visible',True]]
counts=Counter()
def array(s):
    return ast.literal_eval(s.replace('true','True').replace('false','False'))
def sample(i,tag):
    proc=subprocess.run(['timeout','25s','node',name,'--chromium','--tabs'],cwd=tmp/tag,
                        text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    log=proc.stdout
    setup=re.search(r'^SETUP (.+)$',log,re.M)
    state=json.loads(setup[1]) if setup else None
    outcome='other'
    if proc.returncode==0 and 'Foreground, background, child frame and per-client focus checks passed' in log:
        outcome='pass'
    if proc.returncode==1 and 'at checkTabs (' in log and 'ERR_ASSERTION' in log:
        arrays=re.search(r'actual: (\[.*?\]),\s*expected: (\[.*?\]),\s*operator:',log,re.S)
        if arrays and array(arrays[2])==expected:
            actual=array(arrays[1])
            reverse=[expected[-1]]+[[x,y,'hidden',False] for x,y,_,_ in expected[:3]]
            if actual==reverse: outcome='visibility-first'
            if actual==prefix+reverse: outcome='startup-prefix-visibility-first'
            if actual==prefix+expected: outcome='startup-prefix'
            if actual==expected[:1]+expected[2:]: outcome='missing-focusout'
            if len(actual)>4 and actual[-4:]==expected and ['focus','BUTTON','visible',True] in actual:
                outcome='extra-focus'
    waited='WAITED true' in log
    if waited: counts['waited',outcome]+=1
    print('sample',i,tag,proc.returncode,outcome,json.dumps(state),'waited' if waited else '',flush=True)
    if outcome=='other' or tag in ('missing','extra') or (outcome!='pass' and not counts[tag,outcome]):
        print(log[:3200])
    counts[tag,outcome]+=1
    if tag in ('trace-after','missing','extra') and state!=['visible',True,'INPUT']:
        counts['unready',tag]+=1
    if tag=='trace-before':
        counts['trace-setup',json.dumps(state)+' '+outcome]+=1

# Alternate order within each pair. No reruns or picking a passing sample.
for i in range(16):
    for tag in (('before','after') if i%2==0 else ('after','before')): sample(i+1,tag)
for i in range(120):
    for tag in (('trace-before','trace-after') if i%2==0 else ('trace-after','trace-before')): sample(i+1,tag)
sample(1,'missing')
sample(1,'extra')
for (k,v),n in sorted(counts.items()): print('total',k,v,n)
assert counts['after','pass']==16 and counts['trace-after','pass']==120
assert not any(k=='unready' for k,v in counts)
assert counts['missing','missing-focusout']==counts['extra','extra-focus']==1
