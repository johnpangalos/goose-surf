import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Chrome reference only: fixed synthetic markup, disposable profile, no sites.
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath,
  'usage: node tools/reference-focus-scroll.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL');
const pkg = resolve(packageDir);
const shell = resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}), /159\.0\.8154\.6/);
const {chromium} = await import(pathToFileURL(join(pkg,'index.mjs')));
const browser = await chromium.launch({
  executablePath:shell, chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX !== '1',
  args:['--disable-smooth-scrolling','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  const page = await browser.newPage({viewport:{width:800,height:600}});
  await page.route('**/*', route => route.abort());
  await page.setContent(await readFile(new URL('../fixtures/focus-scroll.html',import.meta.url),'utf8'));
  const state=()=>page.evaluate(()=>{
    const e=document.activeElement, r=e.getBoundingClientRect();
    return {id:e.id,y:scrollY,top:r.top,bottom:r.bottom,max:document.scrollingElement.scrollHeight-innerHeight};
  });
  async function press(key,id){
    await page.keyboard.press(key);
    const s=await state();
    assert.equal(s.id,id);
    assert(s.top>=0&&s.bottom<=600);
    return s;
  }
  assert.equal((await press('Tab','near')).y,0);
  const mid=await press('Tab','middle');
  assert(Math.abs((mid.top+mid.bottom)/2-300)<2);
  const far=await press('Tab','far');assert.equal(far.y,far.max);
  const reverse=await press('Shift+Tab','middle');assert.equal(reverse.y,mid.y);
  assert.equal((await press('Shift+Tab','near')).y,0);
  await page.evaluate(()=>window.scrollTo(0,document.querySelector('#middle').offsetTop-590));
  const partial=await press('Tab','middle');assert.equal(partial.bottom,600);
  console.log('Chrome verified offscreen centering, scroll limits, reverse reveal, and minimal movement for partially visible focus.');
} finally { await browser.close(); }
