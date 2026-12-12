// Exercise invalidation with the same page and the same transform group.
// A transparent child forces ordinary multi-item painting for the reference.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const changes = [
  '', "box.style.transform='rotate(63deg)'",
  "box.style.transform='rotate(90deg)'",
  "box.style.transform='scale(-1.3, .81) rotate(-17deg)'",
  "box.style.transform='skewX(-38deg) rotate(71deg)'",
  "box.style.transform='matrix(.7,.3,-1,1.3,-30,-57)'",
  "box.style.transform='rotate(63deg)';box.style.opacity='.72'", "box.style.background='rgba(12,82,233,.5)'",
  "box.style.borderRadius='0 42% 15% 30%'",
  "box.style.width='103px';box.style.height='59px'",
  "wrap.style.overflow='hidden'", "wrap.style.borderRadius='15px'",
  "wrap.style.overflow='visible';box.style.border='2px solid teal'",
  "box.style.border='none';box.textContent='Hello'",
  "box.textContent='';box.style.background='linear-gradient(red,blue)'",
  "box.style.background='gold';box.style.transform='scale(1.25)'",
  "box.style.background='darkcyan';box.style.transform='rotate(-28deg)'"
];
// Revisit several cached shapes in a different paint order, then exceed
// the cache capacity. All the layers overlap, behind a changing clip.
for (let frame=0; frame<25; ++frame) {
  changes.push(`
    wrap.style.overflow=${frame%2 ? "'hidden'" : "'visible'"};
    box.style.opacity=String(${frame+5}/32);
    for(let i=0;i<6;i++) {
      let layer=wrap.children[i+1];
      if(!layer){layer=document.createElement('div');wrap.append(layer)}
      const k=(i+${frame})%6;
      layer.style.cssText='position:relative;top:'+(-58-i*44)+'px;left:'+k*4+'px;width:'+
        (50+k*3+${frame>16?frame:0})+'px;height:44px;background:rgb('+k*45+',20,100);border-radius:'+
        (k*6)+'%;opacity:.6;transform:rotate('+(${frame}+k*17)+'deg)';
    }`);
}
function series(engine, reference) {
  const commands = [{t:'commit', url:'https://fixture.invalid/', metrics:{width:280,height:200,deviceScaleFactor:1},
    html:'<!doctype html><style>#wrap{margin:55px;width:75px;height:53px}#box{width:93px;height:67px;background:teal;border-radius:20%;transform:rotate(12deg);opacity:.6}</style><div id=wrap><div id=box></div></div>'}];
  for (const [i, change] of changes.entries()) {
    const child = reference ? "for(const layer of wrap.children)if(!layer.firstChild)layer.append(document.createElement('div'));" : '';
    commands.push({t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{expression:
      '(()=>{const box=document.querySelector("#box"),wrap=box.parentNode;'+change+';'+child+'})()'}});
    commands.push({t:'cdp', id:2*i+2, method:'Page.captureScreenshot', params:{format:'png'}});
  }
  const lines=execFileSync(engine, ['out/assets'], {env:{}, input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n',
    timeout:15000,maxBuffer:6000000,encoding:'utf8'}).trim().split('\n').map(x=>JSON.parse(x));
  const images=[];
  for (const line of lines) {
    assert(!line.error && !line.result?.exceptionDetails, JSON.stringify(line.error ?? line.result?.exceptionDetails));
    if (line.result?.data) images.push(createHash('sha256').update(line.result.data).digest('hex'));
  }
  assert.equal(new Set(images).size, changes.length);
  return images;
}
const current=series('out/ks-engine',false);
assert.deepEqual(current,series('out/ks-engine',true));
if (process.env.BASE_ENGINE) assert.deepEqual(current,series(process.env.BASE_ENGINE,false));
console.log(current.length,'transformed frames match through changes to content, style, clip and size');
