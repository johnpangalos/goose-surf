import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Chrome reference only: fixed synthetic markup, disposable profile, no sites.
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath,
  'usage: node tools/reference-block-dimensions.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL');
const pkg = resolve(packageDir);
const shell = resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}), /159\.0\.8154\.6/);
const {chromium} = await import(pathToFileURL(join(pkg,'index.mjs')));
const browser = await chromium.launch({
  executablePath:shell, chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX !== '1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  const page = await browser.newPage();
  await page.route('**/*', route => route.abort());
  await page.setContent(await readFile(new URL('../fixtures/block-dimensions.html',import.meta.url),'utf8'));

  const result = await page.evaluate(() => {
    const rects = ['outer','first','second','next','zero','wrap'].map(id => {
      const {x,y,width,height} = document.getElementById(id).getBoundingClientRect();
      return [x,y,width,height];
    });
    function wordTops(id, words) {
      const text = document.getElementById(id).firstChild;
      return words.map(word => {
        const start = text.data.indexOf(word);
        const range = document.createRange();
        range.setStart(text,start);
        range.setEnd(text,start+word.length);
        return range.getBoundingClientRect().top;
      });
    }
    return {rects, narrow:wordTops('wrap',['alpha','beta','gamma']),
      full:wordTops('after',['delta','epsilon','zeta'])};
  });
  assert.deepEqual(result.rects, [
    [0,0,120,56], [0,0,80,24], [0,24,120,32], [0,56,44,16],
    [0,72,0,0], [0,72,100,48],
  ]);
  assert.equal(result.narrow[0],result.narrow[1]);
  assert.equal(result.narrow[2]-result.narrow[1],24);
  assert(result.full.every(y=>y===result.full[0]));
  console.log('Chrome reference matched six block rectangles and both word-wrap cases.');
} finally {
  await browser.close();
}
