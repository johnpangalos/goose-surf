import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = {width: 320, height: 240};
const html = `<!doctype html><style>
#a,#b { width:80px;height:24px;padding:4px;border:2px solid black }
</style><div id="a"></div><div id="b"></div><script>
var a = document.getElementById('a'), b = document.getElementById('b');
var entries = [];
function watch(label) {
  return new ResizeObserver(list => {
    for (var e of list) {
      var c = e.contentRect, s = e.borderBoxSize[0], d = e.devicePixelContentBoxSize[0];
      entries.push([label,e.target.id,c.x,c.y,c.width,c.height,s.inlineSize,s.blockSize,d.inlineSize,d.blockSize]);
    }
  });
}
var content = watch('content'), border = watch('border');
content.observe(a); content.observe(b); border.observe(a,{box:'border-box'});
</script>`;
const inspect = 'JSON.stringify(entries.splice(0))';
const cases = [
  ['initial notifications', '', [
    ['border','a',4,4,80,24,92,36,80,24], ['content','a',4,4,80,24,92,36,80,24],
    ['content','b',4,4,80,24,92,36,80,24],
  ]],
  ['padding only', "a.style.padding='7px'", [['border','a',7,7,80,24,98,42,80,24]]],
  ['content width', "a.style.width='96px'", [
    ['border','a',7,7,96,24,114,42,96,24], ['content','a',7,7,96,24,114,42,96,24],
  ]],
  ['unchanged sizes', "a.style.color='blue'", []],
  ['one target unobserved, one retained', "content.unobserve(a);a.style.width='100px';b.style.width='91px'", [
    ['border','a',7,7,100,24,118,42,100,24], ['content','b',4,4,91,24,103,36,91,24],
  ]],
  ['hidden retained target', "b.style.display='none'", [['content','b',0,0,0,0,0,0,0,0]]],
  ['revealed retained target', "b.style.display='block'", [['content','b',4,4,91,24,103,36,91,24]]],
  ['after disconnect', "content.disconnect();border.disconnect();a.style.width='104px';b.style.width='92px'", []],
];
const [pkgPath,chromePath]=process.argv.slice(2);
assert(pkgPath&&chromePath,'Pass pinned Playwright and Chrome paths');
const pkg=resolve(pkgPath),shell=resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
const {chromium}=await import(pathToFileURL(join(pkg,'index.mjs')));
const assets=join(root,'out/assets');
const engine=spawn(join(root,'out/ks-engine'),[assets],{cwd:root,env:{},stdio:['pipe','pipe','inherit']});
const lines=createInterface({input:engine.stdout});
const iter=lines[Symbol.asyncIterator]();
const deadline=setTimeout(()=>engine.kill('SIGKILL'),15000);
let bytes=0,id=0;
async function command(message) {
  engine.stdin.write(JSON.stringify(message)+'\n');
  let reply;
  for (;;) {
    const {value,done}=await iter.next();
    assert(!done,'Engine exited while awaiting response');
    bytes+=value.length;
    assert(bytes<2_000_000,'Fixture output budget exceeded');
    const m=JSON.parse(value);
    assert(!m.dialog && m.event!=='Runtime.exceptionThrown',JSON.stringify(m));
    if (m.id!==undefined) {
      assert(m.id===message.id && !m.error && !m.result?.exceptionDetails,JSON.stringify(m));
      reply=m.result?.result?.value;
    }
    if (Object.hasOwn(m,'idle')) return {reply,idle:m.idle};
  }
}
async function settle(result) {
  for (let i=0;result.idle!==-1;i++) {
    assert(i<12 && Number.isInteger(result.idle) && result.idle>=0 && result.idle<=100,
      'Unexpected pending work in trusted fixture');
    await delay(Math.max(1,result.idle));
    result=await command({t:'tick'});
  }
}
const evaluate = expression => command({t:'cdp',id:++id,method:'Runtime.evaluate',
  params:{expression,returnByValue:true}});
const got=[];
try {
  await settle(await command({t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}}));
  for (const [,mutation] of cases) {
    if (mutation) await settle(await evaluate(mutation));
    const {reply}=await evaluate(inspect);
    got.push(JSON.parse(reply).sort());
  }
} finally { clearTimeout(deadline);lines.close();engine.stdin.end();engine.kill(); }
const browser=await chromium.launch({executablePath:shell,chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
try {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.abort());
  await page.setContent(html);
  for (const [i,[label,mutation,expected]] of cases.entries()) {
    if (mutation) await page.evaluate(mutation);
    // Observe after a rendering opportunity, not a guessed delay.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const want=JSON.parse(await page.evaluate(inspect)).sort();
    assert.deepEqual(want,expected,label+' (reference fixture)');
    assert.deepEqual(got[i],want,label);
  }
} finally { await browser.close(); }
console.log('Offline ResizeObserver: eight delivery, box metrics, visibility and cleanup cases match Chromium');
