import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Chrome reference only: fixed synthetic markup, disposable profile, no sites.
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath,
  'usage: node tools/reference-attribute-selectors.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL');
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
  await page.setContent(await readFile(new URL('../fixtures/attribute-selectors.html',import.meta.url),'utf8'));
  const cases = [
    ['[data-state]', ['first','second','nested','hidden-item','empty']],
    ['.card > p[DATA-STATE=Ready][data-extra]', ['first']],
    ['.card > p[data-state="Ready" i][data-extra]', ['first','second']],
    ['.card p[data-label="one ], two & three"]', ['first']],
    ['p[hidden][data-state]', ['hidden-item']],
    ['[data-empty=""]', ['empty']],
    ['[data-state="wrong"]', []],
    ['input[type=submit]', ['submit-item']],
    ['input[name=title]', []],
    ['input[name=title i]', ['submit-item']],
  ];
  for (const [selector, expected] of cases)
    assert.deepEqual(await page.evaluate(s=>[...document.querySelectorAll(s)].map(n=>n.id),selector),expected,selector);
  for (const [id, color, size, background] of [
    ['first','rgb(17, 136, 17)','30px','rgba(0, 0, 0, 0)'],
    ['second','rgb(0, 0, 255)','16px','rgba(0, 0, 0, 0)'],
    ['nested','rgb(0, 128, 128)','16px','rgba(0, 0, 0, 0)'],
    ['empty','rgb(0, 128, 128)','16px','rgb(221, 238, 255)'],
  ]) {
    assert.deepEqual(await page.evaluate(id=>{
      const css=getComputedStyle(document.getElementById(id));
      return [css.color,css.fontSize,css.backgroundColor];
    },id),[color,size,background],id);
  }
  const cdp = await page.context().newCDPSession(page);
  const {root} = await cdp.send('DOM.getDocument',{depth:0});
  for (const [selector,attributes] of [
    ['#first',['id','first','data-state','Ready','data-extra','','data-label','one ], two & three']],
    ['#second',['id','second','data-state','ready','data-extra','yes']],
    ['#empty',['id','empty','data-empty','','data-state','Ready']],
    ['#hidden-item',['id','hidden-item','hidden','','data-state','ready']],
    ['#submit-item',['id','submit-item','type','SUBMIT','name','Title']],
    ['section > div',[]],
  ]) {
    const {nodeId} = await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    assert.deepEqual(await cdp.send('DOM.getAttributes',{nodeId}),{attributes},selector);
  }
  await cdp.detach();
  console.log('Chrome reference matched 10 ordered attribute queries and 4 computed-style cases and 6 CDP attribute lists.');
  await page.setContent(await readFile(new URL('../fixtures/attribute-value-selectors.html',import.meta.url),'utf8'));
  const operatorCases = JSON.parse(await readFile(new URL('../fixtures/attribute-value-queries.json',import.meta.url),'utf8'));
  for (const [selector, expected] of operatorCases)
    assert.deepEqual(await page.evaluate(s=>[...document.querySelectorAll(s)].map(n=>n.id),selector),expected,selector);
  for (const [id, color, size] of [
    ['one','rgb(0, 136, 0)','16px'], ['two','rgb(0, 0, 255)','30px'],
    ['three','rgb(0, 0, 0)','16px'], ['four','rgb(0, 0, 0)','16px'],
    ['empty-key','rgb(0, 0, 0)','16px'], ['no-key','rgb(0, 0, 0)','16px'],
  ]) {
    assert.deepEqual(await page.evaluate(id=>{
      const css=getComputedStyle(document.getElementById(id));
      return [css.color,css.fontSize];
    },id),[color,size],id);
  }
  console.log('Chrome also matched 14 ordered attribute-value queries and 6 paint decisions.');

  await page.setContent(await readFile(new URL('../fixtures/sibling-selectors.html',import.meta.url),'utf8'));
  const siblingCases = JSON.parse(await readFile(new URL('../fixtures/sibling-queries.json',import.meta.url),'utf8'));
  for (const [selector, expected] of siblingCases)
    assert.deepEqual(await page.evaluate(s=>[...document.querySelectorAll(s)].map(n=>n.id),selector),expected,selector);
  for (const [id, color, size, background] of [
    ['first','rgb(0, 136, 0)','16px','rgba(0, 0, 0, 0)'],
    ['second','rgb(0, 0, 0)','16px','rgba(0, 0, 0, 0)'],
    ['third','rgb(0, 0, 255)','30px','rgb(221, 238, 255)'],
    ['fourth','rgb(0, 0, 255)','30px','rgba(0, 0, 0, 0)'],
    ['nested-target','rgb(0, 0, 0)','16px','rgba(0, 0, 0, 0)'],
    ['outside','rgb(0, 0, 0)','16px','rgba(0, 0, 0, 0)'],
    ['inner-one','rgb(170, 0, 0)','16px','rgba(0, 0, 0, 0)'],
    ['inner-two','rgb(128, 0, 128)','16px','rgba(0, 0, 0, 0)'],
  ]) {
    assert.deepEqual(await page.evaluate(id=>{
      const css=getComputedStyle(document.getElementById(id));
      return [css.color,css.fontSize,css.backgroundColor];
    },id),[color,size,background],id);
  }
  console.log('Chrome also matched 13 ordered sibling queries and 8 computed-style cases.');

  await page.setContent(await readFile(new URL('../fixtures/child-pseudos.html',import.meta.url),'utf8'));
  const childCases = JSON.parse(await readFile(new URL('../fixtures/child-pseudo-queries.json',import.meta.url),'utf8'));
  for (const [selector, expected] of childCases)
    assert.deepEqual(await page.evaluate(s=>[...document.querySelectorAll(s)].map(n=>n.id),selector),expected,selector);
  for (const [id, color, size, background] of [
    ['first','rgb(0, 136, 0)','16px','rgba(0, 0, 0, 0)'],
    ['middle','rgb(0, 0, 0)','16px','rgba(0, 0, 0, 0)'],
    ['last','rgb(0, 0, 255)','16px','rgb(221, 238, 255)'],
    ['only','rgb(170, 0, 0)','30px','rgb(221, 238, 255)'],
    ['after-hidden','rgb(0, 0, 0)','16px','rgb(221, 238, 255)'],
  ]) {
    assert.deepEqual(await page.evaluate(id=>{
      const css=getComputedStyle(document.getElementById(id));
      return [css.color,css.fontSize,css.backgroundColor];
    },id),[color,size,background],id);
  }
  console.log('Chrome also matched 12 ordered structural queries and 5 computed-style cases.');

} finally {
  await browser.close();
}
