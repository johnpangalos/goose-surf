import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { colors } from './tools/reference-png.mjs';

// A paused effect still depends on the current containing block and the
// current contents. Compare both geometry and pixels after each change.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = { width: 360, height: 240 };
const html = `<!doctype html><style>
  :root { interpolate-size: allow-keywords }
  body { margin: 0 }
  section { width: 240px; height: 200px; background: #e7f2fe }
  article { background: #20c889; overflow: hidden; border: 2px solid #14626b; padding: 6px }
  i { display: block; width: 100px; height: 80px; background: #7050db }
</style><section><article><i></i></article></section>`;
const steps = [
  `window.parentBox = document.querySelector('section');
   window.box = document.querySelector('article');
   window.child = box.firstElementChild;
   window.effect = box.animate([
     {width:'min-content',height:'auto'},
     {width:'50%',height:'20px'}
   ], { duration:1000,fill:'both' });
   effect.pause(); effect.currentTime = 500`,
  'parentBox.style.width = "320px"',
  'child.style.cssText = "width:180px;height:120px"',
  'effect.currentTime = 250',
  'effect.cancel(); box.style.boxSizing = "border-box"; box.style.width = "calc-size(calc-size(max-content, size / 2), size + 8px)"',
  'box.style.width = "calc-size(auto, size - 10%)"; box.style.height = "calc-size(fit-content, size * 0.75)"',
  'box.style.width = "calc-size(any, 10em)"; box.style.fontSize = "12px"',
  'box.style.fontSize = "20px"'
];
const expressions = steps.map(step => `(() => {
  ${step};
  const r = box.getBoundingClientRect();
  const style = getComputedStyle(box);
  return [r.x, r.y, r.width, r.height, style.width, style.height,
    box.computedStyleMap().get("width").toString()];
})()`);
const commands = [{ t:'commit', url:'https://fixture.invalid/', html, metrics:{...viewport,deviceScaleFactor:1} }];
for (const [i, expression] of expressions.entries()) {
  commands.push({ t:'cdp', id:2*i+1, method:'Runtime.evaluate', params:{expression, returnByValue:true} });
  commands.push({ t:'cdp', id:2*i+2, method:'Page.captureScreenshot', params:{format:'png'} });
}
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath, 'Pass pinned Playwright and Chrome paths');
const pkg = resolve(packageDir), shell = resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version, '1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}), /159\.0\.8154\.6/);
const replies = execFileSync(join(root,'out/ks-engine'), [join(root,'out/assets')], {
  cwd:root, env:{}, input:commands.map(x => JSON.stringify(x)).join('\n') + '\n',
  timeout:30000, maxBuffer:4_000_000, encoding:'utf8'
}).trim().split('\n').map(l => JSON.parse(l));
const { chromium } = await import(pathToFileURL(join(pkg,'index.mjs')));
const browser = await chromium.launch({ executablePath:shell,
  chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX !== '1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'] });
try {
  const page = await browser.newPage({ viewport });
  await page.route('**/*', route => route.abort());
  await page.setContent(html);
  for (const [i, expression] of expressions.entries()) {
    const reply = replies.find(x => x.id === 2*i+1);
    assert(reply?.result && !reply.result.exceptionDetails, JSON.stringify(reply));
    assert.deepEqual(reply.result.result.value, await page.evaluate(expression), steps[i]);
    const capture = replies.find(x => x.id === 2*i+2);
    assert(capture?.result?.data, JSON.stringify(capture));
    const pixels = png => colors(png, viewport.width, viewport.height);
    assert(pixels(Buffer.from(capture.result.data, 'base64')).equals(pixels(await page.screenshot())), steps[i]);
  }
} finally { await browser.close(); }
console.log(`${steps.length} intrinsic size samples match Chromium geometry, computed values and RGB pixels`);
