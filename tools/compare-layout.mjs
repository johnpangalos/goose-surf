import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './reference-png.mjs';

// Compare offline page geometry and every RGB pixel against the pinned shell.
const root = fileURLToPath(new URL('../', import.meta.url));

export async function* capturePairs(cases, viewport, expression, runtime = join(root,'out'), {experimental = false} = {}) {
  const [packageDir, chromePath] = process.argv.slice(2);
  assert(packageDir && chromePath, 'Pass pinned Playwright and Chrome paths');
  const pkg=resolve(packageDir), shell=resolve(chromePath);
  assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
  assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
  const { chromium } = await import(pathToFileURL(join(pkg,'index.mjs')));
  const browser = await chromium.launch({executablePath:shell,
    chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
      ...(experimental ? ['--enable-experimental-web-platform-features'] : [])]});
  try {
    const page=await browser.newPage({viewport});
    await page.route('**/*',r=>r.abort());
    for (const [label,html] of cases) {
      const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},
        {t:'cdp',id:1,method:'Runtime.evaluate',params:{returnByValue:true,expression}},
        {t:'cdp',id:2,method:'Page.captureScreenshot',params:{format:'png'}}];
      const output=execFileSync(join(runtime,'ks-engine'),[join(runtime,'assets')],{cwd:root,env:{},
        input:input.map(x=>JSON.stringify(x)).join('\n')+'\n',timeout:15000,maxBuffer:2_000_000,encoding:'utf8'})
        .trim().split('\n').map(l=>JSON.parse(l));
      const reply=output.find(x=>x.id===1);
      assert(reply?.result&&!reply.result.exceptionDetails,JSON.stringify(output));
      await page.setContent(html);
      const want=await page.evaluate(expression), got=reply.result.result.value;
      const capture=output.find(x=>x.id===2);
      assert(capture?.result?.data,JSON.stringify(capture));
      const pixels=png=>colors(png,viewport.width,viewport.height);
      const actual=pixels(Buffer.from(capture.result.data,'base64'));
      const expected=pixels(await page.screenshot());
      yield {label, got, want, actual, expected};
    }
  } finally { await browser.close(); }
}

export function pixelDiff(actual, expected, width, actualName='goose', expectedName='chromium') {
  assert.equal(actual.length, expected.length);
  let differentPixels=0, maxDelta=0, first=null;
  for (let i=0; i<actual.length; i+=3) {
    if (actual.readUIntBE(i,3) === expected.readUIntBE(i,3)) continue;
    differentPixels++;
    first ??= {x:i/3 % width, y:Math.floor(i/3 / width),
      [actualName]:actual.toString('hex',i,i+3), [expectedName]:expected.toString('hex',i,i+3)};
    for (let c=i; c<i+3; c++) maxDelta=Math.max(maxDelta,Math.abs(actual[c]-expected[c]));
  }
  return {differentPixels,maxDelta,first};
}

export async function compareLayout(cases, viewport, expression) {
  const failures=[];
  for await (const {label,got,want,actual,expected} of capturePairs(cases,viewport,expression)) {
    if (JSON.stringify(got)!==JSON.stringify(want)) failures.push({label,got,want});
    if (!actual.equals(expected)) failures.push({label,...pixelDiff(actual,expected,viewport.width)});
  }
  assert.equal(failures.length,0,JSON.stringify(failures,null,2));
}
