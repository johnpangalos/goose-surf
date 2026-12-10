import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Chrome reference only: fixed synthetic markup, disposable profile, no sites.
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath,
  'usage: node tools/reference-keyboard-scroll.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL');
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
  await page.setContent(`<!doctype html><input value="write"><div style="height:1900px"></div>`);
  const pos = () => page.evaluate(() => window.scrollY);
  async function press(key, expected) {
    await page.keyboard.press(key);
    await page.waitForFunction(value => window.scrollY === value, expected, {timeout:3000});
    assert.equal(await pos(), expected);
  }
  const maximum = await page.evaluate(() => document.scrollingElement.scrollHeight-innerHeight);
  await press('PageDown',525);
  await press('PageDown',1050);
  await press('PageUp',525);
  await press('End',maximum);
  await press('Home',0);
  await page.locator('input').focus();
  await page.keyboard.press('End');
  assert.equal(await page.locator('input').evaluate(input=>input.selectionStart),5);
  assert.equal(await pos(),0);
  await press('PageDown',525);
  await press('PageUp',0);
  console.log('Chrome 800×600: Page Up/Down move 525px, Home/End clamp the root, and focused input End moves the caret instead.');
} finally {
  await browser.close();
}
