import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Chrome reference only: fixed synthetic markup, disposable profile, no sites.
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath,
  'usage: node tools/reference-visibility.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL');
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
  await page.setContent(await readFile(new URL('../fixtures/visibility.html',import.meta.url),'utf8'));
  const dimensions = await page.evaluate(() => {
    const panel = document.querySelector('#panel');
    const hidden = document.querySelector('#hidden-field');
    const shown = document.querySelector('#shown-field');
    return [panel, ...panel.querySelectorAll('div,input')].map(e=>[getComputedStyle(e).visibility,e.getBoundingClientRect().width]);
  });
  assert.deepEqual(dimensions.map(row=>row[0]),['hidden','hidden','visible','visible','hidden','hidden','visible']);
  assert(dimensions.every(row=>row[1]>0),'hidden nodes must retain width');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'shown-field');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'tail');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'shown-field');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.tagName),'BODY');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'tail');
  assert.match(await page.locator('body').innerText(),/VisibleAgain[\s\S]*ResetVisible[\s\S]*AfterPanel/);
  assert.doesNotMatch(await page.locator('body').innerText(),/InheritSecret|UnsetSecret|DisplayNoneSecret/);
  console.log('Chrome retained hidden box geometry, painted explicit visible descendants, and skipped hidden and disabled fields on Tab and Shift+Tab.');
} finally {
  await browser.close();
}
